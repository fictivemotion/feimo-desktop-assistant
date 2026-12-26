'use strict';

// Apply only to the throwaway, checksum-verified v1.8.0 source tree.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const src = path.join(process.argv[2], 'windows', 'src');
const read = name => fs.readFileSync(path.join(src, name), 'utf8').replace(/\r\n/g, '\n');
const write = (name, text) => fs.writeFileSync(path.join(src, name), text);

let main = read('main.cpp');
if (createHash('sha256').update(main).digest('hex') !== '9822230696f9512c0c30ede5af84b1e63fe05237dca0fc90b2b1269472509906') {
  throw new Error('Unexpected KuroCat main.cpp');
}

function once(anchor, replacement) {
  if (main.indexOf(anchor) < 0 || main.indexOf(anchor) !== main.lastIndexOf(anchor)) {
    throw new Error('Expected one KuroCat integration point: ' + anchor);
  }
  main = main.replace(anchor, () => replacement);
}
function section(start, end, replacement = '') {
  const from = main.indexOf(start);
  const to = main.indexOf(end, from + start.length);
  if (from < 0 || to <= from) throw new Error('KuroCat integration region missing: ' + start);
  main = main.slice(0, from) + replacement + main.slice(to);
}

// Only the host manages startup, updates and settings. Remove the network,
// self-replacement and tray code, including legacy update window messages.
section('bool isAutoStartEnabled() {', 'void showTrayBalloon(',
  'bool isAutoStartEnabled() { return false; }\nbool setAutoStartEnabled(bool) { return false; }\n');
section('// Release page shown when', 'constexpr UINT WM_TRAYICON', 'constexpr const wchar_t* UPDATE_PAGE_URL = L"";\n');
section('std::string extractVersionFromHtml(', 'void enableBestDpiAwareness()');
section('struct UpdateCheckThreadParams {', 'void fillTrayTipText(', 'void startInAppUpdate(AppState&) {}\n');
section('void registerTrayIcon(AppState& app) {', 'HICON createCatIcon(int size) {',
  'void registerTrayIcon(AppState&) {}\nvoid updateTrayTip(AppState&) {}\nvoid ensureTrayIcon(AppState&) {}\n');
section('void handleUpdateCheckResult(', 'enum { PadPicker = 201', '#include "FeimoSettings.hpp"\n#include "FeimoBedtimeLamp.hpp"\n#include "FeimoGameMode.hpp"\n\n' +
  'void showContextMenu(AppState& app, POINT) {\n    if (app.settings.isEditMode) feimo::edit(app, false);\n    feimo::openSettings();\n}\n\n');
section('        case WM_UPDATE_CHECK_DONE: {', '        case WM_ERASEBKGND:');
section('/// Native Win32 self-update handler', 'static bool isWideKeySound(');
section('    if (handleNativeSelfUpdateIfRequested()) {', '    const int myVersion');
once('        startAsyncUpdateCheck(app.menuOwnerHwnd, false, 2500);', '');
once('#pragma comment(lib, "winhttp.lib")', '');
once('#include <winhttp.h>', '');
once('#include <condition_variable>', '#include <condition_variable>\n#include <filesystem>\n#include <fstream>\n#include <sstream>');

// Independent overlay, single-instance guard and local profile.
once('L"KuroCatTrayOwnerClass"', 'L"FeimoPublicKeyboardTrayOwnerClass"');
once('L"KuroCatOverlayWindowClass"', 'L"FeimoPublicKeyboardOverlayWindowClass"');
once('L"Local\\\\KuroCatDesktopPetSingleInstance"', 'L"Local\\\\FeimoPublicKeyboardDesktopPetSingleInstance"');
once('    SetUnhandledExceptionFilter(kuroCrashFilter);', '    if (!feimo::hostRunning()) return 0;\n    SetUnhandledExceptionFilter(kuroCrashFilter);');
main = main.replaceAll('%ls\\\\KuroCat', '%ls\\\\FeimoPublicKeyboard');
once('    app.plugins.reload();', '    app.plugins.setDirectoryOverride(wideToUtf8(SkinLibrary::baseDir() + LR"(\\plugins)"));\n    app.plugins.reload();');
once('            app.changelogPending = true;\n            SetTimer(app.hwnd, TIMER_CHANGELOG, 1200, nullptr);',
  '            app.changelogPending = false;');
