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
enum class Theme { Cuju, Pearl, Legacy, Tumbleweed, DryStill };
bool prairieTheme(Theme t){return t==Theme::Tumbleweed||t==Theme::DryStill;}
enum Role : WORD { Dot=32512, Text, Busy, Cross, Up, NW=32642, NE, EW, NS, Move,
                    No=32648, Link, Starting, Help, Pin=32671, Person };
constexpr Role roles[]{Dot,Text,Busy,Starting,Link,Cross,No,Move,EW,NS,NW,NE,Up,Help,Pin,Person};
bool animated(Role id,Theme t) {
    if(t==Theme::DryStill)return false;
    return id==Busy || id==Starting || (t==Theme::Tumbleweed&&(id==Dot||id==Move||id==Link));
}
int frameCount(Role id,Theme t){
    return t==Theme::Tumbleweed && (id==Dot||id==Link) ? 2*frames : frames;
}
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
// The hotspot is always the centre of the 32-unit grid. Text and precision
// keep it clear by placing the sphere beside it, regardless of material.
struct Ball { double x,y,r,rim; };
Ball badge(Role id){
    switch(id){
    case Dot:      return {0,0,6.2,1.26};
    case Text:     return {7.6,-8.1,2.85,.91};
    case Cross:    return {6.8,-6.8,2.95,.99};
    case Busy:     return {0,0,4.15,.91};
    case Starting: return {0,0,4.2,.92};
    case Link:     return {0,0,4.4,.90};
    case No:       return {0,0,5.85,.76};
    case Up:       return {0,7.1,3.7,.94};
    case Pin:      return {0,-6.5,3.06,.75};
    case Person:   return {0,0,3.95,1.06};
    case Help:     return {0,0,4.2,1.02};
    default:       return {0,0,2.94,.84};
    }
}
struct Color {
    double r,g,b;
    Color mix(Color tint,double weight) const {
        return {r+(tint.r-r)*weight,g+(tint.g-g)*weight,b+(tint.b-b)*weight};
    }
    Color light(double k)const{
        return {min(255.,r*k),min(255.,g*k),min(255.,b*k)};
    }
};
constexpr Color vermilion{200,73,44},walnut{119,53,31},threadGold{246,218,148};
constexpr Color piping{66,32,25},glint{255,240,200},porcelain{255,254,248};

// Orthographic sphere. Three great circles meet at a knot just left of the
// crown. Projected seam widths stay legible even on a 32px system cursor.
Color leather(double u,double v,double radius){
    const double rr=u*u+v*v;
    if(rr>=1)return porcelain;
    if(rr>.80)return piping;
    const double z=sqrt(1-rr);
    const double a=.86*u-.51*v,b=.51*u+.86*v;
    const double front=.89*b+.456*z;
    const double rho=hypot(a,front);
    const double longitude=atan2(front,a)+.29;
    const double panel=sin(3*longitude);
    const double seam=rho*abs(panel)/3;
    const double width=clamp(.43/radius,.044,.115);
    const double light=clamp(.68+.46*(.82*z-.37*u-.44*v),.54,1.18);
    Color surface=panel>0?vermilion:walnut;
    if(seam<width*1.42)surface=piping;
    if(seam<width)surface=threadGold;
    if(rho<.145)surface=threadGold;
    if(rho<.073&&radius>7)surface=walnut;
    if(radius>=10&&seam<width*1.79&&fmod(rho*10.,1.)<.21)surface=threadGold;
    const double shine=exp(-21.*((u+.33)*(u+.33)+(v+.45)*(v+.45)));
    return surface.light(light).mix(glint,.60*shine);
}

