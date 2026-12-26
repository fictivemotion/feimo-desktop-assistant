// Shell access is kept outside of the Electron UI process. Only enumerate app
// locations. No document history, command-line arguments or shortcut payloads
// are returned to the renderer, and no Shell item is executed while indexing.
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <propkey.h>
#include <wrl/client.h>
#include <filesystem>
#include <string>
#include <algorithm>
using Microsoft::WRL::ComPtr;
using std::wstring;
namespace fs=std::filesystem;

wstring take(PWSTR value){
    if(!value)return {};
    wstring text(value);
    CoTaskMemFree(value);
    return text;
}
wstring nameOf(IShellItem* item,SIGDN mode){
    PWSTR value=nullptr;
    item->GetDisplayName(mode,&value);
    return take(value);
}
wstring property(IShellItem2* item,REFPROPERTYKEY key){
    PWSTR value=nullptr;
    item->GetString(key,&value);
    return take(value);
}
bool local(const wstring& file){
    return file.size()>3&&iswalpha(file[0])&&file[1]==L':'&&file[2]==L'\\';
}
bool isAppId(const wstring& id){
    auto bang=id.find(L'!');
    return id.size()<256&&bang!=wstring::npos&&bang>0&&bang+1<id.size()&&
        id.find_first_not_of(L"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-!")==wstring::npos;
}
bool exe(const wstring& value){
    return local(value)&&!_wcsicmp(PathFindExtensionW(value.c_str()),L".exe");
}
// Stale AppsFolder entries and .lnk files survive some uninstallers. An
// access-denied response (e.g. WindowsApps) does not mean a package is absent.
bool available(const wstring& target){
    const DWORD attributes=GetFileAttributesW(target.c_str());
    if(attributes!=INVALID_FILE_ATTRIBUTES)return !(attributes&FILE_ATTRIBUTE_DIRECTORY);
    const DWORD error=GetLastError();
    return error!=ERROR_FILE_NOT_FOUND&&error!=ERROR_PATH_NOT_FOUND&&
           error!=ERROR_INVALID_DRIVE&&error!=ERROR_INVALID_NAME&&error!=ERROR_DIRECTORY;
}
void row(const wstring& source,wstring label,const wstring& file,const wstring& target,const wstring& appid){
    if(label.empty())return;
    std::replace_if(label.begin(),label.end(),[](wchar_t ch){return ch<32;},L' ');
    auto line=source+L"\t"+label+L"\t"+file+L"\t"+target+L"\t"+appid+L"\n";
    DWORD bytes=DWORD(line.size()*sizeof(wchar_t)),written=0;
    WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),line.c_str(),bytes,&written,nullptr);
}
#include "steam.hpp"
void appsFolder(){
    ComPtr<IShellItem> folder;
    if(FAILED(SHGetKnownFolderItem(FOLDERID_AppsFolder,KF_FLAG_DEFAULT,nullptr,IID_PPV_ARGS(&folder))))return;
    ComPtr<IEnumShellItems> items;
    if(FAILED(folder->BindToHandler(nullptr,BHID_EnumItems,IID_PPV_ARGS(&items))))return;
    ComPtr<IShellItem> item;
    while(items->Next(1,item.ReleaseAndGetAddressOf(),nullptr)==S_OK){
        ComPtr<IShellItem2> props;
        if(FAILED(item.As(&props)))continue;
        auto id=property(props.Get(),PKEY_AppUserModel_ID);
        auto title=nameOf(item.Get(),SIGDN_NORMALDISPLAY);
        if(isAppId(id)){
            row(L"windows",title,L"",L"",id);
            continue;
        }
        auto target=property(props.Get(),PKEY_Link_TargetParsingPath);
        if(exe(target)&&available(target))row(L"windows",title,target,target,L"");
    }
}
void shortcut(const wstring& source,const fs::path& path){
    ComPtr<IShellLinkW> link;
    ComPtr<IPersistFile> persist;
    if(FAILED(CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&link)))||
       FAILED(link.As(&persist))||FAILED(persist->Load(path.c_str(),STGM_READ)))return;
    // Never Resolve() a link. Resolving a broken shortcut can touch remote
    // shares, write back to the user's desktop, or present a repair dialog.
    wchar_t raw[32768]{};
    link->GetPath(raw,ARRAYSIZE(raw),nullptr,SLGP_RAWPATH);
    wchar_t expanded[32768]{};
    auto n=ExpandEnvironmentStringsW(raw,expanded,ARRAYSIZE(expanded));
    wstring target=n>0&&n<=ARRAYSIZE(expanded)?expanded:raw;
    auto title=path.stem().wstring();
    if(exe(target)){
        if(available(target))
            row(source,title,path.wstring(),target,L"");
        return;
    }
    PIDLIST_ABSOLUTE id=nullptr;
    if(SUCCEEDED(link->GetIDList(&id))&&id){
        ComPtr<IShellItem2> item;
        if(SUCCEEDED(SHCreateItemFromIDList(id,IID_PPV_ARGS(&item)))){
            auto app=property(item.Get(),PKEY_AppUserModel_ID);
            if(isAppId(app))row(source,title,path.wstring(),L"",app);
            else {
                // An AppsFolder PIDL can identify a desktop app with a non-package
                // AppUserModelID. Use its executable identity without resolving
                // or modifying the user's link.
                auto program=property(item.Get(),PKEY_Link_TargetParsingPath);
                if(exe(program)&&available(program))row(source,title,path.wstring(),program,L"");
            }
        }
        CoTaskMemFree(id);
    }
}
void walk(const wstring& source,const fs::path& folder,int depth){
    std::error_code ec;
    for(fs::directory_iterator it(folder,fs::directory_options::skip_permission_denied,ec),end;!ec&&it!=end;it.increment(ec)){
        const auto& path=it->path();
        DWORD attributes=GetFileAttributesW(path.c_str());
        if(attributes==INVALID_FILE_ATTRIBUTES||(attributes&(FILE_ATTRIBUTE_HIDDEN|FILE_ATTRIBUTE_SYSTEM|FILE_ATTRIBUTE_OFFLINE)))continue;
        if(attributes&FILE_ATTRIBUTE_DIRECTORY){
            if(depth>0&&!(attributes&FILE_ATTRIBUTE_REPARSE_POINT))walk(source,path,depth-1);
        }else if(!path.extension().empty()){
            if(!_wcsicmp(path.extension().c_str(),L".lnk"))shortcut(source,path);
            else if(!_wcsicmp(path.extension().c_str(),L".url"))steam::hint(path);
            else if(exe(path.wstring()))row(source,path.stem().wstring(),path.wstring(),path.wstring(),L"");
        }
    }
}
void scan(REFKNOWNFOLDERID folder,bool desktop){
    PWSTR raw=nullptr;
    if(SUCCEEDED(SHGetKnownFolderPath(folder,KF_FLAG_DONT_VERIFY,nullptr,&raw))){
        const auto path=take(raw);
        if(local(path))walk(desktop?L"desktop":L"start",path,desktop?0:6);
    }
}
int linkTo(const wstring& appid,const wstring& file){
    if(!isAppId(appid)||!local(file)||_wcsicmp(PathFindExtensionW(file.c_str()),L".lnk"))return 2;
    const auto uri=L"shell:AppsFolder\\"+appid;
    ComPtr<IShellItem2> app;
    if(FAILED(SHCreateItemFromParsingName(uri.c_str(),nullptr,IID_PPV_ARGS(&app)))||
       _wcsicmp(property(app.Get(),PKEY_AppUserModel_ID).c_str(),appid.c_str()))return 3;
    ComPtr<IShellLinkW> link;
    ComPtr<IPersistFile> persist;
    if(FAILED(CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&link)))||
       FAILED(link.As(&persist)))return 4;
    PIDLIST_ABSOLUTE pidl=nullptr;
    if(FAILED(SHGetIDListFromObject(app.Get(),&pidl))||!pidl)return 5;
    const HRESULT bound=link->SetIDList(pidl);
    CoTaskMemFree(pidl);
    if(FAILED(bound))return 6;
    // The caller owns a fresh, unique path in the current edition's profile.
    if(GetFileAttributesW(file.c_str())!=INVALID_FILE_ATTRIBUTES)return 7;
    return SUCCEEDED(persist->Save(file.c_str(),TRUE))?0:8;
}
int wmain(int argc,wchar_t** argv){
    if(FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED)))return 1;
    int code=2;
    if(argc==2&&!wcscmp(argv[1],L"--list")){
        scan(FOLDERID_Programs,false);scan(FOLDERID_CommonPrograms,false);
        scan(FOLDERID_Desktop,true);scan(FOLDERID_PublicDesktop,true);
        appsFolder();steam::installed();code=0;
    }else if(argc==4&&!wcscmp(argv[1],L"--link"))code=linkTo(argv[2],argv[3]);
    CoUninitialize();return code;
}
