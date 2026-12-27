'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {PassThrough}=require('node:stream');
const {CursorCat,normalize}=require('../lib/cursor-cat');
const {CursorImage}=require('../lib/cursor-image');

test('Legacy fallbacks stay independent without changing existing skin, pointer or switches',async()=>{
  assert.deepEqual([normalize().skin,normalize().pointerStyle,normalize().dot,normalize().enabled],['sheep','black',true,false]);
  assert.equal(normalize({skin:'sheep'}).pointerStyle,'black');
  assert.equal(normalize({pointerStyle:'pearl'}).skin,'sheep');
  for(const skin of ['shiba','tianyuan','shepherd','collie','sheep','horse'])for(const pointerStyle of ['cuju','pearl','black','tumbleweed']){
    const prefs={enabled:true,skin,pointerStyle,yarn:false,dot:false,avoidText:false,zoom:125};
    const settings={get:()=>prefs,set(){assert.fail('No migration for a selectable skin')}};
    const image={show(options){this.last=options},hide(){}};
    const cat=new CursorCat({dir:'.',settings,image});
    cat.start(false);
    await cat.pending;
    for(const [key,value] of Object.entries(prefs))assert.equal(image.last[key],value);
    await cat.stop();
  }
});

test('An existing empty preference leaves the desktop alone and idle play never adds a second ball',async t=>{
  const calls=[];
  const theme={async enable(style){calls.push(style)},async disable(){calls.push('off')}};
  const image=new CursorImage({});
  // Use the actual config path, with a fake window and no access to Electron or native input.
  image.refresh=()=>{};
  image.hide=()=>{image.win=null};
  const pet=new CursorCat({dir:'.',settings:{get:()=>({}),set(){}},image,theme});
  t.after(()=>pet.stop());
  pet.start(false);
  await pet.pending;
  assert.deepEqual(calls,[]);
  assert.equal(pet.state().running,false);
  image.win={};
  const set=patch=>pet.command({action:'set',patch});
  await set({enabled:true});
  assert.deepEqual(calls,['black']);
  assert.deepEqual([image.config.coat,image.config.yarn,image.config.toy],['sheep',true,false]);
  await set({dot:false});
  assert.deepEqual([image.config.yarn,image.config.toy],[true,true]);
  await set({yarn:false});
  assert.deepEqual([image.config.yarn,image.config.toy],[false,false]);
  await set({dot:true,skin:'horse',pointerStyle:'pearl'});
  assert.deepEqual([image.config.coat,image.config.yarn,image.config.toy],['horse',false,false]);
  assert.equal(calls.at(-1),'pearl');
});

test('When a theme is unavailable, the pet can use a toy without losing the selected style',async t=>{
  const calls=[];
  let saved={skin:'sheep',pointerStyle:'pearl',enabled:true,dot:true,yarn:true};
  const settings={get:()=>saved,set:(_,value)=>{saved=value}};
  const image={show({dot,yarn}){this.win={};calls.push([dot,yarn])},hide(){this.win=null}};
  const theme={async enable(){throw Error('指针不可用')},async disable(){}};
  const pet=new CursorCat({dir:'.',settings,image,theme});
  t.after(()=>pet.stop());
  pet.start(false);
  await pet.pending;
  assert.deepEqual(calls,[[true,true],[false,true]]);
  assert.deepEqual([saved.enabled,saved.dot,saved.yarn,saved.skin,saved.pointerStyle],[true,false,true,'sheep','pearl']);
  assert.equal(pet.state().error,'指针不可用');
});

test('Four pointer themes restore the previous guard before switching, without touching Windows',async t=>{
  // Simulate the native pipe. A real FeimoPointer.exe must never run in a unit test.
  const events=[],workers=[],restored=[];
  const key=require.resolve('../lib/cursor-theme');
  const previous=require.cache[key];
  delete require.cache[key];
  t.after(()=>{if(previous)require.cache[key]=previous;else delete require.cache[key]});
  t.mock.method(require('node:child_process'),'spawn',(file,args,options)=>{
    assert.equal(file,'fake-pointer');
    assert.deepEqual(args.slice(0,2),['--owner',String(process.pid)]);
    assert.equal(options.windowsHide,true);
    const worker=new EventEmitter();
    worker.stdin=new PassThrough();
    worker.stdout=new PassThrough();
    const flag=args.slice(2).join(' ')||'cuju';
    events.push('start '+flag);
    let command='';
    worker.stdin.on('data',data=>{command+=data});
    worker.stdin.on('end',()=>setImmediate(()=>{
      assert.equal(command,'stop\n');
      events.push('restored '+flag);
      worker.stdout.end();
      worker.emit('close',worker.exitCode||0);
    }));
    workers.push(worker);
    queueMicrotask(()=>worker.stdout.write('READY\n'));
    return worker;
  });
  const {PointerTheme}=require('../lib/cursor-theme');
  const theme=new PointerTheme(code=>restored.push(code),'fake-pointer');
  await theme.enable();
  await theme.enable('black');
  await assert.rejects(theme.enable('unknown'),/黑球/);
  assert.deepEqual(events,['start --black']);
  await theme.enable('cuju');
  await theme.enable('pearl');
  await theme.enable('tumbleweed');
  await theme.enable('tumbleweed');
  await theme.enable('black');
  assert.deepEqual(events,['start --black','restored --black','start cuju','restored cuju',
    'start --pearl','restored --pearl','start --tumbleweed','restored --tumbleweed','start --black']);
  workers.at(-1).exitCode=15;
  await assert.rejects(theme.enable('pearl'),/重新应用当前指针方案/);
  assert.equal(workers.length,5);
  assert.equal(events.at(-1),'restored --black');
  assert.deepEqual(restored,[]);
  await theme.disable();
});
