'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn,execFile}=require('node:child_process'),readline=require('node:readline');
class RegionCapture{
 constructor(dir,{fixture=false}={}){
  this.dir=dir;this.jobs=new Map();this.seq=0;this.fixture=fixture;
  this.binary=__dirname.includes('app.asar')&&process.resourcesPath?
    path.join(process.resourcesPath,'desktop','FeimoRegion.exe'):
    path.join(__dirname,'../.native-build/capture-region-build/Release/FeimoRegion.exe');
 }
 // One short-lived process per selection. Keep the original bytes for OCR,
 // and only encode for the renderer once. Never re-grab after cancellation.
 async capture(bounds,{binary=false}={}){
  if(!this.fixture&&!fs.existsSync(this.binary))return this.legacy(bounds);
  const {x,y,width,height}=bounds;
  if(![x,y,width,height].every(n=>Number.isInteger(n)&&Math.abs(n)<=0x7fffffff)||
    width<=0||height<=0||width>16384||height>16384||width*height>64000000)throw Error('选区无效或过大');
  if(this.request)throw Error('正在读取当前选区');
  const header=Buffer.alloc(16);
  [x,y,width,height].forEach((num,i)=>header.writeInt32LE(num,4*i));
  const png=await new Promise((resolve,reject)=>{
   const worker=execFile(this.binary,this.fixture?['--fixture']:[],{
    windowsHide:true,encoding:'buffer',maxBuffer:24000000,timeout:5000
   },(err,bytes)=>{
    if(worker===this.request)this.request=null;
    if(err||bytes.length<24||bytes.readUInt32BE(0)!==0x89504e47||
      bytes.readUInt32BE(16)!==width||bytes.readUInt32BE(20)!==height)
     return reject(Error('未能获取选区，请缩小范围或重新截图'));
    resolve(bytes);
   });
   this.request=worker;
   worker.stdin.on('error',()=>{});
   worker.stdin.end(header);
  });
  return binary?png:'data:image/png;base64,'+png.toString('base64');
 }
 start(){if(this.child)return this.ready;const file=require('./native-script').nativeScript(path.join(__dirname,'capture-native.ps1'),this.dir);this.ready=new Promise((resolve,reject)=>{this.resolveReady=resolve;this.rejectReady=reject;});this.child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const child=this.child,resolveReady=this.resolveReady,rejectReady=this.rejectReady;
  readline.createInterface({input:child.stdout}).on('line',line=>{if(this.child!==child)return;try{const result=JSON.parse(line);if(result.ready){resolveReady();return;}const job=this.jobs.get(result.id);if(!job)return;this.jobs.delete(result.id);clearTimeout(job.timer);result.error?job.reject(Error(result.error)):job.resolve(result.image);}catch{}});
  child.stderr.on('data',()=>{});const closed=()=>{rejectReady(Error('原始像素截图服务未启动'));if(this.child!==child)return;this.child=null;for(const job of this.jobs.values()){clearTimeout(job.timer);job.reject(Error('截图服务已停止'));}this.jobs.clear();};child.on('exit',closed);child.on('error',closed);child.stdin.on('error',()=>{});return this.ready;
 }
 async legacy(bounds){await this.start();return new Promise((resolve,reject)=>{const id=++this.seq,timer=setTimeout(()=>{this.jobs.delete(id);reject(Error('截图超时，请重新选择'));},5000);this.jobs.set(id,{resolve,reject,timer});this.child.stdin.write(JSON.stringify({id,...bounds})+'\n');});}
 stop(){this.request?.kill();this.request=null;const child=this.child;this.child=null;this.rejectReady?.(Error('截图服务已停止'));for(const job of this.jobs.values()){clearTimeout(job.timer);job.reject(Error('截图服务已停止'));}this.jobs.clear();child?.kill();}
}
module.exports={RegionCapture};
