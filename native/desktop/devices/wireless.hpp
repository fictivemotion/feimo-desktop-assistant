#pragma once
#include <wlanapi.h>
#include <winrt/Windows.Devices.Radios.h>
#include <winrt/Windows.Devices.Bluetooth.h>
#include <winrt/Windows.Devices.Enumeration.h>
#include <winrt/Windows.Networking.Connectivity.h>
#include <map>

namespace wireless {
using namespace winrt::Windows::Devices::Radios;
using namespace winrt::Windows::Devices::Enumeration;
using namespace winrt::Windows::Devices::Bluetooth;
using namespace winrt::Windows::Networking::Connectivity;
using winrt::Windows::Foundation::AsyncStatus;

template<class T> auto waitOnSTA(const T& operation,ULONGLONG timeout){
    const auto until=GetTickCount64()+timeout;
    while(operation.Status()==AsyncStatus::Started){
        if(GetTickCount64()>=until){operation.Cancel();throw hresult_canceled();}
        MsgWaitForMultipleObjectsEx(0,nullptr,35,QS_ALLINPUT,MWMO_INPUTAVAILABLE);
        MSG msg;
        while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
            TranslateMessage(&msg);DispatchMessageW(&msg);
        }
    }
    return operation.GetResults();
}
int radioState(RadioKind kind){
    int result=-1;
    try{
        for(const auto& radio:Radio::GetRadiosAsync().get()){
            if(radio.Kind()!=kind)continue;
            if(radio.State()==RadioState::On)return 1;
            if(radio.State()==RadioState::Off)result=0;
        }
    }catch(...){}
    return result;
}
bool changeRadio(RadioKind kind,bool enable){
    // The only path that may request radio permission. Reads never do.
    auto all=waitOnSTA(Radio::GetRadiosAsync(),3000);
    std::vector<Radio> targets;
    for(const auto& radio:all)if(radio.Kind()==kind&&
        (radio.State()==RadioState::On||radio.State()==RadioState::Off))targets.push_back(radio);
    if(targets.empty())return false;
    const auto desired=enable?RadioState::On:RadioState::Off;
    const auto changed=[&]{return std::all_of(targets.begin(),targets.end(),
        [&](const auto& radio){return radio.State()==desired;});};
    if(changed())return true;
    if(waitOnSTA(Radio::RequestAccessAsync(),30000)!=RadioAccessStatus::Allowed)return false;
    for(const auto& radio:targets){
        if(radio.State()!=desired&&waitOnSTA(radio.SetStateAsync(desired),3500)!=RadioAccessStatus::Allowed)return false;
    }
    for(int i=0;i<30;++i){
        if(changed())return true;
        Sleep(80);
    }
    return changed();
}
JsonObject status(int enabled,JsonArray const& items,const wchar_t* message){
    JsonObject row;
    row.SetNamedValue(L"enabled",enabled<0?JsonValue::CreateNullValue():JsonValue::CreateBooleanValue(enabled!=0));
    row.SetNamedValue(L"items",items);
    if(message)row.SetNamedValue(L"message",JsonValue::CreateStringValue(message));
    return row;
}
JsonObject bluetooth(){
    const int enabled=radioState(RadioKind::Bluetooth);
    struct Entry{std::wstring label;bool active;};
    std::map<std::wstring,Entry> paired;
    const auto properties=single_threaded_vector<hstring>({L"System.Devices.Aep.IsConnected",L"System.Devices.Aep.ContainerId"});
    int succeeded=0;
    // Only paired endpoints. Neither an inquiry nor a connection is started here.
    for(bool le:{false,true}){
        try{
            const auto selector=le?BluetoothLEDevice::GetDeviceSelectorFromPairingState(true):
                BluetoothDevice::GetDeviceSelectorFromPairingState(true);
            const auto devices=DeviceInformation::FindAllAsync(selector,properties,DeviceInformationKind::AssociationEndpoint).get();
            ++succeeded;
            for(const auto& device:devices){
                if(device.Name().empty()||paired.size()>=128)continue;
                const auto props=device.Properties();
                const bool online=unbox_value_or<bool>(props.TryLookup(L"System.Devices.Aep.IsConnected"),false);
                const auto group=unbox_value_or<guid>(props.TryLookup(L"System.Devices.Aep.ContainerId"),guid{});
                const auto key=token((group==guid{}?device.Id():to_hstring(group)).c_str());
                if(!paired.contains(key)||online)paired[key]={device.Name().c_str(),online};
            }
        }catch(...){}
    }
    JsonArray items;
    for(const auto& [id,entry]:paired)items.Append(item(id,entry.label,entry.active&&enabled!=0));
    return status(enabled,items,enabled<0?L"无法控制蓝牙，请在 Windows 设置中检查适配器。":
        !succeeded?L"无法读取已配对设备，请打开 Windows 蓝牙设置。":nullptr);
}

