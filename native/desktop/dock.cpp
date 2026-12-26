#include <windows.h>
#include <windowsx.h>
#include <appmodel.h>
#include <objbase.h>
#include <gdiplus.h>
#include <shlobj.h>
#include <shellapi.h>
#include <shlwapi.h>
#include <shobjidl.h>
#include <exdisp.h>
#include <shlguid.h>
#include <dwmapi.h>
#include <shellscalingapi.h>
#include <wrl/client.h>
#include <vector>
#include <deque>
#include <atomic>
#include <chrono>
#include <string>
#include <memory>
#include <mutex>
#include <cmath>
#include <algorithm>
#include <array>
#include <sstream>
#include "dock-backdrop.hpp"
#include "dock-wechat.hpp"
#include "dock-codex.hpp"

using Microsoft::WRL::ComPtr;
using namespace Gdiplus;
using std::wstring;
using std::vector;
#define API extern "C" __declspec(dllexport)

// Ask Explorer for its current desktop view. This is the same flag as View > Show desktop icons.
// No desktop files, shortcut attributes or Explorer settings keys are written by Feimo.
API int DesktopIcons(int visible) {
    HRESULT init=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    if (FAILED(init) && init!=RPC_E_CHANGED_MODE) return -1;
    const auto query=[visible]() -> int {
        ComPtr<IShellWindows> windows;
        if (FAILED(CoCreateInstance(CLSID_ShellWindows,nullptr,CLSCTX_LOCAL_SERVER,IID_PPV_ARGS(&windows)))) return -1;
        VARIANT loc={},root={}; loc.vt=VT_I4; loc.lVal=CSIDL_DESKTOP;
        long handle=0;
        ComPtr<IDispatch> desktop;
        if (windows->FindWindowSW(&loc,&root,SWC_DESKTOP,&handle,SWFO_NEEDDISPATCH,&desktop)!=S_OK||!desktop) return -1;
        ComPtr<IServiceProvider> provider;
        ComPtr<IShellBrowser> browser;
        ComPtr<IShellView> view;
        ComPtr<IFolderView2> folder;
        if (FAILED(desktop.As(&provider))||
            FAILED(provider->QueryService(SID_STopLevelBrowser,IID_PPV_ARGS(&browser)))||
            FAILED(browser->QueryActiveShellView(&view))||FAILED(view.As(&folder))) return -1;
        DWORD flags=0;
        if (FAILED(folder->GetCurrentFolderFlags(&flags))) return -1;
        if (visible>=0 && (visible==0)!=bool(flags&FWF_NOICONS)) {
            if (FAILED(folder->SetCurrentFolderFlags(FWF_NOICONS,visible?0:FWF_NOICONS))) return -1;
            if (FAILED(folder->GetCurrentFolderFlags(&flags))) return -1;
        }
        return (flags&FWF_NOICONS)?0:1;
    };
    int result=query();
    if (SUCCEEDED(init)) CoUninitialize();
    return result;
}

// Use Explorer's reversible auto-hide setting. Never remove or stop the system taskbar.
API int TaskbarAutoHide(int desired) {
    APPBARDATA data={};
    data.cbSize=sizeof(data);
    data.hWnd=FindWindowW(L"Shell_TrayWnd",nullptr);
    if(!data.hWnd)return -1;
    const auto state=SHAppBarMessage(ABM_GETSTATE,&data);
    if(desired>=0&&bool(state&ABS_AUTOHIDE)!=bool(desired)){
        data.lParam=LPARAM(desired?(state|ABS_AUTOHIDE):(state&~UINT_PTR(ABS_AUTOHIDE)));
        if(!SHAppBarMessage(ABM_SETSTATE,&data))return -1;
    }
    return (SHAppBarMessage(ABM_GETSTATE,&data)&ABS_AUTOHIDE)?1:0;
}
namespace {
constexpr UINT Update=WM_APP+1, Reveal=WM_APP+2, MemoryUpdate=WM_APP+3;
constexpr UINT_PTR Edge=1, Animate=2, Refresh=3, Backdrop=4, Mascot=5, HomeClick=6;
constexpr int MaxSlots=25;  // Keep in sync with lib/desktop-hub.js.
struct Config {
    wstring items;
    int size=46;
    bool hide=true,light=false,running=true,zoom=true,suspend=false;
    POINT monitor{};
    bool clear=false,frosted=false,status=false,only=false,flat=false,rain=false;
    int gap=12;
};
std::mutex lock;
Config pending;
std::atomic<bool> dockShown{false},musicOn{false};
std::atomic<int> dictating{0},voiceSeconds{0},voiceMeter{0};
std::atomic<bool> coversScreen{false},panelHeld{false},autoHideActive{false};
POINT notificationAnchor{};
double milliseconds(){
    return std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count();
}
std::deque<wstring> events;
HWND dock=nullptr;
HANDLE worker=nullptr;
void push(wstring action){
    std::lock_guard guard(lock);
    if(events.size()<12)events.push_back(std::move(action));
}

struct App {
    HWND hwnd;
    wstring file,name,title;
};
wstring nameOf(const wstring& file) {
    size_t left=file.find_last_of(L"\\/");
    wstring base=file.substr(left==wstring::npos?0:left+1);
    return base.substr(0,base.find_last_of(L'.'));
}
BOOL CALLBACK collect(HWND w,LPARAM context){
    if (!IsWindowVisible(w)||GetWindow(w,GW_OWNER)||GetWindowLongPtrW(w,GWL_EXSTYLE)&WS_EX_TOOLWINDOW) return TRUE;
    DWORD pid=0;
    GetWindowThreadProcessId(w,&pid);
    if(pid==GetCurrentProcessId()||w==GetShellWindow()||!GetWindowTextLengthW(w))return TRUE;
    DWORD cloaked=0;
    if(SUCCEEDED(DwmGetWindowAttribute(w,DWMWA_CLOAKED,&cloaked,sizeof(cloaked))) && cloaked)return TRUE;
    HANDLE p=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid);
    if(!p)return TRUE;
    wchar_t path[2048]={},title[160]={};
    DWORD count=ARRAYSIZE(path);
    BOOL ok=QueryFullProcessImageNameW(p,0,path,&count);
    CloseHandle(p);
    if(!ok||!GetWindowTextW(w,title,ARRAYSIZE(title)))return TRUE;
    auto& list=*reinterpret_cast<vector<App>*>(context);
    list.push_back({w,path,nameOf(path),title});
    return list.size()<100;
}

