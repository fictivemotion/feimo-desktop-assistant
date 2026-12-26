'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {topBounds,atTopEdge}=require('../lib/island-position'),{IslandHost}=require('../lib/island-host');
const display={bounds:{x:0,y:0,width:1920,height:1080},workArea:{x:0,y:40,width:1920,height:1000}};
test('top AppBars cannot push the island down or move its horizontal center',()=>{
 assert.deepEqual(topBounds(display),{x:460,y:0,width:1000,height:640});
 assert.deepEqual(topBounds({...display,workArea:{x:80,y:60,width:1840,height:980}}),topBounds(display));
 assert.deepEqual(topBounds({...display,workArea:{x:0,y:0,width:1920,height:1040}}),topBounds(display));
});
test('screen origin and DIP dimensions survive scaling, negative coordinates and short screens',()=>{
 const screen={bounds:{x:-1280,y:-720,width:1280,height:720},workArea:{x:-1280,y:-692,width:1280,height:660},scaleFactor:1.5};
 assert.deepEqual(topBounds(screen),{x:-1140,y:-720,width:1000,height:640});
 assert.deepEqual(topBounds({bounds:{x:0,y:0,width:480,height:480},workArea:{x:0,y:32,width:480,height:408},scaleFactor:2}),{x:8,y:0,width:464,height:428});
});
test('edge entry follows the actual screen edge, not the bottom of a toolbar or another monitor',()=>{
 assert.equal(atTopEdge({x:960,y:0},display),true);assert.equal(atTopEdge({x:960,y:8},display),true);
 assert.equal(atTopEdge({x:960,y:40},display),false);assert.equal(atTopEdge({x:960,y:-1},display),false);assert.equal(atTopEdge({x:50,y:0},display),false);
 const shifted={bounds:{x:-1280,y:300,width:1280,height:720},workArea:{x:-1280,y:340,width:1280,height:640}};assert.equal(atTopEdge({x:-640,y:300},shifted),true);assert.equal(atTopEdge({x:-640,y:0},shifted),false);
});
test('the trigger follows the shared capsule center and approach range',()=>{
 const {topAnchor}=require('../lib/bubble-appearance');
 const bounds=topBounds(display);
 const center=position=>bounds.x+topAnchor(bounds.width,position);
 for(const position of [-100,100]){
  assert.equal(atTopEdge({x:center(position),y:0},display,8,position),true);
  assert.equal(atTopEdge({x:center(-position),y:0},display,8,position),false);
  assert.equal(atTopEdge({x:center(0),y:0},display,8,position),false);
  assert.equal(atTopEdge({x:center(position),y:36},display,8,position),false);
  assert.equal(atTopEdge({x:center(position),y:36},display,52,position),true);
 }
});
function hostFixture(){
 const events=[],host=Object.create(IslandHost.prototype);let bounds={x:460,y:42,width:1000,height:640};
 host.electron={screen:{getPrimaryDisplay:()=>display}};host.win={isDestroyed:()=>false,webContents:{isDestroyed:()=>false},isVisible:()=>true,getBounds:()=>bounds,setBounds:value=>{bounds=value;events.push(['bounds',value]);},setAlwaysOnTop:(...args)=>events.push(['top',...args]),moveTop:()=>events.push(['raise']),focus:()=>{throw Error('focus must not be stolen');}};
 return {host,events};
}
test('position repairs displacement, keeps the taskbar-above layer and raises without focus or redundant resizing',()=>{
 const {host,events}=hostFixture();host.position();host.position();assert.equal(events.filter(e=>e[0]==='bounds').length,1);assert.equal(host.win.getBounds().y,0);assert.deepEqual(events.find(e=>e[0]==='top'),['top',true,'screen-saver']);assert.equal(events.filter(e=>e[0]==='raise').length,2);
 host.win.isVisible=()=>false;const before=events.length;host.raise();assert.equal(events.length,before);
});
test('toolbar recovery is throttled and protects hidden, expanded and reading surfaces',()=>{
 const {host,events}=hostFixture();host.maintainTopEdge();if(process.platform!=='win32'){assert.equal(events.length,0);return;}
 assert.equal(host.win.getBounds().y,0);const count=events.length;host.maintainTopEdge();assert.equal(events.length,count);
 for(const flag of ['idle','expanded','readingCard']){host.topCheckAt=0;host[flag]=true;host.maintainTopEdge();assert.equal(events.length,count);host[flag]=false;}
 host.win.isVisible=()=>false;host.maintainTopEdge();assert.equal(events.length,count);host.win.isVisible=()=>true;
 host.electron.screen.getPrimaryDisplay=()=>({...display,workArea:display.bounds});host.topCheckAt=0;host.maintainTopEdge();assert.equal(events.length,count);
});

test('a short touch opens a shaped-out capsule and keeps it open while crossing a saved gap',()=>{
 const {Visibility}=require('../lib/island-visibility');
 let point={x:960,y:400};
 const hit=()=>point.y>=32&&point.y<84;
 const host=Object.assign(Object.create(IslandHost.prototype),{
  settings:{get:()=>({mode:'island',bubbleAppearance:{topGap:32}})},
  electron:{screen:{getPrimaryDisplay:()=>display,getCursorScreenPoint:()=>point}},
  music:{state:{}},visibility:new Visibility(),persistent:()=>false,hasCards:()=>false,
  cursorInside:hit,changed:()=>{},maintainTopEdge:()=>{},
 });
 host.activity();
 assert.equal(host.presentation,'hidden');
 point={x:960,y:1};
 host.updateTopPointer();
 assert.equal(host.presentation,'capsule');
 point={x:960,y:18};
 host.updateTopPointer();
 host.leave();
 assert.equal(host.presentation,'capsule');
 assert.equal(host.visibility.manual,false);
 point={x:960,y:42};
 host.activity();
 assert.equal(host.presentation,'capsule');
 assert.equal(host.visibility.hover,true);
});

test('the approach grace expires and a manual hide needs a new arrival at the edge',()=>{
 const {Visibility}=require('../lib/island-visibility');
 const visibility=new Visibility();
 const update=(edge,approach,now)=>visibility.update({edge,approach,now});
 assert.equal(update(false,true,0),true);
 assert.equal(update(true,true,1),false);
 assert.equal(update(false,true,250),false);
 assert.equal(update(false,true,902),true);
 assert.equal(update(true,true,903),false);
 visibility.hide();
 assert.equal(update(true,true,904),true);
 assert.equal(update(false,true,905),true);
 assert.equal(update(true,true,906),false);
});
