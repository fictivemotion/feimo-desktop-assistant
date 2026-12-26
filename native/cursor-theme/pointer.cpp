// Feimo's transient cursor set. No registry writes, hooks, or input interception.
#define NOMINMAX
#define UNICODE
#define _UNICODE
#include <windows.h>
#include <tlhelp32.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

using namespace std;
using Bytes=vector<uint8_t>;
using Pixels=vector<uint32_t>;
constexpr int frames=24;
constexpr double tau=6.283185307179586;
enum Role : WORD { Dot=32512, Text, Busy, Cross, Up, NW=32642, NE, EW, NS, Move,
                    No=32648, Link, Starting, Help, Pin=32671, Person };
constexpr Role roles[]{Dot,Text,Busy,Starting,Link,Cross,No,Move,EW,NS,NW,NE,Up,Help,Pin,Person};
bool animated(Role id) { return id==Busy || id==Starting; }
bool optional(Role id){ return id==Help || id==Pin || id==Person; }

// Distances are measured in a logical 32 x 32 grid relative to the exact
// hotspot. A shared white silhouette remains legible over black or white.
struct Shape {
    struct Stroke {double x,y,dx,dy,denom,r;};
    vector<Stroke> strokes;
    void line(double x,double y,double a,double b,double r=.85){
        a-=x;b-=y;strokes.push_back({x,y,a,b,max(a*a+b*b,1e-9),r});
    }
    void dot(double x,double y,double r){line(x,y,x,y,r);}
    void ring(double x,double y,double r,double width,double start=0,double length=tau){
        int n=max(5,int(r*length*.75));
        double a=x+r*cos(start),b=y+r*sin(start);
        for(int i=1;i<=n;i++){
            double t=start+length*i/n,p=x+r*cos(t),q=y+r*sin(t);
            line(a,b,p,q,width);a=p;b=q;
        }
    }
    void arrow(double x,double y,double length){
        double u=length*x,v=length*y;
        line(0,0,u,v);
        line(u,v,u-3*x+2.65*y,v-3*y-2.65*x);
        line(u,v,u-3*x-2.65*y,v-3*y+2.65*x);
    }
    double distance(double x,double y)const{
        double d=32;
        for(const auto& s:strokes){
            double a=x-s.x,b=y-s.y,t=clamp((a*s.dx+b*s.dy)/s.denom,0.,1.);
            a-=t*s.dx;b-=t*s.dy;
            d=min(d,sqrt(a*a+b*b)-s.r);
        }
        return d;
    }
};
Shape shape(Role id,int frame){
    Shape s;
    const double t=frame*tau/frames;
    switch(id){
    case Dot: s.dot(0,0,4.25);break;
    case Text:
        s.line(0,-8.2,0,8.2,.72);
        for(int i:{-1,1}){
            s.line(0,i*7.8,-2.5,i*9,.77);s.line(0,i*7.8,2.5,i*9,.77);
            s.line(-3.3,i*9,-2.5,i*9,.77);s.line(3.3,i*9,2.5,i*9,.77);
        }
        break;
    case Busy: case Starting:{
        double r=id==Busy?8.15:7.15;
        s.dot(0,0,id==Busy?2:3.25);
        s.ring(0,0,r,id==Busy?1.42:.98,t,tau*.70);
        s.dot(cos(t+tau*.70)*r,sin(t+tau*.70)*r,id==Busy?1.8:1.32);
        break;}
    case Link:
        s.dot(0,0,3.5);s.ring(0,0,7.25,1.12);break;
    case Cross:
        s.dot(0,0,1);for(int i:{-1,1}){s.line(0,i*3.5,0,i*10);s.line(i*3.5,0,i*10,0);}break;
    case No:
        s.ring(0,0,8.5,1.28);s.line(-5.8,-5.8,5.8,5.8,1.25);break;
    case NW:case NE:case EW:case NS:case Move:
        s.dot(0,0,1.95);
        for(int i:{-1,1}){
            if(id==EW||id==Move)s.arrow(i,0,10.2);
            if(id==NS||id==Move)s.arrow(0,i,10.2);
            if(id==NW||id==NE)s.arrow(i*.707107,(id==NW?1:-1)*i*.707107,11.6);
        } break;
    case Up:s.arrow(0,-1,6.0);s.line(0,0,0,8);s.dot(0,8,2.1);break;
    case Help:
        s.dot(0,0,3.3);s.ring(7,-6,3.15,1,3.3,4.45);s.line(7,-3,7,-1.25,1);s.dot(7,2,1.15);break;
    case Pin:
        s.dot(0,0,2.5);s.ring(0,-6.5,5,1.15);s.dot(0,-6.5,1.45);break;
    case Person:
        s.dot(0,0,3.25);s.dot(7,-6,2.6);s.ring(7,2,4.1,1.5,3.18,3.05);break;
    }
    return s;
}
Pixels draw(Role id,int n,int frame){
    Shape s=shape(id,frame);
    Pixels px(n*n);
    const double scale=n/32.;
    double border=(id==Dot?1.85:(id==Text?1.04:1.32));
    auto clamp01=[](double v){return clamp(v,0.,1.);};
    for(int y=0;y<n;y++)for(int x=0;x<n;x++){
        double d=s.distance((x-n/2)/scale,(y-n/2)/scale);
        int alpha=int(255*clamp01(.5-(d-border)*scale)+.5);
        int value=int(255-249*clamp01(.5-d*scale)+.5);
        px[(n-1-y)*n+x]=alpha?(uint32_t(alpha)<<24)|(value*0x010101):0;
    }
    return px;
}
void word(Bytes& b,uint16_t n){b.push_back(uint8_t(n));b.push_back(uint8_t(n>>8));}
void dword(Bytes& b,uint32_t n){word(b,uint16_t(n));word(b,uint16_t(n>>16));}
void tag(Bytes& b,const char* text){b.insert(b.end(),text,text+4);}
void append(Bytes& b,const Bytes& data){b.insert(b.end(),data.begin(),data.end());}
Bytes resource(Role id,int n,int frame){
    auto px=draw(id,n,frame);
    int row=((n+31)/32)*4;
    Bytes b;word(b,WORD(n/2));word(b,WORD(n/2));
    dword(b,40);dword(b,n);dword(b,2*n);word(b,1);word(b,32);
    dword(b,0);dword(b,n*n*4+n*row);for(int i=0;i<4;i++)dword(b,0);
    for(auto color:px)dword(b,color);
    size_t mask=b.size();b.resize(mask+n*row);
    for(int y=0;y<n;y++)for(int x=0;x<n;x++)if(!px[y*n+x])b[mask+y*row+x/8]|=128>>(x%8);
    return b;
}
Bytes ani(Role id,int n){
    Bytes parts;tag(parts,"fram");
    for(int f=0;f<frames;f++){
        Bytes r=resource(id,n,f);
        tag(parts,"icon");dword(parts,uint32_t(18+r.size()));
        word(parts,0);word(parts,2);word(parts,1);word(parts,WORD(n*257));word(parts,0);
        word(parts,WORD(n/2));word(parts,WORD(n/2));dword(parts,uint32_t(r.size()-4));dword(parts,22);
        parts.insert(parts.end(),r.begin()+4,r.end());
    }
    Bytes b;tag(b,"RIFF");dword(b,uint32_t(56+parts.size()));tag(b,"ACON");tag(b,"anih");dword(b,36);
    for(int i:{36,frames,frames,0,0,0,0,2,1})dword(b,i);
    tag(b,"LIST");dword(b,uint32_t(parts.size()));append(b,parts);return b;
}
HCURSOR make(Role id,int n){
    Bytes b=animated(id)?ani(id,n):resource(id,n,0);
    return (HCURSOR)CreateIconFromResourceEx(b.data(),DWORD(b.size()),FALSE,0x30000,n,n,LR_DEFAULTCOLOR);
}
// Hash the rendered cursor + hotspot, not a mutable system cursor handle.
struct Picture {
    Pixels pixels;
    DWORD x=0,y=0;
    explicit operator bool()const{return !pixels.empty();}
    bool operator==(const Picture& b)const{return x==b.x&&y==b.y&&pixels==b.pixels;}
};
Picture image(HCURSOR h,int frame,int n){
    Picture p;
    ICONINFO info{};
    if(!h||!GetIconInfo(h,&info))return p;
    p.x=info.xHotspot;p.y=info.yHotspot;
    if(info.hbmColor)DeleteObject(info.hbmColor);
    if(info.hbmMask)DeleteObject(info.hbmMask);
    BITMAPINFO hdr{};hdr.bmiHeader={sizeof(BITMAPINFOHEADER),n,-n,1,32,BI_RGB};
    HDC dc=CreateCompatibleDC(nullptr);
    if(!dc)return p;
    uint32_t* pv=nullptr;
    HBITMAP bitmap=CreateDIBSection(dc,&hdr,DIB_RGB_COLORS,(void**)&pv,nullptr,0);
    if(bitmap){
        auto old=SelectObject(dc,bitmap);
        if(old && old!=HGDI_ERROR){
            fill_n(pv,n*n,0u);
            if(DrawIconEx(dc,0,0,h,n,n,frame,nullptr,DI_NORMAL))p.pixels.assign(pv,pv+n*n);
            SelectObject(dc,old);
        }
        DeleteObject(bitmap);
    }
    DeleteDC(dc);return p;
}
int test(bool preview){
    for(int n:{32,48,64,96}){
        int w=n*4,h=n*4,index=0;
        Pixels result(w*h);
        for(Role role:roles){
            HCURSOR cur=make(role,n);
            Picture first=image(cur,0,n);
            if(!cur||!first||first.x!=DWORD(n/2)||first.y!=DWORD(n/2)){
                printf("FAILED role %d size %d error %lu, hotspot %lu %lu\n",role,n,GetLastError(),first.x,first.y);return 2;
            }
            if(animated(role)){
                Picture last=first;
                for(int k=1;k<frames;k++){
                    auto pic=image(cur,k,n);
                    if(!pic||pic==last||pic==first){printf("ANI FAILED %d %d frame %d\n",role,n,k);return 3;}
                    last=move(pic);
                }
            }
            DestroyCursor(cur);
            for(int y=0;y<n;y++)for(int x=0;x<n;x++){
                auto p=first.pixels[y*n+x];
                int bg=(index+index/4)%2?62:188;
                int value=min(255,int(p&255)+bg*(255-int(p>>24))/255);
                result[((index/4*n+y)*w)+index%4*n+x]=0xff000000u+value*0x010101;
            }
            index++;
        }
        if(preview){
            FILE* f=nullptr;fopen_s(&f,("theme-"+to_string(n)+".bmp").c_str(),"wb");
            if(!f)return 4;
            BITMAPFILEHEADER file{0x4d42,DWORD(54+w*h*4),0,0,54};
            BITMAPINFOHEADER data{40,w,-h,1,32,BI_RGB};
            fwrite(&file,sizeof(file),1,f);fwrite(&data,40,1,f);fwrite(result.data(),4,result.size(),f);fclose(f);
        }
        printf("%dpx 16 roles, exact hotspots and two 24-frame animations passed\n",n);
    }
    return 0;
}

