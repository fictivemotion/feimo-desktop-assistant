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
    skin:'shiba',zodiac:{state:'unused',sizes:{dragon:111}},zoom:100,sound:false,compact:false,yarn:true,dot:true,pointerStyle:'black',size:64,offset:16,follow:60,opacity:100,images:[]};
  window.petActions=[];
  window.api=new Proxy({
    desktopPetsState:async()=>pet,
    desktopPetsCommand:async value=>{window.petActions.push(value);return pet;},
    onDesktopPetsChanged:cb=>window.changeMode=cb,
    appEdition:async()=>({coding:true}),calendarView:async()=>({}),usageAggregate:async()=>null,
    agentsSnapshot:async()=>({sessions:[],limits:{},updatedAt:new Date().toISOString()}),
    limitsStatus:async()=>({}),islandState:async()=>({bridge:{requests:[]}}),
    cursorCat:async command=>{
      if(command.action==='zodiac'){
        if(command.verb==='qr')return document.createElement('canvas').toDataURL();
        if(['use','trial','activate'].includes(command.verb)){
          state.zodiac.state=command.verb==='trial'?'trial':'active';
          state.zodiac.remaining=60;state.skin=command.skin;window.changed(structuredClone(state));
        }
      }
      if(command.action==='set') Object.assign(state,command.patch);
      if(command.action==='import') {
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=40;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#ec7f7f';ctx.beginPath();ctx.arc(20,20,16,0,Math.PI*2);ctx.fill();
        state.images=[{id:'pic',name:'一张很长很长的图片名称.png',thumbnail:canvas.toDataURL()}];
        state.skin='pic';
      }
      if(command.action==='remove'&&command.id==='pic') {state.skin='shiba';state.images=[];state.zodiac.state='unused';}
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
    ['lib/ui.js','tabs/zodiac-access.js','tabs/cursor-cat.js','tabs/keyboard-cat.js','tabs/desktop-pets.js','tabs/agents.js','tabs/usage.js','../shared/reicon-filled.js','navigation.js','workbar.js'].includes(src) ? tag : ''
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
  const selectByKey=async(key,value,field='skin')=>{
    const selector=field==='skin'?'.cc-choice':'.cc-pointer-option';
    await evaluate(`{
      const radio=document.querySelector('${selector}[aria-checked=true]');
      radio.focus();
      radio.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}));
    }`);
    await wait(35);
    assert.deepEqual(await evaluate(`[catState.${field},document.activeElement.dataset.${field},
      document.querySelector('${selector}[aria-checked=true]').dataset.${field},
      document.querySelectorAll('${selector}[tabindex="0"]').length]`),[value,value,value,1]);
  };
  const checkLayout=async()=>{
    const overflow=await evaluate(`Array.from(document.querySelectorAll('.cursor-cat,.cc-header,.cc-palette,.cc-breeds,.cc-choice,.zm-grid,.z-models,.zm-head,.zm-key,.cc-size,.cc-zooms,.cc-zoom,.cc-ranges,.cc-native,.cc-confirm,.cc-interactions,.cc-interaction,.cc-checks,.cc-pointer,.cc-pointers,.cc-pointer-option'))
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)`);
    assert.deepEqual(overflow,[]);
    assert.ok(await evaluate('document.querySelector(".cursor-cat").clientWidth>100'));
    assert.ok(await evaluate(`[...document.querySelectorAll('.cc-breeds .cc-choice')].every(b=>{
      const r=b.getBoundingClientRect(),title=b.querySelector('.cc-name'),picture=b.querySelector('img');
      const note=b.querySelector('.cc-release');
      const label=title.getBoundingClientRect(),img=picture.getBoundingClientRect();
      return b.checkVisibility() && title.scrollWidth<=title.clientWidth+1 &&
        note.scrollWidth<=note.clientWidth+1 && note.clientHeight<=21 &&
        label.left>=r.left && label.right<=r.right && img.left>=r.left && img.right<=r.right &&
        (img.right<=label.left+1 || img.bottom<=label.top+1);
    })`),'Each animal needs an unobstructed caption');
  };
  for(const width of [1040,740,420,320]) {
    win.setSize(width,820);await wait(180);
    await checkLayout();
    assert.equal(await query('#cursor-options','checkVisibility()'),true);
    assert.equal(await query('.cc-master input','checked'),false);
    assert.equal(await query('[data-model=zodiac-sheep]','checkVisibility()'),true);
    assert.equal(await query('[data-model=zodiac-horse]','checkVisibility()'),true);
    await click('.cc-expand');
    assert.equal(await query('#cursor-options','checkVisibility()'),false);
    await click('.cc-master input');
    await click('.cc-expand');
    assert.equal(await query('.cc-title h3','textContent'),'个性光标');
    assert.equal(await query('.cc-interactions input','name'),'dot');
    assert.equal(await query('input[name=avoidText]','checked'),true);
    assert.equal(await query('#cc-label-avoidText','textContent'),'文字避让');
    assert.match(await query('#cc-hint-avoidText','textContent'),/进入输入框.*打字.*拖选文字.*停止输入后恢复.*按住 Alt \+ 左键并保持静止 0\.6 秒可锁定收起.*只需原地长按左键 0\.6 秒/);
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.cc-choice'),b=>b.dataset.skin)"),['shiba','tianyuan','shepherd','collie']);
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.cc-breeds .cc-name'),b=>b.textContent)"),['栗子','阿黄','黑麦','墨点']);
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.cc-breeds .cc-release'),b=>b.textContent)"),['柴犬','中华田园犬','德国牧羊犬','边境牧羊犬']);
    assert.equal(await evaluate('document.querySelectorAll(".zm-grid button").length'),12);
    assert.equal(await query('.cc-state','textContent'),'跟随中 · 栗子');
    assert.equal(await query('.zm-state','textContent'),'可试用 1 分钟');
    await evaluate('document.querySelector(".z-models").scrollIntoView({block:"center"})');
    await shot('models-'+width);
    await evaluate("catState.zodiac.state='expired';window.changed(structuredClone(catState))");
    assert.equal(await query('.zm-state','textContent'),'试用已结束');
    await click('[data-pointer-style=tumbleweed]');
    assert.deepEqual(await evaluate('[catState.skin,catState.pointerStyle,catState.zodiac.state]'),['shiba','tumbleweed','expired']);
    assert.equal(await query('.cc-state','textContent'),'跟随中 · 栗子');
    await selectByKey('ArrowRight','black','pointerStyle');
    assert.equal(await query('.zm-use','hidden'),true);
    assert.match(await query('.zm-name','textContent'),/激活后可用/);
    assert.equal(await query('.zm-size','textContent'),'');
    await evaluate("catState.zodiac.state='unknown';window.changed(structuredClone(catState))");
    assert.equal(await query('.zm-state','textContent'),'联网验证试用资格');
    await evaluate("catState.zodiac.state='unused';catState.zodiac.phase='checking';window.changed(structuredClone(catState))");
    assert.equal(await query('.zm-key button','disabled'),true);
    await evaluate("catState.zodiac.phase='';window.changed(structuredClone(catState))");
    assert.equal(await query('.zm-key button','disabled'),false);
    await click('.zm-group');
    assert.equal(await query('.zm-dialog','open'),true);
    await click('.zm-close');
    await click('[data-model=zodiac-sheep]');
    assert.equal(await evaluate('catState.skin'),'shiba');
    await click('.zm-use');
    assert.equal(await evaluate('catState.skin'),'zodiac-sheep');
    assert.match(await query('.zm-state','textContent'),/60 秒/);
    await evaluate("document.querySelector('.zm-key input').value='FM-TEST-00000'");
    await click('.zm-key button');
    assert.equal(await query('.zm-state','textContent'),'整套已激活');
    assert.equal(await query('.zm-key','hidden'),true);
    await click('[data-skin=shiba]');
    assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.cc-zoom'),b=>b.textContent)"),
      ['75%','100%','125%','150%','200%','250%']);
    assert.equal(await query('.cc-zoom[aria-pressed=true]','dataset.zoom'),'100');
    assert.ok(await evaluate(`[...document.querySelectorAll('.cc-zoom')].every(b=>
      b.checkVisibility() && b.clientHeight>=28 && b.clientWidth>=38)`));
    assert.equal(await query('#cc-label-jump','textContent'),'删除后轻跳');
    assert.equal(await query('#cc-label-dot','textContent'),'球形指针');
    assert.match(await query('#cc-hint-dot','textContent'),/文字.*链接.*忙碌.*16 种场景/);
    assert.match(await query('.cc-checks','textContent'),/系统菜单内缩小/);
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.cc-pointers [role=radio]'),b=>
      [b.dataset.pointerStyle,b.querySelector('span').textContent,b.getAttribute('aria-checked'),
        b.querySelector('.cc-ball').getBoundingClientRect().width>=20])`),
      [['black','黑球','true',true],['cuju','蹴鞠球','false',true],['pearl','白玉云纹珠','false',true],['tumbleweed','风滚草','false',true]]);
    const pearl='[data-pointer-style=pearl]';
    await query(pearl+' img.cc-ball','decode()');
    assert.match(await query(pearl+' img','src'),/\/cursor-image\/white-jade\.png$/);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('[data-pointer-style=pearl] img')].map(i=>[i.naturalWidth,i.naturalHeight])`),[[256,256]]);
    const grass='[data-pointer-style=tumbleweed]';
    await query(grass+' img.cc-ball','decode()');
    assert.match(await query(grass+' img','src'),/\/cursor-image\/tumbleweed\/portrait\.png$/);
    assert.ok(await query(grass+' img','naturalWidth>=64'));
    assert.equal(await query(grass+' .cc-pointer-name','innerText'),'风滚草');
    assert.equal(await query('.cc-pointers','getBoundingClientRect().width<400'),
      await evaluate("document.querySelector('[data-pointer-style=pearl]').offsetTop>document.querySelector('[data-pointer-style=black]').offsetTop"));
    assert.equal(await query(pearl,'getAttribute("aria-label")'),'白玉云纹珠');
    const narrow=await query('.cc-pointers','getBoundingClientRect().width<320');
    assert.equal(await query(pearl+' .cc-pointer-name','innerText'),narrow?'白玉珠':'白玉云纹珠');
    assert.match(await query('.cc-checks','textContent'),/闲时逗球/);
    assert.equal(await query('input[name=yarn]','getAttribute("aria-describedby")'),'cc-hint-yarn');
    assert.match(await query('#cc-hint-yarn','textContent'),/直接拨动指针球/);
    assert.equal(await query('#cc-hint-yarn','checkVisibility()'),true);
    assert.equal(await query('input[name=yarn]','disabled'),false);
    assert.equal(await query('input[name=yarn]','checked'),true);
    await evaluate("Promise.all([...document.querySelectorAll('.cc-breeds img')].map(img=>img.decode()))");
    await evaluate('document.querySelector(".cursor-cat").scrollIntoView({block:"start"})');
    await shot('sheep-black-'+width);
    assert.ok(await evaluate(`[...document.querySelectorAll('.cc-puppies img')].every(img=>
      img.naturalWidth===1536 && img.naturalHeight===1536 && img.clientWidth>=46 &&
      img.src.endsWith('/cursor-image/puppies/'+img.parentNode.dataset.skin+'.png'))`));
    await selectByKey('Home','shiba');
    assert.equal(await query('.cc-state','textContent'),'跟随中 · 栗子');
    assert.equal(await query('#cc-label-jump','textContent'),'删除后轻跳');
    assert.match(await query('#cc-hint-jump','textContent'),/剪贴板.*笔记.*配色/);
    assert.match(await query('#cc-hint-avoidText','textContent'),/输入框.*打字.*拖选文字.*屏幕边缘.*Alt/);
    assert.match(await query('#cc-hint-yarn','textContent'),/左击顶球.*右击歪头.*作揖.*中键扑球.*滚轮翻滚.*骨头/);
    await evaluate('document.querySelector(".cursor-cat").scrollIntoView({block:"start"})');
    await shot('shiba-black-'+width);
    for(const next of ['tianyuan','shepherd','collie','shiba']){
      await selectByKey('ArrowRight',next);
      assert.equal(await query('.cc-avatar img','src'),await query('[data-skin='+next+'] img','src'));
      assert.deepEqual(await evaluate('[catState.enabled,catState.pointerStyle,catState.zoom]'),[true,'black',100]);
    }
    await click("[data-zoom='200']");
    assert.equal(await evaluate('catState.zoom'),200);
    assert.equal(await query('.cc-zoom[aria-pressed=true]','dataset.zoom'),'200');
    await click('[data-pointer-style=pearl]');
    await click('input[name=yarn]');
    assert.deepEqual(await evaluate('[catState.pointerStyle,catState.dot,catState.yarn]'),['pearl',true,false]);
    await click('input[name=yarn]');
    assert.deepEqual(await evaluate('[catState.pointerStyle,catState.dot,catState.yarn]'),['pearl',true,true]);
    await evaluate('changed({...catState,pointerStyle:undefined})');
    assert.equal(await query('.cc-pointer-option[aria-checked=true]','dataset.pointerStyle'),'black');
    await evaluate('changed(catState)');
    await selectByKey('ArrowLeft','cuju','pointerStyle');
    await selectByKey('Home','black','pointerStyle');
    await selectByKey('ArrowRight','cuju','pointerStyle');
    await selectByKey('ArrowRight','pearl','pointerStyle');
    await selectByKey('ArrowRight','tumbleweed','pointerStyle');
    await evaluate('document.querySelector(".cc-pointers").scrollIntoView({block:"center"})');
    await shot('tumbleweed-'+width);
    assert.deepEqual(await evaluate('[catState.skin,catState.dot,catState.zoom]'),['shiba',true,200]);
    assert.ok(await evaluate("[...document.querySelectorAll('.zm-grid img')].every(img=>img.naturalWidth===240&&img.naturalHeight===240)"));
    await click('[data-model=zodiac-horse]');
    assert.equal(await query('.cc-state','textContent'),'跟随中 · 举步马');
    assert.equal(await query('.cc-pointer-option[aria-checked=true]','dataset.pointerStyle'),'tumbleweed');
    await selectByKey('ArrowLeft','pearl','pointerStyle');
    assert.equal(await query('.cc-avatar img','src'),await query('[data-model=zodiac-horse] img','src'));
    await click('[data-skin=shiba]');
    await selectByKey('End','collie');
    assert.equal(await evaluate('catState.pointerStyle'),'pearl');
    assert.equal(await query('.cc-zoom[aria-pressed=true]','dataset.zoom'),'200');
    for (const key of ['compact','sound']) {
      await click('input[name='+key+']');
      assert.equal(await evaluate('catState.'+key),true);
      await click('input[name='+key+']');
    }
    await click("[data-zoom='125']");
    assert.equal(await evaluate('catState.zoom'),125);
    await click("[data-zoom='250']");
    assert.equal(await query('.cc-zoom[aria-pressed=true]','dataset.zoom'),'250');
    await click('input[name=dot]');
    assert.equal(await query('input[name=yarn]','disabled'),false);
    assert.equal(await query('input[name=yarn]','checked'),true);
    assert.match(await query('#cc-hint-yarn','textContent'),/玩具球/);
    await click('input[name=yarn]');
    await click('[data-pointer-style=cuju]');
    assert.deepEqual(await evaluate('[catState.pointerStyle,catState.dot,catState.yarn]'),['cuju',false,false]);
    await click('input[name=dot]');
    assert.deepEqual(await evaluate('[catState.enabled,catState.skin,catState.zoom,catState.yarn]'),[true,'collie',250,false]);
    assert.equal(await query('.cc-confirm','checkVisibility()'),false);
    await checkLayout();
    await evaluate('document.querySelector(".cursor-cat").scrollIntoView({block:"center"})');
    await shot('native-'+width);
    assert.match(await query('#cc-hint-dot','textContent'),/Ctrl\+Alt\+Shift\+K/);
    assert.match(await query('#cc-hint-jump','textContent'),/剪贴板.*笔记.*配色/);
    for(const key of sharedControls) {
      assert.equal(await query('input[name='+key+']','checked'),true);
      assert.equal(await query('input[name='+key+']','checkVisibility()'),true);
      await click('input[name='+key+']');
      assert.equal(await evaluate('catState.'+key),false);
    }
    await click('.cc-import');
    assert.equal(await query('.cc-pointers','checkVisibility()'),true);
    await selectByKey('End','tumbleweed','pointerStyle');
    assert.equal(await evaluate('catState.skin'),'pic');
    assert.equal(await evaluate('catState.dot'),false);
    assert.equal(await query('.cc-custom','checkVisibility()'),true);
    assert.equal(await query('.cc-native','checkVisibility()'),false);
    await query('.cc-avatar img','decode()');
    assert.equal(await query('.cc-avatar img','naturalWidth'),40);
    assert.equal(await query('.cc-avatar img','src'),await evaluate('catState.images[0].thumbnail'));
    await selectByKey('ArrowLeft','collie');
    await selectByKey('ArrowRight','pic');
    await selectByKey('Home','shiba');
    await selectByKey('End','pic');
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
    assert.equal(await query('.cc-choice[aria-checked=true]','dataset.skin'),'shiba');
    assert.equal(await query('.cc-native','checkVisibility()'),true);
    assert.equal(await query('.cc-zoom[aria-pressed=true]','dataset.zoom'),'250');
    await click("[data-zoom='100']");
    assert.equal(await query('input[name=avoidText]','checked'),true);
    await click('input[name=dot]');
    assert.equal(await query('input[name=yarn]','checked'),false);
    await click('input[name=yarn]');
    await selectByKey('Home','black','pointerStyle');
    await click('input[name=dot]');
    await click('.cc-master input');
    await evaluate('changeMode(petState)');
    assert.equal(await evaluate('catState.enabled'),false);
    assert.deepEqual(await evaluate('petActions'),[]);
  }
  await evaluate('document.documentElement.dataset.theme="dark"');
  for (const width of [1040,740,420,320]) {
    win.setSize(width,820);await wait(180);
    const skin=({1040:'shiba',740:'tianyuan',420:'shepherd',320:'collie'})[width];
    await click('[data-skin='+skin+']');
    const zoom=width>=740?250:200;
    await click("[data-zoom='"+zoom+"']");
    assert.equal(await query('.cc-zoom[aria-pressed=true]','dataset.zoom'),String(zoom));
    await click(width===1040?'[data-pointer-style=pearl]':'[data-pointer-style=cuju]');
    await checkLayout();
    assert.equal(await query('.cc-choice[aria-checked=true]','dataset.skin'),skin);
    assert.equal(await query('.cc-master input','checked'),false);
    assert.equal(await query('.cc-avatar img','src'),await query('[data-skin='+skin+'] img','src'));
    assert.equal(await query('.cc-pointer-option[aria-checked=true]','dataset.pointerStyle'),width===1040?'pearl':'cuju');
    await evaluate('document.querySelector(".cursor-cat").scrollIntoView({block:"start"})');
    await shot('dark-'+width);
    await click('[data-pointer-style=tumbleweed]');
    assert.equal(await query('.cc-choice[aria-checked=true]','dataset.skin'),skin);
    assert.equal(await query('.cc-pointer-option[aria-checked=true]','dataset.pointerStyle'),'tumbleweed');
    await evaluate('document.querySelector(".cc-pointers").scrollIntoView({block:"center"})');
    await checkLayout();
    await shot('dark-tumbleweed-'+width);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS cursor settings 1040/740/420/320, light/dark, puppies/sheep/horse, keyboard navigation, import, avoidText, dot, black/cuju/pearl/tumbleweed, play preference, jump, theme errors, sliders, pause, removal, pet independence');
}
run().then(()=>app.exit(0),error=>{console.error(error);app.exit(1);});
