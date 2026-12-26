// Only collect launch identities. Do not use a shortcut URL or an uninstall
// command as a launch command. Only a local, registered Steam client can run.
#pragma once

namespace steam {
wstring read(HKEY hive,const wstring& key,const wchar_t* field,REGSAM view=0){
    wchar_t text[4096]{};
    DWORD size=sizeof(text);
    const DWORD flag=view==KEY_WOW64_32KEY?RRF_SUBKEY_WOW6432KEY:0;
    if(RegGetValueW(hive,key.c_str(),field,RRF_RT_REG_SZ|RRF_RT_REG_EXPAND_SZ|flag,nullptr,text,&size)!=ERROR_SUCCESS)return {};
    wstring value(text);
    if(value.find_first_of(L"\n\r\t")!=wstring::npos)return {};
    return value;
}
bool number(const wstring& value){
    return !value.empty()&&value.size()<=10&&value.front()!=L'0'&&value.find_first_not_of(L"0123456789")==wstring::npos;
}
wstring client(){
    const auto key=L"Software\\Valve\\Steam";
    for(auto file:{read(HKEY_CURRENT_USER,key,L"SteamExe"),
                   read(HKEY_LOCAL_MACHINE,key,L"InstallPath",KEY_WOW64_32KEY)+L"\\steam.exe",
                   read(HKEY_LOCAL_MACHINE,key,L"InstallPath")+L"\\steam.exe"}){
        std::replace(file.begin(),file.end(),L'/',L'\\');
        if(local(file)&&!_wcsicmp(PathFindFileNameW(file.c_str()),L"steam.exe")&&PathFileExistsW(file.c_str())&&!PathIsDirectoryW(file.c_str()))return file;
    }
    return {};
}
wstring icon(wstring value){
    if(value.empty()||value.find_first_of(L"\t\r\n")!=wstring::npos)return {};
    PathParseIconLocationW(value.data());
    value.resize(wcslen(value.c_str()));
    if(!local(value)||(_wcsicmp(PathFindExtensionW(value.c_str()),L".ico")&&!exe(value)))return {};
    return value;
}
void installed(){
    auto file=client();
    if(file.empty())return;
    row(L"steam-client",L"Steam",file,L"",L"");
    const wstring base=L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall";
    for(auto hive:{HKEY_CURRENT_USER,HKEY_LOCAL_MACHINE}){
        for(REGSAM view:{REGSAM(KEY_WOW64_64KEY),REGSAM(KEY_WOW64_32KEY)}){
            HKEY list=nullptr;
            if(RegOpenKeyExW(hive,base.c_str(),0,KEY_ENUMERATE_SUB_KEYS|view,&list)!=ERROR_SUCCESS)continue;
            for(DWORD i=0;i<32768;i++){
                wchar_t key[256]{};
                DWORD len=ARRAYSIZE(key);
                auto rc=RegEnumKeyExW(list,i,key,&len,nullptr,nullptr,nullptr,nullptr);
                if(rc!=ERROR_SUCCESS)break;
                if(_wcsnicmp(key,L"Steam App ",10))continue;
                const wstring id(key+10);
                if(!number(id))continue;
                const auto path=base+L"\\"+key;
                auto location=read(hive,path,L"InstallLocation",view);
                if(!local(location))continue;
                row(L"steam-installed",read(hive,path,L"DisplayName",view),location,icon(read(hive,path,L"DisplayIcon",view)),id);
            }
            RegCloseKey(list);
        }
    }
}
void hint(const fs::path& path){
    wchar_t url[128]{};
    GetPrivateProfileStringW(L"InternetShortcut",L"URL",L"",url,ARRAYSIZE(url),path.c_str());
    for(const auto prefix:{L"steam://rungameid/",L"steam://run/"}){
        const auto len=wcslen(prefix);
        if(_wcsnicmp(url,prefix,len))continue;
        const wstring id(url+len);
        if(!number(id))return;
        wchar_t value[4096]{};
        GetPrivateProfileStringW(L"InternetShortcut",L"IconFile",L"",value,ARRAYSIZE(value),path.c_str());
        row(L"steam-hint",path.stem().wstring(),L"",icon(value),id);
        return;
    }
}
}
