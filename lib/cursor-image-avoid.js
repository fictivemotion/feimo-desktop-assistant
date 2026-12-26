'use strict';

// The native cursor position and the caret rectangle are compared in
// physical screen coordinates only. No application text is requested.
function textProbe() {
  if (process.platform === 'win32') {
    try {
      const user = require('koffi').load('user32.dll');
      const load = user.func('uintptr_t __stdcall LoadCursorW(uintptr_t, uintptr_t)');
      const cursor = user.func('int __stdcall GetCursorInfo(void *)');
      const thread = user.func('int __stdcall GetGUIThreadInfo(uint32_t, void *)');
      const toScreen = user.func('int __stdcall ClientToScreen(uintptr_t, void *)');
      let beam = load(0,32513); // IDC_IBEAM
      const ptr = process.arch === 'ia32' ? 4 : 8;
      const handle = (buf, at) => ptr === 8 ? buf.readBigUInt64LE(at) : BigInt(buf.readUInt32LE(at));
      const icon = Buffer.alloc(16 + ptr), info = Buffer.alloc(24 + 6*ptr);
      icon.writeUInt32LE(icon.length);info.writeUInt32LE(info.length);
      const caret = info.subarray(8 + 6*ptr);
      return checkCaret => {
        if (!cursor(icon) || !(icon.readUInt32LE(4) & 1)) return false;
        if (beam && handle(icon,8) === BigInt(beam)) return true;
        if (checkCaret) { beam=load(0,32513);if(beam && handle(icon,8)===BigInt(beam))return true; }
        if (!checkCaret || !thread(0,info)) return false;
        const owner = handle(info,8 + 5*ptr);
        if (!owner || caret.readInt32LE(12) <= caret.readInt32LE(4)) return false;
        if (!toScreen(owner,caret) || !toScreen(owner,caret.subarray(8))) return false;
        const x = icon.readInt32LE(8 + ptr), y = icon.readInt32LE(12 + ptr);
        const tolerance = Math.max(5, Math.min(22, (caret.readInt32LE(12) - caret.readInt32LE(4)) / 2));
        return x >= caret.readInt32LE() - tolerance && x <= caret.readInt32LE(8) + tolerance &&
          y >= caret.readInt32LE(4) - 3 && y <= caret.readInt32LE(12) + 3;
      };
    } catch { /* Other systems still support the button gestures. */ }
  }
  return () => false;
}

class TextAvoidance {
  constructor() {
    this.hidden = this.manual = this.locked = this.bypass = false;
    this.inside = this.outside = this.press = null;
    this.from = this.start = 0;
  }

  get dragging() { return !!this.press?.dragged && !this.manual; }

  sample(now, point, left, text) {
    if (!this.press?.handled && this.outside != null && now - this.outside >= 260) this.bypass = false;
    if (text) {
      this.inside ??= now;
      this.outside = null;
    } else {
      this.inside = null;
      this.outside ??= now;
    }
    if (left && !this.press) {
      const last=this.lastClick;
      const repeat=last && now-last.at<225 && Math.hypot(point.x-last.x,point.y-last.y)<5;
      this.press = {x:point.x,y:point.y,at:now,startedInText:text,wasManual:this.manual,wasLocked:this.locked&&!repeat};
    }
    const press = this.press;
    if (press) {
      // Once dragging, crossing an unrelated text control must not latch a
      // new click lock. Keep a text lock acquired at the start of a selection.
      if (!this.manual && !press.handled && !press.dragged && text) this.locked = true;
      // A selection drag is not a second hold, even if it stops or returns
      // to the same pixel. Only the first stationary threshold crossing counts.
      if (Math.hypot(point.x-press.x,point.y-press.y) >= 5) press.dragged = true;
      // A long press that continues into a selection is still the same
      // gesture. A lock committed by an earlier press remains authoritative.
      if(press.dragged && press.handled && press.startedInText && !press.wasManual){
        press.handled=false;
        this.manual=this.bypass=false;
        this.locked=true;
      }
      if (!press.handled && !press.dragged && now-press.at >= 600) {
        press.handled = true;
        this.manual = !this.manual;
        this.locked = false;
        this.bypass = !this.manual;
      }
      if (!left) {
        if (!this.manual && (press.handled || (press.wasLocked && !press.dragged))) {
          this.locked = false;
          this.bypass = true;
          this.outside = text ? null : now;
        }
        this.lastClick = press.handled || press.dragged || this.manual ? null : {at:now,x:point.x,y:point.y};
        this.press = null;
      }
    }
    if (this.dragging) {
      // A selection temporarily reveals the paws at the hotspot. Keep the
      // text lock for release, but skip the normal 265 ms unroll delay.
      this.hidden = false;
      this.from = 0;
      return;
    }
    const hide = this.manual || this.locked || (!this.bypass && (this.hidden
      ? this.outside == null || now - this.outside < 260
      : this.inside != null && now - this.inside >= 55));
    if (hide !== this.hidden) {
      this.from = this.progress(now);
      this.hidden = hide;
      this.start = now;
    }
  }

  // 0 = beside the cursor, 1 = entirely folded into the hotspot.
  progress(now, reduced = false) {
    const end = this.hidden ? 1 : 0;
    if (reduced) return end;
    const t = Math.min(1, Math.max(0, (now-this.start)/(this.hidden ? 200 : 265)));
    return this.from + (end-this.from)*t*t*(3-2*t);
  }
}
module.exports = {textProbe,TextAvoidance};
