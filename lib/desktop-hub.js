'use strict';

const library = require('./desktop-library');
const {DesktopMemory} = require('./desktop-memory');
const path = require('node:path');
const {randomUUID,createHash} = require('node:crypto');

const tools = Object.freeze({
  home:'快捷对话', library:'应用库', files:'文件资源管理器', notes:'速记', clipboard:'剪贴板',
  capture:'区域截图', focus:'专注计时', talk:'小猫对话', widgets:'悬浮卡片',
  icons:'桌面图标', calendar:'日历', chat:'问答', music:'音乐', desktop:'桌面设置',
});
const defaults = ['home','library','files','notes','capture','focus','talk','icons'];
const validFile = file => typeof file==='string' && /^[a-z]:[\\/]/i.test(file)
  && !/[\x00-\x1f]/.test(file) && /\.(exe|lnk)$/i.test(file);
const keyOf = file => path.win32.normalize(file).toLocaleLowerCase('en-US');
const catalogId = file => createHash('sha256').update(keyOf(file)).digest('hex').slice(0,24);
const clean = text => String(text || '').replace(/[\x00-\x1f]/g,' ').slice(0,80);
const limit = (n,min,max,fallback) => Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):fallback;
const array = v=>Array.isArray(v)?v:[];
// Reserve a slot for the launcher without dropping pre-2.2.5 pins.
const MAX_PINS=64, MAX_SLOTS=25;
const identity=(id,prefix)=>typeof id==='string'&&id.startsWith(prefix+':')&&/^[a-f0-9-]{36}$/.test(id.slice(prefix.length+1));
const fileLabel=file=>library.codexExe(file)?'Codex':clean(path.win32.parse(file).name);
const savedLabel=entry=>library.codexExe(entry.file)&&/^ChatGPT$/i.test(entry.label)?'Codex':clean(entry.label)||fileLabel(entry.file);
function isWeChat(target){
  const base=path.win32.basename(target);
  return /^(?:weixin|wechat)\.exe$/i.test(base)||/^(?:微信|weixin|wechat)\.lnk$/i.test(base);
}
function normalize(raw={}) {
  if(!raw||typeof raw!=='object')raw={};
  const files=new Set(),hiddenApps=[],pins=[],pinIds=new Set(),grouped=new Set(),groups=new Map();
  for(const app of array(raw.hiddenApps)){
    if(!validFile(app?.file)||files.has(library.appKey(app.file)))continue;
    files.add(library.appKey(app.file));
    hiddenApps.push({id:'hidden:'+catalogId(app.file),label:savedLabel(app),file:app.file});
    if(hiddenApps.length>=128)break;
  }
  for(const pin of array(raw.pins)){
    if(!validFile(pin?.file)||!identity(pin.id,'pin')||files.has(library.appKey(pin.file))||pinIds.has(pin.id))continue;
    files.add(library.appKey(pin.file));pinIds.add(pin.id);
    pins.push({id:pin.id,file:pin.file,label:savedLabel(pin)});
    if(pins.length>=MAX_PINS)break;
  }
  const order=Array.isArray(raw.order)?raw.order:defaults;
  for(const group of array(raw.folders)){
    if(!identity(group?.id,'folder')||!order.includes(group.id)||groups.has(group.id))continue;
    const items=[...new Set(array(group.items).filter(id=>pinIds.has(id)&&!grouped.has(id)))];
    items.forEach(id=>grouped.add(id));
    groups.set(group.id,{id:group.id,label:clean(group.label).trim().slice(0,28)||'应用组合',items});
  }
  const layout=[];
  for(const key of new Set(order)){
    if(typeof key!=='string')continue;
    const group=groups.get(key);
    if(group)layout.push(...(group.items.length>=2?[key]:group.items));
    else if(Object.hasOwn(tools,key)||(pinIds.has(key)&&!grouped.has(key)))layout.push(key);
  }
  if(!layout.slice(0,MAX_SLOTS).includes('home'))layout.unshift('home');
  const visible=layout.slice(0,MAX_SLOTS);
  const folders=visible.map(id=>groups.get(id)).filter(Boolean);
  const keep=new Set([...visible,...folders.flatMap(g=>g.items)]);
  return {
    enabled:raw.enabled!==false, hide:raw.hide!==false, zoom:raw.zoom!==false, running:raw.running!==false,
    size:limit(raw.size,24,72,46),gap:limit(raw.gap,2,40,12),glass:raw.glass!==false,rain:raw.rain===true,
    theme:['system','light','dark','clear'].includes(raw.theme)?raw.theme:'clear',
    material:raw.material==='frosted'?'frosted':'liquid',status:raw.status!==false,
    monitor:Number.isInteger(raw.monitor)?raw.monitor:null,
    libraryLayout:1,order:visible,pins:pins.filter(pin=>keep.has(pin.id)),folders,hiddenApps,
  };
}

