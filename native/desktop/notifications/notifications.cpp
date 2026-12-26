#include <windows.h>
#include <appmodel.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.ApplicationModel.h>
#include <winrt/Windows.Data.Json.h>
#include <winrt/Windows.UI.Notifications.h>
#include <winrt/Windows.UI.Notifications.Management.h>
#include <algorithm>
#include <memory>
#include <string>
#include <vector>

using namespace winrt;
using namespace Windows::Foundation;
using namespace Windows::Data::Json;
using namespace Windows::UI::Notifications;
using namespace Windows::UI::Notifications::Management;
using Access = UserNotificationListenerAccessStatus;

namespace {
// This is an opt-in, pipe-only companion. It never writes to a file or console,
// invokes a notification, or dismisses anything in Windows Notification Center.
bool connected(){
    DWORD available=0;
    return PeekNamedPipe(GetStdHandle(STD_INPUT_HANDLE),nullptr,0,nullptr,&available,nullptr)!=FALSE;
}
bool send(std::string json){
    json.push_back('\n');
    DWORD sent=0;
    return WriteFile(GetStdHandle(STD_OUTPUT_HANDLE),json.data(),DWORD(json.size()),&sent,nullptr)
        && sent==json.size();
}
void status(const char* value){
    send(std::string("{\"status\":\"")+value+"\"}");
}
const char* accessName(Access value){
    if(value==Access::Allowed)return "allowed";
    if(value==Access::Denied)return "denied";
    return "unspecified";
}
void pump(){
    MSG msg;
    while(PeekMessageW(&msg,nullptr,0,0,PM_REMOVE)){
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
}
// RequestAccessAsync must run on the UI STA. Keep it dispatching until WinRT's
// consent operation completes, including on systems which show their own prompt.
template<class T> auto waitFor(const T& operation,ULONGLONG timeout){
    const auto until=GetTickCount64()+timeout;
    while(operation.Status()==AsyncStatus::Started){
        if(!connected()||GetTickCount64()>=until){
            operation.Cancel();
            throw hresult_canceled();
        }
        MsgWaitForMultipleObjectsEx(0,nullptr,50,QS_ALLINPUT,MWMO_INPUTAVAILABLE);
        pump();
    }
    return operation.GetResults();
}
hstring limit(hstring const& value,uint32_t cap){
    if(value.size()<=cap)return value;
    if(value[cap-1]>=0xd800&&value[cap-1]<=0xdbff)--cap;
    return hstring(value.data(),cap);
}
std::string snapshot(const UserNotificationListener& listener){
    auto current=waitFor(listener.GetNotificationsAsync(NotificationKinds::Toast),15000);
    struct Record { int64_t at; UserNotification item; };
    std::vector<Record> rows;
    for(const auto& item:current){
        try{
            auto at=(item.CreationTime().time_since_epoch().count()-116444736000000000LL)/10000;
            rows.push_back({at,item});
        }catch(const hresult_error&){} // An individual toast may expire during enumeration.
    }
    std::stable_sort(rows.begin(),rows.end(),[](auto& a,auto& b){return a.at>b.at;});
    JsonArray items;
    for(auto& row:rows){
        if(items.Size()>=50)break;
        try{
            const auto& item=row.item;
            auto visual=item.Notification().Visual();
            if(!visual)continue;
            auto binding=visual.GetBinding(KnownNotificationBindings::ToastGeneric());
            if(!binding)continue;
            JsonArray lines;
            for(const auto& el:binding.GetTextElements()){
                const auto text=el.Text();
                if(!text.empty())lines.Append(JsonValue::CreateStringValue(limit(text,512)));
                if(lines.Size()>=4)break;
            }
            if(lines.Size()==0)continue;
            JsonObject data;
            try{
                auto info=item.AppInfo();
                if(info){
                    data.SetNamedValue(L"source",JsonValue::CreateStringValue(limit(info.AppUserModelId(),200)));
                    data.SetNamedValue(L"app",JsonValue::CreateStringValue(limit(info.DisplayInfo().DisplayName(),96)));
                }
            }catch(const hresult_error&){}
            data.SetNamedValue(L"id",JsonValue::CreateNumberValue(item.Id()));
            data.SetNamedValue(L"at",JsonValue::CreateNumberValue(double(row.at)));
            data.SetNamedValue(L"lines",lines);
            items.Append(data);
        }catch(const hresult_error&){}
    }
    JsonObject result;
    result.SetNamedValue(L"status",JsonValue::CreateStringValue(L"allowed"));
    result.SetNamedValue(L"items",items);
    return to_string(result.Stringify());
}
void listen(char mode){
    // Force creation of a message queue on this STA before accessing WinRT.
    pump();
    auto listener=UserNotificationListener::Current();
    if(!listener){status("unavailable");return;}
    if(mode=='P'){status(accessName(listener.GetAccessStatus()));return;}
    if(mode=='A'){
        const auto granted=waitFor(listener.RequestAccessAsync(),120000);
        if(granted!=Access::Allowed){status(accessName(granted));return;}
    }
    auto allowed=listener.GetAccessStatus();
    if(allowed!=Access::Allowed){status(accessName(allowed));return;}
    auto signal=std::make_shared<handle>(CreateEventW(nullptr,FALSE,FALSE,nullptr));
    if(!*signal){status("unavailable");return;}
    UserNotificationListener::NotificationChanged_revoker subscription;
    bool subscribed=false;
    try{
        subscription=listener.NotificationChanged(auto_revoke,[signal](auto const&,auto const&) noexcept {
            SetEvent(signal->get());
        });
        subscribed=true;
    }catch(const hresult_error&){} // Older desktop hosts only support snapshots.
    auto handleValue=signal->get();
    ULONGLONG next=0;
    std::string last;
    while(connected()){
        allowed=listener.GetAccessStatus();
        if(allowed!=Access::Allowed){status(accessName(allowed));break;}
        if(GetTickCount64()>=next){
            auto json=snapshot(listener);
            allowed=listener.GetAccessStatus();
            if(allowed!=Access::Allowed){status(accessName(allowed));break;}
            if(json!=last){
                if(!send(json))break;
                last=std::move(json);
            }
            next=GetTickCount64()+(subscribed?10000:2000);
        }
        const auto now=GetTickCount64();
        const DWORD timeout=next>now?DWORD(std::min<ULONGLONG>(1000,next-now)):0;
        const DWORD result=MsgWaitForMultipleObjectsEx(1,&handleValue,timeout,QS_ALLINPUT,MWMO_INPUTAVAILABLE);
        if(result==WAIT_FAILED)break;
        if(result==WAIT_OBJECT_0)next=std::min(next,GetTickCount64()+90);
        if(result==WAIT_OBJECT_0+1)pump();
    }
}
}
int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int){
    // The parent must keep both pipes open. No command-line arguments, file
    // paths, saved credentials, network transport or persistent event history.
    if(GetFileType(GetStdHandle(STD_OUTPUT_HANDLE))!=FILE_TYPE_PIPE||
       GetFileType(GetStdHandle(STD_INPUT_HANDLE))!=FILE_TYPE_PIPE)return 1;
    char mode=0;
    DWORD received=0;
    if(!ReadFile(GetStdHandle(STD_INPUT_HANDLE),&mode,1,&received,nullptr)||
       received!=1||(mode!='A'&&mode!='S'&&mode!='P'))return 1;
    try {
        init_apartment(apartment_type::single_threaded);
        listen(mode);
        uninit_apartment();
    }catch(const hresult_error& e){
        const auto code=e.code();
        if(code==HRESULT_FROM_WIN32(APPMODEL_ERROR_NO_PACKAGE))status("identity");
        else if(code==E_ACCESSDENIED)status("denied");
        else if(code==HRESULT_FROM_WIN32(ERROR_CANCELLED))status("unspecified");
        else status("unavailable");
    }catch(...){status("unavailable");}
    return 0;
}
