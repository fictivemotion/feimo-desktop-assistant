'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {createHash,createPublicKey,verify,randomUUID}=require('node:crypto');
const publicKey=createPublicKey({key:Buffer.from('MCowBQYDK2VwAyEAhJ9p/p49YaWhWVy6Y8pWi4qN9AQC7fmWE+AwGjfTdh0=','base64'),type:'spki',format:'der'});
const upstream='https://api.github.com/repos/chanke17/KuroCat/releases/latest';
const channel='https://api.github.com/repos/fictivemotion/feimo-desktop-assistant/releases?per_page=25';
const DAY=86400000,MAX=12*1024*1024;
const valid=v=>typeof v==='string'&&/^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(v);
function compare(a,b){
  const A=a.split('.'),B=b.split('.');
  for(let i=0;i<3;i++)if(+A[i]!==+B[i])return +A[i]-B[i];
  return 0;
}
const digest=data=>createHash('sha256').update(data).digest('hex');
function verifyPackage(bytes,edition,key=publicKey){
  if(bytes.length>MAX)throw Error('更新包过大');
  const pkg=JSON.parse(bytes.toString('utf8'));
  if(!valid(pkg?.version)||pkg?.edition!==edition||typeof pkg.data!=='string'||typeof pkg.signature!=='string')throw Error('更新包不匹配');
  const data=Buffer.from(pkg.data,'base64');
  const header=Buffer.from(['FeiMoKeyboard/1',edition,pkg.version,digest(data)].join('\n'));
  if(data.length<1024||data.toString('ascii',0,2)!=='MZ'||!verify(null,header,key,Buffer.from(pkg.signature,'base64')))throw Error('桌宠更新签名无效');
  return {version:pkg.version,data};
}
async function request(fetcher,url,max,signal){
  const r=await fetcher(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),cache:'no-store',
    headers:{'User-Agent':'Feimo-Keyboard-Updater','Accept':!url.includes('/releases/assets/')?'application/vnd.github+json':'application/octet-stream'}});
  if(!r.ok||Number(r.headers?.get('content-length'))>max)throw Error('无法读取更新');
  const chunks=[];let length=0;
  for await(const piece of r.body){
    length+=piece.length;
    if(length>max)throw Error('超出更新大小限制');
    chunks.push(piece);
  }
  return Buffer.concat(chunks);
}
function candidate(releases,edition,base){
  if(!Array.isArray(releases))throw Error('无法读取版本列表');
  const choices=[];
  for(const r of releases){
    if(r.draft||r.prerelease||!Array.isArray(r.assets))continue;
    for(const item of r.assets){
      const m=/^Feimo-Keyboard-(\d+\.\d+\.\d+)-(community)-x64\.fmc$/.exec(item.name);
      if(!m||!valid(m[1])||m[2]!==edition||compare(m[1],base)<=0||item.size>MAX||!Number.isSafeInteger(item.id)||item.id<1)continue;
      choices.push({version:m[1],url:'https://api.github.com/repos/fictivemotion/feimo-desktop-assistant/releases/assets/'+item.id,digest:item.digest});
    }
  }
  return choices.sort((a,b)=>compare(b.version,a.version))[0];
}
class PetUpdates{
  constructor({dir,settings,edition,version,fetcher,notify}){
    Object.assign(this,{settings,edition,version,fetcher,notify});
    this.active=version;
    this.dir=path.join(dir,'updates');
    this.last=Number(settings.get('catUpdateCheckedAt',0))||0;
    this.message='';
  }
  enabled(){return this.settings.get('desktopPets',{}).autoUpdate===true;}
  state(){return {autoUpdate:this.enabled(),checking:!!this.pending,updateMessage:this.message,
    pendingVersion:this.staged||'',lastCheck:this.last,latestVersion:this.latest||''};}
  toggle(value,running){
    if(typeof value!=='boolean')throw Error('无效的更新设置');
    this.settings.set('desktopPets',{...this.settings.get('desktopPets',{}),autoUpdate:value});
    this.stop();this.message='';
    if(value&&running)this.schedule();
  }
  schedule(){
    clearTimeout(this.timer);
    if(!this.enabled()||!this.fetcher)return;
    const gap=Date.now()-this.last;
    const ms=gap>=0&&gap<DAY?Math.max(30000,DAY-gap):30000;
    this.timer=setTimeout(()=>this.check().catch(()=>{}),ms);
    this.timer.unref?.();
  }
  stop(){
    clearTimeout(this.timer);this.timer=null;this.controller?.abort();
  }
  check(){
    if(this.pending)return this.pending;
    const controller=this.controller=new AbortController();
    this.pending=this.load(controller.signal).catch(()=>{
      if(!controller.signal.aborted)this.message='检查或校验失败，继续使用当前版本';
    }).finally(()=>{
      this.pending=null;this.controller=null;
      if(!controller.signal.aborted){
        if(this.timer){
          clearTimeout(this.timer);
          this.timer=setTimeout(()=>this.check().catch(()=>{}),this.last&&Date.now()-this.last<60000?DAY:3600000);
          this.timer.unref?.();
        }
        this.notify?.();
      }
    });
    this.notify?.();
    return this.pending;
  }
  async load(signal){
    const meta=async url=>JSON.parse((await request(this.fetcher,url,4*1024*1024,signal)).toString('utf8'));
    const [official,feed]=await Promise.allSettled([meta(upstream),meta(channel)]);
    signal.throwIfAborted();
    const latest=String(official.value?.tag_name||'').replace(/^v/i,'');
    if(valid(latest))this.latest=latest;
    if(feed.status!=='fulfilled')throw Error('无法访问适配版本');
    const update=candidate(feed.value,this.edition,this.staged||this.active);
    if(update&&update.version!==this.settings.get('catUpdateFailed','')){
      const bytes=await request(this.fetcher,update.url,MAX,signal);
      if(update.digest&&update.digest!=='sha256:'+digest(bytes))throw Error('下载不完整');
      if(verifyPackage(bytes,this.edition).version!==update.version)throw Error('版本不一致');
      signal.throwIfAborted();
      await fs.mkdir(this.dir,{recursive:true});
      const temp=path.join(this.dir,randomUUID()+'.part');
      try{
        await fs.writeFile(temp,bytes,{flag:'wx'});
        signal.throwIfAborted();
        await fs.rename(temp,path.join(this.dir,'next.fmc'));
      }finally{await fs.rm(temp,{force:true});}
      this.staged=update.version;
    }
    this.message=this.staged?'已验证 '+this.staged+'，下次启动小猫时自动更新':
      update?'已回退，等待新版适配包':this.latest&&compare(this.latest,this.active)>0?'上游 '+this.latest+' 已发布，正在等待 FeiMo助手适配':'已是最新适配版';
    this.last=Date.now();
    this.settings.set('catUpdateCheckedAt',this.last);
  }
  async read(name){
    try{
      const filename=path.join(this.dir,name+'.fmc');
      const stat=await fs.lstat(filename);
      if(!stat.isFile()||stat.size>MAX)return null;
      const item=verifyPackage(await fs.readFile(filename),this.edition);
      if(compare(item.version,this.version)>0&&item.version!==this.settings.get('catUpdateFailed',''))return item;
    }catch{}
    return null;
  }
  async select(){
    const [next,installed]=await Promise.all([this.read('next'),this.read('current')]);
    if(next&&(!installed||compare(next.version,installed.version)>0))return {...next,trial:true};
    return installed;
  }
  async commit(item){
    this.active=item?.version||this.version;
    if(item?.trial){
      this.message='已自动更新到 '+item.version;
      this.staged='';
      await fs.rename(path.join(this.dir,'next.fmc'),path.join(this.dir,'current.fmc')).catch(()=>{});
    }
  }
  reject(item){
    this.settings.set('catUpdateFailed',item.version);
    this.staged='';this.message='新版启动失败，已回退到可用版本';
  }
}
module.exports={PetUpdates,verifyPackage,compare,candidate};
