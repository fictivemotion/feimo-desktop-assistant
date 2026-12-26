'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');

// A single guard owns the complete temporary scheme. It keeps the original
// cursors alive and restores them on IPC close, owner exit, or emergency key.
class PointerTheme {
  constructor(onRestore, file=process.defaultApp && !__dirname.includes('app.asar') ? path.join(__dirname,'../.native-build/desktop-cursor-build/Release/FeimoPointer.exe') : path.join(process.resourcesPath||'','desktop','FeimoPointer.exe')){
    this.file=file;
    this.onRestore=onRestore;
  }
  async enable(){
    if(this.worker?.active)return;
    if(this.worker)await this.disable();
    const child=spawn(this.file,['--owner',String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    const worker=this.worker={child};
    child.stdin.on('error',()=>{});
    const lines=createInterface({input:child.stdout});
    worker.done=new Promise(resolve=>{
      child.once('close',code=>{
        if(this.worker===worker)this.worker=null;
        if(worker.active&&!worker.stopping)this.onRestore?.(code);
        resolve(code);
      });
    });
    try{
      await new Promise((resolve,reject)=>{
        const failed=()=>reject(Error('暂时无法使用黑点指针，已保留系统指针。请检查恢复快捷键是否被占用。'));
        const timeout=setTimeout(failed,4500);
        child.once('error',failed);
        worker.done.then(()=>{clearTimeout(timeout);if(!worker.active)failed()});
        lines.once('line',line=>{
          clearTimeout(timeout);
          if(line!=='READY'||worker.stopping)return failed();
          worker.active=true;
          resolve();
        });
      });
    }catch(error){
      await this.disable();throw error;
    }
  }
  async disable(){
    const worker=this.worker;
    if(!worker)return;
    worker.stopping=true;
    worker.child.stdin.end('stop\n');
    // Never kill a worker that might be restoring a user's cursor handles.
    if(await worker.done===15)throw Error('请在 Windows 鼠标设置中重新应用当前指针方案。');
  }
}
module.exports={PointerTheme};
