'use strict';
const path=require('node:path');
const {Access,has:isModel}=require('./zodiac');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {CursorImage,builtIn}=require('./cursor-image');

// Only discontinued skins migrate. Saved selections and opt-outs stay untouched.
const retired=new Set(['black','tabby','blue','tangerine','ginger']);
const idPattern=/^[a-f0-9-]{36}$/;
const selectable=(id,images)=>builtIn(id) || (typeof id==='string' && idPattern.test(id) && images.some(i=>i.id===id));
function normalize(value={},images=[]) {
  const int=(key,fallback,min,max)=>Number.isFinite(value[key])?Math.min(max,Math.max(min,Math.round(value[key]))):fallback;
  return {
    pointerStyle:['black','cuju','pearl','tumbleweed'].includes(value.pointerStyle)?value.pointerStyle:'black',
    enabled:value.enabled===true, dot:value.dot!==false, jump:value.jump!==false, avoidText:value.avoidText!==false,
    skin:selectable(value.skin,images)?value.skin:'sheep',
    zoom:[75,100,125,150,200,250].includes(value.zoom)?value.zoom:100,
    sound:value.sound===true, compact:value.compact!==false, yarn:value.yarn!==false,
    size:int('size',54,24,128),offset:int('offset',18,8,96),follow:int('follow',62,1,100),opacity:int('opacity',100,30,100)
  };
}
const url=bytes=>'data:image/png;base64,'+bytes.toString('base64');
class CursorCat {
  constructor({electron,dir,settings,changed,pick,image,theme,freshCursorProfile=false}){
    this.dir=path.join(dir,'cursor-skins');
    this.settings=settings;this.changed=changed;this.pick=pick;
    // Older profiles may never have opened this panel. An absent cursor key
    // alone is not permission to replace their system pointer on upgrade.
    const saved=settings.get('cursorCat');
    const firstLaunch=freshCursorProfile===true && saved===undefined;
    const raw=firstLaunch?{skin:'shiba',enabled:true,dot:true,pointerStyle:'black'}:(saved||{});
    this.images=[];
    for (const item of Array.isArray(raw.images)?raw.images.slice(0,12):[]){
      if(typeof item?.id!=='string'||!idPattern.test(item.id))continue;
      try {
        const thumb=fs.readFileSync(this.file(item.id,true));
        if(thumb.length<=65536 && fs.existsSync(this.file(item.id)))
          this.images.push({id:item.id,name:String(item.name||'自定义').slice(0,38),thumbnail:url(thumb)});
      } catch {}
    }
    this.config=normalize(raw,this.images);
    if(electron?.session?.fromPartition){
      this.access=new Access({dir,electron,notify:()=>this.emit()});
      this.access.bind(this);
    }
    // A thumbnail may be temporarily unreadable. Migrate only the selected ID.
    if(firstLaunch)this.save();
    else if(retired.has(raw.skin))this.settings.set('cursorCat',{...raw,skin:this.config.skin});
    else if(this.config.skin!==raw.skin && raw.skin!=null)this.config.enabled=false;
    this.theme=theme||(electron?.app && process.platform==='win32' ?
      new (require('./cursor-theme').PointerTheme)(code=>{
        if(this.closed)return;
        this.config.dot=false;
        this.error=code===15?'请在 Windows 鼠标设置中重新应用当前指针方案。':'';
        this.save();this.emit();
        // Emergency restoration also changes which ball the pet can play with.
        if(this.config.enabled&&builtIn(this.config.skin))this.schedule(this.error);
      }):null);
    this.image=image||new CursorImage(electron,()=>{
      if(this.closed)return;
      this.config.enabled=false;
      this.save();
      this.enqueue(async()=>{
        await this.theme?.disable().catch(()=>{});
        this.error='个性光标已退出，请重新开启。';
        this.emit();
      });
    });
    if(this.access&&['horse','sheep'].includes(this.config.skin)){
      this.config.skin='shiba';
      this.save();
    }
    this.pending=Promise.resolve();
    this.pauses=new Set();
    this.receiptSerial=0;
    this.receiptsSince=Infinity;
    this.lastReceiptAt=0;
    this.error='';
  }
  file(id,small=false){
    if(!idPattern.test(id))throw Error('图片编号无效');
    return path.join(this.dir,id+(small?'.thumb.png':'.png'));
  }
  save(){
    this.settings.set('cursorCat',{...this.config,images:this.images.map(({id,name})=>({id,name}))});
  }
  state(){
    return {...this.config,...(this.access?{zodiac:this.access.status()}:{}),images:this.images,available:true,error:this.error,
      paused:this.config.enabled && !!this.pauses.size,
      running:!!this.image.win};
  }
  emit(){if(!this.closed)this.changed?.(this.state());}
  enqueue(fn){
    const result=this.pending.then(fn);
    this.pending=result.catch(()=>{});
    return result;
  }
  start(desktop){
    this.started=true;
    if(desktop)this.pauses.add('desktop');
    if(this.access&&isModel(this.config.skin))void this.access.restore();
    else if(this.config.enabled)this.schedule();
  }
  suspend(reason,paused){
    if(this.closed || this.pauses.has(reason)===!!paused)return;
    this.receiptsSince=Infinity;
    if(paused)this.pauses.add(reason);
    else this.pauses.delete(reason);
    if(this.started && this.config.enabled)this.schedule();
  }
  schedule(notice=''){
    return this.enqueue(async()=>{
      await this.sync();
      if(!this.error&&!this.config.dot)this.error=notice;
      this.emit();
    });
  }
  async sync(){
    this.receiptSerial++;
    this.receiptsSince=Infinity;
    this.error='';
    try {
      const cfg=this.config;
      if(isModel(cfg.skin)&&!this.access?.permitted(cfg.skin)){
        this.image.hide();
        await this.theme?.disable();
        return;
      }
      const usable=()=>!this.closed && this.started && cfg.enabled && !this.pauses.size;
      if(!usable()){
        this.image.hide(!this.closed && cfg.enabled && cfg.avoidText && !!this.pauses.size);
        await this.theme?.disable();
        return;
      }
      if(!cfg.dot) await this.theme?.disable();
      if(!usable())return;
      const showPet=()=>this.image.show({...cfg,size:Math.round(72*cfg.zoom/100),offset:8,follow:78,opacity:100});
      if(builtIn(cfg.skin)){
        this.cached=null;
        await showPet();
      } else {
        const id=cfg.skin;
        if(this.cached?.id!==id)this.cached={id,image:url(await fs.promises.readFile(this.file(id)))};
        if(usable())await this.image.show({...cfg,image:this.cached.image});
      }
      if(usable()&&cfg.dot){
        try{await this.theme?.enable(cfg.pointerStyle);}
        catch(error){
          cfg.dot=false;this.save();
          if(usable()&&builtIn(cfg.skin))await showPet();
          this.error=error.code?'无法启动所选指针，已保留系统指针。':error.message;
        }
      }
      if(usable()&&builtIn(cfg.skin))this.receiptsSince=Date.now();
    }catch(error){
      await this.theme?.disable().catch(()=>{});
      this.image.hide();
      this.error=error.code?'个性光标暂时无法启动，请检查组件和皮肤。':error.message;
      if(!this.closed){this.config.enabled=false;this.save();}
    }
  }
  // Reserve a single completion before an asynchronous host operation. New
  // input, a newer request or a visibility/skin change invalidates it.
  beginReceipt(kind,editAt){
    const now=Date.now();
    // Only one workbench can be focused. The preload timestamp identifies
    // that edit and must be newer than any already started host action.
    const at=editAt===undefined?now:editAt;
    if(!['copy','paste','delete','undo'].includes(kind) || !Number.isSafeInteger(at) ||
       at<this.receiptsSince || at>now || now-at>250 ||
       (editAt!==undefined && at<=this.lastReceiptAt))return;
    this.lastReceiptAt=at;
    const id=++this.receiptSerial;
    const {win,lastMove}=this.image;
    const active=()=>!this.closed && this.started && this.config.enabled && !this.pauses.size &&
      builtIn(this.config.skin) && at>=this.receiptsSince && win && win===this.image.win &&
      !this.image.loading && !this.image.folded && !this.image.avoid?.manual;
    if(!active())return;
    return ()=>{
      if(id!==this.receiptSerial)return false;
      this.receiptSerial++;
      if(!active() || this.image.lastMove!==lastMove || Date.now()-at>250)return false;
      // Losing the overlay must never turn an already completed edit into an error.
      try{return this.image.receipt(kind)===true;}catch{return false;}
    };
  }
  async addSkin(){
    if(this.images.length>=12)throw Error('最多保存 12 张图片，请先移除不常用的皮肤。');
    const file=await this.pick({title:'选择光标皮肤',properties:['openFile'],filters:[{name:'图片',extensions:['png','jpg','jpeg','webp']}]});
    if(!file||this.closed)return;
    const st=await fs.promises.stat(file);
    if(!st.isFile()||st.size>12*1024*1024)throw Error('请选择 12 MB 以内的图片。');
    const sharp=require('sharp');
    let png,thumb;
    try{
      const input=sharp(await fs.promises.readFile(file),{limitInputPixels:25e6,failOn:'error'});
      const meta=await input.metadata();
      if(!['png','jpeg','webp'].includes(meta.format))throw Error();
      png=await input.rotate().resize(384,384,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
      thumb=await sharp(png).resize(80,80,{fit:'inside'}).png().toBuffer();
    }catch{throw Error('无法读取图片，请使用有效的 PNG、JPG 或 WebP 文件。');}
    await fs.promises.mkdir(this.dir,{recursive:true});
    const id=randomUUID();
    await fs.promises.writeFile(this.file(id),png,{flag:'wx'});
    await fs.promises.writeFile(this.file(id,true),thumb,{flag:'wx'});
    const name=path.basename(file,path.extname(file)).slice(0,38)||'自定义';
    this.images.push({id,name,thumbnail:url(thumb)});
    return id;
  }
  async command(command={},source){
    if(command?.action==='zodiac'){
      if(!this.access||this.closed)return this.state();
      if(command.verb==='qr')return this.access.qr();
      await this.access.command(command);
      return this.state();
    }
    if(this.access?.running&&source!==this.access&&
      (command?.action==='import'||command?.patch?.enabled===false||command?.patch?.skin))
      this.access.stopper?.abort();
    const {action,id,patch}=command||{};
    // Never block a game transition behind the Windows file chooser.
    const imported=action==='import'?await this.addSkin():null;
    return this.enqueue(async()=>{
      if(this.closed)return this.state();
      if(action==='state'||(action==='import'&&!imported))return this.state();
      const before=this.config;
      if(action==='set'){
        if(this.access&&['horse','sheep'].includes(patch?.skin))throw Error('请在十二岁兽中选择形象。');
        if(isModel(patch?.skin)){
          if(!this.access?.permitted(patch.skin))throw Error('请先试用或激活十二岁兽。');
          if(!isModel(before.skin))this.settings.set('zodiacReturn',{skin:before.skin,enabled:before.enabled});
        }
        if(!patch || typeof patch!=='object' || (Object.hasOwn(patch,'skin')&&!selectable(patch.skin,this.images)))throw Error('请选择可用的皮肤。');
        this.config=normalize({...before,...patch},this.images);
      }else if(action==='import'){
        this.config={...before,skin:imported};
      }else if(action==='remove'){
        if(!this.images.some(i=>i.id===id))throw Error('找不到这张皮肤。');
        this.images=this.images.filter(i=>i.id!==id);
        if(before.skin===id)this.config={...before,skin:this.images[0]?.id||(this.access?'shiba':'sheep')};
        if(this.cached?.id===id)this.cached=null;
      }else throw Error('不支持的光标操作');
      this.save();
      await this.sync();
      if(action==='remove')await Promise.all([false,true].map(s=>fs.promises.rm(this.file(id,s),{force:true})));
      this.emit();
      return this.state();
    });
  }
  stop(){
    this.closed=true;this.access?.stop();this.image.hide();
    return this.enqueue(()=>this.sync());
  }
}
module.exports={CursorCat,normalize};
