#pragma once
#include <bcrypt.h>


// Keep document titles, HWNDs, process IDs and absolute executable paths out
// of the profile. Only a SHA-256 key and a short program label are persisted.
namespace exclusions {
struct Program {std::wstring key,label;};
inline std::wstring digest(const std::wstring& identity){
    if(identity.empty())return {};
    std::wstring lower(identity.size(),L'\0');
    if(!LCMapStringEx(LOCALE_NAME_INVARIANT,LCMAP_LOWERCASE,identity.data(),int(identity.size()),
        lower.data(),int(lower.size()),nullptr,nullptr,0))return {};
    BYTE bytes[32]{};
    if(BCryptHash(BCRYPT_SHA256_ALG_HANDLE,nullptr,0,reinterpret_cast<BYTE*>(lower.data()),
        ULONG(lower.size()*sizeof(wchar_t)),bytes,sizeof(bytes))<0)return {};
    constexpr wchar_t hex[]=L"0123456789abcdef";
    std::wstring key;
    for(BYTE b:bytes){key+=hex[b>>4];key+=hex[b&15];}
    return key;
}
inline bool validKey(const std::wstring& key){
    return key.size()==64&&key.find_first_not_of(L"0123456789abcdef")==std::wstring::npos;
}
inline std::wstring clean(std::wstring label){
    if(label.size()>80)label.resize(80);
    for(auto& c:label)if(c<32||c==L'\\'||c==L'/'||c==L':'||(c>=0x202a&&c<=0x202e))c=L' ';
    return label.empty()?L"应用程序":label;
}
inline std::wstring menuLabel(const std::wstring& value){
    std::wstring out;
    for(wchar_t c:value){if(c==L'&')out+=c;out+=c<32?L' ':c;}
    return out;
}
inline DWORD packagedPid(HWND window,DWORD owner){
    struct Lookup{DWORD owner,found=0;} lookup{owner};
    EnumChildWindows(window,[](HWND h,LPARAM param)->BOOL{
        auto& target=*reinterpret_cast<Lookup*>(param);
        DWORD child=0;GetWindowThreadProcessId(h,&child);
        if(!child||child==target.owner)return TRUE;
        wchar_t cls[128]{};GetClassNameW(h,cls,128);
        if(wcscmp(cls,L"Windows.UI.Core.CoreWindow")!=0)return TRUE;
        target.found=child;return FALSE;
    },reinterpret_cast<LPARAM>(&lookup));
    return lookup.found;
}
inline Program identify(HWND window,DWORD pid,bool follow=true){
    HANDLE process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid);
    std::wstring path,app,base;
    if(process){
        wchar_t text[4096]{};UINT32 n=ARRAYSIZE(text);
        if(GetApplicationUserModelId(process,&n,text)==ERROR_SUCCESS)app=text;
        DWORD len=ARRAYSIZE(text);
        if(QueryFullProcessImageNameW(process,0,text,&len))path=text;
        CloseHandle(process);
        base=path.substr(path.find_last_of(L"\\/")+1);
        if(_wcsicmp(base.c_str(),L"ApplicationFrameHost.exe")==0){
            if(follow)if(auto child=packagedPid(window,pid))return identify(window,child,false);
            // Never exclude every hosted app as a single application.
            path.clear();base.clear();
        }
    }
    std::wstring key;
    if(!app.empty())key=digest(L"aumid/"+app);
    else if(!path.empty())key=digest(L"file/"+path);
    if(base.size()>4&&_wcsicmp(base.c_str()+base.size()-4,L".exe")==0)base.resize(base.size()-4);
    if(base.empty()&&!app.empty())base=app.substr(0,app.find(L'!'));
    if(key.empty())key=L"session/"+std::to_wstring(pid);
    return {key,clean(base)};
}
struct Store {
    std::wstring path;
    std::vector<Program> items;
    bool writable=true;
    int index(const std::wstring& key)const{
        for(int i=0;i<int(items.size());i++)if(items[i].key==key)return i;
        return -1;
    }
    static std::string encode(const std::wstring& s){
        int n=WideCharToMultiByte(CP_UTF8,0,s.data(),int(s.size()),nullptr,0,nullptr,nullptr);
        std::string out(n,'\0');
        if(n)WideCharToMultiByte(CP_UTF8,0,s.data(),int(s.size()),out.data(),n,nullptr,nullptr);
        return out;
    }
    static std::wstring decode(const std::string& s){
        int n=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),int(s.size()),nullptr,0);
        std::wstring out(n,L'\0');
        if(n)MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,s.data(),int(s.size()),out.data(),n);
        return out;
    }
    bool load(const std::wstring& file){
        path=file;items.clear();writable=true;
        if(file.empty())return true;
        if(!(file.size()>3&&file[1]==L':'&&(file[2]==L'\\'||file[2]==L'/'))&&
           !file.starts_with(L"\\\\"))return writable=false;
        auto in=CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
            nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
        if(in==INVALID_HANDLE_VALUE)return writable=(GetLastError()==ERROR_FILE_NOT_FOUND);
        auto bytes=GetFileSize(in,nullptr);DWORD got=0;
        std::string buf(bytes<=1024*1024?bytes:0,'\0');
        bool ok=bytes==buf.size()&&ReadFile(in,buf.data(),bytes,&got,nullptr)&&got==bytes;
        CloseHandle(in);
        if(!ok)return writable=false;
        auto data=decode(buf);
        if(!buf.empty()&&data.empty())return writable=false;
        if(data.starts_with(L'\ufeff'))data.erase(0,1);
        for(size_t pos=0;pos<data.size();){
            auto end=data.find(L'\n',pos);
            auto line=data.substr(pos,end-pos);
            pos=end==std::wstring::npos?data.size():end+1;
            if(line.ends_with(L'\r'))line.pop_back();
            if(line.empty())continue;
            if(line.size()<66||line[64]!=L'\t'||!validKey(line.substr(0,64)))return writable=false;
            if(index(line.substr(0,64))<0)items.push_back({line.substr(0,64),clean(line.substr(65))});
        }
        return true;
    }
    bool write(const std::vector<Program>& next)const{
        if(path.empty())return true; // Embedders without a profile get a session-only menu.
        if(!writable)return false;
        std::wstring content;
        for(const auto& p:next){
            if(!validKey(p.key))continue;
            content+=p.key+L"\t"+clean(p.label)+L"\n";
        }
        auto bytes=encode(content);
        if(bytes.size()>1024*1024)return false;
        auto staging=path+L"."+std::to_wstring(GetCurrentProcessId())+L"."+std::to_wstring(GetTickCount64())+L".tmp";
        auto f=CreateFileW(staging.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
        if(f==INVALID_HANDLE_VALUE)return false;
        DWORD written=0;
        bool ok=WriteFile(f,bytes.data(),DWORD(bytes.size()),&written,nullptr)&&written==bytes.size()&&FlushFileBuffers(f);
        CloseHandle(f);
        if(ok&&MoveFileExW(staging.c_str(),path.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH))return true;
        DeleteFileW(staging.c_str());
        return false;
    }
    bool change(const Program* hide,int restore=-1){
        auto next=items;
        if(hide){
            if(index(hide->key)>=0)return true;
            next.push_back(*hide);
        }else if(restore<0)next.clear();
        else if(restore<int(next.size()))next.erase(next.begin()+restore);
        else return false;
        if(!write(next))return false;
        items=std::move(next);return true;
    }
};
}
