// Standalone visual regression fixture. Only synthetic pixels are used as a backdrop.
#include "dock.cpp"
#include <chrono>
#include <iostream>
#include <stdexcept>

#define verify(value) do { if(!(value)){std::cerr<<"Dock invariant failed at "<<__LINE__<<": "<<#value<<std::endl;std::exit(1);} }while(false)

// Simulate Chromium's text/plain clipboard format without accessing the
// Windows clipboard, Explorer preferences or any personal application.
static ComPtr<IDataObject> dragText(const wstring& text){
    ComPtr<IDataObject> data;
    verify(SUCCEEDED(SHCreateDataObject(nullptr,0,nullptr,nullptr,IID_PPV_ARGS(&data))));
    FORMATETC format={CF_UNICODETEXT,nullptr,DVASPECT_CONTENT,-1,TYMED_HGLOBAL};
    STGMEDIUM medium={};medium.tymed=TYMED_HGLOBAL;
    const size_t bytes=(text.size()+1)*sizeof(wchar_t);
    medium.hGlobal=GlobalAlloc(GMEM_MOVEABLE,bytes);verify(medium.hGlobal);
    auto* buf=GlobalLock(medium.hGlobal);verify(buf);
    memcpy(buf,text.c_str(),bytes);
    GlobalUnlock(medium.hGlobal);
    verify(SUCCEEDED(data->SetData(&format,&medium,TRUE)));
    return data;
}

// Run a visible test window only on an independent, non-input test desktop.
// GetForegroundWindow is not accessible from that desktop, so supply the
// fixture handle directly and exercise both native frame measurements.
static void verifyFullscreenFrame(){
    wchar_t name[128]={},requested[128]={};
    DWORD size=0;
    const auto desktop=GetThreadDesktop(GetCurrentThreadId());
    if(!GetEnvironmentVariableW(L"FEIMO_STUDIO_DESKTOP",requested,ARRAYSIZE(requested))||
        !GetUserObjectInformationW(desktop,UOI_NAME,name,sizeof(name),&size)||
        wcsncmp(name,L"FeimoRecord_",12)||wcscmp(name,requested))return;
    const auto old=SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    Shelf s;
    MONITORINFO info={};info.cbSize=sizeof(info);
    verify(GetMonitorInfoW(MonitorFromPoint({0,0},MONITOR_DEFAULTTOPRIMARY),&info));
    s.screen=info.rcMonitor;s.work=s.screen;s.work.bottom-=80;
    const auto app=CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW,L"STATIC",L"Feimo fullscreen fixture",
        WS_POPUP,90,80,360,240,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    verify(app);
    ShowWindow(app,SW_SHOWNOACTIVATE);
    verify(s.foreground(app)==Shelf::Front::Normal);
    const auto fill=[&](RECT area){
        verify(SetWindowPos(app,nullptr,area.left,area.top,area.right-area.left,area.bottom-area.top,
            SWP_NOACTIVATE|SWP_NOZORDER|SWP_FRAMECHANGED));
        UpdateWindow(app);
    };
    fill(s.work);verify(s.foreground(app)==Shelf::Front::Maximized);
    fill(s.screen);verify(s.foreground(app)==Shelf::Front::Full);
    ShowWindow(app,SW_HIDE);verify(s.foreground(app)==Shelf::Front::Desktop);
    DestroyWindow(app);
    if(old)SetThreadDpiAwarenessContext(old);
    std::cout<<"Isolated Win32 normal, work area, borderless full monitor and hidden passed\n";
}

