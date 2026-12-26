'use strict';

// This probe consumes only a keyboard activity pulse. It never receives key
// codes or text. A few fixed modifier/edit states prevent shortcut and Delete
// gestures from being mistaken for text entry.
function systemActivity() {
  if (process.platform !== 'win32') return null;
  try {
    const user = require('koffi').load('user32.dll');
    const last = user.func('int __stdcall GetLastInputInfo(void *)');
    const down = user.func('int16_t __stdcall GetAsyncKeyState(int key)');
    const input = Buffer.alloc(8);
    input.writeUInt32LE(8);
    return {
      stamp: () => last(input) ? input.readUInt32LE(4) : null,
      shortcut: () => down(0x11)<0 || down(0x12)<0 || down(0x5b)<0 || down(0x5c)<0,
      edit: () => down(8)<0 || down(46)<0,
    };
  } catch { return null; }
}

function typingProbe(api = systemActivity()) {
  let until=-Infinity, ignore=-Infinity, mouse=-Infinity, previous=-Infinity;
  let stamp=null, x, y, lastButtons, pending=false;
  // The window hook reads only RID_HEADER. Defer processing to the usual
  // 16 ms cursor tick rather than mutating a window inside WM_INPUT.
  function activity() { pending=true; }
  function read(now,point,buttons,focused=false) {
    if (!api) { pending=false; return false; }
    let event=pending;
    pending=false;
    if (!activity.raw) {
      // If another component owns the keyboard registration, leave it alone.
      // A changing session input timestamp with no pointer interaction is a
      // fallback for ordinary edits, including editors without a Win32 caret.
      const next=api.stamp();
      const change=next!=null && stamp!=null && next!==stamp;
      stamp=next;
      const moved=x!==point.x || y!==point.y || buttons!==lastButtons;
      x=point.x; y=point.y; lastButtons=buttons;
      if (moved || buttons) { mouse=now; previous=-Infinity; }
      if (change && now-mouse>55) {
        event=event || focused || now-previous<700;
        previous=now;
        if (!event && (api.shortcut() || api.edit())) ignore=now+150;
      }
    }
    if (event) {
      if (api.shortcut() || (!focused && api.edit())) ignore=now+150;
      else if (now>=ignore) until=now+1050;
    }
    return now<until;
  }
  read.activity=activity;
  read.pending=()=>pending;
  read.wheel=now=>{mouse=now; previous=-Infinity;};
  return read;
}
module.exports={typingProbe};
