#pragma once

// A transparent or auto-hidden taskbar may have no hit-testable image. A
// historical Shell record is never evidence that an app is running. Start
// with the live UIA buttons and only use a cached image if the Shell also
// confirms its current identity and location via Shell_NotifyIconGetRect.
struct CacheEntry {
    wstring key,executable;
    UINT id=0;
    GUID guid={};
    bool guidOnly=false,priority=false;
};
wstring leaf(wstring path){
    auto pos=path.find_last_of(L"\\/");
    if(pos!=wstring::npos)path.erase(0,pos+1);
    if(!path.empty())CharLowerBuffW(path.data(),DWORD(path.size()));
    return path;
}
vector<CacheEntry> candidates(HKEY root){
    vector<CacheEntry> result;
    for(DWORD i=0;i<512;i++){
        WCHAR sub[96]={};
        DWORD count=ARRAYSIZE(sub);
        if(RegEnumKeyExW(root,i,sub,&count,nullptr,nullptr,nullptr,nullptr)!=ERROR_SUCCESS)break;
        CacheEntry entry;entry.key=sub;
        DWORD promoted=0,bytes=sizeof(promoted);
        entry.priority=RegGetValueW(root,sub,L"IsPromoted",RRF_RT_REG_DWORD,nullptr,&promoted,&bytes)==ERROR_SUCCESS&&promoted;
        WCHAR guid[96]={};
        bytes=sizeof(guid);
        if(RegGetValueW(root,sub,L"IconGuid",RRF_RT_REG_SZ,nullptr,guid,&bytes)==ERROR_SUCCESS){
            if(FAILED(CLSIDFromString(guid,&entry.guid))||IsEqualGUID(entry.guid,GUID_NULL))continue;
            entry.guidOnly=true;
        }else{
            bytes=sizeof(entry.id);
            if(RegGetValueW(root,sub,L"UID",RRF_RT_REG_DWORD,nullptr,&entry.id,&bytes)!=ERROR_SUCCESS)continue;
        }
        WCHAR path[2048]={};bytes=sizeof(path);
        if(RegGetValueW(root,sub,L"ExecutablePath",RRF_RT_REG_SZ,nullptr,path,&bytes)==ERROR_SUCCESS)
            entry.executable=path;
        if(entry.executable.empty()&&!entry.guidOnly)continue;
        result.push_back(std::move(entry));
    }
    std::stable_sort(result.begin(),result.end(),[](auto& a,auto& b){return a.priority&&!b.priority;});
    return result;
}
struct WindowOwner {HWND window;wstring path;DWORD pid;};
using OwnerIndex=std::map<wstring,vector<WindowOwner>>;
OwnerIndex owners(){
    vector<HWND> windows;
    EnumWindows([](HWND w,LPARAM ctx)->BOOL{
        auto& list=*reinterpret_cast<vector<HWND>*>(ctx);
        list.push_back(w);
        return list.size()<4096;
    },reinterpret_cast<LPARAM>(&windows));
    HWND previous=nullptr;
    for(int i=0;i<1024;i++){
        previous=FindWindowExW(HWND_MESSAGE,previous,nullptr,nullptr);
        if(!previous)break;
        windows.push_back(previous);
    }
    std::map<DWORD,wstring> paths;
    OwnerIndex result;
    std::map<DWORD,vector<HWND>> unknown;
    for(auto window:windows){
        auto pid=owner(window);
        if(!pid||pid==GetCurrentProcessId())continue;
        auto [at,added]=paths.try_emplace(pid);
        if(added){
            HANDLE process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid);
            if(process){
                WCHAR path[2048]={};DWORD n=ARRAYSIZE(path);
                if(QueryFullProcessImageNameW(process,0,path,&n))at->second.assign(path,n);
                CloseHandle(process);
            }
        }
        if(!at->second.empty())result[leaf(at->second)].push_back({window,at->second,pid});
        else unknown[pid].push_back(window);
    }
    // Elevated display drivers may expose an icon without granting file-path
    // queries. A matching image name only supplies candidates for GetRect.
    if(!unknown.empty()){
        HANDLE snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
        if(snapshot!=INVALID_HANDLE_VALUE){
            PROCESSENTRY32W p={};p.dwSize=sizeof(p);
            for(BOOL ok=Process32FirstW(snapshot,&p);ok;ok=Process32NextW(snapshot,&p)){
                const auto it=unknown.find(p.th32ProcessID);
                if(it==unknown.end())continue;
                auto name=leaf(p.szExeFile);
                for(auto hwnd:it->second)result[name].push_back({hwnd,{},it->first});
            }
            CloseHandle(snapshot);
        }
    }
    return result;
}
bool sameProgram(const wstring& full,const wstring& saved){
    if(!_wcsicmp(full.c_str(),saved.c_str()))return true;
    // The Shell sometimes replaces a known folder's absolute prefix with a GUID.
    if(saved.empty()||saved.front()!=L'{')return false;
    auto end=saved.find(L'}');
    if(end==wstring::npos)return false;
    auto suffix=saved.substr(end+1);
    return suffix.size()>1&&suffix.front()==L'\\'&&full.size()>=suffix.size()&&
        !_wcsicmp(full.c_str()+full.size()-suffix.size(),suffix.c_str());
}
string cachedPng(HKEY root,const wstring& key){
    DWORD n=0;
    if(RegGetValueW(root,key.c_str(),L"IconSnapshot",RRF_RT_REG_BINARY,nullptr,nullptr,&n)!=ERROR_SUCCESS||n<24||n>524288)return {};
    vector<BYTE> png(n);
    if(RegGetValueW(root,key.c_str(),L"IconSnapshot",RRF_RT_REG_BINARY,nullptr,png.data(),&n)!=ERROR_SUCCESS||
       n<24||memcmp(png.data(),"\x89PNG\r\n\x1a\n",8))return {};
    constexpr char digits[]="0123456789abcdef";
    string result="png,";
    result.reserve(4+2*n);
    for(DWORD i=0;i<n;i++){result+=digits[png[i]>>4];result+=digits[png[i]&15];}
    return result;
}
// A collapsed XAML overflow exposes buttons with empty image rectangles. All
// their live Shell rectangles point at the chevron. UIOrderList includes old
// programs, so first intersect it with the icons actually at that chevron.
// Use only segments pinned by unique, ordered caption matches. A missing or
// ambiguous segment must never shift subsequent icons to a different button.
struct TrayBinding {
    NOTIFYICONIDENTIFIER id{};
    DWORD pid=0;
    HWND appWindow=nullptr;
    HWND window()const{return id.hWnd?id.hWnd:appWindow;}
    bool locate(RECT& box)const{
        return pid&&owner(window())==pid&&Shell_NotifyIconGetRect(&id,&box)==S_OK&&!IsRectEmpty(&box);
    }
};
using TrayBindings=std::map<string,TrayBinding>;
struct HiddenImage {
    wstring key,tip,program;
    TrayBinding binding{};
    wstring label;
};
wstring normalized(wstring text){
    if(!text.empty())CharLowerBuffW(text.data(),DWORD(text.size()));
    text.erase(std::remove_if(text.begin(),text.end(),[](wchar_t c){
        return c<128&&!iswalnum(c);
    }),text.end());
    return text;
}
vector<int> alignHidden(const vector<HiddenImage>& live,const vector<wstring>& captions,bool ordered){
    vector<int> matches(captions.size(),-1);
    vector<int> usage(captions.size());
    for(int i=0;i<int(live.size());++i){
        int found=-1;
        for(int j=0;j<int(captions.size());++j){
            const auto& text=captions[j];
            if(text.empty())continue;
            const auto& row=live[i];
            if(row.tip!=text&&(row.program.size()<2||text.find(row.program)!=0))continue;
            ++usage[j];
            found=found==-1?j:-2;
        }
        if(found>=0)matches[found]=i;
    }
    int anchors=0,previous=-1;
    for(size_t j=0;j<matches.size();++j){
        if(usage[j]!=1)matches[j]=-1;
        if(matches[j]<0)continue;
        if(matches[j]<=previous)ordered=false;
        previous=matches[j];
        ++anchors;
    }
    if(!ordered||anchors<2)return matches;
    int start=0;
    previous=0;
    for(int j=0;j<=int(matches.size());++j){
        const int end=j==int(matches.size())?int(live.size()):matches[j];
        if(end<0)continue;
        if(j-start==end-previous){
            for(int k=start;k<j;++k)if(!usage[k])matches[k]=previous+(k-start);
        }
        start=j+1;
        previous=end+1;
    }
    return matches;
}
using ImageMap=std::map<string,string>;
// A fresh Explorer may not have created any overflow buttons yet. Keep a
// separate list of Shell-confirmed registrations for that state only.
#if __has_include("tray-codex.generated.hpp")
#include "tray-codex.generated.hpp"
#else
constexpr char codexIcon[]="";
#endif
bool codexOwner(wstring path){
    if(path.empty())return false;
    CharLowerBuffW(path.data(),DWORD(path.size()));
    if(path.find(L"\\windowsapps\\openai.codex_")==wstring::npos)return false;
    for(const wstring suffix:{L"__2p2nqsd0c76g0\\app\\chatgpt.exe",L"__2p2nqsd0c76g0\\app\\codex.exe"})
        if(path.size()>suffix.size()&&path.compare(path.size()-suffix.size(),suffix.size(),suffix)==0)return true;
    return false;
}
struct RegisteredIcon {
    string key,label,png;
    TrayBinding binding;
};
struct Registered : vector<RegisteredIcon> {
    std::map<string,string> names;
};
void fillCollapsed(HKEY root,const Zone& hidden,std::map<wstring,HiddenImage>& live,ImageMap& images,TrayBindings* bindings,Registered* extra){
    if(live.empty())return;
    vector<HiddenImage> rows;
    ULONGLONG order[512]={};
    DWORD size=sizeof(order);
    if(RegGetValueW(root,nullptr,L"UIOrderList",RRF_RT_REG_BINARY,nullptr,order,&size)==ERROR_SUCCESS&&size%sizeof(*order)==0){
        for(size_t i=0;i<size/sizeof(*order);++i){
            auto it=live.find(std::to_wstring(order[i]));
            if(it==live.end())continue;
            rows.push_back(std::move(it->second));
            live.erase(it);
        }
    }
    const bool ordered=live.empty();
    for(auto& item:live)rows.push_back(std::move(item.second));
    vector<wstring> captions;
    for(const auto& row:hidden.items)captions.push_back(normalized(nameOf(row.button)));
    auto aligned=alignHidden(rows,captions,ordered);
    if(extra&&rows.size()>hidden.items.size()){
        // Never infer which of several unmatched buttons belongs to a row.
        // A partial snapshot may be supplemented only when all UIA rows align.
        if(std::find(aligned.begin(),aligned.end(),-1)==aligned.end()){
            for(size_t i=0;i<rows.size();i++){
                if(std::find(aligned.begin(),aligned.end(),int(i))!=aligned.end())continue;
                const auto& item=rows[i];
                const auto& binding=item.binding;
                if(item.key.empty()||item.key.find_first_not_of(L"0123456789")!=wstring::npos||
                   (!binding.pid&&IsEqualGUID(binding.id.guidItem,GUID_NULL)))continue;
                const auto key="R"+utf8(item.key)+"-"+std::to_string(binding.pid)+"-"+
                    std::to_string(UINT_PTR(binding.id.hWnd))+"-"+std::to_string(binding.id.uID);
                extra->push_back({key,utf8(item.label),item.program==L"codex"&&*codexIcon?
                    string(codexIcon):cachedPng(root,item.key),binding});
            }
        }
    }
    for(size_t j=0;j<aligned.size();++j){
        if(aligned[j]<0)continue;
        const auto& match=rows[aligned[j]];
        const auto& key=hidden.items[j].key;
        if(bindings){
            if(match.binding.pid||!IsEqualGUID(match.binding.id.guidItem,GUID_NULL))(*bindings)[key]=match.binding;
        }else if(match.program==L"codex"&&*codexIcon)images[key]=codexIcon;
        else if(images[key].empty())images[key]=cachedPng(root,match.key);
        if(extra)(*extra).names[key]=utf8(match.label);
    }
}
void fillIcons(const Zone& primary,const Zone& hidden,ImageMap& images,TrayBindings* bindings=nullptr,Registered* extra=nullptr){
    auto complete=[&](){
        if(bindings||extra)return false;
        for(const auto zone:{&primary,&hidden})for(const auto& row:zone->items)if(images[row.key].empty())return false;
        return true;
    };
    if(complete())return;
    HKEY root=nullptr;
    if(RegOpenKeyExW(HKEY_CURRENT_USER,L"Control Panel\\NotifyIconSettings",0,KEY_READ,&root)!=ERROR_SUCCESS)return;
    auto rows=candidates(root);
    // If an elevated executable has old driver versions in the registry,
    // prefer Explorer's current order and coalesce by verified HWND + UID.
    ULONGLONG order[512]={};DWORD capacity=sizeof(order);
    if(RegGetValueW(root,nullptr,L"UIOrderList",RRF_RT_REG_BINARY,nullptr,order,&capacity)==ERROR_SUCCESS&&capacity%sizeof(*order)==0){
        std::map<wstring,int> rank;
        for(DWORD i=0;i<capacity/sizeof(*order);i++)rank[std::to_wstring(order[i])]=int(i);
        const auto byRank=[&](const CacheEntry& item){auto i=rank.find(item.key);return i==rank.end()?512:i->second;};
        std::stable_sort(rows.begin(),rows.end(),[&](auto& a,auto& b){return byRank(a)<byRank(b);});
    }
    std::map<std::pair<HWND,UINT>,wstring> confirmed;
    const auto index=owners();
    const auto until=GetTickCount64()+600;
    const bool collapsed=!IsWindowVisible(hidden.host)&&!IsRectEmpty(&primary.chevron);
    std::map<wstring,HiddenImage> live;
    auto seek=[&](const CacheEntry& entry,HWND hwnd){
        NOTIFYICONIDENTIFIER id={};
        id.cbSize=sizeof(id);id.guidItem=entry.guid;id.uID=entry.id;id.hWnd=hwnd;
        RECT box={};
        if(Shell_NotifyIconGetRect(&id,&box)!=S_OK||IsRectEmpty(&box))return;
        if(hwnd&&!confirmed.emplace(std::make_pair(hwnd,id.uID),entry.key).second)return;
        const Entry* current=nullptr;
        for(const auto zone:{&primary,&hidden})for(const auto& row:zone->items){
            const auto& r=row.image;
            if(IsRectEmpty(&r)||!PtInRect(&box,{(r.left+r.right)/2,(r.top+r.bottom)/2}))continue;
            if(current)return;
            current=&row;
        }
        TrayBinding binding{id,owner(hwnd)};
        if((bindings||extra)&&entry.guidOnly&&!entry.executable.empty()){
            // A GUID identifies the live Shell icon, not the menu owner.
            // Require one running process matching its registered executable.
            const auto found=index.find(leaf(entry.executable));
            if(found!=index.end())for(const auto& item:found->second){
                if(!sameProgram(item.path,entry.executable))continue;
                if(binding.pid&&binding.pid!=item.pid){binding.pid=0;binding.appWindow=nullptr;break;}
                binding.pid=item.pid;binding.appWindow=item.window;
            }
        }
        if(current){
            if(extra&&current->label.find_first_not_of(" \t")==string::npos){
                wstring app=entry.executable.substr(entry.executable.find_last_of(L"\\/")+1);
                if(auto dot=app.rfind(L'.');dot!=wstring::npos)app.resize(dot);
                extra->names[current->key]=utf8(app);
            }
            if(bindings){
                if(binding.pid&&!bindings->emplace(current->key,binding).second)
                    (*bindings)[current->key]={}; // Ambiguous owner.
            }else if(codexOwner(entry.executable)&&*codexIcon)images[current->key]=codexIcon;
            else if(images[current->key].empty())images[current->key]=cachedPng(root,entry.key);
            return;
        }
        if(!collapsed||!PtInRect(&primary.chevron,{(box.left+box.right)/2,(box.top+box.bottom)/2}))return;
        WCHAR tip[512]={},path[2048]={};
        DWORD bytes=sizeof(tip);
        RegGetValueW(root,entry.key.c_str(),L"InitialTooltip",RRF_RT_REG_SZ|RRF_ZEROONFAILURE,nullptr,tip,&bytes);
        bytes=sizeof(path);
        RegGetValueW(root,entry.key.c_str(),L"ExecutablePath",RRF_RT_REG_SZ|RRF_ZEROONFAILURE,nullptr,path,&bytes);
        wstring program=leaf(path);
        if(auto dot=program.rfind(L'.');dot!=wstring::npos)program.resize(dot);
        wstring label=tip;
        if(label.empty()||label.find_first_not_of(L" \t\r\n")==wstring::npos){
            label=entry.executable.substr(entry.executable.find_last_of(L"\\/")+1);
            if(auto dot=label.rfind(L'.');dot!=wstring::npos)label.resize(dot);
            if(program==L"weixin"||program==L"wechat")label=L"微信";
            else if(program==L"qq")label=L"QQ";
            else if(program==L"wallpaper32"||program==L"wallpaper64")label=L"Wallpaper Engine";
        }
        if(codexOwner(entry.executable)){label=L"Codex";program=L"codex";}
        else if(program==L"nvdisplay.container"||program==L"nvcontainer")label=L"NVIDIA 设置";
        else if(program==L"securityhealthsystray")label=L"Windows 安全中心";
        auto anchor=normalized(tip);
        // Weixin 4 registers with an empty tooltip. Its Chinese UIA caption
        // is a usable exact anchor even if unrelated tray entries moved.
        if(anchor.empty()&&(program==L"weixin"||program==L"wechat"))anchor=L"微信";
        const auto added=live.emplace(entry.key,HiddenImage{entry.key,anchor,normalized(program),binding,label});
        if(!added.second)added.first->second.binding={};
    };
    for(const auto& entry:rows){
        if(complete()||GetTickCount64()>until)break;
        if(entry.guidOnly)seek(entry,nullptr);
        else{
            const auto list=index.find(leaf(entry.executable));
            if(list!=index.end())for(const auto& item:list->second){
                if(GetTickCount64()>until)break;
                if(item.path.empty()||sameProgram(item.path,entry.executable))seek(entry,item.window);
            }
        }
    }
    if(collapsed&&!IsWindowVisible(hidden.host)&&(!bindings||GetTickCount64()<=until))
        fillCollapsed(root,hidden,live,images,bindings,extra);
    RegCloseKey(root);
}