static void verifyMemory(const CLSID& png){
    // No cleanup calls, real apps, active desktop or desktop settings.
    pending={};
    pending.items=L"home\t快捷对话\nlibrary\t应用库\nfiles\t文件管理器\nnotes\t速记\nfocus\t专注";
    pending.suspend=true;pending.hide=false;pending.running=false;
    Shelf s;s.configure();s.items=s.base;
    s.unit=1.5f;s.screen=s.work={-32000,-32000,-30320,-30950};
    s.cfg.suspend=false;s.cfg.flat=true;s.cfg.light=true;
    s.window=CreateWindowExW(WS_EX_LAYERED|WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW,L"STATIC",L"Memory feedback fixture",
        WS_POPUP,-32000,-32000,1,1,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    verify(s.window);
    s.refresh(true);
    s.shown=true;s.opened=GetTickCount64()-1000;
    const auto point=[&](int i){return MAKELPARAM(int(s.items[i].x),int(s.shell.Y+s.bar*.5f));};
    const auto click=[&](){s.handle(WM_LBUTTONDOWN,MK_LBUTTON,point(0));s.handle(WM_LBUTTONUP,0,point(0));};
    const auto save=[&](const wchar_t* file){
        const int w=int(s.width),h=s.height;
        vector<DWORD> bg(w*h),out(w*h);
        const bool day=s.cfg.light;
        for(int j=0;j<h;++j)for(int i=0;i<w;++i){
            float tone=.5f+.5f*std::sin(.007f*i+.006f*j);
            bg[j*w+i]=day?Glass::mix(0x7299e8,0xc8e2ff,int(tone*255)):Glass::mix(0x8869af,0x323562,int(tone*255));
        }
        auto copy=bg;s.glass.set(copy,w,h,s.unit,s.cfg);
        s.layout();s.draw(out.data(),w,h);
        for(int i=0;i<w*h;++i){
            const DWORD p=out[i],a=p>>24;
            DWORD c=0xff000000;
            for(int shift:{0,8,16})c|=std::min(255u,unsigned((p>>shift&255)+(bg[i]>>shift&255)*(255-a)/255))<<shift;
            out[i]=c;
        }
        Bitmap result(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(out.data()));
        verify(result.Save(file,&png,nullptr)==Ok);
    };
    events.clear();
    click();verify(s.clickDue&&events.empty());
    s.clickDue=GetTickCount64();s.handle(WM_TIMER,HomeClick,0);
    verify(events.size()==1&&events.front().find(L"panel\thome\t")==0);
    events.clear();
    click();click();verify(!s.clickDue&&events.size()==1&&events.front()==L"memoryClean");
    events.clear();
    s.memoryUpdate({1,L"正在清理内存",L""});
    click();click();s.handle(WM_TIMER,HomeClick,0);verify(events.empty());
    s.hot=0;s.focusX=s.items[0].anchor;s.wave=1;
    save(L"memory-busy.png");
    DockAvatar(1,0,0,0);save(L"memory-music.png");
    const auto bottom=s.origin.y+s.shell.Y;
    s.memoryUpdate({2,L"已清理 1.24 GB",L"已用 12.3 / 32 GB · 38%"});
    s.memory.since-=400;
    verify(std::abs(s.origin.y+s.shell.Y-bottom)<.01);
    save(L"memory-done.png");
    s.cfg.light=false;
    s.memoryUpdate({});
    s.memoryUpdate({2,L"已清理 1.24 GB",L"已用 12.3 / 32 GB · 38%"});
    s.memory.since-=400;
    DockAvatar(0,0,0,0);
    s.hot=-1;s.wave=0;
    save(L"memory-dark.png");
    const auto t=s.memory.since;
    s.checkAt({1,1},t+4800,Shelf::Front::Normal);verify(s.shown&&s.memory.result());
    s.checkAt({1,1},t+4900,Shelf::Front::Full);verify(!s.shown&&s.memory.result());
    s.checkAt({1,1},t+5100,Shelf::Front::Full);verify(!s.memory.phase&&!s.shown);
    s.checkAt({1,1},t+5800,Shelf::Front::Desktop);verify(s.shown);
    s.cfg.size=24;s.items.resize(1);s.base=s.items;s.work.right=s.work.left+312;s.unit=1;
    s.place(true);
    s.memoryUpdate({3,L"清理未完成",L"当前占用 12.3 GB · 38%"});
    verify(s.shown&&s.width<=312);
    s.memory.motion=false;
    save(L"memory-narrow.png");
    s.memoryUpdate({});s.cleanRequested=0;
    DockAvatar(0,2,14,250);click();
    verify(events.size()==1&&events.front()==L"voiceFinish"&&!s.clickDue);
    DockAvatar(0,0,0,0);events.clear();
    s.hide();DestroyWindow(s.window);
    std::cout<<"Single/double click, memory animation, voice and transient result passed\n";
}

// Drive the real layered-window renderer off screen. Feed the *same* texture
// through the full lifetime, so losing it for even one paint fails the test.
static void verifyStableGlass(const CLSID& png,bool narrow){
    pending={};pending.suspend=true;pending.running=false;pending.clear=true;
    pending.status=!narrow;pending.size=narrow?24:46;
    pending.items=narrow?L"home\t小精灵":L"home\t小精灵\nlibrary\t应用库\nfiles\t文件库\nnotes\t速记\nfocus\t专注";
    Shelf s;s.configure();
    s.cfg.suspend=false;s.unit=narrow?1.f:1.5f;
    s.screen=s.work={-32000,-32000,narrow?-31688:-30320,-30950};
    s.window=CreateWindowExW(WS_EX_LAYERED|WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW,L"STATIC",L"Glass continuity fixture",
        WS_POPUP,-32000,-32000,1,1,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
    verify(s.window);s.refresh(true);
    s.shown=true;s.opened=GetTickCount64()-1000;
    const int w=int(s.width),h=s.height;const POINT origin=s.origin;
    verify(w<=s.work.right-s.work.left);
    ULONGLONG time=1000;
    const auto sample=[&](DWORD rgb){
        s.patch.assign(w*h,rgb);time+=185;
        return s.acceptBackdrop(time);
    };
    vector<DWORD> scene(w*h);
    for(int j=0;j<h;j++)for(int i=0;i<w;i++)
        scene[j*w+i]=Glass::mix(0x86b2da,0xe2edff,int(126+120*std::sin(.017*i+.031*j)));
    s.patch=scene;verify(s.acceptBackdrop(time));
    s.paint();
    const unsigned generation=s.glass.generation;
    const auto texture=s.glass.tint,lens=s.lensPixels;
    const auto dib=s.surface.dib;
    const auto unchanged=[&](){
        verify(s.width==w&&s.height==h&&s.origin.x==origin.x&&s.origin.y==origin.y);
        verify(s.surface.dib==dib&&s.glass.generation==generation&&s.glass.tint==texture);
        verify(s.lensPixels==lens&&s.glass.rgb==scene);
        // The fade rectangle overlaps the shelf shadow, but only the dot
        // should paint there. A neighbouring pixel must remain bit-exact.
        const int rim=int(s.shell.Y-4*s.unit)*w+int(s.items.front().x+13*s.unit);
        verify((lens[rim]>>24)&&s.surface.pixels[rim]==lens[rim]);
    };
    vector<DWORD> strip;
    const auto snapshot=[&](){
        for(int i=0;i<w*h;++i){
            const DWORD p=s.surface.pixels[i],a=p>>24;
            DWORD c=0xff000000;
            for(int shift:{0,8,16})c|=std::min(255u,unsigned((p>>shift&255)+(s.glass.rgb[i]>>shift&255)*(255-a)/255))<<shift;
            strip.push_back(c);
        }
    };
    const LPARAM home=MAKELPARAM(int(s.items[0].x),int(s.shell.Y+s.bar*.5f));
    const auto click=[&](){s.handle(WM_LBUTTONDOWN,MK_LBUTTON,home);s.handle(WM_LBUTTONUP,0,home);};
    events.clear();click();click();verify(events.size()==1&&events.front()==L"memoryClean");events.clear();
    s.memoryUpdate({1,L"正在清理内存",L""});unchanged();snapshot();
    click();click();verify(events.empty());
    MemoryFeedback result{2,L"已清理 1.24 GB",L"已用 12.3 / 32 GB · 38%"};
    s.memoryUpdate(result);unchanged();
    s.memory.motion=true;
    const auto rows=w*int(s.shell.Y-6*s.unit);
    const auto alpha=[&](){unsigned long long n=0;for(int i=0;i<rows;i++)n+=s.surface.pixels[i]>>24;return n;};
    auto last=0ull;
    for(int t=0;t<=240;t+=15){
        s.paint(s.memory.since+t);unchanged();
        const auto opacity=alpha();verify(opacity+1000>=last);last=opacity;
        if(t==105||t==240)snapshot();
    }
    const auto since=s.memory.since;const int tone=s.memory.bubbleTone;
    s.memoryUpdate(result);verify(s.memory.since==since&&s.memory.bubbleTone==tone&&tone>130);
    const vector<DWORD> held(s.surface.pixels,s.surface.pixels+rows);
    for(int i=0;i<16;++i){
        s.paint(s.memory.since+350+i*265);unchanged();
        verify(std::equal(held.begin(),held.end(),s.surface.pixels));
    }
    for(int t=4800;t<5000;t+=15){
        s.paint(s.memory.since+t);unchanged();
        const auto opacity=alpha();verify(opacity<=last+1000);last=opacity;
        if(t==4905)snapshot();
    }
    s.memoryUpdate({});unchanged();snapshot();
    if(!narrow){
        verify(s.panelContrast[3].pale);
        // Even repeated paints or alternating full black/white captures can't
        // manufacture three sustained votes. Static repeats must still commit.
        s.memoryUpdate(result);s.memory.motion=false;s.paint();
        const int locked=s.memory.bubbleTone;verify(locked>130);
        for(int i=0;i<16;i++){
            sample(i%2?0xfafafa:0x030303);
            for(int j=0;j<4;++j){
                s.focusX=s.items.back().anchor;s.wave=float(j)/3;s.layout();s.paint();
                verify(s.panelContrast[3].pale&&s.memory.bubbleTone==locked);
            }
        }
        s.wave=0;s.layout();
        const auto clockInk=[&](){
            const int x=int(s.panels[3].center()),y=int(s.shell.Y+s.bar*.5f),r=int(s.bar*.31f);
            int total=0;
            for(int j=y-r;j<=y+r;++j)for(int i=x-2*r;i<=x+2*r;++i)
                total+=Glass::lum(s.surface.pixels[j*w+i])-Glass::lum(s.lensPixels[j*w+i]);
            return total;
        };
        for(int i=0;i<10;++i){
            sample(i%2?0x808080:0x707070);s.paint();
            verify(s.panelContrast[3].pale&&clockInk()<0);
        }
        verify(sample(0x151923));verify(!sample(0x151923));verify(s.panelContrast[3].pale);
        verify(sample(0x151923));s.paint();
        verify(!s.panelContrast[3].pale&&clockInk()>0&&s.memory.bubbleTone==locked);
        s.memoryUpdate({});s.memoryUpdate(result);s.memory.motion=false;s.paint();
        verify(s.memory.bubbleTone<115);snapshot();
        s.memoryUpdate({});
        for(int i=0;i<10;++i){
            sample(i%2?0x808080:0x707070);s.paint();
            verify(!s.panelContrast[3].pale&&clockInk()>0);
        }
        verify(sample(0xeef3fa));verify(!sample(0xeef3fa));verify(!s.panelContrast[3].pale);
        verify(sample(0xeef3fa));s.paint();verify(s.panelContrast[3].pale&&clockInk()<0);snapshot();
    }
    Bitmap output(w,int(strip.size()/w),w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(strip.data()));
    verify(output.Save(narrow?L"glass-sequence-narrow.png":L"glass-sequence.png",&png,nullptr)==Ok);
    // Real layout changes still keep the old pixels attached to the desktop.
    s.patch=scene;verify(s.acceptBackdrop(time+185)||s.glass.rgb==scene);
    const DWORD original=s.glass.color(52,73);
    const POINT moved={origin.x-35,origin.y-17};
    verify(s.glass.retain(moved,w+70,h+17,s.unit,s.cfg));
    verify(s.glass.color(87,90)==original&&s.glass.color(0,0)==texture[0]);
    verify(!s.glass.retain(moved,w+70,h+17,s.unit,s.cfg));
    verify(s.glass.retain(origin,w,h,s.unit,s.cfg)&&s.glass.color(52,73)==original);
    verify(s.glass.retain({origin.x+w,origin.y},w,h,s.unit,s.cfg)&&s.glass.tint.empty());
    s.hide();DestroyWindow(s.window);
    std::cout<<"Stable glass, monotone fade and contrast sequence "<<w<<"x"<<h<<" passed\n";
}

int wmain(int argc,wchar_t** argv){
    CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    ULONG_PTR gdipToken=0;
    GdiplusStartupInput input;GdiplusStartup(&gdipToken,&input,nullptr);
    {
        pending.hide=true;pending.running=false;pending.clear=true;pending.status=true;
        pending.items=L"home\t工作台\nlibrary\t应用库\nfiles\t文件库\nnotes\t速记\ncapture\t区域截图\nfocus\t专注计时\ntalk\t小猫对话\nicons\t桌面图标";
        for(int i=1;i<argc;i++)pending.items+=L"\npin:"+std::to_wstring(i)+L"\tApp\t"+argv[i];
        Shelf shelf;
        shelf.configure();
        shelf.unit=1.5f;
        shelf.work={0,0,2100,1050};
        if(argc>1)shelf.base.resize(8);
        for(size_t i=8;i<shelf.items.size();i++){
            shelf.items[i].windows={GetDesktopWindow()};
            shelf.items[i].label=L"示例应用";
        }
        shelf.place(true);
        int w=int(shelf.width),h=shelf.height;
        std::vector<DWORD> bg(w*h),out(w*h);
        for(int y=0;y<h;y++)for(int x=0;x<w;x++){
            float a=float(x)/w,b=float(y)/h;
            float v=std::clamp(.2f+(.63f-a)*.94f+.44f*std::sin(4*a+1.f)-b*.19f,0.f,1.f);
            DWORD col=Glass::mix(0x425de8,0xff8067,int(255*v));
            float band=a+b*.51f+.08f*std::sin(a*9);
            if(band>.64f)col=Glass::mix(0xb48aff,0x3963ed,int(255*std::clamp((band-.64f)*1.5f,0.f,1.f)));
            if(band>1.1f)col=Glass::mix(0x3146c1,0x182157,int(255*std::clamp((band-1.1f)*2,0.f,1.f)));
            bg[y*w+x]=col;
        }
        auto update=[&](){auto copy=bg;shelf.glass.set(copy,w,h,shelf.unit,shelf.cfg);};
        update();
        const CLSID png={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0,0,0xf8,0x1e,0xf3,0x2e}};
        auto save=[&](const wchar_t* name){
            shelf.layout();
            shelf.draw(out.data(),w,h);
            for(int i=0;i<w*h;i++){
                const DWORD pixel=out[i],a=pixel>>24;
                DWORD c=0xff000000;
                for(int shift:{0,8,16})c|=std::min(255u,unsigned((pixel>>shift&255)+(bg[i]>>shift&255)*(255-a)/255))<<shift;
                out[i]=c;
            }
            Bitmap result(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(out.data()));
            verify(result.Save(name,&png,nullptr)==Ok);
        };
        for(size_t i=0;i<shelf.items.size();i++){
            const auto& item=shelf.items[i];
            verify(item.icon&&item.icon->bitmap);
            verify(shelf.hit(item.x,shelf.shell.Y+shelf.bar*.5f)==int(i));
        }
        save(L"idle.png");
        shelf.libraryInsert=2;save(L"library-insert.png");shelf.libraryInsert=-1;
        shelf.hot=1;shelf.focusX=shelf.items[1].anchor;shelf.tip=true;shelf.wave=1;
        save(L"library-zoom.png");
        shelf.hot=-1;shelf.tip=false;shelf.wave=0;
        verify(shelf.panels.size()==5&&shelf.panels[0].key==L"stage"&&shelf.panels[1].key==L"running");
        DockAvatar(1,0,0,0);save(L"music.png");
        DockAvatar(1,2,75,680);save(L"dictation.png");
        DockAvatar(0,0,0,0);
        shelf.hot=5;shelf.wave=1;shelf.tip=true;shelf.focusX=shelf.items[5].anchor;
        save(L"wave.png");
        if(argc>=3){
            shelf.hot=9;shelf.focusX=shelf.items[9].anchor;
            shelf.items[9].label=L"ChatGPT";
        }
        shelf.cfg.rain=true;shelf.cfg.light=true;update();save(L"light.png");
        shelf.cfg.rain=false;shelf.cfg.clear=false;shelf.cfg.light=false;shelf.cfg.frosted=true;update();save(L"dark.png");
        // Optional separate process with an off-screen, synthetic test window.
        HWND fixture=FindWindowW(L"STATIC",L"Feimo Preview Fixture");
        if(fixture){
            auto& entry=shelf.items[3];
            entry.windows={fixture};
            shelf.window=CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW,L"STATIC",L"Dock fixture",WS_POPUP,0,0,1,1,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
            shelf.shown=true;shelf.until=GetTickCount64()+4000;
            shelf.hot=3;
            shelf.hoverSince=GetTickCount64()-1500;
            shelf.checkEdge();
            std::cout<<"live "<<shelf.shown<<" offered "<<shelf.previewOffered<<" full screen "<<shelf.fullScreen()<<" visible "<<shelf.previews.visible()<<std::endl;verify(shelf.previews.visible());
            shelf.previews.hide();
            shelf.shown=false;
            DestroyWindow(shelf.window);
            std::cout<<"Live preview verified"<<std::endl;
        }
        if(argc>=3){
            auto& group=shelf.items[2];auto old=group;
            group.key=L"folder:1";group.children.assign(shelf.items.begin()+8,shelf.items.end());
            shelf.cfg.light=true;shelf.cfg.frosted=false;update();save(L"folder.png");group=old;
        }
        shelf.tip=false;
        auto start=std::chrono::steady_clock::now();
        for(int step=0;step<72;step++){
            shelf.focusX=shelf.items.front().anchor+(shelf.items.back().anchor-shelf.items.front().anchor)*step/71;
            shelf.layout();
            for(size_t i=0;i<shelf.items.size();i++){
                const auto& a=shelf.items[i];
                verify(shelf.hit(a.x,shelf.shell.Y+shelf.bar*.5f)==int(i));
                verify(a.x-a.scale*shelf.size*.41f>0&&a.x+a.scale*shelf.size*.41f<w);
                if(i)verify(a.x-shelf.items[i-1].x>(a.scale+shelf.items[i-1].scale)*shelf.size*.40f);
            }
            shelf.draw(out.data(),w,h);
        }
        std::cout<<w<<"x"<<h<<" frames 72, mean CPU draw "<<std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-start).count()/72<<" ms\n";
        // Exercise the bottom edge outside the shelf, both in normal and
        // fullscreen modes. The test HWND is well outside every visible monitor.
        shelf.screen={0,0,2100,1050};shelf.work=shelf.screen;
        shelf.window=CreateWindowExW(WS_EX_LAYERED|WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW,L"STATIC",L"Feimo test",WS_POPUP,
            -32000,-32000,1,1,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
        shelf.base=shelf.items;shelf.active=GetForegroundWindow();
        shelf.origin={-32000,-32000};shelf.cfg.flat=true;shelf.cfg.hide=false;
        shelf.shown=true;shelf.hot=-1;
        shelf.checkAt({50,400},10000,Shelf::Front::Full);verify(!shelf.shown);
        shelf.checkAt({50,1049},10100,Shelf::Front::Full);verify(shelf.shown);
        shelf.checkAt({50,400},11300,Shelf::Front::Full);verify(!shelf.shown);
        shelf.checkAt({50,400},11400,Shelf::Front::Desktop);verify(shelf.shown);
        shelf.cfg.hide=true;shelf.checkAt({50,400},12600,Shelf::Front::Desktop);verify(shelf.shown);
        shelf.checkAt({50,400},12700,Shelf::Front::Maximized);verify(!shelf.shown);
        shelf.checkAt({50,1049},13000,Shelf::Front::Maximized);verify(shelf.shown);
        shelf.checkAt({50,400},14200,Shelf::Front::Maximized);verify(!shelf.shown);
        shelf.checkAt({50,400},14500,Shelf::Front::Desktop);verify(shelf.shown);
        shelf.checkAt({50,400},16500,Shelf::Front::Normal);verify(shelf.shown);
        RECT area={0,0,2100,1010};
        verify(Shelf::classify(area,shelf.screen,area,true,true)==Shelf::Front::Maximized);
        verify(Shelf::classify(shelf.screen,shelf.screen,area,false,false)==Shelf::Front::Full);
        RECT other={-1920,0,0,1080};
        verify(Shelf::classify(other,shelf.screen,area,true,true)==Shelf::Front::Normal);
        // The shell can report a stale work area during F11. The live monitor
        // has priority, even for a zoomed window retaining a title-bar style.
        verify(Shelf::classify({6,6,2094,1044},shelf.screen,area,true,true,1.5f)==Shelf::Front::Full);
        verify(Shelf::classify({8,8,2092,1002},shelf.screen,area,true,true,1.25f)==Shelf::Front::Maximized);
        verify(Shelf::classify({80,0,2100,1050},shelf.screen,area,true,true,2.f)==Shelf::Front::Normal);
        const RECT secondaryWork={-1920,0,0,1000};
        verify(Shelf::classify({-1912,8,-8,1072},other,secondaryWork,false,false,2.f)==Shelf::Front::Full);
        verify(Shelf::classify({-1912,8,-8,992},other,secondaryWork,true,true,2.f)==Shelf::Front::Maximized);
        // A parked mouse must not pin the shelf after maximizing, F11 or
        // Alt+Tab. Moving to the bottom again remains an explicit reveal.
        const HWND app1=shelf.window,app2=GetDesktopWindow();
        const POINT edge={250,1049};
        panelHeld=true;
        shelf.checkAt(edge,17000,Shelf::Front::Maximized,app1);verify(!shelf.shown);
        panelHeld=false;
        shelf.checkAt(edge,18200,Shelf::Front::Maximized,app1);verify(!shelf.shown);
        shelf.checkAt({250,840},18300,Shelf::Front::Maximized,app1);
        shelf.checkAt(edge,18400,Shelf::Front::Maximized,app1);verify(shelf.shown);
        shelf.checkAt(edge,18500,Shelf::Front::Full,app1);verify(!shelf.shown);
        shelf.checkAt({251,1049},19500,Shelf::Front::Full,app1);verify(!shelf.shown);
        shelf.checkAt({300,1049},19600,Shelf::Front::Full,app1);verify(shelf.shown);
        shelf.checkAt({300,1049},19700,Shelf::Front::Full,app2);verify(!shelf.shown);
        shelf.checkAt({300,1049},20900,Shelf::Front::Full,app2);verify(!shelf.shown);
        shelf.checkAt(edge,21000,Shelf::Front::Desktop);verify(shelf.shown);
        shelf.cfg.hide=false;
        shelf.checkAt({300,500},21100,Shelf::Front::Maximized,app1);verify(shelf.shown);
        shelf.checkAt({300,500},21200,Shelf::Front::Full,app1);verify(!shelf.shown);
        shelf.checkAt({300,500},21300,Shelf::Front::Desktop);verify(shelf.shown);
        shelf.cfg.hide=true;
        std::cout<<"Window changes, parked pointer, F11, multi-DPI and explicit reveal passed\n";
        {
            Shelf fixtureShelf;
            Item folder,member,solo;
            folder.key=L"folder:test";member.key=L"pin:e";member.target=L"C:\\example.exe";
            solo.key=L"pin:solo";solo.target=L"C:\\solo.exe";
            folder.children={member};fixtureShelf.base={folder,solo};
            vector<App> running;
            for(int n=0;n<8;n++)running.push_back({nullptr,L"C:\\ordinary"+std::to_wstring(n)+L".exe",L"Demo",L"Application"});
            running.push_back({nullptr,L"C:\\Example.exe",L"Example",L"Test"});
            running.push_back(running.back());running.push_back({nullptr,solo.target,L"Solo",L"Pin"});
            auto next=fixtureShelf.windowItems(running);
            verify(next.size()==9&&next.front().windows.empty()&&next[1].windows.size()==1);
            verify(next.back().windows.size()==2&&next.back().member==member.key);
            fixtureShelf.excluded={member.target};
            verify(fixtureShelf.windowItems(running).size()==8);
            fixtureShelf.cfg.running=false;
            verify(fixtureShelf.windowItems(running).size()==2);
        }
        {
            // The same package can have a different version and executable
            // name after an update. ChatGPT Classic must stay independent.
            const wstring old=L"C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1.2.3_x64__2p2nqsd0c76g0\\app\\Codex.exe";
            const wstring current=L"C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.4.5.6_x64__2p2nqsd0c76g0\\app\\ChatGPT.exe";
            const wstring classic=L"C:\\Program Files\\WindowsApps\\OpenAI.ChatGPT-Desktop_1.0.0.0_x64__2p2nqsd0c76g0\\app\\ChatGPT.exe";
            verify(!dock_codex::packaged(classic)&&!dock_codex::packaged(L"C:\\Apps\\ChatGPT.exe"));
            Icon prior(old),updated(current),store(dock_codex::shell);
            verify(prior.bitmap&&prior.pixels==updated.pixels&&prior.pixels==store.pixels);
            vector<App> running={{nullptr,current,L"ChatGPT",L"test"},{nullptr,classic,L"ChatGPT",L"test"}};
            Shelf test;
            auto first=test.windowItems(running);
            verify(first.size()==2&&first[0].label==L"Codex"&&first[1].label==L"ChatGPT");
            Item pin;pin.key=L"pin:codex";pin.file=pin.target=old;pin.label=L"Codex";
            test.base={pin};
            auto next=test.windowItems(running);
            verify(next.size()==2&&next[0].windows.size()==1&&next[1].target==classic);
            Item folder;folder.key=L"folder:test";folder.children={pin};
            test.base={folder};
            next=test.windowItems(running);
            verify(next.size()==3&&next[1].member==pin.key&&next[2].target==classic);
            test.base.clear();test.excluded={old};
            next=test.windowItems(running);
            verify(next.size()==1&&next.front().target==classic);
        }
        {
            auto* drop=new DockDrop(shelf);
            const wstring token=L"0011aabb2233ccdd4455eeff66778899",payload=L"feimo-library:"+token;
            auto object=dragText(payload);
            const auto cursor=[&](int slot){
                const int i=std::clamp(slot,0,int(shelf.base.size())-1);
                POINT pt={LONG(shelf.items[i].x+(slot>i?.25f:-.25f)*shelf.spacing),LONG(shelf.shell.Y+shelf.bar*.5f)};
                verify(ClientToScreen(shelf.window,&pt));return POINTL{pt.x,pt.y};
            };
            const auto from=cursor(1),middle=cursor(3),end=cursor(int(shelf.base.size()));
            DWORD effect=DROPEFFECT_COPY|DROPEFFECT_MOVE;
            verify(libraryToken(object.Get())==token);
            drop->DragEnter(object.Get(),0,from,&effect);
            verify(effect==DROPEFFECT_COPY&&shelf.overDrop&&shelf.libraryInsert==1);
            drop->DragOver(0,middle,&effect);
            verify(effect==DROPEFFECT_COPY&&shelf.libraryInsert==3&&shelf.dropTarget==-1);
            drop->Drop(object.Get(),0,middle,&effect);
            verify(events.size()==1&&events.front()==L"libraryDrop\t"+token+L"\t3");
            events.clear();
            verify(!shelf.overDrop&&shelf.libraryInsert<0);
            effect=DROPEFFECT_COPY;
            drop->DragEnter(object.Get(),0,end,&effect);
            verify(shelf.libraryInsert==int(shelf.base.size()));
            drop->DragLeave();verify(events.empty()&&!shelf.overDrop&&shelf.libraryInsert<0);
            effect=DROPEFFECT_COPY;
            drop->DragEnter(object.Get(),0,end,&effect);
            POINTL outside={end.x,end.y-shelf.height};
            drop->Drop(object.Get(),0,outside,&effect);
            verify(effect==DROPEFFECT_NONE&&events.empty()&&!shelf.overDrop);
            for(const wstring& bad:{L"ordinary text",L"feimo-library:12",L"feimo-library:AA11aabb2233ccdd4455eeff66778899",
                      L"feimo-library:0011aabb2233ccdd4455eeff66778899\t5",L"feimo-library:0011aabb2233ccdd4455eeff6677889x"}){
                auto invalid=dragText(bad);effect=DROPEFFECT_COPY;
                drop->DragEnter(invalid.Get(),0,from,&effect);
                drop->Drop(invalid.Get(),0,middle,&effect);
                verify(effect==DROPEFFECT_NONE&&events.empty()&&!shelf.overDrop);
            }
            effect=DROPEFFECT_MOVE;
            drop->DragEnter(object.Get(),0,end,&effect);
            verify(effect==DROPEFFECT_NONE);
            drop->Drop(object.Get(),0,end,&effect);verify(events.empty());
            shelf.cfg.suspend=true;effect=DROPEFFECT_COPY;
            drop->DragEnter(object.Get(),0,middle,&effect);
            verify(effect==DROPEFFECT_NONE);drop->DragLeave();
            shelf.cfg.suspend=false;
            drop->Release();
            // Releasing an internal drag outside the strip is also a cancel.
            shelf.pressed=1;shelf.drag=3;
            shelf.handle(WM_LBUTTONUP,0,MAKELPARAM(4,-10));verify(events.empty());
            std::cout<<"Library token, insertion, malformed payload and cancellation passed\n";
        }
        shelf.hide();
        wchar_t exe[MAX_PATH]={};GetModuleFileNameW(nullptr,exe,MAX_PATH);
        PIDLIST_ABSOLUTE pidl=nullptr;verify(SUCCEEDED(SHParseDisplayName(exe,nullptr,&pidl,0,nullptr)));
        ComPtr<IDataObject> data;
        ComPtr<IShellFolder> parent;
        PCUITEMID_CHILD child=nullptr;
        verify(SUCCEEDED(SHBindToParent(pidl,IID_PPV_ARGS(&parent),&child)));
        verify(SUCCEEDED(parent->GetUIObjectOf(nullptr,1,&child,IID_IDataObject,nullptr,reinterpret_cast<void**>(data.GetAddressOf()))));
        FORMATETC fmt={CF_HDROP,nullptr,DVASPECT_CONTENT,-1,TYMED_HGLOBAL};
        verify(SUCCEEDED(data->QueryGetData(&fmt)));
        CoTaskMemFree(pidl);
        auto* target=new DockDrop(shelf);
        DWORD effect=DROPEFFECT_COPY|DROPEFFECT_LINK|DROPEFFECT_MOVE;
        POINTL p={-32000,-32000};target->DragEnter(data.Get(),0,p,&effect);
        verify(effect==DROPEFFECT_LINK);
        target->Drop(data.Get(),0,p,&effect);
        verify(events.size()==1&&events.front()==wstring(L"drop\t\t")+exe);
        target->Release();DestroyWindow(shelf.window);
        {
            pending.items=L"home\tHome\nlibrary\tLibrary";pending.running=false;
            for(int i=2;i<27;++i)pending.items+=L"\nnotes\t"+std::to_wstring(i);
            pending.suspend=true;
            Shelf dense;dense.configure();
            verify(dense.base.size()==25&&dense.base.back().label==L"24");
            dense.items=dense.base;
            dense.unit=1.5f;dense.work={0,0,880,750};dense.place(true);
            verify(dense.width<=880&&dense.size>0);
            for(int i=0;i<25;i++)verify(dense.hit(dense.items[i].x,dense.shell.Y+dense.bar*.5f)==i);
        }
        std::cout<<"OLE drop and fullscreen edge transitions passed\n";
        verifyFullscreenFrame();
        verifyMemory(png);
        verifyStableGlass(png,false);
        verifyStableGlass(png,true);
    }
    GdiplusShutdown(gdipToken);CoUninitialize();
}
