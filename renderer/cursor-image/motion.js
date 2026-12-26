'use strict';
// Independent choreography for the two FeiMo carvings. All units are DIP / ms.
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

  class ZodiacMotion {
    static events = events;
    static skins = Object.freeze(['sheep']);

    constructor(skin, now=0) {
      if (!ZodiacMotion.skins.includes(skin)) throw RangeError('Unknown zodiac skin');
      this.skin=skin;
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
      const ms=cycle.has(name)?(continuous?Infinity:gait.specs[this.skin][name].period*3):
        name==='rest'?1600:name==='hold'||name==='hover'?1100:this.duration(name);
      Object.assign(this,new ZodiacMotion(this.skin,now));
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
      const span=data.size>0 ? gait.specs[this.skin][action].span*data.size*(1-.36*this.shrink)/512 :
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
      if (data.reset) {
        const {compact,heading,view,aimed,face}=this;
        Object.assign(this,new ZodiacMotion(this.skin,now),{compact,heading,view,aimed,face,
          drawFace:face,targetAngle:heading,cue:null});
        return;
      }
      const asleep=now-this.active>=25000 && !this.dragging && this.pressed==null;
      const moved=this.travel(data,now,dt);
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

    sample(now,reduced=false) {
      const dt=Math.max(0,now-this.lastTick);
      this.lastTick=now;
      this.shrink=reduced?Number(this.compact):
        this.shrink+(Number(this.compact)-this.shrink)*(1-Math.exp(-dt/48));
      if (reduced) {
        this.cue=this.demo=null;
        this.stride=this.steps;
        this.pose='hover';
        this.previous=this.lastSample=null;
        this.drawFace=this.face=-1;
        this.heading=this.targetAngle=this.view=0;this.aimed=false;
        return {event:'hover',frame:'hover',face:-1,compact:this.shrink,still:true,next:Infinity};
      }
      if (this.demo && now-this.demo.at>=this.demo.ms) this.demo=null;
      if (this.cue && now-this.cue.at>=this.cue.ms) this.cue=null;
      const demo=this.demo, after=now-this.lastTravel, idle=now-this.active;
      const held=this.pressed==null?0:now-this.pressed;
      const cue=this.cue;
      let event=demo?.name ?? (this.dragging?'drag':held>=360?'hold':cue?.name ??
        (after<100?(this.fast?'dash':'move'):idle>=25000?'rest':'hover'));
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
          Math.max(this.enter,this.lastTravel+105) : now;
        this.pose=event;
        this.drawFace=face;
      }
      const dissolve=event==='rest'||this.previous?.frame==='rest'?80:
        event==='click'||event==='double'?38:event==='turn'?36:45;
      const mix=smooth((now-this.enter)/dissolve);
      if (mix>=1) this.previous=null;
      const walking=cycle.has(event);
      if (demo && walking) {
        const period=gait.specs[this.skin][event].period;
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
      const travel=walking?this.stride*gait.specs[this.skin][event].span:0;
      let next=0;
      if (!demo && !cue && !this.dragging && this.pressed==null && this.secondary==null &&
          mix>=1 && Math.abs(Number(this.compact)-this.shrink)<.002) {
        if(event==='rest' && t>=900) next=Infinity;
        if(event==='hover' && idle>1050) next=Math.min(105,25000-idle);
      }
      if (!demo && (event==='hold'||event==='drag') && pace===0 && now-this.enter>350) next=110;
      // Keep the actual last stride for the outgoing exposure, never an
      // unrelated neutral pose. A rear view is held across the pivot.
      const artworkFace=event==='turn'?(this.skin==='horse'?-1:1)*(demo?-1:cue.incoming):face;
      const state={event,frame:event,t,u,ms,end,phase,pace,travel,braced,view:this.view,heading:this.heading,face:artworkFace,compact:this.shrink,
        tilt:this.bodyPitch,at:now,press:this.pressed!=null && held<360?smooth(held/75):0,
        roll:cue?.count||1};
      this.lastSample=state;
      return {...state,face,mix,previous:this.previous,next,artworkFace};
    }
  }
  if (typeof module==='object') module.exports={ZodiacMotion};
  else root.ZodiacMotion=ZodiacMotion;
})(globalThis);
