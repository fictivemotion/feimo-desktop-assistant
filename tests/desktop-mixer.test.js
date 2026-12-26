'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DesktopDevices}=require('../lib/desktop-devices');
const id='a'.repeat(32);
const music={id,label:'音乐',volume:56,active:true,muted:false,icon:'data:image/png;base64,iVBORw0KGgoAAA=='};
function fixture(){
  const calls=[];
  const response={ok:true,endpoint:'扬声器',items:[music]};
  const service=new DesktopDevices({executable:'devices.exe',run:(file,args,opts,done)=>{
    assert.equal(opts.windowsHide,true);
    calls.push(args);
    const output=args[0]==='mixer'?response:args[0]==='state'?{audio:[{id,label:'耳机'}]}:{ok:true};
    setImmediate(()=>done(null,JSON.stringify(output)));
  }});
  return {calls,service,response};
}
test('Mixer limits data to actual sessions, strips paths, extra fields, invalid levels and unsafe icons',async()=>{
  const {service,response,calls}=fixture();
  response.items=[
    {...music,pid:42,path:'private'},music,{...music,id:'xyz'},
    {...music,id:'b'.repeat(32),icon:'file:///private',muted:true,label:'系统声音'},
    {...music,id:'c'.repeat(32),volume:-1},{...music,id:'d'.repeat(32),muted:'false'},
    {...music,id:'e'.repeat(32),label:'C:\\example.exe'},null,
  ];
  const [a,b]=await Promise.all([service.mixer(),service.mixer()]);
  assert.equal(calls.length,1);
  assert.deepEqual(a.items,[music,{...music,id:'b'.repeat(32),muted:true,label:'系统声音',icon:''}]);
  a.items.length=0;
  assert.equal(b.items.length,2);
  assert.equal(b.endpoint,'扬声器');
});
test('Mixer rejects stale sessions, unsupported operations and out-of-range levels before invoking Windows',async()=>{
  const {service,calls,response}=fixture();
  await assert.rejects(service.mixSet(id,'muted',false));
  await service.mixer();
  for(const pair of [['volume',101],['volume',-1],['volume',1.5],['volume','23'],['muted',1],['mixVolume',88]])
    await assert.rejects(service.mixSet(id,...pair));
  await assert.rejects(service.mixSet('b'.repeat(32),'volume',19));
  response.items=[];
  await service.mixer();
  await assert.rejects(service.mixSet(id,'muted',true));
  assert.deepEqual(calls,[['mixer'],['mixer']]);
  response.items=[music];
  await service.mixer();
  response.ok=false;
  await assert.rejects(service.mixer());
  await assert.rejects(service.mixSet(id,'muted',false));
});
test('Mixer keeps independent mute state and the final drag sample even on dismissal',async()=>{
  const {service,calls}=fixture();
  await service.mixer();
  const changes=[10,11,24,67,0].map(n=>service.mixSet(id,'volume',n));
  changes.push(service.mixSet(id,'muted',true),service.mixSet(id,'muted',false));
  service.resetMixer();
  await Promise.all(changes);
  assert.deepEqual(calls.filter(args=>args[0]==='mixVolume'),[['mixVolume',id,'10'],['mixVolume',id,'0']]);
  assert.deepEqual(calls.filter(args=>args[0]==='mixMute'),[['mixMute',id,'1'],['mixMute',id,'0']]);
  await assert.rejects(service.mixSet(id,'volume',88));
});
test('A late read after dismissal or device switch cannot restore write access',async()=>{
  const {service}=fixture();
  const late=service.mixer();
  service.resetMixer();
  await late;
  await assert.rejects(service.mixSet(id,'muted',false));
  await service.mixer();
  await service.state();
  await service.set('audio',id);
  await assert.rejects(service.mixSet(id,'volume',100));
  service.stop();
  await assert.rejects(service.mixer());
});