struct Wlan {
    HANDLE handle=nullptr;
    WLAN_INTERFACE_INFO_LIST* interfaces=nullptr;
    Wlan(){
        DWORD version=0;
        if(WlanOpenHandle(2,nullptr,&version,&handle)==ERROR_SUCCESS)
            WlanEnumInterfaces(handle,nullptr,&interfaces);
    }
    ~Wlan(){
        if(interfaces)WlanFreeMemory(interfaces);
        if(handle)WlanCloseHandle(handle,nullptr);
    }
};
struct Profiles {
    WLAN_PROFILE_INFO_LIST* list=nullptr;
    ~Profiles(){if(list)WlanFreeMemory(list);}
};
struct Network {GUID adapter;std::wstring name,key;bool active;};
// Get the connected profile name without sampling BSSIDs or requesting location
// access. Never fetch profile XML, credentials, nearby devices or signal scans.
std::wstring connected(const GUID& adapter){
    try{
        for(const auto& profile:NetworkInformation::GetConnectionProfiles()){
            const auto device=profile.NetworkAdapter();
            if(!device||!profile.IsWlanConnectionProfile()||device.NetworkAdapterId()!=guid(adapter))continue;
            if(profile.GetNetworkConnectivityLevel()!=NetworkConnectivityLevel::None)return profile.ProfileName().c_str();
        }
    }catch(...){}
    return {};
}
std::vector<Network> saved(Wlan& client,bool& found){
    std::vector<Network> rows;
    if(!client.interfaces)return rows;
    for(DWORD i=0;i<client.interfaces->dwNumberOfItems;++i){
        const auto& adapter=client.interfaces->InterfaceInfo[i];
        Profiles profiles;
        if(WlanGetProfileList(client.handle,&adapter.InterfaceGuid,nullptr,&profiles.list)!=ERROR_SUCCESS||!profiles.list)continue;
        found=true;
        const auto current=adapter.isState==wlan_interface_state_connected?connected(adapter.InterfaceGuid):std::wstring{};
        auto prefix=std::wstring(to_hstring(guid(adapter.InterfaceGuid)).c_str());
        for(DWORD p=0;p<profiles.list->dwNumberOfItems&&rows.size()<256;++p){
            std::wstring name=profiles.list->ProfileInfo[p].strProfileName;
            if(name.empty())continue;
            rows.push_back({adapter.InterfaceGuid,name,token(prefix+name),current==name});
        }
    }
    return rows;
}
JsonObject wifi(){
    const int enabled=radioState(RadioKind::WiFi);
    Wlan client;
    bool found=false;
    JsonArray items;
    for(const auto& row:saved(client,found))items.Append(item(row.key,row.name,row.active&&enabled!=0));
    return status(enabled,items,enabled<0?L"无法控制 Wi-Fi，请检查适配器或系统设置。":
        !found?L"无法读取已保存的网络，请检查 WLAN 自动配置服务。":nullptr);
}
bool connect(const std::wstring& key){
    Wlan client;
    bool found=false;
    for(const auto& target:saved(client,found)){
        if(key!=target.key)continue;
        if(target.active)return true;
        WLAN_CONNECTION_PARAMETERS request{};
        request.wlanConnectionMode=wlan_connection_mode_profile;
        request.strProfile=target.name.c_str();
        request.dot11BssType=dot11_BSS_type_any;
        if(WlanConnect(client.handle,&target.adapter,&request,nullptr)!=ERROR_SUCCESS)return false;
        for(int n=0;n<28;++n){
            Sleep(350);
            if(connected(target.adapter)==target.name)return true;
        }
        return false;
    }
    return false;
}
}
