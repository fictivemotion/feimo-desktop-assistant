// Two distinct WASAPI sessions in this test process only. No microphone,
// master volume, actual sound or persisted application preferences.
#include <windows.h>
#include <wrl/client.h>
#include <audioclient.h>
#include <mmdeviceapi.h>
#include <cstdio>
#include <cmath>
#include "token.hpp"

using Microsoft::WRL::ComPtr;
using winrt::check_hresult;

struct Stream {
    ComPtr<IAudioClient> client;
    ComPtr<ISimpleAudioVolume> level;
    Stream(IMMDevice* device,bool active){
        GUID session{};
        check_hresult(CoCreateGuid(&session));
        check_hresult(device->Activate(__uuidof(IAudioClient),CLSCTX_ALL,nullptr,reinterpret_cast<void**>(client.GetAddressOf())));
        WAVEFORMATEX* format=nullptr;
        check_hresult(client->GetMixFormat(&format));
        auto hr=client->Initialize(AUDCLNT_SHAREMODE_SHARED,AUDCLNT_STREAMFLAGS_NOPERSIST,1000000,0,format,&session);
        CoTaskMemFree(format);
        check_hresult(hr);
        check_hresult(client->GetService(IID_PPV_ARGS(&level)));
        if(!active)return;
        ComPtr<IAudioRenderClient> sink;
        check_hresult(client->GetService(IID_PPV_ARGS(&sink)));
        UINT32 frames=0;
        BYTE* data=nullptr;
        check_hresult(client->GetBufferSize(&frames));
        check_hresult(sink->GetBuffer(frames,&data));
        check_hresult(sink->ReleaseBuffer(frames,AUDCLNT_BUFFERFLAGS_SILENT));
        check_hresult(client->Start());
    }
    void report(){
        float value=0;
        BOOL muted=FALSE;
        check_hresult(level->GetMasterVolume(&value));
        check_hresult(level->GetMute(&muted));
        std::printf("%ld %d ",std::lround(value*100),int(muted!=FALSE));
    }
};

int main(){
    try{
        winrt::init_apartment(winrt::apartment_type::multi_threaded);
        ComPtr<IMMDeviceEnumerator> devices;
        ComPtr<IMMDevice> device;
        check_hresult(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&devices)));
        check_hresult(devices->GetDefaultAudioEndpoint(eRender,eMultimedia,&device));
        LPWSTR raw=nullptr;
        check_hresult(device->GetId(&raw));
        std::wstring endpoint(raw);
        CoTaskMemFree(raw);
        wchar_t exe[4096]{};
        DWORD length=GetModuleFileNameW(nullptr,exe,ARRAYSIZE(exe));
        if(!length||length==ARRAYSIZE(exe))return 2;
        CharLowerBuffW(exe,length);
        auto expected=token(L"mixer\n"+endpoint+L"\nexe:"+exe);
        Stream playing(device.Get(),true),paused(device.Get(),false);
        std::printf("%ls\n",expected.c_str());
        std::fflush(stdout);
        while(std::getchar()=='?'){
            playing.report();
            paused.report();
            std::puts("");
            std::fflush(stdout);
        }
    }catch(const winrt::hresult_error& error){
        std::fprintf(stderr,"WASAPI test fixture failed: %08x\n",unsigned(error.code()));
        return 1;
    }
}
