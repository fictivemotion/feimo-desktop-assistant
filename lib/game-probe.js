'use strict';

// A filled work area is not a full monitor. Use the foreground window's
// own monitor, including those to the left of or above the primary display.
function coversMonitor(frame, monitor, maximized, caption) {
  if (!frame || !monitor || (maximized && caption)) return false;
  const [x, y, right, bottom] = monitor;
  return right > x && bottom > y && frame[0] <= x + 1 && frame[1] <= y + 1 &&
    frame[2] >= right - 1 && frame[3] >= bottom - 1;
}

const shellOrWeb = /^(?:WorkerW|Progman|Shell_(?:Secondary)?TrayWnd|NotifyIconOverflowWindow|TopLevelWindowForOverflowXamlIsland|Windows\.UI\.Core\.CoreWindow\.Desktop|Chrome_WidgetWin_\d+|MozillaWindowClass|ApplicationFrameWindow|PPTFrameClass|screenClass|OpusApp|XLMAIN|mpv|MediaPlayerClassicW|PotPlayer.*|VLC.*)$/i;
const otherApp = /^(?:explorer|dwm|lockapp|shellexperiencehost|searchhost|startmenuexperiencehost|gamebar(?:ftserver)?|steam(?:webhelper)?|epicgameslauncher|battle\.net|wegame|wallpaper\d*|obs(?:32|64)?|chrome|brave|chromium|msedge(?:webview2)?|firefox|opera|vivaldi|browser|iexplore|vlc|mpv|mpvnet|wmplayer|mediaplayer|potplayer.*|mpc-(?:hc|be).*|bilibili|kodi|powerpnt|wps|wpp|mstsc|msrdc|parsecd|sunshine|zoom|teams|code|codex|chatgpt|feimokeyboard|(?:斐墨|FeiMo)(?:助手(?:开源版)?)?|feimodock|feimostage|blender|unity|unrealeditor|godot)\.exe$/i;
const gameClass = /^(?:UnityWndClass|UnrealWindow|Valve001|Valve002|D3D Window|grcWindow|RiotWindowClass|TankWindowClass)$/i;
const gameExe = /^(?:overwatch|ntegame|htgame|borderlands3|cs2|csgo|dota2|league of legends|valorant-win64-shipping|r5apex(?:_dx12)?|pubg|tslgame|rainbowsix(?:_vulkan)?|wow(?:classic)?|starcraft(?: ii)?|warcraft iii|diablo (?:iii|iv)|genshinimpact|yuanshen|starrail|zenlesszonezero|bh3|eldenring|gta5(?:_enhanced)?|rdr2|cyberpunk2077|minecraft\.windows|robloxplayerbeta|witcher3|.*-win(?:32|64)(?:-shipping)?)\.exe$/i;
const library = /\\(?:steamapps\\common|xboxgames|epic games|gog games|wegameapps\\common_apps|riot games|hoyoplay\\games|game|games|游戏)\\/i;

function gameIdentity(executable, windowClass, exclusive = false) {
  const file = (executable || '').replaceAll('/', '\\');
  const name = file.slice(file.lastIndexOf('\\') + 1);
  if (shellOrWeb.test(windowClass) || otherApp.test(name) ||
      /(?:launcher|bootstrapper|crashreport|anti[-_ ]?cheat|updater|installer|overlay|webhelper|browser|setup|splash)/i.test(name) ||
      /\\(?:wallpaper_engine|wallpaper engine|steamvr|steamworks shared|lossless scaling|obs studio|virtual desktop)\\/i.test(file)) return false;
  if (gameClass.test(windowClass) || gameExe.test(name)) return true;
  if (/^javaw?\.exe$/i.test(name) && /^(?:GLFW30|LWJGL)$/i.test(windowClass)) return true;
  if (library.test(file) && /\.exe$/i.test(name)) return true;
  // Only QUNS_RUNNING_D3D_FULL_SCREEN counts. QUNS_BUSY includes ordinary
  // full-screen apps and slide shows. Defer the Shell query to unknown apps.
  return typeof exclusive === 'function' ? exclusive() : Boolean(exclusive);
}