// A polished white nephrite bead. The shallow cloud engraving is sampled on
// the sphere itself. Its contrast fades below the footprint of a cursor pixel.
constexpr Color jadeLine{78,73,69},jadeShine{255,255,254};
double smooth01(double x){ x=clamp(x,0.,1.);return x*x*(3.-2.*x); }
double sqr(double x){return x*x;}
double bump(double t){return abs(t)>3.?0.:exp(-t*t);}
struct Cloud {
    static constexpr int side=224;
    array<float,side*side> relief{};
    Cloud(){
        // Trace a long, tapering auspicious cloud and two returning curls.
        auto stroke=[&](double x,double y,double weight){
            const double cx=(x+1)*(.5*side)-.5,cy=(y+1)*(.5*side)-.5;
            for(int j=max(0,int(cy)-6); j<=min(side-1,int(cy)+6);j++)
                for(int i=max(0,int(cx)-6); i<=min(side-1,int(cx)+6);i++){
                    auto& h=relief[j*side+i];
                    h=max(h,float(weight*exp(-.32*(sqr(cx-i)+sqr(cy-j)))));
                }
        };
        auto curve=[&](double x,double y,double a,double b,double c,double d,double u,double v,double start,double end){
            for(int i=0;i<=144;i++){
                double t=i/144.,s=1.-t;
                auto at=[&](double p,double q,double r,double z){
                    return s*s*s*p+3*s*s*t*q+3*s*t*t*r+t*t*t*z;};
                stroke(at(x,a,c,u),at(y,b,d,v),s*start+t*end);
            }
        };
        curve(-.97,.06,-.6,.49,-.18,.55,.07,.28,0,1);
        curve(.07,.28,.28,.05,.49,.12,.47,.27,1,1);
        curve(.47,.27,.45,.41,.25,.35,.34,.25,1,.12);
        curve(-.7,.45,-.12,.75,.07,.46,.14,.42,.04,.8);
        curve(.14,.42,.41,.79,.82,.34,.58,.08,.8,1);
        curve(.58,.08,.4,-.13,.11,.07,.12,.13,1,.75);
        curve(.12,.13,.16,-.39,.55,-.5,.65,-.29,.75,.92);
        curve(.65,-.29,.74,-.07,.44,-.03,.49,-.22,.92,.06);
        curve(.66,.38,.79,.25,.91,.01,.78,-.24,.69,0);
    }
    double at(double x,double y) const {
        const double px=clamp((x+1)*side*.5-.5,0.,side-1.001);
        const double py=clamp((y+1)*side*.5-.5,0.,side-1.001);
        const int i=int(px)+int(py)*side;
        const double dx=px-int(px),dy=py-int(py);
        return (1.-dy)*(relief[i]*(1.-dx)+relief[i+1]*dx)+dy*(relief[i+side]*(1.-dx)+relief[i+side+1]*dx);
    }
};
Color pearl(double u,double v,double radius){
    double rr=u*u+v*v;
    if(rr>=1.)return porcelain;
    // A hairline at desktop scale keeps the perimeter visible on white.
    double r=1.-clamp(.88/radius,.004,.192);
    double bright=clamp(.49-.31*u-.41*v,0.,1.);
    if(rr>=r*r)return jadeLine.mix({180,179,174},bright*.65);
    u/=r;v/=r;
    double z=sqrt(max(0.,1.-u*u-v*v));
    double nx=u,ny=v,nz=z;
    double depth=0.;
    if(radius>7.){
        static const Cloud cloud;
        const double relief=.004*smooth01((radius-7.)/13.)*smooth01(z/.43);
        const double e=clamp(.44/radius,.008,.076);
        // Use surface normals for the glint inside the cut, never dark ink.
        nx+=relief*(cloud.at(u+e,v)-cloud.at(u-e,v))/(2*e);
        ny+=relief*(cloud.at(u,v+e)-cloud.at(u,v-e))/(2*e);
        depth=relief*cloud.at(u,v);
        double m=1./sqrt(nx*nx+ny*ny+nz*nz);
        nx*=m;ny*=m;nz*=m;
    }
    double L=clamp(-.495*nx-.697*ny+.517*nz,-1.,1.);
    double diffusion=smooth01((L+.57)/1.48);
    // Milk-white body, broad softbox, warm bounce and a cooler grazing edge.
    double scatter=.095*bump((v-.73)/.23)*bump((u+.07)/.64);
    double rim=pow(1.-z,2.);
    double silk=.005*sin(11.*u+3.*cos(7.*v))+.003*cos(23.*v-4.*sin(6.*u));
    // Small inclusions stay within the stone and disappear at icon scale.
    const double grain=smooth01((radius-9.)/28.);
    silk+=grain*(.008*sin(34.*v+5.*u+sin(27.*u))*cos(18.*u+14.*v)
                +.005*sin(57.*u+23.*v+2.*cos(41.*v))+.006*sin(63.*v+54.*u)*cos(79.*v-21.*u));
    double density=clamp(.08+.54*diffusion+.28*z+scatter+silk-4.8*depth,0.,1.);
    Color body=Color{107,102,98}.mix({255,254,250},density);
    body=body.mix({255,248,228},.40*bump((v-.51)/.48)*bump((u+.41)/.68));
    body=body.mix({249,248,247},.72*rim+.37*bump((z-.36)/.19)*bump((u-.56)/.54));
    const double hx=.82*nx-.572*ny,hy=.572*nx+.82*ny;
    const double broad=bump((hy+.53)/.25)*bump((hx-.04)/.43);
    const double window=bump(pow(abs((hy+.57+.09*hx*hx)/.062),1.42))*bump(pow(abs((hx-.02)/.173),1.4));
    const double side=bump((hy+.68)/.028)*bump((hx-.08)/.145);
    const double bounce=bump((u+.918-.46*v*v)/.027)*bump((v-.04)/.227);
    const double edge=bump((z-.26)/.042)*bump((v-.045)/.281)*smooth01(u*2.);
    const double base=bump((z-.43)/.22)*bump((u+.37)/.49)*smooth01(v*2.);
    body=body.mix({255,252,238},.6*base+.52*edge);
    const double soft=bump((z-.66)/.39)*bump((hy-.58)/.1);
    body=body.mix({165,161,155},.22*soft);
    const double rimLight=bump((z-.57)/.16)*bump((u+.41)/.48)*smooth01(-v*2.);
    body=body.mix(jadeShine,.44*rimLight+.21*bump((z-.88)/.145)*bump((v+.11)/.38));
    return body.mix(jadeShine,clamp(.25*broad+.94*window+.74*side+.64*bounce,0.,1.));
}
// White nephrite, grey-beige bevel, thin ivory rim and a polished ridge.
Color jadeStroke(double x,double y,double d,double scale){
    const double cover=smooth01((.86-d)*scale+.36);
    const double bevel=smooth01((.31-d)*scale*.81);
    const double band=.56+.25*sin(.63*x+.47*y)+.12*cos(.57*y-.41*x);
    Color ice=Color{163,154,139}.mix({255,254,250},band);
    const double satin=bump((d+.37)*2.)*bump((x+y+5.)/6.);
    return porcelain.mix(jadeLine,cover).mix(ice,bevel).mix(jadeShine,.49*satin);
}

