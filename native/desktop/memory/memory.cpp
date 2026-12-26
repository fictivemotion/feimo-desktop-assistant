// SPDX-License-Identifier: GPL-3.0-only
// Derived from Mem Reduct 3.5.2, src/main.c, _app_memoryclean.
// Copyright (c) 2011-2025 Henry++
// Modified 2026-12-13 for Feimo: one-shot CLI, reduced system policy,
// separate same-user fallback, and measured physical-memory reporting.
// This program is supplied without warranty. See LICENSE and README.md.

#include <windows.h>
#include <psapi.h>
#include <tlhelp32.h>
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <memory>
#include <string>
#include <unordered_map>
#include <vector>

namespace {
using U64 = unsigned long long;
constexpr U64 MiB = 1024ULL * 1024;
constexpr U64 minWorkingSet = 32 * MiB;
constexpr unsigned maxTrims = 12;
constexpr ULONGLONG maxDurationMs = 1250;

struct HandleCloser {
    void operator()(HANDLE h) const noexcept { if (h && h != INVALID_HANDLE_VALUE) CloseHandle(h); }
};
using Handle = std::unique_ptr<void, HandleCloser>;

struct Sample {
    U64 available = 0;
    U64 total = 0;
    bool valid() const { return total != 0 && available <= total; }
};

Sample sample() {
    MEMORYSTATUSEX status{};
    status.dwLength = sizeof(status);
    if (!GlobalMemoryStatusEx(&status)) return {};
    return {status.ullAvailPhys, status.ullTotalPhys};
}

Handle tokenOf(HANDLE process, DWORD access = TOKEN_QUERY) {
    HANDLE token = nullptr;
    if (!OpenProcessToken(process, access, &token)) return {};
    return Handle(token);
}
bool elevated() {
    auto token = tokenOf(GetCurrentProcess());
    TOKEN_ELEVATION elevation{};
    DWORD bytes = 0;
    return token && GetTokenInformation(token.get(), TokenElevation, &elevation, sizeof(elevation), &bytes)
        && elevation.TokenIsElevated;
}

// Enable only privileges already granted to this short-lived, elevated token.
// Never prompt, relaunch as administrator or arrange future elevated execution.
bool enableExisting(HANDLE token, const wchar_t* name) {
    TOKEN_PRIVILEGES p{};
    p.PrivilegeCount = 1;
    p.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
    if (!LookupPrivilegeValueW(nullptr, name, &p.Privileges[0].Luid)) return false;
    return AdjustTokenPrivileges(token, FALSE, &p, 0, nullptr, nullptr) && GetLastError() == ERROR_SUCCESS;
}

// Adapted from the working-set, file-cache and priority-zero standby branches
// in _app_memoryclean. Other system-wide operations are intentionally absent.
unsigned systemClean() {
    auto token = tokenOf(GetCurrentProcess(), TOKEN_QUERY | TOKEN_ADJUST_PRIVILEGES);
    if (!token || !elevated()) return 0;
    unsigned completed = 0;
    const bool lists = enableExisting(token.get(), SE_PROF_SINGLE_PROCESS_NAME);
    const bool cache = enableExisting(token.get(), SE_INCREASE_QUOTA_NAME);
    using NtSetSystemInfo = LONG (NTAPI*)(ULONG, PVOID, ULONG);
    constexpr ULONG SystemMemoryListInformation = 80;
    constexpr ULONG MemoryEmptyWorkingSets = 2;
    constexpr ULONG MemoryPurgeLowPriorityStandbyList = 5;
    const auto ntdll = GetModuleHandleW(L"ntdll.dll");
    const auto proc = ntdll ? GetProcAddress(ntdll, "NtSetSystemInformation") : nullptr;
    NtSetSystemInfo set = nullptr;
    static_assert(sizeof(set) == sizeof(proc));
    memcpy(&set, &proc, sizeof(set));
    auto apply = [set, lists, SystemMemoryListInformation](ULONG command) -> bool {
        return lists && set && set(SystemMemoryListInformation, &command, sizeof(command)) >= 0;
    };
    if (apply(MemoryEmptyWorkingSets)) ++completed;
    if (cache && SetSystemFileCacheSize(SIZE_T(-1), SIZE_T(-1), 0)) ++completed;
    if (apply(MemoryPurgeLowPriorityStandbyList)) ++completed;
    return completed;
}

struct Identity {
    std::vector<BYTE> user;
    DWORD session = 0;
    PSID sid() const { return reinterpret_cast<const TOKEN_USER*>(user.data())->User.Sid; }
    bool matches(const Identity& other) const {
        return !user.empty() && !other.user.empty() && session != 0 && session == other.session
            && EqualSid(sid(), other.sid());
    }
};

Identity identity(HANDLE process) {
    auto token = tokenOf(process);
    if (!token) return {};
    Identity result;
    DWORD bytes = 0;
    if (!GetTokenInformation(token.get(), TokenSessionId, &result.session, sizeof(result.session), &bytes)
        || !result.session) return {};
    GetTokenInformation(token.get(), TokenUser, nullptr, 0, &bytes);
    if (GetLastError() != ERROR_INSUFFICIENT_BUFFER || !bytes) return {};
    result.user.resize(bytes);
    if (!GetTokenInformation(token.get(), TokenUser, result.user.data(), bytes, &bytes)
        || !IsValidSid(result.sid())) return {};
    return result;
}

DWORD owner(HWND window) {
    DWORD pid = 0;
    if (window) GetWindowThreadProcessId(window, &pid);
    return pid;
}

struct Windows {
    HWND minimized = nullptr;
    bool visible = false;
};
using WindowMap = std::unordered_map<DWORD, Windows>;
BOOL CALLBACK collectWindow(HWND window, LPARAM param) {
    if (!IsWindowVisible(window)) return TRUE;
    const DWORD pid = owner(window);
    if (!pid) return TRUE;
    auto& state = (*reinterpret_cast<WindowMap*>(param))[pid];
    if (!IsIconic(window)) state.visible = true;
    else if (!(GetWindowLongPtrW(window, GWL_EXSTYLE) & WS_EX_TOOLWINDOW)) state.minimized = window;
    return TRUE;
}

struct Process {
    DWORD parent = 0;
    std::wstring name;
};
using Processes = std::unordered_map<DWORD, Process>;
Processes processes() {
    Handle snapshot(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0));
    if (snapshot.get() == INVALID_HANDLE_VALUE) return {};
    PROCESSENTRY32W entry{};
    entry.dwSize = sizeof(entry);
    Processes map;
    if (Process32FirstW(snapshot.get(), &entry)) {
        do {
            map.emplace(entry.th32ProcessID, Process{entry.th32ParentProcessID, entry.szExeFile});
        } while (Process32NextW(snapshot.get(), &entry));
    }
    return map;
}

