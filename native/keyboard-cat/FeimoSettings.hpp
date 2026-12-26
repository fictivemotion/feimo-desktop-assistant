// Included in KuroCat's main translation unit after its settings helpers.
namespace feimo {
const std::filesystem::path& bridgeDir() {
    static const auto dir = [] {
        wchar_t exe[MAX_PATH] = {};
        GetModuleFileNameW(nullptr, exe, MAX_PATH);
        auto folder = std::filesystem::path(exe).parent_path() / L"bridge";
        std::error_code error;
        std::filesystem::create_directories(folder, error);
        return folder;
    }();
    return dir;
}

void write(const wchar_t* name, const std::string& data) {
    auto target = bridgeDir() / name;
    auto temporary = target;
    temporary += L".tmp";
    { std::ofstream file(temporary, std::ios::binary); file << data; }
    MoveFileExW(temporary.c_str(), target.c_str(), MOVEFILE_REPLACE_EXISTING);
}

void openSettings() { write(L"open-settings", "1"); }

// Focus, microphone, processing, attention and completion. Idle has no extra layer.
unsigned activity = 0;
void drawActivity(Gdiplus::Graphics& graphics) {
    if (!activity || activity > 5) return;
    const DWORD colors[] = {0,0xffad9bff,0xff63ddc5,0xff8cbeff,0xffffae66,0xff78dd91};
    Gdiplus::SolidBrush shell{Gdiplus::Color(225,31,33,45)};
    Gdiplus::SolidBrush dot{Gdiplus::Color(colors[activity])};
    float size = CatPhysics::CanvasWidth * .034f;
    float x = CatPhysics::CanvasWidth * .71f, y = CatPhysics::CanvasHeight * .17f;
    auto state = graphics.Save();
    graphics.SetSmoothingMode(Gdiplus::SmoothingModeAntiAlias);
    graphics.FillEllipse(&shell,x-size*.24f,y-size*.24f,size*1.48f,size*1.48f);
    graphics.FillEllipse(&dot,x,y,size,size);
    graphics.Restore(state);
}

struct ManagedHost {
    HANDLE process = nullptr;
    std::string bedtimeToken;
};

const ManagedHost& managedHost() {
    static const auto host = [] {
        DWORD pid = 0;
        ManagedHost result;
        std::ifstream stream(bridgeDir() / L"active");
        stream >> pid >> result.bedtimeToken;
        if (pid) result.process = OpenProcess(SYNCHRONIZE, FALSE, pid);
        return result;
    }();
    return host;
}

bool hostRunning() {
    const auto active = bridgeDir() / L"active";
    const auto host = managedHost().process;
    if (!host || WaitForSingleObject(host, 0) != WAIT_TIMEOUT) return false;
    static ULONGLONG checkedAt = 0;
    static bool enabled = true;
    const auto now = GetTickCount64();
    if (!checkedAt || now - checkedAt >= 250) {
        checkedAt = now;
        enabled = GetFileAttributesW(active.c_str()) != INVALID_FILE_ATTRIBUTES;
    }
    return enabled;
}

std::string quote(const std::string& value) {
    std::string result = "\"";
    for (unsigned char c : value) {
        if (c == '\\' || c == '"') result += '\\';
        if (c >= 0x20) result += static_cast<char>(c);
    }
    return result + '"';
}

// These flags have no secondary runtime effects beyond saving the settings.
struct Flag { const char* name; bool CatSettings::*member; };
constexpr Flag flags[] = {
    {"whiteOutline", &CatSettings::whiteOutline}, {"flipHorizontal", &CatSettings::flipHorizontal},
    {"enableDragAnimation", &CatSettings::enableDragAnimation}, {"enableAnger", &CatSettings::enableAnger},
    {"petInteraction", &CatSettings::petInteraction}, {"showKeyBadges", &CatSettings::showKeyBadges},
    {"showMouseBadges", &CatSettings::showMouseBadges}, {"showKeyLegends", &CatSettings::showKeyLegends},
    {"keyboardMarquee", &CatSettings::keyboardMarquee}, {"levelKeyboard", &CatSettings::levelKeyboard},
    {"footEasterEgg", &CatSettings::footEasterEgg}, {"tailEasterEgg", &CatSettings::tailEasterEgg},
    {"alwaysOnTop", &CatSettings::alwaysOnTop}, {"autoHideFullscreen", &CatSettings::autoHideFullscreen},
    {"fullClickThrough", &CatSettings::fullClickThrough}, {"autoHeadphonesOnMusic", &CatSettings::autoHeadphonesOnMusic},
    {"obsHideDesktop", &CatSettings::obsHideDesktop},
    {"runAsAdmin", &CatSettings::runAsAdmin},
};

template<class Library>
void writeLibrary(std::ostream& out, const Library& items) {
    out << '[';
    bool first = true;
    for (const auto& item : items) {
        if (!first) out << ',';
        first = false;
        out << "{\"id\":" << quote(item.id) << ",\"name\":" << quote(item.name) << '}';
    }
    out << ']';
}

std::string state(const AppState& app) {
    const auto& s = app.settings;
    std::ostringstream out;
    out << std::boolalpha << '{';
    for (const auto& flag : flags) out << quote(flag.name) << ':' << s.*(flag.member) << ',';
    out << "\"isEnglish\":" << (s.language == UI_LANG_EN) << ',';
    out << "\"autoStart\":" << isAutoStartEnabled()
        << ",\"visible\":" << app.isVisible << ",\"isElevated\":" << app.isElevated
        << ",\"edit\":" << s.isEditMode << ",\"scale\":" << std::lround(s.scale * 100)
        << ",\"rotation\":" << std::lround(s.rotationDeg)
        << ",\"coat\":" << static_cast<int>(s.coatTheme)
        << ",\"keyboard\":" << static_cast<int>(s.keyboardTheme)
        << ",\"eye\":" << static_cast<int>(s.eyeTheme)
        << ",\"tablet\":" << s.tabletMode << ",\"obs\":" << s.obsCaptureMode
        << ",\"customSkin\":" << quote(s.customSkin) << ",\"customKeyboard\":" << quote(s.customKeyboard)
        << ",\"skinsDirectory\":" << quote(wideToUtf8(SkinLibrary::dir()))
        << ",\"keyboardsDirectory\":" << quote(wideToUtf8(KeyboardSkinLibrary::directory()))
        << ",\"keystrokes\":" << app.input.totalKeystrokesToday
        << ",\"petSessions\":" << app.physics.totalPetSessions << ",\"skins\":";
    writeLibrary(out, app.skins.skins);
    out << ",\"keyboards\":";
    writeLibrary(out, app.kbLibrary.skins);
    out << '}';
    return out.str();
}

double editUntil = 0;

void edit(AppState& app, bool enabled) {
    app.settings.isEditMode = enabled;
    editUntil = enabled ? nowSeconds() + 30.0 : 0;
    if (enabled) {
        if (!app.isVisible) setPetVisible(app, true);
        return;
    }
    app.activeResizeCorner = -1;
    app.isRotating = false;
    if (app.isDragging) {
        app.isDragging = false;
        app.dragMouseButton = 0;
        app.physics.setDragging(false);
    }
    if (GetCapture() == app.hwnd) ReleaseCapture();
    RECT bounds = {};
    if (GetWindowRect(app.hwnd, &bounds)) {
        app.settings.posX = bounds.left;
        app.settings.posY = bounds.top;
    }
    app.settings.saveToRegistry();
}

bool number(const std::string& value, int low, int high, int& out) {
    if (value.empty() || value.size() > 6) return false;
    char* end = nullptr;
    const long v = std::strtol(value.c_str(), &end, 10);
    if (*end || v < low || v > high) return false;
    out = static_cast<int>(v);
    return true;
}

std::string set(AppState& app, const std::string& key, const std::string& value) {
    auto& s = app.settings;
    const bool on = value == "true";
    if (key == "isEnglish") {
        if (!on && value != "false") return "设置格式无效";
        s.language = on ? UI_LANG_EN : UI_LANG_ZH;
        kuro_i18n::currentLanguage() = s.language;
        s.saveToRegistry();
        return {};
    }
    for (const auto& flag : flags) {
        if (key != flag.name) continue;
        if (!on && value != "false") return "设置格式无效";
        s.*(flag.member) = on;
        s.saveToRegistry();
        if (key == "levelKeyboard") KeyboardLayout::levelKeyboard() = on;
        if (key == "alwaysOnTop") applyWindowScaleAndPosition(app, false, true);
        if (key == "obsHideDesktop") applyOBSMode(app);
        if (key == "autoHeadphonesOnMusic" && !on) app.physics.isMusicPlaying = false;

        if (key == "autoHideFullscreen") {
            app.nextHousekeepingTime = 0.0;
            if (!on && app.hiddenByFullscreen) {
                app.hiddenByFullscreen = false;
                if (app.isVisible) { ShowWindow(app.hwnd, SW_SHOWNOACTIVATE); assertTopmost(app); }
            }
        }
        return {};
    }
    if (key == "autoStart") { setAutoStartEnabled(on); return {}; }
    if (key == "visible") { if (!on && s.isEditMode) edit(app, false); setPetVisible(app, on); return {}; }
    if (key == "edit") { edit(app, on); return {}; }
    int v = 0;
    if (key == "scale" && number(value, 45, 250, v)) {
        s.scale = v / 100.f;
        applyWindowScaleAndPosition(app, true, true);
    } else if (key == "rotation" && number(value, -180, 180, v)) {
        s.rotationDeg = static_cast<float>(v);
    } else if (key == "eye" && number(value, 0, 6, v)) {
        s.overrideSkinIris = true;
        s.eyeTheme = static_cast<EyeColorTheme>(v);
    } else if (key == "coat" && number(value, 0, 5, v)) {
        constexpr EyeColorTheme eyes[] = {EyeColorTheme::NeonChartreuse, EyeColorTheme::SiameseBlue,
            EyeColorTheme::ReferenceHazel, EyeColorTheme::WarmAmber, EyeColorTheme::SoftAmber, EyeColorTheme::OliveGold};
        s.customSkin.clear();
        s.overrideSkinIris = false;
        s.coatTheme = static_cast<CatCoatTheme>(v);
        s.eyeTheme = eyes[v];
    } else if (key == "keyboard" && number(value, 0, 2, v)) {
        s.customKeyboard.clear();
        s.keyboardTheme = static_cast<KeyboardTheme>(v);
    } else if (key == "tablet" && number(value, 0, 2, v)) {
        s.tabletMode = v;
    } else if (key == "obs" && number(value, 0, 2, v)) {
        s.obsCaptureMode = v;
        if (!v) s.obsHideDesktop = false;
        applyOBSMode(app);
    } else if (key == "customSkin" && app.skins.find(value)) {
        s.customSkin = value;
        s.overrideSkinIris = false;
    } else if (key == "customKeyboard" && app.kbLibrary.find(value)) {
        s.customKeyboard = value;
    } else {
        return "这个设置值不可用";
    }
    s.saveToRegistry();
    return {};
}

std::string command(AppState& app, const std::string& verb, const std::string& key, const std::string& value) {
    if (verb == "get" || verb == "quit" || verb == "restartAdmin") return {};
    if (verb == "set") return set(app, key, value);
    if (verb == "resetPosition") {
        app.settings.scale = 1.f;
        app.settings.rotationDeg = 0.f;
        app.settings.flipHorizontal = false;
        app.settings.posX = app.settings.posY = -99999;
        applyWindowScaleAndPosition(app, false, true);
        return {};
    }
    if (verb == "skinsDirectory") {
        const auto directory = utf8ToWide(value);
        std::error_code error;
        if (!directory.empty() && !std::filesystem::is_directory(directory, error)) return "所选皮肤目录不存在";
        applySkinsDirectory(app, directory);
        return {};
    }
    if (verb == "import") {
        const auto file = utf8ToWide(value);
        auto& s = app.settings;
        std::string id, reason;
        if (key == "skin" && hasExtensionIgnoreCase(file, L"kurocat")) {
            if (!app.skins.importFile(file, id, reason)) return reason.empty() ? "皮肤导入失败" : reason;
            s.customSkin = id;
            s.overrideSkinIris = false;
        } else if (key == "keyboard" && KeyboardSkinLibrary::looksLikeKeyboardFile(file)) {
            if (!app.kbLibrary.importFile(file, id, reason)) return reason.empty() ? "键盘导入失败" : reason;
            s.customKeyboard = id;
        } else return "请选择对应的皮肤或键盘文件";
        s.saveToRegistry();
        return {};
    }
    if (verb == "renameSkin") {
        std::string id, reason;
        if (value.empty() || value.size() > 160 || !app.skins.rename(key, value, id, reason))
            return reason.empty() ? "无法重命名皮肤" : reason;
        if (app.settings.customSkin == key) app.settings.customSkin = id;
        app.settings.saveToRegistry();
        return {};
    }
    if (verb == "removeSkin" || verb == "removeKeyboard") {
        auto& selected = verb == "removeSkin" ? app.settings.customSkin : app.settings.customKeyboard;
        const bool ok = verb == "removeSkin" ? app.skins.remove(key) : app.kbLibrary.remove(key);
        if (!ok) return "无法删除所选资源";
        if (selected == key) selected.clear();
        app.settings.saveToRegistry();
        return {};
    }
    return "未知的桌宠操作";
}

void tick(AppState& app) {
    const double now = nowSeconds();
    if (app.settings.isEditMode) {
        if ((app.isDragging || app.isRotating || app.activeResizeCorner >= 0) && (GetAsyncKeyState(VK_LBUTTON) & 0x8000)) {
            editUntil = now + 30.0;
        }
        if ((GetAsyncKeyState(VK_ESCAPE) & 0x8000) || now >= editUntil) edit(app, false);
    }
    static double nextPoll = 0.0;
    if (now < nextPoll) return;
    nextPoll = now + 0.12;
    const auto file = bridgeDir() / L"request";
    std::error_code ignored;
    if (std::filesystem::file_size(file, ignored) > 34000) return;
    std::ifstream in(file, std::ios::binary);
    if (!in) return;
    std::string id, verb, key, value;
    std::getline(in, id);
    std::getline(in, verb);
    std::getline(in, key);
    std::getline(in, value);
    in.close();
    std::filesystem::remove(file, ignored);
    if (id.size() > 48 || verb.size() > 64 || key.size() > 512 || value.size() > 32768) return;
    const auto error = command(app, verb, key, value);
    write(L"reply", "{\"id\":" + quote(id) + ",\"error\":" + quote(error) + ",\"state\":" + state(app) + '}');
    if (verb == "quit") quitApp(app);
    if ((verb == "restartAdmin" || (verb == "set" && key == "runAsAdmin" && value == "true")) && !app.isElevated &&
        relaunchSelfElevated(L"--takeover --no-elevate")) quitApp(app);
}
} // namespace feimo
