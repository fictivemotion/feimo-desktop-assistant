'use strict';
const path = require('node:path');
const {TextAvoidance,textProbe} = require('./cursor-image-avoid');

const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const bounded = (n, min, max, fallback) => Number.isFinite(n) ? clamp(Math.round(n), min, max) : fallback;

function mouseButtons() {
  if (process.platform === 'win32') {
    try {
      const read = require('koffi').load('user32.dll').func('int16_t __stdcall GetAsyncKeyState(int key)');
      return () => (read(1) < 0 ? 1 : 0) | (read(2) < 0 ? 2 : 0) | (read(4) < 0 ? 4 : 0);
    } catch { /* Movement and idle poses still work without native button state. */ }
  }
  return () => 0;
}

function editingKey() {
  if (process.platform === 'win32') {
    try {
      const read=require('koffi').load('user32.dll').func('int16_t __stdcall GetAsyncKeyState(int key)');
      return ()=>read(8)<0 || read(46)<0;
    } catch {}
  }
  return ()=>false;
}
class DeleteHop {
  constructor(){this.since=-Infinity;}
  sample(now,down) {
    const edge=down&&!this.down;
    this.down=down;
    if(edge&&now-this.since>85)this.queued=true;
    if(this.queued&&now-this.since>=300){this.queued=false;this.since=now;}
    const t=now-this.since;
    const ease=x=>x*x*(3-2*x);
    if(t>=300)return 0;
    if(t<36)return -1.6*ease(t/36);
    if(t<244){const u=(t-36)/208;return -1.6+62.4*u*(1-u);}
    return -1.6*(1-ease((t-244)/56));
  }
}

// Work entirely in Electron screen DIP. Prefer the lower-right quadrant,
// with hysteresis so a one-pixel movement at a boundary cannot flip sides.
function axis(pos, start, length, size, gap, wasBefore) {
  const low = pos - start, high = length - low;
  const before = low >= size + gap && high < size + gap + (wasBefore ? 24 : 0);
  const end = start + Math.max(0, length - size);
  const aim = before ? pos - gap - size : pos + gap;
  return {value:clamp(aim, start, end), before};
}

function followPoint(point, display, config, previous, elapsed) {
  const {id, bounds, scaleFactor} = display;
  const {size, offset, follow} = config;
  const last = previous?.id === id && previous.scaleFactor === scaleFactor && previous.size === size
    ? previous : null;
  const tx = axis(point.x, bounds.x, bounds.width, size, offset, last?.left);
  const ty = axis(point.y, bounds.y, bounds.height, size, offset, last?.above);
  const ease = 1 - Math.exp(-elapsed / (8 + 1.5 * (100 - follow)));
  const approach = (to, from) => from == null || Math.abs(from - to) < 0.5 ? to : from + (to - from) * ease;
  let x = approach(tx.value, last?.x);
  let y = approach(ty.value, last?.y);
  // A direction reversal can put the cursor inside a trailing sprite.
  // Separate on the nearest axis, leaving the other one free to ease.
  if (point.x > x-5 && point.x < x+size+5 && point.y > y-5 && point.y < y+size+5) {
    if (Math.abs(x-tx.value) < Math.abs(y-ty.value)) x = tx.value;
    else y = ty.value;
  }
  x = clamp(x, bounds.x, bounds.x + Math.max(0, bounds.width-size));
  y = clamp(y, bounds.y, bounds.y + Math.max(0, bounds.height-size));
  return {x, y, id, size, scaleFactor, left:tx.before, above:ty.before, moving:x !== tx.value || y !== ty.value};
}

// Electron's int32 conversion rejects -0. A fold near the top edge can
// traverse (-0.5, 0), as can a transition from a display on the left.
function dipPixel(value){ return Math.round(value) + 0; }

// Windows sets GUI_INMENUMODE, GUI_SYSTEMMENUMODE or GUI_POPUPMENUMODE on
// the foreground GUI thread. Inspect only the flags, never the menu items.
function menuProbe() {
  if (process.platform === 'win32') {
    try {
      const query = require('koffi').load('user32.dll').func('int __stdcall GetGUIThreadInfo(uint32_t, void *)');
      const info = Buffer.alloc(24 + 6*(process.arch==='ia32' ? 4 : 8));
      info.writeUInt32LE(info.length);
      return () => !!(query(0,info) && (info.readUInt32LE(4)&0x1c));
    } catch {}
  }
  return () => false;
}

