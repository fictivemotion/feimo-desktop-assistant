'use strict';
// Run via Electron. Optional FEIMO_PANEL_ASAR points at the built app.asar.
// Requires FeimoMixerTest.exe. Only this private, silent session can be written.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const {setTimeout:wait}=require('node:timers/promises');
const {app,BrowserWindow}=require('electron');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'feimo-mixer-test-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.on('window-all-closed',()=>{});
const root=process.env.FEIMO_PANEL_ASAR||path.join(__dirname,'..');
const {DesktopPanels}=require(path.join(root,'lib/desktop-panels.js'));

for(const key of ['show','focus','showInactive'])BrowserWindow.prototype[key]=()=>{};
async function until(test){
  for(let attempt=0;attempt<120;attempt++){if(await test())return;await wait(25);}
  throw Error('Timed out waiting for '+test);
}
async function test(){
  await app.whenReady();
  const {DesktopDevices}=require(path.join(root,'lib/desktop-devices.js'));
  const {spawn}=require('node:child_process');
  const {createInterface}=require('node:readline');
  const bin=path.resolve(__dirname,'../tools/desktop-devices-build/Release');
  const executable=path.join(process.env.FEIMO_PANEL_ASAR?path.join(root,'../desktop'):bin,'FeimoDevices.exe');
  const devices=new DesktopDevices({executable});
  const before=await devices.mixer();
  const helper=spawn(path.join(bin,'FeimoMixerTest.exe'),[],{windowsHide:true,stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:helper.stdout})[Symbol.asyncIterator]();
  const hub={config:{enabled:true,glass:true,size:46,theme:'light'},driver:{hold(){},volume:async()=>-1},notificationState:()=>({})};
  const panels=new DesktopPanels(hub,{devices});
  try{
    const target=(await lines.next()).value;
    assert.match(target,/^[a-f0-9]{32}$/);
    assert.ok(!before.items.some(row=>row.id===target));
    const writes=[];
    devices.state=async()=>({brightness:-1,wifi:{enabled:null,items:[]},bluetooth:{enabled:null,items:[]},audio:[]});
    const write=devices.mixSet.bind(devices);
    devices.mixSet=async(id,key,value)=>{
      assert.equal(id,target);
      await write(id,key,value);writes.push([key,value]);
    };
    await panels.show('quickSettings');
    const wc=panels.win.webContents;
    wc.setBackgroundThrottling(false);
    const evaluate=js=>wc.executeJavaScript(js);
    await until(()=>evaluate('!!document.querySelector(".mix-tile")'));
    await evaluate('document.querySelector(".mix-tile").click()');
    const testRow='[...document.querySelectorAll(".mix-app")].find(row=>row.querySelector("strong").textContent==="FeimoMixerTest")';
    await until(()=>evaluate(testRow+'?.querySelector("img")?.naturalWidth>0'));
    const check=async(level,mute)=>{
      helper.stdin.write('?');
      const actual=(await lines.next()).value.trim().split(' ').map(Number);
      assert.deepEqual(actual,[level,mute,level,mute]);
    };
    const button=testRow+'.querySelector(".mix-mute")';
    const initial=await evaluate(button+'.getAttribute("aria-pressed")==="true"');
    const burst=async values=>{
      const total=writes.length+values.length;
      await evaluate('(()=>{const el='+testRow+'.querySelector("input");for(const v of '+JSON.stringify(values)+'){el.value=v;el.dispatchEvent(new Event("input"))}})()');
      await until(()=>writes.length>=total);
    };
    await burst([48,33,31,22,41,18]);
    await check(18,Number(initial));
    await evaluate(button+'.click()');
    await until(()=>writes.length===7);
    await check(18,Number(!initial));
    await burst([63]);
    await check(63,Number(!initial));
    await evaluate(button+'.click()');
    await until(()=>writes.length===9);
    await check(63,Number(initial));
    console.log(JSON.stringify({silentSessions:2,passed:true,writes:writes.length,packaged:!!process.env.FEIMO_PANEL_ASAR}));
  }finally{
    helper.stdin.end();panels.stop();
  }
}
test().then(()=>app.exit(0)).catch(error=>{console.error(error);app.exit(1);});
