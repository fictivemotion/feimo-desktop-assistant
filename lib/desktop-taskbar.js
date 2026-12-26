'use strict';

const {spawn}=require('node:child_process');
const path=require('node:path');

// Keep the Explorer visibility lease independent of the Dock's visibility.
// In particular, a maximized app, a screenshot or a lock must not release it.
class TaskbarGuard {
  constructor(dll,launch=spawn){
    this.launch=launch;
    const local=path.resolve(__dirname,'../.native-build/desktop-native-build/Release');
    this.executable=path.join(path.dirname(dll)===local?
      path.resolve(local,'../../desktop-tray-build/Release'):path.dirname(dll),'FeimoTray.exe');
    this.desired='';
  }
  update(x,y){
    const request='edge\t'+process.pid+'\t'+x+'\t'+y;
    if(request===this.desired)return;
    this.desired=request;
    this.restart();
  }
  stop(){
    this.desired='';
    this.restart();
  }
  restart(){
    clearTimeout(this.timer);
    this.failures=0;
    if(this.child){
      // Wait for the old helper to restore its monitor before acquiring another.
      if(!this.child.stdin?.writableEnded)this.child.stdin?.end('\n');
    }else if(this.desired)this.start();
  }
  start(){
    const request=this.desired;
    let child;
    try{
      // A non-detached Windows child belongs to libuv's kill-on-close job.
      // It must outlive a crashed parent long enough to restore the shell.
      child=this.launch(this.executable,[],{stdio:['pipe','pipe','ignore'],windowsHide:true,shell:false,detached:true});
    }catch{return this.retry();}
    this.child=child;
    const done=()=>{
      if(this.child!==child)return;
      this.child=null;
      if(!this.desired)return;
      if(this.desired!==request||child.stdin?.writableEnded)this.start();
      else this.retry();
    };
    child.once('error',done);
    child.once('close',done);
    child.stdout?.on('error',()=>{});
    child.stdout?.resume();
    child.stdin?.on('error',()=>{});
    child.stdin?.write(request+'\n');
  }
  retry(){
    if(this.failures>=3)return;
    this.timer=setTimeout(()=>this.start(),1000*(++this.failures));
    this.timer.unref();
  }
}
module.exports={TaskbarGuard};
