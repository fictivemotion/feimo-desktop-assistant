'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ZodiacMotion}=require('../renderer/cursor-image/motion');
const {choreography}=require('../renderer/cursor-image/sculpture');
const events='hover move dash turn click double right hold drag drop wheelUp wheelDown delete undo copy paste rest wake'.split(' ');
const both=(name,check)=>test(name,()=>{
  for(const skin of ZodiacMotion.skins)check(new ZodiacMotion(skin),skin);
});
function send(actor,t,data){actor.input(data,t);return actor.sample(t);}

both('all 18 keys produce finite joint and body poses throughout rehearsal', (actor,skin)=>{
  assert.deepEqual(ZodiacMotion.events,events);
  for(const event of events){
    const duration=actor.play(event,0);
    for(let t=0;t<duration;t+=16){
      const s=actor.sample(t),{x,y,angle,part}=choreography(skin,s);
      assert.equal(s.event,event);
      assert.equal(s.frame,event);
      assert.ok([x,y,angle,s.phase,s.tilt,...Object.values(part)].every(Number.isFinite),skin+'/'+event);
      assert.ok([s.pace,s.u,s.mix,s.compact].every(v=>v>=0 && v<=1));
    }
  }
  actor.play('move',0);
  assert.equal(send(actor,40,{buttons:1,dragging:true}).event,'drag','live input overrides rehearsal');
});

both('dash requires more than 900 DIP/s for 80 ms and keeps running until speed falls below 600', (m,skin)=>{
  const edge=new ZodiacMotion(skin);
  for(let t=0;t<=120;t+=10)assert.equal(send(edge,t,{vx:900,dx:9}).event,'move');
  for(const t of [0,20,40,60,79])assert.equal(send(m,t,{vx:1000,dx:10}).event,'move');
  assert.equal(send(m,80,{vx:1000,dx:1}).event,'dash');
  for(let t=100;t<=260;t+=20)assert.equal(send(m,t,{vx:720,dx:14.4}).event,'dash');
  for(let t=280;t<=400;t+=20)send(m,t,{vx:440,dx:8.8});
  assert.equal(m.sample(400).event,'move');
});

both('equal travel gives the same gait at 60, 144 and 240 Hz and settles after stopping',(slow,skin)=>{
  const phases=[];
  for(const hz of [60,144,240]){
    const m=new ZodiacMotion(skin);
    send(m,0,{dx:4,vx:180});
    let state;
    for(let i=1;i<=hz;i++)state=send(m,i*1000/hz,{dx:180/hz,vx:180});
    assert.equal(state.event,'move');
    assert.ok(state.pace>.99);
    assert.ok(state.phase>.1 && state.phase<2*Math.PI);
    phases.push(state.phase);
    assert.equal(m.sample(1240).pace,0);
    assert.ok(Math.abs(Math.sin(m.sample(1700).phase))<.001,'settle on a nearby hoof contact');
  }
  assert.ok(Math.max(...phases)-Math.min(...phases)<.07);
  send(slow,0,{dx:4,vx:90});
  for(let t=20;t<=2000;t+=20){
    const frame=send(slow,t,{dx:1.8,vx:90});
    if(t===1000)assert.ok(Math.abs(frame.phase-phases[0])>1,'same time, half the travel');
    if(t===2000)assert.ok(Math.abs(frame.phase-phases[0])<.15,'same travel, double the time');
  }
});

both('slow steps follow the visible stride length, and compensation never counts as travel',(actor,skin)=>{
  const {specs}=require('../renderer/cursor-image/gait');
  for(const size of [48,72,128]){
    const m=new ZodiacMotion(skin),span=specs[skin].move.span*size/512;
    send(m,0,{size,dx:-3,advance:0,vx:-30});
    for(let i=1;i<=60;i++)send(m,i*20,{size,dx:-span/60,advance:span/60,vx:-span/1.2});
    assert.ok(Math.abs(m.steps-1)<1e-6,skin+' '+size+'DIP must advance one complete stride');
    send(m,1220,{size,dx:1,advance:0,vx:20});
    assert.ok(Math.abs(m.steps-1)<1e-6,'zero projected movement');
  }
});

