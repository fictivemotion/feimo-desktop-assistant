'use strict';
// Run using Electron with optional FEIMO_PANEL_ASAR and FEIMO_CURSOR_PREVIEW.
// Only the real workbench shell and desktop pet tab scripts run. All IPC data is synthetic.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {pathToFileURL} = require('node:url');
const {setTimeout: wait} = require('node:timers/promises');
const assert = require('node:assert/strict');
const {app,BrowserWindow} = require('electron');
if (!process.env.FEIMO_STUDIO_DESKTOP?.startsWith('FeimoRecord_')) throw Error('isolated desktop required');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'feimo-cursor-ui-'));
app.setPath('userData',temp);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const base=path.join(process.env.FEIMO_PANEL_ASAR || path.join(__dirname,'..'),'renderer/workbar');
function mock() {
  const pet = window.petState = {enabled:true,managed:true,version:'1.8.0',running:true,ready:true};
  const state = window.catState = {enabled:false,running:false,paused:false,error:'',available:true,
    skin:'black',zoom:100,sound:false,compact:false,yarn:true,size:64,offset:16,follow:60,opacity:100,images:[]};
  window.petActions=[];
  window.api=new Proxy({
    desktopPetsState:async()=>pet,
    desktopPetsCommand:async value=>{window.petActions.push(value);return pet;},
    onDesktopPetsChanged:cb=>window.changeMode=cb,
    appEdition:async()=>({coding:true}),calendarView:async()=>({}),usageAggregate:async()=>null,
    agentsSnapshot:async()=>({sessions:[],limits:{},updatedAt:new Date().toISOString()}),
    limitsStatus:async()=>({}),islandState:async()=>({bridge:{requests:[]}}),
    cursorCat:async command=>{
      if(command.action==='set') Object.assign(state,command.patch);
      if(command.action==='import') {
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=40;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#ec7f7f';ctx.beginPath();ctx.arc(20,20,16,0,Math.PI*2);ctx.fill();
        state.images=[{id:'pic',name:'一张很长很长的图片名称.png',thumbnail:canvas.toDataURL()}];
        state.skin='pic';
      }
      if(command.action==='remove'&&command.id==='pic') {state.skin='black';state.images=[];}
      state.running=state.enabled;
      return structuredClone(state);
    },
    onCursorCatChanged:cb=>window.changed=cb
  },{get:(o,k)=>o[k]||(()=>{})});
}
async function run() {
  await app.whenReady();
  const win=new BrowserWindow({show:false,width:1160,height:820,webPreferences:{backgroundThrottling:false}});
  const wc=win.webContents;
  const evaluate=js=>wc.executeJavaScript(js);
  const source=fs.readFileSync(path.join(base,'workbar.html'),'utf8');
  const tags=source.replace(/<script src="([^"]+)"><\/script>/g, (tag,src) =>
    ['lib/ui.js','tabs/cursor-cat.js','tabs/keyboard-cat.js','tabs/desktop-pets.js','tabs/agents.js','tabs/usage.js','../shared/reicon-filled.js','navigation.js','workbar.js'].includes(src) ? tag : ''
  ).replace('<head>', '<head><base href="'+pathToFileURL(base+path.sep).href+'">')
    .replace('<body>','<body><script src="'+pathToFileURL(path.join(temp,'mock.js')).href+'"></script>')
    .replace('</body>','<script src="'+pathToFileURL(path.join(temp,'init.js')).href+'"></script></body>');
  fs.writeFileSync(path.join(temp,'mock.js'),'('+mock.toString()+')()');
  fs.writeFileSync(path.join(temp,'init.js'),"window.switchTab('desktop-pets');");
  fs.writeFileSync(path.join(temp,'index.html'),tags);
  const errors=[];
  wc.on('console-message',event=>{ if(event.level==='error') errors.push(event.message); });
  await wc.loadFile(path.join(temp,'index.html'));
  await wait(350);
  assert.equal(await evaluate('document.querySelectorAll(".cursor-cat").length'),0);
  await evaluate('petState.gameMode=false; changeMode(petState)');
  await wait(80);
  const shot=async (name)=>{
    if(!process.env.FEIMO_CURSOR_PREVIEW)return;
    for(let i=0;i<5;i++){wc.invalidate();await wc.capturePage();await wait(80);}
    fs.writeFileSync(path.join(process.env.FEIMO_CURSOR_PREVIEW,name+'.png'),(await wc.capturePage()).toPNG());
  };
  const query=(selector,expr)=>evaluate('document.querySelector('+JSON.stringify('.cursor-cat '+selector)+').'+expr);
  const click=async selector=>{await query(selector,'click()');await wait(25);};
  const sharedControls=['avoidText','dot','jump'];
  const selectByKey=async(key,skin)=>{
    await evaluate(`{
      const radio=document.querySelector('.cc-choice[aria-checked=true]');
      radio.focus();
      radio.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}));
    }`);
    await wait(35);
    assert.deepEqual(await evaluate(`[catState.skin,document.activeElement.dataset.skin,
      document.querySelector('.cc-choice[aria-checked=true]').dataset.skin,
      document.querySelectorAll('.cc-choice[tabindex="0"]').length]`),[skin,skin,skin,1]);
  };
  const checkLayout=async()=>{
    const overflow=await evaluate(`Array.from(document.querySelectorAll('.cursor-cat,.cc-header,.cc-palette,.cc-breeds,.cc-choice,.cc-zooms,.cc-ranges,.cc-native,.cc-confirm,.cc-interactions,.cc-interaction'))
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)`);
    assert.deepEqual(overflow,[]);
    assert.ok(await evaluate('document.querySelector(".cursor-cat").clientWidth>100'));
  };
  for(const width of [1040,420]) {
    win.setSize(width,820);await wait(180);
    await checkLayout();
    assert.equal(await query('#cursor-options','checkVisibility()'),false);
    await click('.cc-master input');
    await click('.cc-expand');
    assert.equal(await query('.cc-title h3','textContent'),'FeiMo 小猫光标');
    assert.equal(await query('.cc-interactions input','name'),'avoidText');
    assert.equal(await query('input[name=avoidText]','checked'),true);
    assert.equal(await query('#cc-label-avoidText','textContent'),'文字避让');
    assert.match(await query('#cc-hint-avoidText','textContent'),/进入输入框.*打字时自动收起.*停止输入后恢复.*按住左键 0\.6 秒锁定收起.*再次按住 0\.6 秒放出/);
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.cc-choice'),b=>b.dataset.skin)"),['black','tabby','blue','tangerine']);
    assert.equal(await query('[data-skin=black]','getAttribute("aria-checked")'),'true');
    await evaluate("Promise.all([...document.querySelectorAll('.cc-breeds img')].map(img=>img.decode()))");
    assert.ok(await evaluate(`[...document.querySelectorAll('.cc-breeds img')].every(img=>
      img.naturalWidth>0 && img.src.endsWith('/cursor-image/'+img.parentNode.dataset.skin+'.svg') && img.clientWidth>=46)`));
    await selectByKey('ArrowRight','tabby');
    await selectByKey('ArrowRight','blue');
    assert.match(await query('.cc-avatar img','src'),/blue\.svg$/);
    await selectByKey('ArrowLeft','tabby');
    await selectByKey('End','tangerine');
    await selectByKey('ArrowRight','black');
    await selectByKey('ArrowLeft','tangerine');
    await selectByKey('Home','black');
    assert.match(await query('.cc-avatar img','src'),/black\.svg$/);
    await click('[data-skin=tangerine]');
    for (const key of ['compact','sound']) {
      await click('input[name='+key+']');
      assert.equal(await evaluate('catState.'+key),true);
      await click('input[name='+key+']');
    }
    await click("[data-zoom='125']");
    await click('input[name=yarn]');
    assert.deepEqual(await evaluate('[catState.enabled,catState.skin,catState.zoom,catState.yarn]'),[true,'tangerine',125,false]);
    assert.equal(await query('.cc-confirm','checkVisibility()'),false);
    await checkLayout();
    await evaluate('document.querySelector(".cursor-cat").scrollIntoView({block:"center"})');
    await shot('native-'+width);
    assert.match(await query('#cc-hint-dot','textContent'),/Ctrl\+Alt\+Shift\+K/);
    assert.match(await query('#cc-hint-jump','textContent'),/Delete.*Backspace/);
    for(const key of sharedControls) {
      assert.equal(await query('input[name='+key+']','checked'),true);
      assert.equal(await query('input[name='+key+']','checkVisibility()'),true);
      await click('input[name='+key+']');
      assert.equal(await evaluate('catState.'+key),false);
    }
    await click('.cc-import');
    assert.equal(await query('.cc-custom','checkVisibility()'),true);
    assert.equal(await query('.cc-native','checkVisibility()'),false);
    assert.ok(await query('.cc-avatar img','naturalWidth'));
    for(const key of sharedControls) {
      assert.equal(await query('input[name='+key+']','checked'),false);
      assert.equal(await query('input[name='+key+']','checkVisibility()'),true);
      await click('input[name='+key+']');
      assert.equal(await evaluate('catState.'+key),true);
    }
    await evaluate('changed({...catState,error:"无法应用指针主题"})');
    assert.equal(await query('.cc-error','textContent'),'无法应用指针主题');
    await evaluate('changed(catState)');
    assert.equal(await query('.cc-error','checkVisibility()'),false);
    for(const key of ['size','offset','follow','opacity']) {
      await evaluate(`{let el=document.querySelector('.cc-custom input[name=${key}]');el.value='55';el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'));}`);
      assert.equal(await evaluate('catState.'+key),55);
    }
    await evaluate('changed({...catState,paused:true,running:false})');
    assert.match(await query('.cc-state','textContent'),/已暂停/);
    await evaluate('changeMode({...petState,gameMode:true})');
    assert.equal(await evaluate('document.querySelectorAll(".cursor-cat").length'),1);
    await checkLayout();
    await evaluate('document.querySelector(".cursor-cat").scrollIntoView({block:"center"})');
    await shot('custom-'+width);
    await click('.cc-remove');
    await checkLayout();
    await click('.cc-cancel');
    assert.equal(await evaluate('catState.images.length'),1);
    await click('.cc-remove');
    await click('.cc-yes');
    assert.equal(await evaluate('catState.images.length'),0);
    assert.equal(await query('.cc-choice[aria-checked=true]','dataset.skin'),'black');
    assert.equal(await query('.cc-native','checkVisibility()'),true);
    assert.equal(await query('input[name=avoidText]','checked'),true);
    await click('input[name=yarn]');
    await click('.cc-master input');
    await click('.cc-expand');
    await evaluate('changeMode(petState)');
    assert.equal(await evaluate('catState.enabled'),false);
    assert.deepEqual(await evaluate('petActions'),[]);
  }
  win.setSize(1040,820);
  await evaluate('document.documentElement.dataset.theme="dark"');
  await click('.cc-expand');
  await checkLayout();
  await click('[data-skin=blue]');
  await evaluate('document.querySelector(".cursor-cat").scrollIntoView({block:"center"})');
  await shot('dark');
  assert.deepEqual(errors,[]);
  console.log('PASS cursor settings, width 1040 / 420, enable, breed artwork, keyboard navigation, import, avoidText, dot, jump, theme errors, sliders, pause, removal, pet independence');
}
run().then(()=>app.exit(0),error=>{console.error(error);app.exit(1);});
