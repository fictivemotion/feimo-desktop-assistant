#pragma once
#include <propkey.h>

// The Windows Codex package now ships a binary named ChatGPT.exe and the
// ChatGPT logo. Only treat the main app in this publisher's package as Codex.
// Do not alias ChatGPT Classic, a browser tab, the Codex CLI, or other hosts.
namespace dock_codex {
constexpr wchar_t id[]=L"OpenAI.Codex_2p2nqsd0c76g0!App";
constexpr wchar_t shell[]=L"shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App";
inline bool packaged(const std::wstring& file){
    if(!_wcsicmp(file.c_str(),shell))return true;
    if(file.size()<60||file[1]!=L':'||file[2]!=L'\\')return false;
    constexpr wchar_t prefix[]=L"\\WindowsApps\\OpenAI.Codex_";
    const auto start=StrStrIW(file.c_str(),prefix);
    if(!start)return false;
    auto p=start+ARRAYSIZE(prefix)-1;
    for(int i=0;i<4;i++){
        if(*p<L'0'||*p>L'9')return false;
        do{++p;}while(*p>=L'0'&&*p<=L'9');
        if(*p++!=(i==3?L'_':L'.'))return false;
    }
    const auto arch=std::wcschr(p,L'_');
    if(!arch)return false;
    const std::wstring cpu(p,arch);
    if(_wcsicmp(cpu.c_str(),L"x64")&&_wcsicmp(cpu.c_str(),L"arm64")&&
       _wcsicmp(cpu.c_str(),L"x86")&&_wcsicmp(cpu.c_str(),L"neutral"))return false;
    return !_wcsicmp(arch,L"__2p2nqsd0c76g0\\app\\ChatGPT.exe")||
           !_wcsicmp(arch,L"__2p2nqsd0c76g0\\app\\Codex.exe");
}
inline bool shortcut(const std::wstring& file){
    if(_wcsicmp(PathFindExtensionW(file.c_str()),L".lnk"))return false;
    Microsoft::WRL::ComPtr<IShellLinkW> link;
    Microsoft::WRL::ComPtr<IPersistFile> persist;
    if(FAILED(CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&link)))||
       FAILED(link.As(&persist))||FAILED(persist->Load(file.c_str(),STGM_READ)))return false;
    wchar_t target[2048]{};
    if(SUCCEEDED(link->GetPath(target,ARRAYSIZE(target),nullptr,SLGP_RAWPATH))&&*target)
        return packaged(target);
    // Desktop and app-library links reference the AppsFolder PIDL. Read it
    // without resolving, executing, or repairing the shortcut.
    PIDLIST_ABSOLUTE pidl=nullptr,apps=nullptr;
    Microsoft::WRL::ComPtr<IShellItem2> item;
    if(SUCCEEDED(link->GetIDList(&pidl))&&pidl&&
       SUCCEEDED(SHGetKnownFolderIDList(FOLDERID_AppsFolder,0,nullptr,&apps))&&apps&&ILIsParent(apps,pidl,FALSE))
        SHCreateItemFromIDList(pidl,IID_PPV_ARGS(&item));
    CoTaskMemFree(pidl);CoTaskMemFree(apps);
    PWSTR value=nullptr;
    const bool match=item&&SUCCEEDED(item->GetString(PKEY_AppUserModel_ID,&value))&&value&&!_wcsicmp(value,id);
    CoTaskMemFree(value);
    return match;
}
inline bool known(const std::wstring& file){return packaged(file)||shortcut(file);}
}
