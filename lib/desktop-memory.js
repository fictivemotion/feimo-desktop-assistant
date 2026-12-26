'use strict';

const path=require('node:path');
const os=require('node:os');
const {execFile}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {setTimeout:delay}=require('node:timers/promises');

const MiB=1024**2,GiB=1024**3;
const readable=value=>Number.isSafeInteger(value)&&value>=0;
const rounded=(value,places)=>Number(value.toFixed(places));
function released(bytes){
  if(bytes<=0)return '0 MB';
  if(bytes<MiB)return '<1 MB';
  return bytes>=GiB?rounded(bytes/GiB,2)+' GB':Math.floor(bytes/MiB)+' MB';
}
function usage(available,total){
  if(!readable(total)||!total||!readable(available)||available>total)return '内存用量暂不可用';
  const used=total-available;
  const unit=total>=GiB?GiB:MiB;
  return '已用 '+rounded(used/unit,1)+' / '+rounded(total/unit,1)+(unit===GiB?' GB':' MB')+' · '+Math.round(used/total*100)+'%';
}
function failure(error){
  const timeout=error?.killed&&error?.code!=='ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
  return [3,timeout?'内存清理超时':'内存清理未完成',usage(os.freemem(),os.totalmem())];
}
function result(raw){
  const {ok,mode,completed,before,after,total}=JSON.parse(raw);
  if(typeof ok!=='boolean'||!['system','user'].includes(mode)||!readable(completed)||
     !readable(total)||!total||![before,after].every(value=>readable(value)&&value<=total))
    throw Error('Invalid memory reading');
  const detail=usage(after,total);
  if(!ok||!completed){
    const title=mode==='user'&&!completed?'暂无可清理的最小化应用':'内存清理未完成';
    return [3,title,detail];
  }
  // Measure net available physical memory. Never add up working sets:
  // shared pages can be counted repeatedly and other apps may be allocating.
  const amount=released(Math.max(0,after-before));
  return [2,(mode==='user'?'后台已清理 ':'已清理 ')+amount,detail];
}

class DesktopMemory {
  constructor({electron,feedback,run=execFile,wait=delay,now=()=>performance.now()}){
    this.file=electron?.app?.isPackaged?path.join(process.resourcesPath,'desktop','FeimoMemory.exe')
      :path.join(__dirname,'../.native-build/desktop-memory-build/Release/FeimoMemory.exe');
    this.feedback=feedback;
    this.run=run;
    this.wait=wait;
    this.now=now;
  }
  invoke(signal){
    return new Promise((resolve,reject)=>{
      this.run(this.file,['--clean'],{signal,windowsHide:true,shell:false,encoding:'utf8',timeout:12000,maxBuffer:4096},
        (error,stdout)=>error?reject(error):resolve(stdout));
    });
  }
  async start(){
    if(this.closed||this.active)return;
    const operation=new AbortController();
    this.active=operation;
    const {signal}=operation;
    try{
      const start=this.now();
      this.feedback(1,'正在清理内存','');
      this.showing=true;
      let message;
      try{message=result(await this.invoke(signal));}
      catch(error){
        if(signal.aborted)return;
        message=failure(error);
      }
      // Match the native double-click guard. A quick no-op or helper failure
      // still leaves time to see the avatar's motion, without polling.
      const remaining=1150-(this.now()-start);
      if(remaining>0)await this.wait(remaining,undefined,{signal});
      if(!signal.aborted)this.feedback(...message);
    }catch{
      if(!signal.aborted)this.cancel();
    }finally{
      if(this.active===operation)this.active=null;
    }
  }
  cancel(){
    this.active?.abort();
    this.active=null;
    if(this.showing){
      this.showing=false;
      try{this.feedback(0,'','');}catch{}
    }
  }
  stop(){
    this.closed=true;
    this.cancel();
  }
}

module.exports={DesktopMemory,result};
