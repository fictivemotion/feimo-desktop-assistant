#define FEIMO_TRAY_TEST
#include "tray.cpp"
#include <shellapi.h>
#include <iostream>
#include <atomic>
#include <thread>
#pragma comment(lib, "shell32.lib")
namespace {
std::atomic<int> opens=0,menus=0,legacy=0,doubles=0;
constexpr UINT callback=WM_APP+38;
LRESULT CALLBACK handler(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
    if(msg==callback){
        const unsigned event=LOWORD(lp);
        if(event==WM_LBUTTONDBLCLK)++doubles;
        if(event==NIN_SELECT||event==NIN_KEYSELECT)++opens;
        if(event==WM_CONTEXTMENU)++menus;
        if(event==WM_RBUTTONUP)++legacy;
        return 0; // Deliberately swallow every event, never present a menu.
    }
    if(msg==WM_CLOSE){PostQuitMessage(0);return 0;}
    return DefWindowProcW(hwnd,msg,wp,lp);
}
int probe(const std::string& marker,HWND fixture){
    using namespace tray;
    Inspect scan;
    if(!scan.init(FindWindowW(L"Shell_TrayWnd",nullptr),owner(GetShellWindow())))return 1;
    if(IsWindowVisible(scan.overflow()))return 6;
    const auto before=GetForegroundWindow();
    std::atomic<bool> done=false,shown=false,focusChanged=false;
    std::thread monitor([&]{
        while(!done){
            if(IsWindowVisible(scan.overflow()))shown=true;
            if(GetForegroundWindow()!=before)focusChanged=true;
            Sleep(4);
        }
    });
    auto primary=scan.collect(scan.bar,false);
    auto hidden=scan.collect(scan.overflow(),true);
    listImages(scan,primary,hidden);
    done=true;
    monitor.join();
    std::cout<<"list popup "<<shown.load()<<" focusChanged "<<focusChanged.load()<<std::endl;
    if(shown||focusChanged||menus||opens)return 6;
    const auto locate=[&]()->Entry*{
        for(auto* zone:{&primary,&hidden})for(auto& item:zone->items){
           if(item.label==marker&&nameOf(item.button)==wstring(marker.begin(),marker.end())&&scan.valid(item))return &item;
        }
        return nullptr;
    };
    auto* item=locate();
    std::cout<<"found "<<bool(item)<<" hidden "<<(item&&item->key[0]=='H')<<std::endl;
    if(!item)return 2;
    if(fixture){
        if(owner(fixture)!=GetCurrentProcessId())return 11;
        TrayBinding target;
        target.pid=GetCurrentProcessId();
        target.id.cbSize=sizeof(target.id);target.id.hWnd=fixture;target.id.uID=1;
        // Observe the entire activation, not just the final collapsed state.
        done=false;shown=false;
        std::thread observe([&]{
            while(!done){
                if(IsWindowVisible(scan.overflow()))shown=true;
                Sleep(2);
            }
        });
        const bool ok=activateBoundIcon(scan,primary,target,marker);
        Sleep(260);
        done=true;observe.join();
        const bool visible=IsWindowVisible(scan.overflow())!=FALSE;
        std::cout<<"verified "<<ok<<" received "<<opens.load()<<" doubles "<<doubles.load()
                 <<" overflowShown "<<shown.load()<<" overflowLeftOpen "<<visible<<std::endl;
        return ok&&opens==1&&!shown&&!visible?0:12;
    }
    const auto oldkey=item->key;
    auto stale=*item;
    stale.key+="0";
    if(scan.valid(stale))return 8;
    primary=scan.collect(scan.bar,false);
    hidden=scan.collect(scan.overflow(),true);
    item=locate();
    if(!item||item->key!=oldkey)return 9;
    if(!scan.valid(*item)||nameOf(item->button)!=wstring(marker.begin(),marker.end()))return 5;
    auto context=invoke(item->button,true);
    for(int i=0;i<40;i++){if(IsWindowVisible(scan.overflow()))shown=true;Sleep(6);}
    std::cout<<"context "<<context<<" WM_CONTEXTMENU "<<menus.load()<<" WM_RBUTTONUP "<<legacy.load()<<" popup "<<shown.load()<<std::endl;
    if(!scan.valid(*item)||nameOf(item->button)!=wstring(marker.begin(),marker.end()))return 5;
    auto click=invoke(item->button,false);
    for(int i=0;i<40;i++){if(IsWindowVisible(scan.overflow()))shown=true;Sleep(6);}
    // Only listing must preserve focus. Windows may activate the Shell to
    // display the requested context menu, even when our test swallows it.
    std::cout<<"left "<<click<<" opens "<<opens.load()<<" popup "<<shown.load()<<" actionFocusChanged "<<(before!=GetForegroundWindow())<<std::endl;
    return context&&click&&menus==1&&opens==1&&!shown?0:6;
}
}
int menuTests(){
    using namespace tray;
    MenuAnchor anchor;
    string request="H1-1\t-522\t-260\t936";
    if(!parseAnchor(request,anchor)||request!="H1-1"||anchor.left!=-522||anchor.right!=-260||anchor.y!=936)return 21;
    for(string bad:{"\t20\t40\t0","V1\t10\t10\t0","H1\t1\t2","V2\t0\t500\t0\textra","H1\t1\t2\t1000000000000","H1\t1x\t2\t0"}){
        if(parseAnchor(bad,anchor))return 22;
    }
    const auto left=menuOrigin(anchor,{-1920,0,0,1000},300,250,8);
    const auto right=menuOrigin({-1200,-940,70},{-1920,0,0,1000},300,250,8);
    if(left.x!=-830||left.y!=742||right.x!=-932||right.y!=70)return 23;
    if(!popupClass(L"#32768",WS_POPUP|WS_BORDER,0)||
       !popupClass(L"Chrome_WidgetWin_2",WS_POPUP,WS_EX_TOPMOST|WS_EX_TOOLWINDOW)||
       popupClass(L"Chrome_WidgetWin_1",WS_POPUP,WS_EX_APPWINDOW)||
       popupClass(L"Qt51514QWindowIcon",WS_POPUP,WS_EX_TOOLWINDOW))return 24;
    const auto name=L"FeimoTrayMenuFixture-"+std::to_wstring(GetCurrentProcessId());
    auto desktop=CreateDesktopW(name.c_str(),nullptr,nullptr,0,GENERIC_ALL,nullptr);
    if(!desktop)return 25;
    int result=26;
    std::thread run([&]{
        if(!SetThreadDesktop(desktop))return;
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        WNDCLASSW wc={};wc.lpfnWndProc=DefWindowProcW;wc.hInstance=GetModuleHandleW(nullptr);
        wc.lpszClassName=L"Qt51514QWindowPopupDropShadowSaveBits";
        if(!RegisterClassW(&wc))return;
        auto create=[&](const wchar_t* cls){
            return CreateWindowExW(WS_EX_TOOLWINDOW|WS_EX_TOPMOST,cls,L"QA",WS_POPUP,36,52,152,129,
                nullptr,nullptr,wc.hInstance,nullptr);
        };
        auto fixture=create(L"STATIC"),old=create(wc.lpszClassName),popup=create(wc.lpszClassName),other=create(L"STATIC");
        if(!fixture||!old||!popup||!other)return;
        const auto pump=[](int milliseconds){
            const auto end=GetTickCount64()+milliseconds;
            while(GetTickCount64()<end){
                MSG msg={};
                while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessageW(&msg);}
                Sleep(5);
            }
        };
        ShowWindow(old,SW_SHOWNOACTIVATE);
        RECT existing={};GetWindowRect(old,&existing);
        TrayBinding source;
        source.pid=GetCurrentProcessId();source.id.hWnd=fixture;
        MenuPlacement command;
        command.fixtureDesktop=desktop;
        const MenuAnchor row{100,272,92};
        command.prepare(row,source);
        command.armed=true;
        ShowWindow(other,SW_SHOWNOACTIVATE);
        ShowWindow(popup,SW_SHOWNOACTIVATE);
        pump(240);
        RECT actual={},before={},ignored={};
        GetWindowRect(popup,&actual);GetWindowRect(old,&before);GetWindowRect(other,&ignored);
        const auto expected=menuOrigin(row,command.work,actual.right-actual.left,actual.bottom-actual.top,
            MulDiv(8,GetDpiForWindow(popup),96));
        ShowWindow(popup,SW_HIDE);command.finish();
        if(command.announced&&command.menu==popup&&actual.left==expected.x&&actual.top==expected.y&&
           EqualRect(&existing,&before)&&EqualRect(&existing,&ignored))result=0;
        else{
            std::cout<<"observed "<<command.announced<<" popup "<<actual.left<<" "<<actual.top
                     <<" expected "<<expected.x<<" "<<expected.y<<std::endl;
            result=27;
        }
        if(!result){
            // A real Win32 popup on the same private desktop exercises the
            // modal menu loop and #32768. The fixture has no executable items.
            MenuPlacement native;
            native.fixtureDesktop=desktop;
            native.prepare(row,source);
            auto list=CreatePopupMenu();
            AppendMenuW(list,MF_STRING|MF_DISABLED,1,L"Fixture menu");
            AppendMenuW(list,MF_STRING|MF_DISABLED,2,L"Fixture item");
            static thread_local RECT observed{};
            static thread_local UINT dpi=96;
            const auto timer=SetTimer(nullptr,0,280,[](HWND,UINT,UINT_PTR id,DWORD){
                KillTimer(nullptr,id);
                auto window=FindWindowW(L"#32768",nullptr);
                if(window&&owner(window)==GetCurrentProcessId()){
                    GetWindowRect(window,&observed);
                    dpi=GetDpiForWindow(window);
                }
                EndMenu();
            });
            if(timer&&list){
                native.armed=true;
                TrackPopupMenuEx(list,TPM_NONOTIFY|TPM_RETURNCMD|TPM_NOANIMATION,30,350,fixture,nullptr);
                KillTimer(nullptr,timer);
            }
            native.finish();
            if(list)DestroyMenu(list);
            const auto point=menuOrigin(row,native.work,observed.right-observed.left,
                                        observed.bottom-observed.top,MulDiv(8,dpi,96));
            std::cout<<"native menu "<<native.announced<<" actual "<<observed.left<<" "<<observed.top
                     <<" expected "<<point.x<<" "<<point.y<<std::endl;
            if(!native.announced||observed.left!=point.x||observed.top!=point.y)result=28;
        }
        for(auto w:{fixture,old,popup,other})DestroyWindow(w);
    });
    run.join();CloseDesktop(desktop);
    std::cout<<"private desktop menu result "<<result<<std::endl;
    return result;
}
int main(int argc,char** argv){
    if(argc==2&&std::string(argv[1])=="--edge-test"){
        using namespace tray::taskbar;
        Target t;
        if(!parse("edge\t12345\t-1920\t640",t)||t.parent!=12345||t.center.x!=-1920||t.center.y!=640)return 1;
        for(const auto* invalid:{"edge\t0\t0\t1","edge\t12\t0","edge\t12\t0\t1xyz","edge\t1\t3\t22222222222"})
            if(parse(invalid,t))return 2;
        RECT screen{-1920,-240,0,840};
        if(!bottomEdge(screen,{-1920,838,0,910})||!bottomEdge(screen,{-1920,760,0,840}))return 3;
        if(bottomEdge(screen,{-1920,-240,0,-168})||bottomEdge(screen,{-1920,-240,-1890,840})||
           bottomEdge(screen,{0,838,1920,912})||bottomEdge(screen,{-1920,398,0,414}))return 4;
        std::cout<<"Taskbar targeting and command validation passed."<<std::endl;
        return 0;
    }
    if(argc==2&&std::string(argv[1])=="--menu-test")return menuTests();
    if(argc==2&&std::string(argv[1])=="--alignment-test"){
        using namespace tray;
        const vector<HiddenImage> rows={{L"1",L"alpha",L""},{L"2",L"",L""},{L"3",L"bravo",L""},{L"4",L"",L""}};
        if(alignHidden(rows,{L"alpha",L"beta",L"bravo",L"charlie"},true)!=vector<int>{0,1,2,3})return 1;
        if(alignHidden(rows,{L"alpha",L"beta",L"extra",L"bravo",L"charlie"},true)!=vector<int>{0,-1,-1,2,3})return 2;
        if(alignHidden(rows,{L"alpha",L"beta",L"bravo",L"charlie"},false)!=vector<int>{0,-1,2,-1})return 3;
        if(alignHidden(rows,{L"bravo",L"beta",L"alpha",L"charlie"},true)!=vector<int>{2,-1,0,-1})return 4;
        if(alignHidden(rows,{L"alpha",L"alpha",L"bravo",L"charlie"},true)!=vector<int>{-1,-1,2,-1})return 5;
        Zone bar,hidden;
        bar.chevron={20,20,40,40};
        bar.items.push_back({{},nullptr,"V1","demo",{44,22,60,38}});
        hidden.items.push_back({{},nullptr,"H2","demo",{24,22,36,38}});
        if(buttonIn(bar,hidden,{20,20,40,40})!=nullptr)return 6;
        if(buttonIn(bar,hidden,{42,20,62,40})!=&bar.items.front())return 7;
        if(buttonIn(bar,hidden,{100,20,120,40})!=nullptr)return 8;
        hidden.items.push_back({{},nullptr,"H3","demo",{45,23,61,39}});
        if(buttonIn(bar,hidden,{42,20,62,40})!=nullptr)return 9;
        if(collapsedButton(bar,hidden,{}))return 10;
        if(!weChatCaption("微信")||!weChatCaption(" 微信")||!weChatCaption(" Weixin (99+) ")||!weChatCaption("WeChat(3)")||
            weChatCaption("微信输入法")||weChatCaption("WeChat Work")||weChatCaption("微信 (3) demo"))return 11;
        hidden.items.push_back({{},nullptr,"H4","微信",{0,0,0,0}});
        if(collapsedButton(bar,hidden,{})!=&hidden.items.back())return 12;
        bar.items.push_back({{},nullptr,"V5","WeChat",{60,22,76,38}});
        if(collapsedButton(bar,hidden,{}))return 13;
        bar.items.pop_back();
        hidden.items.push_back({{},nullptr,"H6","WeChat",{0,0,0,0}});
        if(collapsedButton(bar,hidden,{}))return 14;
        hidden.items.clear();
        hidden.items.push_back({{},nullptr,"H7","FeimoQA-123",{0,0,0,0}});
        if(collapsedButton(bar,hidden,"FeimoQA-123")!=&hidden.items.front())return 15;
        if(collapsedButton(bar,hidden,"FeimoQA-456")||collapsedButton(bar,hidden,{}))return 16;
        // Real hidden taskbar geometry after switching from 200% to 150%.
        // Shell is already at the new DPI, UIA still scales its children
        // by 200%. This also exercises cold startup before an overflow HWND.
        Zone stale,cold;
        stale.chevron={2699,1598,2763,1694};
        stale.items.push_back({{},nullptr,"V1","demo",{2779,1630,2811,1662}});
        const RECT bounds{0,1598,2560,1670},live{2024,1598,2072,1670};
        if(!normalizeTrayRects(stale,bounds,stale.chevron,144)||!EqualRect(&stale.chevron,&live))return 17;
        if(buttonIn(stale,cold,live)||buttonIn(stale,cold,{2072,1598,2120,1670})!=&stale.items.front())return 18;
        if(normalizeTrayRects(stale,bounds,stale.chevron,144)||!EqualRect(&stale.chevron,&live))return 19;
        Zone smaller;
        smaller.chevron={-1540,-50,-1508,-2};
        const RECT expected{-1040,-50,-976,46};
        if(!normalizeTrayRects(smaller,{-2040,-50,0,46},smaller.chevron,192)||!EqualRect(&smaller.chevron,&expected))return 20;
        Zone invalid;invalid.chevron={10,5,42,53};
        if(normalizeTrayRects(invalid,{0,0,1280,72},invalid.chevron,144)||
           normalizeTrayRects(invalid,{0,5,1280,85},invalid.chevron,144))return 21;
        Zone promoted;
        promoted.items.push_back({{},nullptr,"V2","微信",{2779,1630,2811,1662}});
        if(!normalizeTrayRects(promoted,bounds,{2763,1598,2827,1694},144)||!IsRectEmpty(&promoted.chevron)||
           buttonIn(promoted,cold,{2072,1598,2120,1670})!=&promoted.items.front())return 22;
        return 0;
    }
    const bool verified=argc==2&&std::string(argv[1])=="--bound-icon-test";
    if(!verified&&(argc!=2||std::string(argv[1])!="--shell-test"))return 1;
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    WNDCLASSW wc={};wc.lpfnWndProc=handler;wc.hInstance=GetModuleHandleW(nullptr);wc.lpszClassName=L"FeimoTrayIsolationTest";
    RegisterClassW(&wc);
    HWND host=CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW,wc.lpszClassName,L"QA",WS_POPUP,
        0,0,1,1,nullptr,nullptr,wc.hInstance,nullptr);
    if(!host)return 1;
    NOTIFYICONDATAW data={};
    data.cbSize=sizeof(data);data.hWnd=host;data.uID=1;
    data.uFlags=NIF_MESSAGE|NIF_ICON|NIF_TIP|NIF_SHOWTIP;data.uCallbackMessage=callback;
    data.hIcon=LoadIconW(nullptr,IDI_INFORMATION);
    const auto label=L"FeimoQA"+std::to_wstring(GetCurrentProcessId())+L"x"+std::to_wstring(GetTickCount64());
    wcscpy_s(data.szTip,label.c_str());
    if(!Shell_NotifyIconW(NIM_ADD,&data))return 7;
    data.uVersion=NOTIFYICON_VERSION_4;
    Shell_NotifyIconW(NIM_SETVERSION,&data);
    int result=1;
    std::thread worker([&]{
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        CoInitializeEx(nullptr,COINIT_MULTITHREADED);
        Sleep(300);
        result=probe(tray::utf8(label),verified?host:nullptr);
        std::cout<<"result "<<result<<std::endl;
        CoUninitialize();
        PostMessageW(host,WM_CLOSE,0,0);
    });
    MSG msg;
    while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessage(&msg);}
    worker.join();
    Shell_NotifyIconW(NIM_DELETE,&data);
    DestroyWindow(host);
    return result;
}