uint32_t overlay(uint32_t under,Color rgb,double alpha){
    if(alpha<=0)return under;
    const double back=(under>>24)/255.*(1-alpha),out=alpha+back;
    auto channel=[&](double front,int shift){
        return uint32_t(clamp((front*alpha+((under>>shift)&255)*back)/out+.5,0.,255.))<<shift;
    };
    return (uint32_t(out*255+.5)<<24)|channel(rgb.r,16)|channel(rgb.g,8)|channel(rgb.b,0);
}
uint32_t spherePixel(uint32_t base,Ball ball,double dx,double dy,double scale,Theme theme){
    dx-=ball.x;dy-=ball.y;
    const double outer=ball.r+ball.rim;
    if(dx*dx+dy*dy>(outer+1)*(outer+1))return base;
    const int samples=scale<=1.5?5:(scale<=3?3:2);
    double red=0,green=0,blue=0;
    int covered=0;
    for(int j=0;j<samples;j++)for(int i=0;i<samples;i++){
        const double u=dx+((i+.5)/samples-.5)/scale;
        const double v=dy+((j+.5)/samples-.5)/scale;
        if(u*u+v*v>outer*outer)continue;
        auto c=theme==Theme::Pearl?pearl(u/ball.r,v/ball.r,ball.r*scale)
                                  :leather(u/ball.r,v/ball.r,ball.r*scale);
        red+=c.r;green+=c.g;blue+=c.b;covered++;
    }
    if(!covered)return base;
    return overlay(base,{red/covered,green/covered,blue/covered},double(covered)/(samples*samples));
}

