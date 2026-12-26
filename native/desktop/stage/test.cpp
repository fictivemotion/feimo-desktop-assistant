#include <cstdio>
#include <cstdlib>
#include "stage.cpp"
#include "fixture.hpp"

#define CHECK(test) do {if(!(test)){printf("FAIL line %d\n",__LINE__);return 1;}} while(false)

LRESULT CALLBACK fakeProc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
    if(msg==WM_PAINT){PAINTSTRUCT ps{};BeginPaint(hwnd,&ps);fakeProc(hwnd,WM_PRINT,(WPARAM)ps.hdc,0);EndPaint(hwnd,&ps);return 0;}
    if(msg==WM_PRINT||msg==WM_PRINTCLIENT){
        HDC dc=(HDC)wp;RECT r{};GetClientRect(hwnd,&r);
        for(int i=0;i<2;i++){
            RECT half{r.right*i/2,0,r.right*(i+1)/2,r.bottom};
            auto brush=CreateSolidBrush(i?RGB(32,85,227):RGB(240,58,40));
            FillRect(dc,&half,brush);DeleteObject(brush);
        }
        return 0;
    }
    return DefWindowProcW(hwnd,msg,wp,lp);
}

int wmain(int argc,wchar_t** argv){
    for(const auto& screen:std::vector<RECT>{{0,0,1920,1040},{-2560,-440,0,1000},{120,-1080,920,-510},{-450,90,-90,640}}){
        for(float scale:{1.f,1.5f,2.5f})for(int x:{int(screen.left),int(screen.right)})for(int n:{1,2,3,7,37,205}){
            const auto box=scene::place(screen.left,screen.top,screen.right,screen.bottom,x,screen.bottom,scale,n);
            CHECK(box.x>=screen.left&&box.y>=screen.top&&box.w>0&&box.h>0);
            CHECK(box.x+box.w<=screen.right&&box.y+box.h<=screen.bottom);
            CHECK(box.slots>=1&&box.slots<=3&&box.slots<=n);
            Layout view{box,n};
            for(int i=0;i<n;++i){
                auto p=view.pose(i,float(i),1.65f,.5f);
                CHECK(p.box.x>=0&&p.box.y>=0&&p.box.x+p.box.w<=box.w&&p.box.y+p.box.h<=box.h);
                CHECK(p.hit(p.box.cx(),p.box.cy(),box.unit));
                CHECK(!p.hit(0,0,box.unit));
            }
            for(int y=0;y<box.h;y+=3){
                float sum=0;for(int i=0;i<int(sigmas.size());++i)sum+=view.mask(i,float(y));
                CHECK(std::abs(sum-view.opacity(float(y)))<.0001f);
            }
            CHECK(view.sigma(box.h*.5f)==0&&view.opacity(box.h*.5f)==1);
        }
    }
    // No fourth slot even half-way through a scroll, and no unblurred outer
    // cards with exactly three running applications.
    for(int count:{3,4,6,205}){
        Layout view{{0,0,524,992,3,2},count};
        CHECK(view.cyclic()&&view.fades());
        for(float x:{-2.f,-.5f,0.f,.1f,.49f,.5f,.51f,.98f,1.f,4.5f,876.f}){
            int visible=0;for(int i=0;i<count;i++)visible+=view.within(i,x);
            CHECK(visible==3);
        }
        CHECK(view.sigma(496.f)==0&&view.sigma(375.f)==0&&view.sigma(618.f)==0);
        CHECK(view.sigma(180.f)>3.5f&&view.sigma(812.f)>3.5f);
        CHECK(view.sigma(112.f)>view.sigma(180.f)&&view.sigma(180.f)>view.sigma(260.f));
        CHECK(view.opacity(180.f)>.6f&&view.opacity(180.f)<1.f);
        CHECK(view.center(count-1,0)<view.center(0,0)&&view.center(0,0)<view.center(1,0));
    }
    CHECK(scene::place(0,0,280,210,90,210,1,12).slots==1);
    CHECK(scene::place(0,0,480,420,90,420,1,12).slots==3);
    CHECK(exclusions::digest(L"file/APP.exe")==exclusions::digest(L"File/app.EXE"));
    CHECK(exclusions::validKey(exclusions::digest(L"file/app.exe")));
    CHECK(exclusions::digest(L"file/app.exe")!=exclusions::digest(L"file/other.exe"));
    CHECK(exclusions::menuLabel(L"R&D")==L"R&&D");
    {
        live::Dib image;CHECK(image.create(786,669));
        std::fill_n(image.pixels,size_t(image.w)*image.h,live::Request::untouched);
        for(int y=0;y<446;y++)std::fill_n(image.pixels+y*image.w,524,0xff000000u);
        SIZE logical{524,446};
        CHECK(live::Request::drawnExtent(image,logical).cx==524);
        image.pixels[524]=0xff000000u;
        CHECK(live::Request::drawnExtent(image,logical).cx==786);
        image.pixels[524]=live::Request::untouched;
        image.pixels[446*image.w]=0;
        CHECK(live::Request::drawnExtent(image,logical).cy==669);
    }
    Wheel wheel;
    CHECK(wheel.feed(-40,false)==0&&wheel.feed(-40,false)==0&&wheel.feed(-40,false)==1);
    CHECK(wheel.feed(-60,true)==0&&wheel.feed(-60,true)==-1);
    CHECK(wheel.feed(480,true)==4&&wheel.feed(120,false)==-1);
    Spring spring;
    for(int frame=0;frame<100;frame++)spring.step(8,1.f/60,16,true);
    CHECK(spring.at==8);spring.step(3,.1f,21,false);CHECK(spring.at==3);
    const auto original=GetThreadDesktop(GetCurrentThreadId());
    const auto deskName=L"FeimoStageTest_"+std::to_wstring(GetCurrentProcessId())+L"_"+std::to_wstring(GetTickCount64());
    auto isolated=CreateDesktopW(deskName.c_str(),nullptr,nullptr,0,DESKTOP_CREATEWINDOW|DESKTOP_CREATEMENU|DESKTOP_READOBJECTS|DESKTOP_WRITEOBJECTS|DESKTOP_ENUMERATE,nullptr);
    CHECK(isolated&&SetThreadDesktop(isolated));
    wchar_t name[256]{};DWORD size=0;
    CHECK(GetUserObjectInformationW(GetThreadDesktop(GetCurrentThreadId()),UOI_NAME,name,sizeof(name),&size)&&name==deskName);
    CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    GdiplusStartupInput startup;
    ULONG_PTR gdip=0;
    CHECK(GdiplusStartup(&gdip,&startup,nullptr)==Ok);
    // Only our own HWNDs on the isolated, non-input desktop. Never enumerate, activate or capture any other window.
    WNDCLASSW wc{};wc.lpszClassName=L"FeimoStageFixture";wc.lpfnWndProc=fakeProc;
    wc.hInstance=GetModuleHandleW(nullptr);CHECK(RegisterClassW(&wc));
    auto create=[](int w,int h){return CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW|(w==524?WS_EX_LAYERED:0),
        w==524?L"STATIC":L"FeimoStageFixture",L"Fixture",WS_POPUP,0,0,w,h,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);};
    HWND host=create(524,992),example=create(1480,1020);
    CHECK(host&&example&&!IsWindowVisible(host)&&!IsWindowVisible(example));
    ShowWindow(example,SW_SHOWNOACTIVATE);UpdateWindow(example);DwmFlush();
    HWND sibling=create(1230,770);CHECK(sibling);ShowWindow(sibling,SW_SHOWNOACTIVATE);
    const Panel panel{0,0,524,992,3,2};
    wchar_t tempRoot[MAX_PATH+1]{};
    CHECK(GetTempPathW(ARRAYSIZE(tempRoot),tempRoot));
    const wstring sandbox=wstring(tempRoot)+deskName;
    CHECK(CreateDirectoryW(sandbox.c_str(),nullptr));
    const auto profile=sandbox+L"\\stage-exclusions.txt";
    {
        Stage s;
        s.host=host;s.panel=s.capacity=panel;s.motion=false;s.frame.open(panel);
        CHECK(s.prefs.load(profile));
        const auto key=exclusions::digest(L"file/application");
        for(int i=0;i<4;i++){
            auto t=make_unique<Task>();
            t->window=i==3?sibling:example;t->pid=GetCurrentProcessId();
            t->app=i%3?exclusions::digest(L"file/"+std::to_wstring(i)):key;
            t->program=i%3?L"应用 "+std::to_wstring(i):L"绘图 & 阅读";
            admit(s.tasks,std::move(t));
        }
        CHECK(s.tasks.size()==3&&s.tasks[0]->members.size()==2);
        CHECK(s.canvas.open(host,s.layout(),false));
        auto img=std::make_shared<live::Image>(300,188);
        for(int y=0;y<img->h;y++)for(int x=0;x<img->w;x++)
            img->at(x,y)=(x%6)<3?0xfffafafa:0xff080808;
        auto present=[&](){
            for(auto& t:s.tasks){
                t->preview.image=img;t->preview.tried=true;t->preview.source={300,188};
            }
            s.render();
        };
        present();
        auto range=[&](int row){
            int lowest=255,highest=0;
            for(int x=170;x<320;x++){
                int sample=s.canvas.output.pixels[row*panel.w+x]&255;
                lowest=std::min(lowest,sample);highest=std::max(highest,sample);
            }
            return highest-lowest;
        };
        CHECK(range(496)>190&&range(180)<75&&range(812)<75);
        printf("Three-group contrast center=%d above=%d below=%d\n",range(496),range(180),range(812));
        for(int i=1;i<=3;i++){
            s.receive(WM_MOUSEWHEEL,MAKEWPARAM(0,-120),0);present();
            CHECK(s.focus==i%3&&s.hit(262,496)==s.focus);
        }
        s.receive(WM_KEYDOWN,VK_RIGHT,0);present();
        CHECK(s.focus==0&&s.tasks[0]->member==1&&s.tasks[0]->window==sibling);
        s.receive(WM_KEYDOWN,VK_LEFT,0);present();
        CHECK(s.tasks[0]->member==0&&s.tasks[0]->window==example);
        HMENU group=s.popup(0);CHECK(group&&GetSubMenu(group,0));
        CHECK(GetMenuItemCount(GetSubMenu(group,0))==2);
        CHECK(GetMenuItemID(group,2)==Stage::hideGroup);DestroyMenu(group);
        CHECK(s.command(0,Stage::hideGroup));present();
        CHECK(s.tasks.size()==2&&s.hidden.size()==1&&s.hidden[0]->members.size()==2);
        CHECK(!s.hidden[0]->preview.image&&!s.hidden[0]->preview.thumb&&s.hidden[0]->caption.empty());
        CHECK(s.panel.slots==2&&s.panel.y+s.panel.h==panel.h);
        exclusions::Store fresh;
        CHECK(fresh.load(profile)&&fresh.items.size()==1&&fresh.index(key)==0);
        CHECK(fresh.items[0].label==L"绘图 & 阅读");
        CHECK(exclusions::Store::encode(fresh.items[0].key).find("application")==std::string::npos);
        Stage restarted;restarted.prefs=fresh;
        auto other=make_unique<Task>();other->app=key;
        restarted.tasks.push_back(std::move(other));restarted.filter();
        CHECK(restarted.tasks.empty()&&restarted.hidden.size()==1);
        HMENU restore=s.popup(0);CHECK(restore&&GetSubMenu(restore,1));
        CHECK(GetMenuItemID(GetSubMenu(restore,1),0)==Stage::restoreFirst);DestroyMenu(restore);
        CHECK(s.command(0,Stage::restoreFirst));present();
        CHECK(s.tasks.size()==3&&s.tasks[s.focus]->app==key&&s.panel.slots==3);
        while(!s.tasks.empty())CHECK(s.command(0,Stage::hideGroup));
        present();
        const auto b=restoreButton(s.panel);
        CHECK(s.prefs.items.size()==3&&s.hit(b.cx(),b.cy())==0&&s.hit(0,0)<0);
        CHECK((s.canvas.output.pixels[int(b.cy())*panel.w+int(b.cx())]>>24)>150);
        auto recovery=s.popup(-1);CHECK(recovery&&GetMenuItemID(recovery,4)==Stage::restoreAll);
        DestroyMenu(recovery);
        CHECK(s.command(-1,Stage::restoreAll));present();
        CHECK(s.tasks.size()==3&&s.hidden.empty()&&s.panel.slots==3);
        CHECK(fresh.load(profile)&&fresh.items.empty());
        s.prefs.writable=false;
        CHECK(!s.command(0,Stage::hideGroup)&&s.tasks.size()==3&&s.prefs.items.empty());
        s.sleep();
    }
    CHECK(DeleteFileW(profile.c_str())&&RemoveDirectoryW(sandbox.c_str()));

    for(bool flat:{true,false}){
        Stage stage;
        stage.host=host;stage.panel=panel;
        stage.frame.open(panel);
        const int apps[]={2,3,4,1,0,5};
        for(int i=0;i<6;++i){
            auto t=make_unique<Task>();
            t->window=example;t->pid=GetCurrentProcessId();t->app=std::to_wstring(i);
            auto icon=fixture::icon(apps[i]);
            t->loadIcon(icon);DestroyIcon(icon);
            admit(stage.tasks,std::move(t));
        }
        stage.tasks[0]->members.push_back({sibling,GetCurrentProcessId()});
        CHECK(stage.canvas.open(host,stage.layout(),flat));
        live::Request request(example,host,GetCurrentProcessId(),panel.unit);
        auto picture=request.read();
        CHECK(picture&&picture->w>50&&picture->h>50);
        auto fill=[&](){
            for(auto& t:stage.tasks){
                t->preview.tried=true;t->preview.image=picture;t->preview.source={1480,1020};
            }
        };
        stage.motion=false;stage.opened=ms();fill();stage.render();
        CHECK(stage.canvas.present());
        CHECK(!stage.moving&&!stage.leaving);
        const auto box=stage.tasks[0]->pose.box;
        auto actual=[&](float x,float y){return stage.canvas.output.pixels[int(y)*panel.w+int(x)];};
        const auto red=actual(box.cx()-box.w*.25f,box.cy()),blue=actual(box.cx()+box.w*.25f,box.cy());
        printf("Own HWND -> PrintWindow -> composed pixels %08lx/%08lx (flat=%d)\n",red,blue,flat);
        CHECK(((red>>16)&255)>210&&(red&255)<60&&(blue&255)>210&&((blue>>16)&255)<60);
        CHECK(actual(0,0)==0&&actual(float(panel.w-1),float(panel.h-1))==0);
        live::Thumbnail native;
        ShowWindow(example,SW_SHOWMINNOACTIVE);
        CHECK(IsIconic(example));
        native.dwm(example);CHECK(native.thumb&&native.popup);
        CHECK(!(GetWindowLongPtrW(native.popup,GWL_EXSTYLE)&WS_EX_NOREDIRECTIONBITMAP));
        CHECK(native.show(stage.canvas,stage.tasks[0]->pose));
        RECT actualBox{};CHECK(GetWindowRect(native.popup,&actualBox));
        CHECK(std::abs(actualBox.left-box.x)<=1&&std::abs(actualBox.top-box.y)<=1);
        CHECK(std::abs(actualBox.right-actualBox.left-box.w)<=1&&std::abs(actualBox.bottom-actualBox.top-box.h)<=1);
        CHECK(native.show(stage.canvas,stage.tasks[1]->pose,4.f));
        CHECK(native.taps[0]&&native.taps.back());
        CHECK(native.show(stage.canvas,stage.tasks[0]->pose,0.f)&&!native.taps[0]);
        native.reset();
        ShowWindow(example,SW_SHOWNOACTIVATE);
        auto center=stage.tasks[0]->pose.box;
        CHECK(stage.hit(center.cx(),center.cy())==0);
        CHECK(stage.hit(1,1)<0&&stage.hit(panel.w*.5f,center.cy()+panel.unit*80)<0);
        CHECK(stage.receive(WM_NCHITTEST,0,MAKELPARAM(1,1))==HTTRANSPARENT);
        HRGN region=CreateRectRgn(0,0,0,0);
        CHECK(GetWindowRgn(host,region)!=ERROR&&!PtInRegion(region,1,1));
        CHECK(PtInRegion(region,int(center.cx()),int(center.cy())));
        DeleteObject(region);
        for(int i=0;i<6;++i){
            stage.receive(WM_MOUSEWHEEL,MAKEWPARAM(0,-120),0);fill();stage.render();
            CHECK(stage.focus==(i+1)%6);
            auto b=stage.tasks[stage.focus]->pose.box;
            CHECK(stage.hit(b.cx(),b.cy())==stage.focus);
        }
        stage.receive(WM_KEYDOWN,VK_RIGHT,0);fill();stage.render();
        CHECK(stage.focus==0&&stage.tasks[0]->window==sibling);
        stage.receive(WM_KEYDOWN,VK_LEFT,0);fill();stage.render();
        CHECK(stage.focus==0&&stage.tasks[0]->window==example);
        stage.receive(WM_KEYDOWN,VK_UP,0);fill();stage.render();
        CHECK(stage.focus==5);
        stage.receive(WM_KEYDOWN,VK_HOME,0);fill();stage.render();
        CHECK(stage.focus==0);
        auto p=stage.tasks[1]->pose.box;
        const auto lp=MAKELPARAM(int(p.cx()),int(p.cy()));
        stage.receive(WM_LBUTTONDOWN,MK_SHIFT,lp);stage.receive(WM_LBUTTONUP,MK_SHIFT,lp);
        fill();stage.render();
        CHECK(stage.focus==1&&!stage.leaving&&!stage.chosen);
        if(!flat&&argc>=2){
            vector<fixture::Image> pics;
            for(int i=0;i<6;i++)pics.push_back(fixture::art(apps[i],533));
            stage.offset=stage.focus=0;stage.keyboard=false;stage.hot=-1;fill();stage.render();
            auto image=fixture::render(stage,pics);
            CHECK(image.at(0,0)==0&&image.at(523,991)==0);
            CHECK((image.at(262,496)>>24)>240);
            CHECK(fixture::save(image,argv[1]));
            wstring path=argv[1];auto ext=path.find_last_of(L'.');
            if(ext!=wstring::npos)path.resize(ext);
            // The fixture drives a deterministic 60 Hz clock. Mark it active so
            // move()/wake() cannot replace its epoch with the real Win32 timer.
            stage.motion=true;stage.moving=true;
            stage.opened=0;stage.last=0;
            fixture::Image strip(panel.w*5,panel.h);
            int slot=0;
            for(int frame=0;frame<=114;frame++){
                if(frame==33)stage.hot=0;
                if(frame==51)stage.move(1,false);
                if(frame==84){stage.leaving=true;stage.exitAt=frame*(1000./60);}
                const double now=frame*(1000./60);
                CHECK(stage.last<=now);
                fill();stage.update(now);
                CHECK(std::isfinite(stage.scroll.at)&&std::isfinite(stage.scroll.velocity));
                if(frame==9||frame==32||frame==50||frame==56||frame==83){
                    auto sample=fixture::render(stage,pics);
                    const auto shown=std::count_if(sample.data.begin(),sample.data.end(),
                        [](auto pixel){return (pixel>>24)>95;});
                    CHECK(shown>panel.w*panel.h/5);
                    if(frame==56)CHECK(stage.scroll.at>0&&stage.scroll.at<1);
                    if(frame==83)CHECK(std::abs(stage.scroll.at-1)<.01f);
                    for(int row=0;row<panel.h;row++)
                        std::copy_n(&sample.at(0,row),panel.w,&strip.at(slot*panel.w,row));
                    ++slot;
                }
                if(argc>=3&&frame%2==0&&frame<98){
                    auto sample=fixture::render(stage,pics);
                    CHECK(fixture::save(sample,path+L"-"+std::to_wstring(frame/2)+L".png"));
                }
                if(frame==97)break;
            }
            CHECK(slot==5&&fixture::save(strip,path+L"-frames.png"));
            stage.leaving=false;stage.moving=false;
        }
        stage.receive(WM_ACTIVATE,WA_ACTIVE,0);
        stage.chosen=example;
        stage.receive(WM_ACTIVATE,WA_INACTIVE,0);
        CHECK(stage.leaving&&!stage.chosen);
        stage.leaving=false;
        stage.receive(WM_KEYDOWN,VK_ESCAPE,0);
        CHECK(stage.leaving&&!stage.chosen&&!IsWindowVisible(host)&&IsWindowVisible(example));
    }
    DestroyWindow(host);DestroyWindow(example);DestroyWindow(sibling);
    GdiplusShutdown(gdip);CoUninitialize();
    SetThreadDesktop(original);CloseDesktop(isolated);
    puts("Layout, independent cards, grouping, wheel, hit holes, blur masks and cancel passed.");return 0;
}
