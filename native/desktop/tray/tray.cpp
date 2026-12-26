#include <windows.h>
#include <objbase.h>
#include <tlhelp32.h>
#include <ole2.h>
#include <uiautomation.h>
#include <shellapi.h>
#include <map>
#include <wrl/client.h>
#include <algorithm>
#include <atomic>
#include <charconv>
#include <thread>
#include <cstdint>
#include <string>
#include <vector>

namespace tray {
using Microsoft::WRL::ComPtr;
using Element=ComPtr<IUIAutomationElement>;
using std::string;
using std::wstring;
using std::vector;

DWORD owner(HWND w){
    DWORD pid=0;
    if(w)GetWindowThreadProcessId(w,&pid);
    return pid;
}
#include "taskbar.hpp"
wstring windowClass(HWND w){
    wchar_t cls[128]={};
    GetClassNameW(w,cls,ARRAYSIZE(cls));
    return cls;
}
string utf8(wstring text){
    for(auto& ch:text)if(ch<' '||ch==0x2028||ch==0x2029)ch=L' ';
    if(text.size()>256)text.resize(256);
    if(text.empty())return {};
    int n=WideCharToMultiByte(CP_UTF8,0,text.c_str(),int(text.size()),nullptr,0,nullptr,nullptr);
    string bytes(n,'\0');
    WideCharToMultiByte(CP_UTF8,0,text.c_str(),int(text.size()),bytes.data(),n,nullptr,nullptr);
    return bytes;
}
wstring take(BSTR b){
    wstring out=b?wstring(b,SysStringLen(b)):L"";
    SysFreeString(b);return out;
}
wstring nameOf(const Element& e){
    BSTR b=nullptr;
    e->get_CurrentName(&b);
    auto name=take(b);
    if(name.empty()){
        b=nullptr;e->get_CurrentHelpText(&b);
        name=take(b);
    }
    return name;
}
bool allowedToggle(const wstring& label){
    // Never infer a chevron from its position or click an arbitrary system button.
    for(const auto* text:{L"显示隐藏的图标",L"显示隐藏图标",L"隐藏的图标",L"显示隐藏的图标。",
            L"隱藏的圖示",L"顯示隱藏的圖示",L"Show hidden icons",L"Hidden icons",
            L"隐藏图标",L"Hide hidden icons",L"隐藏隐藏的图标",L"隐藏已隐藏的图标"})
        if(!_wcsicmp(label.c_str(),text))return true;
    return false;
}
bool invoke(const Element& e,bool context){
    if(!e)return false;
    BOOL enabled=FALSE;
    if(FAILED(e->get_CurrentIsEnabled(&enabled))||!enabled)return false;
    if(context){
        ComPtr<IUIAutomationElement3> item;
        return SUCCEEDED(e.As(&item))&&item&&item->ShowContextMenu()==S_OK;
    }
    ComPtr<IUIAutomationInvokePattern> pattern;
    return SUCCEEDED(e->GetCurrentPatternAs(UIA_InvokePatternId,IID_PPV_ARGS(&pattern)))&&
           pattern&&pattern->Invoke()==S_OK;
}
string keyFor(const Element& el,DWORD pid,bool hidden){
    SAFEARRAY* runtime=nullptr;
    if(FAILED(el->GetRuntimeId(&runtime))||!runtime)return {};
    LONG lo=0,hi=-1;
    string value;
    if(SafeArrayGetDim(runtime)==1&&SafeArrayGetElemsize(runtime)==sizeof(int)&&
       SUCCEEDED(SafeArrayGetLBound(runtime,1,&lo))&&SUCCEEDED(SafeArrayGetUBound(runtime,1,&hi))&&
       hi>=lo&&hi-lo<32){
        value=string(hidden?"H":"V")+std::to_string(pid);
        for(LONG i=lo;i<=hi;i++){
            int n=0;
            if(FAILED(SafeArrayGetElement(runtime,&i,&n))){value.clear();break;}
            value+="-"+std::to_string(uint32_t(n));
        }
    }
    SafeArrayDestroy(runtime);
    return value;
}
struct Entry {
    Element button;
    HWND host=nullptr;
    string key,label;
    RECT image{};
};
struct Zone {HWND host=nullptr;RECT chevron{};Element overflowButton;vector<Entry> items;};

// After a display-scale change a hidden XAML taskbar can keep the old
// rasterization scale for its children. The native host and GetRect already
// use the new scale. Work in screen coordinates relative to the bar origin
// (the auto-hide strip can be off-screen, including on a negative monitor).
bool normalizeTrayRects(Zone& zone,const RECT& bar,const RECT& button,UINT dpi){
    const LONG actual=bar.bottom-bar.top,reported=button.bottom-button.top;
    if(!dpi||IsRectEmpty(&button)||bar.right-bar.left<=actual||
       actual!=MulDiv(48,dpi,96)||reported==actual||reported<36||reported>288||
       button.top!=bar.top||std::abs(button.right-button.left-MulDiv(32,reported,48))>1)return false;
    const auto map=[&](RECT r){
        if(IsRectEmpty(&r))return r;
        return RECT{bar.left+MulDiv(r.left-bar.left,actual,reported),bar.top+MulDiv(r.top-bar.top,actual,reported),
                    bar.left+MulDiv(r.right-bar.left,actual,reported),bar.top+MulDiv(r.bottom-bar.top,actual,reported)};
    };
    const auto inside=[&](const RECT& r){
        return r.left>=bar.left&&r.top>=bar.top&&r.right<=bar.right&&r.bottom<=bar.bottom;
    };
    if(!inside(map(button)))return false;
    for(const auto& item:zone.items)
        if(!IsRectEmpty(&item.image)&&!inside(map(item.image)))return false;
    zone.chevron=map(zone.chevron);
    for(auto& item:zone.items)item.image=map(item.image);
    return true;
}

struct Inspect {
    ComPtr<IUIAutomation> u;
    ComPtr<IUIAutomationCondition> buttons,images;
    HWND bar=nullptr;
    DWORD shell=0;
    bool init(HWND taskbar,DWORD pid){
        bar=taskbar;shell=pid;
        if(!bar||!pid||owner(bar)!=pid)return false;
        if(FAILED(CoCreateInstance(CLSID_CUIAutomation8,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&u))))return false;
        ComPtr<IUIAutomation2> timed;
        if(SUCCEEDED(u.As(&timed))){
            timed->put_ConnectionTimeout(700);
            timed->put_TransactionTimeout(900);
        }
        VARIANT type={};type.vt=VT_I4;
        type.lVal=UIA_ButtonControlTypeId;
        if(FAILED(u->CreatePropertyCondition(UIA_ControlTypePropertyId,type,&buttons)))return false;
        type.lVal=UIA_ImageControlTypeId;
        return SUCCEEDED(u->CreatePropertyCondition(UIA_ControlTypePropertyId,type,&images));
    }
    HWND overflow()const{
        for(auto cls:{L"TopLevelWindowForOverflowXamlIsland",L"NotifyIconOverflowWindow"}){
            auto w=FindWindowW(cls,nullptr);
            if(w&&owner(w)==shell)return w;
        }
        return nullptr;
    }
    Zone collect(HWND host,bool hidden){
        Zone zone;
        if(!host||owner(host)!=shell||!u)return zone;
        zone.host=host;
        auto root=FindWindowExW(host,nullptr,L"Windows.UI.Composition.DesktopWindowContentBridge",nullptr);
        if(!root)root=FindWindowExW(host,nullptr,L"Microsoft.UI.Content.DesktopChildSiteBridge",nullptr);
        const bool xaml=root!=nullptr;
        if(!root){
            // The legacy toolbar is scoped to TrayNotifyWnd, never the task list.
            auto area=hidden?host:FindWindowExW(host,nullptr,L"TrayNotifyWnd",nullptr);
            if(!area)return zone;
            auto pager=FindWindowExW(area,nullptr,L"SysPager",nullptr);
            root=FindWindowExW(pager?pager:area,nullptr,L"ToolbarWindow32",nullptr);
        }
        if(!root||owner(root)!=shell)return zone;
        Element parent;
        if(FAILED(u->ElementFromHandle(root,&parent))||!parent)return zone;
        ComPtr<IUIAutomationElementArray> list;
        if(FAILED(parent->FindAll(TreeScope_Descendants,buttons.Get(),&list))||!list)return zone;
        RECT firstButton{};
        int count=0;
        list->get_Length(&count);
        for(int i=0;i<count&&i<256;i++){
            Element el;
            if(FAILED(list->GetElement(i,&el))||!el)continue;
            int pid=0;
            if(FAILED(el->get_CurrentProcessId(&pid))||DWORD(pid)!=shell)continue;
            RECT rect={};
            if(xaml){
                BSTR cls=nullptr;el->get_CurrentClassName(&cls);
                const auto type=take(cls);
                if(type!=L"SystemTray.NormalButton"&&type!=L"SystemTray.NotifyIconView")continue;
                Element icon;
                el->FindFirst(TreeScope_Children,images.Get(),&icon);
                if(!icon){
                    if(!hidden&&allowedToggle(nameOf(el))){
                        el->get_CurrentBoundingRectangle(&zone.chevron);
                        zone.overflowButton=el;
                    }
                    continue;
                }
                if(!hidden&&type==L"SystemTray.NormalButton"){
                    BSTR identifier=nullptr;
                    el->get_CurrentAutomationId(&identifier);
                    if(take(identifier)==L"SystemTrayIcon")continue; // Shell controls, e.g. the input selector
                }
                if(!hidden&&IsRectEmpty(&zone.chevron)&&IsRectEmpty(&firstButton))
                    el->get_CurrentBoundingRectangle(&firstButton);
                icon->get_CurrentBoundingRectangle(&rect);
            }else{
                if(!hidden&&allowedToggle(nameOf(el))){el->get_CurrentBoundingRectangle(&zone.chevron);zone.overflowButton=el;continue;}
                if(FAILED(el->get_CurrentBoundingRectangle(&rect)))continue;
                const LONG span=MulDiv(16,GetDpiForWindow(host),96);
                const LONG cx=(rect.left+rect.right)/2,cy=(rect.top+rect.bottom)/2;
                rect={cx-span/2,cy-span/2,cx-span/2+span,cy-span/2+span};
            }
            const auto key=keyFor(el,shell,hidden);
            if(!key.empty())zone.items.push_back({el,host,key,utf8(nameOf(el)),rect});
        }
        RECT bounds{};
        if(xaml&&!hidden&&GetWindowRect(host,&bounds))
            normalizeTrayRects(zone,bounds,IsRectEmpty(&zone.chevron)?firstButton:zone.chevron,GetDpiForWindow(host));
        return zone;
    }
    bool valid(const Entry& row)const{
        int process=0;
        return owner(row.host)==shell&&SUCCEEDED(row.button->get_CurrentProcessId(&process))&&
            DWORD(process)==shell&&keyFor(row.button,shell,row.key[0]=='H')==row.key;
    }
};

