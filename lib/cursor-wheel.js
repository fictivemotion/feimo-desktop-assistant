'use strict';

// Raw Input registrations are per process, not per BrowserWindow. Never
// replace another consumer and never suppress legacy mouse messages.
const WM_INPUT = 0x00ff, RID_INPUT = 0x10000003;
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

// Notify only vertical wheel direction. No keyboard registration, global
// hook, polling or renderer access to raw packets. Failure is non-fatal.
function watchWheel(win, onWheel, api) {
  let hooked = false, registered = false, stopped = false;
  let device;
  function mouseRegistration() {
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
      if (usage === 0 || usage === 2) return slots.subarray(p, p + device.length);
    }
    return null;
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    try {
      const current = registered && mouseRegistration();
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
    device = Buffer.alloc(8 + hwnd.length);
    device.writeUInt16LE(1); // Generic Desktop
    device.writeUInt16LE(2, 2); // Mouse
    device.writeUInt32LE(RIDEV_INPUTSINK, 4);
    hwnd.copy(device, 8);
    if (mouseRegistration() !== null) return noop;

    // RAWINPUTHEADER contains two DWORDs and two pointer-sized fields.
    // RAWMOUSE is 24 bytes, with the button union DWORD-aligned at +4.
    const header = 8 + 2 * hwnd.length;
    const packet = Buffer.alloc(header + 24), size = Buffer.alloc(4);
    win.hookWindowMessage(WM_INPUT, (_wParam, lParam) => {
      if (stopped || !registered) return;
      try {
        const handle = hwnd.length === 8 ? lParam.readBigUInt64LE() : lParam.readUInt32LE();
        size.writeUInt32LE(packet.length);
        if (api.read(handle, RID_INPUT, packet, size, header) !== packet.length ||
            packet.readUInt32LE(0) !== 0 || packet.readUInt32LE(4) !== packet.length ||
            !(packet.readUInt16LE(header + 4) & RI_MOUSE_WHEEL)) return;
        const delta = packet.readInt16LE(header + 6);
        if (delta) onWheel(Math.sign(delta));
      } catch {}
    });
    hooked = true;
    registered = !!api.register(device, 1, device.length);
    if (!registered) stop();
    else win.once('closed', stop);
  } catch { stop(); }
  return stop;
}

module.exports = {watchWheel};
