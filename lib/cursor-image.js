'use strict';
const path = require('node:path');
const {watchWheel}=require('./cursor-wheel');
const {typingProbe}=require('./cursor-typing');
const {TextAvoidance,textProbe} = require('./cursor-image-avoid');

const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const bounded = (n, min, max, fallback) => Number.isFinite(n) ? clamp(Math.round(n), min, max) : fallback;
const builtIn = skin => skin === 'sheep';

function doubleClickMetrics(){
  if(process.platform==='win32'){
    try {
      const user=require('koffi').load('user32.dll');
      const ms=user.func('uint32_t __stdcall GetDoubleClickTime()')();
      const metric=user.func('int __stdcall GetSystemMetrics(int)');
      return {ms,x:metric(36)/2,y:metric(37)/2}; // SM_CX/YDOUBLECLK
    } catch {}
  }
  return {ms:450,x:2,y:2};
}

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

// Follow in the free space beside the hotspot. Keep the target quadrant
// through tiny reversals. When changing sides, clear one axis before the
// other. Window coordinates never participate in motion recognition.
function followZodiac(point,display,config,prev,elapsed,dragging=false) {
  const {bounds,id,scaleFactor}=display,{size}=config;
  if(prev?.id!==id||prev.scaleFactor!==scaleFactor||prev.size!==size||!prev.zodiac)prev=null;
  const dx=prev?point.x-prev.px:0,dy=prev?point.y-prev.py:0;
  const distance=Math.hypot(dx,dy);
  const age=distance?0:(prev?.age??Infinity)+elapsed;
  const hold=age<130||dragging;
  const ux=distance?dx/distance:hold?(prev?.ux||0):0;
  const uy=distance?dy/distance:hold?(prev?.uy??1):1;
  const gap=dragging?4:8;
  const half=size/2,r=half+gap;
  const west=point.x-bounds.x, north=point.y-bounds.y;
  const east=bounds.width-west,south=bounds.height-north;
  const fits=size+gap;
  const above=north>=fits && (south<fits || !prev || prev.above || north>=fits+24);
  const side=above?-1:1;
  // A diagonal offset keeps the nose near the cursor, with the full
  // pointer hotspot outside the artwork.
  const nearTop=north<fits+24;
  const lateral=west>=fits && (east<fits || prev?.left) ? -1 : 1;
  const crossing=prev && prev.above!==above;
  // Parameterise the path from the left side, around the clear edge,
  // to the right. Projecting X/Y independently could pin a quick reversal
  // to the same side of the pointer forever.
  const desired=nearTop && hold ? lateral*1.3*r : -ux*1.55*r;
  // Limit the change in trailing offset by the distance the pointer actually
  // travelled. A stopped pointer must not pull the animal back to centre,
  // nor should the first slow pixel push it in the opposite direction.
  const goal=prev && !distance ? prev.track : desired;
  const blend=1-Math.exp(-elapsed/(dragging?31:46));
  const step=(to,from)=>!prev||distance>360||Math.abs(to-from)<.55?to:from+(to-from)*blend;
  const track=prev && distance<=360 ?
    prev.track+clamp(step(goal,prev.track)-prev.track,-distance*.25,distance*.25) : goal;
  const limitX=v=>clamp(v,half-west,east-half);
  const limitY=v=>clamp(v,half-north,south-half);
  const horizontal=limitX(clamp(track,-r,r));
  // Compare with a reachable target at screen edges, so the follower
  // stops scheduling itself when it has reached the topmost visible pixel.
  const vertical=limitY(side*(Math.abs(horizontal)>=r?r-Math.max(0,Math.abs(track)-r):r));
  // Pass the top edge by the open side before returning to the new rail.
  const changing=crossing || prev?.crossing;
  const oy=changing?limitY(step(vertical,prev.oy)):limitY(vertical);
  const ox=changing && oy!==vertical?lateral*r:horizontal;
  const x=point.x+ox-half, y=point.y+oy-half;
  return {id,size,scaleFactor,x,y,above,left:ox<0,zodiac:true,track,oy,crossing:!!changing && oy!==vertical,
    moving:!!(distance && track!==goal)||oy!==vertical,px:point.x,py:point.y,age,ux,uy};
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

  async show({image, skin, size, offset, opacity, follow, jump=true, avoidText=true, yarn=true, sound=false, compact=true, dot=false}) {
    const coat = builtIn(skin) ? skin : '';
    if (!coat && (typeof image !== 'string' || !image.startsWith('data:image/png;base64,'))) throw Error('光标皮肤需要使用 PNG 图片');
    this.config = {image:coat ? null : image, coat, yarn:!!coat && !!yarn && !dot, compact:!!coat && !!compact,
      sound:!!coat && sound===true, avoidText:avoidText!==false, jump:jump&&!this.electron.nativeTheme?.prefersReducedMotion, size:bounded(size,24,128,54), offset:bounded(offset,8,96,18),
      opacity:bounded(opacity,30,100,100), follow:bounded(follow,1,100,62)};
    if (this.win) {
      if (this.loading) return this.loading;
      this.refresh();
      return;
    }

    const win = new this.electron.BrowserWindow({
      title:'FeiMo助手 · 十二岁兽鼠标系统', width:this.config.size, height:this.config.size,
      show:false, frame:false, transparent:true, backgroundColor:'#00000000', hasShadow:false,
      skipTaskbar:true, focusable:false, alwaysOnTop:true, resizable:false, movable:false,
      fullscreenable:false, minimizable:false, maximizable:false, thickFrame:false,
      webPreferences:{
        preload:path.join(__dirname,'../preload/cursor-image.js'),
        sandbox:true, contextIsolation:true, nodeIntegration:false, devTools:false, backgroundThrottling:false,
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
      this.doubleClick=doubleClickMetrics();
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
      if(this.source!==source)this.tap=null;
      this.source = source;
      this.yarn = yarn;
      this.sound = sound;
    }
    this.win.setOpacity(opacity/100);
    const avoidText=this.config.avoidText;
    const animateWheel=!!coat&&!this.electron.nativeTheme?.prefersReducedMotion;
    const mode=(avoidText?1:0)|(animateWheel?2:0);
    if(mode!==this.inputMode) {
      this.stopWheel?.();this.stopWheel=null;
      this.inputMode=mode;
      this.readTyping=avoidText?typingProbe():null;
      if(mode)this.stopWheel=watchWheel(this.win,wheel=>{
        const now=performance.now();
        this.readTyping?.wheel?.(now);
        if(!this.win || !this.config?.coat || this.folded || !animateWheel)return;
        if(now-(this.rolled??-Infinity)<24)return;
        this.rolled=now;this.lastMove=now;
        this.win.webContents.send('cursor-image:wheel',wheel);
      },undefined,this.readTyping?.activity);
    }
    clearTimeout(this.timer);
    clearInterval(this.probe);
    this.editPulse=false;
    if(this.config.avoidText){
      this.avoid??=new TextAvoidance();
      if(this.manualPaused){
        this.avoid.hidden=this.avoid.manual=true;
        this.avoid.from=1;
        this.waitForRelease=!!(this.buttons&1);
      }
    }else this.avoid=null;
    this.manualPaused=false;
    if(this.config.jump || this.avoid || this.config.coat){
      this.probe=setInterval(()=>{
        // An idle follower can sleep 72 ms. Wake just for a short tap.
        if (!this.win || !this.config) return;
        if (this.config.jump && !this.folded && !this.hop.down && this.readEdit()) this.editPulse=true;
        const wake=this.config.coat&&this.point&&!this.folded&&performance.now()-this.lastMove>=600;
        const current=wake&&this.electron.screen.getCursorScreenPoint();
        if (this.editPulse || (!this.avoid?.manual && this.readTyping?.pending?.()) || this.readButtons() !== this.buttons ||
            (current && (current.x!==this.point.x||current.y!==this.point.y))) {
          clearTimeout(this.timer);this.tick();
        }
      },16);
      this.probe.unref?.();
    }
    this.tick();
  }

  receipt(event) {
    if(!['delete','undo','copy','paste'].includes(event) ||
       !this.config?.coat || this.folded || this.dragging || this.avoid?.manual ||
       !this.win || this.win.isDestroyed() || this.electron.nativeTheme?.prefersReducedMotion)return false;
    const now=performance.now();
    if(now-(this.lastReceipt??-Infinity)<250)return false;
    this.lastReceipt=now;
    this.tap=null;
    this.win.webContents.send('cursor-image:receipt',event);
    return true;
  }

  tick() {
    const {win,config} = this;
    if (!win || win.isDestroyed()) return;
    const screen = this.electron.screen, now = performance.now();
    const point = {...screen.getCursorScreenPoint()};
    const movement = this.point && (this.point.x !== point.x || this.point.y !== point.y);
    const buttons = this.readButtons();
    const click = buttons & ~this.buttons;
    if (movement && Math.abs(point.x - this.point.x) > 1) this.facing = point.x < this.point.x ? 'left' : 'right';
    if(!(buttons&1))this.waitForRelease=false;
    const left = !!(buttons & 1)&&!this.waitForRelease;
    const avoid = this.avoid;
    // A manually folded companion only needs button changes until the next
    // deliberate press. The button probe wakes this timer immediately.
    if(avoid?.manual && !left && !avoid.press && this.lastFold===1){
      // Age out keyboard activity so an old pulse cannot override a future unlock.
      this.readTyping?.(now,point,buttons,this.readText.focused);
      this.buttons=buttons;this.point=point;this.tickTime=now;
      this.timer=setTimeout(()=>this.tick(),240);this.timer.unref?.();return;
    }
    if (avoid) {
      const text=this.readText(left || !!avoid.press,now);
      const typing=this.readTyping?.(now,point,buttons,this.readText.focused);
      avoid.sample(now,point,left,text,typing);
    }
    if (!left) this.grab=null;
    else {
      this.grab??={...point};
      if(Math.hypot(point.x-this.grab.x,point.y-this.grab.y)>=5)this.grab.dragged=true;
    }
    const dragging=avoid ? avoid.dragging : !!this.grab?.dragged;
    const fold = avoid?.progress(now,this.electron.nativeTheme?.prefersReducedMotion) ?? 0;
    const folded = !!(avoid?.hidden || fold > 0);
    if (folded && !this.folded) this.hop = new DeleteHop();
    if (!folded && this.folded && config.jump) this.hop.down = this.readEdit();
    this.folded = folded;
    if (movement || click || this.buttons!==buttons) this.lastMove = now;
    const lastPoint=this.point;
    this.point = point;
    this.buttons = buttons;
    const prev = this.position;
    const display=screen.getDisplayNearestPoint(point);
    const elapsed=now-(this.tickTime??now);
    const next=config.coat ? followZodiac(point,display,config,prev,elapsed,dragging)
        : followPoint(point,display,config,prev?.zodiac?null:prev,elapsed);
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
    const delta=movement&&config.coat&&!folded&&prev?.id===next.id&&prev.scaleFactor===next.scaleFactor;
    const dx=delta?point.x-lastPoint.x:0,dy=delta?point.y-lastPoint.y:0;
    const seconds=clamp(elapsed,4,72)/1000;
    let doubleClick=false;
    if(config.coat){
      const m=this.doubleClick;
      if(folded||dragging||buttons&2||prev?.id!==next.id)this.tap=null;
      else if((this.lastButtons&1)&&!(buttons&1)&&!this.dragging&&m){
        const first=this.tap;
        doubleClick=!!first&&now-first.at<=m.ms&&Math.abs(point.x-first.x)<=m.x&&Math.abs(point.y-first.y)<=m.y;
        this.tap=doubleClick?null:{...point,at:now};
      }
    }
    const vx=dx/seconds,vy=dy/seconds;
    if (delta || dragging!==this.dragging || pose !== this.pose || compact !== this.compact || facing !== this.lastFacing || buttons !== this.lastButtons || hop) {
      this.dragging=dragging;
      this.pose = pose;
      this.compact = compact;
      this.lastFacing = facing;
      this.lastButtons = buttons;
      // Drive the hoof cycle from actual forward travel. Side changes and
      // display corrections must never manufacture extra footsteps.
      const length=Math.hypot(dx,dy);
      const advance=delta&&length&&!dragging&&prev.size===next.size?
        clamp(((next.x-prev.x)*dx+(next.y-prev.y)*dy)/length,0,length*1.25):length;
      win.webContents.send('cursor-image:pose', {pose,compact,facing,buttons,dragging,
        click:folded ? 0 : click,hop,vx,vy,dx,dy,doubleClick,size:config.size,advance});
    }
    const settling = avoid && (left || fold !== Number(avoid.hidden));
    const delay=(settling || next.moving || idle < 600) ? (config.coat && fold<1 ? 10:16) : idle < 3000 ? 38 : 72;
    this.timer=setTimeout(()=>this.tick(),delay);
    this.timer.unref?.();
  }

  hide(paused=false) {
    this.manualPaused=!!(paused&&(this.avoid?.manual||this.manualPaused));
    this.waitForRelease=false;
    this.stopWheel?.();this.stopWheel=null;this.rolled=null;
    clearTimeout(this.timer);
    clearInterval(this.probe);this.probe=null;
    const win = this.win;
    this.win = this.timer = this.loading = this.readButtons = this.source = this.config = null;
    this.visibleX=this.visibleY=this.readEdit=this.hop=null;
    this.readText=this.readTyping=this.inputMode=this.readMenu=this.avoid=this.lastFold=this.folded=null;
    this.grab=this.dragging=this.tap=this.lastReceipt=null;
    this.compact=this.lastButtons=this.facing=this.lastFacing=null;
    this.pose = this.position = this.point = this.tickTime = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}
module.exports = {CursorImage, followPoint, followZodiac, DeleteHop, dipPixel, builtIn};
