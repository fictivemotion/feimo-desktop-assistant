#include <winsock2.h>
#include <windows.h>
#include <shellapi.h>
#include <oleauto.h>
#include <bcrypt.h>
#include <wrl/client.h>
#include <winrt/base.h>
#include <winrt/Windows.Data.Json.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <algorithm>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#ifdef GetObject
#undef GetObject
#endif

using namespace winrt;
using namespace winrt::Windows::Data::Json;
using Microsoft::WRL::ComPtr;
#include "token.hpp"
JsonObject item(const std::wstring& id,const std::wstring& name,bool active){
    JsonObject row;
    row.SetNamedValue(L"id",JsonValue::CreateStringValue(id));
    row.SetNamedValue(L"label",JsonValue::CreateStringValue(name));
    row.SetNamedValue(L"active",JsonValue::CreateBooleanValue(active));
    return row;
}
#include "display.hpp"
#include "audio.hpp"
#include "mixer.hpp"
#include "wireless.hpp"

namespace {
std::mutex channel;
void send(std::string text){
    text.push_back('\n');
    const std::lock_guard guard(channel);
    DWORD written=0;
    WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),text.data(),DWORD(text.size()),&written,nullptr);
}
// Emit each field independently. One slow DDC/CI driver must not discard the
// other three results when the host's read deadline expires.
template<typename Read> std::thread worker(const wchar_t* key,Read read){
    return std::thread([=]{
        try{
            init_apartment(apartment_type::multi_threaded);
            try{
                JsonObject output;
                output.SetNamedValue(key,read());
                send(to_string(output.Stringify()));
            }catch(...){}
            uninit_apartment();
        }catch(...){}
    });
}
void state(){
    auto brightness=worker(L"brightness",[]{return JsonValue::CreateNumberValue(display::brightness());});
    auto audio=worker(L"audio",audio::list);
    auto wifi=worker(L"wifi",wireless::wifi);
    auto bluetooth=worker(L"bluetooth",wireless::bluetooth);
    brightness.join();audio.join();wifi.join();bluetooth.join();
}
bool set(const std::wstring& key,const std::wstring& value){
    if(key==L"brightness"&&value.size()<=3&&!value.empty()&&value.find_first_not_of(L"0123456789")==value.npos){
        int percent=std::stoi(value);
        return percent<=100&&display::brightness(percent)>=0;
    }
    if((key==L"wifi"||key==L"bluetooth")&&(value==L"0"||value==L"1")){
        using namespace winrt::Windows::Devices::Radios;
        return wireless::changeRadio(key==L"wifi"?RadioKind::WiFi:RadioKind::Bluetooth,value==L"1");
    }
    if(value.size()!=32||value.find_first_not_of(L"0123456789abcdef")!=value.npos)return false;
    if(key==L"audio")return audio::select(value);
    if(key==L"network")return wireless::connect(value);
    return false;
}
}

int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int){
    // This helper is only intended to run as a child with a private pipe.
    if(GetFileType(GetStdHandle(STD_OUTPUT_HANDLE))!=FILE_TYPE_PIPE)return 2;
    int count=0;
    auto args=CommandLineToArgvW(GetCommandLineW(),&count);
    if(!args)return 2;
    const std::wstring key=count>=2?args[1]:L"",value=count>=3?args[2]:L"",setting=count==4?args[3]:L"";
    LocalFree(args);
    if(count==2&&key==L"state"){
        state();return 0;
    }
    if(count==2&&key==L"mixer"){
        try{
            init_apartment(apartment_type::multi_threaded);
            send(to_string(mixer::list().Stringify()));
            uninit_apartment();
        }catch(...){send(R"({"ok":false,"endpoint":"","items":[]})");}
        return 0;
    }
    const bool mix=key==L"mixVolume"||key==L"mixMute";
    if(count!=(mix?4:3))return 2;
    bool accepted=false;
    try{
        const bool radio=key==L"wifi"||key==L"bluetooth";
        init_apartment(radio?apartment_type::single_threaded:apartment_type::multi_threaded);
        accepted=mix?mixer::adjust(value,key==L"mixMute",setting):set(key,value);
        uninit_apartment();
    }catch(...){}
    send(accepted?"{\"ok\":true}":"{\"ok\":false}");
    return 0;
}
