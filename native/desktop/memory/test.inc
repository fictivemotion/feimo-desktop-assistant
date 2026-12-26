// SPDX-License-Identifier: GPL-3.0-only
// Test target only. Never call either machine-wide or user-session policy.
#define CHECK(value) do { if (!(value)) { std::fprintf(stderr, "check failed: %s at %d\n", #value, __LINE__); return 1; } } while (0)
int wmain(int argc, wchar_t** argv) {
    if (argc == 2 && !wcscmp(argv[1], L"--allocate-test-pages")) {
        // A short-lived, privately spawned test instance owns every page.
        constexpr SIZE_T bytes = 64 * MiB;
        auto* pages = static_cast<volatile BYTE*>(VirtualAlloc(nullptr, bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE));
        CHECK(pages);
        for (SIZE_T offset = 0; offset < bytes; offset += 4096) pages[offset] = (BYTE)(offset / 4096);
        Sleep(1300);
        return 0;
    }
    CHECK(argc == 1);
    const auto status = sample();
    CHECK(status.valid());
    CHECK(!Sample{}.valid());
    const auto me = identity(GetCurrentProcess());
    CHECK(me.matches(identity(GetCurrentProcess())));
    Identity other = me;
    ++other.session;
    CHECK(!me.matches(other));
    CHECK(!me.matches({}));
    CHECK(!eligibleImage(L"C:\\Windows\\System32\\x.exe", L"C:\\WINDOWS\\", L"D:\\Feimo.exe"));
    CHECK(!eligibleImage(L"D:\\Feimo.exe", L"C:\\WINDOWS\\", L"D:\\feimo.exe"));
    CHECK(!eligibleImage(L"C:\\Alt\\explorer.exe", L"C:\\WINDOWS\\", L"D:\\Feimo.exe"));
    CHECK(eligibleImage(L"D:\\Editor\\app.exe", L"C:\\WINDOWS\\", L"D:\\Feimo.exe"));
    CHECK(!stillIdle(GetCurrentProcessId(), nullptr, GetCurrentProcessId()));
    Budget budget{128 * MiB};
    CHECK(!budget.room(31 * MiB) && !budget.room(129 * MiB));
    CHECK(budget.room(128 * MiB));
    budget.debit(100 * MiB);
    CHECK(!budget.room(32 * MiB));
    CHECK(workingSet(GetCurrentProcess()) > 0);
    CHECK(noCriticalOrExited(GetCurrentProcess()));
    wchar_t path[MAX_PATH]{};
    const DWORD size = GetModuleFileNameW(nullptr, path, MAX_PATH);
    CHECK(size && size < MAX_PATH);
    wchar_t arguments[] = L"FeimoMemoryTest.exe --allocate-test-pages";
    STARTUPINFOW start{};
    start.cb = sizeof(start);
    PROCESS_INFORMATION child{};
    CHECK(CreateProcessW(path, arguments, nullptr, nullptr, FALSE, CREATE_NO_WINDOW,
        nullptr, nullptr, &start, &child));
    Handle process(child.hProcess), thread(child.hThread);
    Handle target(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA, FALSE, child.dwProcessId));
    CHECK(target && GetProcessId(target.get()) == GetProcessId(process.get()));
    CHECK(me.matches(identity(target.get())) && noCriticalOrExited(target.get()));
    CHECK(sameFile(image(target.get()), image(GetCurrentProcess())));
    U64 before = 0;
    for (int i = 0; i < 95 && before < 64 * MiB; ++i) {
        Sleep(10);
        before = workingSet(target.get());
    }
    CHECK(before >= 64 * MiB && WaitForSingleObject(process.get(), 0) == WAIT_TIMEOUT);
    Sleep(55); // Let the child finish touching its final pages and go idle.
    before = workingSet(target.get());
    CHECK(before >= 64 * MiB);
    CHECK(EmptyWorkingSet(target.get()));
    Sleep(20);
    PROCESS_MEMORY_COUNTERS verified{};
    CHECK(GetProcessMemoryInfo(target.get(), &verified, sizeof(verified)));
    const U64 after = verified.WorkingSetSize;
    CHECK(WaitForSingleObject(process.get(), 0) == WAIT_TIMEOUT);
    CHECK(after < before); // A sleeping process can have zero resident pages.
    CHECK(WaitForSingleObject(process.get(), 3000) == WAIT_OBJECT_0);
    std::printf("FeimoMemory: policy checks passed, test child only: %llu -> %llu bytes.\n", before, after);
    return 0;
}
