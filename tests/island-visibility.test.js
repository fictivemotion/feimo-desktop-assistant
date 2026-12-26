'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{Visibility}=require('../lib/island-visibility');
test('game mode suppresses edge, cards and renderer recovery until the last hide reason clears',t=>{
 const {IslandHost}=require('../lib/island-host');
 let shown=true,shownCount=0,focusable=true,cursorReads=0;
 const win={
  isDestroyed:()=>false,webContents:{isDestroyed:()=>false,send(){}},
  hide(){shown=false;},showInactive(){shown=true;shownCount++;},isVisible:()=>shown,
  isFocusable:()=>focusable,setFocusable:on=>focusable=on,isFocused:()=>false,
 };
 const host=Object.assign(Object.create(IslandHost.prototype),{
  win,expanded:true,hoverCapsule:true,visibility:new Visibility(),music:{state:{}},notices:[],
  electron:{screen:{getCursorScreenPoint(){cursorReads++;return {x:800,y:1};},getPrimaryDisplay:()=>({bounds:{x:0,y:0,width:1600,height:900}})}},
  settings:{get:()=>({mode:'island'})},cursorInside:()=>false,persistent:()=>false,
  changed(){},onUIChange(){},position(){},maintainTopEdge(){},
 });
 t.after(()=>{clearTimeout(host.noticeExpiryTimer);clearTimeout(host.parkTimer);});
 host.setGameMode(true);
 assert.equal(shown,false);assert.equal(focusable,false);assert.equal(host.expanded,false);
 host.samplePointer();host.updateTopPointer();host.syncSurfaceVisibility(false);host.expand(true);
 host.notice('游戏中');host.hint('attention');host.activity();host.applyMode();
 assert.equal(shownCount,0);assert.equal(cursorReads,0);assert.equal(host.expanded,false);
 host.setDesktopHidden(true);host.setGameMode(false);
 assert.equal(shown,false);
 host.setDesktopHidden(false);
 assert.equal(shown,true);assert.equal(shownCount,1);
 assert.equal(host.presentation,'capsule');
 host.setGameMode(true);host.setDesktopHidden(true);host.setDesktopHidden(false);
 assert.equal(shown,false);
 host.setGameMode(false);assert.equal(shown,true);
});
test('manual capsule hiding survives every activity poll and requires a new edge entry to reveal',()=>{const v=new Visibility();assert.equal(v.update({active:true,edge:true}),false);v.hide();for(let i=0;i<30;i++)assert.equal(v.update({active:true,edge:true}),true);assert.equal(v.update({active:true,edge:false}),true);assert.equal(v.update({active:true,edge:true}),false);});
test('idle capsule collapses immediately on leave; reading cards and busy modes remain visible',()=>{const v=new Visibility();assert.equal(v.update({hover:true}),false);assert.equal(v.update({hover:false}),true);assert.equal(v.update({card:true}),false);assert.equal(v.update({expanded:true}),false);assert.equal(v.update({active:true}),false);v.hide();assert.equal(v.update({expanded:false,active:true,card:true}),true);v.reveal();assert.equal(v.update({active:true}),false);});

test('manual hide ignores stale hover reveals and the edge reached by an upward swipe',()=>{const v=new Visibility();v.update({active:true,edge:false});v.hide();assert.equal(v.reveal(false),false);for(let i=0;i<20;i++)assert.equal(v.update({active:true,edge:true,hover:true,card:true}),true);assert.equal(v.update({active:true,edge:false}),true);assert.equal(v.update({active:true,edge:true}),false);v.hide();assert.equal(v.reveal(true),true);assert.equal(v.update({active:true,edge:true}),false);});

