#include <windows.h>
#include <windowsx.h>
#include <objbase.h>
#include <gdiplus.h>
#include <shellapi.h>
#include <shellscalingapi.h>
#include <appmodel.h>
#include <chrono>
#include <memory>
#include <string>
#include "thumbnail.hpp"
#include "exclusions.hpp"
using namespace Gdiplus;
using namespace scene;
using std::wstring;
using std::vector;
using std::unique_ptr;
using std::make_unique;

namespace {
double ms(){
    return std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count();
}
struct Task {
    HWND window=nullptr;
    DWORD pid=0;
    wstring app,caption,program;
    struct Member {
        HWND window;
        DWORD pid;
        bool valid()const{
            DWORD current=0;
            if(!GetWindowThreadProcessId(window,&current)||current!=pid||!IsWindowVisible(window))return false;
            DWORD cloaked=0;
            return FAILED(DwmGetWindowAttribute(window,DWMWA_CLOAKED,&cloaked,sizeof(cloaked)))||!cloaked;
        }
    };
    vector<Member> members;
    int member=0;
    live::Thumbnail preview;
    vector<DWORD> iconPixels;
    unique_ptr<Bitmap> art;
    Spring hover;
    Pose pose{};
    bool valid()const{return Member{window,pid}.valid();}
    void clearPreview(){
        preview.reset();preview.source={1600,1000};art.reset();iconPixels.clear();caption.clear();
    }
    void selectMember(int index){
        if(members.empty())return;
        member=wrap(index,int(members.size()));
        auto next=members[member];
        if(window!=next.window||pid!=next.pid){
            clearPreview();window=next.window;pid=next.pid;
        }
    }
    bool prune(){
        if(members.empty())return valid();
        std::erase_if(members,[](auto& m){return !m.valid();});
        if(members.empty())return false;
        auto current=std::find_if(members.begin(),members.end(),[&](const auto& m){return m.window==window&&m.pid==pid;});
        selectMember(current==members.end()?0:int(current-members.begin()));return true;
    }
    wstring title(HWND hwnd)const{
        wchar_t text[160]{};
        if(!live::excluded(hwnd))GetWindowTextW(hwnd,text,ARRAYSIZE(text));
        return *text?text:(program.empty()?L"应用窗口":program);
    }
    void loadIcon(HICON supplied=nullptr){
        if(caption.empty())caption=title(window);
        if(art)return;
        HICON source=supplied;
        if(!source){
            DWORD_PTR result=0;
            SendMessageTimeoutW(window,WM_GETICON,ICON_BIG,0,SMTO_ABORTIFHUNG|SMTO_BLOCK,20,&result);
            source=reinterpret_cast<HICON>(result?result:GetClassLongPtrW(window,GCLP_HICON));
            if(!source)source=reinterpret_cast<HICON>(GetClassLongPtrW(window,GCLP_HICONSM));
            if(!source)source=LoadIconW(nullptr,IDI_APPLICATION);
        }
        // Resolve alpha for both classic mask icons and modern RGBA icons.
        constexpr int side=96;
        BITMAPINFO info{};
        info.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
        info.bmiHeader.biWidth=side;info.bmiHeader.biHeight=-side;
        info.bmiHeader.biPlanes=1;info.bmiHeader.biBitCount=32;
        HDC dc=CreateCompatibleDC(nullptr);
        if(!dc)return;
        void* buf=nullptr;
        auto dib=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&buf,nullptr,0);
        if(!dib||!buf){DeleteDC(dc);return;}
        auto old=SelectObject(dc,dib);
        auto* pixels=static_cast<DWORD*>(buf);
        std::fill_n(pixels,side*side,0u);
        DrawIconEx(dc,0,0,source,side,side,0,nullptr,DI_NORMAL);
        GdiFlush();
        iconPixels.assign(pixels,pixels+side*side);
        std::fill_n(pixels,side*side,0xffffffffu);
        DrawIconEx(dc,0,0,source,side,side,0,nullptr,DI_NORMAL);
        GdiFlush();
        for(int i=0;i<side*side;++i){
            auto& bgra=iconPixels[i];
            const int alpha=255-std::clamp(int(pixels[i]&255)-int(bgra&255),0,255);
            bgra=(bgra&0x00ffffff)|(DWORD(alpha)<<24);
        }
        SelectObject(dc,old);DeleteObject(dib);DeleteDC(dc);
        art=make_unique<Bitmap>(side,side,side*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(iconPixels.data()));
    }
};
using Tasks=vector<unique_ptr<Task>>;
void admit(Tasks& list,unique_ptr<Task> task){
    const Task::Member child{task->window,task->pid};
    auto existing=std::find_if(list.begin(),list.end(),[&](const auto& item){return item->app==task->app;});
    if(existing!=list.end()){(*existing)->members.push_back(child);return;}
    task->members.push_back(child);
    list.push_back(std::move(task));
}
BOOL CALLBACK collect(HWND window,LPARAM param){
    if(!IsWindowVisible(window)||window==GetShellWindow())return TRUE;
    const LONG_PTR style=GetWindowLongPtrW(window,GWL_EXSTYLE);
    if((style&(WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE))||
        (GetWindow(window,GW_OWNER)&&!(style&WS_EX_APPWINDOW)))return TRUE;
    auto task=make_unique<Task>();
    task->window=window;
    if(!GetWindowThreadProcessId(window,&task->pid)||task->pid==GetCurrentProcessId()||!task->valid())return TRUE;
    if(!GetWindowTextLengthW(window)&&!(style&WS_EX_APPWINDOW))return TRUE;
    auto& list=*reinterpret_cast<Tasks*>(param);
    auto program=exclusions::identify(window,task->pid);
    task->app=std::move(program.key);task->program=std::move(program.label);
    admit(list,std::move(task));
    return TRUE;
}
}
#include "paint.hpp"

