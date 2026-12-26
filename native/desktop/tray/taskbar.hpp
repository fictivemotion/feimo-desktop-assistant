#pragma once

// Included inside namespace tray. The helper lives outside Electron so that
// even an unexpected exit of the Dock closes the pipe and restores Explorer.
namespace taskbar {
struct Target {
    DWORD parent=0;
    POINT center{};
};
bool parse(const string& command,Target& target){
    if(command.compare(0,5,"edge\t"))return false;
    auto cursor=command.data()+5;
    const auto end=command.data()+command.size();
    auto read=[&](auto& n,bool last){
        const auto result=std::from_chars(cursor,end,n);
        if(result.ec!=std::errc{})return false;
        cursor=result.ptr;
        return last?cursor==end:cursor<end&&*cursor++=='\t';
    };
    return read(target.parent,false)&&target.parent&&read(target.center.x,false)&&read(target.center.y,true);
}
bool bottomEdge(RECT screen,RECT bar){
    const LONG height=bar.bottom-bar.top;
    return height>0&&height<(screen.bottom-screen.top)/2&&
        bar.top>=screen.bottom-height-3&&bar.top<=screen.bottom+3&&
        bar.left<=screen.left+3&&bar.right>=screen.right-3;
}
HWND findDock(DWORD pid){
    HWND w=nullptr;
    while((w=FindWindowExW(nullptr,w,L"FeimoCommunityDock",nullptr)))if(owner(w)==pid)return w;
    return nullptr;
}
HWND findBar(POINT point,DWORD shell){
    MONITORINFO display={sizeof(display)};
    const auto monitor=MonitorFromPoint(point,MONITOR_DEFAULTTONULL);
    if(!monitor||!shell||!GetMonitorInfoW(monitor,&display))return nullptr;
    for(auto cls:{L"Shell_TrayWnd",L"Shell_SecondaryTrayWnd"}){
        HWND bar=nullptr;RECT bounds{};
        while((bar=FindWindowExW(nullptr,bar,cls,nullptr))){
            if(owner(bar)==shell&&GetWindowRect(bar,&bounds)&&bottomEdge(display.rcMonitor,bounds))return bar;
        }
    }
    return nullptr;
}
bool automatic(){
    APPBARDATA data={};data.cbSize=sizeof(data);
    data.hWnd=FindWindowW(L"Shell_TrayWnd",nullptr);
    return data.hWnd&&(SHAppBarMessage(ABM_GETSTATE,&data)&ABS_AUTOHIDE)!=0;
}
constexpr auto mark=L"Feimo.Dock.AutoHide.Owner";
bool orphan(HANDLE value){
    const auto id=ULONG_PTR(value);
    if(!id||id>MAXDWORD)return false;
    HANDLE prior=OpenProcess(SYNCHRONIZE,FALSE,static_cast<DWORD>(id));
    if(!prior)return GetLastError()==ERROR_INVALID_PARAMETER;
    const bool exited=WaitForSingleObject(prior,0)==WAIT_OBJECT_0;
    CloseHandle(prior);
    return exited;
}
struct Lease {
    HWND bar=nullptr;
    DWORD shell=0;
    HANDLE token=nullptr;
    bool owns()const{
        return bar&&owner(bar)==shell&&GetPropW(bar,mark)==token;
    }
    void release(){
        if(owns()){
            // The initial hide may still be queued on the shell thread.
            // Always queue its matching restore, even for a very fast exit.
            ShowWindowAsync(bar,SW_SHOWNOACTIVATE);
            RemovePropW(bar,mark);
        }
        bar=nullptr;
    }
    ~Lease(){release();}
    void sync(HWND next,DWORD pid){
        if(bar&&(bar!=next||shell!=pid||!owns()))release();
        if(!next)return;
        if(!bar){
            const HANDLE current=GetPropW(next,mark);
            // Leave another Dock's lease and windows hidden by other tools alone.
            if(current&&current!=token&&!orphan(current))return;
            if(!current&&!IsWindowVisible(next))return;
            if(!SetPropW(next,mark,token))return;
            bar=next;shell=pid;
        }
        if(IsWindowVisible(bar))ShowWindowAsync(bar,SW_HIDE);
    }
};
// The callback runs on the helper's own message thread. Recheck the auto-hide
// preference before hiding a window Explorer has decided to show again.
static HWND watched=nullptr;
static bool refresh=false;
void CALLBACK shown(HWINEVENTHOOK,DWORD,HWND w,LONG object,LONG child,DWORD,DWORD){
    if(w==watched&&object==OBJID_WINDOW&&child==CHILDID_SELF)refresh=true;
}
int guard(const string& request,HANDLE pipe){
    Target target;
    if(!parse(request,target))return 1;
    const auto process=OpenProcess(SYNCHRONIZE,FALSE,target.parent);
    if(!process)return 1;
    Lease lease;
    lease.token=reinterpret_cast<HANDLE>(ULONG_PTR(target.parent));
    HWINEVENTHOOK hook=nullptr;
    DWORD hooked=0;
    HWND dock=nullptr;
    const auto start=GetTickCount64();
    ULONGLONG next=0;
    for(;;){
        DWORD bytes=0;
        if(!PeekNamedPipe(pipe,nullptr,0,nullptr,&bytes,nullptr)||bytes||
           WaitForSingleObject(process,0)!=WAIT_TIMEOUT)break;
        const auto now=GetTickCount64();
        if(!dock)dock=findDock(target.parent);
        if(!dock){
            if(now-start>6000)break;
        }else if(owner(dock)!=target.parent)break;
        else if(refresh||now>=next){
            refresh=false;next=now+1500;
            DWORD shell=owner(GetShellWindow());
            HWND bar=shell&&automatic()?findBar(target.center,shell):nullptr;
            if(hooked!=shell){
                if(hook)UnhookWinEvent(hook);
                hook=shell?SetWinEventHook(EVENT_OBJECT_SHOW,EVENT_OBJECT_SHOW,nullptr,shown,
                    shell,0,WINEVENT_OUTOFCONTEXT|WINEVENT_SKIPOWNPROCESS):nullptr;
                hooked=shell;
            }
            lease.sync(bar,shell);
            watched=lease.bar;
        }
        const auto result=MsgWaitForMultipleObjects(1,&process,FALSE,dock?350:80,QS_ALLINPUT);
        if(result==WAIT_OBJECT_0||result==WAIT_FAILED)break;
        if(result==WAIT_OBJECT_0+1){
            MSG msg{};
            while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
                TranslateMessage(&msg);DispatchMessageW(&msg);
            }
        }
    }
    if(hook)UnhookWinEvent(hook);
    lease.release();
    CloseHandle(process);
    return 0;
}
}
