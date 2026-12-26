#pragma once
#include <mmdeviceapi.h>
#include <functiondiscoverykeys_devpkey.h>

namespace audio {
// The SDK exposes reading the default endpoint but no global setter. Keep
// Windows' optional IPolicyConfig ABI isolated here. Never call it on a read.
// If COM activation, either setter, or read-back fails, JS offers Sound settings.
struct __declspec(uuid("f8679f50-850a-41cf-9c72-430f290290c8")) Policy: IUnknown {
    virtual HRESULT STDMETHODCALLTYPE GetMixFormat()=0;
    virtual HRESULT STDMETHODCALLTYPE GetDeviceFormat()=0;
    virtual HRESULT STDMETHODCALLTYPE ResetDeviceFormat()=0;
    virtual HRESULT STDMETHODCALLTYPE SetDeviceFormat()=0;
    virtual HRESULT STDMETHODCALLTYPE GetProcessingPeriod()=0;
    virtual HRESULT STDMETHODCALLTYPE SetProcessingPeriod()=0;
    virtual HRESULT STDMETHODCALLTYPE GetShareMode()=0;
    virtual HRESULT STDMETHODCALLTYPE SetShareMode()=0;
    virtual HRESULT STDMETHODCALLTYPE GetPropertyValue()=0;
    virtual HRESULT STDMETHODCALLTYPE SetPropertyValue()=0;
    virtual HRESULT STDMETHODCALLTYPE SetDefaultEndpoint(PCWSTR,ERole)=0;
};
struct __declspec(uuid("870af99c-171d-4f9e-af0d-e63df40c2bc9")) PolicyClient;
ComPtr<IMMDeviceEnumerator> enumerator(){
    ComPtr<IMMDeviceEnumerator> devices;
    check_hresult(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&devices)));
    return devices;
}
std::wstring identifier(IMMDevice* endpoint){
    LPWSTR value=nullptr;
    check_hresult(endpoint->GetId(&value));
    std::wstring result(value);
    CoTaskMemFree(value);
    return result;
}
std::wstring active(IMMDeviceEnumerator* devices,ERole role){
    ComPtr<IMMDevice> endpoint;
    if(FAILED(devices->GetDefaultAudioEndpoint(eRender,role,&endpoint)))return {};
    return identifier(endpoint.Get());
}
struct Endpoint {std::wstring id,label;};
std::wstring friendlyName(IMMDevice* endpoint){
    ComPtr<IPropertyStore> store;
    if(FAILED(endpoint->OpenPropertyStore(STGM_READ,&store)))return {};
    PROPVARIANT value{};
    std::wstring result;
    if(SUCCEEDED(store->GetValue(PKEY_Device_FriendlyName,&value))&&value.vt==VT_LPWSTR&&value.pwszVal)
        result=value.pwszVal;
    PropVariantClear(&value);
    return result;
}
std::vector<Endpoint> outputs(IMMDeviceEnumerator* devices){
    ComPtr<IMMDeviceCollection> collection;
    check_hresult(devices->EnumAudioEndpoints(eRender,DEVICE_STATE_ACTIVE,&collection));
    UINT count=0;
    check_hresult(collection->GetCount(&count));
    std::vector<Endpoint> result;
    for(UINT i=0;i<count&&i<128;++i){
        ComPtr<IMMDevice> endpoint;
        if(FAILED(collection->Item(i,&endpoint)))continue;
        auto name=friendlyName(endpoint.Get());
        if(!name.empty())try{result.push_back({identifier(endpoint.Get()),name});}catch(...){}
    }
    return result;
}
JsonArray list(){
    JsonArray items;
    auto devices=enumerator();
    const auto selected=active(devices.Get(),eMultimedia);
    for(const auto& device:outputs(devices.Get()))
        items.Append(item(token(device.id),device.label,device.id==selected));
    return items;
}
bool select(const std::wstring& key){
    auto devices=enumerator();
    const auto priorConsole=active(devices.Get(),eConsole);
    const auto priorMedia=active(devices.Get(),eMultimedia);
    for(const auto& device:outputs(devices.Get())){
        if(token(device.id)!=key)continue;
        if(device.id==priorConsole&&device.id==priorMedia)return true;
        ComPtr<Policy> policy;
        check_hresult(CoCreateInstance(__uuidof(PolicyClient),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&policy)));
        // Keep a separately selected communications/headset role intact.
        if(FAILED(policy->SetDefaultEndpoint(device.id.c_str(),eConsole)))return false;
        if(SUCCEEDED(policy->SetDefaultEndpoint(device.id.c_str(),eMultimedia))){
            for(int attempt=0;attempt<12;++attempt){
                if(active(devices.Get(),eMultimedia)==device.id&&active(devices.Get(),eConsole)==device.id)return true;
                Sleep(40);
            }
        }
        if(!priorConsole.empty()&&active(devices.Get(),eConsole)==device.id)
            policy->SetDefaultEndpoint(priorConsole.c_str(),eConsole);
        if(!priorMedia.empty()&&active(devices.Get(),eMultimedia)==device.id)
            policy->SetDefaultEndpoint(priorMedia.c_str(),eMultimedia);
        break;
    }
    return false;
}
}
