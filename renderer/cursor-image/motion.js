'use strict';
// Independent choreography for the FeiMo companions. All units are DIP / ms.
// The clock and the pointer path are inputs; no frame index or OS data is read here.
((root) => {
  const gait=typeof module==='object'?require('./gait'):root.ZodiacGait;
  const beats = Object.freeze({hover:400, move:480, dash:300, turn:260, click:260,
    double:320, right:300, hold:220, drag:480, drop:240, wheelUp:360, wheelDown:360,
    delete:300, undo:300, copy:260, paste:300, rest:900, wake:320});
  const events = Object.freeze(Object.keys(beats));
  const official = ['delete','undo','copy','paste'];
  const cycle = new Set(['move','drag','dash']);
  const clamp = (n, max=1) => Math.max(0, Math.min(max, n));
  const smooth = x => (x=clamp(x), x*x*(3-2*x));
  const TAU = 2*Math.PI;
  const distance = Math.hypot;
  const dizzyMs=2300;
  const teases=[3000,8900,16400];
  const pulse=(t,peak,end)=>smooth(t/peak)*(1-smooth((t-peak)/(end-peak)));
  const quiet=()=>({left:0,right:0,push:0,tease:0,dizzy:0,dizzyTime:0,spin:0,
    rest:0,wake:0,run:0,speed:0,step:0,angle:0});

  // Observe relative displacements only. The renderer never needs desktop
  // coordinates. Coalesce tiny samples before measuring the change of tangent.
  function winding(path,dx,dy,now,dt) {
    if(!dx&&!dy)return 0;
    if(!Number.isFinite(dx+dy)||distance(dx,dy)>180){path.length=0;return 0;}
    if(path.length && now-path.lastMove>150)path.length=0;
    if(!path.length){
      path.x=path.y=0;
      path.push({x:0,y:0,t:now-dt,length:0,turn:0,bend:0});
    }
    path.lastMove=now;
    const last=path[path.length-1];
    const x=path.x+=dx,y=path.y+=dy;
    const d=distance(x-last.x,y-last.y);
    const finish=last.bend>=11 && distance(x-path[0].x,y-path[0].y)<5;
    if(!d || (!finish && (d<5 || now-last.t<5)))return 0;
    const angle=Math.atan2(y-last.y,x-last.x);
    const gap=angle-(last.angle??angle);
    const change=Math.atan2(Math.sin(gap),Math.cos(gap));
    if(Math.abs(change)>1.7){path.length=0;return 0;}
    const end={x,y,t:now,angle,length:last.length+d,turn:last.turn+change,bend:last.bend+Math.abs(change)};
    path.push(end);
    while(path[0].t<now-3800)path.shift();
    // Use the latest two turns, allowing a straight lead-in before the orbit.
    if(path.length<24 || end.length-path[0].length<275 || end.bend-path[0].bend<11)return 0;
    let start=path.length-2;
    while(start>0 && Math.abs(end.turn-path[start].turn)<2*TAU+.65)start--;
    const first=path[start],elapsed=now-first.t,length=end.length-first.length;
    if(elapsed<400 || length<275 || length/elapsed<.14 || Math.abs(end.turn-first.turn)<10)return 0;
    // Tangents alone also count spirals, repeated hooks and corner flicks.
    // Require two complete signed revolutions around a common interior point.
    let l=x,r=x,u=y,b=y;
    for(let i=start;i<path.length;i++){
      const p=path[i];
      l=Math.min(l,p.x);r=Math.max(r,p.x);u=Math.min(u,p.y);b=Math.max(b,p.y);
    }
    const small=Math.min(r-l,b-u),large=Math.max(r-l,b-u);
    if(small<36 || small<.46*large)return 0;
    const cx=(l+r)/2,cy=(u+b)/2;
    // Integer DIP rounding makes consecutive short tangents noisy. Judge
    // direction consistency from radial angles, not the accumulated noise.
    let ax=first.x-cx,ay=first.y-cy,sweep=0,total=0;
    for(let i=start+1;i<path.length;i++){
      const bx=path[i].x-cx,by=path[i].y-cy;
      if(distance(bx,by)<.19*small)return 0;
      const arc=Math.atan2(ax*by-ay*bx,ax*bx+ay*by);
      sweep+=arc;total+=Math.abs(arc);
      ax=bx;ay=by;
    }
    return Math.abs(sweep)>=2*TAU-1e-6 && Math.abs(sweep)>.85*total?Math.sign(sweep):0;
  }

  // Keep an attack after a very fast up event. A tap between two animation
  // frames should still read as one full contact, never a missed press.
  function hoof(press,now){
    if(!press)return 0;
    return (press.from+(1-press.from)*smooth((now-press.at)/68))*(1-smooth((now-press.up)/205));
  }

  class ZodiacMotion {
    // The sculpted rigs share only gesture recognition with this renderer.
    static winding = winding;
    static events = events;
    // Only skins with an installed 24-view atlas belong in the asset loader.
    static skins = Object.freeze(['sheep','horse']);
    static kinds = ZodiacMotion.skins;

    constructor(skin, now=0) {
      if (!ZodiacMotion.kinds.includes(skin)) throw RangeError('Unknown zodiac skin');
      this.kind=this.skin=skin;
      this.specs=gait.specs[skin];
      this.orbit=[];
      this.dizzyAt=this.woke=this.coolUntil=-Infinity;
      this.spin=this.runMix=this.playSpeed=this.sleepWeight=0;
      this.leftHoof=this.rightHoof=null;
      this.yarn=true;
      this.lastInput=this.active=this.lastTick=now;
      this.startedWalking=this.lastTravel=this.lastTurn=this.lastTap=this.lastScroll=this.lastBurst=-Infinity;
      this.pressed=this.secondary=this.fastSince=null;
      this.dragging=this.fast=this.compact=false;
      this.stride=this.steps=this.pitch=this.bodyPitch=this.shrink=0;
      this.face=this.drawFace=-1;
      this.heading=this.targetAngle=this.view=0;
      this.aimed=false;
      this.speed=this.heldX=this.heldY=this.heldTravel=this.tapX=this.tapY=0;
      this.history=[];
      this.pose='hover';
      this.previous=this.lastSample=null;
      this.enter=now;
    }

    duration(name) { return name==='click' && this.skin==='sheep' ? 300 : beats[name]; }

    // Explicit rehearsal clock. Live input takes back control immediately.
    play(name,now,continuous=false) {
      if (!events.includes(name)) throw RangeError('Unknown zodiac action');
      const ms=cycle.has(name)?(continuous?Infinity:this.specs[name].period*3):
        name==='rest'?1600:name==='hold'||name==='hover'?1100:this.duration(name);
      const {yarn}=this;
      Object.assign(this,new ZodiacMotion(this.skin,now),{yarn});
      this.cue=null;
      this.demo={name,at:now,ms};
      if (name==='turn') this.face=1;
      return ms;
    }

    cueAction(name,now) {
      this.cue={name,at:now,ms:this.duration(name)};
    }

    travel(data,now,dt) {
      let dx=data.dx??(data.vx||0)*dt/1000, dy=data.dy??(data.vy||0)*dt/1000;
      if (!dx && !dy) return false;
      this.tapX+=dx;
      this.tapY+=dy;
      const gap=now-this.lastTravel;
      if (gap>120) {
        this.speed=0;
        this.fastSince=null;
        this.fast=false;
        this.history.length=0;
      }
      this.heldX+=dx;
      this.heldY+=dy;
      this.heldTravel+=data.advance??distance(dx,dy);
      if (gap>90 && distance(this.heldX,this.heldY)<3) return false;
      dx=this.heldX; dy=this.heldY;
      this.heldX=this.heldY=0;
      const d=distance(dx,dy);
      const advance=Math.min(this.heldTravel,1.25*d);
      this.heldTravel=0;
      if (!d) return false;
      if(gap>120) {
        this.startedWalking=now;
        if(!this.dragging && this.pose==='hover')this.steps=this.stride;
      }
      const speed=distance(data.vx||0,data.vy||0)||1000*d/dt;
      this.speed+=((Math.min(2400,speed))-this.speed)*(gap>120?1:1-Math.exp(-dt/34));
      if (this.speed>900) {
        this.fastSince??=now;
        if (now-this.fastSince>=80) this.fast=true;
      } else {
        this.fastSince=null;
        if (this.speed<600) this.fast=false;
      }

      // Search for two opposing travel segments. A one-pixel sign flip, slow
      // curve or noisy fingertip cannot turn the entire figure round.
      const h=this.history;
      h.push({x:dx,y:dy,t:now});
      while(h.length && h[0].t<now-120) h.shift();
      let x=0,y=0,backX=0,backY=0;
      for (let i=h.length-1;i>=0;i--) {
        if (distance(x,y)<12) {x+=h[i].x;y+=h[i].y;}
        else {backX+=h[i].x;backY+=h[i].y;}
      }
      const a=distance(x,y),b=distance(backX,backY);
      if (now-this.lastTurn>=250 && a>=12 && b>=12 && x*backX+y*backY<-.5*a*b) {
        if (!this.dragging && this.pressed==null && (!this.cue || this.cue.name==='turn')) {
          this.cueAction('turn',now);
          this.cue.incoming=this.face;
          this.lastTurn=now;
        }
        h.splice(0,h.length-1);
      }
      const threshold=now-this.lastTurn<250 ? 12 : 3;
      if (Math.abs(x)>Math.abs(y)*.22 && Math.abs(x)>=threshold) this.face=Math.sign(x);
      // The view dial starts on the left, with the camera looking down at
      // the carving. A quarter turn brings the animal towards the viewer.
      if(a>=threshold){
        this.targetAngle=Math.atan2(y,-x);
        if(!this.aimed){
          this.heading=this.targetAngle;
          this.aimed=true;
        }
      }
      this.pitch=dy/d;
      // Distance drives the gait. Cap very rapid flicks to keep hoof beats readable.
      const action=(data.dragging??this.dragging)?'drag':this.fast?'dash':'move';
      const span=data.size>0 ? this.specs[action].span*data.size*(1-.36*this.shrink)/512 :
        this.fast?280:this.skin==='horse'?154:125;
      const interval=action==='dash'?245:action==='drag'?375:335;
      this.steps+=Math.min(advance/span,dt/interval);
      this.lastTravel=now;
      return true;
    }

    input(data,now) {
      this.demo=null;
      const dt=Math.max(1,Math.min(48,now-this.lastInput||12));
      this.lastInput=now;
      if (this.cue && now>=this.cue.at+this.cue.ms) this.cue=null;
      if (data.compact!=null) this.compact=!!data.compact;
      if (data.yarn!=null) this.yarn=!!data.yarn;
      if (data.reset) {
        const {compact,heading,view,aimed,face,yarn}=this;
        Object.assign(this,new ZodiacMotion(this.skin,now),{compact,heading,view,aimed,face,yarn,
          drawFace:face,targetAngle:heading,cue:null});
        return;
      }
      const asleep=now-this.active>=25000 && !this.dragging && this.pressed==null && this.secondary==null;
      if(data.buttons!=null){
        for(const [slot,mask] of [['leftHoof',1],['rightHoof',2]]){
          const contact=this[slot];
          if(data.buttons&mask){
            if(!contact || contact.up!==Infinity){
              this[slot]={at:now,up:Infinity,push:now+225,from:Math.max(.06,hoof(contact,now))};
            }
          }else if(contact?.up===Infinity)contact.up=now;
        }
        if(data.dragging && this.leftHoof?.up===Infinity)this.leftHoof.push=Math.min(this.leftHoof.push,now);
      }
      const busy=data.buttons||data.dragging||this.dragging||this.pressed!=null||this.secondary!=null||
        data.wheel||official.includes(data.receipt);
      if(busy || now<this.coolUntil)this.orbit.length=0;
      else {
        const spin=winding(this.orbit,data.dx??0,data.dy??0,now,dt);
        if(spin){
          this.spin=spin;
          this.dizzyAt=this.active=now;
          this.coolUntil=now+5500;
          this.orbit.length=this.history.length=0;
          this.lastTravel=-Infinity;
          this.heldX=this.heldY=this.heldTravel=this.speed=0;
          this.fast=false;
          this.steps=this.stride;
          if(this.cue?.name==='turn')this.cue=null;
        }
      }
      if(now-this.dizzyAt<dizzyMs && (data.buttons&3)){
        this.dizzyAt=-Infinity;
        this.sleepWeight=0;
        this.woke=now;
      }
      const aimed=this.aimed;
      const moved=now-this.dizzyAt>=dizzyMs && this.travel(data,now,dt);
      if(Number.isFinite(data.bearing)){
        this.targetAngle=data.bearing;
        if(!aimed){this.heading=this.targetAngle;this.aimed=true;}
        const horizontal=Math.cos(data.bearing);
        if(Math.abs(horizontal)>.2)this.face=horizontal>0?-1:1;
      }
      if(asleep && (moved || data.buttons || data.wheel || official.includes(data.receipt))){
        this.sleepWeight=smooth((now-this.active-25000)/750);
        this.woke=now;
      }
      if (moved) {
        this.active=now;
        if (asleep) this.cueAction('wake',now);
      }
      if (data.buttons!=null) {
        const left=data.buttons&1, right=data.buttons&2;
        if (left && data.dragging) {
          this.active=now;
          this.cue=null;
          this.pressed=this.secondary=null;
          this.lastTap=-Infinity;
          this.dragging=true;
          return;
        }
        if (this.dragging) {
          this.dragging=false;
          this.active=now;
          this.cueAction('drop',now);
          return;
        }
        if (left && this.pressed==null) {
          this.active=this.pressed=now;
          if(this.cue?.name!=='click') this.cue=null;
        }
        if (!left && this.pressed!=null) {
          this.active=now;
          const held=now-this.pressed>=360;
          this.pressed=null;
          const twice=!held && (data.doubleClick??(now-this.lastTap<=450 && distance(this.tapX,this.tapY)<=4));
          if (!held && (twice || now-this.lastBurst>=250)) {
            this.cueAction(twice?'double':'click',now);
            this.lastBurst=now;
          }
          this.lastTap=held||twice?-Infinity:now;
          this.tapX=this.tapY=0;
        }
        if (right && this.secondary==null) {
          this.active=this.secondary=now;
          this.lastTap=-Infinity;
          this.cue=null;
        }
        if (!right && this.secondary!=null) {
          this.active=now;
          this.secondary=null;
          if (this.pressed==null) this.cueAction('right',now);
        }
      }
      if (this.dragging || this.pressed!=null) return;
      if (official.includes(data.receipt)) {
        this.active=now;
        this.lastTap=-Infinity;
        this.cueAction(data.receipt,now);
      } else if (data.wheel) {
        this.active=now;
        const name=data.wheel>0?'wheelUp':'wheelDown';
        const burst=this.cue?.name===name && now-this.lastScroll<=160;
        this.lastScroll=now;
        if (!this.cue || this.cue.name.startsWith('wheel') || ['turn','wake'].includes(this.cue.name)) {
          if (!burst) this.cueAction(name,now);
          else {
            const cue=this.cue;
            cue.count=Math.min(3,(cue.count||1)+1);
            cue.ms=now-cue.at+this.duration(name);
          }
        }
      }
    }

    playState(now,dt,event,t,pace) {
      const age=now-this.dizzyAt;
      const dizzy=age<dizzyMs?(.06+.94*smooth(age/210))*(1-smooth((age-1710)/590)):0;
      const wake=Math.max(pulse(now-this.woke,120,395),pulse(age-1730,420,795),
        event==='wake'?pulse(t,125,320):0);
      const idle=now-this.active;
      const tease=event==='hover' && this.yarn &&
        this.pressed==null && this.secondary==null && !this.demo ?
        Math.max(...teases.map(start=>pulse(idle-start,610,1500))):0;
      const contact=this.leftHoof;
      let push=contact?smooth((Math.min(now,contact.up)-contact.push)/140)*
        (1-smooth((now-contact.up)/230)):0;
      let left=hoof(contact,now),right=hoof(this.rightHoof,now);
      // Put the tapping hoof back down before the shoulders start to bow.
      if(contact)left*=1-smooth((Math.min(now,contact.up)-contact.at-127)/98);
      if(this.demo){
        if(event==='click')left=pulse(t,72,this.duration(event));
        if(event==='double')left=pulse(t%160,50,160);
        if(event==='right')right=pulse(t,74,300);
        if(event==='drag'||event==='hold')left=push=smooth(t/140);
      }
      const running=event==='dash'?pace:0;
      const speed=this.demo?pace*(event==='dash'?1:.42):clamp(this.speed/1100)*
        (1-smooth((now-this.lastTravel-46)/115));
      this.runMix+=(running-this.runMix)*(1-Math.exp(-dt/85));
      this.playSpeed+=(speed-this.playSpeed)*(1-Math.exp(-dt/43));
      return {left,right,push,tease,
        dizzy,dizzyTime:dizzy?age:0,spin:dizzy?this.spin:0,
        rest:event==='rest'?smooth(t/750):this.sleepWeight*(1-smooth((now-this.woke)/240)),wake,
        run:this.runMix,speed:this.playSpeed,step:this.stride*TAU,angle:this.heading};
    }

    sample(now,reduced=false) {
      const dt=Math.max(0,now-this.lastTick);
      this.lastTick=now;
      this.shrink=reduced?Number(this.compact):
        this.shrink+(Number(this.compact)-this.shrink)*(1-Math.exp(-dt/48));
      if (reduced) {
        const {compact,shrink,yarn}=this;
        Object.assign(this,new ZodiacMotion(this.skin,now),{compact,shrink,yarn,cue:null,demo:null});
        return {event:'hover',frame:'hover',face:-1,compact:shrink,still:true,next:Infinity,play:quiet()};
      }
      if (this.demo && now-this.demo.at>=this.demo.ms) this.demo=null;
      if (this.cue && now-this.cue.at>=this.cue.ms) this.cue=null;
      const demo=this.demo, after=now-this.lastTravel, idle=now-this.active;
      const held=this.pressed==null?0:now-this.pressed;
      const cue=this.cue;
      let event=demo?.name ?? (this.dragging?'drag':held>=360?'hold':cue?.name ??
        (after<100?(this.fast?'dash':'move'):idle>=25000&&this.secondary==null?'rest':'hover'));
      const t=demo?now-demo.at:event==='hold'?held-360:event==='rest'?idle-25000:
        event===cue?.name?now-cue.at:event==='hover'?idle:after;
      const ms=this.duration(event);
      const end=demo?.ms??cue?.ms??ms;
      const u=clamp(t/ms);
      // Follow the short arc and keep the stride clock running across 23→0.
      // Hysteresis prevents one-pixel jitter from alternating two drawings.
      if(demo)this.heading=event==='turn'?Math.PI*smooth(u):0;
      else{
        const gap=this.targetAngle-this.heading;
        const arc=Math.atan2(Math.sin(gap),Math.cos(gap));
        const limit=dt*(event==='turn'?.021:.028);
        this.heading+=Math.max(-limit,Math.min(limit,arc*(1-Math.exp(-dt/28))));
      }
      const sector=this.heading*24/TAU;
      const error=sector-this.view;
      if(Math.abs(error-24*Math.round(error/24))>.58)
        this.view=((Math.round(sector)%24)+24)%24;
      // Face is kept for legacy custom pictures and the direction fallback.
      const face=event==='turn' && t<122 ? (demo?-1:cue.incoming) : this.face;
      // A paused drag retains the original full-body braced pose. The same
      // running phase resumes on movement, independent of the held time.
      const braced=event==='drag' && !demo && after>=105;
      if (event!==this.pose ||
          (event==='drag' && braced!==this.lastSample?.braced)) {
        this.previous=this.lastSample||{frame:this.pose,face:this.drawFace,still:true};
        // Start a stop transition at the actual end of its grace period,
        // even if no paint was requested while the application was idle.
        this.enter=braced && this.pose==='drag' && !this.lastSample?.braced ?
          Math.max(this.enter,this.lastTravel+105) : event==='rest' && !demo ? now-t : now;
        this.pose=event;
        this.drawFace=face;
      }
      const dissolve=event==='rest'||this.previous?.frame==='rest'?80:
        event==='click'||event==='double'?38:event==='turn'?36:45;
      const mix=smooth((now-this.enter)/dissolve);
      if (mix>=1) this.previous=null;
      const walking=cycle.has(event);
      if (demo && walking) {
        const period=this.specs[event].period;
        // Integrate a smooth start to avoid a velocity discontinuity on replay.
        const ramp=115, q=clamp(t/ramp);
        this.stride=(ramp*(q*q*q-.5*q*q*q*q)+Math.max(0,t-ramp))/period;
      }
      else {
        let target=this.steps;
        if (!this.dragging && after>=95) target+=(Math.round(target*2)/2-target)*smooth((after-95)/100);
        this.stride+=(target-this.stride)*(1-Math.exp(-dt/29));
      }
      this.bodyPitch+=((after>90?0:this.pitch)-this.bodyPitch)*(1-Math.exp(-dt/70));
      const pace=!walking?0:demo?smooth((end-t)/110):
        (1-smooth((after-64)/125))*smooth((now-this.startedWalking)/90);
      const phase=(this.stride%1)*TAU;
      const travel=walking?this.stride*this.specs[event].span:0;
      const play=this.playState(now,dt,event,t,pace);
      let next=0;
      if (!demo && !cue && !this.dragging && this.pressed==null && this.secondary==null &&
          mix>=1 && Math.abs(Number(this.compact)-this.shrink)<.002) {
        if(event==='rest' && t>=900) next=Infinity;
        if(event==='hover' && idle>1050) {
          const teaseAt=this.yarn?teases.find(start=>start>idle):null;
          next=Math.min(teaseAt??25000,25000)-idle;
        }
      }
      if (!demo && (event==='hold'||event==='drag') && pace===0 && now-this.enter>350) next=Infinity;
      if(!demo && this.secondary!=null && this.pressed==null && !cue && after>=200 && now-this.secondary>250)next=Infinity;
      for(const contact of [this.leftHoof,this.rightHoof]){
        if(contact && (now-contact.at<70 || (contact.up<=now && now-contact.up<230)))next=0;
      }
      if(play.dizzy || play.wake || play.tease || now-this.woke<395 ||
         now-this.dizzyAt<2525 || (this.yarn&&teases.includes(idle)) ||
         Math.abs(Math.sin((this.targetAngle-this.heading)*.5))>.0005)next=0;
      // Keep the actual last stride for the outgoing exposure, never an
      // unrelated neutral pose. A rear view is held across the pivot.
      const artworkFace=event==='turn'?(this.skin==='horse'?-1:1)*(demo?-1:cue.incoming):face;
      const state={event,frame:event,t,u,ms,end,phase,pace,travel,braced,view:this.view,heading:this.heading,face:artworkFace,compact:this.shrink,play,
        tilt:this.bodyPitch,at:now,press:this.pressed!=null && held<360?smooth(held/75):0,
        roll:cue?.count||1};
      this.lastSample=state;
      return {...state,face,mix,previous:this.previous,next,artworkFace};
    }
  }
  if (typeof module==='object') module.exports={ZodiacMotion};
  else root.ZodiacMotion=ZodiacMotion;
})(globalThis);