function createGameProbe() {
  const idle = () => ({gamePid:0, foregroundPid:0});
  if (process.platform !== 'win32') return {sample:idle, alive:() => false};
  const koffi = require('koffi');
  const user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll');
  const foreground = user.func('void * __stdcall GetForegroundWindow()');
  const owner = user.func('uint32_t __stdcall GetWindowThreadProcessId(void *, _Out_ uint32_t *)');
  const visible = user.func('int __stdcall IsWindowVisible(void *)');
  const iconic = user.func('int __stdcall IsIconic(void *)');
  const maximized = user.func('int __stdcall IsZoomed(void *)');
  const style = user.func('int32_t __stdcall GetWindowLongW(void *, int)');
  const className = user.func('int __stdcall GetClassNameW(void *, void *, int)');
  const monitorFor = user.func('void * __stdcall MonitorFromWindow(void *, uint32_t)');
  const monitorInfo = user.func('int __stdcall GetMonitorInfoW(void *, void *)');
  const rect = user.func('int __stdcall GetWindowRect(void *, void *)');
  const attribute = koffi.load('dwmapi.dll').func('int __stdcall DwmGetWindowAttribute(void *, uint32_t, void *, uint32_t)');
  const notification = koffi.load('shell32.dll').func('int __stdcall SHQueryUserNotificationState(_Out_ int *)');
  const open = kernel.func('void * __stdcall OpenProcess(uint32_t, int, uint32_t)');
  const query = kernel.func('int __stdcall QueryFullProcessImageNameW(void *, uint32_t, void *, _Inout_ uint32_t *)');
  const exitCode = kernel.func('int __stdcall GetExitCodeProcess(void *, _Out_ uint32_t *)');
  const close = kernel.func('int __stdcall CloseHandle(void *)');
  const frame = new Int32Array(4), info = new Int32Array(10), screen = info.subarray(1,5);
  const name = Buffer.alloc(512), image = Buffer.alloc(65536);
  const games = new Map();
  let cachedPid = 0, cachedImage = '', expires = 0;
  function pidOf(hwnd) {
    const pid = [0];
    return hwnd && owner(hwnd, pid) ? pid[0] : 0;
  }
  function executable(pid) {
    const now = Date.now();
    if (pid === cachedPid && now < expires) return cachedImage;
    const handle = open(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
    if (!handle) return '';
    try {
      const size = [image.length / 2];
      if (!query(handle, 0, image, size)) return '';
      cachedImage = image.toString('utf16le',0,size[0]*2);
      cachedPid = pid; expires = now + 3000;
      return cachedImage;
    } finally { close(handle); }
  }
  function exclusive() {
    const state = [0];
    return notification(state) === 0 && state[0] === 3;
  }
  function sample() {
    const hwnd = foreground(), pid = pidOf(hwnd);
    const out = {foregroundPid:pid, gamePid:0};
    if (!pid || pid === process.pid || !visible(hwnd) || iconic(hwnd)) return out;
    const count = className(hwnd,name,256);
    const cls = name.toString('utf16le',0,count*2);
    if (!count || shellOrWeb.test(cls)) return out;
    const monitor = monitorFor(hwnd,0);
    info[0] = info.byteLength;
    if (!monitor || !monitorInfo(monitor,info)) return out;
    if (attribute(hwnd,9,frame,frame.byteLength) !== 0 && !rect(hwnd,frame)) return out;
    const caption = (style(hwnd,-16) & 0xc00000) === 0xc00000;
    if (!coversMonitor(frame,screen,maximized(hwnd),caption)) return out;
    if (!gameIdentity(executable(pid),cls,exclusive) || pidOf(hwnd) !== pid) return out;
    // For protected games we can still check ownership of the last window.
    games.set(pid,hwnd);
    if (games.size > 16) games.delete(games.keys().next().value);
    out.gamePid = pid;
    return out;
  }
  function alive(pid) {
    if (!Number.isInteger(pid) || pid <= 0 || pid > 0xffffffff) return false;
    const handle = open(0x1000,0,pid);
    let running;
    try {
      const status = [0];
      running = handle && exitCode(handle,status) ? status[0] === 259 : pidOf(games.get(pid)) === pid;
    } finally { if (handle) close(handle); }
    if (!running) games.delete(pid);
    return running;
  }
  return { sample, alive };
}

module.exports = { createGameProbe, coversMonitor, gameIdentity };
