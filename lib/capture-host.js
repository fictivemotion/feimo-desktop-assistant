'use strict';
const path=require('node:path'),fs=require('node:fs');
const {imageBuffer}=require('./capture-vision'),{writeImageVerified,writeTextVerified}=require('./clipboard');
const tableExport=()=>require('./capture-export');
class CaptureHost{
 constructor({electron,dir,settings,vision,toolbox,changed,overlays,idleMs=90000,onResult=()=>{},onStatus=()=>{},onActive=()=>{},warmText}){Object.assign(this,{warmText,electron,dir,settings,vision,toolbox,changed,overlays,onResult,onStatus,onActive});this.windows=new Map();this.hidden=[];this.active=false;this.popup=null;this.stopping=false;this.native=new(require('./capture-native').RegionCapture)(path.join(dir||require('node:os').tmpdir(),'native-capture'));this.session=0;this.idle=new(require('./idle-release').IdleRelease)({delay:idleMs,busy:()=>this.active||!!this.warming||!!this.controller||!!this.popup?.isVisible(),release:()=>{for(const w of this.windows.keys())if(!w.isDestroyed())w.destroy();this.windows.clear();this.popup?.destroy();this.popup=null;this.native.stop();}});}
 quickText(){return (this.settings?.get('capture',{})?.backend||'rapid')==='rapid';}
 async prewarm(){if(this.stopping)return;if(this.warming)return this.warming;this.warming=this.prepare();try{await this.warming;}finally{this.warming=null;}}
 async prepare(){this.idle.cancel();const displays=this.electron.screen.getAllDisplays();for(const [win,data]of this.windows)if(!displays.some(d=>d.id===data.displayId)){win.destroy();this.windows.delete(win);}await Promise.all(displays.map(async display=>{let pair=[...this.windows].find(([,d])=>d.displayId===display.id);if(pair){pair[1].display=display;return;}const w=this.window('screenshot.html',{...display.bounds,focusable:true,fullscreen:true});this.windows.set(w,{displayId:display.id,display,scaleFactor:display.scaleFactor});w.on('closed',()=>this.windows.delete(w));await w.loadFile(path.join(__dirname,'../renderer/capture/screenshot.html'));}));}
 async start(){
  if(this.active||this.stopping)return;
  this.popup?.hide();
  this.active=true;
  const session=++this.session;
  try{
   this.onActive(true);
   if(this.quickText())this.warmText?.();
   this.hidden=this.overlays().filter(win=>win&&!win.isDestroyed()&&win.isVisible());
   for(const win of this.hidden)win.hide();
   await this.prewarm();
   if(this.stopping||!this.active||session!==this.session)return;
   for(const [win,data]of this.windows){
    win.webContents.send('capture:session',{scaleFactor:data.display.scaleFactor,session,quickText:this.quickText()});
    win.showInactive();
   }
   const {screen}=this.electron;
   const display=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
   for(const [win,data]of this.windows)if(data.displayId===display.id)win.focus();
  }catch(error){
   if(session===this.session)this.finish();
   throw error;
  }
 }
 async region(win,region){
  if(this.controller)throw Error('请等待当前识别完成');
  if(!this.active||!this.windows.has(win)||!region||!['x','y','w','h'].every(k=>Number.isFinite(region[k])))throw Error('无效选区');
  const {bounds:b}=this.windows.get(win).display;
  const x=Math.max(0,Math.min(b.width-1,region.x)),y=Math.max(0,Math.min(b.height-1,region.y));
  const width=Math.max(1,Math.min(b.width-x,region.w)),height=Math.max(1,Math.min(b.height-y,region.h));
  const r=this.electron.screen.dipToScreenRect(win,{x:b.x+x,y:b.y+y,width,height});
  const session=this.session;
  this.original=null;
  for(const other of this.windows.keys())other.hide();
  try{
   const image=await this.native.capture({
    x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)
   },{binary:true});
   if(session!==this.session||!this.active||win.isDestroyed())throw Error('截图已取消');
   if(Buffer.isBuffer(image)){
    this.original={win,bytes:image};
    return 'data:image/png;base64,'+image.toString('base64');
   }
   this.original={win,image};
   return image;
  }finally{
   if(session===this.session&&this.active&&!win.isDestroyed()){win.show();win.focus();}
  }
 }
 window(file,bounds){const w=new this.electron.BrowserWindow({show:false,frame:false,transparent:true,backgroundColor:'#00000000',hasShadow:false,skipTaskbar:true,resizable:false,alwaysOnTop:true,...bounds,webPreferences:{preload:path.join(__dirname,'../preload/capture-preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:false,backgroundThrottling:false}});w.on('hide',()=>this.idle.arm());w.on('show',()=>this.idle.cancel());w.setAlwaysOnTop(true,'screen-saver');w.webContents.setWindowOpenHandler(()=>({action:'deny'}));w.webContents.on('will-navigate',e=>e.preventDefault());return w;}
 finish(){
  this.original=null;
  if(this.native.request)this.native.stop();
  this.controller?.abort();
  this.controller=null;
  const wasActive=this.active;
  this.active=false;
  this.session++;
  for(const win of this.windows.keys())if(!win.isDestroyed()){
   win.hide();
   if(wasActive&&!this.stopping)win.webContents?.send?.('capture:cleared');
  }
  for(const win of this.hidden.splice(0))if(!win.isDestroyed()&&!this.stopping)win.showInactive();
  if(wasActive)this.onActive(false);
  if(!this.stopping)this.idle.arm();
 }
 async showClipboard(){const session=this.session;if(this.gameMode||this.stopping||this.active||this.settings.get('toolbox',{}).middleHold===false)return;const {screen}=this.electron,p=screen.getCursorScreenPoint(),a=screen.getDisplayNearestPoint(p).workArea,width=Math.min(370,a.width),height=Math.min(490,a.height);const bounds={x:Math.round(Math.max(a.x,Math.min(p.x-20,a.x+a.width-width))),y:Math.round(Math.max(a.y,Math.min(p.y+12,a.y+a.height-height))),width,height};
  if(!this.popup||this.popup.isDestroyed()){this.popup=this.window('clipboard.html',{...bounds,focusable:false});this.popup.on('blur',()=>this.popup?.hide());await this.popup.loadFile(path.join(__dirname,'../renderer/capture/clipboard.html'));}else{this.popup.setFocusable(false);this.popup.setBounds(bounds);await this.popup.webContents.reload();}
  if(this.gameMode||this.stopping||this.active||session!==this.session||this.popup?.isDestroyed()||this.settings.get('toolbox',{}).middleHold===false)return;
  this.popup?.showInactive();
 }
 register(){const {ipcMain:ipc,clipboard,ClipboardItem,dialog}=this.electron;
  const handle=(name,fn)=>ipc.handle(name,async(e,...args)=>{const win=[...this.windows.keys()].find(w=>w.webContents===e.sender)|| (this.popup?.webContents===e.sender?this.popup:null);if(!win)throw Error('此窗口不能进行截图操作');return fn(win,...args);});
  handle('capture:init',win=>this.windows.has(win)?{...this.windows.get(win),quickText:this.quickText()}:{popup:true});handle('capture:cancel',win=>{if(win===this.popup)win.hide();else this.finish();return true;});
  handle('capture:select',win=>{for(const other of this.windows.keys())if(other!==win)other.hide();return true;});
  handle('capture:region',(win,region)=>this.region(win,region));
  handle('capture:commit',async(win,image)=>{if(win===this.popup)throw Error('请选择截图');imageBuffer(image);await writeImageVerified(clipboard,ClipboardItem,image);const r=this.toolbox().capture({kind:'image',dataUrl:image});if(r.status==='saved')this.changed();this.onResult('completed');this.finish();return r;});
  handle('capture:save',async(win,image)=>{const bytes=imageBuffer(image),r=await dialog.showSaveDialog(win,{defaultPath:'FeiMo助手-截图-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png',filters:[{name:'PNG 图片',extensions:['png']}]});if(r.canceled)return false;await fs.promises.writeFile(r.filePath,bytes);this.onResult('completed');return true;});
  handle('capture:extract',async(win,data)=>{
   if(!this.active||!this.windows.has(win))throw Error('请选择截图');
   if(this.controller)throw Error('正在处理当前截图');
   let bytes;
   if(data.original===true){
    const selected=this.original;
    if(!selected||selected.win!==win)throw Error('选区已变化，请重新截图');
    bytes=selected.bytes??=imageBuffer(selected.image);
    selected.image=null;
   }
   const controller=new AbortController();
   this.controller=controller;
   this.onStatus(data.kind==='clean'?'文本清洗中...🧐':data.kind==='translate'?'图片翻译中...🧐':'图片提取中...🧐');
   try{
    const result=await this.vision.extract({...data,signal:controller.signal,onProgress:message=>{
     if(!win.isDestroyed()&&!controller.signal.aborted)win.webContents.send('capture:progress',message);
    }},bytes);
    controller.signal.throwIfAborted();
    let tableResult=null;
    if(typeof result==='string'){
     if(data.kind==='table'){
      const tables=tableExport().parseTables(result);
      tableResult={kind:'table',source:result,tables:tables.map(tableExport().tsv)};
      await tableExport().writeTable(clipboard,ClipboardItem,tables[0]);
     }else await writeTextVerified(clipboard,result);
     controller.signal.throwIfAborted();
     this.onStatus(data.kind==='clean'?'清洗完成已加入剪贴板，请直接粘贴👌':'提取完成已加入剪贴板，请直接粘贴👌');
    }else this.onStatus('图片翻译完成👌');
    this.onResult(data.kind==='translate'?'imageReady':'textReady');
    return tableResult||result;
   }catch(error){
    if(!controller.signal.aborted)this.onStatus('图片处理失败，'+error.message);
    throw error;
   }finally{if(this.controller===controller)this.controller=null;}
  });
  handle('capture:copyText',async(_win,text)=>{if(typeof text!=='string'||text.length>100000)throw Error('文字过长');await writeTextVerified(clipboard,text);return true;});
  handle('capture:copyTable',async(win,data)=>{if(!this.windows.has(win))throw Error('请选择截图');const tables=tableExport().editedTables(data),index=data.index??0;if(!Number.isInteger(index)||!tables[index])throw Error('请选择有效表格');await tableExport().writeTable(clipboard,ClipboardItem,tables[index]);return true;});
  handle('capture:exportTable',async(win,data)=>{if(!this.windows.has(win))throw Error('请选择截图');const tables=tableExport().editedTables(data);const result=await dialog.showSaveDialog(win,{defaultPath:'FeiMo助手-表格-'+new Date().toISOString().replace(/[:.]/g,'-')+'.xlsx',filters:[{name:'Excel 工作簿',extensions:['xlsx']}]});if(result.canceled)return false;const file=await tableExport().workbook(tables);await fs.promises.writeFile(result.filePath,file);return true;});
  handle('capture:clips',win=>{if(win!==this.popup)throw Error('此窗口不能读取历史');return this.toolbox().view().clips;});
  handle('capture:copyClip',async(win,id)=>{if(win!==this.popup)throw Error('此窗口不能读取历史');const clip=this.toolbox().data.clips.find(c=>c.id===id);if(!clip)throw Error('记录已不存在');if(clip.kind==='image')await writeImageVerified(clipboard,ClipboardItem,clip.value);else await writeTextVerified(clipboard,clip.value);win.hide();return true;});
  handle('capture:focus',win=>{if(win!==this.popup)return false;win.setFocusable(true);win.focus();return true;});
 }
 setGameMode(active){
  if(!!this.gameMode===active)return;
  this.gameMode=active;
  if(active){
   clearInterval(this.pointer);this.pointer=null;
   this.hold={consumed:true};this.leftPressed=false;
   if(this.popup&&!this.popup.isDestroyed())this.popup.hide();
  }else this.startPointer();
 }
 startPointer(){
  if(this.gameMode||process.platform!=='win32'||this.pointer||this.stopping)return;
  const user=require('koffi').load('user32.dll');
  const read=user.func('int16_t __stdcall GetAsyncKeyState(int key)');
  const position=user.func('bool __stdcall GetCursorPos(void *point)');
  // Preserve the 8-physical-pixel drag tolerance even across different monitor scales.
  const point=Buffer.alloc(8);
  const cursor=()=>position(point)?{x:point.readInt32LE(0),y:point.readInt32LE(4)}:null;
  this.pointer=setInterval(()=>{
   const middle=Boolean(read(4)&0x8000);
   const left=this.popup&&!this.popup.isDestroyed()&&this.popup.isVisible()&&Boolean(read(1)&0x8000);
   this.samplePointer({left,middle,cursor},performance.now());
  },25);
  this.pointer.unref?.();
 }
 samplePointer({left,middle,cursor},now){
  if(this.gameMode)return;
  if(left&&!this.leftPressed)this.outsideClick();
  this.leftPressed=left;
  if(!middle){
   this.hold=null;
   return;
  }
  if(this.hold?.consumed)return;
  if(this.active||this.settings.get('toolbox',{}).middleHold===false){
   this.hold={consumed:true};
   return;
  }
  const point=cursor();
  if(!point){
   this.hold={consumed:true};
   return;
  }
  if(!this.hold)this.hold={...point,started:now,consumed:false};
  if(Math.abs(point.x-this.hold.x)>8||Math.abs(point.y-this.hold.y)>8){
   this.hold.consumed=true;
   return;
  }
  if(now-this.hold.started>=500){
   this.hold.consumed=true;
   void this.showClipboard().catch(error=>console.warn('[clipboard]',error.message));
  }
 }
 outsideClick(){if(!this.popup||this.popup.isDestroyed()||!this.popup.isVisible())return;const p=this.electron.screen.getCursorScreenPoint(),b=this.popup.getBounds();if(p.x<b.x||p.x>b.x+b.width||p.y<b.y||p.y>b.y+b.height)this.popup.hide();}
 stop(){this.stopping=true;this.idle.dispose();clearInterval(this.pointer);this.pointer=null;this.finish();this.native.stop();for(const w of this.windows.keys())if(!w.isDestroyed())w.destroy();this.windows.clear();this.popup?.destroy();}
}
module.exports={CaptureHost};
