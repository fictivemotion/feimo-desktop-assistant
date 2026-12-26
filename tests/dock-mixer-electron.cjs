'use strict';
// Run via Electron. Optional FEIMO_PANEL_ASAR points at the built app.asar.
// Hidden windows only. No shell enumeration, file launching, or desktop settings.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {setTimeout:wait}=require('node:timers/promises');
const {app,BrowserWindow,nativeImage}=require('electron');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'feimo-mixer-test-')));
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
  const art=nativeImage.createFromPath(path.join(root,'assets/icons/tray.png')).resize({width:32}).toDataURL();
  let fail=false,reads=0,resets=0;
  const items=['系统声音','音乐播放器','斐墨','浏览器 · 较长的应用程序名称，用来测试窄窗口'].map((label,i)=>({
    id:String(i).repeat(32),label,volume:[65,38,60,100][i],muted:i===3,active:i===1,icon:i===2?art:'',
  }));
  const devices={
    state:async()=>({brightness:50,wifi:{enabled:true,items:[]},bluetooth:{enabled:true,items:[]},audio:[{active:true,label:'扬声器'}]}),
    mixer:async()=>{reads++;if(fail)throw Error('暂时无法读取应用音量');return {endpoint:'扬声器 (USB Audio)',items};},
    mixSet:async(id,key,value)=>{actions.push([id,key,value]);items.find(item=>item.id===id)[key]=value;},
    resetMixer:()=>resets++,stop(){},
  };
  const hub={config:{enabled:true,glass:true,size:46,theme:'light'},driver:{hold(){},volume:async()=>44},notificationState:()=>({})};
  const panels=new DesktopPanels(hub,{devices});
  await panels.show('quickSettings');
  const {win}=panels,wc=win.webContents;
  wc.setBackgroundThrottling(false);
  const evaluate=js=>wc.executeJavaScript(js);
  const has=s=>evaluate('!!document.querySelector('+JSON.stringify(s)+')');
  const click=s=>evaluate('document.querySelector('+JSON.stringify(s)+').click()');
  const shot=async name=>{
    if(!process.env.FEIMO_MIX_PREVIEW)return;
    for(let i=0;i<4;i++){wc.invalidate();await wc.capturePage();await wait(70);}
    fs.writeFileSync(path.join(process.env.FEIMO_MIX_PREVIEW,name+'.png'),(await wc.capturePage()).toPNG());
  };
  const fits=()=>evaluate('[...document.querySelectorAll("#content,.mix-app,.mix-tile strong,.mix-top,.mix-group,.mix-endpoint")].every(n=>n.scrollWidth<=n.clientWidth+1)');
  await until(()=>has('.mix-tile'));
  await wait(170);
  assert.equal(reads,0);
  assert.equal(await has('.rain-tile'),false);
  assert.equal(await evaluate('document.querySelectorAll(".sliders input").length'),2);
  assert.ok(await fits());
  await shot('controls');
  await click('.mix-tile');
  await until(()=>evaluate('document.querySelector(".mix-art img")?.naturalWidth>0'));
  assert.equal(await evaluate('document.querySelectorAll(".mix-app").length'),4);
  assert.ok(await fits());
  await shot('sessions');
  await click('.mix-mute');
  await until(()=>actions.length===1);
  await evaluate('(()=>{const n=document.querySelector(".mix-app input");n.focus();n.value=27;n.dispatchEvent(new Event("input"));n.dispatchEvent(new Event("change"));})()');
  await until(()=>actions.length>=2);
  assert.equal(await evaluate('document.querySelector(".mix-mute").getAttribute("aria-pressed")'),'true');
  await click('.mix-mute');
  await until(()=>actions.length>=3);
  assert.deepEqual(actions,[[items[0].id,'muted',true],[items[0].id,'volume',27],[items[0].id,'muted',false]]);
  hub.config.theme='dark';hub.config.rain=true;
  await panels.update();await wait(70);
  assert.equal(await evaluate('document.activeElement.value'),'27');
  const refresh='button[aria-label="刷新应用音量"]';
  items[1].volume=32;
  await click(refresh);
  await until(()=>evaluate('document.querySelectorAll(".mix-top output")[1].textContent==="32%"'));
  win.setSize(312,win.getSize()[1]);await wait(70);
  assert.ok(await fits());
  await shot('dark-narrow');
  fail=true;await click(refresh);
  await until(()=>evaluate('document.querySelector(".mix-empty").textContent.includes("无法")'));
  assert.equal(await has('.mix-app'),false);
  fail=false;items.length=0;await click(refresh);
  await until(()=>evaluate('document.querySelector(".mix-empty").textContent.includes("播放声音")'));
  await evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
  await until(()=>has('.mix-tile'));
  assert.equal(await evaluate('document.activeElement.classList.contains("mix-tile")'),true);
  win.setSize(312,win.getSize()[1]);await wait(90);
  assert.ok(await fits());
  const before=reads;
  await wait(3640);
  assert.equal(reads,before);
  panels.stop();
  assert.ok(resets);
  console.log(JSON.stringify({passed:true,reads,writes:actions.length,resets}));
}
test().then(()=>app.exit(0)).catch(error=>{console.error(error);app.exit(1);});
