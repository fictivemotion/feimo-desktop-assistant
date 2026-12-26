'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');
const {IdleRelease}=require('./idle-release');
const {JsonLines}=require('./ocr-transport');

function helper(){
  if(__dirname.includes('app.asar')&&process.resourcesPath)
    return path.join(process.resourcesPath,'desktop','FeimoText.exe');
  return path.join(__dirname,'../.native-build/capture-ocr-build/Release/FeimoText.exe');
}

// WinRT's Chinese engine separates individual Han characters with spaces.
// Keep word boundaries in Latin and mixed text, including measurements.
function normalizeText(text){
  text=text.trim().replace(/(?<=\d)[ \t]*：[ \t]*(?=\d{2}(?:\D|$))/gu,':');
  if(!/\p{Script=Han}/u.test(text)&&/[A-Za-z]/.test(text))
    text=text.replace(/[ \t]*([．，：；！？])/gu,(_,mark)=>String.fromCodePoint(mark.codePointAt(0)-0xfee0));
  return text.replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu,'')
    .replace(/[ \t]+([，。！？、；：）】》」])/gu,'$1')
    .replace(/([，。！？、；：）】》」])[ \t]+(?=\p{Script=Han})/gu,'$1')
    .replace(/([（【《「])[ \t]+/gu,'$1');
}

class LocalText{
  constructor({executable=helper(),launch=spawn,idleMs=60000}={}){
    this.executable=executable;
    this.launch=launch;
    this.seq=0;
    this.jobs=new Map();
    this.idle=new IdleRelease({delay:idleMs,busy:()=>!!this.starting||!!this.jobs.size,release:()=>this.stop()});
  }
  async ensure(){
    if(this.ready){this.idle.arm();return;}
    if(this.starting)return this.starting.promise;
    if(this.retryAt>Date.now())throw Error('本机文字识别暂不可用');
    const child=this.launch(this.executable,[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    this.child=child;
    let resolve,reject;
    const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
    this.starting={promise,reject};
    const fail=error=>{
      if(this.child!==child)return;
      this.retryAt=Date.now()+30000;
      this.stop(error);
    };
    this.timeout=setTimeout(()=>fail(Error('本机文字引擎启动超时')),3000);
    const lines=new JsonLines(data=>{
      if(this.child!==child)return;
      if(Object.hasOwn(data,'ready')){
        if(!this.starting)return;
        if(!data.ready)return fail(Error(data.error||'本机文字引擎未就绪'));
        clearTimeout(this.timeout);
        this.lang=data.lang;
        this.ready=true;
        this.starting=null;
        this.idle.arm();
        resolve();
        return;
      }
      const job=this.jobs.get(data.id);
      if(!job)return;
      const r=data.result;
      if(data.error||!Number.isFinite(r?.width)||!Number.isFinite(r?.height)||r.width<1||r.height<1||!Array.isArray(r.lines))
        return job.finish(Error(data.error||'文字识别结果无效'));
      const cleaned=r.lines.filter(line=>typeof line?.text==='string'&&line.text.trim()&&
        [line.x,line.y,line.w,line.h].every(Number.isFinite)&&line.w>0&&line.h>0)
        .map(line=>({...line,text:normalizeText(line.text)}));
      job.finish(null,{width:r.width,height:r.height,lines:cleaned});
    });
    child.stdout.on('data',chunk=>{if(this.child===child)try{lines.push(chunk);}catch(e){fail(e);}});
    child.on('error',fail);
    child.on('exit',()=>fail(Error('本机文字引擎已退出')));
    child.stdin.on('error',fail);
    return promise;
  }
  async extract({bytes,signal}){
    signal?.throwIfAborted();
    if(!Buffer.isBuffer(bytes)||bytes.length<8||bytes.length>24000000)throw Error('无效图片大小');
    await this.ensure();
    signal?.throwIfAborted();
    if(!this.ready||!this.child)throw Error('本机文字引擎已关闭');
    this.idle.cancel();
    const child=this.child,id=this.seq=this.seq%0xffffffff+1;
    const header=Buffer.allocUnsafe(8);
    header.writeUInt32LE(id);header.writeUInt32LE(bytes.length,4);
    return new Promise((resolve,reject)=>{
      const finish=(error,value)=>{
        if(!this.jobs.delete(id))return;
        clearTimeout(timer);
        signal?.removeEventListener('abort',abort);
        if(this.child===child)this.idle.arm();
        if(error)reject(error);else resolve(value);
      };
      const abort=()=>finish(signal.reason||Error('已取消识别'));
      const timer=setTimeout(()=>this.stop(Error('本机识别超时')),4500);
      this.jobs.set(id,{finish});
      signal?.addEventListener('abort',abort,{once:true});
      try{
        child.stdin.write(header);
        child.stdin.write(bytes);
      }catch(e){this.stop(e);}
    });
  }
  stop(error=Error('本机文字识别已停止')){
    this.idle.cancel();clearTimeout(this.timeout);
    const child=this.child;
    this.child=null;
    this.ready=false;
    this.starting?.reject(error);this.starting=null;
    for(const job of this.jobs.values())job.finish(error);
    child?.kill();
  }
}
module.exports={LocalText,normalizeText};