#include "tumbleweed.h"
Pixels prairiePointer(Role id,int n,int frame){
    Pixels pixels(n*n);
    // Keep text carets, crosshairs and directional tips optically sharp.
    // Paint the 'no' slash in front of the stems, all other glyphs behind.
    if(id==No)prairie::paint(pixels,id,n,frame);
    if(id!=Dot){
        Shape s=shape(id,frame);
        const double scale=n/32.;
        for(int y=0;y<n;y++)for(int x=0;x<n;x++){
            double dx=(x-n/2)/scale,dy=(y-n/2)/scale;
            const double d=s.distance(dx,dy);
            if(d>2.2)continue;
            auto& p=pixels[(n-1-y)*n+x];
            const Color dark=id==No?Color{157,58,25}:Color{74,43,19};
            p=overlay(p,{255,247,223},clamp(.5+(1.12-d)*scale,0.,1.));
            p=overlay(p,dark.mix({182,111,45},clamp(.21-.37*d,0.,1.)),clamp(.5-d*scale,0.,1.));
        }
    }
    if(id!=No)prairie::paint(pixels,id,n,frame);
    return pixels;
}

// The black pointer uses the original monochrome silhouette verbatim so that
// upgrading and orphan detection still agree about every cursor and hotspot.
Pixels draw(Role id,int n,int frame,Theme theme){
    if(prairieTheme(theme))return prairiePointer(id,n,frame);
    Shape s=shape(id,frame);
    Pixels px(n*n);
    const double scale=n/32.;
    Ball ball=badge(id);
    if(theme==Theme::Pearl && id==Dot)ball={0,0,7.55,.67};
    double border=(id==Dot?1.85:(id==Text?1.04:1.32));
    auto clamp01=[](double v){return clamp(v,0.,1.);};
    for(int y=0;y<n;y++)for(int x=0;x<n;x++){
        double dx=(x-n/2)/scale,dy=(y-n/2)/scale;
        double d=s.distance(dx,dy);
        int alpha=int(255*clamp01(.5-(d-border)*scale)+.5);
        int value=int(255-249*clamp01(.5-d*scale)+.5);
        uint32_t pixel=alpha?(uint32_t(alpha)<<24)|(value*0x010101):0;
        Color glyph=theme==Theme::Pearl?jadeStroke(dx,dy,d,scale):Color{double(value),double(value),double(value)};
        if(theme==Theme::Pearl && alpha)pixel=overlay(0,glyph,alpha/255.);
        if(theme!=Theme::Legacy){
            // The diagonal of a prohibited target must stay above the ball.
            if(id==No){
                pixel=spherePixel(0,ball,dx,dy,scale,theme);
                pixel=overlay(pixel,glyph,alpha/255.);
            }else pixel=spherePixel(pixel,ball,dx,dy,scale,theme);
        }
        px[(n-1-y)*n+x]=pixel;
    }
    return px;
}
void word(Bytes& b,uint16_t n){b.push_back(uint8_t(n));b.push_back(uint8_t(n>>8));}
void dword(Bytes& b,uint32_t n){word(b,uint16_t(n));word(b,uint16_t(n>>16));}
void tag(Bytes& b,const char* text){b.insert(b.end(),text,text+4);}
void append(Bytes& b,const Bytes& data){b.insert(b.end(),data.begin(),data.end());}
Bytes resource(Role id,int n,int frame,Theme theme){
    auto px=draw(id,n,frame,theme);
    int row=((n+31)/32)*4;
    Bytes b;word(b,WORD(n/2));word(b,WORD(n/2));
    dword(b,40);dword(b,n);dword(b,2*n);word(b,1);word(b,32);
    dword(b,0);dword(b,n*n*4+n*row);for(int i=0;i<4;i++)dword(b,0);
    for(auto color:px)dword(b,color);
    size_t mask=b.size();b.resize(mask+n*row);
    for(int y=0;y<n;y++)for(int x=0;x<n;x++)if(!px[y*n+x])b[mask+y*row+x/8]|=128>>(x%8);
    return b;
}
Bytes ani(Role id,int n,Theme theme){
    Bytes parts;tag(parts,"fram");
    const int count=frameCount(id,theme);
    for(int f=0;f<count;f++){
        Bytes r=resource(id,n,f,theme);
        tag(parts,"icon");dword(parts,uint32_t(18+r.size()));
        word(parts,0);word(parts,2);word(parts,1);word(parts,WORD(n*257));word(parts,0);
        word(parts,WORD(n/2));word(parts,WORD(n/2));dword(parts,uint32_t(r.size()-4));dword(parts,22);
        parts.insert(parts.end(),r.begin()+4,r.end());
    }
    Bytes b;tag(b,"RIFF");dword(b,uint32_t(56+parts.size()));tag(b,"ACON");tag(b,"anih");dword(b,36);
    for(int i:{36,count,count,0,0,0,0,2,1})dword(b,i);
    tag(b,"LIST");dword(b,uint32_t(parts.size()));append(b,parts);return b;
}
HCURSOR make(Role id,int n,Theme theme=Theme::Cuju){
    Bytes b=animated(id,theme)?ani(id,n,theme):resource(id,n,0,theme);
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
int test(bool preview,Theme theme){
    const bool jade=theme==Theme::Pearl;
    const bool black=theme==Theme::Legacy;
    printf("Theme: %s\n",prairieTheme(theme)?"tumbleweed":black?"black":jade?"pearl":"cuju");
    for(int n:{32,48,64,96}){
        int w=n*4,h=n*4,index=0;
        Pixels result(w*h);
        vector<Picture> seen;
        for(Role role:roles){
            HCURSOR cur=make(role,n,theme);
            Picture first=image(cur,0,n);
            if(!cur||!first||first.x!=DWORD(n/2)||first.y!=DWORD(n/2)){
                printf("FAILED role %d size %d error %lu, hotspot %lu %lu\n",role,n,GetLastError(),first.x,first.y);return 2;
            }
            const auto coloured=count_if(first.pixels.begin(),first.pixels.end(),[jade](uint32_t p){
                const auto r=(p>>16)&255,g=(p>>8)&255,b=p&255;
                return (p>>24)>190 && (jade?(r>=150&&r<254&&r>=g&&g>=b&&r>b+3&&r<b+25):r>b+28);
            });
            const auto centre=first.pixels[n/2*n+n/2];
            bool material=coloured>=5;
            if(black){
                const bool grey=all_of(first.pixels.begin(),first.pixels.end(),[](uint32_t p){
                    return ((p>>16)&255)==(p&255) && ((p>>8)&255)==(p&255);
                });
                const bool rim=any_of(first.pixels.begin(),first.pixels.end(),[](uint32_t p){
                    return (p>>24)>190 && (p&255)>190;
                });
                material=grey && rim && (centre&255)<90;
            }
            if(!material || !(centre>>24)){
                printf("Missing material or hotspot for %d at %dpx\n",role,n);return 8;
            }
            if(find(seen.begin(),seen.end(),first)!=seen.end()){
                printf("Duplicate role %d at %dpx\n",role,n);return 9;
            }
            seen.push_back(first);
            if(animated(role,theme)){
                Picture last=first;
                for(int k=1;k<frameCount(role,theme);k++){
                    auto pic=image(cur,k,n);
                    if(!pic||pic==last||pic==first){printf("ANI FAILED %d %d frame %d\n",role,n,k);return 3;}
                    last=move(pic);
                }
            }
            DestroyCursor(cur);
            for(int y=0;y<n;y++)for(int x=0;x<n;x++){
                auto p=first.pixels[y*n+x];
                int bg=(index+index/4)%2?38:239;
                int backdrop=bg*(255-int(p>>24))/255;
                auto ch=[&](int shift){return uint32_t(min(255,int((p>>shift)&255)+backdrop))<<shift;};
                result[((index/4*n+y)*w)+index%4*n+x]=0xff000000u|ch(16)|ch(8)|ch(0);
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
        printf("%dpx 16 roles, exact hotspots and all animation frames passed\n",n);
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
    const Theme theme;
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
            e.replacement=make(id,side,theme);
            if(!e.replacement)return false;
            if(animated(id,theme)){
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
template<class Backend> bool matchesScheme(Backend& os,int side,Theme theme){
    for(Role role:roles){
        HCURSOR live=os.get(role);
        if(!live&&optional(role))continue;
        HCURSOR generated=make(role,side,theme);
        if(!generated||!live){if(generated)DestroyCursor(generated);return false;}
        Picture expected=image(generated,0,side);
        bool same=expected && image(live,0,side)==expected;
        if(same&&animated(role,theme)){
            Picture next=image(generated,1,side);
            same=next && image(live,1,side)==next;
        }
        DestroyCursor(generated);
        if(!same)return false;
    }
    return true;
}
template<class Backend> bool orphaned(Backend& os,int side){
    return matchesScheme(os,side,Theme::Cuju)||matchesScheme(os,side,Theme::Pearl)
        ||matchesScheme(os,side,Theme::Legacy)||matchesScheme(os,side,Theme::Tumbleweed)
        ||matchesScheme(os,side,Theme::DryStill);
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
bool rollbackTest(Theme theme){
    Sandbox os;
    auto original=image(os.get(Dot),0,32);
    if(!original)return false;
    {
        Session<Sandbox> test{os,32,theme};
        if(orphaned(os,32)||!test.prepare()||!test.apply()||!orphaned(os,32))return false;
        if(!matchesScheme(os,32,theme))return false;
        if(image(os.get(Text),0,32)==original)return false;
        os.change(Starting,make(Move,32));
        auto changed=image(os.get(Starting),0,32);
        if(!test.restore()||!(image(os.get(Starting),0,32)==changed))return false;
    }
    os.change(Starting,make(Dot,32));os.fail=Move;
    {
        Session<Sandbox> test{os,32,theme};
        if(!test.prepare()||test.apply())return false;
    }
    for(auto id:roles)if(!(image(os.get(id),0,32)==original))return false;
    os.fail=Role{};
    for(Theme installed:{Theme::Legacy,Theme::Cuju,Theme::Pearl,Theme::Tumbleweed,Theme::DryStill}){
        for(Role id:roles)os.change(id,make(id,32,installed));
        if(!orphaned(os,32))return false;
        os.change(Dot,make(Dot,32,installed==Theme::Cuju?Theme::Pearl:Theme::Cuju));
        if(orphaned(os,32))return false;
    }
    puts("Sandbox: exit, user replacement, partial rollback, legacy/cuju/pearl/tumbleweed detection and mixed-theme rejection passed");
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
int run(DWORD pid,Theme theme){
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
    Session<Desktop> prefs{desktop,side,theme};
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
    // Keep the original no-suffix cuju protocol for existing callers.
    const bool jade=argc>=3&&!wcscmp(argv[argc-1],L"--pearl");
    const bool black=argc>=3&&!wcscmp(argv[argc-1],L"--black");
    const bool weed=argc>=3&&!wcscmp(argv[argc-1],L"--tumbleweed");
    BOOL motion=TRUE;
    if(weed&&!wcscmp(argv[1],L"--owner"))SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION,0,&motion,0);
    const Theme theme=weed?(motion?Theme::Tumbleweed:Theme::DryStill):black?Theme::Legacy:jade?Theme::Pearl:Theme::Cuju;
    if(jade||black||weed)--argc;
    const bool offline=argc==2&&!wcscmp(argv[1],L"--test-offline");
    if(argc==2&&(offline||!wcscmp(argv[1],L"--preview")||!wcscmp(argv[1],L"--test"))){
        int rc=test(!wcscmp(argv[1],L"--preview"),theme);
        if(rc)return rc;
        if(!rollbackTest(theme))return 5;
        if(offline){
            puts("Offline only: skipped live desktop cursor backup and copy checks");
            return 0;
        }
        Desktop os;Session<Desktop> dry{os,cursorSize(),theme};
        if(!dry.prepare()){
            printf("Read-only backup unavailable at %dpx, exact Feimo scheme: %s\n",
                dry.side,orphaned(os,dry.side)?"yes":"no");
            for(auto& e:dry.entries)if(e.role&&!e.replacement&&!optional(e.role)){
                printf("First unprepared role %u, source %d, backup %d\n",
                    unsigned(e.role),int(bool(e.before)),int(e.backup!=nullptr));break;
            }
            return 6;
        }
        for(auto& e:dry.entries)if(e.backup && !(image(os.get(e.role),1,dry.side)==image(e.backup,1,dry.side)))return 7;
        printf("Read-only check: current %dpx cursor copies ready\n",dry.side);return 0;
    }
    int rc=1;
    if(argc==3&&!wcscmp(argv[1],L"--owner")){
        wchar_t* tail=nullptr;DWORD pid=wcstoul(argv[2],&tail,10);
        if(pid&&tail&&!*tail)rc=run(pid,theme);
    }
    if(rc){puts("ERROR");fflush(stdout);}
    return rc;
}
