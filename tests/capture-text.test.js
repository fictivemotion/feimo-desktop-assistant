'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {setImmediate:tick}=require('node:timers/promises');
const {LocalText,normalizeText}=require('../lib/capture-text');
const {CaptureRuntime}=require('../lib/capture-runtime');
const {CaptureVision}=require('../lib/capture-vision');
const {CaptureHost}=require('../lib/capture-host');
const {RegionCapture}=require('../lib/capture-native');
const bytes=Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4]);
const output={width:640,height:200,lines:[{text:'斐 墨 助 手',x:40,y:10,w:150,h:22}]};
function fixture(t){
 const children=[];
 const text=new LocalText({launch:()=>{
  const child=new EventEmitter();
  child.stdout=new EventEmitter();child.stdin=new EventEmitter();
  child.writes=[];child.stdin.write=b=>child.writes.push(Buffer.from(b));
  child.kill=()=>{child.killed=true;};
  child.send=data=>{
    const buffer=Buffer.from(JSON.stringify(data)+'\n');
    for(let i=0;i<buffer.length;i+=3)child.stdout.emit('data',buffer.subarray(i,i+3));
  };
  children.push(child);
  return child;
 }});
 t.after(()=>text.stop());
 return {text,children};
}
test('Only the first local request loads the engine, and PNG bytes never become a command line or JSON',async t=>{
 const {text,children}=fixture(t);
 const warm=text.ensure(),pending=text.extract({bytes});
 assert.equal(children.length,1);
 const child=children[0];
 assert.equal(child.writes.length,0);
 child.send({ready:true,lang:'zh-Hans-CN'});await warm;await tick();
 const [header,image]=child.writes;
 assert.equal(header.length,8);assert.equal(header.readUInt32LE(4),image.length);assert.deepEqual(image,bytes);
 assert.equal(text.idle.flush(),false);
 child.send({id:header.readUInt32LE(0),result:output});
 assert.equal((await pending).lines[0].text,'斐墨助手');
 const second=text.extract({bytes});await tick();
 assert.equal(children.length,1);
 child.send({id:child.writes[2].readUInt32LE(0),result:output});
 assert.equal((await second).lines[0].x,40);
 assert.equal(text.idle.flush(),true);assert.ok(child.killed);
 const restarting=text.ensure();child.emit('exit',0);
 children[1].send({ready:true,lang:'zh-Hans-CN'});await restarting;assert.equal(text.ready,true);
});
test('Cancellation drops a partial result without shutting down a healthy engine or launching the fallback',async t=>{
 const {text,children}=fixture(t),abort=new AbortController();
 const runtime=new CaptureRuntime({text});
 runtime.fastFor=()=>assert.fail('cancelled request launched fallback');
 const pending=runtime.extractFast({}, {kind:'text',bytes,signal:abort.signal});
 const child=children[0];child.send({ready:true});await tick();
 abort.abort();await assert.rejects(pending,{name:'AbortError'});
 const next=text.extract({bytes});await tick();
 child.send({id:1,result:{...output,lines:[]}});child.send({id:2,result:output});
 assert.equal((await next).lines.length,1);assert.equal(child.killed,undefined);
});
test('A broken recognizer is retired and its pending callbacks cannot miss or reject a later job',async t=>{
 const {text,children}=fixture(t);
 const a=text.ensure(),b=text.ensure();
 children[0].send({ready:false,error:'missing lang'});
 await Promise.all([assert.rejects(a,/missing lang/),assert.rejects(b,/missing lang/)]);
 assert.equal(children[0].killed,true);
 await assert.rejects(text.ensure(),/暂不可用/);
 text.retryAt=0;
 const next=text.extract({bytes});children[1].send({ready:true});await tick();
 children[1].stdin.emit('error',Error('pipe failed'));await assert.rejects(next,/pipe failed/);
 assert.equal(text.jobs.size,0);
});
test('Text normalization preserves real word separation, punctuation and code formatting',()=>{
 assert.equal(normalizeText(' 早 上 好 ， 斐 墨 ！ '),'早上好，斐墨！');
 assert.equal(normalizeText('Room 205 at 10： 30 ．'),'Room 205 at 10:30.');
 assert.equal(normalizeText('AB 12 34 · text 12345'),'AB 12 34 · text 12345');
});
test('Original crop reuse is scoped to one sender and selection, with clean, translation and advanced routes separated',async t=>{
 const calls=[],events=[],handlers={},secret=()=>assert.fail('unexpected credentials');
 let copied='',fastCalls=0,cleared=0;
 const runtime=new CaptureRuntime({text:{ensure:async()=>{},stop(){},extract:async({bytes})=>{
  calls.push(bytes);return {...output,lines:[{...output.lines[0],text:'示例文字'}]};
 }}});
 runtime.fastFor=()=>({extract:async data=>{fastCalls++;return data.kind==='formula'?'$$x$$':'增强文字';}});
 const settings={get:()=>({backend:'rapid'})};
 const vision=new CaptureVision({settings,getSecret:secret,fetcher:secret,
  fastOcr:(req,cfg)=>runtime.extractFast(cfg,req),cleaner:{clean:async text=>({output:text+'已清洗'})},
  translateText:async lines=>{assert.deepEqual(lines,[{id:0,text:'示例文字'}]);return ['Example'];}});
 const host=new CaptureHost({settings,vision,electron:{
  ipcMain:{handle:(name,fn)=>handlers[name]=fn},screen:{dipToScreenRect:(win,rect)=>rect},
  clipboard:{writeText:text=>copied=text,readText:()=>copied}
 }});
 host.register();host.active=true;
 const win={isDestroyed:()=>false,show(){},hide(){},focus(){},destroy(){},webContents:{send:name=>{events.push(name);if(name==='capture:cleared')cleared++;}}};
 const other={...win,webContents:{send(){}}};
 for(const w of [win,other])host.windows.set(w,{display:{bounds:{x:0,y:0,width:1000,height:800}}});
 host.native={capture:async()=>Buffer.from(bytes),stop(){}};
 t.after(()=>{host.stop();runtime.stop();});
 const select=()=>host.region(win,{x:40,y:30,w:640,h:200});
 const get=(kind,source={original:true},owner=win)=>handlers['capture:extract']({sender:owner.webContents},{...source,kind});
 await assert.rejects(get('text'),/选区/);
 const png=await select();
 assert.equal(calls.length,0);
 await assert.rejects(get('text',{original:true},other),/选区/);
 assert.equal(await get('text'),'示例文字');assert.equal(copied,'示例文字');
 assert.equal(await get('clean'),'示例文字已清洗');
 assert.deepEqual((await get('translate')).regions,[{x:62.5,y:50,w:234.375,h:110,text:'Example'}]);
 assert.equal(calls.length,1);
 await get('text',{image:png});assert.equal(calls.length,2);
 await select();await get('text');assert.equal(calls.length,3);
 assert.equal(await get('accurate'),'增强文字');assert.equal(await get('formula'),'$$x$$');
 assert.equal(fastCalls,2);
 host.finish();assert.equal(host.original,null);assert.equal(cleared,1);
 await assert.rejects(get('text'),/请选择截图/);
});
test('Empty, unavailable and unsupported system OCR can still use RapidOCR for a real selection',async()=>{
 for(const text of [{extract:async()=>({lines:[]})},{extract:async()=>{throw Error('missing');}}]){
  const runtime=new CaptureRuntime({text});
  runtime.fastFor=()=>({extract:async({kind})=>'fallback '+kind});
  assert.equal(await runtime.extractFast({},{kind:'text',bytes}),'fallback text');
  assert.equal(await runtime.extractFast({},{kind:'table',bytes}),'fallback table');
 }
});
test('Region capture rejects invalid bounds before creating a process',async()=>{
 const region=new RegionCapture(null,{fixture:true});
 for(const width of [-4,0,1.5,NaN,16385])
  await assert.rejects(region.capture({x:-2,y:35,width,height:200}),/选区无效/);
 assert.equal(region.request,undefined);
});