// CopyImage copies the first frame only on Windows. Re-open the user's ANI
// and compare it with the actual shared cursor before accepting that backup.
// Never read a file off a network path or change the user's registry values.
const wchar_t* cursorKey(Role id){
    switch(id){
    case Dot:return L"Arrow";case Text:return L"IBeam";
    case Busy:return L"Wait";case Starting:return L"AppStarting";
    case Cross:return L"Crosshair";case Up:return L"UpArrow";
    case Link:return L"Hand";case No:return L"No";case Help:return L"Help";
    case Move:return L"SizeAll";case NW:return L"SizeNWSE";
    case NE:return L"SizeNESW";case EW:return L"SizeWE";case NS:return L"SizeNS";
    case Person:return L"Person";case Pin:return L"Pin";
    }return L"";
}
HCURSOR duplicate(HCURSOR source,Role id,int side){
    HCURSOR copy=(HCURSOR)CopyImage(source,IMAGE_CURSOR,0,0,0);
    auto second=image(source,1,side);
    if(!second||second==image(copy,1,side))return copy;
    wchar_t file[2048]{};DWORD len=sizeof(file);
    if(RegGetValueW(HKEY_CURRENT_USER,L"Control Panel\\Cursors",cursorKey(id),
        RRF_RT_REG_SZ|RRF_RT_REG_EXPAND_SZ,nullptr,file,&len)==ERROR_SUCCESS&&file[1]==L':'&&file[2]==L'\\'){
        wchar_t root[]{file[0],L':',L'\\',0};
        if(GetDriveTypeW(root)==DRIVE_FIXED){
            for(int n:{side,0}){
                auto ani=(HCURSOR)LoadImageW(nullptr,file,IMAGE_CURSOR,n,n,LR_LOADFROMFILE);
                if(!ani)continue;
                if(image(source,0,side)==image(ani,0,side)&&second==image(ani,1,side)){
                    if(copy)DestroyCursor(copy);
                    return ani;
                }
                DestroyCursor(ani);
            }
        }
    }
    // A non-file-backed animation may be controlled by another program.
    // Leave that cursor intact instead of freezing its frames on restore.
    if(copy)DestroyCursor(copy);
    return nullptr;
}
struct Desktop {
    HCURSOR save(HCURSOR cursor,Role id,int side){return duplicate(cursor,id,side);}
    HCURSOR get(Role id){return LoadCursorW(nullptr,MAKEINTRESOURCEW(id));}
    bool change(Role id,HCURSOR cursor){return SetSystemCursor(cursor,id)!=0;}
};
struct Entry {
    Role role{};
    HCURSOR backup=nullptr,replacement=nullptr;
    Picture before,ours;
    bool applied=false;
    ~Entry(){if(backup)DestroyCursor(backup);if(replacement)DestroyCursor(replacement);}
};
template<class Backend> struct Session {
    Backend& os;
    const int side;
    array<Entry,size(roles)> entries{};
    bool prepare(){
        int i=0;
        for(auto id:roles){
            auto& e=entries[i++];e.role=id;
            HCURSOR source=os.get(id);
            e.before=image(source,0,side);
            if(!e.before){if(optional(id))continue;return false;}
            e.backup=os.save(source,id,side);
            if(!e.backup||!(image(e.backup,0,side)==e.before)){
                if(optional(id))continue;
                return false;
            }
            e.replacement=make(id,side);
            if(!e.replacement)return false;
            if(animated(id)){
                Picture first=image(e.replacement,0,side),second=image(e.replacement,2,side);
                if(!first||!second||first==second)return false;
            }
        }
        return true;
    }
    bool apply(){
        for(auto& e:entries){
            if(!e.replacement)continue;
            // The user might have changed their theme while we were preparing.
            if(!(image(os.get(e.role),0,side)==e.before))return false;
            HCURSOR h=e.replacement;e.replacement=nullptr;
            if(!os.change(e.role,h)){
                if(optional(e.role))continue;
                return false;
            }
            e.applied=true;
            e.ours=image(os.get(e.role),0,side);
            if(!e.ours)return false;
        }
        return true;
    }
    bool restore(){
        bool ok=true;
        for(auto& e:entries){
            if(!e.applied||!e.backup)continue;
            auto current=image(os.get(e.role),0,side);
            // Preserve pointers assigned by the user or by a newer scheme.
            e.applied=false;
            if(e.ours&&current&&!(current==e.ours))continue;
            HCURSOR h=e.backup;e.backup=nullptr;
            if(!os.change(e.role,h))ok=false;
        }
        return ok;
    }
    ~Session(){restore();}
};

