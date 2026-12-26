// Included after FeimoSettings.hpp. Game mode is transient host state.
static void feimoSyncGameMode(AppState& app, bool startup = false) {
    static ULONGLONG nextCheck = 0;
    auto now = GetTickCount64();
    if (!startup && now < nextCheck) return;
    nextCheck = now + 100;
    static const auto marker = feimo::bridgeDir() / L"game-mode";
    const bool active = GetFileAttributesW(marker.c_str()) != INVALID_FILE_ATTRIBUTES;
    if (!startup && app.feimoGameMode == active) return;
    app.feimoGameMode = active;
    if (!app.menuOwnerHwnd) return;
    if (active) {
        if (!startup) UnregisterHotKey(app.menuOwnerHwnd, HOTKEY_CLICKTHROUGH_ID);
    } else {
        RegisterHotKey(app.menuOwnerHwnd, HOTKEY_CLICKTHROUGH_ID, MOD_CONTROL | MOD_ALT | MOD_SHIFT | MOD_NOREPEAT, 'P');
    }
}
