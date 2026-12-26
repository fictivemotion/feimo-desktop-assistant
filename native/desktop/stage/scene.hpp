#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <vector>

namespace scene {
inline float sat(float n){return std::clamp(n,0.f,1.f);}
inline float smooth(float n){n=sat(n);return n*n*(3-2*n);}
inline float ease(float n){float t=1-sat(n);return 1-t*t*t;}
inline int wrap(int n,int count){return count?(n%count+count)%count:0;}
struct Box {
    float x=0,y=0,w=0,h=0;
    float cx()const{return x+w*.5f;}
    float cy()const{return y+h*.5f;}
    bool hit(float px,float py)const{return px>=x&&px<=x+w&&py>=y&&py<=y+h;}
    Box scale(float s)const{return {cx()-w*s*.5f,cy()-h*s*.5f,w*s,h*s};}
    Box fit(float aspect)const{
        float width=std::min(w,h*aspect),height=width/aspect;
        return {cx()-width*.5f,cy()-height*.5f,width,height};
    }
};
struct Panel {
    int x=0,y=0,w=1,h=1,slots=1;
    float unit=1;
};
inline Box restoreButton(const Panel& panel){
    const float w=std::min(panel.w*.92f,168*panel.unit),h=std::min(panel.h*.90f,42*panel.unit);
    return {(panel.w-w)*.5f,panel.h-h-8*panel.unit,w,h};
}
constexpr float stepDip=158,widthDip=262;
inline constexpr int maxSlots=3;
inline constexpr float scrollSpeed=6.283185307f/.42f;
inline Panel place(int left,int top,int right,int bottom,int x,int y,float dpi,int count){
    const int width=std::max(1,right-left),height=std::max(1,bottom-top);
    const int inset=std::min({int(7*dpi),(width-1)/2,(height-1)/2});
    const int availableW=width-2*inset;
    const int lower=std::clamp(y-inset,top+inset+1,bottom-inset);
    const int availableH=lower-top-inset;
    // A compact screen can scale down the entire trio, but should not present
    // two equally blurred items with no central target. Fall back to one there.
    const float normal=std::min(dpi,availableW/widthDip);
    const int cap=availableH>=normal*300?maxSlots:1;
    const int slots=std::clamp(count,1,cap);
    const float u=std::min(normal,availableH/(slots*stepDip+22));
    const int w=std::max(1,int(widthDip*u));
    const int h=std::min(availableH,std::max(1,int(std::round((slots*stepDip+22)*u))));
    const int px=std::clamp(x-w/2,left+inset,right-inset-w);
    return {px,lower-h,w,h,slots,u};
}
inline Panel withCount(Panel full,int count){
    int slots=std::clamp(count,1,full.slots);
    const int desired=std::max(1,int(std::round((slots*stepDip+22)*full.unit)));
    const int h=std::min(full.h,desired);
    return {full.x,full.y+full.h-h,full.w,h,slots,full.unit};
}
struct Spring {
    float at=0,velocity=0;
    bool step(float end,float dt,float speed,bool motion){
        if(!motion){at=end;velocity=0;return false;}
        // Analytic oscillator with ~0.86 damping, stable across mixed refresh rates.
        const float a=speed*.86f,b=speed*std::sqrt(1-.86f*.86f),t=std::clamp(dt,0.f,.05f),r=std::exp(-a*t);
        const float d=at-end,f=(velocity+a*d)/b,c=std::cos(b*t),s=std::sin(b*t);
        at=end+r*(d*c+f*s);
        velocity=r*((b*f-a*d)*c-(b*d+a*f)*s);
        if(std::abs(at-end)<.00125f&&std::abs(velocity)<.00625f){at=end;velocity=0;return false;}
        return true;
    }
};
struct Wheel {
    int v=0,h=0;
    int feed(int delta,bool horizontal){
        auto& axis=horizontal?h:v;
        axis+=delta;
        int whole=axis/120;
        axis-=120*whole;
        return horizontal?whole:-whole;
    }
};
struct Pose {
    Box box;
    float tilt=0,alpha=0,eye=0;
    Box badge(float u)const{
        const float side=33*u;
        return {box.x-side*.34f,box.y+box.h-side*.60f,side,side};
    }
    bool hit(float x,float y,float u)const{
        if(alpha<.07f)return false;
        if(badge(u).hit(x,y))return true;
        if(box.w<1||x<box.x||x>=box.x+box.w)return false;
        const float k=1-tilt*(x-box.x)/box.w;
        return y>=eye+(box.y-eye)*k&&y<=eye+(box.y+box.h-eye)*k;
    }
};
constexpr std::array<float,5> sigmas{0.f,.75f,1.9f,3.75f,7.f};
struct Layout {
    Panel panel;
    int count;
    bool cyclic()const{return count>panel.slots||count>=maxSlots;}
    bool fades()const{return panel.slots==maxSlots&&count>=maxSlots;}
    float distance(int index,float offset)const{
        if(!cyclic())return index-(count-1)*.5f;
        const float mid=offset+((panel.slots%2)?0.f:.5f);
        return std::remainder(index-mid,float(count));
    }
    float step()const{return panel.unit*stepDip;}
    float center(int index,float offset)const{return panel.h*.5f+distance(index,offset)*step();}
    bool within(int index,float offset)const{
        if(!cyclic())return true;
        int nearest=wrap(int(std::floor(offset+.5f)),count);
        int delta=wrap(index-nearest,count);
        return delta==0||(panel.slots==maxSlots&&(delta==1||delta==count-1));
    }
    float edge(float y)const{
        if(!fades())return 0;
        return sat((std::abs(y-panel.h*.5f)/step()-.285f)/1.16f);
    }
    float opacity(float y)const{
        const float t=smooth((edge(y)-.42f)/.58f);
        return 1-t*t*(2-t);
    }
    float sigma(float y)const{return sigmas.back()*std::pow(smooth((edge(y)-.12f)/.84f),1.35f);}
    float mask(int level,float y)const{
        const float blur=sigma(y),key=sigmas[level];
        const float prev=level?sigmas[level-1]:-1;
        const float next=level+1<int(sigmas.size())?sigmas[level+1]:key+1;
        const float weight=blur<key?(blur-prev)/(key-prev):(next-blur)/(next-key);
        return sat(weight)*opacity(y);
    }
    Pose pose(int index,float offset,float aspect,float hover,float shown=1)const{
        const float u=panel.unit;
        const float y=center(index,offset),d=distance(index,offset);
        const float z=1-.028f*std::min(2.f,std::abs(d));
        Box b=Box{panel.w*.5f-101*u,y-67*u,202*u,126*u}.fit(std::clamp(aspect,.35f,4.f));
        b=b.scale((.82f+.18f*shown)*(z+.085f*hover));
        b.y+=u*(1-shown)*62.f;
        const float tilt=(.132f*(1-.88f*hover)+.17f*(1-shown));
        const float crossover=cyclic()?smooth((std::abs(d)-(panel.slots==1?.23f:1.20f))/.30f):0;
        return {b,tilt,shown*(1-crossover),b.cy()+std::clamp((panel.h*.5f-b.cy())*.26f,-b.h*.50f,b.h*.50f)};
    }
    float reveal(int index,float offset,float elapsed)const{
        const float slot=std::clamp((panel.slots-1)*.5f-distance(index,offset),0.f,float(panel.slots-1));
        return ease((elapsed-32*slot)/380);
    }
};
}