class CursorImage {
  constructor(electron, onExit) {
    this.onExit = onExit;
    this.electron = electron;
    this.win = null;
    this.timer = null;
  }

  async show({image, skin, size, offset, opacity, follow, jump=true, avoidText=true, yarn=true, sound=false, compact=true}) {
    const coat = skin === 'black' || skin === 'ginger' ? skin : '';
    if (!coat && (typeof image !== 'string' || !image.startsWith('data:image/png;base64,'))) throw Error('光标皮肤需要使用 PNG 图片');
    this.config = {image:coat ? null : image, coat, yarn:!!coat && !!yarn, compact:!!coat && !!compact,
      sound:!!coat && sound===true, avoidText:avoidText!==false, jump:jump&&!this.electron.nativeTheme?.prefersReducedMotion, size:bounded(size,24,128,54), offset:bounded(offset,8,96,18),
      opacity:bounded(opacity,30,100,100), follow:bounded(follow,1,100,62)};
    if (this.win) {
      if (this.loading) return this.loading;
      this.refresh();
      return;
    }

    const win = new this.electron.BrowserWindow({
      title:'斐墨 · 光标皮肤', width:this.config.size, height:this.config.size,
      show:false, frame:false, transparent:true, backgroundColor:'#00000000', hasShadow:false,
      skipTaskbar:true, focusable:false, alwaysOnTop:true, resizable:false, movable:false,
      fullscreenable:false, minimizable:false, maximizable:false, thickFrame:false,
      webPreferences:{
        preload:path.join(__dirname,'../preload/cursor-image.js'),
        sandbox:true, contextIsolation:true, nodeIntegration:false, devTools:false,
      },
    });
    this.win = win;
    const failed = () => {
      if (this.win !== win) return;
      this.hide();
      this.onExit?.();
    };
    win.once('closed',failed);
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'floating');
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate', e=>e.preventDefault());
    win.webContents.once('render-process-gone',failed);
    this.loading = win.loadFile(path.join(__dirname,'../renderer/cursor-image/index.html')).then(()=>{
      if (this.win !== win) return;
      this.loading = null;
      this.readButtons = mouseButtons();
      this.readText = textProbe();
      this.readMenu = menuProbe();
      this.readEdit=editingKey();this.hop=new DeleteHop();
      this.buttons = this.readButtons();
      this.lastMove = performance.now();
      this.refresh();
      win.showInactive();
    }).catch(error=>{
      if (this.win !== win) return;
      this.hide();
      throw error;
    });
    return this.loading;
  }

  refresh() {
    const {image, coat, yarn, sound, opacity} = this.config;
    const source = image || coat;
    if (source !== this.source || this.yarn !== yarn || this.sound !== sound) {
      this.win.webContents.send('cursor-image:skin', {image,coat,yarn,sound});
      this.source = source;
      this.yarn = yarn;
      this.sound = sound;
    }
    this.win.setOpacity(opacity/100);
    clearTimeout(this.timer);
    clearInterval(this.probe);
    this.editPulse=false;
    if(this.config.avoidText) this.avoid ??= new TextAvoidance();
    else this.avoid = null;
    if(this.config.jump || this.avoid || this.config.coat){
      this.probe=setInterval(()=>{
        // An idle follower can sleep 72 ms. Wake just for a short tap.
        if (!this.win || !this.config) return;
        if (this.config.jump && !this.folded && !this.hop.down && this.readEdit()) this.editPulse=true;
        if (this.editPulse || this.readButtons() !== this.buttons) {
          clearTimeout(this.timer);this.tick();
        }
      },16);
      this.probe.unref?.();
    }
    this.tick();
  }

  tick() {
    const {win,config} = this;
    if (!win || win.isDestroyed()) return;
    const screen = this.electron.screen, now = performance.now();
    const point = screen.getCursorScreenPoint();
    const movement = this.point && (this.point.x !== point.x || this.point.y !== point.y);
    const buttons = this.readButtons();
    const click = buttons & ~this.buttons;
    if (movement && Math.abs(point.x - this.point.x) > 1) this.facing = point.x < this.point.x ? 'left' : 'right';
    const left = !!(buttons & 1);
    const avoid = this.avoid;
    if (avoid) avoid.sample(now,point,left,this.readText(left || !!avoid.press));
    const fold = avoid?.progress(now,this.electron.nativeTheme?.prefersReducedMotion) ?? 0;
    const folded = !!(avoid?.hidden || fold > 0);
    if (folded && !this.folded) this.hop = new DeleteHop();
    if (!folded && this.folded && config.jump) this.hop.down = this.readEdit();
    this.folded = folded;
    if (movement || click) this.lastMove = now;
    this.point = point;
    this.buttons = buttons;
    const prev = this.position;
    const display=screen.getDisplayNearestPoint(point);
    const next = followPoint(point, display, config, prev, now-(this.tickTime ?? now));
    this.tickTime = now;
    this.position = next;
    const previousHop = this.hop.since;
    const lift=folded ? 0 : this.hop.sample(now,config.jump && (this.editPulse||this.readEdit()));
    this.editPulse=false;
    const offset=config.jump?lift*Math.min(config.size/56,1.6):0;
    if(lift)this.lastMove=now;
    const {bounds} = display;
    const arc=Math.sin(Math.PI*fold)*(1-fold);
    const x = dipPixel(next.x + (point.x-config.size/2-next.x)*fold + (next.left?-1:1)*arc*config.size*.25);
    const y = dipPixel(clamp(next.y-offset, bounds.y,bounds.y+bounds.height-config.size)*(1-fold)
      + (point.y-config.size/2)*fold - arc*config.size*.48);
    // Stay entirely transparent at rest. There is no reason to reposition
    // the invisible window on every pointer update.
    if (fold < 1 || this.lastFold !== 1) {
      // setPosition lets Windows round-trip the last DIP size on each step.
      // Pin the size too so a 125/150% monitor cannot grow the image in flight.
      if (!prev || prev.id !== next.id || prev.scaleFactor !== next.scaleFactor || prev.size !== next.size ||
          this.lastFold === 1 || x !== this.visibleX || y !== this.visibleY) {
        win.setBounds({x,y,width:config.size,height:config.size},false);
      }
      this.visibleX=x;this.visibleY=y;
    }
    if (this.lastFold !== fold) {
      win.webContents.send('cursor-image:fold',fold,!!avoid?.hidden);
      this.lastFold = fold;
    }

    const idle = now - this.lastMove;
    const pose = folded ? 'fold' : idle>=3000 ? 'rest' : idle<112 || next.moving ? 'walk' : 'still';
    const compact = config.compact && this.readMenu();
    const facing = this.facing || 'left';
    const hop = !folded && this.hop.since !== previousHop;
    if (pose !== this.pose || compact !== this.compact || facing !== this.lastFacing || buttons !== this.lastButtons || hop) {
      this.pose = pose;
      this.compact = compact;
      this.lastFacing = facing;
      this.lastButtons = buttons;
      win.webContents.send('cursor-image:pose', {pose,compact,facing,buttons,click:folded ? 0 : click,hop});
    }
    const settling = avoid && (left || fold !== Number(avoid.hidden) ||
      !avoid.hidden && avoid.inside != null && !avoid.bypass ||
      avoid.hidden && avoid.outside != null && !avoid.locked);
    this.timer = setTimeout(()=>this.tick(), settling || next.moving || idle < 600 ? 16 : idle < 3000 ? 38 : 72);
    this.timer.unref?.();
  }

  hide() {
    clearTimeout(this.timer);
    clearInterval(this.probe);this.probe=null;
    const win = this.win;
    this.win = this.timer = this.loading = this.readButtons = this.source = this.config = null;
    this.visibleX=this.visibleY=this.readEdit=this.hop=null;
    this.readText=this.readMenu=this.avoid=this.lastFold=this.folded=null;
    this.compact=this.lastButtons=this.facing=this.lastFacing=null;
    this.pose = this.position = this.point = this.tickTime = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}
module.exports = {CursorImage, followPoint, DeleteHop, dipPixel};