function nativeDock(file) {
  const library = require('koffi').load(file);
  const edge=new (require('./desktop-taskbar').TaskbarGuard)(file);
  const stop=library.func('void StopDock()');
  const configure = library.func('int ConfigureDock(str16 rows, int size, int flags, int x, int y, int gap)');
  const next = library.func('int NextDockEvent(void *buffer, int size)');
  const icons = library.func('int DesktopIcons(int visible)');
  const taskbar = library.func('int TaskbarAutoHide(int desired)');
  const buffer = Buffer.alloc(131072);
  const appIcon=library.func('int DockAppIcon(str16 file, void *pixels, int side)');
  const volume=library.func('int DockVolume(int desired)');
  const restoreWeChat=library.func('int RestoreDockWeChat()');
  const anchor=library.func('int DockNotificationAnchor(void *out)');
  const asyncCall=(fn,...args)=>new Promise((resolve,reject)=>fn.async(...args,(error,result)=>error?reject(error):resolve(result)));
  return {
    configure(rows,size,flags,x,y,gap=12){
      const running=configure(rows,size,flags,x,y,gap);
      if(running)edge.update(x,y);else edge.stop();
      return running;
    },
    show:library.func('void ShowDock()'),
    stop(){edge.stop();stop();},
    ready:library.func('int DockReady()'),
    visible:library.func('int DockVisible()'),
    avatar:library.func('void DockAvatar(int music, int phase, int seconds, int level)'),
    memory:library.func('void DockMemory(int phase, str16 title, str16 detail)'),
    anchor(){
      const point=Buffer.alloc(8);
      return anchor(point)?{x:point.readInt32LE(0),y:point.readInt32LE(4)}:null;
    },
    fullScreen:library.func('int DockFullScreen()'),
    shouldHide:library.func('int DockShouldHide()'),
    hold:library.func('void HoldDock(int held)'),
    volume:value=>asyncCall(volume,value),
    restoreWeChat:()=>asyncCall(restoreWeChat),
    async icon(file){
      const side=96,pixels=Buffer.alloc(side*side*4);
      if(!await asyncCall(appIcon,file,pixels,side))return '';
      const {nativeImage}=require('electron');
      return nativeImage.createFromBitmap(pixels,{width:side,height:side}).toDataURL();
    },
    icons:value=>new Promise((resolve,reject)=>icons.async(value,(error,result)=>error?reject(error):resolve(result))),
    taskbar:value=>new Promise((resolve,reject)=>taskbar.async(value,(error,result)=>error?reject(error):resolve(result))),
    next(){
      if(!next(buffer,buffer.length/2))return '';
      return buffer.toString('utf16le').split('\0',1)[0];
    },
  };
}

