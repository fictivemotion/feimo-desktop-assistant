// Offline fixture. This creates a private, non-input Win32 desktop and never
// switches to it. No real WeChat process, tray icon or application is invoked.
#include <windows.h>
#include <dwmapi.h>
#include <algorithm>
#include <string>
#include <vector>
#include <thread>
#include <iostream>
#include "dock-wechat.hpp"

constexpr UINT fixtureWake=WM_APP+40;
LRESULT CALLBACK fixtureHandler(HWND w,UINT message,WPARAM wp,LPARAM lp){
    if(message==fixtureWake){
        EnableWindow(w,TRUE);
        ShowWindow(w,IsIconic(w)?SW_RESTORE:SW_SHOW);
        return 0;
    }
    return DefWindowProcW(w,message,wp,lp);
}
static int exercise(HDESK desktop,HWND login,HWND main,HWND other,HWND old){
    using namespace dock_wechat;
    if(!SetThreadDesktop(desktop))return 10;
    const std::vector<DWORD> mine={GetCurrentProcessId()};
    if(!executable(L"C:\\test\\Weixin.exe")||!executable(L"wEcHaT.ExE")||
       executable(L"WeChatAppEx.exe")||executable(L"WXWork.exe"))return 11;
    if(!qtWindow(L"Qt51514QWindowIcon")||qtWindow(L"QtQWindowIcon")||
       !mainCaption(L"WeChat (3)")||mainCaption(L"WeChat - Demo"))return 12;
    if(inspect(login,mine.front()).window||inspect(other,mine.front()).window)return 13;
    // A tray-closed app retains its HWND. It is unsafe to show it directly.
    if(findWindow(mine).window||restore({main,mine.front()})!=Background||IsWindowVisible(main))return 14;
    if(restore({old,mine.front()})!=Background||IsWindowVisible(old)||IsWindowVisible(login))return 15;
    // The simulated app's tray handler owns visibility and interactivity.
    auto wake=[&](HWND w){
        SendMessageW(w,fixtureWake,0,0);
        return IsWindowVisible(w)&&IsWindowEnabled(w)&&!IsIconic(w);
    };
    if(!wake(main))return 16;
    auto match=findWindow(mine);
    if(match.window!=main||restore(match)==Background||IsWindowVisible(login))return 17;
    EnableWindow(main,FALSE);
    if(restore(match)!=Background||IsWindowEnabled(main)||findWindow(mine).window)return 18;
    if(!wake(main))return 19;
    ShowWindowAsync(main,SW_MINIMIZE);
    for(int i=0;i<40&&!IsIconic(main);++i)Sleep(10);
    if(!IsIconic(main)||findWindow(mine).window||restore(match)!=Background||!IsIconic(main))return 20;
    if(!wake(main)||restore(match)==Background||IsWindowVisible(login))return 21;
    auto wrong=match;wrong.pid=0;
    if(restore(wrong)!=Background)return 22;
    if(!wake(old)||restore({old,mine.front()})==Background||IsWindowVisible(login))return 23;
    if(restore({})!=Background)return 24;
    return 0;
}
int main(){
    std::wstring name=L"FeimoWeChatFixture-"+std::to_wstring(GetCurrentProcessId())+L"-"+std::to_wstring(GetTickCount64());
    auto desktop=CreateDesktopW(name.c_str(),nullptr,nullptr,0,GENERIC_ALL,nullptr);
    if(!desktop)return 1;
    int result=2;
    std::thread windowThread([&]{
        if(!SetThreadDesktop(desktop))return;
        const auto instance=GetModuleHandleW(nullptr);
        const auto create=[&](const wchar_t* cls,const wchar_t* title,int width,int height){
            WNDCLASSW wc={};wc.lpfnWndProc=fixtureHandler;wc.hInstance=instance;wc.lpszClassName=cls;
            RegisterClassW(&wc);
            return CreateWindowExW(0,cls,title,WS_OVERLAPPEDWINDOW,0,0,width,height,
                nullptr,nullptr,instance,nullptr);
        };
        HWND main=create(L"Qt51514QWindowIcon",L"微信",1600,1150);
        HWND login=create(L"Qt51514QWindowIcon",L"微信",300,320);
        HWND other=create(L"Qt51514QWindowIcon",L"Demo",1750,1200);
        HWND old=create(L"WeChatMainWndForPC",L"WeChat",700,520);
        if(!main||!login||!other||!old){result=3;return;}
        const auto tid=GetCurrentThreadId();
        std::thread test([&]{
            result=exercise(desktop,login,main,other,old);
            PostThreadMessageW(tid,WM_QUIT,0,0);
        });
        MSG msg={};
        while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
        test.join();
        for(auto w:{main,login,other,old})DestroyWindow(w);
    });
    windowThread.join();
    CloseDesktop(desktop);
    std::cout<<"Isolated client restore result "<<result<<std::endl;
    return result;
}
