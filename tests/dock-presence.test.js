'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {setImmediate:tick}=require('node:timers/promises');
const {DockPresence}=require('../lib/dock-presence');
const {DockDialogue}=require('../lib/dock-dialogue');
const {DesktopHub}=require('../lib/desktop-hub');

test('Dock avatar and workbench actions are distinct and the native stage passes its monitor anchor',async()=>{
  const hits=[];
  const hub=new DesktopHub({settings:{get:()=>({})},action:key=>hits.push(key),
    panel:{show:(id,point)=>hits.push({id,point})}});
  hub.voiceControl=command=>hits.push(command);
  for(const cmd of ['panel\thome\t-1280\t900','panel\tstage\t-660\t900','voicePause','voiceFinish','voiceCancel','home']){
    await assert.rejects(hub.run({type:'native',cmd}));
    await hub.run({type:'native',cmd},true);
  }
  assert.deepEqual(hits,[{id:'home',point:{x:-1280,y:900}},{id:'stage',point:{x:-660,y:900}},
    'voicePause','voiceFinish','voiceCancel','home']);
});

test('Music, voice and actual Dock presentation follow visibility changes without duplicate surfaces',t=>{
  const calls=[],events=[];
  let visible=true,blocked=false;
  const hub={config:{enabled:true},driver:{visible:()=>visible,avatar:(...args)=>calls.push(args)}};
  const p=new DockPresence({getHub:()=>hub,blocked:()=>blocked,showCapsule:yes=>events.push(yes)});
  t.after(()=>p.stop());
  p.setMusic({playing:false,anyPlaying:true});
  p.setMusic({playing:true});
  assert.deepEqual(calls,[[1,0,0,0]]);
  const say=(phase,level=0)=>p.update({active:true,phase,elapsed:13,level,text:'Must never reach native'});
  say('starting');say('listening',.52);say('listening',.52);
  assert.deepEqual(calls.at(-1),[1,2,13,520]);
  assert.deepEqual(events,[false]);
  visible=false;p.sync();say('paused');
  assert.deepEqual(calls.at(-1),[1,3,13,0]);
  blocked=true;p.sync();blocked=false;p.sync();
  hub.config.enabled=false;visible=true;p.sync();
  hub.only=true;p.sync();
  assert.deepEqual(events,[false,true,false,true,false]);
  say('finishing');say('polishing');
  assert.deepEqual(calls.at(-1),[1,4,13,0]);
  assert.equal(p.update({phase:'completed'}),'dock');
  assert.deepEqual(calls.at(-1),[1,0,0,0]);
  assert.equal(p.timer,null);
  p.setMusic({playing:true,anyPlaying:false});
  assert.deepEqual(calls.at(-1),[0,0,0,0]);
});

test('Without a driver the standalone capsule stays available and is cleared on cancellation',t=>{
  const events=[];
  const p=new DockPresence({getHub:()=>null,blocked:()=>false,showCapsule:v=>events.push(v)});
  t.after(()=>p.stop());
  assert.equal(p.update({active:true,phase:'starting'}),'capsule');
  assert.equal(p.update({phase:'idle'}),'capsule');
  assert.deepEqual(events,[true]);
  assert.equal(p.timer,null);
});

test('Quick chat streams in order, bounds its own history, and rejects empty or oversized input',async()=>{
  const events=[],messages=[];
  const talk=new DockDialogue(async args=>{
    messages.push(args.messages);args.onDelta('答');return '答案';
  },event=>events.push(event));
  assert.throws(()=>talk.start('   '));assert.throws(()=>talk.start('x'.repeat(8001)));
  for(let n=0;n<8;n++){talk.start('第'+n+'问');await tick();}
  assert.deepEqual(events.slice(0,3).map(e=>e.type),['start','delta','end']);
  assert.deepEqual(messages[0],[{role:'user',content:'第0问'}]);
  assert.equal(messages[7].length,13);
  assert.equal(talk.history.length,12);
  assert.equal(talk.history[0].content,'第2问');
  talk.clear();assert.equal(talk.history.length,0);
});

test('An aborted chat request cannot leak later tokens to a reopened panel',async()=>{
  const calls=[],events=[];
  const talk=new DockDialogue(args=>new Promise(resolve=>calls.push({...args,resolve})),event=>events.push(event));
  talk.start('停止');assert.throws(()=>talk.start('抢占'));
  calls[0].onDelta('部分');
  talk.stop();
  assert.equal(events.at(-1).text,'部分');assert.ok(calls[0].signal.aborted);
  talk.start('继续');
  calls[0].onDelta('旧');calls[0].resolve('过期回复');
  calls[1].resolve('新回答');
  await tick();
  assert.deepEqual(talk.history.map(item=>item.content),['停止','部分','继续','新回答']);
  talk.start('关闭');talk.clear();
  assert.equal(calls[2].signal.aborted,true);
  calls[2].resolve('过期');await tick();
  assert.equal(talk.history.length,0);
  assert.equal(events.some(e=>e.text.includes('旧')||e.text.includes('过期')),false);
});
