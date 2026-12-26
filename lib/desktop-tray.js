'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');

const errors={
  unavailable:'未能连接 Windows 通知区域。',
  stale:'该托盘图标已变化，请重新打开列表。',
  unsupported:'此托盘图标暂不支持这项操作，请从 Windows 通知区域打开。',
  timeout:'Windows 通知区域响应超时，请重试。',
  closed:'托盘列表已关闭。',
};
const failure=code=>Error(errors[code]||errors.unavailable);
function image(nativeImage,field){
  if(!field)return '';
  if(field.startsWith('png,')){
    const encoded=field.slice(4);
    if(encoded.length>1048576||encoded.length<48||encoded.length%2||!/^[a-f0-9]+$/.test(encoded))return '';
    const bytes=Buffer.from(encoded,'hex');
    if(bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR')return '';
    const w=bytes.readUInt32BE(16),h=bytes.readUInt32BE(20);
    if(w<1||h<1||w>512||h>512)return '';
    try{
      const icon=nativeImage.createFromBuffer(bytes);
      if(icon.isEmpty())return '';
      return (Math.max(w,h)>64?icon.resize({width:48,quality:'best'}):icon).toDataURL();
    }catch{return '';}
  }
  const [w,h,hex]=field.split(',');
  const width=Number(w),height=Number(h);
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<8||height<8||width>80||height>80||
     !hex||hex.length!==8*width*height||!/^[a-f0-9]+$/.test(hex))return '';
  try{return nativeImage.createFromBitmap(Buffer.from(hex,'hex'),{width,height}).toDataURL();}catch{return '';}
}
// Derive both boundaries in the main process. The card can be on a
// secondary monitor with a negative origin and its own scale factor.
function contextAnchor(screen,bounds,rowTop){
  const {x,y,width,height}=bounds;
  const offset=Number.isFinite(rowTop)?Math.min(Math.max(Math.round(rowTop),0),height-1):0;
  const top=y+offset;
  const left=screen.dipToScreenPoint({x:x+8,y:top});
  const right=screen.dipToScreenPoint({x:x+width-8,y:top});
  return {left:left.x,right:right.x,y:left.y};
}
class DesktopTray {
  constructor({electron,launch=spawn,executable}){
    this.launch=launch;
    this.nativeImage=electron.nativeImage;
    this.executable=executable||(electron.app?.isPackaged?path.join(process.resourcesPath,'desktop','FeimoTray.exe')
      :path.join(__dirname,'../.native-build/desktop-tray-build/Release/FeimoTray.exe'));
    this.keys=new Map();
    this.icons=new Map();
    this.closed=false;
    this.queue=Promise.resolve();
  }
  run(callback){
    const task=this.queue.then(()=>{
      if(this.closed)throw failure('closed');
      return callback();
    });
    this.queue=task.catch(()=>{});
    return task;
  }
  exchange(input){
    return new Promise((resolve,reject)=>{
      let child;
      try{child=this.launch(this.executable,[],{stdio:['pipe','pipe','ignore'],windowsHide:true,shell:false});}
      catch{return reject(failure());}
      let timer,complete=false,data='';
      const finish=error=>{
        if(complete)return;
        complete=true;
        clearTimeout(timer);
        this.cancel=null;
        if(error){child.kill();reject(error);return;}
        const lines=data.split('\n').filter(Boolean);
        const failed=lines.find(line=>line.startsWith('error\t'));
        if(failed)reject(failure(failed.split('\t')[1]));else resolve(lines);
      };
      this.cancel=()=>finish(failure('closed'));
      timer=setTimeout(()=>finish(failure('timeout')),input.startsWith('context\t')?37000:6500);
      timer.unref?.();
      const unavailable=()=>finish(failure());
      child.on('error',unavailable);
      child.on('close',code=>finish(code?failure():null));
      child.stdin.on('error',unavailable);
      child.stdout.on('error',unavailable);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        data+=chunk;
        if(data.length>8*1024*1024)unavailable();
      });
      child.stdin.end(input+'\n');
    });
  }
  list(){
    return this.run(async()=>{
      this.keys.clear();
      try{
        const rows=await this.exchange('list');
        const footer=rows.pop();
        if(this.closed||!footer?.startsWith('ready\t'))throw failure();
        const items=[],seen=new Set(),icons=new Map();
        for(const row of rows){
          const [type,key,caption,pixels]=row.split('\t');
          if(type!=='item'||!(/^[HV]\d+(?:-\d+){1,32}$/.test(key)||/^R\d{1,20}(?:-\d{1,20}){3}$/.test(key))||seen.has(key))continue;
          const label=String(caption||'').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,150);
          const id='tray:'+randomUUID();
          seen.add(key);
          this.keys.set(id,key);
          // Never keep historical tray entries. A previous image is useful
          // only while the exact same Shell button and caption remain live.
          const cached=this.icons.get(key);
          const icon=image(this.nativeImage,pixels)||(caption&&cached?.caption===caption?cached.icon:'');
          if(icon&&caption&&icons.size<128)icons.set(key,{caption,icon});
          items.push({id,label:label||'托盘图标 '+(items.length+1),icon,hidden:key[0]!=='V'});
        }
        this.icons=icons;
        return {items,message:footer==='ready\tpartial'?'Windows 暂未提供隐藏区域中的图标。':''};
      }catch(error){
        this.keys.clear();
        this.icons.clear();
        return {items:[],message:error.message};
      }
    });
  }
  invoke(id,action,anchor){
    return this.run(async()=>{
      const key=this.keys.get(id);
      if(!key)throw failure('stale');
      if(action!=='context'&&action!=='open')throw failure('unsupported');
      const parts=[action,key];
      if(action==='context'&&anchor){
        const {left,right,y}=anchor;
        if(![left,right,y].every(n=>Number.isSafeInteger(n)&&Math.abs(n)<1000000)||right<=left||right-left>16384)
          throw failure('unsupported');
        parts.push(left,right,y);
      }
      const lines=await this.exchange(parts.join('\t'));
      if(action==='context'&&anchor&&lines[0]==='shown')lines.shift();
      if(lines.length!==1||lines[0]!=='ok')throw failure('unsupported');
      return true;
    });
  }
  openWeChat(){
    // This lookup is private to the main process. It must not replace any
    // IDs in a currently open tray panel or act on a title-only match.
    return this.run(async()=>{
      const lines=await this.exchange('wechat');
      return lines.length===1&&lines[0]==='ok';
    });
  }
  stop(){
    this.closed=true;
    this.keys.clear();
    this.icons.clear();
    this.cancel?.();
  }
}
module.exports={DesktopTray,contextAnchor};
