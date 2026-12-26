'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ZodiacMotion}=require('../renderer/cursor-image/motion');
const tau=2*Math.PI;
const fields='left right push tease dizzy rest wake run speed'.split(' ');
function input(m,t,data){
  m.input(data,t);
  const state=m.sample(t);
  for(const key of fields)assert.ok(state.play[key]>=0 && state.play[key]<=1,key+' outside 0..1');
  return state;
}
function path(m,point,count,dt,offset=0,buttons=0){
  let previous=point(0);
  const frames=[];
  for(let i=1;i<=count;i++){
    const [x,y]=point(i);
    const s=input(m,offset+i*dt,{dx:x-previous[0],dy:y-previous[1],buttons,dragging:buttons===1});
    frames.push(s.play);
    previous=[x,y];
  }
  return frames;
}
const circle=(n,r,sign=1)=>i=>[r*Math.cos(tau*i/n),sign*r*Math.sin(tau*i/n)];
const none=states=>assert.ok(states.every(frame=>!frame.dizzy && !frame.spin));
test('two complete oriented revolutions sit down in either direction, independent of sampling rate',()=>{
  for(const hz of [30,60,144,240])for(const spin of [-1,1]){
    const m=new ZodiacMotion('sheep');
    const s=path(m,circle(hz,65,spin),hz*2,1000/hz);
    none(s.slice(0,-1));
    assert.ok(s.at(-1).dizzy>0);
    assert.equal(s.at(-1).spin,spin);
    const seated=m.sample(2350);
    assert.equal(seated.play.dizzy,1);
    assert.ok(Math.abs(seated.play.dizzyTime-350)<.001);
    assert.equal(seated.next,0);
    const standing=m.sample(4090);
    assert.ok(standing.play.wake>.5 && standing.play.dizzy<.5);
    const rested=m.sample(4700);
    assert.equal(rested.play.dizzy,0);
    assert.equal(rested.play.spin,0);
    assert.ok(rested.next>0);
  }
});
test('integer desktop coordinates still complete two laps at high input rates',()=>{
  for(const hz of [60,100,144,200,240]){
    const m=new ZodiacMotion('sheep');
    const pts=i=>[Math.round(90*Math.cos(i*tau/hz)),Math.round(76.5*Math.sin(i*tau/hz))];
    const states=path(m,pts,2*hz,1000/hz);
    none(states.slice(0,-1));
    assert.equal(states.at(-1).spin,1);
  }
});
test('short, tiny, slow, discontinuous, alternating, held and figure-eight paths never whirl',()=>{
  const n=64;
  const run=(shape,count=n*3,dt=15,buttons=0)=>none(path(new ZodiacMotion('horse'),shape,count,dt,0,buttons));
  run(circle(n,60),n*2-1);
  run(circle(n,6));
  run(circle(n,25),n*3,29);
  run(circle(n,80),n*3,39);
  run(i=>[i%2?52:-52,Math.sin(i)*.5]);
  run(i=>[i%2?1:-1,i%3-1]);
  run(i=>[85*Math.cos(tau*i/n),48*Math.sin(2*tau*i/n)]);
  run(i=>circle(n,62)(i%(2*n)>n?2*n-i%(2*n):i%(2*n)));
  for(const b of [1,2])run(circle(n,65),n*3,15,b);
  const m=new ZodiacMotion('sheep');
  none(path(m,circle(n,50),n,15));
  none(path(m,circle(n,50),n+4,15,1240));
});
test('a click immediately wakes a dizzy companion, then cooldown requires a new pair of loops',()=>{
  for(const b of [1,2]){
    const m=new ZodiacMotion('sheep');
    assert.equal(path(m,circle(50,52),100,16).at(-1).spin,1);
    assert.equal(input(m,1950,{dx:25}).play.dizzy,1);
    const contact=input(m,2050,{buttons:b}).play;
    assert.equal(contact.dizzy,0);
    assert.ok((b===1?contact.left:contact.right)>0);
    assert.equal(input(m,2100,{buttons:0}).event,b===1?'click':'right');
    assert.ok(m.sample(2170).play.wake>.9);
    none(path(m,circle(50,52),150,16,2300));
    const after=path(m,circle(50,52,-1),100,16,7200);
    none(after.slice(0,-1));
    assert.equal(after.at(-1).spin,-1);
  }
});
test('either front limb responds on down, completes very short taps and eases away on up',()=>{
  for(const kind of ZodiacMotion.kinds)for(const [button,key,other] of [[1,'left','right'],[2,'right','left']]){
    const actor=new ZodiacMotion(kind);
    const start=input(actor,10,{buttons:button});
    assert.ok(start.play[key]>0 && start.play[key]<.3);
    assert.equal(start.play[other],0);
    assert.equal(start.next,0);
    const up=input(actor,20,{buttons:0});
    assert.equal(up.event,button===1?'click':'right');
    assert.ok(up.play[key]>=start.play[key]);
    const peak=actor.sample(80),tail=actor.sample(165),done=actor.sample(250);
    assert.ok(peak.play[key]>.68 && peak.play[key]>tail.play[key] && tail.play[key]>0);
    assert.equal(done.play[key],0);
    assert.equal(done.play.push,0);
  }
});
test('a second press picks up the returning hoof without restarting at zero',()=>{
  const m=new ZodiacMotion('sheep');
  input(m,20,{buttons:1});
  input(m,75,{buttons:0});
  const before=m.sample(152).play.left;
  const again=input(m,152,{buttons:1});
  assert.equal(again.play.left,before);
  const both=input(m,168,{buttons:3});
  assert.ok(both.play.left>=before && both.play.right>0);
  const right=input(m,211,{buttons:2});
  assert.ok(right.play.left>.8 && right.play.right>.5);
  const quiet=m.sample(595);
  assert.equal(quiet.play.left,0);
  assert.equal(quiet.play.right,1);
  assert.equal(quiet.next,Infinity);
});
test('press, push, motionless brace, resumed drag and drop retain the same hoof and clock',()=>{
  for(const kind of ZodiacMotion.kinds){
    const m=new ZodiacMotion(kind);
    input(m,0,{buttons:1});
    assert.equal(m.sample(150).play.push,0);
    assert.ok(m.sample(290).play.push>.2);
    const held=m.sample(400);
    assert.equal(held.event,'hold');
    assert.equal(held.play.push,1);
    const go={buttons:1,dragging:true,dx:-8};
    const drag=input(m,450,go);
    assert.equal(drag.play.push,1);
    const still=m.sample(1200);
    assert.equal(still.braced,true);
    assert.equal(still.play.push,1);
    assert.ok(still.next>0);
    const again=input(m,1216,go);
    assert.ok(again.play.step>still.play.step);
    const drop=input(m,1232,{buttons:0,dragging:false});
    assert.equal(drop.event,'drop');
    assert.equal(drop.play.push,1);
    const settle=m.sample(1340);
    assert.ok(settle.play.push>0 && settle.play.push<1);
    assert.equal(m.sample(1500).play.push,0);
  }
});
test('idle rehearsal sleeps between brief teases, rests, and opens its eyes on movement',()=>{
  const m=new ZodiacMotion('sheep');
  assert.equal(m.sample(1800).next,1200);
  assert.equal(m.sample(3000).next,0);
  assert.ok(m.sample(3600).play.tease>.95);
  assert.ok(m.sample(5000).next>0);
  assert.ok(m.sample(9500).play.tease>.95);
  assert.equal(m.sample(25950).play.rest,1);
  assert.equal(m.sample(26000).next,Infinity);
  const wake=input(m,26800,{dx:9});
  assert.equal(wake.event,'wake');
  assert.equal(wake.play.rest,1);
  const rise=m.sample(26920);
  assert.ok(rise.play.rest<1 && rise.play.wake>.9);
  assert.equal(m.sample(27200).play.rest,0);
  const off=new ZodiacMotion('horse');
  input(off,0,{yarn:false});
  assert.equal(off.sample(1500).next,23500);
  assert.equal(off.sample(3600).play.tease,0);
  input(off,5000,{reset:true});
  assert.equal(off.sample(8600).play.tease,0);
});
test('walk to run and back blends velocity while the stride remains continuous',()=>{
  for(const kind of ZodiacMotion.kinds){
    const m=new ZodiacMotion(kind);
    let prev,fast;
    for(let i=1;i<=60;i++){
      const v=i<10 || i>36?280:1300;
      const s=input(m,i*16,{dx:-v*.016,vx:-v,size:80});
      if(prev){
        assert.ok(s.play.step>prev.play.step && s.play.step-prev.play.step<.43);
        assert.ok(Math.abs(s.play.run-prev.play.run)<.22);
      }
      if(i===36) fast=s;
      prev=s;
    }
    assert.equal(fast.event,'dash');
    assert.ok(fast.play.run>.9 && fast.play.speed>.93);
    assert.ok(prev.play.run<.1 && prev.play.speed<.35);
    assert.ok(prev.play.step>tau);
  }
});
test('reset and reduced motion cancel a pending circle, hoof taps, active drag and queued animations',()=>{
  for(const reduced of [false,true]){
    const m=new ZodiacMotion('sheep');
    path(m,circle(60,60),110,14);
    if(reduced)m.sample(1600,true);
    else input(m,1600,{reset:true});
    none(path(m,circle(60,60),70,14,1610));
    input(m,2700,{buttons:1,dragging:true});
    const state=reduced?m.sample(3100,true):input(m,3100,{reset:true});
    for(const key of fields)assert.equal(state.play[key],0,key);
    if(reduced)assert.equal(state.next,Infinity);
    assert.equal(input(m,3200,{buttons:0}).event,'hover');
  }
});
