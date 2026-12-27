'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Controller,times}=require('../renderer/cursor-image/puppies/controller');
const {TextAvoidance}=require('../lib/cursor-image-avoid');
const {puppyViewport}=require('../lib/cursor-image');

function play(random=0){
  const dog=new Controller({random:()=>random});
  dog.advance({now:0,x:310,y:340});
  return (now,buttons=0,other={})=>dog.advance({now,buttons,...other}).action;
}

test('nose taps, paired clicks, alternate paw and middle click remain distinct',()=>{
  const step=play();
  assert.equal(step(30,1),'click');
  step(90);
  assert.equal(step(190,1),'double');
  step(240);
  assert.equal(step(830,2),'right');
  step(900);
  assert.equal(step(1030,2),'beg');
  step(1150);
  assert.equal(step(1320,4),'pounce');
});

test('hold, drag, guard and catch transition without simulating mouse input',()=>{
  const step=play();
  step(10,1);
  assert.equal(step(256,1),'hold');
  assert.equal(step(410,1),'braced');
  assert.equal(step(450,1,{x:345}),'drag');
  assert.equal(step(580,1),'guard');
  assert.equal(step(610),'catchBone');
  assert.equal(step(640,0,{x:370}),'move');
});

test('wheel reversal finishes its current roll, reduced motion cancels the queue',()=>{
  const step=play();
  assert.equal(step(20,0,{wheel:-1}),'wheelUp');
  assert.equal(step(190,0,{wheel:1}),'wheelUp');
  assert.equal(step(21+times.wheelUp),'wheelDown');
  assert.equal(step(395,0,{reduced:true}),'hover');
  assert.equal(step(455),'hover');
});

test('two full turns trigger dizziness in either direction, one does not',()=>{
  for(const sign of [-1,1]){
    const dog=new Controller();
    for(let i=0;i<=96;i++){
      const a=sign*Math.PI*i/24;
      const state=dog.advance({now:16*i,x:420+85*Math.cos(a),y:350+85*Math.sin(a)});
      if(i<95)assert.notEqual(state.action,'dizzy');
      if(i===96){assert.equal(state.action,'dizzy');assert.equal(state.spin,sign);}
    }
  }
});

test('dragging a selection outside the text field stays hidden through release',()=>{
  const a=new TextAvoidance();
  const sample=(ms,x,down,text,typing=false)=>a.sample(ms,{x,y:22},down,text,typing,false,true);
  sample(0,50,false,true);
  sample(220,50,true,true);
  sample(245,70,true,true);
  sample(1130,200,true,false);
  assert.ok(a.hidden && a.locked && !a.dragging);
  sample(1250,230,false,false);
  sample(1350,230,false,false);
  assert.ok(a.hidden);
  sample(1600,230,false,false);
  assert.ok(!a.hidden);
  sample(1700,230,false,false,true);
  assert.ok(a.hidden);
  const b=new TextAvoidance();
  b.sample(0,{x:3,y:2},true,false,false,false,true);
  b.sample(30,{x:15,y:2},true,true,false,false,true);
  assert.ok(b.dragging && !b.hidden);
});

test('transparent window stays on the active monitor, including negative coordinates',()=>{
  const bounds={x:-2560,y:-184,width:2560,height:1440};
  const display={id:5,scaleFactor:1.75,bounds};
  for(const x of [-2560,-1240,-1])for(const y of [-184,100,1255])for(const size of [54,72,144,180]){
    const v=puppyViewport({x,y},display,size);
    assert.ok(v.x>=bounds.x && v.y>=bounds.y && v.x+v.side<=0 && v.y+v.side<=1256);
    assert.equal(v.frame.x-v.frame.left,x-v.x);
    assert.equal(v.frame.y-v.frame.top,y-v.y);
    assert.equal(v.frame.size,size);
  }
});
