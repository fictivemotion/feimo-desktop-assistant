'use strict';
// Run on a disposable, non-interactive Windows desktop.
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const {app,BrowserWindow,nativeImage,screen}=require('electron');
if (!process.env.FEIMO_STUDIO_DESKTOP?.startsWith('FeimoRecord_')) throw Error('isolated desktop required');
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'feimo-cursor-')));
process.on('uncaughtException',err=>{console.error(err.stack);app.exit(1);});
setTimeout(()=>{console.error('cursor test timeout');app.exit(1);},42000).unref();
app.disableHardwareAcceleration();
app.on('window-all-closed',()=>{});
const {CursorImage}=require(path.join(process.env.FEIMO_PANEL_ASAR||path.join(__dirname,'..'),'lib/cursor-image.js'));

async function run() {
  await app.whenReady();
  const image=nativeImage.createFromBitmap(Buffer.from([60,120,240,255]),{width:1,height:1}).toDataURL();
  const display=screen.getPrimaryDisplay();
  const pointer={x:display.bounds.x+36,y:display.bounds.y+54};
  const follower=new CursorImage({BrowserWindow, screen:{getCursorScreenPoint:()=>({...pointer}),getDisplayNearestPoint:()=>display}});
  const config={image,size:48, follow:100,offset:18,opacity:72};
  const start=follower.show(config);follower.hide();await start;
  await follower.show(config);
  // This fixture controls its own cursor. Never depend on the live user's
  // foreground editor or keyboard activity, even on an isolated desktop.
  follower.readTyping=()=>false;follower.readText=()=>false;follower.readAlt=()=>false;
  const win=follower.win;
  assert.ok(win.isVisible()&&!win.isFocused()&&!win.isFocusable());
  assert.ok(win.isAlwaysOnTop());
  const koffi=require('koffi');
  const style=koffi.load('user32.dll').func('intptr_t __stdcall GetWindowLongPtrW(uintptr_t, int)');
  const flags=Number(style(win.getNativeWindowHandle().readBigUInt64LE(0),-20));
  assert.ok(flags&0x20,'mouse must pass through the overlay');
  win.webContents.on('console-message',e=>{if(e.level==='error')console.error('renderer:',e.message)});
  const get=s=>win.webContents.executeJavaScript(s);
  await wait(150);
  assert.equal(await get('document.images[0].naturalWidth'),1);
  assert.ok(Math.abs(win.getBounds().x-pointer.x-18)<=1);
  const previous=win.getBounds().x;
  pointer.x+=110;
  await wait(250);
  assert.ok(Math.abs(win.getBounds().x-previous-110)<=1);
  await follower.show({...config,size:128,opacity:50});
  assert.equal(follower.win,win);
  assert.ok(Math.abs(win.getBounds().width-128)<=1);
  follower.readText=()=>false;
  follower.readButtons=()=>1;
  await wait(80);
  assert.ok(await get('document.getAnimations().length>0||matchMedia("(prefers-reduced-motion: reduce)").matches'));
  follower.readButtons=()=>0;await wait(50);
  follower.lastMove=performance.now()-4500;await wait(120);
  assert.equal(await get('document.body.dataset.pose'),'rest');
  assert.ok(follower.timer._idleTimeout>=60);
  follower.readText=()=>true;
  pointer.x+=14;await wait(450);
  assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'0');
  assert.ok(Math.abs(win.getBounds().x+win.getBounds().width/2-pointer.x)<=2);
  assert.ok(Math.abs(win.getBounds().y+win.getBounds().height/2-pointer.y)<=2);
  follower.readButtons=()=>1;await wait(95);follower.readButtons=()=>0;
  follower.readText=()=>false;follower.readEdit=()=>true;follower.readTyping=()=>true;await wait(600);
  assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'0');
  follower.readText=()=>true;follower.readButtons=()=>1;await wait(95);follower.readButtons=()=>0;
  follower.readTyping=()=>false;
  await wait(380);assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'0');
  follower.readText=()=>false;
  await wait(760);assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'1');
  assert.equal(follower.hop.since,-Infinity);
  await follower.show({...config,avoidText:false});
  follower.readButtons=()=>1;await wait(410);
  assert.equal(follower.folded,false);
  await follower.show({...config, image:null, skin:'sheep', size:96, yarn:true, compact:true, avoidText:true});
  follower.readTyping=()=>false;
  follower.readButtons=()=>0;follower.readText=()=>false;follower.readEdit=()=>false;
  follower.readMenu=()=>true;
  await wait(130);
  assert.equal(await get('document.body.dataset.coat'),'sheep');
  assert.equal(await get('document.body.dataset.compact'),'yes');
  assert.equal(await get('document.images[0].hidden'),true);
  assert.equal(await get("getComputedStyle(document.querySelector('canvas')).display"),'block');
  const pixels=()=>get('(()=>{const c=document.querySelector("canvas");return c.getContext("2d").getImageData(0,0,c.width,c.height).data.filter((v,i)=>i%4===3&&v>150).length})()');
  assert.ok(await pixels()>700,'real canvas must contain the sheep');
  // Exercise the same sandbox, CSP, PNG decoders and canvas as the real overlay.
  async function assertZodiac(name) {
    for(let i=0;i<60;i++){
      if(await get('document.querySelector("canvas").dataset.ready')===name)break;
      await wait(25);
    }
    assert.equal(await get('document.querySelector("canvas").dataset.ready'),name);
    assert.equal(await get('document.querySelector("canvas").dataset.missing'),undefined);
    const stats=await get(`(async()=>{
      const skin=document.body.dataset.coat;
      const images={},canvas=document.createElement('canvas'),side=216;
      canvas.width=canvas.height=side;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.setTransform(side/512,0,0,side/512,0,0);
      const actor=new ZodiacMotion(skin);
      await Promise.all(ZodiacMotion.events.map(async key=>{
        const img=images[key]=new Image();
        img.src='zodiac/'+skin+'/'+key+'.png';await img.decode();
      }));
      const times=[],empty=[],clipped=[],views=[];
      const headings=[0,8,16];
      const draw=ctx.drawImage.bind(ctx);
      let expected=null,seen=false;
      ctx.drawImage=(source,...args)=>{
        if(expected && source===expected)seen=true;
        return draw(source,...args);
      };
      for(const key of ZodiacMotion.events){
        const moving=['move','drag','dash'].includes(key);
        if(moving){
          // Decode three real headings per gait. The remaining slots share the
          // same references; never pre-decode all 72 full atlases in this test.
          const bank=images[key+'Atlas']=new Array(24);
          for(const view of headings){
            const img=new Image();
            img.src='views/'+skin+'-'+key+'-'+String(view).padStart(2,'0')+'.webp';
            await img.decode();
            if(img.naturalWidth!==3072||img.naturalHeight!==3072)throw Error('Invalid view '+img.src);
            bank.fill(img,view,view+8);
          }
          actor.play(key,0,true);
          const sample=actor.sample(315);
          for(const view of headings){
            expected=bank[view];seen=false;
            ctx.clearRect(0,0,512,512);
            ZodiacArt.draw(ctx,skin,{...sample,view,mix:1,previous:null},images);
            const pixels=ctx.getImageData(0,0,side,side).data;
            let ink=0;
            for(let i=3;i<pixels.length;i+=4)if(pixels[i]>=96)ink++;
            if(!seen||ink<side*side*.06)throw Error('Missing visible direction '+key+' '+view);
            views.push(key+'-'+view);
          }
          expected=null;
        }
        const duration=actor.play(key,0);
        for(let t=0;t<=duration;t+=1000/60){
          const s=actor.sample(t);
          const a=performance.now();
          ctx.clearRect(0,0,512,512);
          ZodiacArt.draw(ctx,skin,s,images);
          times.push(performance.now()-a);
          if(t<60||t%100>17) continue;
          const rgba=ctx.getImageData(0,0,side,side).data;
          let ink=0,border=0;
          for(let i=0;i<side*side;i++){
            if(rgba[i*4+3]<96)continue;
            ink++;
            if(i<side||i>=side*(side-1)||i%side===0||i%side===side-1)border++;
          }
          if(ink<side*side*(moving ? .06 : .14))empty.push(key);
          if(border>1)clipped.push(key);
        }
        if(moving)images[key+'Atlas']=null;
      }
      times.sort((a,b)=>a-b);
      return {skin,count:Object.keys(images).length,views,samples:times.length,
        p95:times[Math.floor(times.length*.95)],empty,clipped};
    })()`);
    assert.equal(stats.count,21);
    assert.deepEqual(stats.views,['move','dash','drag'].flatMap(key=>[0,8,16].map(i=>key+'-'+i)));
    assert.deepEqual(stats.empty,[]);
    assert.deepEqual(stats.clipped,[]);
    console.log('Zodiac canvas at 216 px',JSON.stringify(stats));
  }
  await assertZodiac('sheep');
  if(!await get('matchMedia("(prefers-reduced-motion: reduce)").matches')){
    assert.equal(follower.receipt('copy'),true);
    await wait(85);
    assert.equal(await get('document.querySelector("canvas").dataset.action'),'copy');
    await wait(210);
    follower.readButtons=()=>1;await wait(75);
    follower.readButtons=()=>0;await wait(85);
    assert.equal(await get('document.querySelector("canvas").dataset.action'),'click');
    follower.readButtons=()=>1;await wait(60);
    follower.readButtons=()=>0;await wait(90);
    assert.equal(await get('document.querySelector("canvas").dataset.action'),'double');
    await wait(280);
  }
  follower.readMenu=()=>false;
  await follower.show({...config,image:null,skin:'horse',size:96,yarn:true});
  await assertZodiac('horse');
  await wait(150);
  assert.ok(await pixels()>700,'horse overlay must render in the same window');
  await assert.rejects(follower.show({...config,image:null,skin:'dragon'}),/皮肤/);
  await wait(135);
  assert.equal(await get('document.body.dataset.coat'),'horse');
  assert.ok(await pixels()>700,'an unavailable skin cannot replace the active horse');
  pointer.x+=184;pointer.y+=95;await wait(190);
  assert.equal(await get("document.body.dataset.compact"),'no');
  await follower.show({...config,image:null,skin:'sheep',size:72,yarn:false});
  await wait(120);
  assert.equal(await get("document.body.dataset.coat"),'sheep');
  assert.ok(await pixels()>700);
  for(const [dx,dy] of [[0,-3],[3,0],[0,3],[-3,0]]){
    for(let i=0;i<12;i++){
      pointer.x+=dx;pointer.y+=dy;await wait(16);
    }
    const p=follower.position;
    assert.ok(dx*p.ux+dy*p.uy>2.8,'each turn must follow pointer displacement');
  }
  follower.readText=()=>true;await wait(410);
  assert.equal(follower.lastFold,1);
  follower.readButtons=()=>1;await wait(680);
  pointer.x+=28;await wait(100);
  assert.equal(await get("document.body.dataset.dragging"),'yes');
  assert.equal(follower.lastFold,0);
  assert.ok(await pixels()>700);
  follower.readButtons=()=>0;await wait(270);
  assert.equal(follower.lastFold,1);
  follower.readText=()=>false;
  follower.readButtons=()=>1;await wait(70);follower.readButtons=()=>0;await wait(310);
  await follower.show({...config,image:null,skin:'sheep',size:72,yarn:false});
  await wait(100);
  assert.equal(await get('document.body.dataset.coat'),'sheep');
  assert.equal(await get("document.body.dataset.yarn"),'off');
  assert.equal(await get('document.body.dataset.compact'),'no');
  // The primary button stays available for play, even beyond the old lock delay.
  follower.readButtons=()=>1;await wait(950);
  assert.equal(follower.avoid.manual,false);
  assert.equal(follower.folded,false);
  assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'1');
  follower.readButtons=()=>0;await wait(120);
  // The clipboard owns the middle button. Only an Alt + primary hold folds.
  follower.readButtons=()=>4;await wait(720);follower.readButtons=()=>0;await wait(110);
  assert.equal(follower.avoid.manual,false);
  const pressManual=()=>{follower.readAlt=()=>true;follower.readButtons=()=>1;};
  const releaseManual=()=>{follower.readButtons=()=>0;follower.readAlt=()=>false;};
  pressManual();await wait(410);assert.equal(follower.avoid.manual,false);await wait(540);
  assert.equal(follower.avoid.manual,true);
  assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'0');
  releaseManual();await wait(120);
  follower.readButtons=()=>1;await wait(200);follower.readButtons=()=>0;await wait(110);
  assert.equal(follower.avoid.manual,true);
  assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'0');
  follower.readButtons=()=>1;await wait(1050);
  assert.equal(follower.avoid.manual,false);
  assert.equal(follower.lastButtons&1,0);
  assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'1');
  releaseManual();await wait(150);
  pressManual();await wait(955);releaseManual();await wait(120);
  follower.readText=()=>true;pressManual();await wait(965);assert.equal(follower.avoid.manual,false);
  releaseManual();await wait(380);
  assert.equal(await get('getComputedStyle(document.documentElement).opacity'),'1');
  assert.equal(follower.win,win);
  follower.readText=()=>false;pressManual();await wait(980);
  releaseManual();await wait(100);assert.equal(follower.avoid.manual,true);
  follower.hide(true);follower.hide(true);
  await follower.show({...config,image:null,skin:'sheep',size:72,avoidText:true});
  follower.readText=()=>false;follower.readTyping=()=>false;
  assert.equal(follower.lastFold,1);
  assert.equal(follower.avoid.manual,true);
  pressManual();await wait(960);releaseManual();await wait(100);
  assert.equal(follower.avoid.manual,false);
  follower.hide();follower.hide();
  assert.ok(win.isDestroyed());assert.equal(follower.timer,null);
  await follower.show({...config,size:24});
  assert.notEqual(follower.win,win);follower.hide();
  console.log('PASS cursor image lifecycle, native pass-through, position, gesture, idle throttle, 24/48/128 DIP');
}
run().then(()=>app.exit(0),err=>{console.error(err.stack);app.exit(1)});
