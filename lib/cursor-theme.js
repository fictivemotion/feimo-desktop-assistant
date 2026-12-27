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
  async enable(style='black'){
    if(!['black','cuju','pearl','tumbleweed'].includes(style))throw Error('请选择黑球、蹴鞠球、白玉云纹珠或风滚草。');
    if(this.worker?.active&&this.worker.style===style)return;
    if(this.worker)await this.disable();
    // Restore the entire old family before asking Windows to adopt a new
    // one. Never capture a temporary animated cursor as the user's scheme.
    const args=['--owner',String(process.pid)];
    if(style==='black')args.push('--black');
    if(style==='pearl')args.push('--pearl');
    if(style==='tumbleweed')args.push('--tumbleweed');
    const child=spawn(this.file,args,{windowsHide:true,stdio:['pipe','pipe','ignore']});
    const worker=this.worker={child,style};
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
        const failed=()=>reject(Error('暂时无法使用所选指针，已保留系统指针。请检查恢复快捷键 Ctrl+Alt+Shift+K 是否被占用。'));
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
