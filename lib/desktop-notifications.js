'use strict';

const path = require('node:path');
const {spawn} = require('node:child_process');

const preference = 'notificationListener';
const failures = new Set(['denied','unspecified','unavailable','identity']);
const clean = (text,max) => typeof text==='string'
  ? Array.from(text.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim()).slice(0,max).join('')
  : '';

function notificationItem(record){
  if(!Number.isInteger(record?.id)||record.id<0||record.id>0xffffffff||
      !Number.isSafeInteger(record.at)||record.at<0||!Array.isArray(record.lines))return null;
  const app=clean(record.app,96);
  const source=clean(record.source,200);
  const identity=app+' '+source;
  // Do not reflect our own toasts into new Dock notifications.
  if(/^(?:斐墨|FeiMo)(?:助手(?:开源版|（开源版）)?)?$/i.test(app)||/^com\.feimo\.(?:desktop|community)$/i.test(source))return null;
  const kind=/WeChat|Weixin|微信/i.test(identity)?'wechat':
    /(?:^|[^a-z])QQ(?:NT|Desktop|\.exe)?(?:$|[^a-z])|TencentQQ(?:NT)?\b|腾讯QQ/i.test(identity)?'qq':'other';
  const fallback=kind==='wechat'?'微信':kind==='qq'?'QQ':'Windows';
  const lines=record.lines.slice(0,4).map(line=>clean(line,512)).filter(Boolean);
  if(!lines.length)return null;
  // The toast owns the title and message. Do not reconstruct a sender when a
  // privacy setting or the sending application has omitted that information.
  let title=lines.shift();
  let body=lines.join(' ');
  if(!body&&title!==app){body=title;title=app||fallback;}
  return {id:'windows:'+record.id,at:record.at,app:app||fallback,kind,title:clean(title,160),body:clean(body,1024)};
}
function notificationSnapshot(records){
  const seen=new Set();
  return records.slice(0,50).map(notificationItem).filter(Boolean).sort((a,b)=>b.at-a.at)
    .filter(item=>!seen.has(item.id)&&seen.add(item.id));
}
function helperPath(electron){
  if(electron?.app?.isPackaged)return path.join(process.resourcesPath,'desktop','FeimoNotifications.exe');
  return path.join(__dirname,'../.native-build/desktop-notifications-build/Release/FeimoNotifications.exe');
}

class DesktopNotifications {
  constructor({electron,settings,changed=()=>{},onNew=()=>{},launch=spawn,executable}){
    this.settings=settings;
    this.changed=changed;
    this.onNew=onNew;
    this.launch=launch;
    this.executable=executable||helperPath(electron);
    const saved=settings.get(preference,{});
    this.enabled=saved?.enabled===true&&saved?.consent===1;
    this.status='off';
    this.items=[];
    this.suspended=false;
    this.closed=false;
    this.started=false;
    this.session=null;
  }
  state(){
    return {enabled:this.enabled,status:this.status,items:this.items.map(item=>({...item}))};
  }
  notify(){
    this.changed(this.state());
  }
  start(){
    if(this.closed||this.started)return;
    this.started=true;
    if(this.enabled&&!this.suspended)void this.connect(false);
  }
  enable(){
    if(this.closed||this.suspended)return Promise.resolve(this.state());
    this.started=true;
    if(this.session)return this.session.ready||Promise.resolve(this.state());
    return this.connect(true);
  }
  disable(){
    this.enabled=false;
    this.status='off';
    this.disconnect();
    this.settings.set(preference,{enabled:false});
    this.notify();
    return this.state();
  }
  suspend(value){
    if(this.closed||this.suspended===!!value)return;
    this.suspended=!!value;
    if(this.suspended){
      this.status='off';
      this.disconnect();
      this.notify();
    }else if(this.started&&this.enabled)void this.connect(false);
  }
  stop(){
    this.closed=true;
    this.status='off';
    this.disconnect();
  }
  disconnect(){
    const session=this.session;
    this.session=null;
    this.items=[];
    if(!session)return;
    clearTimeout(session.watchdog);
    session.buffer='';
    session.resolve?.(this.state());
    session.process?.stdin?.destroy();
    session.process?.stdout?.destroy();
    session.process?.kill();
  }
  failure(session,status){
    if(this.session!==session)return;
    const revoke=this.enabled&&status!=='unavailable';
    this.status=failures.has(status)?status:'unavailable';
    this.enabled=false;
    this.disconnect();
    if(revoke){
      try{this.settings.set(preference,{enabled:false});}
      catch{ /* Access has already been stopped. Never log the payload. */ }
    }
    this.notify();
  }
  connect(request){
    let resolve;
    const ready=new Promise(done=>{resolve=done;});
    const session=this.session={resolve,ready,buffer:'',initial:true};
    this.status='requesting';
    this.notify();
    if(this.session!==session)return ready;
    const failed=()=>this.failure(session,'unavailable');
    try{
      const child=session.process=this.launch(this.executable,[],{stdio:['pipe','pipe','ignore'],windowsHide:true,shell:false});
      child.on('error',failed);
      child.on('close',failed);
      child.stdin.on('error',failed);
      child.stdout.on('error',failed);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',text=>{
        if(this.session!==session)return;
        session.buffer+=text;
        if(session.buffer.length>1024*1024){failed();return;}
        let end;
        while(this.session===session&&(end=session.buffer.indexOf('\n'))>=0){
          const line=session.buffer.slice(0,end);
          session.buffer=session.buffer.slice(end+1);
          let packet;
          try{packet=JSON.parse(line);}catch{failed();return;}
          this.receive(session,packet);
        }
      });
      session.watchdog=setTimeout(failed,request?140000:22000);
      session.watchdog.unref?.();
      // A is only sent following a user-initiated opt-in. S checks existing
      // access and never calls RequestAccessAsync, even when Windows revoked it.
      child.stdin.write(request?'A':'S');
    }catch{failed();}
    return ready;
  }
  receive(session,packet){
    if(this.session!==session)return;
    if(packet?.status!=='allowed'||!Array.isArray(packet.items)){
      this.failure(session,packet?.status);
      return;
    }
    clearTimeout(session.watchdog);
    if(!this.enabled){
      try{this.settings.set(preference,{enabled:true,consent:1});}
      catch{this.failure(session,'unavailable');return;}
    }
    const last=new Map(this.items.map(item=>[item.id,item]));
    this.items=notificationSnapshot(packet.items);
    this.status='allowed';
    this.enabled=true;
    const latest=session.initial?null:this.items.find(item=>{
      const old=last.get(item.id);
      return !old||old.at!==item.at||old.title!==item.title||old.body!==item.body;
    });
    session.initial=false;
    session.resolve?.(this.state());
    session.ready=session.resolve=null;
    this.notify();
    if(latest&&this.session===session)this.onNew({...latest});
  }
}

module.exports={DesktopNotifications,notificationItem,notificationSnapshot};
