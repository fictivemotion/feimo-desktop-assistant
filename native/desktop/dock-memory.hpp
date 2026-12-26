#pragma once

// Draw on the Dock's own transparent surface. The message cannot take focus,
// cover a hit target or create an additional always-on-top window.
struct MemoryFeedback {
    int phase=0;
    wstring title,detail;
    ULONGLONG since=0;
    bool motion=true;
    int bubbleTone=-1;
    static constexpr ULONGLONG lifetime=5000;
    bool busy()const{return phase==1;}
    bool result()const{return phase==2||phase==3;}
    bool fading(ULONGLONG now)const{
        return motion&&result()&&(now-since<220||now-since>=lifetime-210);
    }
    static bool animations(){
        BOOL enabled=TRUE;
        return !SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION,0,&enabled,0)||enabled;
    }

    // Two tapered, counterweighted strokes and a glint rotate around the
    // actual avatar. The normal and headphone strips both keep playing.
    void orbit(Graphics& g,RectF box,bool light,ULONGLONG now)const{
        const float edge=box.Width;
        const float cx=box.X+edge*.5f,cy=box.Y+edge*.5f;
        const float radius=edge*.447f;
        const float t=motion?float((now-since)%1350)/1350.f:.22f;
        const float angle=t*360.f-90.f;
        const float sweep=105.f+29.f*std::sin(t*6.2831853f);
        const float stroke=std::max(1.f,edge*.049f);
        const RectF ring(cx-radius,cy-radius,2*radius,2*radius);
        Pen track(light?Color(48,37,77,166):Color(65,207,230,255),stroke);
        g.DrawEllipse(&track,ring);
        for(int side=0;side<2;++side){
            const float a=angle+side*180.f;
            const float len=side?157.f-sweep*.56f:sweep;
            const Color tone=side?(light?Color(255,0,159,163):Color(255,96,254,225))
                                 :(light?Color(255,87,79,222):Color(255,152,176,255));
            Pen arc(tone,stroke);
            arc.SetLineCap(LineCapRound,LineCapRound,DashCapRound);
            g.DrawArc(&arc,ring,a-len,len);
            const float d=.078f*edge,rad=a*.0174532925f;
            SolidBrush dot(Color(251,243,255,255));
            g.FillEllipse(&dot,cx+radius*std::cos(rad)-d*.5f,cy+radius*std::sin(rad)-d*.5f,d,d);
        }
    }

    void bubble(Graphics& g,DWORD* pixels,int w,int h,const Glass& glass,float x,float top,float unit,ULONGLONG now){
        if(!result()||now-since>=lifetime)return;
        const bool ok=phase==2;
        const auto smooth=[](float v){v=std::clamp(v,0.f,1.f);return v*v*(3.f-2.f*v);};
        const float enter=motion?smooth(float(now-since)/210.f):1.f;
        const float exit=motion?1.f-smooth(float(lifetime-(now-since))/200.f):0.f;
        const float opacity=enter*(1.f-exit);
        if(opacity<=0)return;
        const float font=14.f*unit,sub=12.f*unit;
        const float measure=std::max(LabelStyle::measure(g,title,font)*1.10f,LabelStyle::measure(g,detail,sub));
        const float bw=std::min(w-6*unit,std::clamp(measure+73*unit,176*unit,282*unit)),bh=58*unit;
        if(bw<bh)return;
        const float bx=std::round(std::clamp(x-bw*.5f,2*unit,w-bw-2*unit));
        const float by=std::round(std::max(1.f,top-bh-(11.f+5.f*enter+5.f*exit)*unit));
        const RectF box(bx,by,bw,bh);
        const float cy=by+bh*.5f,cx=bx+30*unit;
        // A result is one material, including while it eases in, follows
        // the magnified avatar, or passes over a contrasting window edge.
        if(bubbleTone<0)bubbleTone=glass.tone(bx+bw*.5f,cy,bw*.85f,bh*.74f);
        const bool pale=bubbleTone>=130;
        g.Flush(FlushIntentionSync);
        // The lower part of this rectangle also contains the shelf rim and
        // its shadow. Fade between the actual before/after pixels, never
        // between an empty rectangle and the combined Dock + bubble.
        const int left=std::max(0,int(bx)-2),right=std::min(w,int(box.GetRight())+2);
        const int first=std::max(0,int(by)-2),last=std::min(h,int(box.GetBottom()+10*unit)+2);
        vector<DWORD> under;
        if(opacity<1){
            under.resize((right-left)*(last-first));
            for(int j=first;j<last;++j)
                std::copy_n(pixels+j*w+left,right-left,under.data()+(j-first)*(right-left));
        }
        glass.lens(pixels,w,h,box,unit,true,false);
        // Keep the text readable when the lens straddles high-contrast windows.
        SolidBrush tint(pale?Color(173,248,252,255):Color(168,24,30,47));
        rounded(g,box,box.Height*.5f,&tint);
        const Color accent=ok?(pale?Color(255,0,132,117):Color(255,91,238,201))
                             :(pale?Color(255,170,86,18):Color(255,255,198,110));
        const float badge=16.f*unit;
        SolidBrush badgeBase(Color(pale?32:43,accent.GetR(),accent.GetG(),accent.GetB()));
        g.FillEllipse(&badgeBase,cx-badge,cy-badge,2*badge,2*badge);
        const float u=unit*(.8f+.2f*enter);
        Pen mark(accent,2.5f*u);mark.SetLineCap(LineCapRound,LineCapRound,DashCapRound);mark.SetLineJoin(LineJoinRound);
        if(ok){
            PointF pts[]={{cx-6*u,cy},{cx-1.7f*u,cy+4.2f*u},{cx+6.5f*u,cy-4.6f*u}};
            g.DrawLines(&mark,pts,3);
        }else{
            g.DrawLine(&mark,cx,cy-6*u,cx,cy+u);
            SolidBrush dot(accent);g.FillEllipse(&dot,cx-1.5f*u,cy+4*u,3*u,3*u);
        }
        const auto line=[&](const wstring& value,float y,float size,int style,Color ink){
            Font preferred(L"HarmonyOS Sans SC",size,style,UnitPixel);
            Font fallback(L"Microsoft YaHei UI",size,style,UnitPixel);
            StringFormat fmt;fmt.SetFormatFlags(StringFormatFlagsNoWrap);
            fmt.SetTrimming(StringTrimmingEllipsisCharacter);fmt.SetLineAlignment(StringAlignmentCenter);
            SolidBrush fg(ink);
            g.DrawString(value.c_str(),-1,preferred.GetLastStatus()==Ok?&preferred:&fallback,
                         RectF(bx+54*unit,by+y*unit,bw-65*unit,22*unit),&fmt,&fg);
        };
        line(title,8,font,FontStyleBold,pale?Color(255,24,33,48):Color(255,249,251,255));
        line(detail,28,sub,FontStyleRegular,pale?Color(255,59,76,95):Color(255,213,225,241));
        const float pointer=std::clamp(x,bx+bh*.44f,bx+bw-bh*.44f);
        SolidBrush dot(pale?Color(234,244,249,255):Color(230,45,54,75));
        g.FillEllipse(&dot,pointer-2.7f*unit,box.GetBottom()+3.2f*unit,5.4f*unit,5.4f*unit);
        if(opacity>=1)return;
        g.Flush(FlushIntentionSync);
        const int alpha=int(std::round(opacity*256.f));
        for(int j=first;j<last;++j){
            for(int i=left;i<right;++i){
                DWORD& c=pixels[j*w+i];
                const DWORD base=under[(j-first)*(right-left)+i-left];
                const DWORD a=((base>>24)*(256-alpha)+(c>>24)*alpha)>>8;
                c=(a<<24)|Glass::mix(base,c,alpha);
            }
        }
    }
};
