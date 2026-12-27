'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { performance } = require('node:perf_hooks');
const { Access, has } = require('../lib/zodiac');
const { Vault, parse } = require('../lib/zodiac/vault');
const { Entitlement, verify, identity, request } = require('../lib/zodiac/entitlement');
const index = require('../lib/zodiac/packs.json');
const install = '1'.repeat(64);
const fakeKey = () => crypto.randomBytes(32).toString('base64url');
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
function envelope(data) {
  const bytes = Buffer.from(JSON.stringify(data));
  return {payload:bytes.toString('base64url'), signature:crypto.sign(null, bytes, privateKey).toString('base64url')};
}
function receipt(req, state, fields={}) {
  const iat = Math.floor(Date.now()/1000);
  const exp = iat + (state==='trial' ? 60 : 86400);
  return envelope({v:1,product:'feimo-zodiac',state,device:req.device,install:req.install,
    nonce:req.nonce,iat,exp,trialEnd:exp,key:fakeKey(),...fields});
}
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'feimo-zodiac-check-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('zodiac proof binds a product, device, installation, nonce and time limits',()=>{
  const id = identity(), req = request('trial',id,install);
  const read = signed => verify(signed,id,install,req.nonce,publicKey);
  assert.equal(read(receipt(req,'trial')).state,'trial');
  assert.equal(read(receipt(req,'active')).state,'active');
  const now = Math.floor(Date.now()/1000);
  for(const bad of [{device:identity().device},{install:'2'.repeat(64)},{nonce:'prior'},
    {product:'different'},{v:2},{key:''},{trialEnd:now+40},
    {iat:now,exp:now+61,trialEnd:now+61}]) {
    assert.throws(()=>read(receipt(req,'trial',bad)),{reason:'signature'});
  }
  assert.throws(()=>read(receipt(req,'active',{iat:now,exp:now+86401})),{reason:'signature'});
  assert.throws(()=>read({...receipt(req,'trial'),signature:'AA'}),{reason:'signature'});
});
test('monotonic expiry cuts off material, only active receipts survive restart on this device',async t=>{
  const dir = temporary(t);
  const safeStorage = {isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
  const make = (machine=install) => new Entitlement({dir,safeStorage,verifyKey:publicKey,machineId:async()=>machine,
    fetcher: async (url,options)=>{
      const request = JSON.parse(options.body);
      const signed = receipt(request,url.endsWith('/trial')?'trial':'active');
      return Response.json({...signed,ticket:'one-use-download'});
    }});
  const a = make();
  assert.equal(await a.ask('trial'),'trial');
  assert.equal(a.material().length,32);
  const cold = make();await cold.load();
  assert.equal(cold.state(),'unknown');
  a.deadline=performance.now()-1;
  assert.equal(a.state(),'expired');
  assert.throws(()=>a.material(),{reason:'unauthorized'});
  assert.equal(await a.ask('activate','SAMPLE-TEST-CODE'),'active');
  const saved = fs.readFileSync(a.file,'utf8');
  assert.ok(!saved.includes('SAMPLE-TEST-CODE')&&!saved.includes('one-use-download'));
  const again=make();await again.load();
  assert.equal(again.state(),'active');
  const other=make('2'.repeat(64));await other.load();
  assert.equal(other.state(),'unknown');
});
test('atlas requests are limited to enabled selected model and a current grant, including in flight',async t=>{
  let state='active',during=()=>{};
  const vault={offsets:new Map([['dragon',{}],['sheep',{}]]),read:async()=>{during();return Buffer.from('frame');}};
  const access=new Access({dir:temporary(t),vault,auth:{state:()=>state,material:()=>Buffer.alloc(32)},notify(){}});
  t.after(()=>access.stop());
  const config={enabled:true,skin:'zodiac-dragon'};
  access.bind({config});
  const fetchFrame=(name='dragon',method='GET')=>access.respond({url:'feimo-zodiac://atlas/'+name+'/walk/v06.webp',method});
  assert.equal((await fetchFrame()).status,200);
  assert.equal((await fetchFrame('sheep')).status,403);
  assert.equal((await fetchFrame('dragon','POST')).status,403);
  config.enabled=false;assert.equal((await fetchFrame()).status,403);
  config.enabled=true;during=()=>{state='expired';};
  assert.notEqual((await fetchFrame()).status,200);
  assert.equal((await fetchFrame()).status,403);
});
test('trial starts after download, expiry restores previous free choice and toggle',async t=>{
  const log=[];let state='unknown';
  const auth={load:async()=>{},state:()=>state,ticket:'test',ask:async verb=>{
    log.push(verb);
    if(verb==='trial')auth.deadline=performance.now()+60000;
    return state=verb==='trial'?'trial':'unused';
  }};
  const offsets=new Map();
  const access=new Access({dir:temporary(t),auth,notify(){},vault:{offsets,
    load:async()=>false,download:async id=>{log.push('download');offsets.set(id,{});}}});
  t.after(()=>access.stop());
  const host={config:{skin:'collie',enabled:false},settings:new Map([['zodiacReturn',{skin:'collie',enabled:false}]]),
    command:async({patch})=>{log.push('apply');host.config=patch;},save(){},emit(){},sync:async()=>{},enqueue:fn=>fn()};
  access.bind(host);
  await access.command({verb:'trial',skin:'zodiac-dragon'});
  assert.deepEqual(log,['status','download','trial','apply']);
  assert.equal(host.config.skin,'zodiac-dragon');
  state='expired';await access.revert();
  assert.deepEqual(host.config,{skin:'collie',enabled:false});
});
test('model manifest and vault accept only the twelve named models and 24 direction slots',async t=>{
  const vault=new Vault(temporary(t),index);
  assert.equal(Object.keys(index.profiles).length,12);
  assert.equal(new Set(index.keys).size,24);
  for(const [id,meta] of Object.entries(index.profiles)){
    assert.ok(has('zodiac-'+id));
    assert.match(meta.sha256,/^[0-9a-f]{64}$/);
    assert.ok(meta.bytes>2308);
    assert.equal(await vault.load(id),false);
    for(let i=0;i<24;i++)assert.ok(parse('feimo-zodiac://atlas/'+id+'/idle/v'+String(i).padStart(2,'0')+'.webp'));
  }
  assert.throws(()=>vault.file('../dragon'),{reason:'not_found'});
  for(const tail of ['dragon/idle/v24.webp','../idle/v00.webp','dragon/idle/v00.webp?other','dragon/idle/v0.webp']){
    assert.equal(parse('feimo-zodiac://atlas/'+tail),null);
  }
  for(const id of ['horse','sheep','zodiac-','zodiac-../mouse','zodiac-__proto__'])assert.equal(has(id),false);
});
test('saved-device lookup cannot swallow an activation arriving during slow startup', async t=>{
  const dir=temporary(t),file=path.join(dir,'entitlement.dat');
  fs.writeFileSync(file,'placeholder');
  let resume,state='unknown';const events=[];
  const wait=new Promise(resolve=>{resume=resolve;});
  const auth={file,load:async()=>{},state:()=>state,ask:async verb=>{
    events.push(verb);
    if(verb==='status')await wait;
    return state=verb==='status'?'expired':'active';
  }};
  const vault={offsets:new Map([['sheep',{}]]),load:async()=>true};
  const access=new Access({dir,auth,vault,notify(){}});
  t.after(()=>access.stop());
  access.bind({config:{skin:'shiba'},command:async({patch})=>events.push(patch.skin)});
  const cold=access.command({verb:'initial'});
  assert.equal(access.status().phase,'checking');
  const click=access.command({verb:'activate',skin:'zodiac-sheep',code:'SAMPLE-TEST-CODE'});
  resume();
  await Promise.all([cold,click]);
  assert.deepEqual(events,['status','activate','zodiac-sheep']);
  assert.equal(access.status().phase,'');
  assert.equal(access.status().state,'active');
});