namespace {
constexpr UINT_PTR animate=1,watch=2;
struct Stage {
    HWND host=nullptr;
    live::Canvas canvas;
    Frame frame;
    Tasks tasks,hidden;
    exclusions::Store prefs;
    bool menuOpen=false;
    Panel panel,capacity;
    int focus=0,hot=-1,down=-1,offset=0;
    Wheel wheel;
    Spring scroll;
    bool motion=true,active=false,leaving=false,moving=false,tracking=false,keyboard=false;
    double opened=0,exitAt=0,last=0;
    HWND chosen=nullptr;
    DWORD chosenPid=0;
    HANDLE timer=nullptr;
    int interval=15;
    ~Stage(){if(timer)CloseHandle(timer);}
    Layout layout()const{return {panel,int(tasks.size())};}
    void wake(){
        if(moving)return;
        last=ms();moving=true;
        LARGE_INTEGER due{};due.QuadPart=-10000;
        if(!timer||!SetWaitableTimer(timer,&due,interval,nullptr,nullptr,FALSE))SetTimer(host,animate,15,nullptr);
    }
    void sleep(){
        if(timer)CancelWaitableTimer(timer);
        KillTimer(host,animate);moving=false;
    }
    void close(bool cancel=true){
        if(menuOpen)EndMenu();
        if(cancel)chosen=nullptr;
        if(leaving)return;
        leaving=true;exitAt=ms();wake();
    }
    void choose(int index){
        if(tasks.empty()&&!prefs.items.empty()){
            auto b=restoreButton(panel);context(-1,{LONG(panel.x+b.cx()),LONG(panel.y+b.cy())});return;
        }
        if(index<0||index>=int(tasks.size())||leaving)return;
        auto& task=*tasks[index];
        if(!task.valid()){close();return;}
        chosen=task.window;chosenPid=task.pid;
        close(false);
    }
    void move(int steps,bool fromKey=true){
        int count=int(tasks.size());
        if(count<2||leaving||!steps)return;
        focus=wrap(focus+steps,count);
        if(layout().cyclic())offset+=steps;
        hot=-1;keyboard=fromKey||!layout().cyclic();wake();
    }
    void select(int index){
        if(index<0||index>=int(tasks.size())||leaving)return;
        int n=int(tasks.size());
        int delta=index-focus;
        if(std::abs(delta)>n/2)delta+=delta<0?n:-n;
        if(delta)move(delta);
        else{keyboard=true;wake();}
    }
    void cycle(int sign){
        if(tasks.empty()||leaving)return;
        auto& task=*tasks[focus];
        if(task.members.size()<2)return;
        task.selectMember(task.member+sign);
        hot=-1;keyboard=true;wake();
    }
    void filter(){
        std::erase_if(tasks,[&](auto& t){
            if(prefs.index(t->app)<0)return false;
            t->clearPreview();t->pose={};hidden.push_back(std::move(t));return true;
        });
    }
    void reflow(const wstring& keep){
        const auto found=std::find_if(tasks.begin(),tasks.end(),[&](const auto& t){return t->app==keep;});
        if(found!=tasks.end())focus=int(found-tasks.begin());
        else focus=std::clamp(focus,0,std::max(0,int(tasks.size())-1));
        if(capacity.h>1){
            panel=withCount(capacity,int(tasks.size()));canvas.panel=panel;frame.open(panel);
        }
        hot=down=-1;offset=focus;scroll={float(focus),0};wheel={};
        keyboard=false;wake();
    }
    bool exclude(int index){
        if(index<0||index>=int(tasks.size()))return false;
        auto& target=*tasks[index];
        const exclusions::Program app{target.app,target.program};
        if(!prefs.change(&app))return false;
        const auto keep=tasks[focus]->app;
        filter();reflow(keep);return true;
    }
    bool restore(int item){
        if(!prefs.change(nullptr,item))return false;
        wstring selected=tasks.empty()?L"":tasks[focus]->app;
        std::erase_if(hidden,[&](auto& t){
            if(prefs.index(t->app)>=0)return false;
            if(t->prune()){
                if(item>=0)selected=t->app;
                tasks.push_back(std::move(t));
            }
            return true;
        });
        reflow(selected);
        if(tasks.empty()&&prefs.items.empty())close();
        return true;
    }
    enum : UINT {hideGroup=1,restoreAll=2,restoreFirst=100,memberFirst=0x8000};
    HMENU popup(int index){
        HMENU menu=CreatePopupMenu();if(!menu)return nullptr;
        const bool valid=index>=0&&index<int(tasks.size());
        if(valid){
            const auto& task=*tasks[index];
            if(task.members.size()>1){
                auto submenu=CreatePopupMenu();
                for(UINT i=0;i<task.members.size()&&i<0x7fff;i++){
                    auto text=exclusions::menuLabel(task.title(task.members[i].window));
                    AppendMenuW(submenu,MF_STRING|(i==UINT(task.member)?MF_CHECKED:0),memberFirst+i,text.c_str());
                }
                AppendMenuW(menu,MF_POPUP,UINT_PTR(submenu),L"切换窗口");
                AppendMenuW(menu,MF_SEPARATOR,0,nullptr);
            }
            AppendMenuW(menu,MF_STRING,hideGroup,L"不在多任务中显示");
        }
        if(!prefs.items.empty()){
            auto submenu=valid?CreatePopupMenu():menu;
            for(UINT i=0;i<prefs.items.size()&&i<memberFirst-restoreFirst;i++){
                const auto text=exclusions::menuLabel(prefs.items[i].label);
                AppendMenuW(submenu,MF_STRING,restoreFirst+i,text.c_str());
            }
            AppendMenuW(submenu,MF_SEPARATOR,0,nullptr);
            AppendMenuW(submenu,MF_STRING,restoreAll,L"全部重新显示");
            if(valid)AppendMenuW(menu,MF_POPUP,UINT_PTR(submenu),L"重新显示");
        }
        return menu;
    }
    bool command(int index,UINT action){
        if(action==hideGroup)return exclude(index);
        if(action==restoreAll)return restore(-1);
        if(action>=restoreFirst&&action<memberFirst)return restore(int(action-restoreFirst));
        if(action>=memberFirst&&index>=0&&index<int(tasks.size())){
            auto& group=*tasks[index];
            if(action-memberFirst>=group.members.size())return false;
            group.selectMember(int(action-memberFirst));choose(index);
        }
        return true;
    }
    void context(int index,POINT location){
        if(leaving||menuOpen||(index<0&&!tasks.empty()))return;
        auto menu=popup(index);
        if(!menu)return;
        menuOpen=true;
        const UINT action=TrackPopupMenuEx(menu,TPM_RIGHTBUTTON|TPM_RETURNCMD|TPM_NONOTIFY|TPM_WORKAREA,
            location.x,location.y,host,nullptr);
        DestroyMenu(menu);
        if(action&&!leaving&&!command(index,action)){
            MessageBoxW(host,L"无法保存多任务显示设置，原来的选择已保留。",L"FeiMo助手台前调度",MB_OK|MB_ICONWARNING);
        }
        menuOpen=false;down=-1;
        if(!leaving&&active&&GetForegroundWindow()!=host)close();
        if(!leaving)wake();
    }
    int hit(float x,float y)const{
        if(tasks.empty())return !prefs.items.empty()&&restoreButton(panel).hit(x,y)?0:-1;
        if(layout().opacity(y)<.08f)return -1;
        for(int i=0;i<int(tasks.size());++i)if(tasks[i]->pose.hit(x,y,panel.unit))return i;
        return -1;
    }
    void shape(){
        // HTTRANSPARENT alone only skips other windows in the same thread.
        // Restrict the actual HWND to each rendered silhouette plus its shadow.
        HRGN regions=CreateRectRgn(0,0,0,0);
        if(!regions)return;
        auto join=[&](HRGN part){
            if(!part)return;
            CombineRgn(regions,regions,part,RGN_OR);
            DeleteObject(part);
        };
        const float u=panel.unit;
        if(tasks.empty()&&!prefs.items.empty()){
            auto b=restoreButton(panel);
            join(CreateRoundRectRgn(int(b.x),int(b.y),int(b.x+b.w+1),int(b.y+b.h+1),int(b.h),int(b.h)));
        }
        for(const auto& task:tasks){
            const auto& p=task->pose;
            if(p.alpha<.01f)continue;
            Box b=p.box;
            const float left=b.x-11*u,right=b.x+b.w+11*u;
            const float t=b.y-8*u,bottom=b.y+b.h+15*u;
            POINT corners[]={{LONG(left),LONG(t)},{LONG(right),LONG(t+p.tilt*(p.eye-b.y))},
                {LONG(right),LONG(bottom-p.tilt*(b.y+b.h-p.eye))},{LONG(left),LONG(bottom)}};
            join(CreatePolygonRgn(corners,4,WINDING));
            auto icon=p.badge(u);
            join(CreateRoundRectRgn(int(icon.x-4*u),int(icon.y-4*u),int(icon.x+icon.w+4*u),
                int(icon.y+icon.h+6*u),int(14*u),int(14*u)));
        }
        if(!SetWindowRgn(host,regions,FALSE))DeleteObject(regions);
    }
    bool update(double now){
        const auto view=layout();
        const float dt=float((now-last)*.001);last=now;
        const float phase=sat(float(now-exitAt)/210.f);
        const float exit=leaving?(motion?phase*phase:1.f):0;
        if(exit>=1){PostQuitMessage(0);return false;}
        bool ongoing=leaving;
        const bool gliding=scroll.step(float(offset),dt,scrollSpeed,motion);
        ongoing|=gliding;
        if(!gliding&&view.count>0){
            offset=wrap(offset,view.count);
            scroll.at=float(offset);
        }
        for(int i=0;i<view.count;++i){
            auto& task=*tasks[i];
            if(!view.within(i,scroll.at)){
                task.pose={};task.hover={};
                task.preview.reset();
                continue;
            }
            const float reveal=motion?view.reveal(i,scroll.at,float(now-opened)):1;
            ongoing|=reveal<1;
            const bool hovered=i==hot||((keyboard||gliding)&&i==focus);
            ongoing|=task.hover.step(hovered?1.f:0.f,dt,28,motion);
            task.loadIcon();task.preview.open(canvas,task.window,task.pid);
            const auto size=task.preview.source;
            auto p=view.pose(i,scroll.at,float(size.cx)/size.cy,task.hover.at,reveal);
            if(canvas.flat||!task.preview.image)p.tilt=0;
            if(task.preview.thumb)p.alpha*=view.opacity(p.box.cy());
            if(leaving){
                if(task.window==chosen){p.box=p.box.scale(1+.09f*exit);p.tilt*=1-exit;}
                else{p.box.y+=panel.unit*39*exit;p.box=p.box.scale(1-.12f*exit);}
                p.alpha*=1-exit;
            }
            task.pose=p;task.preview.show(canvas,p,view.sigma(p.box.cy()));
        }
        return ongoing;
    }
    void render(){
        const bool ongoing=update(ms());
        frame.compose(canvas,tasks,layout());
        canvas.present();shape();
        if(!ongoing)sleep();
    }
    void inspect(){
        if(leaving)return;
        DWORD available=0;
        if(!PeekNamedPipe(GetStdHandle(STD_INPUT_HANDLE),nullptr,0,nullptr,&available,nullptr)||available){
            close();return;
        }
        if(menuOpen)return;
        if(!active&&ms()-opened>400){
            POINT p{};
            GetCursorPos(&p);ScreenToClient(host,&p);
            if((GetAsyncKeyState(VK_LBUTTON)&0x8000)&&hit(float(p.x),float(p.y))<0){close();return;}
        }
        for(auto& entry:tasks){
            auto& task=*entry;auto& pv=task.preview;
            if(task.pose.alpha<.01f||pv.blocked)continue;
            if(live::excluded(task.window)){pv.reset();pv.blocked=true;wake();}
            else if(pv.image&&IsIconic(task.window)){pv.reset();wake();}
            else if(!pv.tried&&!pv.thumb&&!pv.image&&pv.waiting&&GetTickCount64()-pv.waiting>=280)wake();
            else if(pv.tried&&!pv.job&&!IsIconic(task.window)&&GetTickCount64()>=pv.refresh){
                pv.tried=false;wake();
            }
        }
        if(tasks.empty()){if(prefs.items.empty())close();return;}
        const auto size=tasks.size();
        const wstring prior=tasks[focus]->app;
        bool changed=false;
        std::erase_if(tasks,[&](const auto& task){
            if(task->pose.alpha<.01f&&IsWindow(task->window))return false;
            const auto n=task->members.size();
            bool keep=task->prune();changed|=task->members.size()!=n;
            return !keep;
        });
        if(size!=tasks.size()){
            if(tasks.empty()&&prefs.items.empty()){close();return;}
            reflow(prior);
        }else if(changed)wake();
    }
    LRESULT receive(UINT msg,WPARAM wp,LPARAM lp){
        switch(msg){
        case live::ready:if(!leaving)wake();return 0;
        case WM_ERASEBKGND:return 1;
        case WM_PAINT:ValidateRect(host,nullptr);return 0;
        case WM_NCHITTEST:{
            POINT p{GET_X_LPARAM(lp),GET_Y_LPARAM(lp)};
            ScreenToClient(host,&p);
            return hit(float(p.x),float(p.y))<0?HTTRANSPARENT:HTCLIENT;
        }
        case WM_ACTIVATE:
            if(LOWORD(wp)!=WA_INACTIVE)active=true;
            else if(active&&!menuOpen)close();
            return 0;
        case WM_TIMER:if(wp==animate)render();else if(wp==watch)inspect();return 0;
        case WM_MOUSEMOVE:{
            if(!tracking){TRACKMOUSEEVENT e{sizeof(e),TME_LEAVE,host,0};TrackMouseEvent(&e);tracking=true;}
            const auto next=hit(float(GET_X_LPARAM(lp)),float(GET_Y_LPARAM(lp)));
            if(next!=hot||keyboard){hot=next;keyboard=false;wake();}
            SetCursor(LoadCursorW(nullptr,IDC_HAND));return 0;
        }
        case WM_MOUSELEAVE:tracking=false;hot=-1;wake();return 0;
        case WM_RBUTTONUP:{
            POINT point{GET_X_LPARAM(lp),GET_Y_LPARAM(lp)};
            int target=hit(float(point.x),float(point.y));ClientToScreen(host,&point);
            if(target>=0)context(target,point);
            return 0;
        }
        case WM_CONTEXTMENU:{
            POINT point{GET_X_LPARAM(lp),GET_Y_LPARAM(lp)};
            if(point.x==-1&&point.y==-1){
                auto b=tasks.empty()?restoreButton(panel):tasks[focus]->pose.box;
                context(focus,{LONG(panel.x+b.cx()),LONG(panel.y+b.cy())});
            }else{
                auto p=point;ScreenToClient(host,&p);context(hit(float(p.x),float(p.y)),point);
            }
            return 0;
        }
        case WM_LBUTTONDOWN:down=hit(float(GET_X_LPARAM(lp)),float(GET_Y_LPARAM(lp)));return 0;
        case WM_LBUTTONUP:{
            const int target=hit(float(GET_X_LPARAM(lp)),float(GET_Y_LPARAM(lp)));
            if(target>=0&&target==down){
                if(wp&MK_SHIFT)select(target);else choose(target);
            }
            down=-1;return 0;
        }
        case WM_MOUSEWHEEL:case WM_MOUSEHWHEEL:
            move(wheel.feed(GET_WHEEL_DELTA_WPARAM(wp),msg==WM_MOUSEHWHEEL),false);
            return 0;
        case WM_KEYDOWN:
            if(wp==VK_ESCAPE)close();
            else if(wp==VK_APPS||(wp==VK_F10&&GetKeyState(VK_SHIFT)<0))return receive(WM_CONTEXTMENU,0,-1);
            else if(wp==VK_RETURN||wp==VK_SPACE)choose(focus);
            else if(wp==VK_LEFT||wp==VK_RIGHT)cycle(wp==VK_LEFT?-1:1);
            else if(wp==VK_UP||wp==VK_DOWN||wp==VK_TAB)move((wp==VK_UP||(wp==VK_TAB&&GetKeyState(VK_SHIFT)<0))?-1:1);
            else if(wp==VK_HOME||wp==VK_END)select(wp==VK_HOME?0:int(tasks.size())-1);
            else if(wp>='1'&&wp<='9'&&wp-'1'<tasks.size())choose(int(wp-'1'));
            return 0;
        case WM_DPICHANGED:case WM_DISPLAYCHANGE:case WM_CLOSE:close();return 0;
        case WM_DESTROY:PostQuitMessage(0);return 0;
        }
        return DefWindowProcW(host,msg,wp,lp);
    }
    static LRESULT CALLBACK proc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
        auto* self=reinterpret_cast<Stage*>(GetWindowLongPtrW(hwnd,GWLP_USERDATA));
        if(self)return self->receive(msg,wp,lp);
        return DefWindowProcW(hwnd,msg,wp,lp);
    }
    int run(POINT anchor,bool flat,const wstring& file){
        HMONITOR monitor=MonitorFromPoint(anchor,MONITOR_DEFAULTTONEAREST);
        MONITORINFO info{};info.cbSize=sizeof(info);
        if(!GetMonitorInfoW(monitor,&info))return 1;
        auto r=info.rcWork;
        UINT x=96,y=96;
        GetDpiForMonitor(monitor,MDT_EFFECTIVE_DPI,&x,&y);
        EnumWindows(collect,reinterpret_cast<LPARAM>(&tasks));
        prefs.load(file);filter();
        if(tasks.empty()&&prefs.items.empty())return 0;
        capacity=place(r.left,r.top,r.right,r.bottom,anchor.x,anchor.y,float(x)/96,maxSlots);
        panel=withCount(capacity,int(tasks.size()));
        WNDCLASSW wc{};
        wc.lpfnWndProc=proc;wc.hInstance=GetModuleHandleW(nullptr);
        wc.lpszClassName=L"FeimoStage";wc.hCursor=LoadCursorW(nullptr,IDC_HAND);
        if(!RegisterClassW(&wc))return 1;
        host=CreateWindowExW(WS_EX_TOOLWINDOW|WS_EX_TOPMOST|WS_EX_LAYERED,wc.lpszClassName,
            L"FeiMo助手台前调度",WS_POPUP,panel.x,panel.y,panel.w,panel.h,nullptr,nullptr,wc.hInstance,nullptr);
        if(!host)return 1;
        const DWORD corners=DWMWCP_DONOTROUND,border=DWMWA_COLOR_NONE;
        DwmSetWindowAttribute(host,DWMWA_WINDOW_CORNER_PREFERENCE,&corners,sizeof(corners));
        DwmSetWindowAttribute(host,DWMWA_BORDER_COLOR,&border,sizeof(border));
        BOOL enabled=TRUE;
        if(SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION,0,&enabled,0))motion=!!enabled;
        SetWindowLongPtrW(host,GWLP_USERDATA,reinterpret_cast<LONG_PTR>(this));
        frame.open(panel);
        if(!canvas.open(host,{capacity,int(tasks.size())},flat))return 1;
        canvas.panel=panel;
        timer=CreateWaitableTimerExW(nullptr,nullptr,CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,TIMER_ALL_ACCESS);
        DWM_TIMING_INFO timing{};timing.cbSize=sizeof(timing);
        if(SUCCEEDED(DwmGetCompositionTimingInfo(nullptr,&timing))&&timing.rateRefresh.uiNumerator)
            interval=std::clamp(int(std::lround(1000.*timing.rateRefresh.uiDenominator/timing.rateRefresh.uiNumerator)),8,17);
        opened=ms();wake();render();
        SetWindowPos(host,HWND_TOPMOST,0,0,0,0,SWP_NOSIZE|SWP_NOMOVE|SWP_SHOWWINDOW);
        SetForegroundWindow(host);
        SetTimer(host,watch,160,nullptr);
        bool done=false;
        while(!done){
            const DWORD count=timer&&moving?1:0;
            const DWORD result=MsgWaitForMultipleObjectsEx(count,count?&timer:nullptr,INFINITE,QS_ALLINPUT,MWMO_INPUTAVAILABLE);
            if(result==WAIT_FAILED)break;
            if(count&&result==WAIT_OBJECT_0)render();
            MSG m;
            while(PeekMessageW(&m,nullptr,0,0,PM_REMOVE)){
                if(m.message==WM_QUIT){done=true;break;}
                TranslateMessage(&m);DispatchMessageW(&m);
            }
        }
        // Validate both HWND and owning process once more at commitment. A stale
        // or merely hovered window never gets activated, restored or minimized.
        auto target=chosen;
        DWORD pid=0;
        const bool requested=target&&GetWindowThreadProcessId(target,&pid)&&pid==chosenPid&&IsWindowVisible(target);
        tasks.clear();
        if(requested){
            if(IsIconic(target))ShowWindowAsync(target,SW_RESTORE);
            SetForegroundWindow(target);
        }
        DestroyWindow(host);return 0;
    }
};
}
int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int){
    if(GetFileType(GetStdHandle(STD_INPUT_HANDLE))!=FILE_TYPE_PIPE)return 1;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    POINT p{};GetCursorPos(&p);
    int count=0;auto args=CommandLineToArgvW(GetCommandLineW(),&count);
    int first=1;bool flat=false;wstring file;
    if(args&&count>=3&&wcsncmp(args[1],L"--",2)!=0){
        p.x=wcstol(args[1],nullptr,10);p.y=wcstol(args[2],nullptr,10);first=3;
    }
    for(int i=first;args&&i<count;i++){
        if(wcscmp(args[i],L"--flat")==0)flat=true;
        else if(wcscmp(args[i],L"--preferences")==0&&i+1<count)file=args[++i];
    }
    if(args)LocalFree(args);
    CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    GdiplusStartupInput input;ULONG_PTR gdip=0;
    if(GdiplusStartup(&gdip,&input,nullptr)!=Ok)return 1;
    int code=Stage().run(p,flat,file);
    GdiplusShutdown(gdip);CoUninitialize();return code;
}