test('a delayed workbench collapse cannot override a manually hidden capsule',()=>{const {IslandHost}=require('../lib/island-host');let polls=0;const host={expanded:false,activity:()=>polls++,visibility:new Visibility()};host.visibility.hide();IslandHost.prototype.expand.call(host,false);assert.equal(host.visibility.manual,true);assert.equal(host.visibility.idle,true);assert.equal(polls,1);});
test('leaving the pill cannot hide a visible notice or reply before reaching its controls',()=>{
 const {IslandHost}=require('../lib/island-host');let hidden=0;const h={expanded:false,reply:null,notices:[{at:Date.now()}],visibility:new Visibility(),persistent:()=>false,cursorInside:()=>false,hide:()=>hidden++,hasCards:IslandHost.prototype.hasCards};
 IslandHost.prototype.leave.call(h);assert.equal(hidden,0);
 h.notices=[];h.reply={id:'test',pages:['回答']};IslandHost.prototype.leave.call(h);assert.equal(hidden,0);
 h.reply=null;h.notices=[{at:Date.now()-61000}];IslandHost.prototype.leave.call(h);assert.equal(hidden,1);
 h.notices=[];IslandHost.prototype.leave.call(h);assert.equal(hidden,2);
});
test('a stale renderer leave event cannot hide controls under the actual cursor',()=>{
 const {IslandHost}=require('../lib/island-host');let hidden=0;const h={visibility:new Visibility(),cursorInside:()=>true,hide:()=>hidden++};
 IslandHost.prototype.leave.call(h);assert.equal(hidden,0);assert.equal(h.visibility.hover,true);
});
test('external click detection samples the current cursor instead of the previous hit-timer result',()=>{
 const {IslandHost}=require('../lib/island-host');let hidden=0,inside=true;const h={settings:{get:()=>({mode:'island'})},expanded:false,acceptsMouse:false,persistent:()=>false,cursorInside:()=>inside,hide:()=>hidden++};
 IslandHost.prototype.outsideClick.call(h);assert.equal(hidden,0);
 inside=false;h.acceptsMouse=true;IslandHost.prototype.outsideClick.call(h);assert.equal(hidden,1);
 h.expanded=true;IslandHost.prototype.outsideClick.call(h);assert.equal(hidden,1);
});

test('idle parking does not suppress a later physical edge entry or resize the surface',t=>{
 const {IslandHost}=require('../lib/island-host');
 t.mock.timers.enable({apis:['setTimeout']});
 const events=[];
 let visible=true,point={x:400,y:300};
 const win={
  isDestroyed:()=>false,isVisible:()=>visible,
  webContents:{isDestroyed:()=>false,send(){}},
  hide:()=>{visible=false;events.push('hide');},
  showInactive:()=>{visible=true;events.push('wake');},
 };
 const display={bounds:{x:0,y:0,width:800,height:640}};
 const host=Object.assign(Object.create(IslandHost.prototype),{
  win,visibility:new Visibility(),settings:{get:()=>({mode:'island'})},
  electron:{screen:{getPrimaryDisplay:()=>display,getCursorScreenPoint:()=>point}},
  music:{state:{}},persistent:()=>false,hasCards:()=>false,cursorInside:()=>false,
  changed(){},maintainTopEdge(){},
 });
 host.activity();
 t.mock.timers.tick(3999);
 assert.deepEqual(events,[]);
 point.y=0;
 host.updateTopPointer();
 t.mock.timers.tick(100);
 assert.deepEqual(events,[]);
 point.y=300;
 host.updateTopPointer();
 t.mock.timers.tick(4001);
 assert.deepEqual(events,['hide']);
 point.y=0;
 host.updateTopPointer();
 assert.equal(host.presentation,'capsule');
 assert.deepEqual(events,['hide','wake']);
});

test('compact snapshots bypass file and integration work and only reach receiving windows',async()=>{
 const {IslandHost}=require('../lib/island-host');
 const received=[];
 const makeWindow=name=>({
  isDestroyed:()=>false,
  webContents:{
   isDestroyed:()=>false,isLoadingMainFrame:()=>false,getURL:()=>'/renderer/'+name+'.html',
   send:(_channel,state)=>received.push({name,state}),
  },
 });
 const win=makeWindow('island');
 const host=Object.assign(Object.create(IslandHost.prototype),{
  win,electron:{BrowserWindow:{getAllWindows:()=>[win,makeWindow('capture'),makeWindow('widget')]}},
  registry:{snapshot:()=>({sessions:[{status:'running'},{status:'idle'}]})},
  settings:{get:()=>({})},hooks:{pending:new Map()},music:{state:{}},notices:[],
  files:{view:()=>assert.fail('catalogue should not be read')},
  integrations:{view:()=>assert.fail('credentials should not be queried')},
  getFocus:()=>({}),getTranslation:()=>({}),
 });
 await host.publishState();
 assert.equal(received.length,1);
 assert.equal(received[0].name,'island');
 assert.equal(received[0].state.agents.sessions.length,1);
 assert.equal(received[0].state.files,null);
});
