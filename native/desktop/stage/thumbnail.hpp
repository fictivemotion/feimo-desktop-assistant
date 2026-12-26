#pragma once
#include <dwmapi.h>
#include <atomic>
#include "scene.hpp"

namespace live {
constexpr UINT ready=WM_APP+132;
struct Dib {
    HDC dc=nullptr;
    HBITMAP bitmap=nullptr;
    HGDIOBJ old=nullptr;
    DWORD *pixels=nullptr;
    int w=0,h=0;
    Dib()=default;
    Dib(const Dib&)=delete;
    bool create(int width,int height){
        w=width;h=height;
        BITMAPINFO b{};b.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
        b.bmiHeader.biWidth=w;b.bmiHeader.biHeight=-h;b.bmiHeader.biPlanes=1;
        b.bmiHeader.biBitCount=32;
        dc=CreateCompatibleDC(nullptr);
        if(!dc)return false;
        bitmap=CreateDIBSection(dc,&b,DIB_RGB_COLORS,reinterpret_cast<void**>(&pixels),nullptr,0);
        if(!bitmap||!pixels)return false;
        old=SelectObject(dc,bitmap);
        return !!old;
    }
    ~Dib(){if(old)SelectObject(dc,old);if(bitmap)DeleteObject(bitmap);if(dc)DeleteDC(dc);}
};
struct Image {
    int w,h;
    std::vector<DWORD> data;
    Image(int width,int height):w(width),h(height),data(size_t(width)*height){}
    DWORD& at(int x,int y){return data[size_t(y)*w+x];}
};
struct Canvas {
    HWND host=nullptr;
    scene::Panel panel;
    bool flat=false;
    Dib output;
    bool open(HWND hwnd,const scene::Layout& view,bool simple=false){
        host=hwnd;panel=view.panel;flat=simple;
        return output.create(panel.w,panel.h);
    }
    bool present(){
        POINT dst{panel.x,panel.y},src{};
        SIZE size{panel.w,panel.h};
        BLENDFUNCTION alpha{AC_SRC_OVER,0,255,AC_SRC_ALPHA};
        return !!UpdateLayeredWindow(host,nullptr,&dst,&size,output.dc,&src,0,&alpha,ULW_ALPHA);
    }
};
inline bool excluded(HWND hwnd){
    DWORD affinity=0;
    return GetWindowDisplayAffinity(hwnd,&affinity)&&affinity!=WDA_NONE;
}
struct Request {
    HWND window,owner;
    DWORD pid;
    float unit;
    std::atomic<bool> done=false,discard=false;
    std::shared_ptr<Image> result;
    Request(HWND h,HWND target,DWORD id,float u):window(h),owner(target),pid(id),unit(u){}
    bool valid()const{
        DWORD id=0;
        return !discard&&GetWindowThreadProcessId(window,&id)&&id==pid&&!IsIconic(window)&&!excluded(window);
    }
    // A legacy non-DPI-aware window can draw a logical-size PrintWindow surface
    // into the upper-left of a physical-size DIB. Only discard margins if they
    // are *untouched*. Black content is valid and never used to infer bounds.
    static constexpr DWORD untouched=0x01000000;
    static SIZE drawnExtent(const Dib& dib,SIZE logical){
        const SIZE full{dib.w,dib.h};
        if(logical.cx<3||logical.cy<3||logical.cx>=dib.w||logical.cy>=dib.h)return full;
        for(int y=0;y<dib.h;y++){
            const DWORD* row=dib.pixels+size_t(y)*dib.w;
            for(int x=y<logical.cy?logical.cx:0;x<dib.w;x++)if(row[x]!=untouched)return full;
        }
        return logical;
    }
    std::shared_ptr<Image> read(){
        RECT r{};
        if(!valid()||IsHungAppWindow(window)||!GetWindowRect(window,&r))return {};
        const int w=r.right-r.left,h=r.bottom-r.top;
        if(w<4||h<4||w>16384||h>16384||size_t(w)*h>16800000)return {};
        Dib original,scaled;
        float scale=std::min({1.f,unit*300.f/w,unit*188.f/h});
        const int tw=std::max(3,int(w*scale)),th=std::max(3,int(h*scale));
        if(!original.create(w,h)||!scaled.create(tw,th))return {};
        SIZE logical{w,h};
        const auto awareness=GetWindowDpiAwarenessContext(window);
        if(awareness&&!AreDpiAwarenessContextsEqual(awareness,GetThreadDpiAwarenessContext())){
            if(auto previous=SetThreadDpiAwarenessContext(awareness)){
                RECT source{};
                const bool ok=GetWindowRect(window,&source)!=FALSE;
                SetThreadDpiAwarenessContext(previous);
                if(ok&&source.right-source.left<w&&source.bottom-source.top<h){
                    logical={source.right-source.left,source.bottom-source.top};
                    std::fill_n(original.pixels,size_t(w)*h,untouched);
                }
            }
        }
        // Ask only this window to paint itself. No desktop DC, file, clipboard,
        // hidden minimised-window restore or system capture-setting changes.
        if(!PrintWindow(window,original.dc,2 /* PW_RENDERFULLCONTENT */)||!valid())return {};
        GdiFlush();
        const SIZE painted=drawnExtent(original,logical);
        SetStretchBltMode(scaled.dc,HALFTONE);SetBrushOrgEx(scaled.dc,0,0,nullptr);
        if(!StretchBlt(scaled.dc,0,0,tw,th,original.dc,0,0,painted.cx,painted.cy,SRCCOPY))return {};
        GdiFlush();
        int different=0;
        const DWORD ref=scaled.pixels[(th/2)*tw+tw/2];
        auto out=std::make_shared<Image>(tw,th);
        for(int y=0;y<th;y++)for(int x=0;x<tw;x++){
            DWORD c=scaled.pixels[y*tw+x];out->at(x,y)=c|0xff000000;
            if(x<tw/12||x>=tw-tw/12||y<th/7||y>=th-th/12)continue;
            different+=((ref^c)&0xf8f8f8)!=0;
        }
        if(different<std::max(2,tw*th/1500))return {};
        return out;
    }
    inline static std::atomic<int> active=0;
    static void CALLBACK work(PTP_CALLBACK_INSTANCE,void* p){
        std::unique_ptr<std::shared_ptr<Request>> job(static_cast<std::shared_ptr<Request>*>(p));
        auto& q=**job;
        try{q.result=q.read();}catch(...){}
        q.done.store(true,std::memory_order_release);
        --active;
        DWORD id=0;
        if(!q.discard&&GetWindowThreadProcessId(q.owner,&id)&&id==GetCurrentProcessId())
            PostMessageW(q.owner,ready,0,0);
    }
    static bool start(const std::shared_ptr<Request>& q){
        if(active.fetch_add(1)>=2){--active;return false;}
        auto ctx=new std::shared_ptr<Request>(q);
        if(TrySubmitThreadpoolCallback(work,ctx,nullptr))return true;
        delete ctx;--active;return false;
    }
};
// DWM needs a redirected, top-level destination. Each live thumbnail uses a
// local (0,0,w,h) rect behind the transparent hit/label layer. A failed
// registration never punches a hole in the painted fallback.
struct Thumbnail {
    HWND popup=nullptr;
    HWND sourceWindow=nullptr;
    HTHUMBNAIL thumb=nullptr;
    std::array<HTHUMBNAIL,8> taps{};
    SIZE source{1600,1000};
    std::shared_ptr<Request> job;
    std::shared_ptr<Image> image;
    bool tried=false,blocked=false;
    ULONGLONG refresh=0,waiting=0;
    Thumbnail()=default;
    Thumbnail(const Thumbnail&)=delete;
    ~Thumbnail(){reset();}
    void clearTaps(){
        for(auto& h:taps)if(h){DwmUnregisterThumbnail(h);h=nullptr;}
    }
    void drop(){
        clearTaps();sourceWindow=nullptr;
        if(thumb)DwmUnregisterThumbnail(thumb);
        if(popup)DestroyWindow(popup);
        thumb=nullptr;popup=nullptr;
    }
    void reset(){
        if(job)job->discard=true;
        job.reset();image.reset();drop();tried=blocked=false;refresh=waiting=0;
    }
    void dwm(HWND window){
        if(thumb||blocked)return;
        popup=CreateWindowExW(WS_EX_NOACTIVATE|WS_EX_TOOLWINDOW|WS_EX_TOPMOST|WS_EX_TRANSPARENT,
            L"STATIC",L"",WS_POPUP|SS_BLACKRECT,0,0,1,1,nullptr,nullptr,GetModuleHandleW(nullptr),nullptr);
        SIZE s{};
        if(!popup||FAILED(DwmRegisterThumbnail(popup,window,&thumb))||
           FAILED(DwmQueryThumbnailSourceSize(thumb,&s))||s.cx<2||s.cy<2){drop();return;}
        source=s;sourceWindow=window;
    }
    void open(Canvas& canvas,HWND window,DWORD pid){
        if(blocked)return;
        if(job&&job->done.load(std::memory_order_acquire)){
            if(job->result)image=job->result;
            job.reset();tried=true;waiting=0;
            if(image)drop();else dwm(window);
            refresh=GetTickCount64()+950;
        }
        if(tried)return;
        if(excluded(window)){blocked=true;image.reset();drop();return;}
        if(IsIconic(window)){tried=true;dwm(window);return;}
        if(!waiting)waiting=GetTickCount64();
        // A slow or non-responsive app must not prevent the rest of the list
        // from obtaining native previews when both worker slots are occupied.
        if(!image&&!thumb&&GetTickCount64()-waiting>=280)dwm(window);
        if(job)return;
        RECT r{};
        if(GetWindowRect(window,&r)&&r.right>r.left&&r.bottom>r.top)source={r.right-r.left,r.bottom-r.top};
        auto next=std::make_shared<Request>(window,canvas.host,pid,canvas.panel.unit);
        if(Request::start(next))job=next;
    }
    // Keep minimized pixels entirely in DWM. Accumulate low-opacity neighbours
    // around the native image. No screen read-back or protected-content access.
    void nativeBlur(int w,int h,float radius,BYTE alpha){
        if(radius<.55f||!sourceWindow||!thumb){clearTaps();return;}
        for(int i=0;i<int(taps.size());i++){
            auto& tap=taps[i];
            if(!tap&&FAILED(DwmRegisterThumbnail(popup,sourceWindow,&tap)))break;
            const float angle=i*2.399963f,d=radius*std::sqrt((i+1)/4.5f);
            const int dx=std::clamp(int(std::round(d*std::cos(angle))),1-w,w-1);
            const int dy=std::clamp(int(std::round(d*std::sin(angle))),1-h,h-1);
            DWM_THUMBNAIL_PROPERTIES p{};
            p.dwFlags=DWM_TNP_RECTDESTINATION|DWM_TNP_RECTSOURCE|DWM_TNP_VISIBLE|DWM_TNP_OPACITY;
            p.fVisible=TRUE;p.opacity=BYTE(alpha/(i+2));
            p.rcDestination={std::max(dx,0),std::max(dy,0),w+std::min(dx,0),h+std::min(dy,0)};
            p.rcSource={MulDiv(std::max(-dx,0),source.cx,w),MulDiv(std::max(-dy,0),source.cy,h),
                MulDiv(w-std::max(dx,0),source.cx,w),MulDiv(h-std::max(dy,0),source.cy,h)};
            if(FAILED(DwmUpdateThumbnailProperties(tap,&p))){clearTaps();break;}
        }
    }
    bool show(const Canvas& canvas,const scene::Pose& pose,float blur=0){
        if(!thumb)return false;
        const auto& b=pose.box;
        int x=int(std::round(b.x)),y=int(std::round(b.y)),w=int(std::round(b.w)),h=int(std::round(b.h));
        if(pose.alpha<.15f||w<3||h<3){ShowWindow(popup,SW_HIDE);return false;}
        DWM_THUMBNAIL_PROPERTIES props{};
        props.dwFlags=DWM_TNP_RECTDESTINATION|DWM_TNP_VISIBLE|DWM_TNP_OPACITY|DWM_TNP_SOURCECLIENTAREAONLY;
        props.fVisible=TRUE;props.opacity=BYTE(255*scene::sat(pose.alpha));
        props.rcDestination={0,0,w,h};
        int d=std::max(2,int(std::min(w,h)*.12f));
        HRGN shape=CreateRoundRectRgn(0,0,w+1,h+1,d,d),clip=CreateRectRgn(-x,-y,canvas.panel.w-x,canvas.panel.h-y);
        CombineRgn(shape,shape,clip,RGN_AND);DeleteObject(clip);
        if(!SetWindowRgn(popup,shape,FALSE))DeleteObject(shape);
        if(!SetWindowPos(popup,canvas.host,canvas.panel.x+x,canvas.panel.y+y,w,h,
                         SWP_NOACTIVATE|SWP_NOSENDCHANGING)||
           FAILED(DwmUpdateThumbnailProperties(thumb,&props))){drop();return false;}
        nativeBlur(w,h,blur*canvas.panel.unit,props.opacity);
        if(!IsWindowVisible(popup))ShowWindow(popup,SW_SHOWNOACTIVATE);
        SetWindowPos(popup,canvas.host,0,0,0,0,SWP_NOACTIVATE|SWP_NOMOVE|SWP_NOSIZE);
        return true;
    }
};
}
