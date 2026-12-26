#pragma once
#include <windows.h>
#include <wincodec.h>
#include <magnification.h>
#include <algorithm>
#include <mutex>
#include <thread>
#include <vector>

#pragma comment(lib,"Magnification.lib")

// The hidden magnifier samples only the requested rectangle. Its first call
// can be expensive, so neither initialization nor capture runs on the Dock UI.
class DockBackdrop {
    struct Request {
        HWND dock=nullptr;
        RECT rect{};
        unsigned epoch=0;
    };
    struct Frame {
        int width,height;
        bool complete;
        std::vector<DWORD> values;
    };
    // Mag uses an internal HWND for this synchronous callback on some systems.
    // Never keep a pointer to the caller's output or to the Mag surface.
    inline static thread_local Frame* capture=nullptr;
    static BOOL CALLBACK receive(HWND,void* src,MAGIMAGEHEADER info,void*,MAGIMAGEHEADER,RECT,RECT,HRGN){
        Frame* f=capture;
        if(!f||!src||info.width!=UINT(f->width)||info.height!=UINT(f->height)||
           info.stride<info.width*4||info.cbSize<size_t(info.offset)+size_t(info.height-1)*info.stride+info.width*4)return FALSE;
        for(int y=0;y<f->height;y++){
            auto* row=static_cast<BYTE*>(src)+info.offset+size_t(y)*info.stride;
            memcpy(f->values.data()+size_t(y)*f->width,row,size_t(f->width)*4);
        }
        f->complete=true;
        return TRUE;
    }
    struct Source {
        HWND host=nullptr,reader=nullptr,excluded=nullptr;
        int width=0,height=0;
        bool started=false;
        void release(){
            if(reader){
                MagSetImageScalingCallback(reader,nullptr);
                DestroyWindow(reader);
            }
            if(host)DestroyWindow(host);
            if(started)MagUninitialize();
            host=reader=excluded=nullptr;
            started=false;
        }
        ~Source(){release();}
        bool init(HWND dock,int w,int h){
            if(!started)started=MagInitialize()!=FALSE;
            if(!started)return false;
            auto instance=GetModuleHandleW(nullptr);
            host=CreateWindowExW(WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE|WS_EX_LAYERED|WS_EX_TRANSPARENT,
                L"STATIC",nullptr,WS_POPUP,0,0,w,h,nullptr,nullptr,instance,nullptr);
            if(!host)return false;
            SetLayeredWindowAttributes(host,0,0,LWA_ALPHA);
            reader=CreateWindowExW(0,WC_MAGNIFIER,nullptr,WS_CHILD|WS_VISIBLE,0,0,w,h,host,nullptr,instance,nullptr);
            HWND ignore[]={dock,host};
            if(!reader||!MagSetWindowFilterList(reader,MW_FILTERMODE_EXCLUDE,2,ignore)||
               !MagSetImageScalingCallback(reader,receive))return false;
            width=w;
            height=h;
            excluded=dock;
            return true;
        }
        bool take(const Request& cmd,std::vector<DWORD>& result){
            RECT r=cmd.rect,clip{};
            MONITORINFO monitor={};
            monitor.cbSize=sizeof(monitor);
            if(!IsWindow(cmd.dock)||!GetMonitorInfoW(MonitorFromRect(&r,MONITOR_DEFAULTTONULL),&monitor)||
               !IntersectRect(&clip,&r,&monitor.rcMonitor))return false;
            const int w=clip.right-clip.left,h=clip.bottom-clip.top;
            if(excluded!=cmd.dock){
                release();
                if(!init(cmd.dock,w,h)){release();return false;}
            }
            if(width!=w||height!=h){
                const UINT flags=SWP_NOACTIVATE|SWP_NOMOVE|SWP_NOZORDER;
                if(!SetWindowPos(host,nullptr,0,0,w,h,flags)||!SetWindowPos(reader,nullptr,0,0,w,h,flags))return false;
                width=w;
                height=h;
            }
            Frame f{w,h,false,std::vector<DWORD>(size_t(w)*h)};
            capture=&f;
            const BOOL ok=MagSetWindowSource(reader,clip);
            capture=nullptr;
            if(!ok||!f.complete)return false;
            if(EqualRect(&r,&clip)){result.swap(f.values);return true;}
            // Extend edge pixels at display boundaries. Do not sample adjacent monitors.
            const int columns=r.right-r.left,rows=r.bottom-r.top;
            result.resize(size_t(columns)*rows);
            for(int y=0;y<rows;y++){
                auto* row=f.values.data()+std::clamp<int>(r.top+y-clip.top,0,h-1)*w;
                for(int x=0;x<columns;x++)
                    result[y*columns+x]=row[std::clamp<int>(r.left+x-clip.left,0,w-1)];
            }
            return true;
        }
    };
    HANDLE pending=nullptr;
    std::thread worker;
    std::mutex guard;
    Request request{},completed{};
    std::vector<DWORD> frame;
    bool stopping=false;
    void run(){
        HRESULT com=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
        SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
        Source source;
        for(;;){
            const DWORD status=MsgWaitForMultipleObjects(1,&pending,FALSE,INFINITE,QS_ALLINPUT);
            if(status==WAIT_OBJECT_0+1){
                MSG message={};
                while(PeekMessageW(&message,nullptr,0,0,PM_REMOVE)){
                    TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
                continue;
            }
            if(status!=WAIT_OBJECT_0)break;
            Request cmd;
            {
                std::lock_guard lock(guard);
                if(stopping)break;
                cmd=request;
            }
            if(!cmd.dock){source.release();continue;}
            std::vector<DWORD> image;
            try{if(!source.take(cmd,image))continue;}
            catch(...){source.release();continue;}
            std::lock_guard lock(guard);
            if(cmd.epoch==request.epoch){completed=cmd;frame.swap(image);}
        }
        source.release();
        if(SUCCEEDED(com))CoUninitialize();
    }
public:
    // Queue this region and consume the previous complete matching frame, if any.
    // Success returns tightly packed top-down BGRA, one DWORD per requested pixel.
    bool read(HWND dockWindow,RECT region,std::vector<DWORD>& bgra){
        const long long width=static_cast<long long>(region.right)-region.left,height=static_cast<long long>(region.bottom)-region.top;
        if(!dockWindow||width<=0||height<=0||width>8192||height>1024||width*height>2097152)return false;
        if(!pending){
            pending=CreateEventW(nullptr,FALSE,FALSE,nullptr);
            if(!pending)return false;
            try{worker=std::thread([this]{run();});}
            catch(...){CloseHandle(pending);pending=nullptr;return false;}
        }
        std::lock_guard lock(guard);
        // A capture started before a resize must not replace a frame requested
        // later, even if the user has since returned to the original bounds.
        if(request.dock!=dockWindow||!EqualRect(&request.rect,&region)){
            ++request.epoch;
            frame.clear();
        }
        request.dock=dockWindow;
        request.rect=region;
        SetEvent(pending);
        if(frame.empty()||completed.dock!=dockWindow||!EqualRect(&completed.rect,&region))return false;
        bgra.swap(frame);
        frame.clear();
        return true;
    }
    void reset(){
        if(!pending)return;
        std::lock_guard lock(guard);
        ++request.epoch;
        request.dock=nullptr;
        std::vector<DWORD>().swap(frame);
        SetEvent(pending);
    }
    ~DockBackdrop(){
        if(!pending)return;
        {std::lock_guard lock(guard);stopping=true;}
        SetEvent(pending);
        worker.join();
        CloseHandle(pending);
    }
};
