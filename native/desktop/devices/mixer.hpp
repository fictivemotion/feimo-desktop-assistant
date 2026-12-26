#pragma once
#include <audioclient.h>
#include <audiopolicy.h>
#include <appmodel.h>
#include <shobjidl.h>
#include <propkey.h>
#include <wincodec.h>
#include <wincrypt.h>
#include <cmath>
#include <map>

namespace mixer {
// No window titles, command lines or session display strings. They often
// contain the current meeting, track or tab title.
struct App {
    std::wstring path,package;
    bool system=false;
};
App processInfo(DWORD pid){
    App app;
    auto process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid);
    if(!process)return app;
    wchar_t package[APPLICATION_USER_MODEL_ID_MAX_LENGTH+1]{};
    UINT32 n=ARRAYSIZE(package);
    if(GetApplicationUserModelId(process,&n,package)==ERROR_SUCCESS&&wcschr(package,L'!')&&!wcspbrk(package,L"/\\:"))
        app.package=package;
    wchar_t path[4096]{};
    DWORD size=ARRAYSIZE(path);
    if(QueryFullProcessImageNameW(process,0,path,&size)&&size>3&&path[1]==L':'&&path[2]==L'\\'){
        const auto drive=GetDriveTypeW(std::wstring(path,3).c_str());
        if(drive==DRIVE_FIXED||drive==DRIVE_REMOVABLE||drive==DRIVE_RAMDISK)app.path=path;
    }
    CloseHandle(process);
    return app;
}
std::wstring groupId(const std::wstring& endpoint,const App& app,IAudioSessionControl2* control){
    std::wstring key;
    if(app.system)key=L"system";
    else if(!app.package.empty())key=L"app:"+app.package;
    else if(!app.path.empty()){
        key=L"exe:"+app.path;
        CharLowerBuffW(key.data(),DWORD(key.size()));
    }else{
        // An inaccessible host must never be merged with other unknown apps.
        LPWSTR raw=nullptr;
        if(FAILED(control->GetSessionInstanceIdentifier(&raw))||!raw)return {};
        key=std::wstring(L"session:")+raw;
        CoTaskMemFree(raw);
    }
    return token(L"mixer\n"+endpoint+L"\n"+key);
}
struct Group {
    App app;
    std::vector<ComPtr<ISimpleAudioVolume>> sessions;
    bool active=false,muted=true;
    int volume=0;
};
struct Snapshot {
    ComPtr<IMMDevice> device;
    std::wstring endpoint;
    std::map<std::wstring,Group> groups;
};
Snapshot scan(const std::wstring& wanted={}){
    Snapshot result;
    auto devices=audio::enumerator();
    check_hresult(devices->GetDefaultAudioEndpoint(eRender,eMultimedia,&result.device));
    result.endpoint=audio::identifier(result.device.Get());
    ComPtr<IAudioSessionManager2> manager;
    check_hresult(result.device->Activate(__uuidof(IAudioSessionManager2),CLSCTX_ALL,nullptr,
                                         reinterpret_cast<void**>(manager.GetAddressOf())));
    ComPtr<IAudioSessionEnumerator> sessions;
    check_hresult(manager->GetSessionEnumerator(&sessions));
    int count=0;
    check_hresult(sessions->GetCount(&count));
    std::map<DWORD,App> apps;
    for(int i=0;i<count;++i){
        ComPtr<IAudioSessionControl> base;
        ComPtr<IAudioSessionControl2> control;
        ComPtr<ISimpleAudioVolume> level;
        AudioSessionState state{};
        if(FAILED(sessions->GetSession(i,&base))||FAILED(base.As(&control))||FAILED(base.As(&level))||
           FAILED(control->GetState(&state))||state==AudioSessionStateExpired)continue;
        App app;
        app.system=control->IsSystemSoundsSession()==S_OK;
        if(!app.system){
            DWORD pid=0;
            if(FAILED(control->GetProcessId(&pid)))continue;
            auto [found,created]=apps.try_emplace(pid);
            if(created&&pid)found->second=processInfo(pid);
            app=found->second;
        }
        auto id=groupId(result.endpoint,app,control.Get());
        if(id.empty()||(!wanted.empty()&&wanted!=id))continue;
        float value=0;
        BOOL muted=FALSE;
        if(wanted.empty()&&(FAILED(level->GetMasterVolume(&value))||FAILED(level->GetMute(&muted))))continue;
        auto& group=result.groups[id];
        group.app=std::move(app);
        group.sessions.push_back(std::move(level));
        group.active|=state==AudioSessionStateActive;
        group.muted&=muted!=FALSE;
        // Multiple browser tabs can have distinct levels. Show the highest
        // level until the user chooses a common one. Mute is independent.
        group.volume=std::max(group.volume,std::clamp(int(std::lround(value*100)),0,100));
    }
    return result;
}