std::wstring image(HANDLE process) {
    std::wstring name(32768, L'\0');
    DWORD size = static_cast<DWORD>(name.size());
    if (!QueryFullProcessImageNameW(process, 0, name.data(), &size)) return {};
    name.resize(size);
    return name;
}

bool sameFile(const std::wstring& a, const std::wstring& b) {
    return !a.empty() && !b.empty() && _wcsicmp(a.c_str(), b.c_str()) == 0;
}

bool eligibleImage(const std::wstring& path, const std::wstring& windows, const std::wstring& caller) {
    if (path.empty() || windows.empty() || caller.empty() || sameFile(path, caller)
        || !_wcsnicmp(path.c_str(), windows.c_str(), windows.size())) return false;
    const auto name = path.substr(path.find_last_of(L"\\/") + 1);
    for (const auto* exclude : {L"explorer.exe", L"ShellExperienceHost.exe", L"StartMenuExperienceHost.exe",
         L"SearchHost.exe", L"ApplicationFrameHost.exe", L"TextInputHost.exe", L"ctfmon.exe",
         L"RuntimeBroker.exe", L"SecurityHealthSystray.exe", L"dwm.exe", L"KuroCat.exe"})
        if (!_wcsicmp(name.c_str(), exclude)) return false;
    return true;
}

bool noCriticalOrExited(HANDLE process) {
    BOOL critical = TRUE;
    DWORD exitCode = 0;
    return IsProcessCritical(process, &critical) && !critical
        && GetExitCodeProcess(process, &exitCode) && exitCode == STILL_ACTIVE;
}

U64 workingSet(HANDLE process) {
    PROCESS_MEMORY_COUNTERS info{};
    if (!GetProcessMemoryInfo(process, &info, sizeof(info))) return 0;
    return info.WorkingSetSize;
}

struct Budget {
    U64 remaining;
    unsigned count = 0;
    bool room(U64 bytes) const {
        return count < maxTrims && bytes >= minWorkingSet && bytes <= remaining;
    }
    void debit(U64 bytes) { remaining -= bytes; ++count; }
};

