'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {CursorCat,normalize}=require('../lib/cursor-cat');

function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'feimo-cursor-test-'));
  const values={},events=[];
  const image={hide(){if(this.win)events.push('stop');this.win=false},show(c){this.win=true;this.props=c;events.push(c.skin)}};
  const settings={get:(k,d)=>values[k]||d,set:(k,v)=>{values[k]=v}};
  const file=path.join(dir,'temporary.png');
  const opts={dir,image,settings,pick:async()=>file};
  const cat=new CursorCat(opts);
  t.after(async()=>{await cat.stop();fs.rmSync(dir,{recursive:true,force:true})});
  cat.start(false);
  const patch=patch=>cat.command({action:'set',patch});
  return {cat,patch,values,image,events,file,opts};
}

test('Cursor: original coats, sizes and interaction preferences round trip',async t=>{
  const {cat,patch,events,image}=fixture(t);
  assert.equal(cat.state().enabled,false);
  const opt={skin:'tangerine',zoom:125,sound:true,compact:false,yarn:true};

  await patch({enabled:true});
  await patch(opt);
  assert.deepEqual(events,['tabby','tangerine']);
  const state=await cat.command({action:'state'});
  for(const key in opt)assert.equal(state[key],opt[key]);
  assert.equal(image.props.size,90);
  await patch({enabled:false});
  assert.equal(image.win,false);
});

test('Cursor: game, screen capture, and lock are independent pause reasons',async t=>{
  const {cat,patch,events}=fixture(t);
  await patch({enabled:true});
  cat.suspend('game',true);cat.suspend('capture',true);cat.suspend('lock',true);
  await cat.pending;assert.equal(cat.state().running,false);
  cat.suspend('lock',false);cat.suspend('game',false);await cat.pending;
  assert.ok(cat.state().paused);
  cat.suspend('capture',false);await cat.pending;
  assert.deepEqual(events,['tabby','stop','tabby']);
  cat.suspend('desktop',true);await patch({enabled:false});cat.suspend('desktop',false);await cat.pending;
  assert.equal(cat.state().running,false);
});

test('Cursor: image import, hot resize, reload and removal leave originals intact',async t=>{
  const {cat,patch,image,file,opts,values}=fixture(t);
  await require('sharp')({create:{width:60,height:75,channels:4,background:'#ffcc88aa'}}).png().toFile(file);
  await patch({enabled:true});
  const s=await cat.command({action:'import'});
  assert.equal(image.win,true);
  assert.ok(image.props.image.startsWith('data:image/png;base64,'));
  await patch({size:1000,offset:-50,opacity:2,follow:300,command:'unsafe'});
  assert.deepEqual([image.props.size,image.props.offset,image.props.opacity,image.props.follow],[128,8,30,100]);
  assert.ok(!JSON.stringify(values).includes(file));assert.ok(!JSON.stringify(values).includes('unsafe'));
  assert.equal(new CursorCat(opts).state().images.length,1);
  await assert.rejects(cat.command({action:'remove',id:'../bad'}));
  const result=await cat.command({action:'remove',id:s.skin});
  assert.equal(result.skin,'tabby');assert.equal(result.images.length,0);assert.ok(fs.existsSync(file));
  assert.equal(image.win,true);assert.equal(image.props.skin,'tabby');assert.equal(image.props.image,undefined);
});

test('Cursor: failures report accurate status and do not fall back to an unrelated profile',async t=>{
  const {patch,cat,image,file}=fixture(t);
  fs.writeFileSync(file,'not an image');
  await assert.rejects(cat.command({action:'import'}));
  await assert.rejects(patch({skin:'unknown'}));
  assert.equal(normalize({zoom:99,skin:'../bad'}).zoom,100);
  image.show=async()=>{throw Error('启动失败')};
  const s=await patch({enabled:true});
  assert.equal(s.enabled,false);assert.match(s.error,/失败/);
});
