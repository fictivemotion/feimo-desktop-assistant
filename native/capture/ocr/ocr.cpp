#include <windows.h>
#include <winrt/base.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Media.Ocr.h>
#include <winrt/Windows.Globalization.h>
#include <winrt/Windows.Graphics.Imaging.h>
#include <winrt/Windows.Storage.Streams.h>
#include <winrt/Windows.Data.Json.h>
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <string>
#include <utility>

using namespace winrt;
using namespace winrt::Windows::Data::Json;
using namespace winrt::Windows::Graphics::Imaging;
using namespace winrt::Windows::Media::Ocr;
using namespace winrt::Windows::Storage::Streams;
using winrt::Windows::Globalization::Language;
using Clock=std::chrono::steady_clock;

namespace {
constexpr uint32_t maxBytes=24'000'000;
constexpr uint64_t maxPixels=24'000'000;
struct Header {uint32_t id,length;};
static_assert(sizeof(Header)==8);
struct Failure {const wchar_t* message;};

bool receive(void* dest,DWORD bytes){
    auto data=static_cast<BYTE*>(dest);
    while(bytes){
        DWORD got=0;
        if(!ReadFile(GetStdHandle(STD_INPUT_HANDLE),data,bytes,&got,nullptr)||!got)return false;
        data+=got;bytes-=got;
    }
    return true;
}
bool sendLine(std::string line){
    line.push_back('\n');
    size_t at=0;
    while(at<line.size()){
        DWORD sent=0;
        if(!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),line.data()+at,DWORD(line.size()-at),&sent,nullptr)||!sent)return false;
        at+=sent;
    }
    return true;
}
bool send(const JsonObject& message){return sendLine(to_string(message.Stringify()));}
void number(const JsonObject& data,const wchar_t* key,double value){
    data.SetNamedValue(key,JsonValue::CreateNumberValue(value));
}
OcrEngine chooseEngine(){
    for(const auto* tag:{L"zh-Hans-CN",L"zh-CN",L"zh-Hans"}){
        try{
            Language language(tag);
            if(auto engine=OcrEngine::TryCreateFromLanguage(language))return engine;
        }catch(const hresult_error&){}
    }
    try{
        if(auto engine=OcrEngine::TryCreateFromUserProfileLanguages())return engine;
    }catch(const hresult_error&){}
    for(auto const& language:OcrEngine::AvailableRecognizerLanguages()){
        if(auto engine=OcrEngine::TryCreateFromLanguage(language))return engine;
    }
    return nullptr;
}
uint32_t be32(const uint8_t* data){
    return uint32_t(data[0])<<24|uint32_t(data[1])<<16|uint32_t(data[2])<<8|data[3];
}
std::pair<uint32_t,uint32_t> dimensions(Buffer const& png,uint32_t limit){
    constexpr BYTE signature[]={137,80,78,71,13,10,26,10,0,0,0,13,'I','H','D','R'};
    const auto* bytes=png.data();
    if(png.Length()<33||memcmp(bytes,signature,sizeof(signature))!=0)throw Failure{L"无效的 PNG 图像。"};
    const uint32_t w=be32(bytes+16),h=be32(bytes+20);
    if(!w||!h||w>limit||h>limit||uint64_t(w)*h>maxPixels)
        throw Failure{L"图像超出 Windows OCR 尺寸限制。"};
    return {w,h};
}
struct Area {uint32_t x,y,w,h;};
constexpr uint64_t smallImage=1100000;
double sampling(const SoftwareBitmap& bitmap,Area& crop){
    const auto data=bitmap.LockBuffer(BitmapBufferAccessMode::Read);
    const auto plane=data.GetPlaneDescription(0);
    const auto ref=data.CreateReference();
    const BYTE* first=ref.data()+plane.StartIndex;
    const int w=plane.Width,h=plane.Height;
    auto row=[&](int y){return reinterpret_cast<const uint32_t*>(first+y*plane.Stride);};
    if(uint64_t(w)*h>smallImage){
        // Uniform margins can dominate the deskew estimate on a large, mostly
        // blank document. Crop only pixels identical to its background.
        const uint32_t blank=row(0)[0];
        if(row(0)[w-1]!=blank||row(h-1)[0]!=blank||row(h-1)[w-1]!=blank)return 1;
        int left=w,right=-1,top=h,bottom=-1;
        for(int y=0;y<h;y++){
            const auto* line=row(y);
            int x=0;
            while(x<w&&line[x]==blank)++x;
            if(x==w)continue;
            left=std::min(left,x);top=std::min(top,y);bottom=y;
            x=w-1;
            while(x>right&&line[x]==blank)--x;
            right=std::max(right,x);
        }
        if(bottom<top)return 1;
        left=std::max(0,left-32);top=std::max(0,top-32);
        right=std::min(w,right+33);bottom=std::min(h,bottom+33);
        if(int64_t(right-left)*(bottom-top)<int64_t(w)*h/2)
            crop={uint32_t(left),uint32_t(top),uint32_t(right-left),uint32_t(bottom-top)};
        return 1;
    }
    // Count runs of high-contrast text rows rather than inferring font size
    // from the crop dimensions. Ignore long vertical rules and dense photos.
    int run=0,small=0,regular=0;
    for(int y=0;y<=h;++y){
        int transitions=0;
        if(y<h){
            const auto* line=row(y);
            for(int x=1;x<w&&transitions<5;x++){
                const int diff=int((line[x]>>8)&255)-int((line[x-1]>>8)&255);
                if(std::abs(diff)>=23)++transitions;
            }
        }
        if(transitions>=5){++run;continue;}
        if(run>=6&&run<=12)++small;
        else if(run>=13)++regular;
        run=0;
    }
    return small>regular?1.9:1.2;
}
SoftwareBitmap decode(Buffer bytes,Area& area,uint32_t limit){
    InMemoryRandomAccessStream stream;
    const auto length=bytes.Length();
    if(stream.WriteAsync(bytes).get()!=length)throw Failure{L"无法读取完整的 PNG 图像。"};
    bytes=nullptr;
    stream.Seek(0);
    auto decoder=BitmapDecoder::CreateAsync(BitmapDecoder::PngDecoderId(),stream).get();
    const uint32_t w=area.w,h=area.h;
    if(decoder.PixelWidth()!=w||decoder.PixelHeight()!=h)throw Failure{L"PNG 尺寸不一致。"};
    // Windows' PNG decoder accepts transformed BGRA8 but not direct Gray8.
    auto read=[&](const BitmapTransform& transform){
        return decoder.GetSoftwareBitmapAsync(BitmapPixelFormat::Bgra8,BitmapAlphaMode::Ignore,transform,
            ExifOrientationMode::IgnoreExifOrientation,ColorManagementMode::DoNotColorManage).get();
    };
    auto image=read(BitmapTransform());
    const double scale=std::min(double(limit)/std::max(w,h),sampling(image,area));
    BitmapTransform transform;
    if(scale>1.01||area.w!=w||area.h!=h){
        if(scale>1.01){
            transform.ScaledWidth(uint32_t(std::lround(w*scale)));
            transform.ScaledHeight(uint32_t(std::lround(h*scale)));
            transform.InterpolationMode(BitmapInterpolationMode::Cubic);
        }else transform.Bounds({area.x,area.y,area.w,area.h});
        image.Close();
        image=read(transform);
    }
    stream.Close();
    return image;
}
JsonObject recognize(const OcrEngine& engine,Buffer bytes,uint32_t limit){
    const auto [width,height]=dimensions(bytes,limit);
    Area area{0,0,width,height};
    auto bitmap=decode(std::move(bytes),area,limit);
    const double cx=bitmap.PixelWidth()*.5,cy=bitmap.PixelHeight()*.5;
    const double sx=double(area.w)/bitmap.PixelWidth(),sy=double(area.h)/bitmap.PixelHeight();
    auto result=engine.RecognizeAsync(bitmap).get();
    bitmap.Close();
    const auto angle=result.TextAngle();
    const double radians=angle?angle.Value()*(3.141592653589793/180):0;
    const double c=std::cos(radians),s=std::sin(radians);
    JsonObject output;
    number(output,L"width",width);number(output,L"height",height);
    JsonArray lines;
    for(auto const& line:result.Lines()){
        int left=int(width),top=int(height),right=0,bottom=0;
        std::wstring text=line.Text().c_str();
        size_t cursor=0;
        float lastRight=0,lastHeight=0;
        for(auto const& word:line.Words()){
            const auto rect=word.BoundingRect();
            // Some language packs split a tightly kerned digit pair into two
            // words. Retain true column or group spaces and all punctuation.
            auto token=word.Text();
            auto pos=text.find(token.c_str(),cursor);
            if(pos!=std::wstring::npos&&!token.empty()){
                auto digit=[](wchar_t ch){return ch>=L'0'&&ch<=L'9';};
                const float gap=rect.X-lastRight;
                if(cursor>0&&pos==cursor+1&&text[cursor]==L' '&&digit(text[cursor-1])&&digit(text[pos])&&
                   gap>=0&&gap<=std::min(rect.Height,lastHeight)*.33f){
                    text.erase(cursor,1);--pos;
                }
                cursor=pos+token.size();
            }
            lastRight=rect.X+rect.Width;lastHeight=rect.Height;
            // OCR coordinates refer to its deskewed image. Project all four
            // corners back around the image centre before undoing resampling.
            for(double u:{rect.X-cx,rect.X+rect.Width-cx})for(double v:{rect.Y-cy,rect.Y+rect.Height-cy}){
                const double x=area.x+(cx+c*u-s*v)*sx,y=area.y+(cy+s*u+c*v)*sy;
                left=std::min(left,int(std::floor(x)));
                top=std::min(top,int(std::floor(y)));
                right=std::max(right,int(std::ceil(x)));
                bottom=std::max(bottom,int(std::ceil(y)));
            }
        }
        left=std::max(0,left);top=std::max(0,top);
        right=std::min(int(width),right);bottom=std::min(int(height),bottom);
        if(right<=left||bottom<=top||text.empty())continue;
        JsonObject row;
        row.SetNamedValue(L"text",JsonValue::CreateStringValue(text));
        number(row,L"x",left);number(row,L"y",top);
        number(row,L"w",right-left);number(row,L"h",bottom-top);
        lines.Append(row);
    }
    output.SetNamedValue(L"lines",lines);
    return output;
}
int serve(bool& started){
    OcrEngine engine{nullptr};
    uint32_t limit=0;
    try{engine=chooseEngine();limit=OcrEngine::MaxImageDimension();}catch(...){}
    JsonObject hello;
    hello.SetNamedValue(L"ready",JsonValue::CreateBooleanValue(bool(engine)&&limit>0));
    if(!engine||!limit){
        hello.SetNamedValue(L"error",JsonValue::CreateStringValue(L"未找到可用的 Windows OCR 语言包。"));
        send(hello);return 1;
    }
    hello.SetNamedValue(L"lang",JsonValue::CreateStringValue(engine.RecognizerLanguage().LanguageTag()));
    if(!send(hello))return 0;
    started=true;
    Header header{};
    while(receive(&header,sizeof(header))){
        JsonObject reply;
        number(reply,L"id",header.id);
        if(header.length>maxBytes){
            reply.SetNamedValue(L"error",JsonValue::CreateStringValue(L"PNG 数据过大。"));
            send(reply);return 1;
        }
        if(!header.length){
            reply.SetNamedValue(L"error",JsonValue::CreateStringValue(L"PNG 数据为空。"));
            if(!send(reply))break;
            continue;
        }
        Buffer bytes(header.length);
        if(!receive(bytes.data(),header.length))break;
        bytes.Length(header.length);
        const auto start=Clock::now();
        try{
            reply.SetNamedValue(L"result",recognize(engine,std::move(bytes),limit));
            number(reply,L"ms",std::round(std::chrono::duration<double,std::milli>(Clock::now()-start).count()));
        }catch(const Failure& failure){
            reply.SetNamedValue(L"error",JsonValue::CreateStringValue(failure.message));
        }catch(...){
            reply.SetNamedValue(L"error",JsonValue::CreateStringValue(L"Windows OCR 未能识别此图像。"));
        }
        if(!send(reply))break;
    }
    return 0;
}
}
int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int){
    if(GetFileType(GetStdHandle(STD_INPUT_HANDLE))!=FILE_TYPE_PIPE||
       GetFileType(GetStdHandle(STD_OUTPUT_HANDLE))!=FILE_TYPE_PIPE)return 2;
    bool started=false;
    try{
        init_apartment(apartment_type::multi_threaded);
        const int code=serve(started);
        uninit_apartment();
        return code;
    }catch(...){
        if(!started)sendLine(R"({"ready":false,"error":"Windows OCR 初始化失败。"})");
        return 1;
    }
}
