#pragma once
struct Frame {
    int w=0,h=0;
    vector<DWORD> lower,upper;
    void open(const Panel& panel){
        w=panel.w;h=panel.h;
        lower.resize(size_t(w)*h);upper.resize(size_t(w)*h);
    }
    static void round(Graphics& g,Box b,float radius,Color tint,Color rim=Color(0,0,0,0)){
        GraphicsPath p;
        const float d=std::min({radius*2,b.w,b.h});
        p.AddArc(b.x,b.y,d,d,180,90);p.AddArc(b.x+b.w-d,b.y,d,d,270,90);
        p.AddArc(b.x+b.w-d,b.y+b.h-d,d,d,0,90);p.AddArc(b.x,b.y+b.h-d,d,d,90,90);
        p.CloseFigure();
        SolidBrush brush(tint);g.FillPath(&brush,&p);
        if(rim.GetAlpha()){Pen edge(rim,1.f);g.DrawPath(&edge,&p);}
    }
    static void label(Graphics& g,const wstring& value,Box box,float height,Color color,
                      StringAlignment align=StringAlignmentCenter){
        FontFamily family(L"HarmonyOS Sans SC");
        Font font(family.GetLastStatus()==Ok?L"HarmonyOS Sans SC":L"Microsoft YaHei UI",
            std::max(7.f,height),FontStyleRegular,UnitPixel);
        StringFormat format;
        format.SetFormatFlags(StringFormatFlagsNoWrap);format.SetTrimming(StringTrimmingEllipsisCharacter);
        format.SetAlignment(align);format.SetLineAlignment(StringAlignmentCenter);
        SolidBrush brush(color);
        g.DrawString(value.c_str(),-1,&font,RectF(box.x,box.y,box.w,box.h),&format,&brush);
    }
    static void badge(Graphics& g,Task& task,Box b,float opacity){
        if(!task.art||opacity<.02f)return;
        float radius=b.w*.268f;
        for(float d:{3.f,1.5f,0.f}){
            round(g,{b.x-d,b.y+1.5f-d,b.w+2*d,b.h+2*d},radius+d,Color(BYTE(13*opacity),5,11,24));
        }
        round(g,b,radius,Color(BYTE(244*opacity),254,254,255),Color(BYTE(118*opacity),255,255,255));
        ColorMatrix matrix{};
        for(int i=0;i<5;i++)matrix.m[i][i]=1;
        matrix.m[3][3]=opacity;
        ImageAttributes attrs;
        attrs.SetColorMatrix(&matrix);
        attrs.SetWrapMode(WrapModeTileFlipXY);
        const auto inner=b.scale(.84f);
        g.DrawImage(task.art.get(),RectF(inner.x,inner.y,inner.w,inner.h),0.f,0.f,
            float(task.art->GetWidth()),float(task.art->GetHeight()),UnitPixel,&attrs);
    }
    static void shadow(Graphics& g,const Pose& p,float u){
        const auto b=p.box;
        const float r=std::min(b.w,b.h)*.060f;
        const float k=p.tilt*(p.eye-b.y),j=p.tilt*(b.y+b.h-p.eye);
        for(int n=10;n>=0;--n){
            const float d=n*1.15f*u,dy=3.7f*u;
            const float l=b.x-d,t=b.y-d+dy,right=b.x+b.w+d,bottom=b.y+b.h+d+dy,rad=r+d;
            GraphicsPath edge;
            edge.AddBezier(l,t+rad,l,t+.44f*rad,l+.44f*rad,t,l+rad,t);
            edge.AddBezier(right-rad,t+k,right-.44f*rad,t+k,right,t+k+.44f*rad,right,t+k+rad);
            edge.AddBezier(right,bottom-j-rad,right,bottom-j-.44f*rad,right-.44f*rad,bottom-j,right-rad,bottom-j);
            edge.AddBezier(l+rad,bottom,l+.44f*rad,bottom,l,bottom-.44f*rad,l,bottom-rad);
            edge.CloseFigure();
            SolidBrush brush(Color(BYTE((11-n)*p.alpha*1.08f),10,13,26));
            g.FillPath(&brush,&edge);
        }
    }
    void paint(const vector<unique_ptr<Task>>& tasks,float unit){
        Bitmap back(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(lower.data()));
        Bitmap badges(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(upper.data()));
        Graphics bg(&back),fg(&badges);
        bg.Clear(Color(0,0,0,0));fg.Clear(Color(0,0,0,0));
        bg.SetSmoothingMode(SmoothingModeAntiAlias);fg.SetSmoothingMode(SmoothingModeAntiAlias);
        fg.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
        fg.SetPixelOffsetMode(PixelOffsetModeHalf);
        fg.SetInterpolationMode(InterpolationModeHighQualityBicubic);
        for(auto& entry:tasks){
            auto& task=*entry;
            const Pose p=task.pose;
            if(p.alpha<.01f)continue;
            shadow(bg,p,unit);
            if(!task.preview.image){
                auto b=p.box;
                bool live=task.preview.thumb!=nullptr;
                const BYTE a=BYTE(255*sat(p.alpha));
                bg.SetCompositingMode(CompositingModeSourceCopy);
                round(bg,b,b.h*.06f,Color(live?2:a,33,41,61));
                bg.SetCompositingMode(CompositingModeSourceOver);
                if(!live){
                    const float s=std::min(b.w*.4f,b.h*.42f);
                    badge(fg,task,{b.cx()-s*.5f,b.cy()-s*.72f,s,s},p.alpha);
                }
                const float band=std::min(b.h*.3f,25*unit);
                Box text{b.x+unit*3,b.y+b.h-band-3*unit,b.w-6*unit,band};
                if(live)round(fg,text,band*.22f,Color(BYTE(a*.75f),20,25,37));
                if(text.w>9&&text.h>8)
                    label(fg,task.caption,text,std::min(11.f*unit,band*.55f),Color(a,250,250,255));
            }
            if(task.preview.thumb||task.preview.image)badge(fg,task,p.badge(unit),p.alpha);
            if(task.members.size()>1&&p.box.w>70*unit){
                auto text=std::to_wstring(task.member+1)+L" / "+std::to_wstring(task.members.size());
                float width=std::min(p.box.w-8*unit,(15.f+5.4f*text.size())*unit);
                Box pill{p.box.x+p.box.w-width-6*unit,p.box.y+p.tilt*(p.eye-p.box.y)+5*unit,width,18*unit};
                round(fg,pill,9*unit,Color(BYTE(186*p.alpha),20,24,33));
                label(fg,text,pill,10*unit,Color(BYTE(255*p.alpha),252,252,255));
            }
        }
    }