// An installer may terminate both the owner and its guard at the same time.
// Never back up our own abandoned animated theme as the user's cursor scheme.
// Only consider recovery when every standard handle including the two ANI
// sequences matches our generated artwork, and the rescue key is ours.
template<class Backend> bool orphaned(Backend& os,int side){
    for(Role role:roles){
        HCURSOR live=os.get(role);
        if(!live&&optional(role))continue;
        HCURSOR generated=make(role,side);
        if(!generated||!live){if(generated)DestroyCursor(generated);return false;}
        Picture expected=image(generated,0,side);
        bool same=expected && image(live,0,side)==expected;
        if(same&&animated(role)){
            Picture next=image(generated,1,side);
            same=next && image(live,1,side)==next;
        }
        DestroyCursor(generated);
        if(!same)return false;
    }
    return true;
}
// No offline test routes through SetSystemCursor, even when exercising
// partial failure or an external theme change during a session.
struct Sandbox {
    array<HCURSOR,size(roles)> cursors{};
    Role fail{};
    HCURSOR save(HCURSOR h,Role,int){return (HCURSOR)CopyImage(h,IMAGE_CURSOR,0,0,0);}
    Sandbox(){for(auto& h:cursors)h=make(Dot,32);}
    ~Sandbox(){for(auto h:cursors)if(h)DestroyCursor(h);}
    size_t index(Role id){return find(begin(roles),end(roles),id)-begin(roles);}
    HCURSOR get(Role id){return cursors[index(id)];}
    bool change(Role id,HCURSOR h){
        if(id==fail){DestroyCursor(h);return false;}
        DestroyCursor(get(id));cursors[index(id)]=h;return true;
    }
};
bool rollbackTest(){
    Sandbox os;
    auto original=image(os.get(Dot),0,32);
    if(!original)return false;
    {
        Session<Sandbox> test{os,32};
        if(orphaned(os,32)||!test.prepare()||!test.apply()||!orphaned(os,32))return false;
        if(image(os.get(Text),0,32)==original)return false;
        os.change(Starting,make(Move,32));
        auto changed=image(os.get(Starting),0,32);
        if(!test.restore()||!(image(os.get(Starting),0,32)==changed))return false;
    }
    os.change(Starting,make(Dot,32));os.fail=Move;
    {
        Session<Sandbox> test{os,32};
        if(!test.prepare()||test.apply())return false;
    }
    for(auto id:roles)if(!(image(os.get(id),0,32)==original))return false;
    puts("Sandbox: normal exit, user replacement and partial failure rollback passed");
    return true;
}
bool isParent(DWORD pid){
    HANDLE snap=CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0);
    if(snap==INVALID_HANDLE_VALUE)return false;
    PROCESSENTRY32W p{};p.dwSize=sizeof(p);
    bool ok=false;
    if(Process32FirstW(snap,&p))do{
        if(p.th32ProcessID==GetCurrentProcessId()){ok=p.th32ParentProcessID==pid;break;}
    }while(Process32NextW(snap,&p));
    CloseHandle(snap);return ok;
}
HANDLE terminating=nullptr,restored=nullptr;
BOOL WINAPI closing(DWORD){
    SetEvent(terminating);
    WaitForSingleObject(restored,2000);
    return TRUE;
}
DWORD WINAPI readStop(LPVOID input){
    char buffer[128]{},word[4]{};
    DWORD count=0,used=0;
    while(ReadFile(input,buffer,sizeof(buffer),&count,nullptr)&&count){
        for(DWORD i=0;i<count;i++){
            if(buffer[i]=='\r')continue;
            if(buffer[i]=='\n'){
                if(used==4&&!memcmp(word,"stop",4))return 0;
                used=0;
            }else if(used<4)word[used++]=buffer[i];
            else used=5;
        }
    }
    return 0;
}
int cursorSize(){
    int n=GetSystemMetrics(SM_CXCURSOR);
    ICONINFO original{};
    if(GetIconInfo(LoadCursorW(nullptr,IDC_ARROW),&original)){
        BITMAP b{};
        if(GetObjectW(original.hbmColor?original.hbmColor:original.hbmMask,sizeof(b),&b))n=max(n,int(b.bmWidth));
        if(original.hbmColor)DeleteObject(original.hbmColor);
        if(original.hbmMask)DeleteObject(original.hbmMask);
    }
    return clamp(n,32,192);
}
int run(DWORD pid){
    HANDLE input=GetStdHandle(STD_INPUT_HANDLE);
    if(!pid||GetFileType(input)!=FILE_TYPE_PIPE||!isParent(pid))return 10;
    HANDLE owner=OpenProcess(SYNCHRONIZE,FALSE,pid);
    if(!owner)return 11;
    if(!RegisterHotKey(nullptr,1,MOD_CONTROL|MOD_ALT|MOD_SHIFT|MOD_NOREPEAT,'K'))return 12;
    terminating=CreateEventW(nullptr,TRUE,FALSE,nullptr);
    restored=CreateEventW(nullptr,TRUE,FALSE,nullptr);
    HANDLE pipe=CreateThread(nullptr,0,readStop,input,0,nullptr);
    if(!terminating||!restored||!pipe)return 13;
    SetConsoleCtrlHandler(closing,TRUE);
    HANDLE wait[]{owner,pipe,terminating};
    Desktop desktop;
    const int side=cursorSize();
    if(WaitForMultipleObjects(3,wait,FALSE,0)==WAIT_TIMEOUT && orphaned(desktop,side)){
        // Reload the configured system scheme into memory, without writing
        // any registry values. The normal session then makes a fresh backup.
        SystemParametersInfoW(SPI_SETCURSORS,0,nullptr,0);
    }
    Session<Desktop> prefs{desktop,side};
    int result=14;
    if(prefs.prepare()&&WaitForMultipleObjects(3,wait,FALSE,0)==WAIT_TIMEOUT&&prefs.apply()){
        result=0;
        if(puts("READY")>=0&&!fflush(stdout)){
            bool done=false;
            while(!done){
                DWORD status=MsgWaitForMultipleObjectsEx(3,wait,INFINITE,QS_ALLINPUT,MWMO_INPUTAVAILABLE);
                if(status!=WAIT_OBJECT_0+3)break;
                MSG msg{};
                while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
                    if(msg.message==WM_HOTKEY||msg.message==WM_QUIT||msg.message==WM_ENDSESSION){done=true;break;}
                    TranslateMessage(&msg);DispatchMessageW(&msg);
                }
            }
        }
    }
    if(!prefs.restore()&&!SystemParametersInfoW(SPI_SETCURSORS,0,nullptr,0))result=15;
    SetEvent(restored);
    SetConsoleCtrlHandler(closing,FALSE);
    UnregisterHotKey(nullptr,1);
    CancelSynchronousIo(pipe);
    CloseHandle(pipe);CloseHandle(owner);
    return result;
}
int wmain(int argc,wchar_t** argv){
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if(argc==2&&(!wcscmp(argv[1],L"--preview")||!wcscmp(argv[1],L"--test"))){
        int rc=test(!wcscmp(argv[1],L"--preview"));
        if(rc)return rc;
        if(!rollbackTest())return 5;
        Desktop os;Session<Desktop> dry{os,cursorSize()};
        if(!dry.prepare())return 6;
        for(auto& e:dry.entries)if(e.backup && !(image(os.get(e.role),1,dry.side)==image(e.backup,1,dry.side)))return 7;
        printf("Read-only check: current %dpx cursor copies ready\n",dry.side);return 0;
    }
    int rc=1;
    if(argc==3&&!wcscmp(argv[1],L"--owner")){
        wchar_t* tail=nullptr;DWORD pid=wcstoul(argv[2],&tail,10);
        if(pid&&tail&&!*tail)rc=run(pid);
    }
    if(rc){puts("ERROR");fflush(stdout);}
    return rc;
}
