'use strict';
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {BrowserWindow,screen,nativeTheme,ipcMain,shell}=require('electron');
const {DockDialogue}=require('./dock-dialogue');
const {contextAnchor}=require('./desktop-tray');
const systemPages=new Map(Object.entries({
  wifi:'ms-settings:network-wifi',network:'ms-settings:network',bluetooth:'ms-settings:bluetooth',
  audio:'ms-settings:sound',brightness:'ms-settings:display',display:'ms-settings:display',power:'ms-settings:powersleep',
}));
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const alive=win=>win&&!win.isDestroyed();
function position(area,anchor,height,card=''){
  const tray=card==='running';
  const library=card==='library';
  const width=Math.min(tray?296:library?656:376,area.width-8);
  const left=clamp(Math.round(anchor.x-width/2),area.x+4,area.x+area.width-width-4);
  const bottom=clamp(Math.round(anchor.y),area.y+120,area.y+area.height);
  const maxHeight=Math.min(tray?750:library?604:560,bottom-area.y-4);
  const h=clamp(Math.ceil(height),60,maxHeight);
  return {bounds:{x:left,y:bottom-h,width,height:h},maxHeight,origin:clamp((anchor.x-left)*100/width,3,97)};
}

// One short-lived, isolated renderer for the anchored cards, folders and toasts.
// Sensitive notification text is never passed to the workbench or persisted.
class DesktopPanels{
  constructor(hub,{tray,devices,stage,ask,copy}={}){
    this.stage=stage;
    this.copy=copy;
    this.dialogue=new DockDialogue(ask,event=>{
      if(this.id==='home'&&alive(this.win))this.win.webContents.send('dock:chat',event);
    });
    this.tray=tray;this.devices=devices;
    this.request=0;this.syncId=0;
    this.hub=hub;
    this.local=[];this.dismissed=new Map();
    this.sequence=0;
    ipcMain.handle('dock:command',async(event,command)=>{
      const win=this.win;
      if(!alive(win)||event.sender!==win.webContents||event.senderFrame!==event.sender.mainFrame)return {error:'窗口已关闭。'};
      try{
        if(command?.type==='libraryIcon'){
          if(this.id!=='library'||!this.visibleIds?.has(command.id))return {icon:''};
          const icon=await hub.icon(command.id);
          return {icon:this.win===win&&this.visibleIds?.has(command.id)&&/^data:image\/png;base64,/i.test(icon)?icon:''};
        }
        if(command?.type==='mixer'&&this.id==='quickSettings'){
          const data=await this.devices.mixer();
          return this.win===win?data:{error:'控制中心已关闭。'};
        }
        await this.command(command);return {};
      }
      catch(error){return {error:error.message||'请稍后重试。'};}
    });
  }
  entries(){
    const system=this.hub.notifications?.state().items||[];
    return [...this.local,...system.filter(n=>this.dismissed.get(n.id)!==n.at)]
      .sort((a,b)=>b.at-a.at).slice(0,50);
  }
  notice(title,body,toast=true){
    if(this.hub.suspended)return;
    const item={id:randomUUID(),app:'FeiMo助手',kind:'other',at:Date.now(),title:String(title||'FeiMo助手').slice(0,120),body:String(body||'').slice(0,420)};
    this.local=[item,...this.local].slice(0,25);
    if(this.id==='notifications')this.refresh();
    else if(toast)this.toast(item);
  }
  toast(item){
    const hub=this.hub;
    if(hub.closed||hub.suspended||(!hub.config.enabled&&!hub.only)||hub.driver?.fullScreen?.()||(this.id&&this.id!=='toast'))return;
    void this.show('toast',null,item).catch(()=>this.close());
  }
  async show(id,point,item,editing=false){
    if(this.hub.suspended||this.hub.closed)return;
    if(this.id===id&&id!=='toast'&&!editing){this.close();return;}
    this.close();
    const seq=++this.sequence;
    const cfg=this.hub.config;
    const display=screen.getAllDisplays().find(d=>d.id===cfg.monitor)||screen.getPrimaryDisplay();
    const area=display.workArea;
    let anchor={x:area.x+area.width/2,y:area.y+area.height-16-1.46*cfg.size};
    if(id==='toast')point=this.hub.driver?.anchor?.()||point;
    if(point&&Number.isFinite(point.x)&&Number.isFinite(point.y))anchor=screen.screenToDipPoint(point);
    else if(id==='toast'){
      anchor.x=area.x+area.width-202;
      if(this.lastBell?.display===display.id)anchor=this.lastBell.anchor;
    }
    if(id==='notifications')this.lastBell={display:display.id,anchor};
    if(id==='stage'){
      this.id=id;
      this.hub.driver?.hold?.(1);
      const at=point||screen.dipToScreenPoint({x:Math.round(anchor.x),y:Math.round(anchor.y)});
      // Let other Dock clicks close or replace the switcher while it runs.
      void Promise.resolve().then(()=>this.sequence===seq&&this.stage.show(at))
        .catch(()=>{if(this.sequence===seq){this.close();this.hub.notice('暂时无法打开台前调度。');}})
        .finally(()=>{if(this.sequence===seq)this.close();});
      return;
    }
    const box=position(area,anchor,200,id);
    const toast=id==='toast';
    const win=new BrowserWindow({...box.bounds,show:false,frame:false,transparent:true,hasShadow:false,
      resizable:false,skipTaskbar:true,focusable:!toast,fullscreenable:false,minimizable:false,maximizable:false,
      backgroundColor:'#00000000',webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,
        devTools:false,preload:path.join(__dirname,'../preload/dock-panel.js')}});
    this.editing=editing;this.id=id;this.item=item;this.win=win;this.area=area;this.anchor=anchor;
    if(!toast)this.hub.driver?.hold?.(1);
    win.setAlwaysOnTop(true,'pop-up-menu');
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',e=>e.preventDefault());
    win.webContents.on('render-process-gone',()=>{if(win===this.win)this.close();});
    win.on('blur',()=>{
      if(win!==this.win||toast||win===this.trayContextWin)return;
      if(id!=='library')return this.close();
      // Dragging out may move focus before Chromium has sent dragstart.
      clearTimeout(this.libraryBlur);
      this.libraryBlur=setTimeout(()=>{
        if(win===this.win&&!this.libraryDrag&&!win.isFocused())this.close();
      },160);
    });
    win.on('closed',()=>{if(win===this.win)this.close();});
    try{
      const listing=id==='running'?Promise.resolve().then(()=>this.tray.list())
        .catch(()=>({items:[],message:'无法打开系统托盘，请稍后重试。'})):null;
      await win.loadFile(path.join(__dirname,'../renderer/dock-panel/index.html'));
      if(this.sequence!==seq)return;
      if(id==='running'){
        const result=await listing;
        if(this.sequence!==seq)return;
        this.trayData=result;
      }
      this.loaded=true;
      await this.update();
      if(id==='library'&&this.sequence===seq)await this.loadLibrary();
      if(this.sequence!==seq)return;
      if(toast)this.expire=setTimeout(()=>this.close(),5400);
      if(id==='quickSettings')void this.loadDevices();
    }catch(error){
      if(seq!==this.sequence)return;
      this.close();throw error;
    }
  }
  refresh(){
    if(!this.loaded)return;
    clearTimeout(this.updateTimer);
    this.updateTimer=setTimeout(()=>{
      const seq=this.sequence;
      const sync=this.id==='library'?this.loadLibrary():this.update();
      sync.catch(()=>{if(seq===this.sequence)this.close();});
    },65);
  }
  async loadLibrary(refresh=false){
    const request=++this.request;
    let items=[],message='';
    try{
      // Explicit fields only. Commands use opaque ids, never file paths or URIs.
      items=(await this.hub.apps(refresh)).map(({id,label,keywords,token,pinned})=>({
        id,label,keywords,token,pinned:!!pinned,
      }));
    }catch{
      message='未能读取应用，请刷新后重试。';
    }
    if(request!==this.request||this.id!=='library')return;
    this.libraryData={items,message,revision:(this.libraryData?.revision||0)+Number(refresh)};
    await this.update();
  }
  async loadDevices(){
    const request=++this.request;
    let snapshot;
    try{snapshot=await this.devices.state();}
    catch{
      const message='系统设备暂不可用，可打开 Windows 设置。';
      const unavailable={enabled:null,message,items:[]};
      snapshot={brightness:-1,brightnessMessage:message,audio:[],audioMessage:message,wifi:unavailable,bluetooth:unavailable};
    }
    if(request!==this.request||this.id!=='quickSettings')return;
    this.deviceData=snapshot;
    this.refresh();
  }
  async setDevice(key,value){
    const devices=this.deviceData;
    const valid=devices&&(
      (key==='brightness'&&devices.brightness>=0&&Number.isFinite(value)&&value>=0&&value<=100)||
      (['wifi','bluetooth'].includes(key)&&typeof devices[key]?.enabled==='boolean'&&typeof value==='boolean')||
      (typeof value==='string'&&(
        (key==='network'&&devices.wifi?.items?.some(d=>d.id===value))||
        (key==='bluetoothDevice'&&devices.bluetooth?.items?.some(d=>d.id===value))||
        (key==='audio'&&devices.audio?.some(d=>d.id===value))
      ))
    );
    if(!valid)throw Error('设备已变化，请刷新后重试。');
    const seq=this.sequence;
    if(this.pendingDevice)throw Error('设备切换中，请稍候。');
    this.pendingDevice=true;
    try{
      await this.devices.set(key,value);
    }finally{
      this.pendingDevice=false;
      if(seq===this.sequence)void this.loadDevices();
    }
  }
  async update(){
    const {win,hub,id}=this;
    if(!alive(win)||!this.loaded||hub.suspended)return;
    const syncId=++this.syncId;
    const {config:cfg}=hub;
    const {origin,maxHeight}=position(this.area,this.anchor,200,id);
    const data={id,origin,maxHeight,only:!!hub.only,hide:!hub.only&&cfg.hide,zoom:cfg.zoom,glass:cfg.glass,rain:cfg.rain,
      dark:cfg.theme==='dark'||(cfg.theme==='system'&&nativeTheme.shouldUseDarkColors),
      notificationState:hub.notificationState(),items:[],volume:-1};
    if(id==='home'){
      data.history=this.dialogue.history;
      data.playing=!!this.hub.presence?.music;
    }
    if(id==='library'){
      data.items=this.libraryData?.items||[];
      data.message=this.libraryData?.message||'';
      data.loading=!this.libraryData;
      data.libraryRevision=this.libraryData?.revision||0;
    }
    if(id==='notifications')data.items=this.entries();
    if(id==='toast')data.items=[this.item];
    if(id==='quickSettings'){
      data.devices=this.deviceData||null;
      data.volume=await hub.driver?.volume?.(-1)??-1;
    }
    if(id==='running'){
      data.items=this.trayData?.items||[];
      data.message=this.trayData?.message||'';
    }
    if(id.startsWith('folder:')){
      const group=cfg.folders.find(g=>g.id===id);
      if(!group)return this.close();
      data.label=group.label;data.editing=this.editing;
      data.items=await Promise.all(group.items.map(async key=>{
        const entry=cfg.pins.find(p=>p.id===key);
        return {id:key,label:entry.label,icon:await hub.icon(key),grouped:true,pinned:true};
      }));
    }
    if(win!==this.win||!alive(win)||syncId!==this.syncId)return;
    this.visibleIds=new Set(data.items.map(item=>item.id));
    const serialized=JSON.stringify(data);
    if(this.last===serialized)return;
    this.editing=false;
    this.last=serialized;
    win.webContents.send('dock:panel',data);
  }
  async command(command){
    const {type,id,value}=command||{};
    const {hub,win}=this;
    if(type==='close')return this.close();
    if(type==='resize'&&Number.isFinite(command.height)){
      const {bounds}=position(this.area,this.anchor,command.height,this.id);
      win.setBounds(bounds);
      if(!win.isVisible()){
        if(this.id==='toast')win.showInactive();
        else {win.show();win.focus();}
      }
      return;
    }
    if(type==='open'&&this.id==='toast'&&id==='notifications'){
      const {anchor}=this;
      return this.show(id,screen.dipToScreenPoint(anchor));
    }
    if(this.id==='toast')return;
    if(this.id==='library'){
      if(type==='refreshLibrary')return this.loadLibrary(true);
      if(type==='libraryDrag'&&typeof value==='boolean'){
        if(value&&!this.visibleIds?.has(id))throw Error('请刷新应用库后重试。');
        clearTimeout(this.libraryDragTimer);
        this.libraryDrag=value;
        // Release the Dock even if the drag source is lost outside our window.
        if(value)this.libraryDragTimer=setTimeout(()=>{
          if(win===this.win)this.close();
        },60000);
        else if(!win.isFocused())this.close();
        return;
      }
      if(this.visibleIds?.has(id)&&(type==='launchApp'||type==='pinApp')){
        await hub.run({type,id});
        if(win!==this.win)return;
        if(type==='launchApp')this.close();
        else this.refresh();
        return;
      }
    }
    if(this.id==='home'){
      if(type==='ask')return this.dialogue.start(command.text);
      if(type==='stopChat')return this.dialogue.stop();
      if(type==='copyChat'&&typeof command.text==='string'&&command.text.length<=65536)return this.copy(command.text);
      if(type==='open'&&id==='home'){this.close();return hub.run({type,id});}
    }
    if(type==='clear'&&this.id==='notifications'){
      this.dismissed=new Map((hub.notifications?.state().items||[]).map(n=>[n.id,n.at]));
      this.local=[];this.refresh();return;
    }
    if(type==='tray'&&this.id==='running'&&this.visibleIds?.has(id)&&['context','open'].includes(command.action)){
      const action=command.action;
      if(this.trayContextWin===win)return;
      const anchor=action==='context'&&alive(win)&&win.getContentBounds
        ?contextAnchor(screen,win.getContentBounds(),command.rowTop):null;
      if(anchor)this.trayContextWin=win;
      else this.close();
      let failed=false;
      try{
        if(!hub.suspended&&!hub.closed){
          if(anchor)await this.tray.invoke(id,action,anchor);
          else await this.tray.invoke(id,action);
        }
      }catch{failed=true;}
      finally{
        if(anchor&&this.trayContextWin===win){
          this.trayContextWin=null;
          if(win===this.win)this.close();
        }
      }
      if(failed&&!hub.suspended&&!hub.closed&&!this.win)this.notice('系统托盘','图标已变化或应用未提供该操作，请重新打开托盘。');
      return;
    }
    if(this.id==='quickSettings'){
      if(type==='mixSet')return this.devices.mixSet(id,command.key,value);
      if(type==='device')return this.setDevice(command.key,value);
      if(type==='refreshDevices')return this.loadDevices();
      if(type==='settings'&&systemPages.has(id)){
        this.close();return shell.openExternal(systemPages.get(id));
      }
    }
    if(type==='volume'&&this.id==='quickSettings'&&Number.isFinite(value)){
      if(await hub.driver.volume(clamp(Math.round(value),0,100))<0)throw Error('音量调整失败。');
      return;
    }
    if(type==='configure'){
      const keys=this.id==='notifications'?['notifications']:[];
      const name=keys.find(k=>typeof command[k]==='boolean');
      if(name)return hub.run({type,[name]:command[name]});
    }
    if(type==='open'&&((this.id==='quickSettings'&&id==='desktop')||(this.id==='schedule'&&id==='calendar'))){
      this.close();return hub.run({type,id});
    }
    if(this.id?.startsWith('folder:')){
      if(type==='ungroup'&&id===this.id)return hub.run({type,id});
      if(type==='renameFolder'&&id===this.id&&typeof command.label==='string'&&command.label.trim())
        return hub.run({type,id,label:command.label.trim().slice(0,28)});
      if(this.visibleIds?.has(id)){
        if(type==='sortFolder'&&this.visibleIds.has(command.to))return hub.run({type,id,to:command.to});
        if(['open','hide','remove','extract'].includes(type)){
          if(type==='open')this.close();
          return hub.run({type,id});
        }
      }
    }
    throw Error('这项操作暂不可用。');
  }
  close(){
    if(this.id==='quickSettings')this.devices?.resetMixer?.();
    if(this.id==='stage')this.stage?.close();
    if(this.id==='home')this.dialogue.stop(true);
    if(this.hub.suspended)this.dialogue.clear();
    ++this.sequence;
    ++this.request;
    clearTimeout(this.expire);clearTimeout(this.updateTimer);
    clearTimeout(this.libraryBlur);clearTimeout(this.libraryDragTimer);
    this.libraryDrag=false;
    this.libraryData=this.deviceData=this.trayData=null;
    const win=this.win;
    this.trayContextWin=null;
    this.win=this.id=this.last=this.visibleIds=this.item=null;this.loaded=false;
    this.hub.driver?.hold?.(0);
    if(alive(win))win.destroy();
  }
  stop(){
    this.close();this.local=[];this.dismissed.clear();
    this.dialogue.clear();this.stage?.stop();
    this.tray?.stop();
    this.devices?.stop();
    ipcMain.removeHandler('dock:command');
  }
}
module.exports={DesktopPanels,position};
