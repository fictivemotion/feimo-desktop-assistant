'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');

function capsule(t){
  const read=file=>fs.readFileSync(path.join(__dirname,'../renderer/island',file),'utf8');
  const dom=new JSDOM(read('island.html'),{runScripts:'outside-only',pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const w=dom.window,$=query=>w.document.querySelector(query);
  const events={},commands=[],animations=[];
  const emit=(key,value)=>{for(const fn of events[key]||[])fn(value);};
  const state={
    presentation:'capsule',expanded:false,bridge:{requests:[]},
    agents:{sessions:[{status:'running',source:'codex'}]},
    music:{available:true,playing:true,title:'测试音乐',canToggle:true,canPrevious:true,canNext:true},
  };
  w.api=new Proxy({
    islandState:()=>new Promise(()=>{}),
    musicCommand:async cmd=>{
      commands.push(cmd);
      if(cmd==='toggle'){
        state.music.playing=!state.music.playing;
        emit('onIslandMusic',state.music);
      }
      return state.music;
    },
  },{get:(obj,key)=>obj[key]||(key.startsWith('on')?fn=>(events[key]??=[]).push(fn):undefined)});
  const motion={matches:false,addEventListener:(_,fn)=>{motion.change=fn;}};
  w.matchMedia=()=>motion;
  w.setInterval=()=>0;
  let resize,width=130;
  w.ResizeObserver=class {
    constructor(fn){this.fn=fn;}
    observe(el){if(el.id==='compact-lyric')resize=this.fn;}
  };
  Object.defineProperty($('#compact-lyric'),'clientWidth',{get:()=>width});
  Object.defineProperty(w.HTMLSpanElement.prototype,'scrollWidth',{get:()=>218});
  w.HTMLElement.prototype.animate=function(frames){
    const animation={frames,cancel(){this.cancelled=true;}};
    animations.push(animation);
    return animation;
  };
  for(const file of ['../shared/reicon-filled.js','../shared/island-widgets.js','music-timeline.js',
    'presentation.js','island.js','compact-state.js','compact-tools.js'])w.eval(read(file));
  const update=()=>emit('onIslandChanged',state);
  update();
  return {$,state,update,commands,emit,motion,animations,resize:n=>{width=n;resize();}};
}

test('capsule keeps transport after pause, gives way to voice and approvals and resets on dismissal',t=>{
  const {$,state,update,commands,emit}=capsule(t);
  const current=()=>$('#compact').dataset.activity;
  const button=cmd=>$('[data-music="'+cmd+'"]');
  assert.equal(current(),'music');
  assert.equal(button('previous').title,'上一首');
  assert.equal(button('next').title,'下一首');
  for(const key of ['previous','next','toggle'])button(key).click();
  assert.deepEqual(commands,['previous','next','toggle']);
  assert.equal(button('toggle').getAttribute('aria-label'),'继续音乐');
  assert.equal(current(),'music');
  state.music.canNext=false;update();
  button('next').click();
  assert.equal(commands.length,3);
  state.voice={active:true};update();
  assert.equal(current(),'voice');
  state.voice.active=false;state.bridge.requests=[{}];update();
  assert.equal(current(),'attention');
  state.bridge.requests=[];update();
  assert.equal(current(),'music');
  emit('onIslandPresentation','hidden');emit('onIslandPresentation','capsule');update();
  assert.equal(current(),'agent');
});

test('unchanged track reflows after width changes and stops scrolling for reduced motion',t=>{
  const {motion,animations,resize,update}=capsule(t);
  assert.equal(animations.length,1);
  update();resize(130);
  assert.equal(animations.length,1);
  resize(90);
  assert.equal(animations.length,2);
  assert.ok(animations[0].cancelled);
  assert.notEqual(animations[0].frames.at(-1).transform,animations[1].frames.at(-1).transform);
  motion.matches=true;motion.change();
  assert.ok(animations[1].cancelled);
  assert.equal(animations.length,2);
  motion.matches=false;motion.change();
  assert.equal(animations.length,3);
  resize(225);
  assert.ok(animations[2].cancelled);
  assert.equal(animations.length,3);
});