both('a paused drag exposes the original loaded pose then continues the previous stride',m=>{
  const go={size:72,dx:4,vx:100,buttons:1,dragging:true};
  for(let i=0;i<12;i++)send(m,40*i,go);
  assert.equal(m.sample(520).braced,false);
  assert.equal(m.sample(550).braced,true);
  const stop=m.sample(1010);
  assert.equal(stop.braced,true);assert.equal(stop.mix,1);
  const next=send(m,1020,go);
  assert.equal(next.braced,false);assert.equal(next.previous.braced,true);
  assert.ok(next.travel>=stop.travel,'resume without rewinding the step');
});

both('a reversal pivots once and does not flip back for minor jitter inside 250 ms',(m,skin)=>{
  const noise=new ZodiacMotion(skin);
  for(let i=0;i<16;i++)assert.equal(send(noise,i*10,{dx:i%2?1:-1}).event,'hover');
  assert.equal(send(m,10,{dx:15}).face,1);
  const turn=send(m,30,{dx:-15});
  assert.equal(turn.event,'turn');assert.equal(turn.face,1);
  assert.equal(m.sample(160).face,-1);
  for(const [t,dx] of [[175,3],[225,-6]]){
    const f=send(m,t,{dx});
    assert.equal(f.face,-1);
    assert.equal(f.t,t-30,'do not restart the pivot');
  }
  assert.notEqual(m.sample(300).event,'turn');
  assert.equal(send(m,440,{dx:15}).face,1);
});

both('press prepares, release commits, and the host decides a double or secondary click',(m,skin)=>{
  send(m,10,{buttons:1});
  assert.equal(m.sample(90).event,'hover');assert.ok(m.sample(90).press>.9);
  const tap=send(m,105,{buttons:0});
  assert.equal(tap.event,'click');assert.equal(tap.ms,skin==='horse'?260:300);
  send(m,155,{buttons:1});
  assert.equal(send(m,170,{buttons:0,doubleClick:true}).event,'double');
  assert.equal(send(m,650,{buttons:2}).event,'hover');
  assert.equal(send(m,680,{buttons:0}).event,'right');
  send(m,1000,{buttons:1});send(m,1020,{buttons:0});
  send(m,1310,{buttons:1});
  assert.equal(send(m,1320,{buttons:0,doubleClick:false}).event,'click');
});

both('a 360 ms hold can become a stationary drag, only a release lands it',(m,skin)=>{
  send(m,0,{buttons:1});
  assert.notEqual(m.sample(359).event,'hold');
  assert.equal(m.sample(360).event,'hold');
  assert.equal(m.sample(820).u,1);
  assert.equal(send(m,850,{buttons:1,dragging:true,dx:12}).event,'drag');
  assert.equal(send(m,870,{receipt:'delete'}).event,'drag');
  const still=m.sample(1450);
  assert.equal(still.event,'drag');assert.equal(still.pace,0);assert.ok(still.next>0);
  assert.equal(send(m,1500,{buttons:0,dragging:false}).event,'drop');
  assert.equal(m.sample(1740).event,'hover');
  send(m,1900,{buttons:1,dragging:true});
  assert.equal(send(m,1920,{reset:true}).event,'hover');
  const lock=new ZodiacMotion(skin);
  send(lock,0,{buttons:1});assert.equal(send(lock,360,{buttons:0}).event,'hover');
});

both('the wheel keeps its first beat, caps accumulation at three and separates bursts after 160 ms',m=>{
  assert.equal(send(m,10,{wheel:1}).event,'wheelUp');
  for(const t of [60,120,180])assert.equal(send(m,t,{wheel:1}).t,t-10);
  assert.equal(m.sample(185).roll,3);
  assert.equal(send(m,341,{wheel:1}).roll,1);
  const down=send(m,390,{wheel:-1});
  assert.equal(down.event,'wheelDown');assert.equal(down.t,0);
  assert.equal(m.sample(750).event,'hover');
});

