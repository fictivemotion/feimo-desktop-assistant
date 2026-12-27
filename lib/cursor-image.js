'use strict';
const path = require('node:path');
const {watchWheel}=require('./cursor-wheel');
const {typingProbe}=require('./cursor-typing');
const {TextAvoidance,textProbe} = require('./cursor-image-avoid');

const clamp = (n, min, max) => Math.max(min, Math.min(n, max));
const bounded = (n, min, max, fallback) => Number.isFinite(n) ? clamp(Math.round(n), min, max) : fallback;
const puppies = new Set(['shiba','tianyuan','shepherd','collie']);
const modelAtlas = require('../renderer/cursor-image/atlas');
const builtIn = skin => modelAtlas.hasSkin(skin) || skin === 'sheep' || skin === 'horse' || puppies.has(skin);

// Keep the full-size dog, the object it is chasing and the glints inside
// one transparent surface. All inputs are in display-local DIP, never
// window-relative deltas, so moving the window cannot create a stride.
function puppyViewport(point,display,size){
  const {bounds:b,id,scaleFactor}=display;
  const side=Math.min(Math.ceil(2.8*size),b.width,b.height);
  const x=dipPixel(clamp(point.x-side/2,b.x,b.x+b.width-side));
  const y=dipPixel(clamp(point.y-side/2,b.y,b.y+b.height-side));
  return {id,size,scaleFactor,x,y,side,puppy:true,
    frame:{x:point.x-b.x,y:point.y-b.y,left:x-b.x,top:y-b.y,width:b.width,height:b.height,side,size}};
}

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

