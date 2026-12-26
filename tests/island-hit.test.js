'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');

function fixture(markup,surface){
 const dom=new JSDOM(markup,{runScripts:'outside-only'}),w=dom.window,sent=[];
 let frame,heartbeat,refresh,reads=0;
 w.document.body.dataset.topState=surface;
 w.requestAnimationFrame=callback=>{frame=callback;return 1;};
 w.setInterval=callback=>{heartbeat=callback;};
 w.ResizeObserver=class{observe(){}};
 w.MutationObserver=class{observe(){}};
 w.api={islandHit:r=>sent.push(JSON.parse(JSON.stringify(r))),onIslandHitRefresh:callback=>{refresh=callback;}};
 return {
  w,sent,reads:()=>reads,frame:()=>{w.IslandHit();frame();},heartbeat:()=>heartbeat(),refresh:()=>refresh(),
  setup:()=>w.eval(fs.readFileSync(path.join(__dirname,'../renderer/island/hit-regions.js'),'utf8')),
  bound(id,rect){const node=w.document.getElementById(id);node.getClientRects=()=>node.hidden?[]:[1];node.getBoundingClientRect=()=>{reads++;return typeof rect==='function'?rect():rect;};return node;},
  close:()=>dom.window.close()
 };
}

test('centered notification owns its moved hit area when the capsule and sprite are hidden',()=>{
 const f=fixture('<main id="island" class="collapsed"></main><section id="island-bubble"></section>','sprite');
 try{
  let x=700;
  f.bound('island-bubble',()=>({x,y:130,width:280,height:40}));
  f.setup();
  assert.deepEqual(f.sent.at(-1),[{x:692,y:122,width:296,height:56}]);
  x=8;f.frame();
  assert.deepEqual(f.sent.at(-1),[{x:0,y:122,width:296,height:56}]);
 }finally{f.close();}
});

test('capsule reveal uses the visible controls immediately, including a saved top gap',()=>{
 const f=fixture('<main id="island" class="collapsed"><div id="compact"></div></main>','hidden');
 try{
  let compact={x:320.3,y:154,width:359.7,height:50};
  f.bound('compact',()=>compact);
  const shell=f.bound('island',{x:20,y:2,width:960,height:620});
  f.setup();
  assert.deepEqual(f.sent,[[]]);
  f.w.document.body.dataset.topState='capsule';
  f.frame();
  assert.deepEqual(f.sent.at(-1),[{x:320,y:154,width:360,height:50}]);
  for(let i=0;i<15;i++)f.frame();
  assert.equal(f.sent.length,2);
  compact={x:8,y:154,width:304,height:66};
  f.frame();
  assert.deepEqual(f.sent.at(-1),[{x:8,y:154,width:304,height:66}]);
  shell.classList.remove('collapsed');
  f.w.document.body.dataset.topState='workbench';
  f.frame();
  assert.deepEqual(f.sent.at(-1),[{x:20,y:2,width:960,height:620}]);
  const reads=f.reads(),count=f.sent.length;
  f.heartbeat();
  assert.equal(f.reads(),reads);
  assert.equal(f.sent.length,count+1);
  f.refresh();
  assert.equal(f.sent.length,count+2);
 }finally{f.close();}
});

test('the public sprite and adjacent activity keep an interactive path between surfaces',()=>{
 const f=fixture('<main id="island" class="collapsed"><div id="compact"></div></main><button id="top-sprite"></button><section id="island-bubble"></section>','sprite');
 try{
  f.bound('top-sprite',{x:400,y:60,width:90,height:56});
  const bubble=f.bound('island-bubble',{x:497,y:68,width:168,height:40});
  f.bound('compact',{x:320,y:60,width:360,height:50});
  f.setup();
  assert.deepEqual(f.sent.at(-1),[
   {x:400,y:60,width:90,height:56},{x:489,y:60,width:184,height:56}
  ]);
  bubble.hidden=true;
  f.w.document.body.dataset.topState='capsule';
  f.frame();
  assert.deepEqual(f.sent.at(-1),[{x:320,y:60,width:360,height:50}]);
 }finally{f.close();}
});
