'use strict';
// Only an offscreen, empty-profile Electron session is used here. The test
// fixture simulates already authorized local access, without a live server.
const {app,BrowserWindow,protocol}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const base=path.resolve(process.env.FEIMO_OVERLAY_ROOT||path.join(__dirname,'..'));
const overlay=process.env.FEIMO_ATLAS_OVERLAY||'cursor-image';
const A=require(path.join(base,'renderer',overlay,'atlas'));
const art=process.env.FEIMO_ATLAS_TEST_DIR;
if(!art||!path.isAbsolute(art))throw new Error('Set FEIMO_ATLAS_TEST_DIR to the local WebP pack root');
const ids=process.env.FEIMO_ATLAS_TEST_IDS?.split(',')||A.ids;
for(const id of ids)assert.ok(A.ids.includes(id));
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'feimo-atlas-'));
app.setPath('userData',profile);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
protocol.registerSchemesAsPrivileged([{
  scheme:'feimo-zodiac',
  privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}
}]);
let win,errors=[],requests=0,deny=false;
const deadline=setTimeout(()=>app.exit(2),240000);
async function go(){
  await app.whenReady();
  protocol.handle('feimo-zodiac',async req=>{
    const u=new URL(req.url);
    assert.equal(u.host,'atlas');
    const [,id,key,file]=u.pathname.split('/');
    assert.equal(req.url,A.url(id,key,Number(file.slice(1,3))));
    const headers={'Access-Control-Allow-Origin':'*','Content-Type':'image/webp','Cache-Control':'no-store'};
    if(deny)return new Response(null,{status:403,headers});
    requests++;
    try{
      const buffer=await fs.promises.readFile(path.join(art,id,key,file));
      return new Response(buffer,{headers});
    }catch{errors.push('missing '+req.url);return new Response(null,{status:404,headers});}
  });
  win=new BrowserWindow({width:140,height:140,show:false,frame:false,transparent:true,
    webPreferences:{preload:path.join(base,'preload','cursor-image.js'),offscreen:true,
      sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});
  const wc=win.webContents;
  wc.on('console-message',e=>{if(e.level==='error'&&!deny)errors.push(e.message);});
  const run=source=>wc.executeJavaScript(source);
  const send=(k,...data)=>wc.send('cursor-image:'+k,...data);
  const pose=data=>send('pose',{pose:'still',size:140,buttons:0,bearing:Math.PI/2,compact:false,...data});
  const until=async(expr,ms=3200)=>{
    const start=performance.now();
    while(performance.now()-start<ms){
      if(await run(expr))return;
      await wait(8);
    }
    throw Error('Timeout '+expr+' '+JSON.stringify(await run('({...document.querySelector("canvas").dataset})'))+' '+errors);
  };
  await win.loadFile(path.join(base,'renderer',overlay,'index.html'));
  await run('window.cv=document.querySelector("canvas");window.ds=cv.dataset;true');
  for(const coat of ['horse','sheep']){
    send('skin',{coat,yarn:true});await wait(45);
    assert.equal(await run('cv.hidden&&!ds.ready'),true);
  }
  assert.equal(requests,0);
  let total=0,decoded=0;
  for(const id of ids){
    const name='zodiac-'+id;
    send('skin',{coat:name,yarn:true,toy:false});pose({});
    await until('ds.ready==="'+name+'" && ds.view==="6"');
    const info=await run(`(()=>{
      const g=cv.getContext('2d'),rgba=g.getImageData(0,0,cv.width,cv.height).data;
      let n=0;for(let p=3;p<rgba.length;p+=4)if(rgba[p]>48)n++;
      return {visible:n,size:cv.width,hidden:cv.hidden};
    })()`);
    assert.ok(!info.hidden&&info.visible>100&&info.visible<info.size*info.size*.9,JSON.stringify(info));
    const results=await run(`(async()=>{
      const id=${JSON.stringify(id)},a=FeimoAtlas,c=FeimoAtlasCache,signal=new AbortController().signal;
      let bytes=0,full=0,tileCount=0,elapsed=0;
      for(let i=0;i<a.keys.length;i++){
        const key=a.keys[i],view=(i+${A.ids.indexOf(id)})%24,spec=a.actions[key],start=performance.now();
        const raw=await createImageBitmap(await (await fetch(a.url(id,key,view))).blob());
        const before=new OffscreenCanvas(256,256),g=before.getContext('2d',{willReadFrequently:true});
        const f=8+Math.floor(spec.framesMain/2),x=f%8,y=Math.floor(f/8);
        g.drawImage(raw,x*256,y*256,256,256,0,0,256,256);
        const original=g.getImageData(0,0,256,256).data;
        full+=raw.width*raw.height*4;
        const packed=c.pack(raw,id,key,view),{image,w,h}=packed;
        elapsed+=performance.now()-start;
        bytes+=image.width*image.height*4;
        g.clearRect(0,0,256,256);
        g.drawImage(image,x*w,y*h,w,h,packed.x,packed.y,w,h);
        const restored=g.getImageData(0,0,256,256).data;
        let changed=0,opaque=0;
        for(let i=3;i<original.length;i+=4){
          if(original[i]>0)opaque++;
          if(original[i]!==restored[i])changed++;
          if(original[i]===255&&(original[i-3]!==restored[i-3]||original[i-2]!==restored[i-2]||original[i-1]!==restored[i-1]))changed++;
        }
        if(changed||!opaque)throw Error(id+' '+key+' '+view+' changed '+changed+' pixels');
        image.close();tileCount++;
      }
      return {bytes,full,tileCount,ms:elapsed};
    })()`);
    total+=results.tileCount;decoded+=results.bytes;
    assert.equal(results.tileCount,24);
    assert.ok(results.bytes<results.full*.7);
    console.log(id,results.tileCount,'poses',info.visible,'visible',Math.round(results.bytes/results.full*100)+'% bytes',Math.round(results.ms/24)+'ms/sheet');
  }
  pose({buttons:1});await until("ds.clip==='left'");
  pose({buttons:0,doubleClick:true});await until("ds.clip==='both'");
  pose({buttons:1,dragging:true,dx:-5});await wait(190);await until("ds.clip==='stretch'");
  pose({buttons:0});await until("ds.clip==='drop'");
  send('receipt','copy');await until("ds.clip==='copy'");
  send('wheel',1);await until("ds.clip==='roll'");
  send('fold',1,true);await wait(40);send('fold',0,false);pose({});
  await until("ds.clip==='idle'");
  send('skin',{coat:'shiba',yarn:true,toy:false});
  pose({puppy:{x:80,y:60,left:0,top:0,side:140,size:55,width:1920,height:1080,id:0,scaleFactor:1}});
  await until("ds.ready==='shiba'");
  deny=true;send('skin',{coat:'zodiac-dragon',yarn:true,toy:false});pose({});
  await until('cv.hidden&&!ds.ready');
  assert.deepEqual(errors,[]);
  console.log('PASS',total,'poses, real WebP, lossless transparent cropping, IPC, fold, dog switch, denied lease',requests,decoded);
}
go().then(()=>{clearTimeout(deadline);app.exit(0);},err=>{console.error(err.stack,errors);app.exit(1);});