function modifierKey() {
  if(process.platform==='win32'){
    try {
      const read=require('koffi').load('user32.dll').func('int16_t __stdcall GetAsyncKeyState(int key)');
      return ()=>read(18)<0; // VK_MENU (Alt). The clipboard already uses middle hold.
    }catch{}
  }
  return ()=>false;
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

// The origin of this polar coordinate system is the native hotspot, even
// on negative-coordinate monitors. Limit the rotation by the distance walked.
function followZodiac(point,display,config,prev,elapsed,dragging=false) {
  const {bounds,id,scaleFactor}=display,{size}=config;
  if(prev?.id!==id||prev.scaleFactor!==scaleFactor||prev.size!==size||!prev.zodiac)prev=null;
  const dx=prev?point.x-prev.px:0,dy=prev?point.y-prev.py:0;
  const distance=Math.hypot(dx,dy),half=size/2;
  const ux=distance?dx/distance:(prev?.ux??0);
  const uy=distance?dy/distance:(prev?.uy??1);
  const radius=dragging?.395*size+2:.425*size+4;
  const change=prev?radius-prev.radius:0;
  const r=Math.abs(change)<.06?radius:radius-change*Math.exp(-elapsed/39);
  let angle=prev?.bearing??1.19;
  if(distance){
    const gap=Math.atan2(dy,-dx)-angle;
    const arc=Math.atan2(Math.sin(gap),Math.cos(gap));
    const turn=distance*(distance<=1.5?.25:1.3)/r;
    angle+=distance>4*size?arc:clamp(arc*(1-Math.exp(-elapsed/32)),-turn,turn);
  }
  const minX=bounds.x+half-point.x,maxX=minX+bounds.width-size;
  const minY=bounds.y+half-point.y,maxY=minY+bounds.height-size;
  let ox=r*Math.cos(angle),oy=-r*Math.sin(angle);
  if(ox<minX||ox>maxX||oy<minY||oy>maxY){
    // Choose the nearest end of a visible arc. Only a corner can make
    // the whole circle inaccessible, in which case use the nearest centre.
    let best=Infinity,bx=clamp(0,minX,maxX),by=clamp(0,minY,maxY);
    const test=(x,y)=>{
      if(x<minX||x>maxX||y<minY||y>maxY)return;
      const score=(ox-x)**2+(oy-y)**2;
      if(score<best){best=score;bx=x;by=y;}
    };
    for(const x of [minX,maxX])if(Math.abs(x)<=r){
      const y=Math.sqrt(r*r-x*x);test(x,y);test(x,-y);
    }
    for(const y of [minY,maxY])if(Math.abs(y)<=r){
      const x=Math.sqrt(r*r-y*y);test(x,y);test(-x,y);
    }
    ox=bx;oy=by;angle=Math.atan2(-oy,ox);
  }
  const x=clamp(point.x+ox-half,bounds.x,bounds.x+bounds.width-size);
  const y=clamp(point.y+oy-half,bounds.y,bounds.y+bounds.height-size);
  return {id,size,scaleFactor,x,y,above:oy<0,left:ox<0,zodiac:true,
    radius:r,bearing:angle,reach:Math.hypot(ox,oy)*512/size,
    moving:r!==radius,px:point.x,py:point.y,ux,uy};
}

// Contact points on the bowed silhouette, in 512-unit stage coordinates
// relative to its centre. Trace outwards from the projected muzzle in front
// views and the crown in rear views, avoiding the far hoof and ear tips.
const sheepRim=[
  [-208,65],[-200,84],[-179,102],[-150,120],[-111,143],[-60,156],[0,163],
  [60,156],[111,143],[150,120],[179,102],[200,84],[208,65],
  [205,40],[170,-27],[113,-88],[62,-107],[30,-113],[0,-117],
  [-30,-113],[-62,-107],[-113,-88],[-170,-27],[-205,40]
];

// The carved horse has a longer muzzle and a narrower crown. At 75° and
// 105° use the nasal rim instead of the silhouette of the raised hoof.
const horseRim=[
  [-206,69],[-198,89],[-178,107],[-145,124],[-111,149],[-59,161],[0,159],
  [59,161],[111,149],[145,124],[178,107],[198,89],[206,69],
  [199,49],[181,-32],[123,-86],[53,-96],[27,-100],[0,-102],
  [-27,-100],[-53,-96],[-123,-86],[-181,-32],[-199,49]
];

// Use the same camera as the 3D poses. Only the transparent window moves.
// Never warp the native pointer or feed this movement back into recognition.
function contactOffset(p,contact,push,now,bounds,skin='sheep') {
  const horse=skin==='horse',bowRim=horse?horseRim:sheepRim;
  const ease=n=>{const t=clamp(n,0,1);return t*t*(3-2*t);};
  const lift=contact?ease((now-contact.down)/70)*(1-ease((now-contact.up)/205)):0;
  if(!lift&&!push)return {x:0,y:0};
  const a=p.bearing, c=Math.cos(a),s=Math.sin(a), unit=p.size/512;
  const baseX=p.px-p.size/2-p.x,baseY=p.py-p.size/2-p.y;
  const side=contact?.side??1;
  // Foreshortening hides the far hoof in rear views. Limit the reach there
  // instead of sliding the entire body through the pointer.
  const dx=(-199*c+side*(horse?98:121)*s)*unit;
  const dy=((horse?138:148)+59*s+side*(horse?29:36)*c)*unit;
  const settle=contact?.side===1?ease((Math.min(contact.up,now)-contact.down-127)/98):0;
  const tap=lift*(1-settle)*(1-push)*ease((s+.75)/.9);
  const cap=p.size*.15;
  const footX=clamp(baseX-dx,-cap,cap)*tap,footY=clamp(baseY-dy,-cap,cap)*tap;
  const sector=(a*12/Math.PI%24+24)%24;
  const low=Math.floor(sector),amount=sector-low;
  const start=bowRim[low],end=bowRim[(low+1)%24];
  const rim=i=>(start[i]+amount*(end[i]-start[i]))*unit;
  const x=footX+(baseX-rim(0)+c*5.5)*push,y=footY+(baseY-rim(1)-s*5.5)*push;
  return {x:clamp(x,bounds.x-p.x,bounds.x+bounds.width-p.size-p.x),
    y:clamp(y,bounds.y-p.y,bounds.y+bounds.height-p.size-p.y)};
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
    this.config = {image:coat ? null : image, coat, dot:!!dot, yarn:!!coat && !!yarn, toy:!!coat && !!yarn && !dot, compact:!!coat && !!compact,
      sound:!!coat && sound===true, avoidText:avoidText!==false, jump:jump&&!this.electron.nativeTheme?.prefersReducedMotion, size:bounded(size,24,coat?180:128,54), offset:bounded(offset,8,96,18),
      opacity:bounded(opacity,30,100,100), follow:bounded(follow,1,100,62)};
    if (this.win) {
      if (this.loading) return this.loading;
      this.refresh();
      return;
    }

    const win = new this.electron.BrowserWindow({
      title:'FeiMo助手 · 个性光标', width:this.config.size, height:this.config.size,
      show:false, frame:false, transparent:true, backgroundColor:'#00000000', hasShadow:false,
      skipTaskbar:true, focusable:false, alwaysOnTop:true, resizable:false, movable:false,
      fullscreenable:false, minimizable:false, maximizable:false, thickFrame:false,
      webPreferences:{
        partition:'feimo-zodiac-view',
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
      this.readAlt = modifierKey();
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
    const {image, coat, yarn, toy, sound, opacity} = this.config;
    const source = image || coat;
    if (source !== this.source || this.yarn !== yarn || this.toy !== toy || this.sound !== sound) {
      this.win.webContents.send('cursor-image:skin', {image,coat,yarn,toy,sound});
      if(this.source!==source){this.tap=null;this.pose=null;this.position=null;this.contact=null;this.pushWeight=0;}
      this.source = source;
      this.yarn = yarn;
      this.toy = toy;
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
        if (this.config.jump && !puppies.has(this.config.coat) && !this.folded && !this.hop.down && this.readEdit()) this.editPulse=true;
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
    if(!['delete','undo','copy','paste'].includes(event) || (event==='delete' && puppies.has(this.config?.coat) && !this.config.jump) ||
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
    let buttons = this.readButtons();
    const puppy=puppies.has(config.coat);
    const click = buttons & ~this.buttons;
    if (movement && Math.abs(point.x - this.point.x) > 1) this.facing = point.x < this.point.x ? 'left' : 'right';
    if(!(buttons&1))this.waitForRelease=false;
    const left = !!(buttons & 1)&&!this.waitForRelease;
    const manual = left && !!this.readAlt?.();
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
      avoid.sample(now,point,left,text,typing,manual,puppy);
    }
    const restoring=!!avoid?.press?.restore;
    if (!left || restoring) this.grab=null;
    else {
      this.grab??={...point,at:now};
      if(Math.hypot(point.x-this.grab.x,point.y-this.grab.y)>=5)this.grab.dragged=true;
    }
    const dragging=avoid ? avoid.dragging : !!this.grab?.dragged;
    const fold = avoid?.progress(now,this.electron.nativeTheme?.prefersReducedMotion) ?? 0;
    const folded = !!(avoid?.hidden || fold > 0);
    if (folded && !this.folded) this.hop = new DeleteHop();
    if (!puppy && !folded && this.folded && config.jump) this.hop.down = this.readEdit();
    this.folded = folded;
    if (movement || click || this.buttons!==buttons) this.lastMove = now;
    const lastPoint=this.point;
    this.point = point;
    this.buttons = buttons;
    // Keep the physical state for the wake probe, but never turn the press
    // that restored the companion into a second tap, push or bone chase.
    if(restoring)buttons&=~1;
    const prev = this.position;
    const display=screen.getDisplayNearestPoint(point);
    const elapsed=now-(this.tickTime??now);
    const pushing=dragging || (!!this.grab && now-this.grab.at>=225);
    const next=puppy ? puppyViewport(point,display,config.size) : config.coat ? followZodiac(point,display,config,prev,elapsed,pushing)
        : followPoint(point,display,config,prev?.zodiac?null:prev,elapsed);
    this.tickTime = now;
    this.position = next;
    const previousHop = this.hop.since;
    const lift=folded || puppy ? 0 : this.hop.sample(now,config.jump && (this.editPulse||this.readEdit()));
    this.editPulse=false;
    const offset=config.jump&&!modelAtlas.hasSkin(config.coat)?lift*Math.min(config.size/56,1.6):0;
    if(lift)this.lastMove=now;
    const {bounds} = display;
    const interactive=!puppy && config.coat && config.dot && !folded && !this.electron.nativeTheme?.prefersReducedMotion;
    if(!interactive || prev?.id!==display.id || prev?.size!==config.size || prev?.scaleFactor!==display.scaleFactor){
      this.contact=null;this.pushWeight=0;
    }
    if(interactive){
      if(click&3)this.contact={side:click&1?1:-1,down:now,up:Infinity};
      if(this.contact && !(buttons&(this.contact.side===1?1:2))){
        if(this.contact.up===Infinity)this.contact.up=now;
        if(now-this.contact.up>205)this.contact=null;
      }
      const target=Number(pushing);
      this.pushWeight=target+((this.pushWeight||0)-target)*Math.exp(-Math.min(elapsed,24)/48);
      if(Math.abs(this.pushWeight-target)<.005)this.pushWeight=target;
    }
    const shift=interactive?(modelAtlas.hasSkin(config.coat)?modelAtlas.contactOffset:contactOffset)(next,this.contact,this.pushWeight,now,bounds,config.coat):{x:0,y:0};
    const arc=Math.sin(Math.PI*fold)*(1-fold);
    const side=puppy?next.side:config.size;
    const x = puppy?next.x:dipPixel(next.x + shift.x + (point.x-config.size/2-next.x)*fold + (next.left?-1:1)*arc*config.size*.25);
    const y = puppy?next.y:dipPixel(clamp(next.y+shift.y-offset, bounds.y,bounds.y+bounds.height-config.size)*(1-fold)
      + (point.y-config.size/2)*fold - arc*config.size*.48);
    // Stay entirely transparent at rest. There is no reason to reposition
    // the invisible window on every pointer update.
    if (fold < 1 || this.lastFold !== 1) {
      // setPosition lets Windows round-trip the last DIP size on each step.
      // Pin the size too so a 125/150% monitor cannot grow the image in flight.
      if (!prev || prev.id !== next.id || prev.scaleFactor !== next.scaleFactor || prev.size !== next.size || prev.side !== next.side ||
          this.lastFold === 1 || x !== this.visibleX || y !== this.visibleY) {
        win.setBounds({x,y,width:side,height:side},false);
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
    const busy=!!(modelAtlas.hasSkin(config.coat)&&this.readText?.busy?.());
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
    if ((puppy && (!prev || prev.id!==display.id || prev.size!==config.size || prev.scaleFactor!==display.scaleFactor || prev.frame.width!==next.frame.width || prev.frame.height!==next.frame.height || prev.x!==x || prev.y!==y)) || delta || (config.coat && (prev?.reach!==next.reach || prev?.bearing!==next.bearing)) || dragging!==this.dragging || pose !== this.pose || busy!==!!this.busy || compact !== this.compact || facing !== this.lastFacing || buttons !== this.lastButtons || hop) {
      this.dragging=dragging;
      this.pose = pose;this.busy=busy;
      this.compact = compact;
      this.lastFacing = facing;
      this.lastButtons = buttons;
      // Drive the hoof cycle from actual forward travel. Side changes and
      // display corrections must never manufacture extra footsteps.
      const length=Math.hypot(dx,dy);
      const advance=delta&&length&&!dragging&&prev.size===next.size?
        clamp(((next.x-prev.x)*dx+(next.y-prev.y)*dy)/length,0,length*1.25):length;
      win.webContents.send('cursor-image:pose', {pose,compact,facing,buttons,dragging,...(busy||modelAtlas.hasSkin(config.coat)?{busy}:{}),
        ...(puppy?{puppy:{...next.frame,id:next.id,scaleFactor:next.scaleFactor}}:{}),
        click:folded ? 0 : click,hop,vx,vy,dx,dy,doubleClick,size:config.size,advance,bearing:next.bearing,reach:next.reach});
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
    this.win = this.timer = this.loading = this.readAlt = this.readButtons = this.source = this.config = null;
    this.visibleX=this.visibleY=this.readEdit=this.hop=null;
    this.readText=this.readTyping=this.inputMode=this.readMenu=this.avoid=this.lastFold=this.folded=null;
    this.contact=null;this.pushWeight=0;
    this.grab=this.dragging=this.tap=this.lastReceipt=null;
    this.compact=this.lastButtons=this.facing=this.lastFacing=null;
    this.pose = this.position = this.point = this.tickTime = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}
module.exports = {CursorImage, followPoint, followZodiac, contactOffset, DeleteHop, dipPixel, builtIn, puppyViewport};
