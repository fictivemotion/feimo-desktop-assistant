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

test('Saved legacy skins migrate once to sheep without disabling the cursor or changing preferences',async()=>{
  for(const skin of ['black','tabby','blue','tangerine','ginger']){
    const images=[{id:'01234567-0123-4123-8123-012345678901',name:'暂时无法读取的图片'}];
    let writes=0,stored={enabled:true,skin,avoidText:true,jump:false,dot:false,compact:false,zoom:150,images};
    const settings={get:()=>stored,set:(key,s)=>{assert.equal(key,'cursorCat');stored=s;writes++}};
    const image={hide(){this.win=false},show(cfg){this.win=true;this.selected=cfg.skin}};
    const first=new CursorCat({dir:'.',settings,image});
    first.start(false);await first.pending;
    assert.equal(image.selected,'sheep');
    assert.equal(stored.skin,'sheep');assert.equal(stored.enabled,true);
    assert.deepEqual(stored.images,images);
    assert.deepEqual([stored.avoidText,stored.jump,stored.dot,stored.compact,stored.zoom],[true,false,false,false,150]);
    await assert.rejects(first.command({action:'set',patch:{skin}}),/请选择可用的皮肤/);
    await first.stop();
    const next=new CursorCat({dir:'.',settings,image});
    assert.equal(next.state().skin,'sheep');assert.equal(writes,1);
    await next.stop();
  }
});

test('Only sheep, horse and validated custom image IDs are selectable',async t=>{
  const {patch,cat,events,values}=fixture(t);
  const {builtIn,CursorImage}=require('../lib/cursor-image');
  await patch({enabled:true,zoom:125,dot:false});
  for(const skin of ['rat','ox','tiger','rabbit','dragon','snake','monkey','rooster','dog','pig']){
    assert.equal(builtIn(skin),false);
    assert.equal(normalize({skin},[{id:skin}]).skin,'sheep');
    await assert.rejects(patch({skin,zoom:150}),/请选择可用的皮肤/);
  }
  assert.equal(builtIn('sheep'),true);
  assert.equal(builtIn('horse'),true);
  assert.equal(values.cursorCat.zoom,125);
  assert.equal(cat.state().skin,'sheep');
  assert.deepEqual(events,['sheep']);
  await assert.rejects(new CursorImage({}).show({skin:'dragon'}),/皮肤/);
});

test('Cursor: launch skin, sizes and interaction preferences round trip',async t=>{
  const {cat,patch,events,image}=fixture(t);
  assert.equal(cat.state().enabled,false);
  assert.equal(cat.state().skin,'sheep');
  assert.equal(cat.state().pointerStyle,'black');
  const opt={skin:'horse',zoom:125,sound:true,compact:false,yarn:true};

  await patch({enabled:true});
  await patch(opt);
  assert.deepEqual(events,['sheep','horse']);
  const state=await cat.command({action:'state'});
  for(const key in opt)assert.equal(state[key],opt[key]);
  assert.equal(image.props.size,90);
  await patch({enabled:false});
  assert.equal(image.win,false);
});

test('Both zodiac skins support six persisted sizes and retain the 72 DIP default',async t=>{
  const {cat,patch,values,image,opts}=fixture(t);
  for(const zoom of [undefined,0,175,300,'200'])assert.equal(normalize({zoom}).zoom,100);
  assert.equal(cat.state().zoom,100);
  await patch({enabled:true});
  for(const skin of ['sheep','horse']){
    for(const [zoom,size] of [[75,54],[100,72],[125,90],[150,108],[200,144],[250,180]]){
      await patch({skin,zoom});
      assert.deepEqual([cat.state().zoom,values.cursorCat.zoom,image.props.size],[zoom,zoom,size]);
      assert.equal(image.props.skin,skin);
    }
    const saved=new CursorCat(opts).state();
    assert.deepEqual([saved.skin,saved.zoom],[skin,250]);
  }
});

test('Cursor: game, screen capture, and lock are independent pause reasons',async t=>{
  const {cat,patch,events}=fixture(t);
  await patch({enabled:true});
  cat.suspend('game',true);cat.suspend('capture',true);cat.suspend('lock',true);
  await cat.pending;assert.equal(cat.state().running,false);
  cat.suspend('lock',false);cat.suspend('game',false);await cat.pending;
  assert.ok(cat.state().paused);
  cat.suspend('capture',false);await cat.pending;
  assert.deepEqual(events,['sheep','stop','sheep']);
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
  const restored=new CursorCat(opts).state();
  assert.equal(restored.images.length,1);assert.equal(restored.skin,s.skin);
  await assert.rejects(patch({skin:'dragon'}),/请选择可用的皮肤/);
  assert.equal(cat.state().skin,s.skin);
  await patch({skin:'horse'});
  assert.equal(image.props.skin,'horse');
  assert.equal(image.props.image,undefined);
  assert.equal(new CursorCat(opts).state().skin,'horse');
  await patch({skin:s.skin});
  assert.equal(image.props.skin,s.skin);
  assert.ok(image.props.image.startsWith('data:image/png;base64,'));
  const upgraded={cursorCat:{...values.cursorCat,skin:'black',enabled:false}};
  const migrated=new CursorCat({dir:opts.dir,image:{hide(){}},settings:{get:k=>upgraded[k],set:(k,v)=>{upgraded[k]=v}}});
  assert.equal(migrated.state().skin,'sheep');assert.equal(migrated.state().enabled,false);
  assert.deepEqual(upgraded.cursorCat.images,values.cursorCat.images);
  await migrated.stop();
  await assert.rejects(cat.command({action:'remove',id:'../bad'}));
  const result=await cat.command({action:'remove',id:s.skin});
  assert.equal(result.skin,'sheep');assert.equal(result.images.length,0);assert.ok(fs.existsSync(file));
  assert.equal(image.win,true);assert.equal(image.props.skin,'sheep');assert.equal(image.props.image,undefined);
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
