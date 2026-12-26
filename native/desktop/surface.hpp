#pragma once
// Scratch surface is retained for a visible session, then released on hide.
struct Surface {
    HDC dc=nullptr;
    HBITMAP dib=nullptr;
    HGDIOBJ old=nullptr;
    DWORD* pixels=nullptr;
    int w=0,h=0;
    void reset(){
        if(dc&&old)SelectObject(dc,old);
        if(dib)DeleteObject(dib);
        if(dc)DeleteDC(dc);
        old=nullptr;dib=nullptr;dc=nullptr;pixels=nullptr;w=h=0;
    }
    ~Surface(){reset();}
    bool resize(int width,int height){
        if(width==w&&height==h&&pixels)return true;
        reset();
        if(width<1||height<1)return false;
        dc=CreateCompatibleDC(nullptr);
        if(!dc)return false;
        auto info=Icon::dibInfo(width,height);
        void* bits=nullptr;
        dib=CreateDIBSection(dc,&info,DIB_RGB_COLORS,&bits,nullptr,0);
        if(!dib||!bits){reset();return false;}
        old=SelectObject(dc,dib);
        w=width;h=height;
        pixels=static_cast<DWORD*>(bits);
        return true;
    }
};
struct Panel {
    float left=0,right=0;
    wstring key,label;
    float center()const{return (left+right)*.5f;}
};
struct LabelStyle {
    static float measure(Graphics& g,const wstring& value,float size){
        Font font(L"Microsoft YaHei UI",size,FontStyleRegular,UnitPixel);
        RectF box;
        g.MeasureString(value.c_str(),-1,&font,PointF(0,0),&box);
        return box.Width;
    }
};
