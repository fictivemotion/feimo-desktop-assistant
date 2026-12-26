'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {AltTalkGesture,PetDialogue}=require('../lib/pet-dialogue');

test('holding the second Alt press sends on release and shortcuts do not open the microphone',()=>{
  const events=[],g=new AltTalkGesture(action=>events.push(action));
  g.step(true,false,0);g.step(false,false,65);
  g.step(true,false,150);g.step(false,false,400);
  assert.deepEqual(events,['start','finish']);
  g.step(true,false,600);g.step(true,true,650);g.step(false,false,700);
  g.step(true,false,730);g.step(false,false,780);
  assert.deepEqual(events,['start','finish']);
});

test('two quick Alt taps keep listening and an unmodified third tap sends',()=>{
  const events=[];
  let handsFree=false;
  const gesture=new AltTalkGesture(action=>{
    events.push(action);
    handsFree=action==='hands-free';
  },()=>handsFree);
  gesture.step(true,false,0);gesture.step(false,false,65);
  gesture.step(true,false,150);gesture.step(false,false,230);
  assert.deepEqual(events,['start','hands-free']);
  gesture.step(true,false,510);gesture.step(true,true,570);gesture.step(false,false,620);
  assert.deepEqual(events,['start','hands-free']);
  gesture.step(true,false,750);gesture.step(false,false,820);
  assert.deepEqual(events,['start','hands-free','finish']);
});

test('the desktop conversation shares streaming recognition, keeps context and speaks the final reply',async()=>{
  const states=[],writes=[],speech=[],requests=[];
  const dialogue=new PetDialogue({
    config:()=>({deviceId:'test'}),
    output:{begin:async()=>{await new Promise(resolve=>setImmediate(resolve));},end:async()=>{}},
    capture:command=>writes.push(command.type),
    show:value=>states.push(value),
    recognize:async()=>({start:async()=>{},accept(){},finish:async()=>'虚构问题',close(){}}),
    ask:async({messages,onDelta})=>{requests.push(messages);onDelta('虚构','虚构');return '虚构回答';},
    speak:async text=>{speech.push(text);return Buffer.from('test speech');},
    play:bytes=>assert.ok(bytes.length),
  });
  for(let i=0;i<2;i++){
    const start=dialogue.begin();
    if(i===0)dialogue.keepListening();
    assert.equal(states.at(-1).phase,'starting');
    await start;
    const id=dialogue.turn.id;
    dialogue.micReady(id);
    assert.equal(states.at(-1).phase,'listening');
    assert.equal(states.at(-1).handsFree,i===0);
    dialogue.audio(id,new Float32Array([.1,.2]));
    await dialogue.finish();
    assert.equal(dialogue.recording(),false);
  }
  assert.deepEqual(writes,['start','stop','start','stop']);
  assert.deepEqual(speech,['虚构回答','虚构回答']);
  assert.deepEqual(requests[1].map(m=>m.role),['user','assistant','user']);
  assert.ok(states.some(value=>value?.phase==='thinking'));
  assert.equal(states.at(-1).text,'虚构回答');
  dialogue.cancel();
});

test('releasing a hold during microphone startup reports the error without activating capture',async()=>{
  const states=[],commands=[];
  let unblock;
  const waiting=new Promise(resolve=>{unblock=resolve;});
  const dialogue=new PetDialogue({
    config:()=>({deviceId:'test'}),
    output:{begin:()=>waiting,end:async()=>{}},
    capture:command=>commands.push(command.type),
    show:value=>states.push(value),
    recognize:async()=>({start:async()=>{}, close(){}}),
  });
  const start=dialogue.begin();
  await new Promise(resolve=>setImmediate(resolve));
  await dialogue.finish();
  assert.match(states.at(-1).text,/麦克风还在启动/);
  unblock();
  await start;
  await dialogue.restoring;
  assert.deepEqual(commands,[]);
  assert.equal(dialogue.recording(),false);
});