// Packaged apps may expose only a generic host executable. Resolve their Shell
// identity without opening a window or reading package installation directories.
wstring packagedAppId(HWND hwnd){
    DWORD pid=0;
    if(!hwnd||!GetWindowThreadProcessId(hwnd,&pid))return {};
    HANDLE process=OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,pid);
    if(!process)return {};
    WCHAR id[256]={};
    UINT32 n=ARRAYSIZE(id);
    const LONG result=GetApplicationUserModelId(process,&n,id);
    CloseHandle(process);
    return result==ERROR_SUCCESS?wstring(id):wstring();
}
BOOL CALLBACK findPackagedChild(HWND child,LPARAM data){
    auto& id=*reinterpret_cast<wstring*>(data);
    id=packagedAppId(child);
    return id.empty();
}
#include "tiles.generated.hpp"
struct Icon {
    // Keep the backing storage alive until after GDI+ releases its scan buffer.
    vector<DWORD> pixels,contrastPixels;
    std::unique_ptr<Bitmap> bitmap,contrast;
    bool darkGlyph=false;
    vector<DWORD> shade;
    std::unique_ptr<Bitmap> shadow;
    Bitmap* getShadow(){
        if(shadow||!bitmap)return shadow.get();
        constexpr int dim=96,pad=11,inner=dim-2*pad;
        const int w=bitmap->GetWidth(),h=bitmap->GetHeight();
        shade.assign(dim*dim,0);
        int a[dim][dim]={};
        for(int y=0;y<inner;y++)for(int x=0;x<inner;x++)
            a[y+pad][x+pad]=pixels[(y*h/inner)*w+x*w/inner]>>24;
        int temp[dim][dim]={};
        for(int pass=0;pass<2;pass++){
            for(int y=0;y<dim;y++)for(int x=4;x<dim-4;x++){
                int sum=0;
                for(int i=-4;i<=4;i++)sum+=a[y][x+i];
                temp[y][x]=sum/9;
            }
            for(int y=4;y<dim-4;y++)for(int x=0;x<dim;x++){
                int sum=0;
                for(int i=-4;i<=4;i++)sum+=temp[y+i][x];
                a[y][x]=sum/9;
            }
        }
        for(int y=0;y<dim;y++)for(int x=0;x<dim;x++)shade[y*dim+x]=DWORD(a[y][x]*84/255)<<24;
        shadow=std::make_unique<Bitmap>(dim,dim,dim*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(shade.data()));
        return shadow.get();
    }
    Bitmap* get(bool light)const{
        return contrast&&darkGlyph!=light?contrast.get():bitmap.get();
    }
    // Source-over on premultiplied pixels. Keep each normal and enlarged icon
    // as one prefiltered sprite, including its shadow, across the whole wave.
    static DWORD interpolate(DWORD a,DWORD b,unsigned t){
        const auto rb=[](DWORD x){return x&0x00ff00ff;};
        return (((rb(a)*(256-t)+rb(b)*t)>>8)&0x00ff00ff)|
            ((rb(a>>8)*(256-t)+rb(b>>8)*t)&0xff00ff00);
    }
    static void composite(DWORD* dst,int w,int h,const DWORD* src,int stride,int dim,int left,int top,int extent){
        if(extent<1)return;
        const int step=(dim<<16)/extent;
        const int first=step/2-32768,last=(dim-1)<<16;
        const int x0=std::max(0,-left),x1=std::min(extent,w-left);
        for(int j=std::max(0,-top);j<std::min(extent,h-top);j++){
            const int v=std::clamp(first+step*j,0,last);
            auto* row=src+(v>>16)*stride;
            auto* next=v>=last?row:row+stride;
            auto* out=dst+(top+j)*w;
            for(int i=x0;i<x1;i++){
                DWORD p;
                if(dim==extent)p=row[i];
                else{
                    const int u=std::clamp(first+step*i,0,last),x=u>>16,z=x+(u<last);
                    const unsigned f=(u>>8)&255;
                    p=interpolate(interpolate(row[x],row[z],f),interpolate(next[x],next[z],f),(v>>8)&255);
                }
                const unsigned a=p>>24;
                if(!a)continue;
                DWORD& dest=out[left+i];
                if(a==255){dest=p;continue;}
                const unsigned t=256-a;
                dest=p+((((dest&0x00ff00ff)*t)>>8)&0x00ff00ff)+((((dest>>8)&0x00ff00ff)*t)&0xff00ff00);
            }
        }
    }
    struct Sprite {
        Bitmap* image=nullptr;
        vector<DWORD> rgba;
        int side=0;
    } normal,hovered;
    void draw(DWORD* out,int width,int height,Bitmap* image,RectF rect,bool regular){
        auto& sprite=regular?normal:hovered;
        const int side=regular?int(rect.Width):std::max(96,normal.side*2);
        const int pad=int(std::ceil(side*.18f)),dim=side+pad*2;
        if(sprite.side!=side||sprite.image!=image){
            sprite.image=image;sprite.side=side;
            sprite.rgba.resize(dim*dim);
            Bitmap frame(dim,dim,dim*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(sprite.rgba.data()));
            Graphics target(&frame);
            target.Clear(Color(0,0,0,0));
            target.SetPixelOffsetMode(PixelOffsetModeHalf);
            target.SetInterpolationMode(InterpolationModeBilinear);
            if(auto* mask=getShadow()){
                const float p=side*.15f;
                target.DrawImage(mask,RectF(pad-p,pad-p+side*.057f,side+2*p,side+2*p));
            }
            target.SetInterpolationMode(InterpolationModeHighQualityBicubic);
            target.DrawImage(image,Rect(pad,pad,side,side),0,0,image->GetWidth(),image->GetHeight(),UnitPixel);
        }
        const int extra=int(std::round(pad*rect.Width/side));
        composite(out,width,height,sprite.rgba.data(),dim,dim,int(rect.X)-extra,int(rect.Y)-extra,int(rect.Width)+2*extra);
    }
    Icon(const unsigned char* png, unsigned length) { decode(png,length); }
    void decode(const unsigned char* png,unsigned length){
        ComPtr<IStream> stream;
        stream.Attach(SHCreateMemStream(png,length));
        if(!stream)return;
        Bitmap decoded(stream.Get());
        if(decoded.GetLastStatus()!=Ok)return;
        int w=decoded.GetWidth(),h=decoded.GetHeight();
        pixels.resize(w*h);
        {
            Bitmap dest(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(pixels.data()));
            Graphics g(&dest);
            g.DrawImage(&decoded,0,0,w,h);
        }
        finish(w,h);
    }
    static wstring localLocation(const wchar_t* path){
        if(!path||!*path)return {};
        wchar_t expanded[2048]={};
        DWORD n=ExpandEnvironmentStringsW(path,expanded,ARRAYSIZE(expanded));
        if(!n||n>ARRAYSIZE(expanded))return {};
        PathUnquoteSpacesW(expanded);
        if(!iswalpha(expanded[0])||expanded[1]!=L':'||expanded[2]!=L'\\')return {};
        const UINT type=GetDriveTypeW(wstring(expanded,3).c_str());
        return (type==DRIVE_FIXED||type==DRIVE_REMOVABLE||type==DRIVE_RAMDISK)?expanded:L"";
    }
    bool shortcutImage(const wstring& file){
        ComPtr<IShellLinkW> link;
        ComPtr<IPersistFile> persist;
        if(FAILED(CoCreateInstance(CLSID_ShellLink,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&link)))||
           FAILED(link.As(&persist))||FAILED(persist->Load(file.c_str(),STGM_READ)))return false;
        // Respect explicit .ico / resource overrides before following TargetPath.
        // Do not resolve missing targets interactively or run a shortcut here.
        wchar_t location[2048]={};int index=0;
        if(SUCCEEDED(link->GetIconLocation(location,ARRAYSIZE(location),&index))){
            auto source=localLocation(location);
            if(!source.empty()){
                HICON resource=nullptr;
                UINT ident=0;
                if(PrivateExtractIconsW(source.c_str(),index,96,96,&resource,&ident,1,0)==1&&resource){
                    maskedImage(resource,96);DestroyIcon(resource);
                    if(bitmap&&std::any_of(pixels.begin(),pixels.end(),[](DWORD p){return p>>24;}))return true;
                    bitmap.reset();contrast.reset();
                }
            }
        }
        if(SUCCEEDED(link->GetPath(location,ARRAYSIZE(location),nullptr,SLGP_RAWPATH))){
            const auto target=localLocation(location);
            if(!target.empty()&&!_wcsicmp(PathFindExtensionW(target.c_str()),L".exe")&&
               _wcsicmp(nameOf(target).c_str(),L"explorer")&&shellImage(target))return true;
        }
        // A packaged app shortcut references an item under AppsFolder rather
        // than a file. Read its actual icon without the generic shortcut badge.
        PIDLIST_ABSOLUTE pidl=nullptr,apps=nullptr;
        ComPtr<IShellItemImageFactory> factory;
        if(SUCCEEDED(link->GetIDList(&pidl))&&pidl&&
           SUCCEEDED(SHGetKnownFolderIDList(FOLDERID_AppsFolder,0,nullptr,&apps))&&apps&&ILIsParent(apps,pidl,FALSE)){
            SHCreateItemFromIDList(pidl,IID_PPV_ARGS(&factory));
        }
        CoTaskMemFree(pidl);CoTaskMemFree(apps);
        return factory&&readImage(factory.Get());
    }
    explicit Icon(const wstring& file,HWND hwnd=nullptr) {
        if(dock_codex::known(file)){
            decode(codexLogo,sizeof(codexLogo));
            if(bitmap)return;
        }
        if(!_wcsicmp(PathFindExtensionW(file.c_str()),L".lnk")&&shortcutImage(file))return;
        if(hwnd&&file.size()>=4&&_wcsicmp(file.c_str()+file.size()-4,L".exe")==0){
            auto id=packagedAppId(hwnd);
            if(id.empty()&&_wcsicmp(nameOf(file).c_str(),L"ApplicationFrameHost")==0)
                EnumChildWindows(hwnd,findPackagedChild,reinterpret_cast<LPARAM>(&id));
            if(!id.empty()&&shellImage(L"shell:AppsFolder\\"+id))return;
        }
        if(shellImage(file))return;
        SHFILEINFOW info={};
        SHGetFileInfoW(file.c_str(),0,&info,sizeof(info),SHGFI_ICON|SHGFI_LARGEICON);
        if(info.hIcon){maskedImage(info.hIcon);DestroyIcon(info.hIcon);}
    }
    bool finish(int w,int h){
        auto image=std::make_unique<Bitmap>(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(pixels.data()));
        if(image->GetLastStatus()!=Ok)return false;
        bitmap=std::move(image);
        // Some AppsFolder glyphs are entirely black on transparent or entirely
        // white. Cache a second silhouette only for those; leave artwork intact.
        bool dark=true,pale=true;
        size_t clear=0;
        for(const DWORD p:pixels){
            const DWORD a=p>>24;
            if(a<20){++clear;continue;}
            const DWORD r=(p>>16)&255,g=(p>>8)&255,b=p&255;
            dark&=std::max({r,g,b})*10<=a+9;
            pale&=std::min({r,g,b})*10>=a*9;
            if(!dark&&!pale)break;
        }
        if((dark||pale)&&clear>pixels.size()/5&&clear<pixels.size()){
            darkGlyph=dark;
            contrastPixels.resize(pixels.size());
            std::transform(pixels.begin(),pixels.end(),contrastPixels.begin(),[dark](DWORD p){
                return dark?(p>>24)*0x01010101u:(p&0xff000000u);
            });
            auto other=std::make_unique<Bitmap>(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(contrastPixels.data()));
            if(other->GetLastStatus()==Ok)contrast=std::move(other);
        }
        return true;
    }
    static BITMAPINFO dibInfo(int w,int h){
        BITMAPINFO info={};
        info.bmiHeader={sizeof(BITMAPINFOHEADER),w,-h,1,32,BI_RGB};
        return info;
    }
    bool shellImage(const wstring& file){
        ComPtr<IShellItemImageFactory> factory;
        if(FAILED(SHCreateItemFromParsingName(file.c_str(),nullptr,IID_PPV_ARGS(&factory))))return false;
        return readImage(factory.Get());
    }
    bool readImage(IShellItemImageFactory* factory){
        HBITMAP source=nullptr;
        const auto flags=static_cast<SIIGBF>(SIIGBF_ICONONLY|SIIGBF_BIGGERSIZEOK);
        if(FAILED(factory->GetImage({192,192},flags,&source))||!source)return false;
        BITMAP bm={};
        GetObjectW(source,sizeof(bm),&bm);
        const int w=bm.bmWidth,h=bm.bmHeight;
        int rows=0;
        if(w>0&&w<=1024&&h>0&&h<=1024&&bm.bmBitsPixel==32){
            pixels.resize(size_t(w)*h);
            auto info=dibInfo(w,h);
            HDC dc=CreateCompatibleDC(nullptr);
            if(dc){rows=GetDIBits(dc,source,0,h,pixels.data(),&info,DIB_RGB_COLORS);DeleteDC(dc);}
        }
        DeleteObject(source);
        if(!rows||rows!=h)return false;
        bool straight=false,visible=false;
        for(DWORD& p:pixels){
            const DWORD a=p>>24;
            if(!a){p=0;continue;}
            visible=true;
            if((p&255)>a||((p>>8)&255)>a||((p>>16)&255)>a)straight=true;
        }
        if(!visible)return false;
        // Shell providers can supply either straight or premultiplied BGRA.
        if(straight)for(DWORD& p:pixels){
            const DWORD a=p>>24;
            const auto channel=[a](DWORD c){return ((c&255)*a+127)/255;};
            p=(a<<24)|(channel(p>>16)<<16)|(channel(p>>8)<<8)|channel(p);
        }
        return finish(w,h);
    }
    void maskedImage(HICON icon,int n=GetSystemMetrics(SM_CXICON)){
        // Bitmap::FromHICON loses alpha. Composite over both black and white
        // to recover coverage for old AND masks and modern alpha icons alike.
        if(n<=0||n>1024)return;
        auto info=dibInfo(n,n);
        HDC dc=CreateCompatibleDC(nullptr);
        if(!dc)return;
        void* bits=nullptr;
        HBITMAP dib=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&bits,nullptr,0);
        if(dib&&bits){
            auto previous=SelectObject(dc,dib);
            auto* src=static_cast<DWORD*>(bits);
            const auto paint=[&](DWORD background){
                std::fill_n(src,n*n,background);
                const BOOL drawn=DrawIconEx(dc,0,0,icon,n,n,0,nullptr,DI_NORMAL);
                GdiFlush();
                return drawn;
            };
            if(paint(0)){
                pixels.assign(src,src+n*n);
                if(paint(0xffffff)){
                    for(int i=0;i<n*n;i++){
                        DWORD& p=pixels[i];
                        const int alpha=255-std::max(0,int(src[i]&255)-int(p&255));
                        p=(DWORD(alpha)<<24)|(p&0xffffff);
                    }
                    finish(n,n);
                }
            }
            SelectObject(dc,previous);
        }
        if(dib)DeleteObject(dib);
        DeleteDC(dc);
    }
};
struct Item {
    wstring key,label,file,target,member;
    std::shared_ptr<Icon> icon;
    vector<HWND> windows;
    float x=0,scale=1,anchor=0;
    vector<Item> children;
    bool group()const{return key.compare(0,7,L"folder:")==0;}
    bool canGroup()const{return group()||!file.empty();}
    wstring identifier()const{return key==L"window"?file:key;}
};
void rounded(Graphics& g,RectF rect,float r,Brush* brush,Pen* stroke=nullptr){
    GraphicsPath p;
    float d=r*2;
    p.AddArc(rect.X,rect.Y,d,d,180,90);
    p.AddArc(rect.GetRight()-d,rect.Y,d,d,270,90);
    p.AddArc(rect.GetRight()-d,rect.GetBottom()-d,d,d,0,90);
    p.AddArc(rect.X,rect.GetBottom()-d,d,d,90,90);
    p.CloseFigure();
    if(brush)g.FillPath(brush,&p);
    if(stroke)g.DrawPath(stroke,&p);
}
void text(Graphics& g,const wstring& value,const wchar_t* family,RectF rect,float size,Color color){
    Font font(family,size,FontStyleRegular,UnitPixel);
    StringFormat format;
    format.SetFormatFlags(StringFormatFlagsNoWrap);
    format.SetTrimming(StringTrimmingEllipsisCharacter);
    format.SetAlignment(StringAlignmentCenter);
    format.SetLineAlignment(StringAlignmentCenter);
    SolidBrush ink(color);
    g.DrawString(value.c_str(),-1,&font,rect,&format,&ink);
}
#include "glass.hpp"
#include "surface.hpp"
#include "preview.hpp"
#include "dock-memory.hpp"
MemoryFeedback pendingMemory;
bool memoryPosted=false;
class Shelf {
public:
    HWND window=nullptr;
    Config cfg;
    vector<Item> items,base;
    vector<Panel> panels;
    vector<wstring> excluded;
    std::unique_ptr<Icon> orb,musicOrb;
    bool musicFrame=false;
    int voiceFrame=0;
    Icon* avatar(){
        if(musicFrame){
            if(!musicOrb)musicOrb=std::make_unique<Icon>(musicStrip,UINT(sizeof(musicStrip)));
            if(musicOrb->pixels.size()==960u*768u)return musicOrb.get();
        }
        return orb.get();
    }
    vector<DWORD> lensPixels,orbUnder;
    Rect orbRect;
    RectF cachedShell;
    unsigned cachedGeneration=0;
    bool wasFull=false,revealed=false,overDrop=false;
    // An edge reveal belongs to one foreground window and one presentation
    // state. Never carry it over to a different app or an F11 transition.
    HWND coveredBy=nullptr;
    bool wasPresentation=false,edgeLatched=false;
    LONG latchedX=0;
    ULONGLONG missingFrontSince=0;
    int dropTarget=-1,libraryInsert=-1;
    HANDLE clockTimer=nullptr;
    double tick=0;
    int period=15;
    float unit=1,size=46,spacing=56,width=0,bar=0,content=0,margin=0,divider=0;
    int height=0,hot=-1,pressed=-1,drag=-1;
    POINT origin{};
    RECT work{},screen{};
    RectF shell;
    bool shown=false,tip=false,inMenu=false;
    ULONGLONG until=0,hoverSince=0,previous=0,opened=0;
    HWND active=nullptr;
    float pointer=0,focusX=0,wave=0,downX=0;
    Glass glass;
    std::array<Glass::Contrast,5> panelContrast{};
    DockBackdrop sampler;
    WindowPreview previews;
    bool previewOffered=false;
    ULONGLONG previewUntil=0;
    Surface surface;
    vector<DWORD> patch;
    int minute=-1;
    MemoryFeedback memory;
    bool secondHome=false,voiceAtPress=false;
    POINT clickPoint{};
    ULONGLONG clickDown=0,clickDue=0,cleanRequested=0;

