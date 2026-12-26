'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {setImmediate:turn}=require('node:timers/promises');
const {DesktopMemory,result}=require('../lib/desktop-memory');
const {DesktopHub}=require('../lib/desktop-hub');

const MiB=1024**2,GiB=1024**3;
const reading=patch=>JSON.stringify({ok:true,mode:'user',completed:2,before:2*GiB,after:3*GiB,total:16*GiB,...patch});
const gesture={type:'native',cmd:'memoryClean'};
function fixture(t){
  const frames=[],requests=[],calls=[];
  const screen=Object.assign(new EventEmitter(),{
    getPrimaryDisplay:()=>({id:1,bounds:{x:0,y:0,width:1920,height:1080}}),
    getAllDisplays(){return [this.getPrimaryDisplay()];},
    dipToScreenPoint:pt=>pt
  });
  const driver={memory:(...args)=>frames.push(args),configure:()=>1,next:()=>'',stop(){},show:()=>calls.push('show')};
  const hub=new DesktopHub({electron:{screen,nativeTheme:new EventEmitter(),app:{isPackaged:false}},
    driver,settings:{get:(_key,value)=>value,set:()=>{}},changed:()=>{},
    panel:{show:id=>calls.push(id),close:()=>{},stop:()=>{}}});
  // The actual helper must never run during tests, including integration tests.
  hub.memory.run=(file,args,options,done)=>requests.push({file,args,options,done});
  hub.memory.wait=async()=>{};
  hub.start();
  t.after(()=>hub.stop());
  return {hub,frames,requests,calls};
}
test('Memory: titles use the physical memory delta, not operation counts or a negative gain',()=>{
  assert.deepEqual(result(reading()),[2,'后台已清理 1 GB','已用 13 / 16 GB · 81%']);
  assert.deepEqual(result(reading({mode:'system',after:GiB*3.25})),
    [2,'已清理 1.25 GB','已用 12.8 / 16 GB · 80%']);
  assert.equal(result(reading({after:2*GiB+32*MiB}))[1],'后台已清理 32 MB');
  assert.equal(result(reading({after:2*GiB+1}))[1],'后台已清理 <1 MB');
  assert.equal(result(reading({after:1*GiB}))[1],'后台已清理 0 MB');
  assert.equal(result(reading({after:2*GiB}))[1],'后台已清理 0 MB');
});
test('Memory: no successful operation never reports a successful cleanup',()=>{
  assert.deepEqual(result(reading({ok:false,completed:0,after:2*GiB})),
    [3,'暂无可清理的最小化应用','已用 14 / 16 GB · 88%']);
  assert.equal(result(reading({mode:'system',ok:false,completed:0}))[0],3);
  assert.equal(result(reading({mode:'user',completed:0}))[0],3);
  for(const bad of [{total:0},{total:'16'},{before:-1},{after:17*GiB},{completed:-1},{before:0.5},
    {mode:'other'},{ok:1},{ok:null},{total:2**54}]){
    assert.throws(()=>result(reading(bad)));
  }
});
test('Memory: only the trusted double-click is accepted, once, independently of the command queue',async t=>{
  const {hub,requests,frames,calls}=fixture(t);
  await assert.rejects(hub.run(gesture));
  await assert.rejects(hub.run({type:'open',id:gesture.cmd}));
  await assert.rejects(hub.run({type:'native',cmd:'memoryClean\tignored'},true));
  assert.equal(requests.length,0);
  const blocked=Promise.withResolvers();
  hub.queue=blocked.promise;
  await hub.run(gesture,true);
  await hub.run(gesture,true);
  assert.equal(requests.length,1);
  assert.deepEqual(frames,[[1,'正在清理内存','']]);
  const {file,args,options,done}=requests[0];
  assert.match(file,/desktop-memory-build[\\/]Release[\\/]FeimoMemory\.exe$/);
  assert.deepEqual(args,['--clean']);
  assert.equal(options.shell,false);
  assert.equal(options.windowsHide,true);
  assert.ok(options.timeout>0&&options.timeout<=12000&&options.maxBuffer<=4096);
  blocked.resolve();
  await hub.run({type:'reveal'});
  assert.deepEqual(calls,['show']);
  done(null,reading());
  done(null,reading());
  await turn();
  assert.deepEqual(frames.map(frame=>frame[0]),[1,2]);
  await hub.run({type:'native',cmd:'panel\thome\t45\t300'},true);
  assert.deepEqual(calls,['show','home']);
});
test('Memory: minimum animation applies only to quick requests and cancels on capture or lock',async t=>{
  const {hub,requests,frames}=fixture(t);
  let clock=0;
  const pause=Promise.withResolvers(),durations=[];
  hub.memory.now=()=>clock;
  hub.memory.wait=(ms,_value,{signal})=>{durations.push(ms);signal.addEventListener('abort',()=>pause.reject());return pause.promise;};
  await hub.run(gesture,true);
  clock=250;
  requests[0].done(null,reading());
  await turn();
  assert.deepEqual(durations,[900]);
  assert.deepEqual(frames.map(v=>v[0]),[1]);
  hub.suspend(true);
  assert.equal(requests[0].options.signal.aborted,true);
  await hub.run(gesture,true);
  assert.equal(requests.length,1);
  hub.suspend(false);
  await hub.run(gesture,true);
  clock=1850;
  requests[1].done(null,reading());
  await turn();
  assert.deepEqual(durations,[900]);
  assert.deepEqual(frames.map(v=>v[0]),[1,0,1,2]);
});
test('Memory: late helper results cannot resurrect feedback on disable, shutdown or suspend',async t=>{
  for(const type of ['disable','shutdown','release','suspend']){
    const {hub,requests,frames}=fixture(t);
    await hub.run(gesture,true);
    if(type==='disable')await hub.run({type:'configure',enabled:false});
    if(type==='shutdown')hub.stop();
    if(type==='release')await hub.releaseShell();
    if(type==='suspend')hub.suspend(true);
    assert.equal(requests[0].options.signal.aborted,true);
    await hub.run(gesture,true);
    assert.equal(requests.length,1);
    if(type==='suspend')hub.suspend(false);
    if(type==='disable')await hub.run({type:'configure',enabled:true});
    requests[0].done(null,reading());
    await turn();
    assert.deepEqual(frames.map(frame=>frame[0]),[1,0]);
  }
});
test('Memory: timeout, missing executable and invalid readings lead to short private feedback, then release the lock',async()=>{
  const frames=[];
  const responses=[
    [Object.assign(Error('sensitive path'),{killed:true})],[Error('sensitive path')],[null,'not json'],[null,reading({after:-1})],[null,reading()]
  ];
  const cleaner=new DesktopMemory({feedback:(...frame)=>frames.push(frame),wait:async()=>{},
    run:(_f,_a,_o,done)=>done(...responses.shift())});
  while(responses.length)await cleaner.start();
  assert.deepEqual(frames.map(frame=>frame[0]),[1,3,1,3,1,3,1,3,1,2]);
  assert.match(frames[1][1],/超时/);
  assert.doesNotMatch(JSON.stringify(frames),/sensitive|not json|FeimoMemory/);
  assert.equal(cleaner.active,null);
});