// Capture the individual UIA Image only, never a taskbar / desktop screenshot.
// If another surface occludes the image return a label-only tile.
string iconFor(const Entry& item){
    const auto host=item.host;
    RECT r=item.image;
    if(!IsWindowVisible(host)||IsRectEmpty(&r))return {};
    const LONG w=r.right-r.left,h=r.bottom-r.top;
    if(w<8||w>80||h<8||h>80)return {};
    auto covered=[&](){
        RECT zone={};
        if(!GetWindowRect(host,&zone)||r.left<zone.left||r.top<zone.top||r.right>zone.right||r.bottom>zone.bottom)return false;
        for(auto x:{r.left,(r.left+r.right)/2,r.right-1})
            for(auto y:{r.top,(r.top+r.bottom)/2,r.bottom-1})
                if(GetAncestor(WindowFromPoint({x,y}),GA_ROOT)!=host)return false;
        return true;
    };
    if(!covered())return {};
    BITMAPINFO info={};
    info.bmiHeader={sizeof(BITMAPINFOHEADER),w,-h,1,32,BI_RGB};
    HDC source=GetDC(nullptr);
    if(!source)return {};
    HDC dc=CreateCompatibleDC(source);
    void* bits=nullptr;
    auto image=CreateDIBSection(source,&info,DIB_RGB_COLORS,&bits,nullptr,0);
    vector<DWORD> pixels;
    if(dc&&image&&bits){
        auto previous=SelectObject(dc,image);
        if(BitBlt(dc,0,0,w,h,source,r.left,r.top,SRCCOPY|CAPTUREBLT)){
            GdiFlush();
            pixels.assign(static_cast<DWORD*>(bits),static_cast<DWORD*>(bits)+w*h);
        }
        SelectObject(dc,previous);
    }
    if(image)DeleteObject(image);
    if(dc)DeleteDC(dc);
    ReleaseDC(nullptr,source);
    if(pixels.empty()||!covered())return {};
    const DWORD base=pixels.front();
    bool visible=false;
    string hex;
    hex.reserve(pixels.size()*8);
    constexpr char digits[]="0123456789abcdef";
    const auto close=[](DWORD p,DWORD b){
        for(int shift:{0,8,16})if(std::abs(int((p>>shift)&255)-int((b>>shift)&255))>9)return false;
        return true;
    };
    const bool transparent=close(base,pixels[w-1])&&close(base,pixels.back())&&close(base,pixels[(h-1)*w]);
    for(DWORD p:pixels){
        bool same=close(p,base);
        visible|=!same;
        p=transparent&&same?0:(p|0xff000000);
        for(int i=0;i<4;i++){
            hex+=digits[(p>>4)&15];hex+=digits[p&15];p>>=8;
        }
    }
    return visible?std::to_string(w)+","+std::to_string(h)+","+hex:string();
}
#include "live-icons.hpp"
#include "registered.hpp"
#include "wechat-tray.hpp"
#include "menu-placement.hpp"
ImageMap listImages(const Inspect& scan,const Zone& primary,const Zone& hidden,Registered* extra=nullptr){
    ImageMap images;
    for(const auto* zone:{&primary,&hidden})for(const auto& row:zone->items)
        if(scan.valid(row))images[row.key]=iconFor(row);
    fillIcons(primary,hidden,images,nullptr,extra);
    return images;
}
bool send(const string& message){
    DWORD n=0;
    return WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),message.data(),DWORD(message.size()),&n,nullptr)&&n==message.size();
}
int run(const string& request){
    Inspect scan;
    if(!scan.init(FindWindowW(L"Shell_TrayWnd",nullptr),owner(GetShellWindow()))){
        send("error\tunavailable\n");return 0;
    }
    const bool listing=request=="list";
    const bool checking=request=="probe";
    const bool context=request.compare(0,8,"context\t")==0;
    const bool open=request.compare(0,5,"open\t")==0;
    const bool wechat=request=="wechat";
    if(!listing&&!checking&&!context&&!open&&!wechat)return 1;
    auto key=context||open?request.substr(context?8:5):string();
    MenuAnchor anchor;
    if(context&&!parseAnchor(key,anchor)){send("error\tstale\n");return 0;}
    // Observe the existing UIA tree only. XAML retains its overflow buttons
    // while collapsed, including their Invoke and ShowContextMenu patterns.
    auto primary=scan.collect(scan.bar,false);
    const auto hiddenWindow=scan.overflow();
    auto hidden=scan.collect(hiddenWindow,true);
    if(wechat){
        send(openWeChatTray(scan,primary)?"ok\n":"error\tunavailable\n");
        return 0;
    }
    Registered extra;
    if(checking){
        ImageMap unused;
        fillIcons(primary,hidden,unused,nullptr,&extra);
        send("count\t"+std::to_string(primary.items.size())+"\t"+std::to_string(hidden.items.size())+"\t"+std::to_string(extra.size())+"\n");
        return 0;
    }
    if(listing){
        auto images=listImages(scan,primary,hidden,&extra);
        for(const auto* zone:{&primary,&hidden})for(const auto& row:zone->items){
            if(!scan.valid(row))continue;
            const bool codex=*codexIcon&&images[row.key]==codexIcon;
            const auto label=row.label.find_first_not_of(" \t")==string::npos?extra.names[row.key]:row.label;
            if(!send("item\t"+row.key+"\t"+(codex?"Codex":label)+"\t"+images[row.key]+"\n"))return 1;
        }
        for(const auto& row:extra)
            if(!send("item\t"+row.key+"\t"+row.label+"\t"+row.png+"\n"))return 1;
        send(string("ready\t")+(!IsRectEmpty(&primary.chevron)&&hidden.items.empty()&&extra.empty()&&!IsWindowVisible(hiddenWindow)?"partial":"ok")+"\n");
        return 0;
    }
    if(!key.empty()&&key[0]=='R'&&!resolveRegistration(scan,primary,hidden,key)){
        send("error\tstale\n");return 0;
    }
    const Entry* chosen=nullptr;
    for(const auto* zone:{&primary,&hidden})for(const auto& row:zone->items){
        if(row.key!=key)continue;
        if(chosen){send("error\tstale\n");return 0;}
        chosen=&row;
    }
    if(!chosen||!scan.valid(*chosen)){
        send("error\tstale\n");return 0;
    }
    // Bind to the same explorer-owned automation element. No injected mouse
    // input, cursor movement or posts to a guessed window or screen position.
    MenuPlacement placement;
    if(context&&anchor.present()){
        placement.prepare(anchor,primary,hidden,*chosen);
        if(!scan.valid(*chosen)){send("error\tstale\n");return 0;}
        placement.armed=true;
    }
    if(!invoke(chosen->button,context)){placement.cancelled=true;send("error\tunsupported\n");return 0;}
    placement.finish();
    send("ok\n");
    return 0;
}
} // namespace tray

#ifndef FEIMO_TRAY_TEST
int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int){
    auto in=GetStdHandle(STD_INPUT_HANDLE);
    if(GetFileType(in)!=FILE_TYPE_PIPE||GetFileType(GetStdHandle(STD_OUTPUT_HANDLE))!=FILE_TYPE_PIPE)return 1;
    std::string request;
    char c=0;DWORD bytes=0;
    while(request.size()<400&&ReadFile(in,&c,1,&bytes,nullptr)&&bytes){
        if(c=='\n')break;
        request+=c;
    }
    if(FAILED(CoInitializeEx(nullptr,COINIT_MULTITHREADED)))return 1;
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    const auto result=request.compare(0,5,"edge\t")==0?tray::taskbar::guard(request,in):tray::run(request);
    CoUninitialize();
    return result;
}
#endif