const marker = '    SetPropW(app.hwnd, L"FeimoKeyboardSettingsBridge", (HANDLE)1);';
once('    app.hwnd = replacement;', '    app.hwnd = replacement;\n' + marker);
once('    applyWindowScaleAndPosition(app, false);\n    DragAcceptFiles', marker + '\n    applyWindowScaleAndPosition(app, false);\n    DragAcceptFiles');

// Preserve native drawing, typing, mouse, skin loading and OBS integration.
const draw = '    CatRenderer::draw(g, app.physics, app.settings, activeSkin(app), activeKeyboardSkin(app));';
once(draw, draw + '\n    if (!app.settings.isEditMode && !app.settings.obsCaptureMode) feimo::drawActivity(g);');
once('        case InputEngine::WM_HOOK_KEY_EVENT:', [
  '        case WM_APP+0x3a1:',
  '            if (app && hwnd == app->hwnd && wParam <= 5) {',
  '                feimo::activity = static_cast<unsigned>(wParam);',
  '                app->forceRedraw = true;',
  '                app->nextFrameTime = nowSeconds();',
  '            }',
  '            return 0;',
  '        case InputEngine::WM_HOOK_KEY_EVENT:',
].join('\n'));

once('    bool hiddenByFullscreen = false;', '    bool hiddenByFullscreen = false;\n    bool feimoGameMode = false;');
once("        RegisterHotKey(app.menuOwnerHwnd, HOTKEY_CLICKTHROUGH_ID, MOD_CONTROL | MOD_ALT | MOD_SHIFT | MOD_NOREPEAT, 'P');",
  '        feimoSyncGameMode(app, true);');
once('if (app && wParam == HOTKEY_CLICKTHROUGH_ID)', 'if (app && !app->feimoGameMode && wParam == HOTKEY_CLICKTHROUGH_ID)');
once('                app->settings.isEditMode = !app->settings.isEditMode;\n            }\n            return 0;\n\n        case WM_LBUTTONDOWN:', [
  '                if (app->settings.isEditMode) feimo::edit(*app, false);',
  '                else if (wParam & MK_SHIFT) {',
  '                    if (!app->feimoGameMode) feimo::write(L"shift-tools", feimo::managedHost().bedtimeToken);',
  '                } else feimo::write(L"quick-tools", feimo::managedHost().bedtimeToken);',
  '            }',
  '            return 0;',
  '',
  '        case WM_LBUTTONDOWN:',
].join('\n'));
main = main.replaceAll('app.settings.fullClickThrough && !altHeld', 'app.settings.fullClickThrough && !app.feimoGameMode && !altHeld')
  .replaceAll('!app->settings.fullClickThrough || altHeld', '!app->settings.fullClickThrough || app->feimoGameMode || altHeld');
once('        if (!running) break;\n        renderIfDue(app);', [
  '        if (!running) break;',
  '        if (!feimo::hostRunning()) { quitApp(app); break; }',
  '        feimoSyncGameMode(app);',
  '        feimo::tick(app);',
  '        feimo::tickBedtimeLamp(app);',
  '        renderIfDue(app);',
].join('\n'));

