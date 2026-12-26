#pragma once
#include <wbemidl.h>
#include <highlevelmonitorconfigurationapi.h>
#include <physicalmonitorenumerationapi.h>
#include <cmath>

namespace display {
struct Bstr {
    BSTR text;
    explicit Bstr(const wchar_t* value):text(SysAllocString(value)){}
    ~Bstr(){SysFreeString(text);}
    operator BSTR()const{return text;}
};
struct Value:VARIANT {
    Value(){VariantInit(this);}
    ~Value(){VariantClear(this);}
};
int level(const VARIANT& value){
    if(value.vt==VT_UI1&&value.bVal<=100)return value.bVal;
    if(value.vt==VT_I4&&value.lVal>=0&&value.lVal<=100)return int(value.lVal);
    if(value.vt==VT_UI4&&value.ulVal<=100)return int(value.ulVal);
    return -1;
}
bool acknowledged(const VARIANT& result){
    // Depending on the panel driver, WmiSetBrightness reports a Boolean
    // or a CIM uint32 status (usually returned in a signed COM VARIANT).
    switch(result.vt){
    case VT_BOOL:return result.boolVal==VARIANT_TRUE;
    case VT_I4:return result.lVal==0;
    case VT_UI4:return result.ulVal==0;
    default:return false;
    }
}
template<class Read,class Wait>
bool confirmed(int desired,const VARIANT& result,Read read,Wait wait){
    bool observed=false;
    for(DWORD delay:{0u,50u,125u,250u,400u}){
        if(delay&&!wait(delay))break;
        const int now=read();
        if(now==desired)return true;
        if(now>=0)observed=true;
    }
    // Never override a conflicting readback. A disconnected WMI reader
    // can only fall back to a definite positive acknowledgement.
    return !observed&&acknowledged(result);
}
ComPtr<IWbemClassObject> query(IWbemServices* service,const wchar_t* sql){
    ComPtr<IEnumWbemClassObject> result;
    check_hresult(service->ExecQuery(Bstr(L"WQL"),Bstr(sql),
        WBEM_FLAG_FORWARD_ONLY|WBEM_FLAG_RETURN_IMMEDIATELY,nullptr,&result));
    ULONG count=0;
    ComPtr<IWbemClassObject> row;
    check_hresult(result->Next(550,1,&row,&count));
    return row;
}
int builtin(int desired,bool& found){
    ComPtr<IWbemLocator> locator;
    ComPtr<IWbemServices> service;
    check_hresult(CoCreateInstance(CLSID_WbemLocator,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&locator)));
    check_hresult(locator->ConnectServer(Bstr(L"ROOT\\WMI"),nullptr,nullptr,nullptr,
        WBEM_FLAG_CONNECT_USE_MAX_WAIT,nullptr,nullptr,&service));
    check_hresult(CoSetProxyBlanket(service.Get(),RPC_C_AUTHN_WINNT,RPC_C_AUTHZ_NONE,nullptr,
        RPC_C_AUTHN_LEVEL_CALL,RPC_C_IMP_LEVEL_IMPERSONATE,nullptr,EOAC_NONE));
    auto read=query(service.Get(),L"SELECT * FROM WmiMonitorBrightness WHERE Active=TRUE");
    if(!read)return -1;
    Value current;
    check_hresult(read->Get(L"CurrentBrightness",0,&current,nullptr,nullptr));
    const int before=level(current);
    if(before<0)return -1;
    found=true;
    if(desired<0||desired==before)return before;
    Value instance,readPath;
    check_hresult(read->Get(L"InstanceName",0,&instance,nullptr,nullptr));
    if(instance.vt!=VT_BSTR||!instance.bstrVal)return -1;
    const bool havePath=SUCCEEDED(read->Get(L"__PATH",0,&readPath,nullptr,nullptr))&&
                        readPath.vt==VT_BSTR&&readPath.bstrVal;
    ComPtr<IEnumWbemClassObject> methods;
    check_hresult(service->ExecQuery(Bstr(L"WQL"),Bstr(L"SELECT * FROM WmiMonitorBrightnessMethods WHERE Active=TRUE"),
        WBEM_FLAG_FORWARD_ONLY|WBEM_FLAG_RETURN_IMMEDIATELY,nullptr,&methods));
    for(;;){
        ComPtr<IWbemClassObject> row;
        ULONG count=0;
        check_hresult(methods->Next(550,1,&row,&count));
        if(!count||!row)break;
        Value name,path;
        if(FAILED(row->Get(L"InstanceName",0,&name,nullptr,nullptr))||
           name.vt!=VT_BSTR||!name.bstrVal||_wcsicmp(name.bstrVal,instance.bstrVal))continue;
        check_hresult(row->Get(L"__PATH",0,&path,nullptr,nullptr));
        if(path.vt!=VT_BSTR||!path.bstrVal)return -1;
        ComPtr<IWbemClassObject> type,definition,args,reply;
        check_hresult(service->GetObject(Bstr(L"WmiMonitorBrightnessMethods"),0,nullptr,&type,nullptr));
        check_hresult(type->GetMethod(L"WmiSetBrightness",0,&definition,nullptr));
        check_hresult(definition->SpawnInstance(0,&args));
        Value brightness,timeout;
        brightness.vt=VT_UI1;brightness.bVal=BYTE(desired);
        timeout.vt=VT_I4;timeout.lVal=0;
        check_hresult(args->Put(L"Timeout",0,&timeout,0));
        check_hresult(args->Put(L"Brightness",0,&brightness,0));
        check_hresult(service->ExecMethod(path.bstrVal,Bstr(L"WmiSetBrightness"),0,nullptr,args.Get(),&reply,nullptr));
        Value result;
        if(reply&&FAILED(reply->Get(L"ReturnValue",0,&result,nullptr,nullptr)))VariantClear(&result);
        // Some providers leave the output empty even when the hardware
        // accepted the change. Read a fresh instance of this exact display.
        const auto deadline=GetTickCount64()+1400;
        const auto reread=[&](){
            ComPtr<IWbemClassObject> panel;
            if(!havePath||FAILED(service->GetObject(readPath.bstrVal,0,nullptr,&panel,nullptr))||!panel)return -1;
            Value now;
            if(FAILED(panel->Get(L"CurrentBrightness",0,&now,nullptr,nullptr)))return -1;
            return level(now);
        };
        const auto pause=[&](DWORD ms){
            if(!havePath||GetTickCount64()+ms>deadline)return false;
            Sleep(ms);return true;
        };
        return confirmed(desired,result,reread,pause)?desired:-1;
    }
    return -1;
}
struct Physical {
    std::vector<PHYSICAL_MONITOR> handles;
    ~Physical(){if(!handles.empty())DestroyPhysicalMonitors(DWORD(handles.size()),handles.data());}
};
int primary(int desired){
    const HMONITOR monitor=MonitorFromPoint(POINT{},MONITOR_DEFAULTTOPRIMARY);
    DWORD count=0;
    if(!monitor||!GetNumberOfPhysicalMonitorsFromHMONITOR(monitor,&count)||count==0||count>16)return -1;
    Physical group;
    group.handles.resize(count);
    if(!GetPhysicalMonitorsFromHMONITOR(monitor,count,group.handles.data())){
        group.handles.clear();return -1;
    }
    for(const auto& physical:group.handles){
        const HANDLE h=physical.hPhysicalMonitor;
        DWORD flags=0,temperatures=0,low=0,level=0,high=0;
        if(!GetMonitorCapabilities(h,&flags,&temperatures)||!(flags&MC_CAPS_BRIGHTNESS)||
            !GetMonitorBrightness(h,&low,&level,&high)||high<=low||level<low||level>high)continue;
        if(desired<0)return int(std::lround(100.0*(level-low)/(high-low)));
        const DWORD raw=low+DWORD(std::lround(double(high-low)*desired/100.0));
        return SetMonitorBrightness(h,raw)?desired:-1;
    }
    return -1;
}
// A single control targets one screen. A failed write to the internal display
// must never redirect that write to an unrelated external monitor.
int brightness(int desired=-1){
    bool found=false;
    try{
        const int value=builtin(desired,found);
        if(found)return value;
    }catch(...){if(found)return -1;}
    return primary(desired);
}
}
