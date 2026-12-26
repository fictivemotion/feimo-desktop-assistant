'use strict';

// Raw Input registrations are per process, not per BrowserWindow. Never
// replace another consumer and never suppress legacy mouse messages.
const WM_INPUT = 0x00ff, RID_INPUT = 0x10000003, RID_HEADER = 0x10000005;
const RIDEV_INPUTSINK = 0x100, RIDEV_REMOVE = 1, RI_MOUSE_WHEEL = 0x400;
const noop = () => {};
let bindings;
function user32() {
  if (process.platform !== 'win32') return null;
  if (!bindings) {
    const user = require('koffi').load('user32.dll');
    bindings = {
      list: user.func('uint32_t __stdcall GetRegisteredRawInputDevices(void *, void *, uint32_t)'),
      register: user.func('int __stdcall RegisterRawInputDevices(void *, uint32_t, uint32_t)'),
      read: user.func('uint32_t __stdcall GetRawInputData(uintptr_t, uint32_t, void *, void *, uint32_t)'),
    };
  }
  return bindings;
}

// With text avoidance enabled we also need an anonymous keyboard pulse.
// Check the device type first. Never request a keyboard body or a key code.
function watchWheel(win, onWheel, api, onKeyboard) {
  let hooked = false, stopped = false;
  const owned = [];
  function registration(device) {
    // Treat any error (including overflow), wildcard or excluded usage as
    // occupied. The bounded query runs only at startup and shutdown.
    const slots = Buffer.alloc(64 * device.length), count = Buffer.alloc(4);
    count.writeUInt32LE(64);
    const n = api.list(slots, count, device.length);
    if (n < 0 || n > 64 || !Number.isInteger(n)) return false;
    for (let i = 0; i < n; ++i) {
      const p = i * device.length;
      if (slots.readUInt16LE(p) !== 1) continue;
      const usage = slots.readUInt16LE(p + 2);
      if (usage === 0 || usage === device.readUInt16LE(2)) return slots.subarray(p, p + device.length);
    }
    return null;
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    if (onKeyboard) onKeyboard.raw=false;
    for (const device of owned.reverse()) try {
      const current = registration(device);
      if (current && device.equals(current)) {
        const remove = Buffer.alloc(device.length);
        device.copy(remove, 0, 0, 4);
        remove.writeUInt32LE(RIDEV_REMOVE, 4); // hwndTarget must be NULL
        api.register(remove, 1, remove.length);
      }
    } catch {}
    try { if (hooked && !win.isDestroyed()) win.unhookWindowMessage(WM_INPUT); } catch {}
    win?.removeListener?.('closed', stop);
  }
  try {
    api ??= user32();
    if (!api || typeof onWheel !== 'function' || !win || win.isDestroyed() ||
        win.isWindowMessageHooked(WM_INPUT)) return noop;
    const hwnd = win.getNativeWindowHandle();
    if (!Buffer.isBuffer(hwnd) || (hwnd.length !== 4 && hwnd.length !== 8) ||
        hwnd.equals(Buffer.alloc(hwnd.length))) return noop;
    function claim(usage) {
      const device = Buffer.alloc(8 + hwnd.length);
      device.writeUInt16LE(1); // Generic Desktop
      device.writeUInt16LE(usage, 2);
      device.writeUInt32LE(RIDEV_INPUTSINK, 4);
      hwnd.copy(device, 8);
      if (registration(device) !== null || !api.register(device, 1, device.length)) return false;
      owned.push(device);
      return true;
    }

    // RAWINPUTHEADER contains two DWORDs and two pointer-sized fields.
    // RAWMOUSE is 24 bytes, with the button union DWORD-aligned at +4.
    const header = 8 + 2 * hwnd.length;
    const packet = Buffer.alloc(header + 24), size = Buffer.alloc(4), meta = Buffer.alloc(header);
    const mouse = claim(2);
    if (onKeyboard) onKeyboard.raw = claim(6);
    if (!owned.length) return noop;
    win.hookWindowMessage(WM_INPUT, (_wParam, lParam) => {
      if (stopped) return;
      try {
        const handle = hwnd.length === 8 ? lParam.readBigUInt64LE() : lParam.readUInt32LE();
        if (onKeyboard) {
          size.writeUInt32LE(header);
          if (api.read(handle, RID_HEADER, meta, size, header) !== header) return;
          const type = meta.readUInt32LE();
          if (type === 1 && onKeyboard.raw) { onKeyboard(); return; }
          if (type !== 0 || !mouse) return;
        }
        size.writeUInt32LE(packet.length);
        if (api.read(handle, RID_INPUT, packet, size, header) !== packet.length ||
            packet.readUInt32LE(0) !== 0 || packet.readUInt32LE(4) !== packet.length ||
            !(packet.readUInt16LE(header + 4) & RI_MOUSE_WHEEL)) return;
        const delta = packet.readInt16LE(header + 6);
        if (delta) onWheel(Math.sign(delta));
      } catch {}
    });
    hooked = true;
    win.once('closed', stop);
  } catch { stop(); }
  return stop;
}

module.exports = {watchWheel};