    void cancelClick(){
        if(clickDue&&window)KillTimer(window,HomeClick);
        clickDue=0;
    }
    void chat(){
        cancelClick();
        if(!shown||dictating||cfg.suspend||inMenu||drag>=0||memory.busy())return;
        for(const auto& item:items)if(item.key==L"home"){openPanel(item.key,item.x);break;}
    }
    void homeUp(){
        if(voiceAtPress||dictating){
            if(dictating&&dictating!=4)push(L"voiceFinish");
            return;
        }
        const auto now=GetTickCount64();
        if(memory.busy()||now<cleanRequested)return;
        if(secondHome){
            cleanRequested=now+1100;
            until=cleanRequested;tip=false;
            push(L"memoryClean");
            return;
        }
        clickDue=clickDown+GetDoubleClickTime();
        until=std::max(until,clickDue+120);
        if(clickDue<=now||!SetTimer(window,HomeClick,UINT(clickDue-now),nullptr))chat();
    }
    void memoryUpdate(MemoryFeedback next){
        // Do not restart the fade, orbit or five-second lifetime on a replay.
        if(next.phase==memory.phase&&next.title==memory.title&&next.detail==memory.detail)return;
        if(next.phase){
            cancelClick();tip=false;previews.hide();
            next.since=GetTickCount64();
            next.motion=MemoryFeedback::animations();
            if(shown)revealed=true;
        }
        memory=std::move(next);
        if(cfg.suspend)return;
        if(memory.phase&&!shown&&!wasFull)show();
        else paint();
        if(shown&&memory.fading(GetTickCount64()))animate();
    }