std::wstring pngUrl(IWICImagingFactory* factory,IWICBitmap* bitmap){
    ComPtr<IStream> stream;
    ComPtr<IWICBitmapEncoder> encoder;
    ComPtr<IWICBitmapFrameEncode> frame;
    STATSTG stat{};
    if(FAILED(CreateStreamOnHGlobal(nullptr,TRUE,&stream))||
       FAILED(factory->CreateEncoder(GUID_ContainerFormatPng,nullptr,&encoder))||
       FAILED(encoder->Initialize(stream.Get(),WICBitmapEncoderNoCache))||
       FAILED(encoder->CreateNewFrame(&frame,nullptr))||FAILED(frame->Initialize(nullptr))||
       FAILED(frame->WriteSource(bitmap,nullptr))||FAILED(frame->Commit())||FAILED(encoder->Commit())||
       FAILED(stream->Stat(&stat,STATFLAG_NONAME))||!stat.cbSize.QuadPart||stat.cbSize.QuadPart>16384||
       FAILED(stream->Seek({},STREAM_SEEK_SET,nullptr)))return {};
    std::vector<BYTE> bytes(stat.cbSize.LowPart);
    ULONG read=0;
    if(FAILED(stream->Read(bytes.data(),stat.cbSize.LowPart,&read))||read!=bytes.size())return {};
    DWORD size=0;
    constexpr DWORD format=CRYPT_STRING_BASE64|CRYPT_STRING_NOCRLF;
    if(!CryptBinaryToStringW(bytes.data(),read,format,nullptr,&size)||!size)return {};
    std::wstring text(size,L'\0');
    if(!CryptBinaryToStringW(bytes.data(),read,format,text.data(),&size))return {};
    text.resize(size);
    return L"data:image/png;base64,"+text;
}
struct Artwork {
    std::wstring name,icon;
};
Artwork metadata(const App& app,IWICImagingFactory* factory){
    Artwork art;
    ComPtr<IWICBitmap> bitmap;
    if(app.system){
        art.name=L"系统声音";
        SHSTOCKICONINFO info{sizeof(info)};
        if(factory&&SUCCEEDED(SHGetStockIconInfo(SIID_AUDIOFILES,SHGSI_ICON|SHGSI_LARGEICON,&info))&&info.hIcon){
            factory->CreateBitmapFromHICON(info.hIcon,&bitmap);
            DestroyIcon(info.hIcon);
        }
    }else{
        ComPtr<IShellItem2> entry;
        bool packaged=!app.package.empty()&&SUCCEEDED(SHCreateItemFromParsingName(
            (L"shell:AppsFolder\\"+app.package).c_str(),nullptr,IID_PPV_ARGS(&entry)));
        if(!packaged&&!app.path.empty())SHCreateItemFromParsingName(app.path.c_str(),nullptr,IID_PPV_ARGS(&entry));
        if(entry){
            LPWSTR name=nullptr;
            const auto hr=packaged?entry->GetDisplayName(SIGDN_NORMALDISPLAY,&name):entry->GetString(PKEY_FileDescription,&name);
            if(SUCCEEDED(hr)&&name&&*name&&!wcspbrk(name,L"/\\:\r\n\t")&&wcslen(name)<=96)art.name=name;
            CoTaskMemFree(name);
            ComPtr<IShellItemImageFactory> images;
            HBITMAP raw=nullptr;
            if(factory&&SUCCEEDED(entry.As(&images))&&SUCCEEDED(images->GetImage({40,40},SIIGBF_ICONONLY,&raw))&&raw){
                factory->CreateBitmapFromHBITMAP(raw,nullptr,WICBitmapUsePremultipliedAlpha,&bitmap);
                DeleteObject(raw);
            }
        }
        if(art.name.empty()&&!app.path.empty()){
            art.name=app.path.substr(app.path.find_last_of(L'\\')+1);
            if(auto dot=art.name.find_last_of(L'.');dot!=art.name.npos)art.name.resize(dot);
        }
        if(art.name.empty())art.name=L"应用程序";
        if(factory&&!bitmap&&!app.path.empty()){
            SHFILEINFOW info{};
            if(SHGetFileInfoW(app.path.c_str(),0,&info,sizeof(info),SHGFI_ICON|SHGFI_LARGEICON)&&info.hIcon){
                factory->CreateBitmapFromHICON(info.hIcon,&bitmap);
                DestroyIcon(info.hIcon);
            }
        }
    }
    if(bitmap)art.icon=pngUrl(factory,bitmap.Get());
    return art;
}
JsonObject list(){
    auto snapshot=scan();
    ComPtr<IWICImagingFactory> factory;
    CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&factory));
    JsonArray items;
    size_t budget=768*1024; // Reserve space for UTF-8 labels in the 1 MiB helper pipe.
    for(bool active:{true,false}){
        for(const auto& [id,group]:snapshot.groups){
            if(items.Size()>=128)break;
            if(group.active!=active)continue;
            auto art=metadata(group.app,budget?factory.Get():nullptr);
            if(art.icon.size()>budget)art.icon.clear();
            budget-=art.icon.size();
            auto row=item(id,art.name,group.active);
            row.SetNamedValue(L"volume",JsonValue::CreateNumberValue(group.volume));
            row.SetNamedValue(L"muted",JsonValue::CreateBooleanValue(group.muted));
            row.SetNamedValue(L"icon",JsonValue::CreateStringValue(art.icon));
            items.Append(row);
        }
    }
    JsonObject result;
    result.SetNamedValue(L"ok",JsonValue::CreateBooleanValue(true));
    result.SetNamedValue(L"endpoint",JsonValue::CreateStringValue(audio::friendlyName(snapshot.device.Get())));
    result.SetNamedValue(L"items",items);
    return result;
}

bool adjust(const std::wstring& id,bool mute,const std::wstring& value){
    if(id.size()!=32||id.find_first_not_of(L"0123456789abcdef")!=id.npos)return false;
    if(value.empty()||value.size()>3||value.find_first_not_of(L"0123456789")!=value.npos)return false;
    if(mute&&value!=L"0"&&value!=L"1")return false;
    int amount=std::stoi(value);
    if(amount>100)return false;
    auto current=scan(id);
    auto found=current.groups.find(id);
    if(found==current.groups.end()||audio::active(audio::enumerator().Get(),eMultimedia)!=current.endpoint)return false;
    bool ok=true;
    for(const auto& level:found->second.sessions){
        if(mute){
            BOOL actual=FALSE;
            ok&=SUCCEEDED(level->SetMute(amount,nullptr))&&SUCCEEDED(level->GetMute(&actual))&&!!actual==!!amount;
        }else{
            float actual=0;
            ok&=SUCCEEDED(level->SetMasterVolume(float(amount)/100.f,nullptr))&&
                SUCCEEDED(level->GetMasterVolume(&actual))&&std::lround(actual*100)==amount;
        }
    }
    return ok;
}
}
