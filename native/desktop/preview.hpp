#pragma once
// DWM composes live previews directly. No window pixels enter the renderer or clipboard.
class WindowPreview {
    struct Card {
        HWND wnd;
        DWORD pid;
        HTHUMBNAIL thumb;
        wstring title;
    };
    vector<Card> cards;
    int selected=-1,down=-1,cell=0,height=0,head=0,gap=0;
    bool closeHot=false,closeDown=false,pale=false;
    float unit=1;
    HWND hwnd=nullptr;
    static bool valid(const Card& card){
        DWORD pid=0;
        return card.wnd&&GetWindowThreadProcessId(card.wnd,&pid)&&pid==card.pid;
    }
    void render(){
        PAINTSTRUCT paint={};
        HDC dc=BeginPaint(hwnd,&paint);
        {
            Graphics g(dc);
            g.SetSmoothingMode(SmoothingModeAntiAlias);
            g.SetTextRenderingHint(TextRenderingHintAntiAliasGridFit);
            g.Clear(pale?Color(244,245,251):Color(37,37,46));
            SolidBrush background(pale?Color(221,225,235):Color(54,55,66));
            for(int i=0;i<int(cards.size());i++){
                float x=float(i*cell),pad=float(gap);
                if(i==selected){
                    SolidBrush hover(pale?Color(226,229,243):Color(63,64,78));
                    rounded(g,RectF(x+pad*.4f,pad*.4f,cell-pad*.8f,height-pad*.8f),pad,&hover);
                }
                Color ink=pale?Color(30,31,40):Color(249,249,252);
                rounded(g,RectF(x+pad,float(head),cell-2*pad,height-head-pad),pad*.5f,&background);
                text(g,cards[i].title,L"Microsoft YaHei UI",RectF(x+pad,0,cell-head-pad,float(head)),12*unit,ink);
                if(i==selected&&closeHot){
                    SolidBrush danger(Color(222,59,71));
                    g.FillEllipse(&danger,x+cell-head*.88f,head*.16f,head*.68f,head*.68f);
                    ink=Color(255,255,255);
                }
                text(g,L"×",L"Segoe UI",RectF(x+cell-head*1.04f,0,float(head),float(head)),18*unit,ink);
            }
        }
        EndPaint(hwnd,&paint);
    }
    void point(int x,int y){
        int index=x>=0&&x<cell*int(cards.size())&&y>=0&&y<height?x/cell:-1;
        bool close=index>=0&&x%cell>=cell-head&&y<head;
        if(index!=selected||closeHot!=close){
            selected=index;closeHot=close;
            InvalidateRect(hwnd,nullptr,FALSE);
        }
    }
    LRESULT receive(UINT msg,WPARAM wp,LPARAM lp){
        switch(msg){
        case WM_MOUSEACTIVATE:return MA_NOACTIVATE;
        case WM_ERASEBKGND:return 1;
        case WM_PAINT:render();return 0;
        case WM_MOUSEMOVE:point(GET_X_LPARAM(lp),GET_Y_LPARAM(lp));return 0;
        case WM_LBUTTONDOWN:
            point(GET_X_LPARAM(lp),GET_Y_LPARAM(lp));
            down=selected;closeDown=closeHot;SetCapture(hwnd);return 0;
        case WM_LBUTTONUP:{
            ReleaseCapture();
            point(GET_X_LPARAM(lp),GET_Y_LPARAM(lp));
            if(selected>=0&&selected==down&&closeDown==closeHot&&valid(cards[selected])){
                HWND target=cards[selected].wnd;
                bool close=closeHot;
                hide();
                if(close)PostMessageW(target,WM_CLOSE,0,0);
                else{
                    if(IsIconic(target))ShowWindowAsync(target,SW_RESTORE);
                    SetForegroundWindow(target);
                }
            }
            down=-1;return 0;
        }
        case WM_CLOSE:hide();return 0;
        }
        return DefWindowProcW(hwnd,msg,wp,lp);
    }
    static LRESULT CALLBACK proc(HWND w,UINT m,WPARAM a,LPARAM b){
        auto* self=reinterpret_cast<WindowPreview*>(GetWindowLongPtrW(w,GWLP_USERDATA));
        return self?self->receive(m,a,b):DefWindowProcW(w,m,a,b);
    }
public:
    bool visible()const{return hwnd&&IsWindowVisible(hwnd);}
    bool containsPointer(POINT p)const{
        RECT r={};
        if(!visible()||!GetWindowRect(hwnd,&r))return false;
        r.bottom+=LONG(38*unit);
        return PtInRect(&r,p);
    }
    void hide(){
        if(hwnd)ShowWindow(hwnd,SW_HIDE);
        for(auto& c:cards)if(c.thumb)DwmUnregisterThumbnail(c.thumb);
        cards.clear();selected=down=-1;
    }
    void show(HWND owner,const Item& item,int center,int bottom,RECT work,float dpi,bool light){
        hide();
        if(!hwnd){
            WNDCLASSW wc={};
            wc.hInstance=GetModuleHandleW(nullptr);wc.lpfnWndProc=proc;
            wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);wc.lpszClassName=L"FeimoDockWindowPreview";
            RegisterClassW(&wc);
            hwnd=CreateWindowExW(WS_EX_TOOLWINDOW|WS_EX_NOACTIVATE|WS_EX_TOPMOST,wc.lpszClassName,L"FeiMo助手窗口预览",WS_POPUP,
                0,0,1,1,owner,nullptr,wc.hInstance,nullptr);
            if(!hwnd)return;
            SetWindowLongPtrW(hwnd,GWLP_USERDATA,reinterpret_cast<LONG_PTR>(this));
        }
        unit=dpi;pale=light;
        int available=work.right-work.left-int(24*unit);
        const int count=std::min(int(item.windows.size()),std::max(1,available/int(190*unit)));
        if(count==0)return;
        cell=std::min(int(228*unit),available/count);
        gap=int(10*unit);head=int(32*unit);height=int(153*unit);
        for(int n=0;n<count;n++){
            HWND source=item.windows[n];
            DWORD pid=0;
            if(!GetWindowThreadProcessId(source,&pid)||pid==GetCurrentProcessId())continue;
            wchar_t title[180]={};
            GetWindowTextW(source,title,ARRAYSIZE(title));
            HTHUMBNAIL thumb=nullptr;
            if(FAILED(DwmRegisterThumbnail(hwnd,source,&thumb)))continue;
            SIZE sourceSize={};
            if(FAILED(DwmQueryThumbnailSourceSize(thumb,&sourceSize))||sourceSize.cx<=0||sourceSize.cy<=0){
                DwmUnregisterThumbnail(thumb);continue;
            }
            const float k=std::min(float(cell-gap*2)/sourceSize.cx,float(height-head-gap)/sourceSize.cy);
            const int w=int(k*sourceSize.cx),h=int(k*sourceSize.cy);
            const int x=int(cards.size())*cell+(cell-w)/2,y=head+(height-head-gap-h)/2;
            DWM_THUMBNAIL_PROPERTIES props={};
            props.dwFlags=DWM_TNP_RECTDESTINATION|DWM_TNP_VISIBLE;
            props.rcDestination={x,y,x+w,y+h};props.fVisible=TRUE;
            if(FAILED(DwmUpdateThumbnailProperties(thumb,&props))){DwmUnregisterThumbnail(thumb);continue;}
            cards.push_back({source,pid,thumb,title[0]?title:item.label});
        }
        if(cards.empty())return;
        int w=cell*int(cards.size()),left=std::clamp(center-w/2,int(work.left)+gap,int(work.right)-w-gap);
        HRGN shape=CreateRoundRectRgn(0,0,w+1,height+1,gap*3,gap*3);
        if(!SetWindowRgn(hwnd,shape,FALSE))DeleteObject(shape);
        SetWindowPos(hwnd,HWND_TOPMOST,left,bottom-height,w,height,SWP_NOACTIVATE|SWP_SHOWWINDOW);
        InvalidateRect(hwnd,nullptr,FALSE);
    }
    ~WindowPreview(){
        hide();
        if(hwnd&&IsWindow(hwnd))DestroyWindow(hwnd);
        UnregisterClassW(L"FeimoDockWindowPreview",GetModuleHandleW(nullptr));
    }
};
