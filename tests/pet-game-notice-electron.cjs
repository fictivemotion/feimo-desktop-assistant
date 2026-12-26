'use strict';
// Execute with Electron inside the private test desktop. No real pet, input,
// shared user profile or interaction with windows on the main desktop.
const {app,BrowserWindow,ipcMain,screen} = require('electron');
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
if(!process.env.FEIMO_STUDIO_DESKTOP?.startsWith('FeimoRecord_'))throw Error('Requires the isolated desktop');
const root=process.env.FEIMO_PANEL_ASAR||path.resolve(__dirname,'..');
const {gameNotice, dialogueBounds, prepareDialogue}=require(path.join(root,'lib/pet-game-notice.js'));
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'feimo-pet-notice-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1.5');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:false,width:348,height:64,frame:false,transparent:true,
    hasShadow:false,alwaysOnTop:true,skipTaskbar:true,resizable:false,webPreferences:{
      preload:path.join(root,'preload/pet-dialogue-preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
  const errors=[];
  const wc=win.webContents;
  wc.setBackgroundThrottling(false);
  const ready=new Promise(resolve=>ipcMain.once('petDialogue:ready',resolve));
  wc.on('console-message',ev=>{if(ev.level==='error')errors.push(ev.message);});
  const area=screen.getPrimaryDisplay().workArea;
  const cat={x:area.x+170,y:area.y+180,width:160,height:90};
  const resizes=[];
  ipcMain.on('petDialogue:resize',(_e,h)=>resizes.push(h));
  const run=(js)=>wc.executeJavaScript(js);
  for(const on of [true,false]){
    const state=gameNotice(on);
    prepareDialogue(win,state);
    if(on){
      await win.loadFile(path.join(root,'renderer/desktop-pet/dialogue.html'));
      await ready;
    }
    assert.equal(win.isFocusable(),false);
    const target=dialogueBounds(cat,area,64,state);
    win.setBounds(target);
    wc.send('petDialogue:state',state);
    if(!win.isVisible())win.showInactive();
    await wait(300);
    assert.equal(win.isFocused(),false);
    assert.ok(Math.abs(win.getBounds().x-target.x)<=1);
    const details=await run('(()=>{const b=document.querySelector("#bubble");return [b.innerText.trim(),b.scrollWidth<=b.clientWidth,b.scrollHeight<=b.clientHeight,!!b.querySelector("#status svg"),!b.querySelector("#close").offsetWidth]})()');
    assert.deepEqual(details,[state.text,true,true,true,true]);
    if(process.env.FEIMO_NOTICE_PREVIEW){
      let shot;
      for(let i=0;i<8&&!shot;i++){
        wc.invalidate();
        await wait(80);
        shot=await wc.capturePage(undefined,{stayAwake:true}).catch(()=>null);
      }
      assert.ok(shot&&!shot.isEmpty(),'no frame available');
      fs.writeFileSync(path.join(process.env.FEIMO_NOTICE_PREVIEW,on?'enabled.png':'disabled.png'),shot.toPNG());
    }
    cat.x+=50;
  }
  const tools={phase:'tools'};
  prepareDialogue(win,tools);
  win.setBounds(dialogueBounds(cat,area,160,tools));
  wc.send('petDialogue:state',tools);
  await wait(150);
  assert.equal(win.isFocusable(),true);
  assert.ok(await run('!!document.querySelector("#close").offsetWidth&&!!document.querySelector("#quick").offsetWidth'));
  assert.ok(resizes.at(-1)>80);
  assert.deepEqual(errors,[]);
  console.log('PASS 150% game notice · click-through, no focus, both states, tools restored');
  win.destroy();
}).then(()=>app.exit(0),error=>{console.error(error);app.exit(1);});