class DesktopHub {
  constructor({electron,settings,action,changed,notice,driver,panel,notifications,overlays=async()=>{}}) {
    Object.assign(this,{electron,settings,action,changed,notice,driver,panel,notifications,overlays});
    this.appIcons=new Map();
    this.only=null;
    const saved=settings.get('desktopDock',{});
    this.config=normalize(saved);
    // Migrate existing layouts. An explicit removal must survive a restart.
    if(!saved?.libraryLayout&&!this.config.order.includes('library')&&this.config.order.length<MAX_SLOTS){
      this.config.order.splice(this.config.order.indexOf('home')+1,0,'library');
    }
    this.queue=Promise.resolve();
    this.memory=new DesktopMemory({electron,feedback:(...args)=>this.driver?.memory?.(...args)});
    this.catalog=new Map();
    this.refresh=()=>this.apply();
    this.gameMode=false;
    this.systemSuspended=false;
    this.suspended=false;
    this.reveal=()=>{if(!this.closed&&!this.suspended)this.driver?.show();};
  }
  start(){
    const {app,screen,nativeTheme}=this.electron;
    try{
      this.driver ||= nativeDock(app.isPackaged?path.join(process.resourcesPath,'desktop','FeimoDesktop.dll')
        :path.join(__dirname,'../.native-build/desktop-native-build/Release/FeimoDesktop.dll'));
      this.apply();
      for(const name of ['display-added','display-removed','display-metrics-changed'])screen.on(name,this.refresh);
      nativeTheme.on('updated',this.refresh);
    }catch(error){
      this.error='桌面组件启动失败，请检查安装文件。';
      console.warn('[Dock]',error.message);
    }
  }
  apply(){
    if(!this.driver||this.closed)return;
    const {screen,nativeTheme}=this.electron;
    const cfg=this.config;
    if(!cfg.enabled&&!this.only){
      this.memory.cancel();
      this.panel?.close();
      clearInterval(this.timer);
      this.timer=null;
      this.driver.stop();
      return;
    }
    const display=screen.getAllDisplays().find(d=>d.id===cfg.monitor)||screen.getPrimaryDisplay();
    const {x,y,width,height}=display.bounds;
    const center=screen.dipToScreenPoint({x:Math.round(x+width/2),y:Math.round(y+height/2)});
    const pinRow=id=>{
      const pin=cfg.pins.find(entry=>entry.id===id);
      return [id,clean(pin.label),pin.file,this.target(pin.file)].join('\t');
    };
    const rows=cfg.order.flatMap(id=>{
      if(Object.hasOwn(tools,id))return [[id,tools[id]].join('\t')];
      const group=cfg.folders.find(g=>g.id===id);
      if(group)return [[id,group.label].join('\t'),...group.items.map(child=>'+'+pinRow(child))];
      return [pinRow(id)];
    }).concat(cfg.hiddenApps.map(app=>'!hidden\t'+app.file)).join('\n');
    const light=cfg.theme==='light'||(cfg.theme==='system'&&!nativeTheme.shouldUseDarkColors);
    const flags=(cfg.hide&&!this.only?1:0)|(light?2:0)|(cfg.running?4:0)|(cfg.zoom?8:0)|(this.suspended?16:0)
      |(cfg.theme==='clear'?32:0)|(cfg.material==='frosted'?64:0)|(cfg.status?128:0)|(this.only?256:0)|(!cfg.glass?512:0)|(cfg.glass&&cfg.rain?1024:0);
    if(!this.driver.configure(rows,cfg.size,flags,center.x,center.y,cfg.gap))throw Error('Dock 无法启动');
    if(!this.timer){
      this.timer=setInterval(()=>{
        const cmd=this.driver.next();
        if(cmd&&!this.suspended)this.run({type:'native',cmd},true).catch(error=>this.notice(error.message));
      },80);
      this.timer.unref();
    }
  }
  // Lock/capture and game mode have independent lifetimes. Keep the native
  // dock and its taskbar guard loaded, but disable edge activation and panels.
  suspend(value){
    this.systemSuspended=!!value;
    this.syncSuspension();
  }
  setGameMode(enabled){
    this.gameMode=!!enabled;
    this.syncSuspension();
  }
  syncSuspension(){
    const value=this.gameMode||this.systemSuspended;
    if(this.closed||this.suspended===value)return;
    this.suspended=value;
    if(value)this.memory.cancel();
    this.notifications?.suspend(value);
    if(value)this.panel?.close();
    if(this.config.enabled||this.only)this.apply();
  }
  async restoreShell(snapshot){
    if(!snapshot)return;
    const failures=[];
    if(snapshot.taskbar===0){
      try{if(await this.driver.taskbar(0)!==0)failures.push('任务栏');}catch{failures.push('任务栏');}
    }
    if(snapshot.icons===1){
      try{if(await this.driver.icons(1)!==1)failures.push('桌面图标');}catch{failures.push('桌面图标');}
    }
    if(failures.length)throw Error('未能恢复'+failures.join('和')+'，请稍后重试。');
  }
  async desktopOnly(enabled,resume=false){
    if(!!this.only===enabled)return;
    if(!this.driver)throw Error('Dock 尚未就绪。');
    if(enabled){
      const saved=resume?this.settings.get('desktopOnly',null):null;
      const icons=await this.driver.icons(-1);
      if(icons!==0&&icons!==1)throw Error('无法连接 Windows 桌面，请稍后重试。');
      const taskbar=await this.driver.taskbar(-1);
      if(taskbar!==0&&taskbar!==1)throw Error('无法读取任务栏状态，请稍后重试。');
      // Journal the pre-existing choices first, including when resuming after a crash.
      const snapshot={icons:saved?.icons===1?1:icons,taskbar:saved?.taskbar===0?0:taskbar};
      this.settings.set('desktopOnly',snapshot);
      this.only=snapshot;
      try{
        this.apply();
        if(await this.driver.icons(0)!==0)throw Error('未能隐藏桌面图标。');
        if(taskbar===0&&await this.driver.taskbar(1)!==1)throw Error('未能自动隐藏 Windows 任务栏。');
        await this.overlays(true);
      }catch(error){
        try{
          await this.restoreShell(snapshot);
          this.settings.set('desktopOnly',null);
        }finally{
          this.only=null;
          this.apply();
          await this.overlays(false);
        }
        throw error;
      }
    }else{
      await this.restoreShell(this.only);
      this.settings.set('desktopOnly',null);
      this.only=null;
      this.apply();
      await this.overlays(false);
    }
    this.changed();
  }
  async releaseShell(){
    this.memory.stop();
    await this.queue;
    await this.restoreShell(this.only);
  }
  stop(){
    this.closed=true;
    this.memory.stop();
    this.appIcons.clear();
    this.notifications?.stop();
    this.panel?.stop();
    clearInterval(this.timer);
    for(const name of ['display-added','display-removed','display-metrics-changed'])this.electron.screen.off(name,this.refresh);
    this.electron.nativeTheme.off('updated',this.refresh);
    this.driver?.stop();
  }
  save(next){
    const previous=this.config;
    this.config=normalize({...previous,...next});
    try{
      this.apply();
      this.settings.set('desktopDock',this.config);
    }catch(error){
      this.config=previous;
      this.apply();
      throw error;
    }
    this.changed();
  }
  async state(){
    const {screen}=this.electron;
    const icons=this.driver?await this.driver.icons(-1):-1;
    const displays=screen.getAllDisplays().map((d,i)=>({id:d.id,name:d.label||'显示器 '+(i+1)}));
    return {...this.config,only:!!this.only,...(this.only?{enabled:true,hide:false}:{}),
      hiddenApps:this.config.hiddenApps.map(({id,label})=>({id,label})),
      notificationState:this.notificationState(),notifications:!!this.notifications?.state().enabled,
      pins:this.config.pins.map(({id,label,file})=>({id,label,catalogId:catalogId(file)})),tools,displays,
      icons:icons===-1?null:!!icons,error:this.error||'',ready:!!this.driver?.ready()};
  }
  async index(refresh){
    if(this.indexing)return this.indexing;
    if(!refresh&&this.catalog.size&&Date.now()-this.indexTime<120000)return;
    const work=(async()=>{
      const rows=await library.enumerate(this.electron);
      if(this.closed)return;
      this.catalog=library.buildCatalog(this,rows);
      this.appIcons.clear();
      this.indexTime=Date.now();
    })();
    this.indexing=work;
    try{await work;}finally{this.indexing=null;}
  }
  async apps(refresh=false){
    await this.index(refresh);
    return library.getApps(this);
  }
  async icon(id){
    const app=this.catalog.get(id)||this.config.pins.find(pin=>pin.id===id);
    if(!app||this.closed)return '';
    const key=keyOf(app.shell||app.file);
    const cached=this.appIcons.get(key);
    if(cached&&cached.expires>Date.now())return cached.result;
    const result=this.resolveIcon(app.icon||app.file,app.shell);
    const entry={result,expires:Date.now()+120000};
    this.appIcons.set(key,entry);
    if(this.appIcons.size>256)this.appIcons.delete(this.appIcons.keys().next().value);
    const value=await result;
    if(!value&&this.appIcons.get(key)===entry)this.appIcons.delete(key);
    return value;
  }
  async resolveIcon(file,shell){
    try{
      const native=await this.driver?.icon?.(shell||file);
      if(native)return native;
    }catch{}
    const target=this.target(file);
    return (await this.fileIcon(target))||(target!==file?this.fileIcon(file):'');
  }
  async useLibraryItem(app,launch,slot){
    if(!app||!validFile(app.file))throw Error('请刷新应用库后重试。');
    const item=launch&&app.launchFile?{...app,file:app.launchFile,managed:true}:app;
    await library.materialize(this,item);
    if(this.closed)return;
    if(launch)return this.launch(item.file);
    const {order,pins,folders,hiddenApps}=structuredClone(this.config);
    const target=this.target(app.file),key=library.appKey(target);
    const appKey=library.identity(target,app.label||fileLabel(app.file));
    let pin=pins.find(p=>keyOf(p.file)===keyOf(app.file)||library.identity(this.target(p.file),p.label)===appKey);
    const at=slot??order.length;
    if(pin){
      if(slot===undefined)throw Error('该应用已固定。');
    }else{
      if(pins.length>=MAX_PINS)throw Error('最多可以固定 64 个应用。');
      pin={id:'pin:'+randomUUID(),file:app.file,label:clean(app.label)||fileLabel(app.file)};
      pins.push(pin);
    }
    // The native insertion point is a boundary in the pre-drag layout.
    // Account for a moved item, including one extracted from a folder.
    const left=order.slice(0,at).filter(id=>id!==pin.id);
    const right=order.slice(at).filter(id=>id!==pin.id);
    for(const group of folders)group.items=group.items.filter(id=>id!==pin.id);
    const next=[...left,pin.id,...right];
    if(next.length>MAX_SLOTS)throw Error('Dock 已满，请先移除一个项目。');
    this.save({pins,folders,order:next,hiddenApps:hiddenApps.filter(p=>library.appKey(p.file)!==key)});
  }
  async launch(file){
    if(!validFile(file))throw Error('应用路径无效');
    // A Store update removes the versioned executable. Launch via its stable
    // AppsFolder identity, keeping the original pin id, position and folder.
    if(library.codexExe(file)){
      const link=library.codexShortcut(this);
      await library.materialize(this,link);
      if(!this.closed)return this.openFile(link.file);
      return;
    }
    if(isWeChat(this.target(file)))return this.openWeChat(file);
    return this.openFile(file);
  }
  async openWeChat(file){
    // The running strip and pinned shortcut can be clicked in quick
    // succession. Send just one tray command while the app rebuilds its UI.
    if(this.weChatPending)return this.weChatPending;
    this.weChatPending=this.restoreOrStartWeChat(file);
    try{return await this.weChatPending;}finally{this.weChatPending=null;}
  }
  async restoreOrStartWeChat(file){
    let status;
    try{status=await this.driver?.restoreWeChat?.();}catch{}
    if(this.closed||status===1)return;
    if(status===3)return;
    if(status===2){
      try{
        if(await this.panel?.tray?.openWeChat?.()){
          // UI Automation reports command delivery, not whether the client
          // has brought back an enabled main window. Never launch on retry.
          for(const ms of [65,145,300,450,600]){
            await new Promise(resolve=>setTimeout(resolve,ms));
            if(this.closed||this.suspended)return;
            status=await this.driver.restoreWeChat();
            if(status===1)return;
            if(status===3)return;
            if(status!==2)break;
          }
        }
      }catch{}
      if(!this.closed&&!this.suspended)this.notice('微信已在运行，请从系统托盘打开。');
      return;
    }
    // A stale running-strip item cannot grant permission to launch an exe.
    if(!file)return;
    // Only a complete snapshot with no Weixin/WeChat process allows launch.
    if(status!==0)throw Error('暂时无法确认微信的运行状态，请稍后重试。');
    // A shortcut may return before the new process appears in the snapshot.
    if(Date.now()<this.weChatStartingUntil)return;
    await this.openFile(file);
    this.weChatStartingUntil=Date.now()+3000;
  }
  async openFile(file){
    const error=await this.electron.shell.openPath(file);
    if(error)throw Error('启动失败，请检查应用或快捷方式是否已移动。');
  }
  notificationState(){
    const raw=this.notifications?.state().status||'off';
    const status=({allowed:'granted',requesting:'pending',denied:'denied',off:'off'})[raw]||'unavailable';
    const message=({granted:'已连接 Windows 通知中心',pending:'等待系统通知授权',denied:'系统拒绝了通知访问，请检查 Windows 隐私设置。',unavailable:'这台设备暂时无法访问系统通知，请检查系统权限和应用身份。',off:'授权后可在本机显示系统提供的发件人和消息正文。'})[status];
    return {status,message};
  }
  target(file){
    if(!/\.lnk$/i.test(file))return file;
    try{
      const {target,args}=this.electron.shell.readShortcutLink(file);
      // Keep each game's shortcut distinct from Steam and from other games.
      if(/(?:^|[\\/])steam\.exe$/i.test(target)&&/^-applaunch [1-9]\d{0,9}$/i.test(args))return file;
      if(validFile(target))return target;
    }catch{}
    return file;
  }
  async fileIcon(file){
    const image=await this.electron.app.getFileIcon(file,{size:'normal'}).catch(()=>null);
    return image?.toDataURL()||'';
  }
  changeApps({files=[],ids=[],to='',label='',create=false}){
    const {order,pins,folders,hiddenApps}=structuredClone(this.config);
    let hidden=hiddenApps;
    let target=folders.find(group=>group.id===to);
    const members=new Set(),sources=new Set();
    const add=id=>{
      const group=folders.find(g=>g.id===id);
      if(group){sources.add(group.id);group.items.forEach(x=>members.add(x));}
      else if(pins.some(pin=>pin.id===id))members.add(id);
    };
    if(to)add(to);
    for(const id of ids)add(id);
    for(const file of files){
      if(!validFile(file))throw Error('请拖入本机的应用或快捷方式。');
      const launchTarget=this.target(file),key=library.appKey(launchTarget);
      const launchId=library.identity(launchTarget,fileLabel(file));
      const old=pins.find(pin=>keyOf(pin.file)===keyOf(file)||library.identity(this.target(pin.file),pin.label)===launchId);
      if(old){members.add(old.id);continue;}
      hidden=hidden.filter(app=>library.appKey(app.file)!==key);
      const pin={id:'pin:'+randomUUID(),file,label:fileLabel(file)};
      pins.push(pin);members.add(pin.id);
    }
    if(pins.length>MAX_PINS)throw Error('最多可以固定 64 个应用。');
    if(!members.size||create&&members.size<2)throw Error('请选取至少两个不同的应用。');
    const group=members.size>1;
    if(!group&&members.size===1&&pins.length===this.config.pins.length){
      throw Error('该应用已固定。');
    }
    const at=order.findIndex(id=>id===to);
    const remaining=order.filter(id=>!members.has(id)&&!sources.has(id));
    const next=folders.filter(g=>!sources.has(g.id));
    for(const folder of next)folder.items=folder.items.filter(id=>!members.has(id));
    const insert=at<0?remaining.length:order.slice(0,at).filter(id=>remaining.includes(id)).length;
    if(group){
      target=target||{id:'folder:'+randomUUID(),label:clean(label).trim()||'应用组合'};
      target.items=[...members];next.push(target);
      remaining.splice(insert,0,target.id);
    }else remaining.splice(insert,0,[...members][0]);
    if(remaining.length>MAX_SLOTS)throw Error('Dock 已满，请把应用拖到另一个应用上组成文件夹。');
    this.save({order:remaining,pins,folders:next,hiddenApps:hidden});
  }
  pin(file){this.changeApps({files:[file]});}
  discard(id,hide=false,file=''){
    const {pins,hiddenApps}=this.config;
    const pin=pins.find(p=>p.id===id);
    const original=pin?.file||file;
    if(!validFile(original))throw Error('此项目不可用。');
    const target=this.target(original);
    const match=p=>library.appKey(this.target(p.file))===library.appKey(target);
    let next=hiddenApps;
    if(hide&&!hiddenApps.some(app=>library.appKey(app.file)===library.appKey(target))){
      if(hiddenApps.length>=128)throw Error('隐藏列表已满。');
      next=[...hiddenApps,{file:target,label:pin?.label||fileLabel(original)}];
    }
    this.save({pins:pins.filter(p=>hide||!pin?!match(p):p.id!==id),hiddenApps:next});
  }
  async drop(parts){
    let [to,...files]=parts;
    const ids=[];
    if(validFile(to)){files.unshift(to);to='';}
    files=files.filter(entry=>{
      if(entry.startsWith('pin:')||entry.startsWith('folder:')){ids.push(entry);return false;}
      return validFile(entry);
    });
    if(!files.length&&!ids.length)throw Error('请拖入 .exe 应用或 .lnk 快捷方式。');
    if(files.length>MAX_PINS)throw Error('一次最多可拖入 64 个应用。');
    this.changeApps({files,ids,to});
  }
  run(command,internal=false){
    // Join a pending tray wake now. A queued second invoke could run after
    // the first one finishes and toggle the restored client back to the tray.
    if(internal&&command?.type==='native'&&command.cmd==='restore-wechat')
      return this.closed||this.suspended?Promise.resolve():this.openWeChat(null);
    // Never queue a stale cleanup behind a dialog or a long-running operation.
    // Only the native avatar gesture is allowed to launch the helper.
    if(internal&&command?.type==='native'&&command.cmd==='memoryClean'){
      if(!this.closed&&!this.suspended&&!this.error&&(this.config.enabled||this.only)&&this.driver?.memory)
        void this.memory.start();
      return Promise.resolve();
    }
    const task=this.queue.then(()=>this.execute(command,internal));
    this.queue=task.catch(()=>{});
    return task;
  }
  async execute(command,internal){
    if(this.closed)return;
    const {type,id}=command||{};
    if(id!==undefined&&typeof id!=='string')throw Error('桌面操作不可用。');
    const cfg=this.config;
    if(type==='desktopOnly'&&typeof command.enabled==='boolean')return this.desktopOnly(command.enabled,internal);
    if(type==='native'&&internal){
      if(this.suspended)return;
      const key=command.cmd;
      if(['voicePause','voiceCancel','voiceFinish'].includes(key))return this.voiceControl?.(key);
      if(key==='desktopOnly')return this.desktopOnly(!this.only);
      const [op,...args]=key.split('\t');
      if(op==='libraryDrop'){
        const {app,slot}=library.lookupDrop(this,args);
        return this.useLibraryItem(app,false,slot);
      }
      if(op==='panel'){
        const [panel,x,y]=args;
        if(panel==='home')return this.panel?.show('home',{x:Number(x),y:Number(y)});
        return this.execute({type:'open',id:panel,point:{x:Number(x),y:Number(y)}},true);
      }
      if(op==='rename'){
        const [folderId,x,y]=args;
        if(cfg.folders.some(f=>f.id===folderId))return this.panel?.show(folderId,{x:Number(x),y:Number(y)},null,true);
        return;
      }
      if(op==='extract')return this.execute({type:'extract',id:args[0]});
      if(op==='drop')return this.drop(args);
      if(op==='hide')return this.discard(args[0],true,args[0]);
      if(op==='ungroup')return this.execute({type:'ungroup',id:args[0]});
      if(key.startsWith('reorder:')){
        const [from,to]=key.slice(8).split(',').map(Number);
        if(!Number.isInteger(from)||!Number.isInteger(to)||!cfg.order[from]||!cfg.order[to])return;
        const order=cfg.order.slice();
        order.splice(to,0,order.splice(from,1)[0]);
        return this.save({order});
      }
      if(key.startsWith('add:'))return this.pin(key.slice(4));
      if(key.startsWith('remove:'))return this.execute({type:'remove',id:key.slice(7)});
      if(key==='disable')return this.execute({type:'configure',enabled:false});
      return this.execute({type:'open',id:key});
    }
    if(type==='configure'){
      if(this.only&&(command.enabled===false||command.hide===true))await this.desktopOnly(false);
      if(typeof command.notifications==='boolean'){
        if(!this.notifications)throw Error('系统通知服务不可用。');
        if(command.notifications)await this.notifications.enable();
        else this.notifications.disable();
        this.changed();
        if(Object.keys(command).length===2)return;
      }
      const patch={};
      for(const name of ['enabled','hide','zoom','running','size','theme','monitor','status','material','gap','glass','rain']){
        if(Object.hasOwn(command,name))patch[name]=command[name];
      }
      if(patch.rain===true&&patch.glass!==false)patch.glass=true;
      return this.save(patch);
    }
    if(type==='reveal'){
      if(!cfg.enabled&&!this.only)throw Error('请先开启 Dock。');
      this.reveal();return;
    }
    if(type==='pick'){
      const {canceled,filePaths}=await this.electron.dialog.showOpenDialog({
        title:'固定到 Dock',properties:['openFile','dontAddToRecent','noResolveAliases'],
        filters:[{name:'应用与快捷方式',extensions:['exe','lnk']}],
      });
      if(!canceled&&filePaths[0])this.pin(filePaths[0]);
      return;
    }
    if(type==='pinApp'||type==='launchApp'){
      return this.useLibraryItem(this.catalog.get(id),type==='launchApp');
    }
    if(type==='unhide')return this.save({hiddenApps:cfg.hiddenApps.filter(a=>a.id!==id)});
    if(type==='folder')return this.changeApps({ids:array(command.ids),label:command.label,create:true,to:array(command.ids)[0]});
    const group=cfg.folders.find(g=>g.id===id||g.items.includes(id));
    if(type==='sortFolder'&&group&&group.items.includes(id)&&group.items.includes(command.to)){
      if(id===command.to)return;
      const items=group.items.slice(),to=items.indexOf(command.to);
      items.splice(to,0,items.splice(items.indexOf(id),1)[0]);
      return this.save({folders:cfg.folders.map(f=>f===group?{...group,items}:f)});
    }
    if(group&&type==='renameFolder'&&group.id===id&&clean(command.label).trim()){
      return this.save({folders:cfg.folders.map(g=>g===group?{...group,label:command.label}:g)});
    }
    if(group&&((type==='ungroup'&&group.id===id)||(type==='extract'&&group.items.includes(id)))){
      const extract=type==='extract'&&group.items.includes(id);
      const members=extract&&group.items.length>2?[group.id,id]:group.items;
      const order=cfg.order.flatMap(key=>key===group.id?members:[key]);
      if(order.length>MAX_SLOTS)throw Error('Dock 空位不足，请先移除其他项目。');
      return this.save({order,folders:cfg.folders.map(g=>g===group?{...g,items:g.items.filter(x=>x!==id)}:g)});
    }
    if(type==='hide'||(type==='remove'&&cfg.pins.some(p=>p.id===id)))return this.discard(id,type==='hide');
    const index=cfg.order.indexOf(id);
    if(type==='move'&&index>=0){
      const order=cfg.order.slice();
      const to=Math.min(order.length-1,Math.max(0,index+(command.direction===-1?-1:1)));
      order.splice(index,1);order.splice(to,0,id);
      return this.save({order});
    }
    if(type==='remove'&&index>=0&&id!=='home'){
      return this.save({order:cfg.order.filter(key=>key!==id)});
    }
    if(type==='add'&&index<0&&Object.hasOwn(tools,id)){
      if(cfg.order.length>=MAX_SLOTS)throw Error('Dock 已满，请先移除一个项目。');
      return this.save({order:[...cfg.order,id]});
    }
    if(type==='open'){
      if(id==='files')return this.action('explorer');
      if(id==='talk'&&this.only)await this.desktopOnly(false);
      if(['library','stage','running','quickSettings','schedule','notifications'].includes(id)||cfg.folders.some(g=>g.id===id)){
        return this.panel?.show(id,internal?command.point:null);
      }
      if(id==='icons'){
        if(this.only)return this.desktopOnly(false);
        const before=await this.driver?.icons(-1);
        if(before!==0&&before!==1)throw Error('无法连接 Windows 桌面，请稍后重试。');
        if(await this.driver.icons(1-before)!==1-before)throw Error('资源管理器没有应用更改，请重试。');
        this.changed();
        this.notice(before?'桌面图标已隐藏，可从 Dock 或托盘恢复。':'桌面图标已恢复。');
        return;
      }
      if(Object.hasOwn(tools,id))return this.action(id);
      const pin=cfg.pins.find(entry=>entry.id===id);
      if(pin)return this.launch(pin.file);
    }
    throw Error('桌面操作不可用。');
  }
}

module.exports={DesktopHub,normalize,tools,nativeDock};