const settings = read('CatPhysics.hpp');
const key = 'L"Software\\\\KuroCat"';
if (settings.split(key).length !== 5) throw new Error('Unexpected registry paths');
const library = read('SkinLibrary.hpp').replaceAll('%APPDATA%\\\\KuroCat\\\\keyboards', 'profile\\\\keyboards');
const start = library.indexOf('    static std::wstring baseDir() {');
const end = library.indexOf('    static std::wstring& customDir() {');
if (start < 0 || end <= start) throw new Error('Unexpected skin storage path');
if (/https?:\/\/|WinHttp[A-Z]|--apply-update|--cleanup-update/.test(main)) {
  throw new Error('Unexpected standalone network or updater entry point');
}
write('CatPhysics.hpp', settings.replaceAll(key, 'feimoProfileKey()').replace('enum class CatCoatTheme', '#include "FeimoProfile.hpp"\n\nenum class CatCoatTheme'));
write('SkinLibrary.hpp', library.slice(0, start) + [
  '    static std::wstring baseDir() {',
  '        wchar_t exe[32768] = {};',
  '        GetModuleFileNameW(nullptr, exe, ARRAYSIZE(exe));',
  '        const std::wstring file(exe);',
  '        return file.substr(0, file.find_last_of(LR"(\\/)")) + LR"(\\profile)";',
  '    }',
  '',
].join('\n') + library.slice(end));
for (const name of ['FeimoBedtimeLamp.hpp', 'FeimoSettings.hpp', 'FeimoProfile.hpp', 'FeimoGameMode.hpp']) {
  fs.copyFileSync(path.join(__dirname, name), path.join(src, name));
}
// Brand only displayed labels. Keep the upstream parser, extensions, IPC
// identifiers, window classes, copyright and attribution intact.
const brand = 'FeiMo 小猫键盘';
const literals = /"(?:\\.|[^"\\\n])*"/g;
function label(literal) {
  return literal.replace(/\bKuroCat\b/g, brand);
}
main = main
  .replace('L"KuroCatTray"', 'L"' + brand + '"')
  .replace('KuroCat \\u9ED1\\u732B\\u952E\\u76D8\\u684C\\u5BA0', brand)
  .replace('KuroCat \\u9ED1\\u732B\\u684C\\u5BA0', brand)
  .replace(/L"(?:\\.|[^"\\\n])*"/g, literal => label(literal)
    .replace(' (*.kurocat)', '') // preserve the hidden filter after the NUL
    .replace('把 .kurocat 文件', '把皮肤文件')
    .replace(' .kurocat 文件', '皮肤文件')
    .replace(' .kurocat 皮肤', '皮肤')
    .replace('a .kurocat file', 'a skin file')
    .replace('a .kurocat Skin File', 'a Skin File')
    .replace('a .kurocat skin', 'a skin')
    .replace('selected .kurocat skin', 'selected skin')
    .replace('файл .kurocat', 'файл скина')
    .replace(' .kurocat', ''));
if (!main.includes('OVERLAY_CLASS, L"' + brand + '"') ||
    !main.includes('L"FeimoKeyboardSettingsBridge"') ||
    !main.includes('\\0*.kurocat\\0') ||
    !main.includes('L".kurocat"')) {
  throw new Error('Unexpected keyboard pet labels or integration markers');
}
write('main.cpp', main);
for (const file of ['../../shared/KeyboardSkinSpec.hpp', '../../shared/SkinSpec.hpp']) {
  write(file, read(file).replace(literals, label));
}

const rc = read('../resource.rc')
  .replace('KuroCat Open Source Project', 'FeiMo')
  .replace('KuroCat Desktop Keyboard Pet', brand)
  .replace('"InternalName", "KuroCat', '"InternalName", "FeiMoKeyboard')
  .replace('"OriginalFilename", "KuroCat.exe', '"OriginalFilename", "FeiMoKeyboard.exe')
  .replace('"ProductName", "KuroCat', '"ProductName", "' + brand);
if (rc.includes('KuroCat') || !rc.includes('chanke17 (MIT License)')) {
  throw new Error('Unexpected keyboard pet file metadata');
}
write('../resource.rc', '#pragma code_page(65001)\n' + rc);
write('../app.manifest', read('../app.manifest').replace('KuroCat Desktop Keyboard Pet', brand));