both('only a host success replaces an unfinished click and the next press takes control',m=>{
  for(const [i,receipt] of ['delete','undo','copy','paste'].entries()){
    const t=600*i;
    send(m,t,{buttons:1});
    assert.equal(send(m,t+30,{buttons:0,doubleClick:false}).event,'click');
    assert.equal(send(m,t+40,{receipt:'unknown',hop:true}).event,'click');
    assert.equal(send(m,t+55,{receipt}).event,receipt);
    assert.equal(send(m,t+70,{wheel:-1}).event,receipt);
    assert.notEqual(send(m,t+100,{buttons:1}).event,receipt);
    send(m,t+500,{buttons:0});
  }
});

both('idle slows down, rest stops painting after 25 s, movement wakes once and a click skips wake',(m,skin)=>{
  assert.ok(m.sample(1800).next>0);
  assert.equal(m.sample(24999).event,'hover');
  assert.equal(m.sample(25000).event,'rest');
  assert.equal(m.sample(25920).next,Infinity);
  assert.equal(send(m,26500,{dx:5}).event,'wake');
  assert.equal(m.sample(26820).event,'hover');
  const click=new ZodiacMotion(skin);
  click.sample(26100);send(click,27000,{buttons:1});
  assert.equal(send(click,27040,{buttons:0}).event,'click');
  assert.equal(click.sample(27500).event,'hover');
});

both('reduced motion keeps compact size, suppresses turns and cancels pending animation',m=>{
  m.input({dx:20,compact:true,wheel:-1},30);
  const still=m.sample(35,true);
  assert.deepEqual(m.sample(185,true),still);
  assert.equal(still.event,'hover');assert.equal(still.compact,1);
  assert.equal(still.still,true);assert.equal(still.next,Infinity);
  assert.equal(m.sample(260).event,'hover');
});

// Use the same displacement/velocity units as the live cursor-image:pose IPC.
const sector=Math.PI/12;
const arc=a=>Math.atan2(Math.sin(a),Math.cos(a));
function vector(view,speed=800,dragging=false){
  const axes={0:[-1,0],6:[0,1],12:[1,0],18:[0,-1]};
  const [x,y]=axes[view]||[-Math.cos(view*sector),Math.sin(view*sector)];
  return {size:72,dx:.016*speed*x,dy:.016*speed*y,vx:speed*x,vy:speed*y,
    advance:.016*speed,buttons:dragging?1:0,dragging};
}
function facing(state,view){
  assert.equal(state.view,view,state.event+' selected the wrong direction');
  assert.ok(Math.abs(arc(state.heading-view*sector))<.003,'heading missed direction '+view);
}

both('live x/y input selects all 24 headings with left/down/right/up at 00/06/12/18',(_,skin)=>{
  for(let view=0;view<24;view++)for(const [event,speed] of [['move',250],['dash',1100],['drag',350]]){
    const actor=new ZodiacMotion(skin,0);
    const input=vector(view,speed,event==='drag');
    for(let t=16;t<=208;t+=16){
      const state=send(actor,t,input);
      facing(state,view);
      if(t>=96)assert.equal(state.event,event);
    }
  }
});

