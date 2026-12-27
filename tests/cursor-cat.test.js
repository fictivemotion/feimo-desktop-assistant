'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {CursorCat,normalize}=require('../lib/cursor-cat');
const {JsonStore}=require('../lib/store');
const pups=['shiba','tianyuan','shepherd','collie'];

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

test('Only a fresh profile starts with 栗子 and the black pointer, including after restart',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'feimo-cursor-start-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'settings.json');
  const calls=[];
  const image={show(cfg){this.win=true;calls.push(cfg.skin)},hide(){this.win=false}};
  const theme={async enable(style){calls.push(style)},async disable(){}};
  const create=freshCursorProfile=>new CursorCat({dir,freshCursorProfile,settings:new JsonStore(file),image,theme});
  const first=create(true);
  first.start(false);await first.pending;
  assert.deepEqual(calls,['shiba','black']);
  assert.equal(first.state().enabled,true);
  await first.stop();
  const next=create(false);
  next.start(false);await next.pending;
  assert.deepEqual(calls,['shiba','black','shiba','black']);
  await next.command({action:'set',patch:{skin:'collie',pointerStyle:'pearl',enabled:false,dot:false,zoom:200}});
  await next.stop();
  const persisted=fs.readFileSync(file,'utf8');
  for(const fresh of [false,true]){
    const disabled=create(fresh);
    disabled.start(false);await disabled.pending;
    const {skin,enabled,dot,pointerStyle,zoom}=disabled.state();
    assert.deepEqual({skin,enabled,dot,pointerStyle,zoom},{skin:'collie',enabled:false,dot:false,pointerStyle:'pearl',zoom:200});
    assert.equal(fs.readFileSync(file,'utf8'),persisted);
    await disabled.stop();
  }
  assert.deepEqual(calls,['shiba','black','shiba','black']);
});

test('The tumbleweed pointer persists independently of the companion and the pointer switch',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'feimo-cursor-style-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'settings.json'),styles=[];
  new JsonStore(file).set('cursorCat',{enabled:true,skin:'collie',dot:true,pointerStyle:'pearl',zoom:125});
  const image={show(c){this.win=true;this.skin=c.skin},hide(){this.win=false}};
  const theme={async enable(style){styles.push(style)},async disable(){}};
  const open=async()=>{
    const cat=new CursorCat({dir,settings:new JsonStore(file),image,theme});
    cat.start(false);await cat.pending;
    return cat;
  };
  const first=await open();
  await first.command({action:'set',patch:{pointerStyle:'tumbleweed'}});
  assert.deepEqual(styles,['pearl','tumbleweed']);
  assert.equal(image.skin,'collie');
  await assert.rejects(first.command({action:'set',patch:{skin:'tumbleweed'}}),/请选择可用的皮肤/);
  await first.stop();
  const second=await open();
  assert.equal(styles.at(-1),'tumbleweed');
  assert.equal(second.state().zoom,125);
  await second.command({action:'set',patch:{dot:false,skin:'shiba'}});
  await second.stop();
  const third=await open();
  assert.equal(third.state().dot,false);
  assert.equal(third.state().pointerStyle,'tumbleweed');
  assert.equal(image.skin,'shiba');
  assert.equal(styles.length,3);
  await third.command({action:'set',patch:{dot:true}});
  assert.deepEqual(styles,['pearl','tumbleweed','tumbleweed','tumbleweed']);
  await third.stop();
  for(const pointerStyle of ['black','cuju','pearl','tumbleweed'])
    assert.equal(normalize({pointerStyle}).pointerStyle,pointerStyle);
  assert.equal(normalize({pointerStyle:'unknown'}).pointerStyle,'black');
});

test('Existing profiles without a cursor entry keep the system pointer on upgrade',async()=>{
  for(const saved of [undefined,null,{}, {enabled:false,skin:'horse',pointerStyle:'cuju'}]){
    const settings={get:()=>saved,set(){assert.fail('Unwanted preference write')}};
    const image={show(){assert.fail('Unexpected activation')},hide(){}};
    const theme={enable(){assert.fail('Unwanted theme')},async disable(){}};
    const cursor=new CursorCat({dir:'.',freshCursorProfile:false,settings,image,theme});
    cursor.start(false);await cursor.pending;
    assert.equal(cursor.state().enabled,false);
    assert.equal(cursor.state().skin,saved?.skin||'sheep');
    assert.equal(cursor.state().pointerStyle,saved?.pointerStyle||'black');
    await cursor.stop();
  }
});

test('Only four puppies, sheep, horse and validated custom image IDs are selectable',async t=>{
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
  for(const id of pups)assert.equal(builtIn(id),true);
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

test('All six companions support six persisted sizes and retain the 72 DIP default',async t=>{
  const {cat,patch,values,image,opts}=fixture(t);
  for(const zoom of [undefined,0,175,300,'200'])assert.equal(normalize({zoom}).zoom,100);
  assert.equal(cat.state().zoom,100);
  await patch({enabled:true});
  for(const skin of [...pups,'sheep','horse']){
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
