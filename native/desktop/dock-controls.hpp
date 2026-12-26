#pragma once
#include <mmdeviceapi.h>
#include <endpointvolume.h>
#include <cstdint>

// Resolve the default playback endpoint on each user operation so that a
// Bluetooth or headphone switch does not leave a stale device cached here.
API int DockVolume(int desired){
    if(desired<-1||desired>100)return -1;
    const auto hr=CoInitializeEx(nullptr,COINIT_MULTITHREADED);
    if(FAILED(hr)&&hr!=RPC_E_CHANGED_MODE)return -1;
    const auto query=[desired]()->int {
        Microsoft::WRL::ComPtr<IMMDeviceEnumerator> devices;
        Microsoft::WRL::ComPtr<IMMDevice> device;
        Microsoft::WRL::ComPtr<IAudioEndpointVolume> endpoint;
        if(FAILED(CoCreateInstance(__uuidof(MMDeviceEnumerator),nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&devices)))||
           FAILED(devices->GetDefaultAudioEndpoint(eRender,eMultimedia,&device))||
           FAILED(device->Activate(__uuidof(IAudioEndpointVolume),CLSCTX_ALL,nullptr,
                                   reinterpret_cast<void**>(endpoint.GetAddressOf()))))return -1;
        // Leave the user's independent mute switch alone, even at zero.
        if(desired>=0&&FAILED(endpoint->SetMasterVolumeLevelScalar(desired/100.f,nullptr)))return -1;
        float level=0;
        if(FAILED(endpoint->GetMasterVolumeLevelScalar(&level))||!std::isfinite(level))return -1;
        return std::clamp(int(std::lround(level*100.f)),0,100);
    };
    const int result=query();
    if(SUCCEEDED(hr))CoUninitialize();
    return result;
}