both('view wrap and sharp turns take the short arc without restarting the stride clock',(_,skin)=>{
  for(const [from,to] of [[23,0],[0,23],[11,13],[13,11],[20,6],[6,20],[3,15]]){
    const actor=new ZodiacMotion(skin),straight=new ZodiacMotion(skin);
    let previous,rotation=0,pivot=false;
    for(let t=16;t<=608;t+=16){
      const state=send(actor,t,vector(t<=176?from:to));
      const reference=send(straight,t,vector(from));
      assert.ok(Math.abs(arc(state.phase-reference.phase))<1e-6,'turn rewound a stride');
      if(t<=176)facing(state,from);
      else{
        const delta=Math.abs(arc(state.heading-previous.heading));
        assert.ok(delta<=.45,'abrupt change of heading');
        rotation+=delta;
        pivot ||= state.event==='turn';
        if(Math.abs(from-to)===23)assert.ok([from,to].includes(state.view));
      }
      previous=state;
    }
    const shortest=Math.abs(arc((to-from)*sector));
    assert.ok(Math.abs(rotation-shortest)<.003,from+'→'+to+' went the long way');
    assert.equal(pivot,shortest>2*Math.PI/3);
    facing(previous,to);
  }
});

both('a short post-turn wobble cannot swing the 24-view dial back',m=>{
  send(m,10,{dx:15});send(m,30,{dx:-15});
  assert.equal(m.sample(160).view,0);
  send(m,175,{dx:3});
  const still=m.sample(220);
  assert.equal(still.view,0);
  assert.ok(Math.abs(arc(still.heading))<.06);
});

both('bracing, resuming, releasing, clicking and restoring visibility retain the last direction',(m,skin)=>{
  for(const view of [6,12,18,23]){
    const actor=new ZodiacMotion(skin);
    const drag=vector(view,350,true);
    for(let t=16;t<=192;t+=16)send(actor,t,drag);
    const stopped=actor.sample(720);
    assert.equal(stopped.braced,true);facing(stopped,view);
    const resumed=send(actor,736,drag);
    assert.equal(resumed.braced,false);facing(resumed,view);
    assert.ok(resumed.travel>=stopped.travel);
    const released=send(actor,770,{buttons:0,dragging:false});
    assert.equal(released.event,'drop');facing(released,view);
    facing(actor.sample(1180),view);
    send(actor,1240,{buttons:1});
    const click=send(actor,1300,{buttons:0});
    assert.equal(click.event,'click');facing(click,view);
    const restored=send(actor,2100,{reset:true,compact:false});
    assert.equal(restored.event,'hover');facing(restored,view);
    facing(actor.sample(3250),view);
  }
});

test('ball bearing overrides the travel vector without synthesizing distance or spinning through zero',()=>{
  for(const kind of ZodiacMotion.kinds){
    const m=new ZodiacMotion(kind);
    const start=send(m,16,{...vector(12),bearing:-sector});
    facing(start,23);
    const steps=m.steps;
    let angle=start.play.angle;
    for(let t=32;t<=240;t+=16){
      const s=send(m,t,{bearing:sector});
      assert.equal(s.heading,s.play.angle);
      assert.ok(s.play.angle>=angle && s.play.angle-angle<.45);
      assert.ok([23,0,1].includes(s.view));
      angle=s.play.angle;
    }
    facing(m.sample(280),1);
    assert.equal(m.steps,steps);
    for(let t=296;t<=520;t+=16)send(m,t,{...vector(18,1100),bearing:Math.PI/2});
    const dash=m.sample(530);
    assert.equal(dash.event,'dash');
    facing(dash,6);
    // Without a usable bearing the live displacement is authoritative again.
    for(let t=546;t<=800;t+=16)send(m,t,{...vector(12),bearing:NaN});
    facing(m.sample(830),12);
  }
});

test('all companions keep the original 18 event names and finite rehearsal samples',()=>{
  assert.deepEqual([...ZodiacMotion.kinds].sort(),['horse','sheep']);
  assert.throws(()=>new ZodiacMotion('missing'),RangeError);
  for(const kind of ZodiacMotion.kinds){
    const actor=new ZodiacMotion(kind);
    for(const event of events){
      const duration=actor.play(event,0);
      for(const at of [0,45,duration/2,duration-1]){
        const s=actor.sample(at);
        assert.equal(s.event,event);
        assert.equal(s.frame,event);
        assert.ok([s.phase,s.heading,s.travel,...Object.values(s.play)].every(Number.isFinite));
      }
    }
  }
});
