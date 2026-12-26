'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {prepare,match,range}=require('../renderer/dock-panel/library.js');
// These tests use the panel's pure methods with a fake hub and no Electron process.
// Requiring the Electron CLI in Node would trigger a network download on a fresh checkout.
const electronPath=require.resolve('electron');
const original=require.cache[electronPath];
require.cache[electronPath]={id:electronPath,filename:electronPath,loaded:true,exports:{}};
const {DesktopPanels,position}=require('../lib/desktop-panels.js');
if(original) require.cache[electronPath]=original;
else delete require.cache[electronPath];

test('Library search handles full-width text, case, Chinese and pinyin without moving the source order',()=>{
  const items=[
    {id:'1',label:'终端设置',keywords:'zhongduan sz'},
    {id:'2',label:'设置助手',keywords:'shezhi zhushou szzs'},
    {id:'3',label:'设置',keywords:'shezhi sz'},
    {id:'4',label:'Visual Studio Code',keywords:'vscode code'},
  ];
  const source=prepare(items);
  const ids=query=>match(source,query).map(i=>i.id);
  assert.deepEqual(ids('设置'),['3','2','1']);
  assert.deepEqual(ids('SHé'),[]);
  assert.deepEqual(ids('ＳＺ'),['1','2','3']);
  assert.deepEqual(ids(' Visual    ｃｏｄｅ '),['4']);
  assert.deepEqual(ids('  助手  shezhi'),['2']);
  assert.deepEqual(ids('  '),items.map(i=>i.id));
  assert.deepEqual(ids('^.*$'),[]);
  assert.ok(!Object.hasOwn(items[0],'terms'));
});

test('Library virtual grid only covers visible rows and one extra row on either side',()=>{
  for(const [w,columns] of [[611,6],[267,3],[180,2],[75,1]]){
    for(const count of [0,1,2,24,259,5000]){
      for(const y of [0,1,122,790,1e7]){
        const height=398,view=range(count,w,height,y);
        assert.equal(view.columns,columns);
        assert.ok(view.from>=0&&view.from<=view.to&&view.to<=count);
        assert.ok(view.to-view.from<=columns*(Math.ceil(height/94)+3));
        assert.equal(view.pad,94*view.from/columns);
        assert.equal(view.height,Math.ceil(count/columns)*94);
        if(y===0)assert.equal(view.from,0);
        if(y===1e7)assert.equal(view.to,count);
      }
    }
  }
});

test('Library stays above its Dock anchor, bounds are valid on compact and secondary screens',()=>{
  for(const area of [{x:0,y:0,width:328,height:420},{x:-2560,y:-200,width:2560,height:1320}]){
    for(const x of [area.x+1,area.x+area.width/2,area.x+area.width-1]){
      const anchor={x,y:area.y+area.height-74};
      const {bounds,origin}=position(area,anchor,10000,'library');
      assert.equal(bounds.width,Math.min(area.width-8,656));
      assert.ok(bounds.x>=area.x+4&&bounds.x+bounds.width<=area.x+area.width-4);
      assert.equal(bounds.y+bounds.height,anchor.y);
      assert.ok(bounds.y>=area.y+4&&bounds.height<=604);
      assert.ok(origin>=3&&origin<=97);
    }
  }
});

test('Reject stale catalog results and keep file and launch targets out of renderer data',async()=>{
  let resolve;
  const first=new Promise(r=>{resolve=r;});
  const app={id:'a1',label:'工具',token:'0'.repeat(32),keywords:'gongju',pinned:true};
  const panel=Object.assign(Object.create(DesktopPanels.prototype),{
    id:'library',request:0,update:async()=>{},hub:{apps:async force=>force?[{...app,file:'private',target:'internal',shell:'shell:'}]:first},
  });
  const old=panel.loadLibrary();
  await panel.loadLibrary(true);
  resolve([{id:'older'}]);await old;
  assert.deepEqual(panel.libraryData.items,[app]);
  assert.equal(panel.libraryData.revision,1);
  panel.hub.apps=async()=>{throw Error('sensitive detail');};
  await panel.loadLibrary(true);
  assert.match(panel.libraryData.message,/刷新/);
  assert.deepEqual(panel.libraryData.items,[]);
});

test('Only visible catalog ids and supported actions can be used in the library panel',async()=>{
  const routed=[];
  const panel=Object.assign(Object.create(DesktopPanels.prototype),{
    id:'library',win:{},visibleIds:new Set(['a1']),hub:{run:cmd=>routed.push(cmd)},refresh(){},close(){this.closed=true;},
  });
  await assert.rejects(panel.command({type:'launchApp',id:'a2'}));
  await assert.rejects(panel.command({type:'open',id:'a1'}));
  await assert.rejects(panel.command({type:'libraryDrag',id:'a2',value:true}));
  await panel.command({type:'pinApp',id:'a1',file:'untrusted',value:'unsafe'});
  assert.ok(!panel.closed);
  await panel.command({type:'launchApp',id:'a1'});
  assert.deepEqual(routed,[{type:'pinApp',id:'a1'},{type:'launchApp',id:'a1'}]);
  assert.equal(panel.closed,true);
});
