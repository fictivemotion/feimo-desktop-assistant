'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn,execFile}=require('node:child_process');
const {LocalText}=require('./capture-text');
// An existing user-owned Ollama is reused. Only the process started here is
// stopped with Feimo; models never live inside the installer or repository.
class CaptureRuntime{
 constructor({fetcher=fetch,text=new LocalText(),base=path.join(process.env.LOCALAPPDATA||'', 'FeimoCommunity','model-runtime')}={}){this.text=text;this.cache=new WeakMap();this.fetcher=fetcher;this.base=base;this.child=null;this.pending=null;this.fast=new(require('./capture-fast').FastOcr)(path.join(this.base,'rapid'));}
 warmText(){
  // Only load a recognizer here. Image bytes are sent after a user command.
  void Promise.resolve().then(()=>this.text.ensure()).catch(()=>{});
 }
 async extractFast(cfg,request){
  const {kind,bytes,signal,onProgress}=request;
  signal?.throwIfAborted();
  if((kind==='text'||kind==='translate')&&!request.precise){
   // The host owns the exact PNG Buffer for one selection. Edits, resizing
   // or a new screenshot each create a different key, never a stale reuse.
   let result=this.cache.get(bytes);
   if(!result){
    onProgress?.('正在提取文字…');
    try{
     result=await this.text.extract({bytes,signal});
    }catch{
     signal?.throwIfAborted();
    }
    signal?.throwIfAborted();
    if(result?.lines.length)this.cache.set(bytes,result);
   }
   if(result?.lines.length)return kind==='translate'?result:result.lines.map(line=>line.text).join('\n');
  }
  // Advanced extraction, tables and formulae keep their original engines.
  return this.fastFor(cfg).extract(request);
 }
 async ping(url){try{const r=await this.fetcher(url.replace(/\/v1\/?$/,'')+'/api/tags',{signal:AbortSignal.timeout(1500)});return r.ok?await r.json():null;}catch{return null;}}
 fastFor(cfg){if(cfg.fastRuntime&&path.resolve(cfg.fastRuntime)!==path.resolve(this.fast.base)){this.fast.stop();this.fast=new(require('./capture-fast').FastOcr)(cfg.fastRuntime);}return this.fast;}
 async ensure(cfg){if(cfg.backend==='rapid')return this.fastFor(cfg).ensure();if(cfg.backend!=='xiaomi'||cfg.transport!=='ollama')return;if(this.pending)return this.pending;this.pending=this._ensure(cfg);try{return await this.pending;}finally{this.pending=null;}}
 async _ensure(cfg){let state=await this.ping(cfg.localUrl);if(!state){const u=new URL(cfg.localUrl),exe=path.join(this.base,'ollama','ollama.exe');if(!['127.0.0.1','localhost'].includes(u.hostname)||u.port!=='11434'||!fs.existsSync(exe))throw Error('本机 OCR 服务未启动，请先按设置中的部署指引下载模型');if(!this.child){fs.mkdirSync(this.base,{recursive:true});this.child=spawn(exe,['serve'],{windowsHide:true,stdio:'ignore',env:{...process.env,OLLAMA_HOST:'127.0.0.1:11434',OLLAMA_MODELS:path.join(this.base,'models'),OLLAMA_KEEP_ALIVE:'5m',OLLAMA_VULKAN:'1'}});this.child.on('error',()=>{});this.child.on('exit',()=>{this.child=null;});}for(let i=0;i<30&&!state;i++){await new Promise(r=>setTimeout(r,200));state=await this.ping(cfg.localUrl);}}
 if(!state)throw Error('本机 OCR 服务启动失败');if(!state.models?.some(m=>m.name===cfg.localModel||m.model===cfg.localModel))throw Error('本机未下载 '+cfg.localModel+'，请先下载模型');return true;}
 async status(cfg){if(cfg.backend==='rapid'){
   const status=await this.fastFor(cfg).status();
   if(this.text.ready)return {...status,ready:true,connected:true,model:'Windows OCR · '+this.text.lang};
   return status;
  }const installed=fs.existsSync(path.join(this.base,'ollama','ollama.exe'));const state=await this.ping(cfg.localUrl);return{installed,connected:!!state,ready:!!state?.models?.some(m=>m.name===cfg.localModel||m.model===cfg.localModel),model:cfg.localModel};}
 stop(){this.text.stop();this.cache=new WeakMap();this.fast.stop();const child=this.child;this.child=null;if(child){if(process.platform==='win32')execFile(path.join(process.env.WINDIR||'C:/Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>{});else child.kill();}}
}
module.exports={CaptureRuntime};
