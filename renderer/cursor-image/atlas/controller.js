'use strict';
// A view is one camera on the same deformation clock, never a new animation.
// Input packets may arrive in batches or between two screen refreshes.
((root)=>{
  const CommonJS=typeof module==='object';
  const A=CommonJS?require('./index'):root.FeimoAtlas;
  const winding=(CommonJS?require('../motion').ZodiacMotion:root.ZodiacMotion).winding;
  const gait=new Set(['walk','run','dragWalk']);
  const receipts=new Set(['delete','undo','copy','paste']);
  const interaction=new Set(['left','right','both','drop','roll','wheelDown','turn','wake',...receipts]);
  const tau=Math.PI*2;
  const clip=(n,lo=0,hi=1)=>Math.min(hi,Math.max(lo,n));
  const arc=a=>Math.atan2(Math.sin(a),Math.cos(a));
  const seconds=ms=>ms*.001;
  // Durations include both bridges. Keep the centre of a press near the
  // host's contact timestamp. Sleep and gait use their own clocks.
  const duration=Object.freeze({left:346,right:362,both:490,drop:460,roll:510,wheelDown:510,
    turn:320,wake:665,delete:430,undo:490,copy:450,paste:450,dizzy:2450});
  const quietStages=[
    [3000,1970,'purr'],[8250,1640,'meow'],[13400,3410,'sit'],[19600,5350,'lie']
  ];
  function quiet(now,active,yarn) {
    const age=now-active;
    if(age>=25000)return ['sleep',active+25000];
    for(const [start,ms,key] of quietStages){
      if((key!=='purr'||yarn)&&age>=start&&age<start+ms)return [key,active+start,ms];
    }
    return ['idle',active];
  }
  function indexAt(key,elapsed,ms,phase) {
    const {frames,framesMain,mainStart}=A.actions[key];
    const t=Math.max(0,elapsed);
    if(gait.has(key)){
      // A stride starts only once. Follow travel even during the first step.
      if(t<65)return Math.min(7,Math.floor(t*8/65));
      return mainStart+Math.floor((phase%1)*framesMain);
    }
    if(key==='stretch'){
      // The final neutral bridge is played by the separate release clip.
      return Math.min(mainStart+Math.floor(framesMain*.63),Math.floor(t*.058));
    }
    if(ms){
      const p=clip(t/ms);
      // Rest on the authored seated/lying pose rather than looping the sit.
      if((key==='sit'||key==='lie')&&ms>2100){
        const ease=Math.min(1,t/830);
        if(ms-t>720)return Math.round(ease*24);
        return Math.min(frames-1,Math.floor(24+(frames-24)*clip(1-(ms-t)/720)));
      }
      if(key==='left'||key==='right'||key==='both'){
        // Eight neutral-to-contact steps within the first ~65 ms.
        return Math.min(frames-1,Math.floor(p<.18?p*mainStart/.18:mainStart+(p-.18)*(frames-mainStart)/.82));
      }
      return Math.min(frames-1,Math.floor(p*frames));
    }
    const f=Math.floor(t*A.fps/1000);
    if(f<mainStart)return f;
    return mainStart+(f-mainStart)%framesMain;
  }

  class Controller {
    constructor(skin,now=0){
      const id=A.identify(skin);
      if(!id)throw new RangeError('Unknown model skin');
      this.id=id;this.skin=skin;this.reset(now);
    }
    reset(now){
      this.active=this.tick=this.lastInput=this.enter=now;
      this.lastMove=this.lastTurn=this.lastWheel=this.lastClip=this.cooldown=-Infinity;
      this.phase=this.pending=this.speed=this.buttons=this.spin=this.shrink=0;
      this.x=this.y=this.dx=this.dy=this.trip=0;
      this.heading=this.target=1.19;this.view=A.heading(this.heading);
      this.key='idle';this.aimed=this.compact=this.drag=this.busy=this.fast=false;
      this.orbit=[];this.cue=this.held=this.fastSince=null;
      this.yarn=true;this.size=56;
    }
    trigger(key,now){
      this.cue={key,at:now,ms:duration[key]};
      this.active=now;
    }
    travel(data,now,dt,dragging){
      const dx=data.dx||0,dy=data.dy||0;
      if(!Number.isFinite(dx+dy)||(!dx&&!dy))return false;
      const gap=now-this.lastMove;
      this.dx+=dx;this.dy+=dy;
      this.trip+=Number.isFinite(data.advance)?Math.max(0,data.advance):Math.hypot(dx,dy);
      const dist=Math.hypot(this.dx,this.dy);
      if(!dist||gap>120&&dist<2)return false;
      const length=Math.min(this.trip,1.25*dist),x=this.dx,y=this.dy;
      this.dx=this.dy=this.trip=0;
      if(gap>125){
        this.speed=0;this.fast=false;this.fastSince=null;this.pending=0;
        this.x=this.y=0;
      }
      const v=Math.min(3000,Math.hypot(data.vx||0,data.vy||0)||dist/seconds(dt));
      this.speed+=(v-this.speed)*(gap>125?1:1-Math.exp(-dt/42));
      if(this.speed>850){
        this.fastSince??=now;
        if(now-this.fastSince>72)this.fast=true;
      }else{
        this.fastSince=null;
        if(this.speed<560)this.fast=false;
      }
      if(!dragging&&!this.buttons&&!this.cue&&gap<105&&now-this.lastTurn>550&&
          dist>=3&&Math.hypot(this.x,this.y)>=8&&x*this.x+y*this.y<-.6*dist*Math.hypot(this.x,this.y)){
        this.trigger('turn',now);
        this.lastTurn=now;this.x=this.y=0;
      }
      const k=Math.exp(-dt/56);
      this.x=this.x*k+x;this.y=this.y*k+y;
      const key=dragging?'dragWalk':this.fast?'run':'walk';
      const direction=Math.atan2(y,-x);
      if(!Number.isFinite(data.bearing)&&!this.aimed)this.target=direction;
      // Clamp the backlog so a pointer teleport cannot turn into a second of
      // walking in place. Descriptor lengths come from the root-motion tracks.
      this.pending=Math.min(.37,this.pending+length/Math.max(2,A.stride(this.id,key,this.size,direction)));
      this.lastMove=this.active=now;
      return true;
    }
    input(data,now){
      const dt=clip(now-this.lastInput,4,72);
      this.lastInput=now;
      if(data.reset)this.reset(now);
      if(data.compact!=null)this.compact=!!data.compact;
      if(data.yarn!=null)this.yarn=!!data.yarn;
      if(data.busy!=null)this.busy=!!data.busy;
      if(Number.isFinite(data.size))this.size=clip(data.size,24,180);
      if(Number.isFinite(data.bearing)){
        this.target=data.bearing;
        if(!this.aimed){
          this.heading=this.target;this.view=A.heading(this.heading);this.aimed=true;
        }
      }
      if(this.cue&&now-this.cue.at>=this.cue.ms)this.cue=null;
      const wasAsleep=now-this.active>=19600;
      const old=this.buttons,buttons=data.buttons==null?old:data.buttons&7;
      const down=buttons&~old,up=old&~buttons;
      const wasDragging=this.drag;
      const dragging=!!(buttons&1)&&(data.dragging??wasDragging);
      this.drag=dragging;this.buttons=buttons;
      const confirmed=receipts.has(data.receipt);
      if(buttons||up||data.wheel||confirmed||now<this.cooldown)this.orbit.length=0;
      else{
        const spin=winding(this.orbit,data.dx||0,data.dy||0,now,dt);
        if(spin){
          this.spin=spin;this.cooldown=now+5500;this.orbit.length=0;
          this.lastMove=-Infinity;this.pending=0;this.trigger('dizzy',now);
        }
      }
      if(this.cue?.key==='dizzy'){
        if(!(down&3)&&!confirmed)return;
        this.cue=null;
      }
      const moved=this.travel(data,now,dt,dragging);
      if(moved&&wasAsleep&&!buttons)this.trigger('wake',now);
      if(down&1)this.held=now;
      if(dragging){this.cue=null;this.active=now;return;}
      if(up&1){
        const release=wasDragging||this.held!=null&&now-this.held>=250;
        this.held=null;this.active=now;
        if(release)this.trigger('drop',now);
        else if(data.doubleClick)this.trigger('both',now);
      }
      if(down&3){
        this.trigger((buttons&3)===3?'both':down&1?'left':'right',now);
      }
      if(buttons&3)return;
      if(confirmed||data.hop)this.trigger(confirmed?data.receipt:'delete',now);
      else if(data.wheel){
        const key=data.wheel>0?'roll':'wheelDown';
        // Consecutive detents must not hold the animation on its first frame.
        if(this.cue?.key!==key||now-this.lastWheel>=duration[key]*.78){
          this.trigger(key,now);this.lastWheel=now;
        }
      }
    }
    sample(now,reduced=false){
      const dt=clip(now-this.tick,0,80);
      this.tick=now;
      const gap=arc(this.target-this.heading);
      this.heading+=reduced?gap:gap*(1-Math.exp(-dt/24));
      if(Math.abs(arc(this.heading-this.view*tau/24))>tau/24*.595)this.view=A.heading(this.heading);
      this.shrink=reduced?Number(this.compact):
        this.shrink+(Number(this.compact)-this.shrink)*(1-Math.exp(-dt/60));
      if(this.cue&&now-this.cue.at>=this.cue.ms)this.cue=null;
      const moving=now-this.lastMove<105;
      let key,ms,at;
      if(reduced)key='idle';
      else if(this.drag)key=moving?'dragWalk':'stretch';
      else if(this.held!=null&&now-this.held>=250)key='stretch';
      else if(this.cue)({key,ms,at}=this.cue);
      else if(this.busy)key='loading';
      else if(moving)key=this.fast?'run':'walk';
      else if(this.buttons)key='idle';
      else [key,at,ms]=quiet(now,this.active,this.yarn);
      const same=this.key===key;
      if(!same){
        const running=gait.has(this.key)&&gait.has(key);
        this.enter=running?now-65:now;
        this.key=key;
      }
      if(gait.has(key)){
        const n=A.actions[key].framesMain;
        const advance=Math.min(this.pending,Math.min(.24,dt*.054/n));
        this.phase=(this.phase+advance)%1;
        this.pending-=advance;
      }else if(!moving)this.pending=0;
      if(key==='idle'||key==='loading')at=this.enter;
      const elapsed=now-(at??this.enter);
      const frame=reduced?A.bridge:indexAt(key,elapsed,ms,this.phase);
      const turning=Math.abs(gap)>.012||Math.abs(this.shrink-Number(this.compact))>.005;
      const slow=key==='idle'||key==='sleep'||key==='loading';
      const next=reduced?Infinity:!turning&&key==='stretch'&&elapsed>500?Infinity:
        !turning&&slow&&!(this.held!=null)?Math.max(1,1000/A.fps-elapsed%(1000/A.fps)-8):0;
      return {key,frame,view:this.view,heading:this.heading,compact:this.shrink,event:A.actions[key].event,
        phase:this.phase,elapsed,spin:this.spin,still:reduced,next};
    }
  }
  const api={Controller,indexAt,interaction};
  if(CommonJS)module.exports=api;
  else root.FeimoAtlasMotion=api;
})(globalThis);
