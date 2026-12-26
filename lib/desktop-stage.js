'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');

function helperPath(electron){
  if(electron?.app?.isPackaged)return path.join(process.resourcesPath,'desktop','FeimoStage.exe');
  return path.join(__dirname,'../.native-build/desktop-stage-build/Release/FeimoStage.exe');
}
let allow;
function foreground(pid){
  if(process.platform!=='win32'||!Number.isInteger(pid)||pid<=0)return;
  // Transfer the permission from the Dock click only to the new helper.
  allow??=require('koffi').load('user32.dll').func('int AllowSetForegroundWindow(uint32_t)');
  allow(pid);
}

class DesktopStage {
  constructor({electron,executable,launch=spawn,grant=foreground}={}){
    this.executable=executable||helperPath(electron);
    const profile=electron?.app?.getPath?.('userData');
    // App exclusions belong to this edition's local profile, not Dock pins.
    this.preferences=profile&&path.isAbsolute(profile)?path.join(profile,'stage-exclusions.txt'):null;
    this.launch=launch;
    this.grant=grant;
    this.current=null;
    this.stopped=false;
    this.flat=false;
  }
  show(point){
    if(this.stopped)return Promise.resolve();
    if(this.current)return this.close();
    const coordinates=[point?.x,point?.y];
    const args=coordinates.every(n=>Number.isFinite(n)&&Math.abs(n)<=0x3fffffff)?
      coordinates.map(n=>String(Math.round(n))):[];
    if(this.flat)args.push('--flat');
    if(this.preferences)args.push('--preferences',this.preferences);
    let child;
    try{
      child=this.launch(this.executable,args,{windowsHide:true,stdio:['pipe','ignore','ignore']});
    }catch{return Promise.reject(Error('台前调度启动失败，请检查安装文件。'));}
    const session={child,closing:false};
    this.current=session;
    session.done=new Promise((resolve,reject)=>{
      const finish=ok=>{
        if(this.current!==session)return;
        this.current=null;
        clearTimeout(session.watchdog);
        if(ok||session.closing)resolve();
        else reject(Error('台前调度暂不可用，请重试。'));
      };
      child.once('error',()=>finish(false));
      child.once('close',code=>{
        // Retry once in flat mode if native presentation fails.
        if(this.current===session&&!session.closing&&!this.stopped&&!this.flat&&
            typeof code==='number'&&(code>>>0)>=0xc0000000){
          this.flat=true;this.current=null;
          resolve(this.show(point));
        }else finish(code===0);
      });
      child.stdin?.on('error',()=>{});
    });
    try{this.grant(child.pid);}catch{}
    return session.done;
  }
  close(){
    const session=this.current;
    if(!session)return Promise.resolve();
    if(!session.closing){
      session.closing=true;
      session.watchdog=setTimeout(()=>session.child.kill(),850);
      session.watchdog.unref?.();
      session.child.stdin?.end();
    }
    return session.done;
  }
  stop(){
    this.stopped=true;
    const session=this.current;
    if(session){session.closing=true;session.child.kill();}
  }
}
module.exports={DesktopStage};
