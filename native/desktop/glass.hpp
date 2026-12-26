#pragma once
// Only the shelf-sized patch is processed. No frames go to disk or to Electron.
struct Glass {
    unsigned generation=0;
    int w=0,h=0;
    vector<DWORD> tint;
    vector<DWORD> rgb;
    bool light=false,clear=false,frosted=false;
    POINT source{},offset{};
    float scale=0;
    void drop(){++generation;w=h=0;source=offset={};vector<DWORD>().swap(tint);vector<DWORD>().swap(rgb);}
    static DWORD mix(DWORD c,DWORD d,int weight){
        unsigned rb=(((c&0xff00ff)*(256-weight)+(d&0xff00ff)*weight)>>8)&0xff00ff;
        unsigned green=(((c&0xff00)*(256-weight)+(d&0xff00)*weight)>>8)&0xff00;
        return rb|green;
    }
    static int lum(DWORD p){return (int((p>>16)&255)*54+int((p>>8)&255)*183+int(p&255)*19)>>8;}
    bool sameStyle(float unit,const Config& cfg)const{
        return unit==scale&&cfg.light==light&&cfg.frosted==frosted&&cfg.clear==clear;
    }
    bool set(vector<DWORD>& pixels,int width,int height,float unit,const Config& cfg,POINT origin={}){
        if(width<2||height<2||pixels.size()!=size_t(width*height))return false;
        source=origin;
        if(width==w&&height==h&&sameStyle(unit,cfg)&&pixels==rgb){
            if(!offset.x&&!offset.y)return false;
            offset={};++generation;return true;
        }
        offset={};w=width;h=height;
        pixels.swap(rgb);
        retint(unit,cfg);
        return true;
    }
    // A new size/position needs a new asynchronous capture. Until it arrives,
    // keep the overlap in screen coordinates and extend only its edge pixels.
    // Never reuse a patch on an unrelated screen or sample our own window.
    bool retain(POINT origin,int width,int height,float unit,const Config& cfg){
        const unsigned before=generation;
        const POINT shift={origin.x-source.x,origin.y-source.y};
        if(w&&(shift.x>=w||shift.y>=h||shift.x+width<=0||shift.y+height<=0))drop();
        if(w&&(offset.x!=shift.x||offset.y!=shift.y)){offset=shift;++generation;}
        if(!sameStyle(unit,cfg))retint(unit,cfg);
        return generation!=before;
    }
    void retint(float unit,const Config& cfg){
        light=cfg.light;clear=cfg.clear;frosted=cfg.frosted;scale=unit;
        ++generation;
        if(rgb.empty())return;
        tint.resize(rgb.size());
        vector<DWORD> temp(rgb.size());
        const int r=std::max(2,int((frosted?10.f:3.1f)*unit));
        // Constant-time sliding box filter in each dimension.
        auto blur=[r](const DWORD* src,DWORD* dst,int stride,int length,int step,int lines){
            for(int n=0;n<lines;n++){
                const auto* s=src+n*step;
                auto* d=dst+n*step;
                int red=0,green=0,blue=0;
                const auto sum=[&](int x,int sign){
                    DWORD c=s[std::clamp(x,0,length-1)*stride];
                    red+=int(c>>16&255)*sign;green+=int(c>>8&255)*sign;blue+=int(c&255)*sign;
                };
                for(int j=-r;j<=r;j++)sum(j,1);
                for(int i=0;i<length;i++){
                    const int k=2*r+1;
                    d[i*stride]=DWORD((red/k)<<16|(green/k)<<8|blue/k);
                    sum(i-r,-1);sum(i+r+1,1);
                }
            }
        };
        blur(rgb.data(),temp.data(),1,w,w,h);
        blur(temp.data(),tint.data(),w,h,1,w);
        if(frosted){
            blur(tint.data(),temp.data(),1,w,w,h);
            blur(temp.data(),tint.data(),w,h,1,w);
        }
        for(auto& c:tint){
            const int y=lum(c);
            auto sat=[y](int ch){int v=ch&255;return std::clamp(v+(v-y)/5,0,255);};
            c=DWORD(sat(c>>16)<<16|sat(c>>8)<<8|sat(c));
            c=mix(c,clear?0xf4f6ff:light?0xfcfbff:0x141727,clear?(frosted?46:22):light?(frosted?143:98):(frosted?165:122));
        }
    }
    DWORD color(int x,int y)const{
        if(tint.empty())return light?0xe1e7f5:clear?0x585d7d:0x252938;
        return tint[std::clamp(y+int(offset.y),0,h-1)*w+std::clamp(x+int(offset.x),0,w-1)];
    }
    int tone(float x,float y,float width,float height)const{
        int sum=0;
        for(int row=-2;row<=2;++row)for(int col=-5;col<=5;++col)
            sum+=lum(color(int(x+col*width/11),int(y+row*height/5)));
        return (sum+27)/55;
    }
    // Advance on completed backdrop samples only. Neither the hover animation
    // nor repeated paints of the previous sample count as additional evidence.
    struct Contrast {
        bool ready=false,pale=false;
        unsigned votes=0;
        ULONGLONG since=0,last=0;
        bool observe(int value,ULONGLONG now){
            if(!ready){ready=true;pale=value>=130;return true;}
            if(pale?value>114:value<146){votes=0;return false;}
            if(!votes||now-last>600){votes=0;since=now;}
            last=now;
            if(++votes<3||now-since<300)return false;
            pale=!pale;votes=0;
            return true;
        }
    };
    bool pale(float x,float y)const{
        return (lum(color(int(x),int(y)))+lum(color(int(x-12),int(y)))+lum(color(int(x+12),int(y))))>3*130;
    }
    // Signed distance from the capsule wall gives coverage, a rounded lens
    // normal and a narrow travelling specular band with a cool lower glint.
    void lens(DWORD* out,int width,int height,RectF box,float unit,bool label=false,bool shadow=true)const{
        const float r=box.Height*.5f,cy=box.Y+r;
        const float left=box.X+r,right=std::max(left,box.GetRight()-r);
        const float edge=r*(label?.71f:.64f),pad=unit*12;
        const int top=std::max(0,int(box.Y-pad)),bottom=std::min(height,int(box.GetBottom()+pad*1.3f));
        const int start=std::max(0,int(box.X-pad)),end=std::min(width,int(box.GetRight()+pad));
        for(int y=top;y<bottom;y++){
            float dy=y+.5f-cy;
            for(int x=start;x<end;x++){
                float dx=x+.5f-std::clamp(x+.5f,left,right);
                float len=std::sqrt(dx*dx+dy*dy),d=r-len;
                if(d < -pad)continue;
                DWORD& target=out[y*width+x];
                if(d<-.5f){
                    if(!shadow)continue;
                    float q=(-d-.9f*unit*dy/r)/(4.9f*unit);
                    const DWORD a=DWORD(59.f*std::exp(-.61f*q*q));
                    if(a>(target>>24))target=a<<24;
                    continue;
                }
                const float nx=dx/std::max(.1f,len),ny=dy/std::max(.1f,len);
                float t=std::clamp(1.f-d/edge,0.f,1.f);
                float bend=t*t*t*(frosted?.18f:.56f)*r;
                int sx=int(x+.5f-bend*nx),sy=int(y+.5f-bend*ny);
                DWORD c=color(sx,sy);
                if(t>.23f&&!frosted){
                    int sep=int(t*unit*1.65f+.5f);
                    c=(color(sx-sep,sy)&0xff0000)|(c&0xff00)|(color(sx+sep,sy)&255);
                }
                if(d<edge){
                    const float glow=std::clamp(.51f-.36f*ny-.22f*nx,.06f,1.f);
                    int spec=int(56*t*t*glow+std::clamp(1.08f*unit-d,0.f,1.f)*(78+128*glow));
                    c=mix(c,0xffffff,std::min(238,spec));
                }
                if(label)c=mix(c,0xffffff,16);
                const int a=int(std::clamp(d+.5f,0.f,1.f)*(tint.empty()?170.f:label?245.f:frosted?247.f:231.f));
                target=(DWORD(a)<<24)|mix(0,c,a+(a>127));
            }
        }
    }
};
