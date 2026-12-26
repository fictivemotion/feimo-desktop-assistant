'use strict';
// Run via Electron. Optional FEIMO_PANEL_ASAR points at the built app.asar.
// Hidden windows only. No shell enumeration, file launching, or desktop settings.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {setTimeout:wait}=require('node:timers/promises');
const {app,BrowserWindow,nativeImage}=require('electron');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'feimo-library-test-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.on('window-all-closed',()=>{});
const root=process.env.FEIMO_PANEL_ASAR||path.join(__dirname,'..');
const {DesktopPanels}=require(path.join(root,'lib/desktop-panels.js'));
const actions=[];
for(const key of ['show','focus','showInactive'])BrowserWindow.prototype[key]=()=>{};
async function until(test){
  for(let attempt=0;attempt<120;attempt++){if(await test())return;await wait(25);}
  throw Error('Timed out waiting for '+test);
}
async function test(){
  await app.whenReady();
  const images=['feimo-orb','feimo-orb-music','tray'].map(name=>nativeImage.createFromPath(path.join(root,'assets/icons/'+name+'.png')).resize({width:64}).toDataURL());
  const labels=['记事本','画图','邮件','时钟','便笺','终端','计算器','地图','照片','设置','录音机','媒体播放器'];
  const items=Array.from({length:260},(_,i)=>({
    id:'app-'+i,label:labels[i]||'示例应用 '+i,
    token:i.toString(16).padStart(32,'0'),keywords:i===0?'jishiben jsb':i===3?'shizhong sz':'',
    pinned:i===2,file:'private-field-must-not-reach-IPC',
  }));
  items[55].label='一个很长很长的应用名称 · Long name';
  let calls=0,active=0,peak=0,refreshes=0,fail=false;
  const hub={config:{enabled:true,glass:true,size:46},driver:{hold(){}},notificationState:()=>({}),
    apps:async refresh=>{if(refresh)refreshes++;if(fail)throw Error('read failed');return items;},
    icon:async id=>{
      active++;calls++;peak=Math.max(active,peak);await wait(4);active--;
      return images[Number(id.split('-')[1])%images.length];
    },
    run:async command=>{
      actions.push(command);
      if(command.type==='pinApp')items.find(i=>i.id===command.id).pinned=true;
    },
  };
  const panels=new DesktopPanels(hub);
  await panels.show('library');
  const {win}=panels,wc=win.webContents;
  wc.setBackgroundThrottling(false);
  wc.on('console-message',details=>{if(details.level==='error')console.error(details.message);});
  const evaluate=js=>wc.executeJavaScript(js).catch(error=>{console.error('Evaluation failed',js);throw error;});
  const shot=async name=>{
    if(!process.env.FEIMO_LIB_PREVIEW)return;
    for(let i=0;i<6;i++){
      wc.invalidate();await wc.capturePage();await wait(60);
    }
    fs.writeFileSync(path.join(process.env.FEIMO_LIB_PREVIEW,name+'.png'),(await wc.capturePage()).toPNG());
  };
  const search=value=>evaluate('(()=>{const input=document.querySelector(".lib-input");input.focus();input.value='+JSON.stringify(value)+';input.dispatchEvent(new Event("input"));return document.querySelector("#count").textContent})()');
  const key=name=>evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:'+JSON.stringify(name)+',bubbles:true,cancelable:true}))');
  const check=async()=>{
    const layout=await evaluate('(()=>{ const r=document.querySelector("#panel").getBoundingClientRect(),c=document.querySelector("#content");return [r.left>=0,r.right<=innerWidth,r.bottom<=innerHeight+1,c.clientWidth>=c.scrollWidth,c.clientHeight>80,document.documentElement.scrollWidth<=innerWidth];})()');
    if(!layout.every(Boolean))console.log(await evaluate('[...document.querySelectorAll("#content,.lib-grid")].map(n=>[n.className,n.clientWidth,n.scrollWidth])'));
    assert.ok(layout.every(Boolean),String(layout));
  };
  await until(()=>evaluate('document.querySelectorAll(".lib-item img").length>15'));
  await wait(300);await check();
  assert.ok(await evaluate('[...document.querySelectorAll(".lib-item img")].filter(i=>i.naturalWidth>0).length>15'));
  await shot('wide');
  assert.ok(calls<65&&peak<=5);assert.ok(!JSON.stringify(panels.libraryData).includes('private-field'));
  const total=calls;
  assert.equal(await evaluate('window.api.libraryIcon("forged-id")'),'');assert.equal(total,calls);
  await assert.rejects(panels.command({type:'pinApp',id:'forged-id'}));assert.equal(actions.length,0);
  await key('ArrowDown');await key('End');
  assert.equal(await evaluate('document.activeElement.title'),'示例应用 259');
  await key('Home');await key('ArrowRight');
  assert.equal(await evaluate('document.activeElement.title'),'画图');
  assert.equal(await search('ＪＳｂ'),'1');
  await evaluate('document.querySelector(".lib-pin").click()');
  await until(()=>evaluate('document.querySelector(".lib-item")?.dataset.pinned==="true"'));
  assert.deepEqual(actions[0],{type:'pinApp',id:'app-0'});
  await key('Escape');assert.equal(await evaluate('document.querySelector(".lib-input").value'),'');
  await evaluate('document.querySelector(".lib-open").dispatchEvent(new MouseEvent("contextmenu",{bubbles:true}))');
  assert.equal(await evaluate('document.querySelector("#menu button:last-of-type").disabled'),true);
  await key('Escape');
  assert.equal(await search('找不到这个名字'),'0');
  assert.match(await evaluate('document.querySelector(".lib-empty").textContent'),/没有匹配/);
  await search('');hub.config.theme='dark';
  panels.area={x:0,y:0,width:328,height:469};panels.anchor={x:2,y:465};
  await panels.update();await until(()=>evaluate('innerWidth<=320&&document.querySelector(".lib-grid").style.gridTemplateColumns.includes("3")'));
  await wait(270);await check();await shot('narrow');
  panels.area={x:0,y:0,width:320,height:223};panels.anchor={x:318,y:220};
  await panels.update();await wait(280);await check();await shot('compact');
  const before=calls;
  await evaluate('document.querySelector("#actions .icon").click()');
  await until(()=>calls>before&&refreshes===1);
  await until(()=>evaluate('!document.querySelector("#actions .icon").disabled'));
  fail=true;
  await evaluate('document.querySelector("#actions .icon").click()');
  await until(()=>evaluate('document.querySelector(".lib-empty").textContent.includes("未能读取")'));
  fail=false;await panels.loadLibrary(true);await until(()=>evaluate('!!document.querySelector(".lib-open")'));
  assert.equal(refreshes,3);
  const transfer=await evaluate('(()=>{const d=new DataTransfer();window.dragSource=document.querySelector(".lib-open");window.dragSource.dispatchEvent(new DragEvent("dragstart",{bubbles:true,dataTransfer:d}));return [d.types,d.getData("text/plain")]})()');
  assert.deepEqual(transfer,[['text/plain'],'feimo-library:'+items[0].token]);
  win.emit('blur');await wait(260);assert.equal(panels.win,win);
  void evaluate('window.dragSource.dispatchEvent(new DragEvent("dragend",{bubbles:true}))').catch(()=>{});
  await until(()=>!panels.win);
  await panels.show('library');
  const target=panels.win.webContents;
  await until(()=>target.executeJavaScript('!!document.querySelector(".lib-open")'));
  void target.executeJavaScript('(()=>{const f=document.querySelector(".lib-input");f.focus();f.value="sz";f.dispatchEvent(new Event("input"));f.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}))})()').catch(()=>{});
  await until(()=>!panels.win);
  assert.deepEqual(actions[1],{type:'launchApp',id:'app-3'});
  panels.stop();
  console.log(JSON.stringify({passed:true,initialIcons:total,peak,refreshes,programs:items.length}));
}
test().then(()=>app.exit(0)).catch(error=>{console.error(error);app.exit(1);});
