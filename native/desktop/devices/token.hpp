#pragma once
#include <bcrypt.h>
#include <string>
#include <winrt/base.h>
inline std::wstring token(const std::wstring& value){
    // Never expose raw audio endpoint paths, adapter GUIDs or device addresses.
    UCHAR hash[32]{};
    if(BCryptHash(BCRYPT_SHA256_ALG_HANDLE,nullptr,0,
        reinterpret_cast<PUCHAR>(const_cast<wchar_t*>(value.c_str())),ULONG(value.size()*sizeof(wchar_t)),
        hash,sizeof(hash))<0)throw winrt::hresult_error(E_FAIL);
    constexpr wchar_t digits[]=L"0123456789abcdef";
    std::wstring result;
    for(int i=0;i<16;++i){result+=digits[hash[i]>>4];result+=digits[hash[i]&15];}
    return result;
}
