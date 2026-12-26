'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign,createHash}=require('node:crypto');
const {verifyPackage,candidate,compare,PetUpdates}=require('../lib/keyboard-updater');
const {KeyboardPet}=require('../lib/keyboard-cat');
const path=require('node:path');
const v='1.8.0';
function fixture(fetcher){
  const settings={desktopPets:{keyboardCatAutoStart:false}};
  const store={get:(key,d)=>settings[key]??d,set:(k,x)=>settings[k]=x};
  const updates=new PetUpdates({version:v,edition:'community',settings:store,dir:'./unused',fetcher});
  return {settings,store,updates};
}
test('FeiMo Keyboard compares version fields and selects only compatible stable x64 artifacts from the fixed repo',()=>{
  assert.ok(compare('1.10.0','1.9.99')>0);
  const r=(version,extra={},edition='community')=>({...extra,assets:[{id:15,name:'Feimo-Keyboard-'+version+'-'+edition+'-x64.fmc',size:123,url:'https://example.invalid'}]});
  const item=candidate([r('1.8.2'),r('1.9.1'),r('2.3.0',{draft:true}),r('2.2.0',{prerelease:true}),r('5.0.0',{},'other')],'community',v);
  assert.equal(item.version,'1.9.1');
  assert.equal(item.url,'https://api.github.com/repos/fictivemotion/feimo-desktop-assistant/releases/assets/15');
  assert.equal(candidate([r('1.5.4'),r(v),r('3.0.1',{},'other')],'community',v),undefined);
});
test('Executable, edition, signer and version are authenticated before activation',()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const data=Buffer.alloc(1024);data.write('MZ');
  const header=['FeiMoKeyboard/1','community',v,createHash('sha256').update(data).digest('hex')].join('\n');
  const pkg={edition:'community',version:v,data:data.toString('base64'),signature:sign(null,Buffer.from(header),privateKey).toString('base64')};
  const encode=obj=>Buffer.from(JSON.stringify(obj));
  assert.deepEqual(verifyPackage(encode(pkg),'community',publicKey).data,data);
  assert.throws(()=>verifyPackage(encode(pkg),'community'));
  assert.throws(()=>verifyPackage(encode(pkg),'other',publicKey));
  for(const patch of [{version:'1.8.1'},{edition:'other'},{data:pkg.data.slice(0,-8)+'AAAAAAAA'}])
    assert.throws(()=>verifyPackage(encode({...pkg,...patch}),patch.edition||'community',publicKey));
});
test('A newer upstream release never overwrites the managed binary. Checks coalesce and preferences are independent',async()=>{
  const seen=[];
  const {updates,settings}=fixture(async url=>{
    seen.push(url);return new Response(JSON.stringify(url.endsWith('/latest')?{tag_name:'v1.9.0'}:[]));
  });
  updates.schedule();assert.ok(!updates.timer);assert.equal(seen.length,0);
  updates.toggle(true,true);assert.ok(updates.timer);
  await Promise.all([updates.check(),updates.check()]);
  assert.equal(seen.length,2);
  assert.equal(updates.state().latestVersion,'1.9.0');assert.match(updates.message,/适配/);
  assert.equal(updates.active,v);assert.ok(!updates.staged);
  updates.toggle(false,true);assert.equal(updates.timer,null);
  assert.deepEqual(settings.desktopPets,{autoUpdate:false,keyboardCatAutoStart:false});
  updates.toggle(true,false);assert.equal(updates.timer,null);
});
test('Invalid packages and offline checks retain the current version',async()=>{
  const {updates}=fixture(async url=>url.endsWith('/latest')?new Response('{"tag_name":"v1.8.5"}'):
    url.endsWith('/42')?new Response('broken'):new Response(JSON.stringify([{assets:[{id:42,name:'Feimo-Keyboard-1.8.5-community-x64.fmc'}]}])));
  await updates.check();
  assert.match(updates.message,/失败/);assert.equal(updates.active,v);
  updates.fetcher=async()=>{throw Error('offline')};await updates.check();
  assert.match(updates.message,/失败/);assert.equal(updates.active,v);
});
test('Both editions keep the original FeiMo Keyboard profile location and fall back after a failed trial',async t=>{
  const fs=require('node:fs/promises'),os=require('node:os');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'FeimoCatTest-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  for(const edition of ['community','other']){
    const {store,updates}=fixture();
    const work=path.join(dir,edition);
    const pet=Object.assign(Object.create(KeyboardPet.prototype),{
      localDir:work,bridge:path.join(work,'bridge'),state:()=>({ready:true}),updates,settings:store,
      prepareLegacyCat:async()=>false,managedByFeimo:true,other:edition==='other'
    });
    const calls=[];updates.select=async()=>({version:'2.0.0',trial:true});updates.read=async()=>null;
    pet.startBinary=async item=>{calls.push(item?.version||v);if(item)throw Error('startup failed');};
    await pet.startNative();updates.stop();
    assert.deepEqual(calls,['2.0.0','1.8.0']);assert.equal(updates.active,v);
    assert.match(updates.message,/回退/);assert.equal(store.get('catUpdateFailed'),'2.0.0');
  }
});
