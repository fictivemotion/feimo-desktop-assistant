#pragma once
#include <tlhelp32.h>

// WeChat's tray mode hides its top-level window, so the Dock's task-list
// enumeration cannot tell an absent application from a background instance.
namespace dock_wechat {
enum Status { Unknown=-1, Absent=0, Activated=1, Background=2, NotForeground=3 };
inline bool executable(const std::wstring& file){
    const auto start=file.find_last_of(L"\\/");
    const auto name=file.c_str()+(start==std::wstring::npos?0:start+1);
    return !_wcsicmp(name,L"Weixin.exe")||!_wcsicmp(name,L"WeChat.exe");
}
inline bool clients(std::vector<DWORD>& pids){
    DWORD current=0;
    if(!ProcessIdToSessionId(GetCurrentProcessId(),&current))return false;
    const auto snapshot=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
    if(snapshot==INVALID_HANDLE_VALUE)return false;
    PROCESSENTRY32W process={};
    process.dwSize=sizeof(process);
    bool certain=true;
    BOOL more=Process32FirstW(snapshot,&process);
    while(more){
        if(executable(process.szExeFile)){
            DWORD session=0;
            if(!ProcessIdToSessionId(process.th32ProcessID,&session))certain=false;
            else if(session==current)pids.push_back(process.th32ProcessID);
        }
        more=Process32NextW(snapshot,&process);
    }
    const bool complete=GetLastError()==ERROR_NO_MORE_FILES;
    CloseHandle(snapshot);
    return certain&&complete;
}
inline bool qtWindow(const wchar_t* name){
    if(wcsncmp(name,L"Qt",2))return false;
    const auto begin=name+2;
    auto p=begin;
    while(*p>=L'0'&&*p<=L'9')++p;
    return p>begin&&!wcscmp(p,L"QWindowIcon");
}
inline bool mainCaption(const wchar_t* name){
    for(const auto base:{L"微信",L"Weixin",L"WeChat"}){
        const auto size=wcslen(base);
        if(_wcsnicmp(name,base,size))continue;
        auto p=name+size;
        if(!*p)return true;
        while(*p==L' ')++p;
        if(*p!=L'(')continue;
        auto start=++p;
        while(*p>=L'0'&&*p<=L'9')++p;
        if(p>start&&*p==L')'&&!p[1])return true;
    }
    return false;
}
struct Match {
    HWND window=nullptr;
    DWORD pid=0;
    int rank=0;
    long long area=0;
};
inline Match inspect(HWND w,DWORD pid){
    DWORD current=0;
    if(!GetWindowThreadProcessId(w,&current)||current!=pid||GetWindow(w,GW_OWNER))return {};
    // A hidden Qt HWND is not a live chat UI. Only the app can reconstruct
    // its input state, modal stack and backing store after a tray close.
    if(!IsWindowVisible(w)||!IsWindowEnabled(w)||IsIconic(w))return {};
    if(GetWindowLongPtrW(w,GWL_EXSTYLE)&(WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE))return {};
    wchar_t cls[96]={};
    if(!GetClassNameW(w,cls,ARRAYSIZE(cls)))return {};
    const bool legacy=!wcscmp(cls,L"WeChatMainWndForPC");
    if(!legacy&&!qtWindow(cls))return {};
    RECT rect={};
    if(!GetWindowRect(w,&rect))return {};
    const auto width=rect.right-rect.left,height=rect.bottom-rect.top;
    if(!legacy){
        // The small Qt login window can have the exact same class, title
        // and process as the real chat window. Never restore it by accident.
        const auto style=GetWindowLongPtrW(w,GWL_STYLE);
        const auto dpi=GetDpiForWindow(w);
        if(!dpi||!(style&WS_MINIMIZEBOX)||!(style&(WS_MAXIMIZEBOX|WS_THICKFRAME))||
           width<MulDiv(520,dpi,96)||height<MulDiv(360,dpi,96))return {};
        wchar_t caption[40]={};
        if(!GetWindowTextW(w,caption,ARRAYSIZE(caption))||!mainCaption(caption))return {};
    }
    DWORD cloaked=0;
    if(SUCCEEDED(DwmGetWindowAttribute(w,DWMWA_CLOAKED,&cloaked,sizeof(cloaked)))&&cloaked)return {};
    return {w,pid,1,static_cast<long long>(width)*height};
}
inline Match findWindow(const std::vector<DWORD>& pids){
    struct Search { const std::vector<DWORD>& pids; Match best; } search{pids,{}};
    EnumWindows([](HWND w,LPARAM data)->BOOL{
        auto& state=*reinterpret_cast<Search*>(data);
        DWORD pid=0;
        GetWindowThreadProcessId(w,&pid);
        if(std::find(state.pids.begin(),state.pids.end(),pid)==state.pids.end())return TRUE;
        const auto match=inspect(w,pid);
        if(match.rank>state.best.rank||(match.rank==state.best.rank&&match.area>state.best.area))state.best=match;
        return TRUE;
    },reinterpret_cast<LPARAM>(&search));
    return search.best;
}
inline bool stillOwned(const Match& match){
    DWORD pid=0;
    return match.window&&GetWindowThreadProcessId(match.window,&pid)&&pid==match.pid;
}
inline int restore(const Match& match){
    if(!match.window||!inspect(match.window,match.pid).window)return Background;
    const auto w=match.window;
    if(!stillOwned(match)||!IsWindowVisible(w)||!IsWindowEnabled(w)||IsIconic(w))return Background;
    if(GetForegroundWindow()==w||SetForegroundWindow(w))return Activated;
    return NotForeground;
}
inline int activate(){
    std::vector<DWORD> pids;
    const bool certain=clients(pids);
    if(pids.empty())return certain?Absent:Unknown;
    return restore(findWindow(pids));
}
} // namespace dock_wechat