    void configure() {
        cancelClick();
        previews.hide();previewOffered=false;
        {
            std::lock_guard guard(lock);
            if(cfg.status!=pending.status||cfg.light!=pending.light||cfg.flat!=pending.flat||
               cfg.clear!=pending.clear||cfg.frosted!=pending.frosted)panelContrast={};
            cfg=pending;
        }
        const HMONITOR monitor=MonitorFromPoint(cfg.monitor,MONITOR_DEFAULTTOPRIMARY);
        MONITORINFO info={};info.cbSize=sizeof(info);
        GetMonitorInfoW(monitor,&info);
        if(!EqualRect(&screen,&info.rcMonitor))panelContrast={};
        work=info.rcWork;screen=info.rcMonitor;
        UINT x=96,y=96;GetDpiForMonitor(monitor,MDT_EFFECTIVE_DPI,&x,&y);
        unit=x/96.f;
        base.clear();excluded.clear();lensPixels.clear();
        MONITORINFOEXW details={};details.cbSize=sizeof(details);
        DEVMODEW mode={};mode.dmSize=sizeof(mode);
        if(GetMonitorInfoW(monitor,&details)&&EnumDisplaySettingsW(details.szDevice,ENUM_CURRENT_SETTINGS,&mode)&&mode.dmDisplayFrequency>30)
            period=std::clamp(int(1000/mode.dmDisplayFrequency),6,16);
        if(!orb)orb=std::make_unique<Icon>(orbStrip,UINT(sizeof(orbStrip)));
        if(orb->pixels.size()!=960u*768u)orb->bitmap.reset();
        std::wistringstream lines(cfg.items);
        wstring row;
        while(std::getline(lines,row)){
            Item entry;
            std::wistringstream parts(row);
            std::getline(parts,entry.key,L'\t');std::getline(parts,entry.label,L'\t');
            std::getline(parts,entry.file,L'\t');std::getline(parts,entry.target,L'\t');
            if(entry.key==L"!hidden"){
                excluded.push_back(dock_codex::known(entry.label)?dock_codex::shell:entry.label);
                continue;
            }
            if(dock_codex::known(entry.target)){
                entry.target=dock_codex::shell;
                if(!_wcsicmp(entry.label.c_str(),L"ChatGPT"))entry.label=L"Codex";
            }
            if(!entry.key.empty()&&entry.key[0]==L'+'){
                if(!base.empty()&&base.back().group()){
                    entry.key.erase(0,1);
                    if(base.back().children.size()<4)entry.icon=std::make_shared<Icon>(entry.file);
                    base.back().children.push_back(std::move(entry));
                }
            }else if(!entry.key.empty()&&base.size()<MaxSlots)base.push_back(std::move(entry));
        }
        hot=pressed=drag=-1;wave=0;tip=false;
        dropTarget=libraryInsert=-1;
        if(cfg.suspend){
            wasFull=revealed=edgeLatched=false;coveredBy=nullptr;
            hide();return;
        }
        if(shown){
            if(cfg.flat){KillTimer(window,Backdrop);sampler.reset();}
            else SetTimer(window,Backdrop,185,nullptr);
        }
        refresh(true);
        const HWND front=GetForegroundWindow();
        const auto state=foreground(front);
        if(!shouldHide(state)||(revealed&&wasFull&&front==coveredBy&&wasPresentation==(state==Front::Full)))show();
        else hide();
    }
    vector<Item> windowItems(const vector<App>& apps)const{
        vector<Item> next=base;
        // Keep folder members in the running strip even when six other apps
        // are already visible. A standalone pin still owns its own window dot.
        size_t ordinary=0;
        for(const auto& app:apps){
            const bool hosted=_wcsicmp(app.name.c_str(),L"ApplicationFrameHost")==0;
            const bool codex=dock_codex::packaged(app.file);
            const auto matches=[&](const wstring& file){
                return !file.empty()&&(!_wcsicmp(file.c_str(),app.file.c_str())||
                   (codex&&dock_codex::packaged(file)));
            };
            if(std::any_of(excluded.begin(),excluded.end(),matches))continue;
            auto match=std::find_if(next.begin(),next.end(),[&](const auto& item){
                return !hosted&&!item.group()&&matches(item.target);
            });
            if(match!=next.end()){match->windows.push_back(app.hwnd);continue;}
            const Item* member=nullptr;
            if(!hosted)for(const auto& folder:base){
                const auto it=std::find_if(folder.children.begin(),folder.children.end(),[&](const auto& child){return matches(child.target);});
                if(it!=folder.children.end()){member=&*it;break;}
            }
            if(!cfg.running||(!member&&ordinary>=6))continue;
            Item item;
            item.key=L"window";item.label=codex?L"Codex":hosted?app.title:app.name;
            item.file=item.target=app.file;
            if(member){
                item.member=member->key;
                item.label=member->label;
                item.icon=member->icon;
            }else ++ordinary;
            item.windows.push_back(app.hwnd);next.push_back(std::move(item));
        }
        return next;
    }
    void refresh(bool force=false){
        if(cfg.suspend||(!force&&(!shown||previous||overDrop))||pressed>=0||inMenu||previews.visible())return;
        vector<App> apps;
        if(cfg.running||std::any_of(base.begin(),base.end(),[](auto& v){return !v.file.empty()||v.group();}))EnumWindows(collect,reinterpret_cast<LPARAM>(&apps));
        vector<Item> next=windowItems(apps);
        // Keep application positions stable when the foreground window changes the Z order.
        auto rank=[&](const Item& i){return std::find_if(items.begin(),items.end(),[&](auto& old){return old.file==i.file;})-items.begin();};
        std::stable_sort(next.begin()+base.size(),next.end(),[&](auto& a,auto& b){return rank(a)<rank(b);});
        const auto front=GetForegroundWindow();
        bool changed=force||next.size()!=items.size()||front!=active;
        for(size_t i=0;i<next.size();i++){
            auto& item=next[i];
            auto old=std::find_if(items.begin(),items.end(),[&](auto& prev){
                return prev.key==item.key&&prev.file==item.file&&
                    (nameOf(item.file)!=L"ApplicationFrameHost"||prev.windows==item.windows);
            });
            if(!item.icon){
                if(old!=items.end()&&old->icon&&old->member==item.member)item.icon=old->icon;
                else if(!item.file.empty())item.icon=std::make_shared<Icon>(item.file,item.windows.empty()?nullptr:item.windows.front());
                else for(const auto& asset:artwork)if(item.key==asset.key){
                    item.icon=std::make_shared<Icon>(asset.png,asset.length);
                    break;
                }
            }
            if(i>=items.size()||items[i].file!=item.file||items[i].windows!=item.windows)changed=true;
            else item.scale=items[i].scale;
        }
        if(!changed)return;
        active=front;
        items=std::move(next);
        place(force);
    }
    void place(bool force){
        if(hot>=int(items.size()))hot=-1;
        const float available=float(work.right-work.left)-30*unit;
        const bool running=items.size()>base.size();
        // Fit size and spacing as one unit. Only compress on a crowded display.
        const float ideal=cfg.size*unit;
        const float ratio=1.f+float(cfg.gap)/cfg.size;
        const float slots=ratio*items.size()+.45f+(running?.24f:0.f);
        const bool details=cfg.status;
        const float normalStatus=details?std::clamp(ideal,34*unit,54*unit):0;
        const float fit=std::min(1.f,available/((slots+1.36f*ratio)*ideal+normalStatus*6.40f));
        size=ideal*fit;
        const float statusSize=normalStatus*fit;
        spacing=size*ratio;bar=std::max(size*1.46f,statusSize*1.31f);
        content=slots*size+statusSize*6.40f;
        margin=std::ceil(spacing*.68f+12*unit);
        width=std::ceil(content+2*margin);
        height=int(std::ceil(std::max(size*2.36f,bar+size*.88f)+53*unit));
        // Keep one transparent, click-through envelope for every feedback
        // phase. Changing the layered HWND's dimensions on entry/exit would
        // discard both the drawing surface and the pending backdrop capture.
        if(std::any_of(items.begin(),items.end(),[](const Item& item){return item.key==L"home";})){
            height=std::max(height,int(std::ceil(bar+size*.64f+94*unit)));
            const float extra=std::ceil(std::max(0.f,std::min(288*unit,float(work.right-work.left))-width)*.5f);
            margin+=extra;width+=2*extra;
        }
        const auto oldX=origin.x;
        origin={LONG(std::round((work.right+work.left-width)*.5f)),work.bottom-height-LONG(4*unit)};
        if(!force&&shown){
            const float dx=float(oldX-origin.x);
            focusX+=dx;pointer+=dx;downX+=dx;
        }
        for(size_t i=0;i<items.size();i++)
            items[i].anchor=margin+size*.225f+(i+.5f)*spacing+(i>=base.size()?size*.24f:0.f);
        panels.clear();
        if(details){
            float x=margin+slots*size;
            panels.push_back({x,x+statusSize*1.08f,L"stage",L"台前调度"});
            panels.push_back({x+statusSize*1.08f,x+statusSize*2.04f,L"running",L"系统托盘"});
            panels.push_back({x+statusSize*2.04f,x+statusSize*3.20f,L"quickSettings",L"控制中心"});
            panels.push_back({x+statusSize*3.20f,x+statusSize*5.24f,L"schedule",L"日历"});
            panels.push_back({x+statusSize*5.24f,x+statusSize*6.40f,L"notifications",L"通知中心"});
        }
        {
            std::lock_guard guard(lock);
            notificationAnchor={origin.x+LONG(details?panels.back().center():margin+content-size*.5f),
                                origin.y+LONG(height-bar-12*unit)};
        }
        if(force||hot>=int(items.size()+panels.size())){hot=-1;wave=0;tip=false;}
        layout();
        if(shown){sample();paint();}
    }
    float warp(float x)const{
        // Integrate a cosine falloff so neighbours make room for the enlarged icon.
        float radius=1.91f*spacing;
        float u=std::clamp((x-focusX)/radius,-1.f,1.f);
        return x+radius*wave*.332f*(u+std::sin(u*3.14159265f)*.318309886f);
    }
    void layout(){
        const float left=warp(margin),right=warp(margin+content);
        shell=RectF(left,height-bar-12*unit,right-left,bar);
        for(auto& item:items){
            item.x=warp(item.anchor);
            item.scale=(warp(item.anchor+size*.31f)-warp(item.anchor-size*.31f))/(size*.62f);
        }
        divider=panels.empty()?0.f:warp(panels.front().left);
    }
    int panelTone(int n)const{
        // The base slot is fixed on screen. The optical zoom may move the
        // glyph across a wallpaper edge, but must not toggle the clock ink.
        const auto& part=panels[n];
        return glass.tone(part.center(),shell.Y+bar*.5f,(part.right-part.left)*.88f,bar*.61f);
    }
    bool acceptBackdrop(ULONGLONG now){
        bool changed=glass.set(patch,int(width),height,unit,cfg,origin);
        // A second/third successful capture of a static wallpaper still
        // confirms the new contrast, even when no pixels changed.
        for(int n=0;n<int(panels.size());++n)
            if(panelContrast[n].observe(panelTone(n),now))changed=true;
        return changed;
    }
    bool sample(){
        if(!shown||cfg.suspend||cfg.flat){
            if(cfg.flat){glass.drop();glass.light=cfg.light;glass.clear=false;panelContrast={};}
            return false;
        }
        int w=int(width);
        RECT region={origin.x,origin.y,origin.x+w,origin.y+height};
        bool have=sampler.read(window,region,patch);
        if(!have&&!IsWindowVisible(window)&&surface.resize(w,height)){
            HDC desktop=GetDC(nullptr);
            if(desktop){
                if(BitBlt(surface.dc,0,0,w,height,desktop,region.left,region.top,SRCCOPY)){
                    GdiFlush();
                    patch.assign(surface.pixels,surface.pixels+w*height);
                    have=true;
                }
                ReleaseDC(nullptr,desktop);
            }
        }
        if(have)return acceptBackdrop(GetTickCount64());
        const bool changed=glass.retain(origin,w,height,unit,cfg);
        if(!glass.w)panelContrast={};
        return changed;
    }
    enum class Front { Desktop, Normal, Maximized, Full };
    static Front classify(const RECT& rect,const RECT& screenBounds,const RECT& workBounds,bool maximized,bool caption,float scale=1.f){
        // DWM may inset the frame by several physical pixels (rounded
        // corners, thin borders and fractional DPI). A maximized window can
        // also leave the entire taskbar area clear.
        const LONG slop=std::max(2L,std::lround(4*scale));
        const auto covers=[&](const RECT& area,LONG tol){
            return !IsRectEmpty(&area)&&rect.left<=area.left+tol&&rect.right>=area.right-tol&&
                rect.top<=area.top+tol&&rect.bottom>=area.bottom-tol;
        };
        if(covers(screenBounds,slop))return Front::Full;
        if(covers(workBounds,maximized&&caption?slop*2:slop))return Front::Maximized;
        return Front::Normal;
    }
    Front foreground(HWND front)const{
        if(!front||front==window||front==GetShellWindow()||!IsWindowVisible(front)||IsIconic(front))return Front::Desktop;
        wchar_t type[80]={};
        GetClassNameW(front,type,ARRAYSIZE(type));
        for(const auto* shellClass:{L"WorkerW",L"Progman",L"Shell_TrayWnd",L"Shell_SecondaryTrayWnd",L"NotifyIconOverflowWindow",L"TopLevelWindowForOverflowXamlIsland"})
            if(!wcscmp(type,shellClass))return Front::Desktop;
        // Check the live window too. During a borderless transition the
        // compositor can still report the previous frame for several ticks.
        RECT frame={},raw={};
        const auto style=GetWindowLongPtrW(front,GWL_STYLE);
        const bool zoom=IsZoomed(front)!=FALSE,caption=(style&WS_CAPTION)==WS_CAPTION;
        Front state=Front::Normal;
        if(SUCCEEDED(DwmGetWindowAttribute(front,DWMWA_EXTENDED_FRAME_BOUNDS,&frame,sizeof(frame))))
            state=classify(frame,screen,work,zoom,caption,unit);
        if(state!=Front::Full&&GetWindowRect(front,&raw))
            state=std::max(state,classify(raw,screen,work,zoom,caption,unit));
        return state;
    }
    bool fullScreen()const{return foreground(GetForegroundWindow())==Front::Full;}
    bool shouldHide(Front state)const{return state==Front::Full||(cfg.hide&&state==Front::Maximized);}
    void animate(){
        if(!previous){
            previous=GetTickCount64();
            tick=milliseconds();
            LARGE_INTEGER due;due.QuadPart=-10000;
            if(!clockTimer||!SetWaitableTimer(clockTimer,&due,period,nullptr,nullptr,FALSE))SetTimer(window,Animate,period,nullptr);
        }
    }
    void show(){
        if(cfg.suspend)return;
        const bool opening=!shown;
        if(opening){
            shown=true;
            opened=GetTickCount64();
            refresh();
            sample();
            if(!cfg.flat)SetTimer(window,Backdrop,185,nullptr);
            SetTimer(window,Mascot,49,nullptr);
            animate();
        }
        paint();
        SetWindowPos(window,HWND_TOPMOST,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOACTIVATE|SWP_SHOWWINDOW);
        dockShown=IsWindowVisible(window)!=FALSE;
    }
    void hide(){
        cancelClick();
        dockShown=false;
        previews.hide();previewOffered=false;
        shown=false;hot=pressed=drag=-1;tip=false;wave=0;previous=0;
        dropTarget=libraryInsert=-1;overDrop=false;
        KillTimer(window,Animate);KillTimer(window,Backdrop);KillTimer(window,Mascot);
        if(clockTimer)CancelWaitableTimer(clockTimer);
        vector<DWORD>().swap(lensPixels);
        ShowWindow(window,SW_HIDE);
        sampler.reset();glass.drop();panelContrast={};surface.reset();vector<DWORD>().swap(patch);
        layout();
    }
    void checkEdge(){
        if(cfg.suspend||inMenu)return;
        const HWND front=GetForegroundWindow();
        const auto now=GetTickCount64();
        // A focus transfer may momentarily return NULL, especially during
        // Alt+Tab. Avoid flashing the shelf in that brief gap.
        if(!front&&wasFull){
            if(!missingFrontSince)missingFrontSince=now;
            if(now-missingFrontSince<160)return;
        }else missingFrontSince=0;
        POINT p={};
        if(!GetCursorPos(&p))p={screen.left-1,screen.top-1};
        checkAt(p,now,foreground(front),front);
    }
    void checkAt(POINT p,ULONGLONG now,Front state,HWND front=nullptr){
        if(memory.result()&&now>=memory.since+MemoryFeedback::lifetime)memoryUpdate({});
        else if(memory.fading(now)&&shown)animate();
        const bool full=shouldHide(state);
        coversScreen=state==Front::Full;
        autoHideActive=full;
        const bool entered=full&&(!wasFull||front!=coveredBy||wasPresentation!=(state==Front::Full));
        wasFull=full;coveredBy=full?front:nullptr;wasPresentation=state==Front::Full;
        if(!full){revealed=false;edgeLatched=false;}
        const bool overX=p.x>=origin.x+shell.X&&p.x<=origin.x+shell.GetRight();
        const bool bottom=p.x>=screen.left&&p.x<screen.right&&p.y>=screen.bottom-std::max(3,int(4*unit))&&p.y<screen.bottom;
        const bool edge=bottom||(state!=Front::Full&&overX&&p.y>=work.bottom-int(4*unit)&&p.y<work.bottom+int(3*unit));
        if(entered){
            // A parked pointer (including the click that launched the app)
            // must not pin the shelf over a newly maximized/fullscreen app.
            edgeLatched=edge;latchedX=p.x;revealed=false;until=0;
            if(!overDrop&&drag<0){
                if(GetCapture()==window&&window)ReleaseCapture();
                if(shown)hide();
            }
        }
        if(!edge||std::abs(p.x-latchedX)>=std::max(12,int(16*unit)))edgeLatched=false;
        const bool wake=edge&&!edgeLatched;
        if(shown&&(panelHeld||overDrop||memory.phase||clickDue||now<cleanRequested)){until=now+420;return;}
        if(wake){if(full)revealed=true;until=now+1000;}
        if(full&&!revealed){
            if(shown&&pressed<0)hide();
            return;
        }
        if(!shown&&(!full||wake)){
            until=now+1000;show();
        }else if(shown){
            if(previews.visible()){
                if(previews.containsPointer(p)||hot>=0){until=now+600;previewUntil=now+310;return;}
                if(now<previewUntil)return;
                previews.hide();
            }
            if(hot>=0&&!tip&&pressed<0&&!previewOffered&&now-hoverSince>260){tip=true;paint();}
            if(hot>=0&&hot<int(items.size())&&!items[hot].windows.empty()&&pressed<0&&!previewOffered&&now-hoverSince>850){
                previewOffered=true;
                previews.show(window,items[hot],origin.x+int(items[hot].x),origin.y+int(shell.Y-size*.36f-9*unit),work,unit,glass.pale(items[hot].x,shell.Y+bar*.5f));
                if(previews.visible()){tip=false;previewUntil=now+430;paint();}
            }
            if(full){
                if(overX&&p.y>=origin.y+shell.Y-size*.41f&&p.y<screen.bottom)until=now+540;
                else if(now>=until&&pressed<0){revealed=false;hide();}
            }
        }
    }
    int hit(float x,float y)const{
        if(y>shell.GetBottom()||y<shell.Y-size*.4f)return -1;
        for(size_t i=0;i<items.size();i++){
            const auto& a=items[i];
            if(y<shell.Y&&y<shell.GetBottom()-size*(.36f+.82f*a.scale))continue;
            if(x>=warp(a.anchor-spacing*.5f)&&x<warp(a.anchor+spacing*.5f))return int(i);
        }
        if(y>=shell.Y)for(size_t i=0;i<panels.size();i++)
            if(x>=warp(panels[i].left)&&x<warp(panels[i].right))return int(items.size()+i);
        return -1;
    }
    void hover(int index,float x){
        if(!shown||inMenu)return;
        if(index>=0)pointer=x;
        if(index!=hot){
            if(index>=0)previews.hide();
            previewOffered=false;
            if(wave==0&&index>=0)focusX=pointer;
            hot=index;hoverSince=GetTickCount64();tip=false;
            if(!cfg.zoom)paint();
        }
        if(cfg.zoom)animate();
    }
    void frame(){
        if(!shown)return;
        const auto now=GetTickCount64();
        const double stamp=milliseconds();
        const float blend=1.f-std::exp(-float(stamp-tick)*.028f);tick=stamp;
        previous=now;
        const bool on=cfg.zoom&&hot>=0&&hot<int(items.size())&&drag<0;
        const float target=on?1.f:0.f;
        wave+=(target-wave)*blend;
        if(std::abs(target-wave)<.003f)wave=target;
        if(on){
            focusX+=(pointer-focusX)*std::min(1.f,blend*1.75f);
            if(std::abs(pointer-focusX)<.32f)focusX=pointer;
        }
        layout();
        paint();
        if(wave==target&&(!on||focusX==pointer)&&now-opened>=170&&!memory.fading(now)){
            KillTimer(window,Animate);if(clockTimer)CancelWaitableTimer(clockTimer);previous=0;
        }
    }
    void drawPanel(Graphics& g,int n,const SYSTEMTIME& time){
        const auto& part=panels[n];
        const float control=(panels.back().right-panels.front().left)/6.4f;
        const float x=warp(part.center()),y=shell.Y+bar*.5f;
        const bool light=panelContrast[n].ready?panelContrast[n].pale:panelTone(n)>=130;
        Color ink=light?Color(247,25,29,42):Color(255,255,255,255);
        if(hot==int(items.size())+n){
            SolidBrush hoverBg(Color(pressed==hot?65:36,255,255,255));
            const float w=part.right-part.left;
            rounded(g,RectF(x-w*.5f+unit,y-control*.51f,w-2*unit,control*1.02f),control*.32f,&hoverBg);
        }
        if(n==3){
            wchar_t clock[16]={},date[20]={};
            swprintf_s(clock,L"%u:%02u",time.wHour,time.wMinute);
            swprintf_s(date,L"%u/%u/%u",time.wYear,time.wMonth,time.wDay);
            text(g,clock,L"Segoe UI Semibold",RectF(x-control,y-control*.44f,control*2,control*.51f),control*.39f,ink);
            text(g,date,L"Segoe UI",RectF(x-control,y+control*.025f,control*2,control*.39f),control*.285f,ink);
            return;
        }
        const float dim=control*(n==2?.59f:n==0?.60f:.52f);
        const auto saved=g.Save();
        g.TranslateTransform(x-dim*.5f,y-dim*.5f);g.ScaleTransform(dim/24,dim/24);
        Pen p(ink,1.64f);p.SetLineCap(LineCapRound,LineCapRound,DashCapRound);
        SolidBrush fill(ink);
        if(n==0){
            rounded(g,RectF(2,6,16,14),2.4f,nullptr,&p);
            GraphicsPath back;
            back.AddArc(6.f,2.f,4.f,4.f,205.f,65.f);
            back.AddArc(18.f,2.f,4.f,4.f,270.f,90.f);
            back.AddArc(18.f,12.f,4.f,4.f,0.f,65.f);
            g.DrawPath(&p,&back);
        }else if(n==1){
            p.SetLineJoin(LineJoinRound);
            PointF caret[]={{4,15.5f},{12,7.5f},{20,15.5f}};
            g.DrawLines(&p,caret,3);
        }else if(n==2){
            Pen baseRing(Color(73,ink.GetR(),ink.GetG(),ink.GetB()),1.65f);
            g.DrawEllipse(&baseRing,1.5f,1.5f,21.f,21.f);
            g.DrawArc(&p,1.5f,1.5f,21.f,21.f,116.f,228.f);
            g.DrawArc(&p,4.2f,8.5f,15.6f,14.f,228.f,84.f);
            g.DrawArc(&p,7.4f,11.6f,9.2f,8.f,230.f,80.f);
            g.FillEllipse(&fill,10.85f,14.48f,2.3f,2.3f);
        }else{
            GraphicsPath b;
            b.AddBezier(4.f,17.5f,6.5f,15.f,5.5f,11.6f,5.5f,8.8f);
            b.AddBezier(5.5f,8.8f,5.5f,.7f,18.5f,.7f,18.5f,8.8f);
            b.AddBezier(18.5f,8.8f,18.5f,12.f,17.6f,15.f,20.f,17.5f);b.CloseFigure();
            g.DrawPath(&p,&b);g.DrawArc(&p,9.5f,17.6f,5.f,4.4f,30.f,120.f);
        }
        g.Restore(saved);
    }
    void background(DWORD* pixels,int w,int h){
        if(lensPixels.size()!=size_t(w*h)||cachedGeneration!=glass.generation||
           std::abs(shell.X-cachedShell.X)>.7f||std::abs(shell.Width-cachedShell.Width)>.7f||
           shell.Y!=cachedShell.Y||shell.Height!=cachedShell.Height){
            lensPixels.assign(w*h,0u);
            glass.lens(lensPixels.data(),w,h,shell,unit);
            cachedShell=shell;cachedGeneration=glass.generation;
        }
        std::copy(lensPixels.begin(),lensPixels.end(),pixels);
        if(!cfg.rain)return;
        // Each droplet samples its own little inverted patch of glass. Seeded
        // offsets keep the drops anchored to the display as the shelf expands.
        const double t=milliseconds()*.001;
        for(int i=0;i<int(w/(4.4f*unit));i++){
            const unsigned seed=(i+23u)*2654435769u;
            const float r=(.9f+((seed>>20)%39)*.10f)*unit;
            const float cx=float((seed>>7)%w);
            if(cx<shell.X+bar*.44f||cx>shell.GetRight()-bar*.44f)continue;
            const float cy=shell.Y+bar*float(std::fmod(((seed>>3)%181)/181.0+t*(i%8==0?.09:.0015),1.));
            if(cy<shell.Y+r+unit||cy>shell.GetBottom()-r-unit)continue;
            for(int y=int(cy-r);y<=cy+r;y++)for(int x=int(cx-r);x<=cx+r;x++){
                const float dx=(x-cx)/r,dy=(y-cy)/r,d=dx*dx+dy*dy;
                if(d>1||x<0||x>=w||y<0||y>=h)continue;
                const int pos=y*w+x;
                DWORD c=Glass::mix(lensPixels[pos],glass.color(int(cx-dx*r*2),int(cy-dy*r*2)),80);
                c=Glass::mix(c,0x223754,int(68*d));
                const bool spark=(dx+.34f)*(dx+.34f)+(dy+.46f)*(dy+.46f)<.093f;
                pixels[pos]=0xff000000|Glass::mix(c,0xffffff,spark?170:int(std::max(0.f,dy)*94));
            }
        }
    }
    void drawVoice(Graphics& g,RectF box,bool light,int phase){
        const float edge=box.Width,mid=box.Y+edge*.32f;
        const float t=float(GetTickCount64()%60000)*.001f;
        const float amp=std::sqrt(voiceMeter.load()*.001f);
        const Color ink=light?Color(255,29,32,56):Color(255,255,255,255);
        for(int i=0;i<9;i++){
            const float x=box.X+edge*(.10f+.10f*i);
            const float pulse=.5f+.5f*std::sin(t*10.f-i*1.17f);
            const float drive=phase==3?.03f:phase==2?(.08f+amp)*(.35f+.65f*pulse):.58f*pulse;
            const float r=edge*(.025f+drive*(.226f-.032f*std::abs(i-4)));
            Pen p(phase==3?ink:light?Color(255,BYTE(60+i*6),75,224):Color(255,BYTE(161+i*9),210,255),std::max(1.f,.061f*edge));
            p.SetLineCap(LineCapRound,LineCapRound,DashCapRound);
            g.DrawLine(&p,x,mid-r,x,mid+r);
        }
        const int seconds=voiceSeconds.load();
        wchar_t elapsed[20];
        swprintf_s(elapsed,L"%02d:%02d",seconds/60,seconds%60);
        text(g,elapsed,L"Segoe UI Semibold",RectF(box.X-.1f*edge,box.Y+.59f*edge,edge*1.2f,edge*.43f),edge*(seconds>=6000?.27f:.315f),ink);
        g.Flush(FlushIntentionSync);
    }
    void drawAvatar(Graphics& g,DWORD* pixels,int w,int h,RectF tile,bool light){
        const auto now=GetTickCount64();
        int frame=int(now/50%80);
        auto* src=avatar()->pixels.data()+(frame/10*960+frame%10)*96;
        const int edge=memory.busy()?int(std::round(tile.Width*.76f)):int(tile.Width);
        const int pad=int(tile.Width-edge)/2;
        Icon::composite(pixels,w,h,src,960,96,int(tile.X)+pad,int(tile.Y)+pad,edge);
        if(memory.busy())memory.orbit(g,tile,light,now);
    }
    void draw(DWORD* pixels,int w,int h,ULONGLONG now=GetTickCount64()) {
        const int phase=voiceFrame=dictating.load();
        musicFrame=musicOn&&!phase;
        background(pixels,w,h);
        Bitmap backing(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(pixels));
        Graphics g(&backing);
        g.SetSmoothingMode(SmoothingModeAntiAlias);
        g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
        g.SetInterpolationMode(InterpolationModeBilinear);
        g.SetPixelOffsetMode(PixelOffsetModeHalf);
        const float bottom=shell.GetBottom(),middle=shell.Y+bar*.5f;
        const auto separator=[&](float x){
            bool light=glass.pale(x,middle);
            Pen p(light?Color(69,29,29,51):Color(104,255,255,255),std::max(1.f,unit));
            g.DrawLine(&p,x,middle-bar*.24f,x,middle+bar*.24f);
        };
        if(items.size()>base.size())separator(warp(items[base.size()].anchor-spacing*.5f-size*.12f));
        if(divider>0)separator(divider);
        SYSTEMTIME time={};
        GetLocalTime(&time);minute=time.wMinute;
        for(int n=0;n<int(panels.size());n++)drawPanel(g,n,time);
        g.Flush(FlushIntentionSync);
        auto drawItem=[&](int n,bool moving){
            auto& item=items[n];
            float x=moving?pointer:item.x;
            const float scale=moving?1.14f:item.scale;
            float edge=std::round(size*.94f*scale*(n==pressed&&!moving?.91f:1.f));
            const float foot=middle+size*.45f-size*.045f*(scale-1.f)-(moving?size*.23f:0.f);
            RectF tile(std::round(x-edge*.5f),std::round(foot-edge),edge,edge);
            const bool light=glass.pale(x,middle);
            if(musicFrame&&item.key==L"home"){
                const float enlarged=std::round(edge*1.19f);
                tile=RectF(std::round(x-enlarged*.5f),std::round(foot-(edge+enlarged)*.5f),enlarged,enlarged);
                edge=enlarged;
            }
            if(n==dropTarget){
                Pen ring(Color(245,255,255,255),unit*1.8f);
                RectF outline=tile;outline.Inflate(unit*3,unit*3);
                SolidBrush tint(Color(76,185,218,255));rounded(g,outline,edge*.3f,&tint,&ring);
            }
            if(item.key==L"home"&&phase){
                drawVoice(g,tile,light,phase);
            }else if(item.key==L"home"&&orb&&orb->bitmap){
                drawAvatar(g,pixels,w,h,tile,light);
            }else if(item.group()){
                LinearGradientBrush tileFill(PointF(tile.X,tile.Y),PointF(tile.GetRight(),tile.GetBottom()),
                    Color(145,255,255,255),Color(60,225,238,255));
                Pen stroke(Color(190,255,255,255),std::max(1.f,unit));
                rounded(g,tile,edge*.27f,&tileFill,&stroke);
                const float side=edge*.353f;
                for(int k=0;k<std::min(4,int(item.children.size()));k++){
                    auto& child=item.children[k];
                    RectF miniature(tile.X+edge*(.115f+.418f*(k%2)),tile.Y+edge*(.115f+.418f*(k/2)),side,side);
                    if(child.icon&&child.icon->get(light))g.DrawImage(child.icon->get(light),miniature);
                    else text(g,child.label.substr(0,1),L"Microsoft YaHei UI",miniature,side*.72f,Color(230,40,60,90));
                }
            }else if(auto* image=item.icon?item.icon->get(light):nullptr){
                item.icon->draw(pixels,w,h,image,tile,std::abs(scale-1.f)<.001f&&n!=pressed);
            }else{
                SolidBrush fill(Color(218,111,122,154));
                rounded(g,tile,edge*.22f,&fill);
                text(g,item.label.substr(0,1),L"Microsoft YaHei UI",tile,edge*.5f,Color(255,255,255,255));
            }
            if(!item.windows.empty()&&!moving){
                const bool current=std::find(item.windows.begin(),item.windows.end(),active)!=item.windows.end();
                const float d=std::max(3.f,size*(current?.121f:.09f));
                SolidBrush dot(light?Color(current?222:135,21,24,36):Color(current?255:170,255,255,255));
                g.FillEllipse(&dot,x-d*.5f,bottom-size*.174f-d*.5f,d,d);
            }
        };
        orbRect=Rect();
        int home=-1;
        for(int n=0;n<int(items.size());n++)if(drag<0||n!=pressed){
            if(items[n].key==L"home"&&orb&&orb->bitmap&&drag<0&&!cfg.rain&&wave==0&&pressed<0)home=n;
            else drawItem(n,false);
        }
        if(home>=0){
            const float baseEdge=std::round(size*.94f);
            const int edge=int(musicFrame?std::round(baseEdge*1.19f):baseEdge);
            const int left=int(std::round(items[home].x-edge*.5f)),top=int(std::round(middle+size*.45f-(edge+baseEdge)*.5f));
            if(left>=0&&top>=0&&left+edge<=w&&top+edge<=h){
                orbRect=Rect(left,top,edge,edge);
                orbUnder.resize(edge*edge);
                for(int i=0;i<edge;i++)std::copy_n(pixels+(top+i)*w+left,edge,orbUnder.data()+i*edge);
            }
            drawItem(home,false);
        }
        if(drag>=0&&pressed>=0&&pressed<int(items.size())){
            float line=items[drag].x+(drag>pressed?.45f:-.45f)*spacing;
            Pen p(Color(221,255,255,255),2*unit);
            if(dropTarget<0)g.DrawLine(&p,line,middle-size*.35f,line,middle+size*.35f);
            drawItem(pressed,true);
        }
        if(libraryInsert>=0&&libraryInsert<=int(base.size())&&!base.empty()){
            const float x=warp(margin+size*.225f+spacing*libraryInsert);
            const float hLine=.39f*size;
            Pen outline(Color(134,255,255,255),4*unit),mark(Color(255,69,100,254),2.2f*unit);
            for(auto* pen:{&outline,&mark}){
                pen->SetLineCap(LineCapRound,LineCapRound,DashCapRound);
                g.DrawLine(pen,x,middle-hLine,x,middle+hLine);
            }
        }
        if(memory.result()&&drag<0&&!overDrop){
            for(const auto& item:items)if(item.key==L"home"){
                const float foot=middle+size*.45f-size*.045f*(item.scale-1.f);
                const float top=std::min(shell.Y,foot-size*.94f*item.scale*(musicFrame?1.095f:1.f));
                memory.bubble(g,pixels,w,h,glass,item.x,top,unit,now);
                break;
            }
        }else if(!memory.phase&&tip&&hot>=0&&hot<int(items.size()+panels.size())&&pressed<0){
            const bool tool=hot<int(items.size());
            auto name=tool?items[hot].label:panels[hot-items.size()].label;
            if(tool&&items[hot].key==L"home")name=dictating?(dictating==4?L"正在处理":L"结束听写"):L"单击对话 · 双击清理内存";
            const float center=tool?items[hot].x:warp(panels[hot-items.size()].center());
            const float font=13*unit,th=31*unit;
            const float tw=std::clamp(LabelStyle::measure(g,name,font)+20*unit,th+3*unit,std::min(225*unit,width-12*unit));
            RectF bubble(std::clamp(center-tw*.5f,6*unit,width-tw-6*unit),shell.Y-size*.32f-15*unit-th,tw,th);
            g.Flush(FlushIntentionSync);
            glass.lens(pixels,w,h,bubble,unit,true);
            const float y=bubble.GetBottom(),x=std::clamp(center,bubble.X+th*.5f,bubble.GetRight()-th*.5f);
            const DWORD rgb=glass.color(int(x),int(y-7*unit));
            PointF points[3]={{x-6*unit,y-1.6f*unit},{x+6*unit,y-1.6f*unit},{x,y+5*unit}};
            SolidBrush triangle(Color(0xff000000|rgb));g.FillPolygon(&triangle,points,3);
            const bool light=glass.pale(x,bubble.Y+th*.5f);
            bubble.Inflate(-7*unit,0);
            text(g,name,L"Microsoft YaHei UI",bubble,font,light?Color(255,25,28,40):Color(255,255,255,255));
        }
    }
    void animateOrb(){
        if(!shown||previous||inMenu)return;
        if(voiceFrame!=dictating.load()||(!voiceFrame&&musicFrame!=musicOn.load())||cfg.rain||orbRect.Width<=0||!surface.pixels||!orb||!orb->bitmap){paint();return;}
        const int x=orbRect.X,y=orbRect.Y,edge=orbRect.Width;
        const int frame=int(GetTickCount64()/50%80);
        const DWORD* src=avatar()->pixels.data()+(frame/10*960+frame%10)*96;
        for(int i=0;i<edge;i++)std::copy_n(orbUnder.data()+i*edge,edge,surface.pixels+(y+i)*surface.w+x);
        if(voiceFrame||memory.busy()){
            // Redraw just the live meter and timer over the saved glass patch.
            Bitmap backing(edge,edge,surface.w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(surface.pixels+y*surface.w+x));
            Graphics g(&backing);
            g.SetSmoothingMode(SmoothingModeAntiAlias);g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
            g.SetPixelOffsetMode(PixelOffsetModeHalf);
            const RectF box(0,0,float(edge),float(edge));
            const bool light=glass.pale(float(x+edge/2),float(y+edge/2));
            if(voiceFrame)drawVoice(g,box,light,voiceFrame);
            else drawAvatar(g,surface.pixels+y*surface.w+x,surface.w,edge,box,light);
        }else Icon::composite(surface.pixels,surface.w,height,src,960,96,x,y,edge);
        SIZE dest={surface.w,height};POINT source={},position=origin;
        BLENDFUNCTION blend={AC_SRC_OVER,0,255,AC_SRC_ALPHA};
        RECT patchRect={x,y,x+edge,y+edge};
        UPDATELAYEREDWINDOWINFO info={sizeof(info),nullptr,&position,&dest,surface.dc,&source,0,&blend,ULW_ALPHA,&patchRect};
        UpdateLayeredWindowIndirect(window,&info);
    }
    void paint(ULONGLONG now=GetTickCount64()){
        if(!shown||width<1||height<1||!surface.resize(int(width),height))return;
        draw(surface.pixels,surface.w,height,now);
        SIZE dest={surface.w,height};POINT source={},position=origin;
        const float t=std::min(1.f,float(now-opened)/155.f);
        const float ease=1.f-(1.f-t)*(1.f-t)*(1.f-t);
        position.y+=LONG((1-ease)*bar*.58f);
        BLENDFUNCTION blend={AC_SRC_OVER,0,BYTE(55+200*ease),AC_SRC_ALPHA};
        UpdateLayeredWindow(window,nullptr,&position,&dest,surface.dc,&source,0,&blend,ULW_ALPHA);
    }
    void openPanel(const wstring& id,float x,bool rename=false){
        push((rename?L"rename\t":L"panel\t")+id+L"\t"+std::to_wstring(origin.x+int(x))+L"\t"+std::to_wstring(origin.y+int(shell.Y)));
        if(memory.result())memoryUpdate({});
        until=GetTickCount64()+850;tip=false;hot=-1;animate();
    }
    int insertionAt(float x,float y)const{
        if(!shown||cfg.suspend||base.empty()||items.size()<base.size())return -1;
        if(!shell.Contains(x,y)&&hit(x,y)<0)return -1;
        // Boundaries are relative to the saved (non-running) order. Dropping
        // on the running or status region appends behind the last fixed item.
        int at=0;
        while(at<int(base.size())&&x>items[at].x)++at;
        return at;
    }
    int groupAt(float x,float y,int source=-1)const{
        const int dest=hit(x,y);
        if(dest<0||dest==source||dest>=int(items.size())||!items[dest].canGroup())return -1;
        if(source>=0&&!items[source].canGroup())return -1;
        return std::abs(x-items[dest].x)<size*.34f*items[dest].scale?dest:-1;
    }
    void activate(const Item& item,bool explicitWindow=false){
        // Route pins through the same session-aware check as folder members.
        // The cached task list may contain a stale chat or a login window.
        if(dock_wechat::executable(item.target)){
            if(!explicitWindow&&item.key.compare(0,4,L"pin:")==0){push(item.key);return;}
            if(item.windows.empty()||!IsWindowVisible(item.windows.front())||
               !IsWindowEnabled(item.windows.front())||IsIconic(item.windows.front())){
                push(L"restore-wechat");
                return;
            }
            SetForegroundWindow(item.windows.front());
            return;
        }
        if(item.windows.empty()){if(item.key!=L"window")push(item.key);return;}
        HWND target=item.windows.front();
        if(!IsWindow(target))return;
        if(target==GetForegroundWindow()&&!IsIconic(target)){ShowWindowAsync(target,SW_MINIMIZE);return;}
        if(IsIconic(target))ShowWindowAsync(target,SW_RESTORE);
        SetForegroundWindow(target);
    }
    void menu(int index){
        const Item item=index>=0&&index<int(items.size())?items[index]:Item{};
        HMENU popup=CreatePopupMenu();
        for(int i=0;i<int(item.windows.size());i++){
            wchar_t title[96]={};GetWindowTextW(item.windows[i],title,ARRAYSIZE(title));
            AppendMenuW(popup,MF_STRING,100+i,title[0]?title:item.label.c_str());
        }
        if(!item.windows.empty())AppendMenuW(popup,MF_SEPARATOR,0,nullptr);
        if(!item.member.empty())AppendMenuW(popup,MF_STRING,11,L"移出文件夹并固定到 Dock");
        else if(item.key==L"window")AppendMenuW(popup,MF_STRING,1,L"固定到 Dock");
        else if(item.key.compare(0,4,L"pin:")==0){
            AppendMenuW(popup,MF_STRING,2,L"从 Dock 移除");
            if(!dock_wechat::executable(item.target))AppendMenuW(popup,MF_STRING,3,L"新开窗口");
        }
        if(item.canGroup()&&!item.group())AppendMenuW(popup,MF_STRING,8,L"不在 Dock 显示");
        if(item.group()){
            AppendMenuW(popup,MF_STRING,10,L"重命名文件夹");
            AppendMenuW(popup,MF_STRING,9,L"解散文件夹");
        }
        if(item.key==L"home"){
            if(dictating&&dictating!=4){
                AppendMenuW(popup,MF_STRING,13,dictating==3?L"继续听写":L"暂停听写");
                AppendMenuW(popup,MF_STRING,14,L"取消听写");
            }
            AppendMenuW(popup,MF_STRING,12,L"打开 FeiMo助手工作台");
        }
        if(!item.key.empty()&&!item.canGroup()&&item.key!=L"home")AppendMenuW(popup,MF_STRING,2,L"从 Dock 移除");
        AppendMenuW(popup,MF_SEPARATOR,0,nullptr);
        AppendMenuW(popup,MF_STRING,4,L"桌面与 Dock 设置");
        AppendMenuW(popup,MF_STRING,7,cfg.only?L"退出纯净桌面":L"纯净桌面 · 只显示 Dock");
        if(!cfg.only)AppendMenuW(popup,MF_STRING,5,L"显示或隐藏桌面图标");
        AppendMenuW(popup,MF_STRING,6,L"关闭 Dock");
        POINT pt={};GetCursorPos(&pt);
        SetForegroundWindow(window);
        int selected=TrackPopupMenu(popup,TPM_RETURNCMD|TPM_NONOTIFY|TPM_RIGHTBUTTON,pt.x,pt.y,0,window,nullptr);
        DestroyMenu(popup);
        if(selected>=100&&selected-100<int(item.windows.size())){
            Item choice=item;choice.windows={item.windows[selected-100]};activate(choice,true);
        }else if(selected==1)push(L"add:"+item.file);
        else if(selected==2)push(L"remove:"+item.key);
        else if(selected==3)push(item.key);
        else if(selected==4)push(L"desktop");
        else if(selected==5)push(L"icons");
        else if(selected==6)push(L"disable");
        else if(selected==7)push(L"desktopOnly");
        else if(selected==8)push(L"hide\t"+item.identifier());
        else if(selected==9)push(L"ungroup\t"+item.key);
        else if(selected==10)openPanel(item.key,item.x,true);
        else if(selected==12)push(L"home");
        else if(selected==13)push(L"voicePause");
        else if(selected==14)push(L"voiceCancel");
        else if(selected==11)push(L"extract\t"+item.member);
    }
    LRESULT handle(UINT msg,WPARAM wp,LPARAM lp){
        switch(msg){
        case Update: configure();return 0;
        case MemoryUpdate:{
            MemoryFeedback next;
            {std::lock_guard guard(lock);next=std::move(pendingMemory);memoryPosted=false;}
            memoryUpdate(std::move(next));return 0;
        }
        case Reveal: revealed=true;until=GetTickCount64()+2300;show();return 0;
        case WM_MOUSEACTIVATE:return MA_NOACTIVATE;
        case WM_NCHITTEST:{
            POINT p={GET_X_LPARAM(lp),GET_Y_LPARAM(lp)};
            ScreenToClient(window,&p);
            if(hit(float(p.x),float(p.y))>=0||shell.Contains(float(p.x),float(p.y)))return HTCLIENT;
            return HTTRANSPARENT;
        }
        case WM_TIMER:
            if(wp==HomeClick&&clickDue&&GetTickCount64()>=clickDue)chat();
            if(wp==Animate)frame();
            if(wp==Edge)checkEdge();
            if(wp==Refresh){
                refresh();
                SYSTEMTIME t={};GetLocalTime(&t);
                if(shown&&t.wMinute!=minute)paint();
            }
            if(wp==Backdrop&&!previous&&sample())paint();
            if(wp==Mascot)animateOrb();
            return 0;
        case WM_MOUSEMOVE:{
            TRACKMOUSEEVENT track={sizeof(track),TME_LEAVE,window,0};
            TrackMouseEvent(&track);
            float x=float(GET_X_LPARAM(lp)),y=float(GET_Y_LPARAM(lp));
            if(pressed>=0&&pressed<int(items.size())&&(drag>=0||std::abs(x-downX)>6*unit)){
                drag=std::clamp(int((x-margin-size*.225f)/spacing),0,int(items.size())-1);
                dropTarget=groupAt(x,y,pressed);
                pointer=std::clamp(x,items.front().anchor,items.back().anchor);
                hot=-1;tip=false;animate();paint();return 0;
            }
            hover(hit(x,y),x);return 0;
        }
        case WM_MOUSELEAVE:hover(-1,0);return 0;
        case WM_LBUTTONDBLCLK:
        case WM_LBUTTONDOWN:{
            previews.hide();previewOffered=true;
            downX=float(GET_X_LPARAM(lp));tip=false;
            pressed=hit(downX,float(GET_Y_LPARAM(lp)));
            voiceAtPress=dictating!=0;
            POINT pt={GET_X_LPARAM(lp),GET_Y_LPARAM(lp)};
            ClientToScreen(window,&pt);
            clickDown=GetTickCount64();
            // Keep the existing window class's mouse sequence for every other
            // tile. A held second click or a drag cannot fire the chat timer.
            const auto dpi=UINT(96*unit);
            secondHome=!voiceAtPress&&clickDue&&clickDown<=clickDue&&
                std::abs(pt.x-clickPoint.x)*2<=GetSystemMetricsForDpi(SM_CXDOUBLECLK,dpi)&&
                std::abs(pt.y-clickPoint.y)*2<=GetSystemMetricsForDpi(SM_CYDOUBLECLK,dpi);
            cancelClick();clickPoint=pt;
            if(pressed>=0)SetCapture(window);
            paint();return 0;
        }
        case WM_LBUTTONUP:{
            const int index=pressed,to=drag;
            const int dest=to<0?-1:groupAt(float(GET_X_LPARAM(lp)),float(GET_Y_LPARAM(lp)),index);
            dropTarget=-1;
            pressed=-1;drag=-1;
            if(GetCapture()==window)ReleaseCapture();
            if(to>=0&&index>=0){
                if(insertionAt(float(GET_X_LPARAM(lp)),float(GET_Y_LPARAM(lp)))<0){paint();return 0;}
                if(dest>=0&&dest<int(items.size())&&index<int(items.size()))
                    push(L"drop\t"+items[dest].identifier()+L"\t"+items[index].identifier());
                else if(index>=int(base.size())&&to<int(base.size()))push(L"add:"+items[index].file);
                else if(index!=to)push(L"reorder:"+std::to_wstring(index)+L","+std::to_wstring(to));
            }else if(index>=0&&index==hit(float(GET_X_LPARAM(lp)),float(GET_Y_LPARAM(lp)))){
                if(index<int(items.size())){
                    if(items[index].key==L"home")homeUp();
                    else if(items[index].group()||items[index].key==L"library")openPanel(items[index].key,items[index].x);
                    else activate(items[index]);
                }else{
                    const auto& part=panels[index-items.size()];
                    openPanel(part.key,warp(part.center()));
                }
            }
            paint();return 0;
        }
        case WM_CAPTURECHANGED:pressed=drag=dropTarget=-1;paint();return 0;
        case WM_RBUTTONUP:
            cancelClick();
            previews.hide();previewOffered=true;
            inMenu=true;
            menu(hit(float(GET_X_LPARAM(lp)),float(GET_Y_LPARAM(lp))));
            inMenu=false;until=GetTickCount64()+600;hover(-1,0);return 0;
        case WM_CLOSE:RevokeDragDrop(window);hide();DestroyWindow(window);return 0;
        case WM_DESTROY:PostQuitMessage(0);return 0;
        default:return DefWindowProcW(window,msg,wp,lp);
        }
    }
};
// The renderer drags an opaque nonce, never a path, URL or shell command.
// Only the owning panel's catalog in the main process can redeem this nonce.
wstring libraryToken(IDataObject* data){
    FORMATETC fmt={CF_UNICODETEXT,nullptr,DVASPECT_CONTENT,-1,TYMED_HGLOBAL};
    STGMEDIUM medium={};
    if(FAILED(data->GetData(&fmt,&medium)))return {};
    constexpr wchar_t prefix[]=L"feimo-library:";
    constexpr size_t start=ARRAYSIZE(prefix)-1,end=start+32;
    wstring token;
    if(medium.tymed==TYMED_HGLOBAL&&medium.hGlobal&&GlobalSize(medium.hGlobal)>=(end+1)*sizeof(wchar_t)){
        auto* text=static_cast<const wchar_t*>(GlobalLock(medium.hGlobal));
        if(text){
            if(!text[end]&&std::equal(prefix,prefix+start,text)&&std::all_of(text+start,text+end,[](wchar_t ch){
                return (ch>=L'0'&&ch<=L'9')||(ch>=L'a'&&ch<=L'f');
            }))token.assign(text+start,32);
            GlobalUnlock(medium.hGlobal);
        }
    }
    ReleaseStgMedium(&medium);
    return token;
}
// Explorer supplies CF_HDROP. Always report COPY/LINK, never MOVE, and
// transmit only path references. File launch remains a separate explicit click.
class DockDrop final:public IDropTarget{
    LONG refs=1;
    Shelf& shelf;
    wstring paths,token;
    void clear(){
        paths.clear();token.clear();shelf.overDrop=false;shelf.dropTarget=shelf.libraryInsert=-1;
        shelf.until=GetTickCount64()+600;shelf.paint();
    }
public:
    explicit DockDrop(Shelf& owner):shelf(owner){}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid,void** pp)override{
        if(!pp)return E_POINTER;
        *pp=nullptr;
        if(iid!=IID_IUnknown&&iid!=IID_IDropTarget)return E_NOINTERFACE;
        *pp=static_cast<IDropTarget*>(this);AddRef();return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef()override{return InterlockedIncrement(&refs);}
    ULONG STDMETHODCALLTYPE Release()override{
        const LONG n=InterlockedDecrement(&refs);if(!n)delete this;return n;
    }
    HRESULT STDMETHODCALLTYPE DragEnter(IDataObject* source,DWORD keys,POINTL pt,DWORD* effect)override{
        paths.clear();token.clear();
        FORMATETC fmt={CF_HDROP,nullptr,DVASPECT_CONTENT,-1,TYMED_HGLOBAL};
        STGMEDIUM medium={};
        if(SUCCEEDED(source->GetData(&fmt,&medium))){
            const auto files=reinterpret_cast<HDROP>(medium.hGlobal);
            const UINT count=DragQueryFileW(files,0xffffffff,nullptr,0);
            for(UINT i=0;i<count&&i<64;i++){
                const auto len=DragQueryFileW(files,i,nullptr,0);
                if(!len||len>32766)continue;
                wstring file(len+1,0);
                if(!DragQueryFileW(files,i,file.data(),len+1))continue;
                file.resize(len);
                const auto ext=PathFindExtensionW(file.c_str());
                if((_wcsicmp(ext,L".lnk")&&_wcsicmp(ext,L".exe"))||file.find_first_of(L"\r\n\t")!=wstring::npos)continue;
                if(paths.size()+file.size()+1>62000){paths.clear();break;}
                paths+=L"\t"+file;
            }
            ReleaseStgMedium(&medium);
        }
        if(paths.empty())token=libraryToken(source);
        shelf.overDrop=!paths.empty()||!token.empty();
        if(shelf.overDrop){shelf.previews.hide();shelf.hover(-1,0);}
        return DragOver(keys,pt,effect);
    }
    HRESULT STDMETHODCALLTYPE DragOver(DWORD,POINTL pt,DWORD* effect)override{
        POINT p={pt.x,pt.y};ScreenToClient(shelf.window,&p);
        const float x=float(p.x),y=float(p.y);
        const int at=token.empty()?-1:shelf.insertionAt(x,y);
        const int target=paths.empty()?-1:shelf.groupAt(x,y);
        if(target!=shelf.dropTarget||at!=shelf.libraryInsert){
            shelf.dropTarget=target;shelf.libraryInsert=at;shelf.paint();
        }
        if(!token.empty())*effect=at<0?DROPEFFECT_NONE:(*effect&DROPEFFECT_COPY);
        else *effect=paths.empty()||shelf.cfg.suspend?DROPEFFECT_NONE:
            ((*effect&DROPEFFECT_LINK)?DROPEFFECT_LINK:(*effect&DROPEFFECT_COPY));
        return S_OK;
    }
    HRESULT STDMETHODCALLTYPE DragLeave()override{clear();return S_OK;}
    HRESULT STDMETHODCALLTYPE Drop(IDataObject*,DWORD keys,POINTL pt,DWORD* effect)override{
        DragOver(keys,pt,effect);
        if(*effect!=DROPEFFECT_NONE&&!token.empty()){
            push(L"libraryDrop\t"+token+L"\t"+std::to_wstring(shelf.libraryInsert));
        }else if(*effect!=DROPEFFECT_NONE){
            wstring to=shelf.dropTarget<0?L"":shelf.items[shelf.dropTarget].identifier();
            push(L"drop\t"+to+paths);
        }
        clear();return S_OK;
    }
};
LRESULT CALLBACK procedure(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
    auto* shelf=reinterpret_cast<Shelf*>(GetWindowLongPtrW(hwnd,GWLP_USERDATA));
    if(!shelf)return DefWindowProcW(hwnd,msg,wp,lp);
    return shelf->handle(msg,wp,lp);
}
DWORD WINAPI run(void*){
    const auto ole=OleInitialize(nullptr);
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    ULONG_PTR gdip=0;GdiplusStartupInput input;
    GdiplusStartup(&gdip,&input,nullptr);
    WNDCLASSW wc={};
    wc.lpfnWndProc=procedure;wc.hInstance=GetModuleHandleW(nullptr);
    wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);wc.lpszClassName=L"FeimoCommunityDock";
    RegisterClassW(&wc);
    {
        Shelf shelf;
        HWND hwnd=CreateWindowExW(WS_EX_LAYERED|WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE|WS_EX_TOPMOST,wc.lpszClassName,L"FeiMo助手 Dock",
            WS_POPUP,0,0,1,1,nullptr,nullptr,wc.hInstance,nullptr);
        if(hwnd){
            shelf.window=hwnd;
            SetWindowLongPtrW(hwnd,GWLP_USERDATA,reinterpret_cast<LONG_PTR>(&shelf));
            {std::lock_guard guard(lock);dock=hwnd;}
            if(SUCCEEDED(ole)){
                auto drop=new DockDrop(shelf);RegisterDragDrop(hwnd,drop);drop->Release();
            }
            shelf.clockTimer=CreateWaitableTimerExW(nullptr,nullptr,CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,TIMER_ALL_ACCESS);
            shelf.configure();
            SetTimer(hwnd,Edge,40,nullptr);
            SetTimer(hwnd,Refresh,1800,nullptr);
            MSG msg={};
            for(;;){
                const DWORD count=shelf.clockTimer&&shelf.previous?1u:0u;
                const DWORD wait=MsgWaitForMultipleObjectsEx(count,&shelf.clockTimer,INFINITE,QS_ALLINPUT,MWMO_INPUTAVAILABLE);
                if(wait==WAIT_FAILED)break;
                if(count&&wait==WAIT_OBJECT_0&&shelf.previous)shelf.frame();
                bool quit=false;
                while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
                    if(msg.message==WM_QUIT){quit=true;break;}
                    TranslateMessage(&msg);DispatchMessageW(&msg);
                }
                if(quit)break;
            }
            if(shelf.clockTimer)CloseHandle(shelf.clockTimer);
            dockShown=false;panelHeld=false;coversScreen=false;autoHideActive=false;
            {std::lock_guard guard(lock);dock=nullptr;memoryPosted=false;pendingMemory={};}
        }
    }
    UnregisterClassW(wc.lpszClassName,wc.hInstance);
    GdiplusShutdown(gdip);if(SUCCEEDED(ole))OleUninitialize();return 0;
}
}
#include "dock-controls.hpp"
API int RestoreDockWeChat(){return dock_wechat::activate();}
// The workbench and folder grid use the exact icon decoder used by the native
// shelf. Return premultiplied BGRA, the format expected by Electron on Windows.
API int DockAppIcon(const wchar_t* file,DWORD* out,int size){
    if(!file||!out||size<24||size>192)return 0;
    const auto hr=CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED);
    if(FAILED(hr)&&hr!=RPC_E_CHANGED_MODE)return 0;
    GdiplusStartupInput input;ULONG_PTR token=0;
    bool ok=false;
    if(GdiplusStartup(&token,&input,nullptr)==Ok){
        {
            Icon icon(file);
            if(icon.bitmap){
                Bitmap canvas(size,size,size*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(out));
                Graphics g(&canvas);
                g.Clear(Color(0,0,0,0));
                g.SetInterpolationMode(InterpolationModeHighQualityBicubic);
                g.SetPixelOffsetMode(PixelOffsetModeHalf);
                ok=g.DrawImage(icon.bitmap.get(),Rect(0,0,size,size),0,0,icon.bitmap->GetWidth(),icon.bitmap->GetHeight(),UnitPixel)==Ok;
            }
        }
        GdiplusShutdown(token);
    }
    if(SUCCEEDED(hr))CoUninitialize();
    return ok?1:0;
}

