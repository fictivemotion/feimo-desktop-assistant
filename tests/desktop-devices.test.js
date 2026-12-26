'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DesktopDevices}=require('../lib/desktop-devices');

const id=n=>n.toString(16).padStart(32,'0');
const entry=(n,label,active=false)=>({id:id(n),label,active});
const mock={
  brightness:37,
  audio:[entry(1,'扬声器'),entry(2,'耳机',true)],
  wifi:{enabled:true,items:[entry(3,'示例网络 A'),entry(4,'示例网络 B',true)]},
  bluetooth:{enabled:false,items:[entry(5,'配对设备 A')]},
};
function lines(inputs){
  return Object.entries(inputs).map(([key,value])=>JSON.stringify({[key]:value})).join('\n')+'\n';
}
function fixture({read=lines(mock),fail=false,onRun}={}){
  const calls=[],opened=[];
  const electron={shell:{async openExternal(url){opened.push(url);}}};
  const run=(file,args,options,done)=>{
    assert.equal(file,'fixture.exe');
    assert.equal(options.windowsHide,true);
    assert.ok(options.timeout>0);
    calls.push(args);
    if(onRun)return onRun(args,options,done);
    queueMicrotask(()=>done(null,args[0]==='state'?read:JSON.stringify({ok:!fail})));
  };
  return {calls,opened,service:new DesktopDevices({electron,run,executable:'fixture.exe'})};
}
test('device reads share an in-flight helper, return independent snapshots and put active devices first',async()=>{
  const {service,calls}=fixture();
  const [a,b]=await Promise.all([service.state(),service.state()]);
  assert.deepEqual(calls,[['state']]);
  assert.equal(a.brightness,37);
  assert.equal(a.audio[0].id,id(2));
  assert.equal(a.wifi.items[0].id,id(4));
  assert.equal(a.bluetooth.enabled,false);
  a.audio.length=0;
  assert.equal(b.audio.length,2);
  await service.state();
  assert.equal(calls.length,2);
  service.stop();
});
test('truncated and untrusted branches are isolated and never expose native fields or stderr',async()=>{
  const data={brightness:101,audio:[
    {id:'raw:{ABCD}',label:'not a token'},
    {...entry(7,'  USB\u202e\u0000Speaker  '),extra:'unexpected'},
    entry(7,'duplicate'),entry(8,'\u0000')],
    wifi:{enabled:'on',items:null,extra:'unexpected'}};
  const {service}=fixture({onRun(args,options,done){
    done(Error('private details'),lines(data)+'{"bluetooth":','private details');
  }});
  const value=await service.state();
  assert.equal(value.brightness,-1);
  assert.ok(value.brightnessMessage);
  assert.deepEqual(value.audio,[entry(7,'USB  Speaker')]);
  for(const key of ['wifi','bluetooth']){
    assert.equal(value[key].enabled,null);
    assert.ok(value[key].message);
    assert.deepEqual(value[key].items,[]);
  }
  assert.doesNotMatch(JSON.stringify(value),/private|extra|unexpected|raw:/);
  service.stop();
});
test('missing helper gives readable fallbacks without attempting to run system settings',async()=>{
  const {service,opened}=fixture({onRun(){throw Error('ENOENT');}});
  const value=await service.state();
  assert.ok(value.audioMessage&&value.brightnessMessage&&value.bluetooth.message&&value.wifi.message);
  assert.equal(value.brightness,-1);
  assert.equal(value.wifi.enabled,null);
  await assert.rejects(service.set('wifi',true),/不可用/);
  await assert.rejects(service.set('brightness',50),/不可用/);
  assert.deepEqual(opened,[]);
  service.stop();
});
test('commands accept only issued tokens of the right kind and finite percentages or booleans',async()=>{
  const {service,calls,opened}=fixture();
  await assert.rejects(service.set('wifi',true),/不可用/);
  const view=await service.state();
  view.audio.push(entry(10,'forged'));
  for(const [key,value] of [
    ['network',id(2)],['audio',id(10)],['audio',id(4)],['bluetoothDevice',id(9)],
    ['bluetoothDevice','ms-settings:other'],['network','示例网络 A'],['network',null],
    ['bluetooth',1],['wifi','yes'],['brightness',101],['brightness',-1],['brightness',null],
    ['brightness',NaN],['brightness',Infinity],['brightness','50'],['__proto__',true],['audio',{}],
  ])await assert.rejects(service.set(key,value),/不可用/);
  assert.deepEqual(calls,[['state']]);
  assert.deepEqual(opened,[]);
  service.stop();
});
test('mocked writes send constrained arguments, expire the old snapshot and route Bluetooth devices to Settings',async()=>{
  const {service,calls,opened}=fixture();
  for(const [key,value,wire] of [
    ['brightness',0,'0'],['brightness',100,'100'],['brightness',44.7,'45'],['bluetooth',true,'1'],
    ['wifi',false,'0'],['network',id(3),id(3)],['audio',id(1),id(1)],
  ]){
    await service.state();
    assert.equal(await service.set(key,value),true);
    assert.deepEqual(calls.at(-1),[key,wire]);
    await assert.rejects(service.set(key,value),/不可用/);
  }
  await service.state();
  assert.equal(await service.set('bluetoothDevice',id(5)),true);
  assert.deepEqual(opened,['ms-settings:bluetooth']);
  assert.equal(calls.at(-1)[0],'state');
  service.stop();
});
test('an audio switch rejection offers sound settings; other failed writes keep explicit failure messages',async()=>{
  const {service,opened}=fixture({fail:true});
  for(const [key,value,hint] of [
    ['audio',id(1),/声音设置/],['network',id(4),/网络/],['wifi',true,/Wi-Fi/],
    ['bluetooth',true,/蓝牙/],['brightness',35,/亮度/],
  ]){
    await service.state();
    await assert.rejects(service.set(key,value),hint);
  }
  assert.deepEqual(opened,['ms-settings:sound']);
  service.stop();
});
test('stop cancels outstanding calls, prevents late external launches and rejects overlapping writes',async()=>{
  const {service,opened,calls}=fixture({onRun(args,options,done){
    if(args[0]==='state')return done(null,lines(mock));
    options.signal.addEventListener('abort',()=>done(Error('aborted'),''));
  }});
  await service.state();
  const held=service.set('audio',id(1));
  await assert.rejects(service.set('bluetoothDevice',id(5)),/等待/);
  service.stop();
  await assert.rejects(held,/已关闭/);
  await assert.rejects(service.set('audio',id(2)),/已关闭/);
  assert.deepEqual((await service.state()).audio,[]);
  assert.equal(calls.length,2);
  assert.deepEqual(opened,[]);
});