    static DWORD mix(DWORD a,DWORD b,unsigned t){
        unsigned x=256-t;
        return ((((a&0xff00ff)*x+(b&0xff00ff)*t)>>8)&0xff00ff)|
               (((((a>>8)&0xff00ff)*x+((b>>8)&0xff00ff)*t))&0xff00ff00);
    }
    static void project(DWORD* pixels,int w,int h,const live::Image& img,const Pose& p){
        const auto b=p.box;
        const float peak=1/(1-p.tilt);
        if(b.w<2||b.h<2)return;
        const int x0=std::max(0,int(b.x)),right=std::min(w,int(b.x+b.w+1));
        const float radius=.06f*std::min(b.w,b.h);
        for(int x=x0;x<right;x++){
            float t=sat((x+.5f-b.x)/b.w),k=1-p.tilt*t;
            float sx=std::clamp(img.w*t/(peak-(peak-1)*t)-.5f,0.f,img.w-1.001f);
            int u=int(sx);unsigned tx=unsigned((sx-u)*256);
            float top=p.eye+(b.y-p.eye)*k,bottom=top+b.h*k;
            float dx=std::max(0.f,radius-std::min(x+.5f-b.x,b.x+b.w-x-.5f));
            float cut=radius-std::sqrt(std::max(0.f,radius*radius-dx*dx));
            float bound=top+cut,end=bottom-cut;
            float side=sat(std::min(x+1-b.x,b.x+b.w-x));
            int y0=std::max(0,int(bound)),last=std::min(h,int(end+1));
            for(int y=y0;y<last;y++){
                float sy=std::clamp((y+.5f-top)*img.h/(bottom-top)-.5f,0.f,img.h-1.001f);
                int v=int(sy);unsigned ty=unsigned((sy-v)*256);
                const DWORD* s=img.data.data()+size_t(v)*img.w+u;
                DWORD c=mix(mix(s[0],s[1],tx),mix(s[img.w],s[img.w+1],tx),ty);
                auto& target=pixels[y*w+x];
                auto alpha=unsigned(256*sat(p.alpha)*side*sat(std::min(y+1-bound,end-y)));
                target=mix(target,c,alpha);
            }
        }
    }
    vector<DWORD> temp;
    void soften(DWORD* out,const Layout& view){
        if(!view.fades())return;
        // Progressive two-axis low-pass near the ends. Central rows are copied
        // 1:1, with no blur or additional scaling.
        temp.resize(size_t(w)*h);
        for(int y=0;y<h;y++){
            int r=int(std::round(view.sigma(y+.5f)*view.panel.unit*1.32f));
            auto* row=out+y*w;auto* dst=temp.data()+y*w;
            if(r<1){std::copy_n(row,w,dst);continue;}
            unsigned long long sum=0;
            auto lanes=[](DWORD c){return (c&255ull)|((c&0xff00ull)<<8)|((c&0xff0000ull)<<16)|((c&0xff000000ull)<<24);};
            unsigned count=2*r+1;
            for(int i=0;i<r&&i<w;i++)sum+=lanes(row[i]);
            for(int x=0;x<w;x++){
                if(x+r<w)sum+=lanes(row[x+r]);
                if(x>r)sum-=lanes(row[x-r-1]);
                dst[x]=DWORD((sum&65535)/count|((((sum>>16)&65535)/count)<<8)|
                    ((((sum>>32)&65535)/count)<<16)|(((sum>>48)/count)<<24));
            }
        }
        for(int y=0;y<h;y++){
            int radius=int(std::round(view.sigma(y+.5f)*view.panel.unit*1.32f));
            if(!radius)continue;
            float opacity=view.opacity(y+.5f);
            const int j0=std::max(0,y-radius),j1=std::min(h-1,y+radius);
            float scale=opacity/(2*radius+1);
            for(int x=0;x<w;x++){
                unsigned rb=0,ag=0;
                for(int j=j0;j<=j1;j++){
                    DWORD c=temp[j*w+x];rb+=c&0xff00ff;ag+=(c>>8)&0xff00ff;
                }
                out[y*w+x]=DWORD((rb&65535)*scale)|(DWORD((ag&65535)*scale)<<8)|
                    (DWORD((rb>>16)*scale)<<16)|(DWORD((ag>>16)*scale)<<24);
            }
        }
    }
    void compose(live::Canvas& canvas,const vector<unique_ptr<Task>>& tasks,const Layout& view){
        const float unit=view.panel.unit;
        paint(tasks,unit);
        auto* pixels=canvas.output.pixels;
        if(tasks.empty()){
            Bitmap image(w,h,w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(pixels));
            Graphics g(&image);
            g.SetSmoothingMode(SmoothingModeAntiAlias);
            g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
            g.Clear(Color(0,0,0,0));
            const auto b=restoreButton(view.panel);
            round(g,b,b.h*.5f,Color(242,251,252,254));
            label(g,L"重新显示程序",b,14*unit,Color(255,27,36,45));
            return;
        }
        std::copy(lower.begin(),lower.end(),pixels);
        for(auto& task:tasks){
            const auto& p=task->pose;
            if(p.alpha>.004f&&task->preview.image)project(pixels,w,h,*task->preview.image,p);
        }
        for(int i=0;i<w*h;i++){
            DWORD c=upper[i];if(c>>24)pixels[i]=c+mix(pixels[i],0,(c>>24)+1);
        }
        soften(pixels,view);
    }

};
