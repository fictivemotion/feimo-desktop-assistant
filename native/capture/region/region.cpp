// One request after explicit region selection. No hooks, clipboard or disk files.
#include <windows.h>
#include <objidl.h>
#include <gdiplus.h>
#include <dwmapi.h>
#include <cstdint>
#include <cwchar>
#include <algorithm>

namespace {
struct Selection { int x,y,w,h; };
static_assert(sizeof(Selection)==16);
bool snapshot(HDC target,const Selection& rect){
    const int x=GetSystemMetrics(SM_XVIRTUALSCREEN),y=GetSystemMetrics(SM_YVIRTUALSCREEN);
    const int w=GetSystemMetrics(SM_CXVIRTUALSCREEN),h=GetSystemMetrics(SM_CYVIRTUALSCREEN);
    if(rect.x<x||rect.y<y||int64_t(rect.x)+rect.w>int64_t(x)+w+1||
       int64_t(rect.y)+rect.h>int64_t(y)+h+1)return false;
    DwmFlush();
    HDC screen=GetDC(nullptr);
    if(!screen)return false;
    BOOL copied=BitBlt(target,0,0,rect.w,rect.h,screen,rect.x,rect.y,SRCCOPY);
    ReleaseDC(nullptr,screen);
    return copied!=0;
}
bool sendImage(HANDLE output,IStream* encoded){
    STATSTG stats{};
    HGLOBAL memory=nullptr;
    if(FAILED(encoded->Stat(&stats,STATFLAG_NONAME))||stats.cbSize.QuadPart>24000000||
       FAILED(GetHGlobalFromStream(encoded,&memory)))return false;
    const auto* data=static_cast<const BYTE*>(GlobalLock(memory));
    if(!data)return false;
    DWORD remaining=stats.cbSize.LowPart;
    while(remaining>0){
        DWORD n=0;
        if(!WriteFile(output,data,std::min(remaining,65536ul),&n,nullptr)||n==0)break;
        data+=n;
        remaining-=n;
    }
    GlobalUnlock(memory);
    return remaining==0;
}
bool capture(HANDLE output,const Selection& rect,bool fixture){
    if(rect.w<1||rect.h<1||rect.w>16384||rect.h>16384||int64_t(rect.w)*rect.h>64000000)return false;
    BITMAPINFO info{};
    auto& h=info.bmiHeader;
    h.biSize=sizeof(h);h.biWidth=rect.w;h.biHeight=-rect.h;
    h.biPlanes=1;h.biBitCount=32;h.biCompression=BI_RGB;
    HDC dc=CreateCompatibleDC(nullptr);
    if(!dc)return false;
    void* bits=nullptr;
    HBITMAP image=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&bits,nullptr,0);
    if(!image){DeleteDC(dc);return false;}
    HGDIOBJ original=SelectObject(dc,image);
    bool ok=false;
    if(fixture){
        // A deterministic test source. Never read desktop pixels in this mode.
        RECT area={0,0,rect.w,rect.h};
        auto brush=CreateSolidBrush(RGB(35,72,184));FillRect(dc,&area,brush);DeleteObject(brush);
        SetPixel(dc,0,0,RGB(161,27,79));SetPixel(dc,rect.w-1,rect.h-1,RGB(1,122,24));
        ok=true;
    }else ok=snapshot(dc,rect);
    GdiFlush();
    SelectObject(dc,original);
    DeleteDC(dc);
    if(ok){
        ok=false;
        IStream* stream=nullptr;
        if(SUCCEEDED(CreateStreamOnHGlobal(nullptr,TRUE,&stream))){
            const CLSID png={0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0,0,0xf8,0x1e,0xf3,0x2e}};
            Gdiplus::Bitmap bitmap(rect.w,rect.h,rect.w*4,PixelFormat32bppRGB,static_cast<BYTE*>(bits));
            if(bitmap.Save(stream,&png,nullptr)==Gdiplus::Ok)ok=sendImage(output,stream);
            stream->Release();
        }
    }
    DeleteObject(image);
    return ok;
}
}
int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR command,int){
    HANDLE input=GetStdHandle(STD_INPUT_HANDLE),output=GetStdHandle(STD_OUTPUT_HANDLE);
    if(GetFileType(input)!=FILE_TYPE_PIPE||GetFileType(output)!=FILE_TYPE_PIPE)return 1;
    const bool fixture=wcscmp(command,L"--fixture")==0;
    if(!fixture&&*command)return 1;
    Selection rect{};
    DWORD read=0;
    if(!ReadFile(input,&rect,sizeof(rect),&read,nullptr)||read!=sizeof(rect))return 1;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    Gdiplus::GdiplusStartupInput init;
    ULONG_PTR token=0;
    if(Gdiplus::GdiplusStartup(&token,&init,nullptr)!=Gdiplus::Ok)return 2;
    bool success=capture(output,rect,fixture);
    Gdiplus::GdiplusShutdown(token);
    return success?0:3;
}