// Check window ownership and state again just before trimming. In particular,
// do not trim a whole browser because only one of its windows is minimized.
struct CheckWindow {
    DWORD root;
    DWORD pid;
    bool safe;
};
BOOL CALLBACK preventVisible(HWND window, LPARAM param) {
    auto& check = *reinterpret_cast<CheckWindow*>(param);
    if (IsWindowVisible(window) && !IsIconic(window)) {
        const auto pid = owner(window);
        if (pid == check.root || pid == check.pid) { check.safe = false; return FALSE; }
    }
    return TRUE;
}
bool stillIdle(DWORD root, HWND minimized, DWORD pid) {
    CheckWindow check{root, pid, true};
    if (!EnumWindows(preventVisible, reinterpret_cast<LPARAM>(&check)) || !check.safe) return false;
    const DWORD foreground = owner(GetForegroundWindow());
    return foreground != root && foreground != pid && owner(minimized) == root
        && IsWindowVisible(minimized) && IsIconic(minimized);
}

unsigned userClean(U64 total) {
    const auto start = GetTickCount64();
    const auto me = identity(GetCurrentProcess());
    if (me.user.empty()) return 0;
    const auto list = processes();
    auto self = list.find(GetCurrentProcessId());
    if (self == list.end()) return 0;
    Handle caller(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, self->second.parent));
    if (!caller) return 0;
    const auto callerPath = image(caller.get());
    wchar_t system[MAX_PATH]{};
    const auto length = GetWindowsDirectoryW(system, MAX_PATH);
    if (!length || length >= MAX_PATH || callerPath.empty()) return 0;
    const std::wstring windows = std::wstring(system) + L"\\";
    WindowMap windowsByPid;
    if (!EnumWindows(collectWindow, reinterpret_cast<LPARAM>(&windowsByPid))) return 0;
    Budget budget{std::min<U64>(total / 12, 1536 * MiB)};
    auto stop = [&] {
        return budget.count >= maxTrims || budget.remaining < minWorkingSet
            || GetTickCount64() - start >= maxDurationMs;
    };
    for (const auto& [root, window] : windowsByPid) {
        if (stop()) break;
        if (window.visible || !window.minimized || root == GetCurrentProcessId()
            || root == self->second.parent || root == owner(GetForegroundWindow())) continue;
        const auto it = list.find(root);
        if (it == list.end()) continue;
        Handle main(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, root));
        if (!main || !noCriticalOrExited(main.get()) || !me.matches(identity(main.get()))) continue;
        const auto rootPath = image(main.get());
        if (!eligibleImage(rootPath, windows, callerPath)) continue;
        for (const auto& [pid, process] : list) {
            if (stop()) break;
            // Never enumerate arbitrary services as trim targets. Only the
            // minimized app and direct children with the same image qualify.
            if (pid != root && (process.parent != root || !sameFile(process.name, it->second.name))) continue;
            if (pid == GetCurrentProcessId() || pid == self->second.parent || pid == owner(GetForegroundWindow())) continue;
            auto visible = windowsByPid.find(pid);
            if (visible != windowsByPid.end() && (visible->second.visible || pid != root)) continue;
            Handle target(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA, FALSE, pid));
            if (!target || !noCriticalOrExited(target.get()) || !me.matches(identity(target.get()))
                || !sameFile(image(target.get()), rootPath)) continue;
            const U64 bytes = workingSet(target.get());
            if (!budget.room(bytes) || !stillIdle(root, window.minimized, pid)) continue;
            if (EmptyWorkingSet(target.get())) budget.debit(bytes);
        }
    }
    return budget.count;
}

#ifndef FEIMO_MEMORY_TEST
int run(bool clean) {
    const bool system = elevated();
    const Sample before = sample();
    unsigned completed = 0;
    if (clean && before.valid())
        completed = system ? systemClean() : userClean(before.total);
    if (completed) Sleep(180); // Let the memory manager update page accounting.
    const Sample after = completed ? sample() : before;
    const bool ok = before.valid() && after.valid() && before.total == after.total && (!clean || completed > 0);
    std::printf("{\"ok\":%s,\"mode\":\"%s\",\"completed\":%u,\"before\":%llu,\"after\":%llu,\"total\":%llu}\n",
        ok ? "true" : "false", system ? "system" : "user", completed,
        before.available, after.available, after.total);
    return 0;
}
#endif
} // namespace

#ifndef FEIMO_MEMORY_TEST
int wmain(int argc, wchar_t** argv) {
    if (argc != 2) return 64;
    if (!wcscmp(argv[1], L"--status")) return run(false);
    if (!wcscmp(argv[1], L"--clean")) return run(true);
    return 64;
}
#else
#include "test.inc"
#endif