API int DockNotificationAnchor(POINT* out){
    std::lock_guard guard(lock);
    if(!dock||!out)return 0;
    *out=notificationAnchor;return 1;
}
API int DockVisible(){return dockShown?1:0;}
API void DockAvatar(int music,int phase,int seconds,int level){
    musicOn=music!=0;voiceSeconds=std::max(0,seconds);voiceMeter=std::clamp(level,0,1000);
    dictating=phase;
}
API int DockShouldHide(){return autoHideActive?1:0;}
API int DockFullScreen(){return coversScreen?1:0;}
API void HoldDock(int held){panelHeld=held!=0;}
API int ConfigureDock(const wchar_t* rows,int size,int flags,int x,int y,int gap){
    std::lock_guard guard(lock);
    pending={rows,std::clamp(size,24,72),bool(flags&1),bool(flags&2),bool(flags&4),bool(flags&8),bool(flags&16),{x,y},
        bool(flags&32),bool(flags&64),bool(flags&128),bool(flags&256),bool(flags&512),bool(flags&1024),std::clamp(gap,2,40)};
    if(worker&&WaitForSingleObject(worker,0)==WAIT_OBJECT_0){CloseHandle(worker);worker=nullptr;}
    if(!worker)worker=CreateThread(nullptr,0,run,nullptr,0,nullptr);
    else if(dock)PostMessageW(dock,Update,0,0);
    return worker!=nullptr;
}
API int DockReady(){
    std::lock_guard guard(lock);
    return dock?1:0;
}
API void DockMemory(int phase,const wchar_t* title,const wchar_t* detail){
    std::lock_guard guard(lock);
    if(!dock)return;
    pendingMemory={std::clamp(phase,0,3),title?title:L"",detail?detail:L""};
    if(!memoryPosted)memoryPosted=PostMessageW(dock,MemoryUpdate,0,0)!=FALSE;
}
API void ShowDock(){
    std::lock_guard guard(lock);
    if(dock)PostMessageW(dock,Reveal,0,0);
}
API int NextDockEvent(wchar_t* result,int size){
    std::lock_guard guard(lock);
    if(events.empty()||size<2)return 0;
    wcsncpy_s(result,size,events.front().c_str(),_TRUNCATE);
    events.pop_front();return 1;
}
API void StopDock(){
    if(!worker)return;
    for(int i=0;i<100;i++){
        {std::lock_guard guard(lock);if(dock){PostMessageW(dock,WM_CLOSE,0,0);break;}}
        if(WaitForSingleObject(worker,5)==WAIT_OBJECT_0)break;
    }
    if(WaitForSingleObject(worker,1500)==WAIT_OBJECT_0){
        CloseHandle(worker);worker=nullptr;
    }
    std::lock_guard guard(lock);events.clear();
}
