#pragma once
// Test-only artwork, painted from scratch. There is no desktop or window capture.
namespace fixture {
using namespace Gdiplus;
const Color accent[]={Color(55,141,247),Color(227,95,158),Color(250,174,42),Color(50,54,63),Color(26,130,245),Color(26,174,163)};
HICON icon(int i){
    Bitmap image(72,72,PixelFormat32bppARGB);
    Graphics g(&image);
    g.SetSmoothingMode(SmoothingModeAntiAlias);
    Frame::round(g,{0,0,72,72},16,accent[i]);
    if(i==2){
        Frame::round(g,{0,18,72,54},7,Color(255,255,255));
        for(float y:{32.f,46.f,60.f})Frame::round(g,{11,y,49,4},2,Color(166,171,185));
    }else if(i==3){
        Frame::label(g,L">_",{0,0,72,72},43,Color(255,255,255));
    }else if(i==4){
        Frame::round(g,{10,17,52,39},7,Color(255,255,255));
        Pen pen(accent[i],3);
        g.DrawLine(&pen,10,20,36,40);g.DrawLine(&pen,36,40,62,20);
    }else{
        for(int k=0;k<6;k++){
            SolidBrush petal(accent[k]);const float a=k*1.0472f;
            g.FillEllipse(&petal,25.f+std::sin(a)*18,25.f+std::cos(a)*18,22.f,22.f);
        }
        SolidBrush white(Color(255,255,255));g.FillEllipse(&white,28,28,16,16);
    }
    HICON out=nullptr;image.GetHICON(&out);
    return out;
}
void window(Graphics& g,int i){
    g.SetSmoothingMode(SmoothingModeAntiAlias);
    auto box=[&](float x,float y,float w,float h,Color c,float r=6){Frame::round(g,{x,y,w,h},r,c);};
    auto label=[&](const wchar_t* value,float x,float y,float h,Color c){
        Frame::label(g,value,{x,y,454,h*1.6f},h,c,StringAlignmentNear);
    };
    const Color ink(39,43,54),paper(248,248,251),gray(137,143,155),line(223,226,232),light(249,247,239);
    const bool terminal=i==3;
    g.Clear(terminal?Color(30,33,43):Color(255,255,255));
    SolidBrush top(terminal?Color(47,49,57):paper);
    g.FillRectangle(&top,0,0,740,54);
    box(20,17,24,22,accent[i],5);
    label(i==2?L"备忘录":i==3?L"终端":i==4?L"邮件":L"照片",55,9,21,terminal?Color(255,255,255):ink);
    label(L"—    □    ×",605,10,20,gray);
    if(terminal){
        label(L"PS   Studio    >    npm run dev",28,80,24,Color(140,237,185));
        for(int n=0;n<9;n++){
            box(28,145+n*30.f,n%2?455.f:367.f,11,n==3?Color(130,216,208):Color(180,180,196));
            box(28,145+n*30.f,95,11,n%2?Color(247,181,138):Color(181,157,253));
        }
    }else if(i==1||i==5||i==0){
        for(int j=0;j<12;j++){
            int x=12+j%4*182,y=64+j/4*140;
            LinearGradientBrush brush(Point(x,y),Point(x+78,y+150),accent[(j+4)%6],accent[(j+1)%6]);
            g.FillRectangle(&brush,x,y,172,131);
            SolidBrush sun(Color(128,255,240,216));g.FillEllipse(&sun,x+82,y+26,52,52);
            Point triangle[3]={{x,y+130},{x+85,y+49},{x+171,y+130}};
            SolidBrush mountain(Color(116,41,59,140));g.FillPolygon(&mountain,triangle,3);
        }
    }else{
        box(0,54,225,456,i==4?Color(233,243,255):light,1);
        box(16,74,192,53,i==4?accent[4]:Color(254,226,138),12);
        label(i==4?L"收件箱":L"周末计划",35,84,20,i==4?Color(255,255,255):ink);
        label(i==4?L"已发送":L"灵感",35,153,20,gray);
        label(i==4?L"收藏":L"阅读清单",35,210,20,gray);
        label(i==4?L"草稿":L"生活",35,267,20,gray);
        label(i==4?L"家庭聚会":L"周末计划",270,92,33,ink);
        if(i==2){
            int j=0;
            for(const auto* note:{L"早晨去花市买一束郁金香",L"下午去河边散步和拍照",L"晚上和朋友们一起看电影"}){
                Pen pen(Color(231,166,48),2.7f);g.DrawEllipse(&pen,274,190+j*67,20,20);
                label(note,312,181.f+j*67,21,ink);++j;
            }
        }else for(int n=0;n<6;n++)box(265,178+n*46.f,n%2?298.f:404.f,14,line);
    }
}
using Image=live::Image;
Image art(int id,int width){
    const int h=int(std::round(width*510.f/740));
    Image target(width,h);
    Bitmap source(1480,1020,PixelFormat32bppPARGB);
    {Graphics g(&source);g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);g.ScaleTransform(2.f,2.f);window(g,id);}
    Bitmap scaled(width,h,width*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(target.data.data()));
    Graphics raster(&scaled);
    raster.SetPixelOffsetMode(PixelOffsetModeHalf);raster.SetInterpolationMode(InterpolationModeHighQualityBicubic);
    raster.DrawImage(&source,0,0,width,h);
    return target;
}
Image render(Stage& stage,const vector<Image>& pictures){
    for(int i=0;i<int(stage.tasks.size());++i)
        stage.tasks[i]->preview.image=std::make_shared<Image>(pictures[i]);
    stage.frame.compose(stage.canvas,stage.tasks,stage.layout());
    Image out(stage.panel.w,stage.panel.h);
    std::copy_n(stage.canvas.output.pixels,out.data.size(),out.data.begin());
    return out;
}
bool save(Image& image,const wstring& path){
    Bitmap art(image.w,image.h,image.w*4,PixelFormat32bppPARGB,reinterpret_cast<BYTE*>(image.data.data()));
    CLSID png{0x557cf406,0x1a04,0x11d3,{0x9a,0x73,0,0,0xf8,0x1e,0xf3,0x2e}};
    return art.Save(path.c_str(),&png,nullptr)==Ok;
}
}
