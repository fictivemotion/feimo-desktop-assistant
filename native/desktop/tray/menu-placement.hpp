#pragma once
// An optional per-invocation placement request. Coordinates arrive in physical
// screen pixels. Negative origins are normal on secondary monitors.
struct MenuAnchor {
    LONG left=0,right=0,y=0;
    bool present()const{return right>left;}
};
bool parseAnchor(string& key,MenuAnchor& anchor){
    const auto tab=key.find('\t');
    if(tab==string::npos)return !key.empty(); // Legacy request.
    if(tab==0)return false;
    LONG values[3]={};
    const char* p=key.data()+tab+1;
    const auto end=key.data()+key.size();
    for(int i=0;i<3;++i){
        const auto parsed=std::from_chars(p,end,values[i]);
        if(parsed.ec!=std::errc()||values[i]<=-1000000||values[i]>=1000000)return false;
        if(i==2){
            if(parsed.ptr!=end)return false;
        }else{
            if(parsed.ptr==end||*parsed.ptr!='\t')return false;
            p=parsed.ptr+1;
        }
    }
    if(values[1]<=values[0]||values[1]-values[0]>16384)return false;
    key.resize(tab);
    anchor={values[0],values[1],values[2]};
    return true;
}
POINT menuOrigin(const MenuAnchor& row,const RECT& work,LONG width,LONG height,LONG gap){
    const LONG xmin=work.left+gap,xmax=work.right-width-gap;
    const LONG ymin=work.top+gap,ymax=work.bottom-height-gap;
    const LONG right=row.right+gap,left=row.left-gap-width;
    const LONG x=right<=xmax?right:(left>=xmin?left:
        (row.left-work.left>work.right-row.right?left:right));
    return {std::clamp(x,xmin,std::max(xmin,xmax)),std::clamp(row.y,ymin,std::max(ymin,ymax))};
}
bool popupClass(const wstring& cls,LONG_PTR style,LONG_PTR extended){
    if(!(style&WS_POPUP)||(style&WS_CHILD)||(style&WS_CAPTION)==WS_CAPTION||(extended&WS_EX_APPWINDOW))return false;
    if(cls==L"#32768")return true;
    if(cls.rfind(L"Qt",0)==0&&cls.find(L"QWindowPopup")!=wstring::npos)return true;
    // Chromium uses the same prefix for ordinary windows. A bare class match
    // is insufficient to authorize moving a browser or a notification.
    return (cls==L"Chrome_WidgetWin_1"||cls==L"Chrome_WidgetWin_2")&&
        (extended&WS_EX_TOOLWINDOW)&&(extended&WS_EX_TOPMOST)&&!(style&WS_THICKFRAME);
}
bool send(const string& message);
struct MenuPlacement {
    MenuAnchor row;
    RECT work{};
    TrayBinding binding;
    vector<HWND> existing;
    HWND menu=nullptr;
    ULONGLONG firstSeen=0;
    std::atomic<bool> armed{false},cancelled{false},announced{false};
    HANDLE ready=nullptr;
    std::thread worker;
    inline static thread_local MenuPlacement* watching=nullptr;
#ifdef FEIMO_TRAY_TEST
    HDESK fixtureDesktop=nullptr;
#endif
    void finish(){
        if(!armed)cancelled=true;
        if(worker.joinable())worker.join();
    }
    ~MenuPlacement(){
        finish();
        if(ready)CloseHandle(ready);
    }
    void prepare(const MenuAnchor& request,const TrayBinding& source){
        RECT box={};
        if(!request.present())return;
#ifdef FEIMO_TRAY_TEST
        if(!fixtureDesktop&&!source.locate(box))return;
#else
        if(!source.locate(box))return;
#endif
        auto monitor=MonitorFromPoint({(request.left+request.right)/2,request.y},MONITOR_DEFAULTTONULL);
        MONITORINFO info={};info.cbSize=sizeof(info);
        if(!monitor||!GetMonitorInfoW(monitor,&info))return;
        row=request;work=info.rcWork;binding=source;
        ready=CreateEventW(nullptr,TRUE,FALSE,nullptr);
        if(!ready)return;
        try{worker=std::thread([this]{observe();});}
        catch(...){return;} // Placement is optional. Preserve the native action.
        if(WaitForSingleObject(ready,250)!=WAIT_OBJECT_0)cancelled=true;
    }
    void prepare(const MenuAnchor& request,const Zone& bar,const Zone& hidden,const Entry& item){
        if(!request.present())return;
        ImageMap unused;
        TrayBindings owners;
        fillIcons(bar,hidden,unused,&owners);
        auto found=owners.find(item.key);
        if(found!=owners.end())prepare(request,found->second);
    }
    static void CALLBACK onShow(HWINEVENTHOOK,DWORD event,HWND w,LONG object,LONG,DWORD,DWORD){
        if(!watching||!watching->armed||watching->cancelled||!w)return;
        if(event==EVENT_OBJECT_SHOW&&object!=OBJID_WINDOW)return;
        watching->place(w);
    }
    bool allowed(HWND w)const{
        if(!w||!binding.pid||owner(w)!=binding.pid||owner(binding.window())!=binding.pid||
           !IsWindowVisible(w)||IsIconic(w)||GetAncestor(w,GA_ROOT)!=w)return false;
        if(std::find(existing.begin(),existing.end(),w)!=existing.end())return false;
        const auto cls=windowClass(w);
        if(!popupClass(cls,GetWindowLongPtrW(w,GWL_STYLE),GetWindowLongPtrW(w,GWL_EXSTYLE)))return false;
        if(cls==L"#32768")return true;
        // Toolkit windows must appear on the tray thread or be owned by it.
        const auto thread=GetWindowThreadProcessId(binding.window(),nullptr);
        if(!thread)return false;
        auto ownerWindow=GetWindow(w,GW_OWNER);
        return GetWindowThreadProcessId(w,nullptr)==thread||
            (ownerWindow&&GetWindowThreadProcessId(ownerWindow,nullptr)==thread);
    }
    void place(HWND w){
        if((menu&&menu!=w)||!allowed(w))return;
        RECT r={};
        if(!GetWindowRect(w,&r))return;
        const LONG width=r.right-r.left,height=r.bottom-r.top;
        if(width<24||height<12||width>work.right-work.left||height>work.bottom-work.top)return;
        if(!menu){
            menu=w;firstSeen=GetTickCount64();
            announced=true;
#ifndef FEIMO_TRAY_TEST
            send("shown\n");
#endif
        }
        const auto dpi=GetDpiForWindow(w);
        auto point=menuOrigin(row,work,width,height,MulDiv(8,dpi?dpi:96,96));
        if(point.x==r.left&&point.y==r.top)return;
        // Do not resize, change focus/z-order, or block on a modal application.
        SetWindowPos(w,nullptr,point.x,point.y,0,0,SWP_NOACTIVATE|SWP_NOZORDER|
            SWP_NOOWNERZORDER|SWP_NOSIZE|SWP_ASYNCWINDOWPOS);
    }
    void observe(){
#ifdef FEIMO_TRAY_TEST
        if(fixtureDesktop&&!SetThreadDesktop(fixtureDesktop)){SetEvent(ready);return;}
#endif
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        watching=this;
        // OUTOFCONTEXT keeps the callback in this short-lived helper. Scope
        // both events to the target PID, never a global stream of window events.
        const auto popup=SetWinEventHook(EVENT_SYSTEM_MENUPOPUPSTART,EVENT_SYSTEM_MENUPOPUPSTART,
            nullptr,onShow,binding.pid,0,WINEVENT_OUTOFCONTEXT);
        const auto shown=SetWinEventHook(EVENT_OBJECT_SHOW,EVENT_OBJECT_SHOW,
            nullptr,onShow,binding.pid,0,WINEVENT_OUTOFCONTEXT);
        EnumWindows([](HWND w,LPARAM parameter)->BOOL{
            auto& self=*reinterpret_cast<MenuPlacement*>(parameter);
            if(owner(w)==self.binding.pid&&IsWindowVisible(w))self.existing.push_back(w);
            return TRUE;
        },reinterpret_cast<LPARAM>(this));
        SetEvent(ready);
        const auto end=GetTickCount64()+850;
        while(!cancelled&&GetTickCount64()<end){
            MsgWaitForMultipleObjects(0,nullptr,FALSE,menu?12:36,QS_ALLINPUT);
            MSG msg={};
            while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);}
            if(menu){
                if(!IsWindowVisible(menu)||GetTickCount64()-firstSeen>=92)break;
                // Retarget after DPI changes or a toolkit's final layout pass.
                place(menu);
            }
        }
        if(popup)UnhookWinEvent(popup);
        if(shown)UnhookWinEvent(shown);
        watching=nullptr;
        // Keep the associated Dock panel alive only while its app-owned menu
        // remains visible. Both the hook and adjustment window have ended.
        while(menu&&!cancelled&&GetTickCount64()-firstSeen<30000&&
              IsWindowVisible(menu)&&owner(menu)==binding.pid)Sleep(55);
    }
};
