'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {typingProbe}=require('../lib/cursor-typing');
const {watchWheel}=require('../lib/cursor-wheel');

function mock(width=8){
  const registered=new Map(),calls=[],reads=[],hwnd=Buffer.alloc(width,0x42);
  const win=Object.assign(new EventEmitter(),{
    isDestroyed:()=>false,
    getNativeWindowHandle:()=>hwnd,
    isWindowMessageHooked:()=>!!win.hook,
    hookWindowMessage:(_msg,fn)=>win.hook=fn,
    unhookWindowMessage:()=>{win.hook=null},
  });
  const api={
    stamp:()=>api.time, shortcut:()=>!!api.ctrl, edit:()=>!!api.del, time:0,
    list(out,count,size){
      let i=0;
      for (const entry of registered.values())entry.copy(out,size*i++);
      return i;
    },
    register(buf){
      const usage=buf.readUInt16LE(2),flags=buf.readUInt32LE(4);
      calls.push([usage,flags]);
      if (flags===1)registered.delete(usage);
      else registered.set(usage,Buffer.from(buf));
      return 1;
    },
    read(handle,command,out,size,header){
      reads.push([command,out.length]);
      if(command===0x10000005){
        out.writeUInt32LE(api.type);
        return header;
      }
      // The only full packet permitted is RAWMOUSE.
      assert.equal(api.type,0);
      out.writeUInt32LE(0);out.writeUInt32LE(out.length,4);
      out.writeUInt16LE(0x400,header+4);out.writeInt16LE(120,header+6);
      return out.length;
    },
  };
  const signal=type=>{api.type=type;win.hook?.(0,hwnd);};
  const read=typingProbe(api);
  return {api,registered,calls,reads,win,read,signal};
}
const point={x:40,y:90};

for(const width of [4,8]) test('keyboard activity reads a header only, including during movement ('+width*8+' bit)',()=>{
  const {api,registered,calls,reads,win,read,signal}=mock(width);
  let wheel=0;
  const stop=watchWheel(win,v=>wheel+=v,api,read.activity);
  assert.equal(read.activity.raw,true);
  assert.deepEqual(calls,[[2,0x100],[6,0x100]]);
  assert.equal(read(0,point,0),false);
  signal(1);
  assert.deepEqual(reads,[[0x10000005,8+width*2]]);
  assert.equal(read.pending(),true);
  assert.equal(read(24,{x:-80,y:70},0),true);
  assert.equal(read.pending(),false);
  signal(2);signal(0);assert.equal(wheel,1);
  assert.deepEqual(reads.slice(1).map(item=>item[0]),[0x10000005,0x10000005,0x10000003]);
  signal(1);assert.equal(read(860,point,0),true);
  assert.equal(read(1500,point,0),true);
  assert.equal(read(1920,point,0),false);
  win.emit('closed');stop();
  assert.equal(read.activity.raw,false);assert.equal(registered.size,0);
  assert.equal(win.hook,null);assert.deepEqual(calls.slice(2),[[6,1],[2,1]]);
});
test('preserve keyboard registrations held or reacquired by another feature',()=>{
  const {api,registered,win,read,signal}=mock();
  const owner=Buffer.alloc(16);
  owner.writeUInt16LE(1);owner.writeUInt16LE(6,2);owner.writeUInt32LE(42,8);
  registered.set(6,owner);
  const stop=watchWheel(win,()=>{},api,read.activity);
  assert.equal(read.activity.raw,false);
  signal(1);assert.equal(read.pending(),false);stop();
  assert.equal(registered.get(6),owner);
  registered.clear();
  const finish=watchWheel(win,()=>{},api,read.activity);
  assert.equal(read.activity.raw,true);registered.set(6,owner);finish();
  assert.equal(registered.get(6),owner);
});
test('shortcut and Delete gestures outside a field do not hide the cat',()=>{
  const {api,read}=mock();
  read.activity.raw=true;
  for(const name of ['ctrl','del']){
    api[name]=true;read.activity();assert.equal(read(20,point,0),false);
    api[name]=false;read.activity();assert.equal(read(80,point,0),false);
  }
  api.del=true;read.activity();assert.equal(read(400,point,0,true),true);
});
test('stationary input fallback ignores mouse movement, clicks and wheel; accepts IME and no caret',()=>{
  const {read,api}=mock();
  const sample=(ms,buttons=0,focus=false)=>{api.time++;return read(ms,point,buttons,focus)};
  assert.equal(sample(0),false);
  assert.equal(sample(110,1),false);
  assert.equal(sample(130),false);
  read.wheel(240);assert.equal(sample(250,0,true),false);
  assert.equal(sample(350),false);assert.equal(sample(425),true);
  assert.equal(read(1560,point,0),false);
  assert.equal(sample(1750,0,true),true);
  assert.equal(typingProbe(null)(10,point,0,true),false);
});
test('typing while manually folded ages out before the next Alt + primary hold',()=>{
  const {CursorImage}=require('../lib/cursor-image');
  const {TextAvoidance}=require('../lib/cursor-image-avoid');
  const cat=new CursorImage({screen:{getCursorScreenPoint:()=>point}});
  const {read}=mock();
  cat.readTyping=read;
  read.activity.raw=true;
  cat.readButtons=()=>0;cat.readAlt=()=>false;cat.readText=()=>false;
  cat.win={isDestroyed:()=>false};cat.config={};
  const avoid=cat.avoid=new TextAvoidance();
  avoid.manual=avoid.hidden=true;cat.lastFold=1;
  read.activity();
  try { cat.tick(); } finally { clearTimeout(cat.timer); }
  assert.equal(read.pending(),false);
  const t=performance.now()+4000;
  for(const ms of [0,600,700]){
    const manual=ms<700;
    avoid.sample(t+ms,point,manual,false,read(t+ms,point,manual?1:0,false),manual);
  }
  assert.equal(avoid.manual,false);assert.equal(avoid.hidden,false);
});
