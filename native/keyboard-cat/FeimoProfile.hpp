#pragma once
#include <windows.h>
#include <string>

// Keep independent profiles for each executable path.
inline const wchar_t* feimoProfileKey() {
    static const std::wstring key = [] {
        wchar_t exe[32768] = {};
        DWORD length = GetModuleFileNameW(nullptr, exe, ARRAYSIZE(exe));
        CharLowerBuffW(exe, length);
        unsigned long long hash = 14695981039346656037ull;
        for (DWORD i = 0; i < length; ++i) hash = (hash ^ exe[i]) * 1099511628211ull;
        return LR"(Software\Feimo\PublicKuroCat\)" + std::to_wstring(hash);
    }();
    return key.c_str();
}
