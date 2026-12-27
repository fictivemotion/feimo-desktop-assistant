'use strict';

// Query only class names, cursor roles and geometry. No window titles,
// edit values, selected text or per-application accessibility tree.
function nativeTextApi() {
  const user=require('koffi').load('user32.dll');
  return {
    load:user.func('uintptr_t __stdcall LoadCursorW(uintptr_t, uintptr_t)'),
    cursor:user.func('int __stdcall GetCursorInfo(void *)'),
    thread:user.func('int __stdcall GetGUIThreadInfo(uint32_t, void *)'),
    screen:user.func('int __stdcall ClientToScreen(uintptr_t, void *)'),
    // POINT is two signed LONGs passed by value. Keep negative display
    // coordinates intact, without a DIP round trip or an unsigned cast.
    hit:user.func('uintptr_t __stdcall WindowFromPoint(int64_t)'),
    name:user.func('int __stdcall GetClassNameW(uintptr_t, void *, int)'),
  };
}

function textProbe(api) {
  try {
    if (!api && process.platform!=='win32') return ()=>false;
    api??=nativeTextApi();
    const ptr=process.arch==='ia32'?4:8;
    const handle=(buf,at)=>ptr===8?buf.readBigUInt64LE(at):BigInt(buf.readUInt32LE(at));
    const icon=Buffer.alloc(16+ptr),info=Buffer.alloc(24+6*ptr),name=Buffer.alloc(512);
    icon.writeUInt32LE(icon.length);info.writeUInt32LE(info.length);
    const caret=info.subarray(8+6*ptr);
    const hover={},focus={};
    function editor(hwnd,cache,now) {
      if(!hwnd)return false;
      if(hwnd!==cache.hwnd || now-cache.at>=500) {
        const n=api.name(hwnd,name,name.length/2);
        cache.edit=n>0 && /^(?:Edit|RichEdit(?:\d+[a-z]?|D2D\w*)?|Scintilla|AkelEdit[AW]?|TEdit|TMemo|WindowsForms\d+\.(?:EDIT|RichEdit\w*)\..*)$/i.test(name.toString('utf16le',0,n*2));
        cache.hwnd=hwnd;cache.at=now;
      }
      return cache.edit;
    }
    let current,beam=0n,beamAt=-Infinity,checked=-Infinity,over=false;
    function read(pressed=false,now=performance.now()) {
      const hasCursor=api.cursor(icon);
      const shape=hasCursor?handle(icon,8):0n;
      const changed=shape!==current;
      // The dot scheme may be installed or restored after this probe starts.
      if(changed || now-beamAt>=500) {
        beam=BigInt(api.load(0,32513)||0); // IDC_IBEAM
        current=shape;beamAt=now;
      }
      const beamHere=!!(shape && beam===shape && (icon.readUInt32LE(4)&1));
      // A fast beam transition wins immediately. Bound window/caret queries
      // during animation, even on high-frequency displays.
      if(!changed && now-checked<(pressed?15:32))return beamHere||over;
      checked=now;
      const gui=api.thread(0,info);
      const owner=gui && handle(info,8+5*ptr);
      const hasCaret=!!owner && caret.readInt32LE(12)>caret.readInt32LE(4);
      read.focused=!!gui && (hasCaret || editor(handle(info,8+ptr),focus,now));
      over=false;
      if(beamHere)return true;
      if(!hasCursor)return false;
      if(editor(api.hit(icon.readBigInt64LE(8+ptr)),hover,now))return over=true;
      if(!hasCaret || !api.screen(owner,caret) || !api.screen(owner,caret.subarray(8)))return false;
      const x=icon.readInt32LE(8+ptr),y=icon.readInt32LE(12+ptr);
      const margin=Math.max(5,Math.min(22,(caret.readInt32LE(12)-caret.readInt32LE(4))/2));
      over=x>=caret.readInt32LE()-margin && x<=caret.readInt32LE(8)+margin &&
        y>=caret.readInt32LE(4)-3 && y<=caret.readInt32LE(12)+3;
      return over;
    }
    read.busy=()=>{
      if(!api.cursor(icon)||!(icon.readUInt32LE(4)&1))return false;
      const role=handle(icon,8);
      return !!role && (role===BigInt(api.load(0,32514)||0)||role===BigInt(api.load(0,32650)||0));
    };
    return read;
  } catch { return ()=>false; }
}

class TextAvoidance {
  constructor() {
    this.hidden=this.manual=this.locked=this.bypass=false;
    this.inside=this.outside=this.press=null;
    this.from=this.start=0;
  }

  get dragging() { return !!this.press?.dragged && !this.press.restore && !this.manual && !(this.protectSelection && this.press.startedInText); }

  sample(now,point,left,text,typing=false,manual=false,protectSelection=false) {
    // Text selection can leave the editor before the mouse button comes up.
    this.protectSelection=protectSelection;
    if(text || typing) {
      this.inside??=now;
      this.outside=null;
    } else {
      this.inside=null;
      this.outside??=now;
    }
    // A new primary press can restore a manual fold on its own. Latch the
    // direction at mouse-down so one uninterrupted hold never toggles twice.
    left=left||manual;
    if(left && !this.press) {
      this.press={x:point.x,y:point.y,startedInText:text,restore:this.manual};
      this.bypass=false;
    }
    const press=this.press;
    if(press) {
      if(!this.protectSelection && !press.dragged && text)press.startedInText=true;
      if(Math.hypot(point.x-press.x,point.y-press.y)>=5)press.dragged=true;
      if(left) {
        press.alt=manual;
        if(press.restore || manual)press.manualAt??=now;
        else press.manualAt=null;
      }
      if(!press.handled && !press.dragged && press.manualAt!=null && now-press.manualAt>=600){
        press.handled=true;
        this.manual=!press.restore;
        // A normal long press unlocks but still honours text avoidance.
        // Keep the explicit Alt override for a stationary pointer in a field.
        this.bypass=press.restore && press.alt && text && !typing;
        if(!this.manual && !text && !typing)this.outside=now-260;
      }
      if(!left) {
        this.press=null;
        if(!text && !typing && !press.dragged && !press.startedInText)this.outside=now-260;
        if(press.dragged && press.startedInText && !this.manual)this.outside=text?null:now;
      }
    }
    if(typing || !text)this.bypass=false;
    if(this.dragging) {
      this.hidden=this.locked=false;
      this.from=0;
      return;
    }
    // Debounce *leaving*, never entering. Brief cursor swaps and gaps
    // between nearby fields must not re-open the avatar while editing.
    const selectionEnd=!left && press?.dragged && press.startedInText;
    this.locked=!!(press?.startedInText && !press.handled && !this.manual &&
      !this.bypass && (left || text || selectionEnd));
    const grace=this.hidden && this.outside!=null && now-this.outside<260;
    const hide=this.manual || typing || (!this.bypass && (text || this.locked || grace));
    if(hide!==this.hidden) {
      this.from=this.progress(now);
      this.hidden=hide;
      this.start=now;
    }
  }

  // 0 = beside the cursor, 1 = entirely folded into the hotspot.
  progress(now,reduced=false) {
    const end=this.hidden?1:0;
    if(reduced)return end;
    const t=Math.min(1,Math.max(0,(now-this.start)/(this.hidden?200:265)));
    return this.from+(end-this.from)*t*t*(3-2*t);
  }
}
module.exports={textProbe,TextAvoidance};
