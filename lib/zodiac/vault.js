'use strict';
const fs=require('node:fs');
const fsp=fs.promises;
const path=require('node:path');
const crypto=require('node:crypto');
const {api,err}=require('./entitlement');
const {Readable,Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const MAGIC='FMZ1',HEAD=4+24*24*4;
async function digest(file){
  const h=crypto.createHash('sha256');
  for await(const b of fs.createReadStream(file))h.update(b);
  return h.digest('hex');
}
const parse=url=>/^feimo-zodiac:\/\/atlas\/([a-z]+)\/([a-zA-Z]+)\/v(0[0-9]|1[0-9]|2[0-3])\.webp$/.exec(url);
class Vault{
  constructor(dir,index,fetcher=globalThis.fetch){
    this.dir=dir;this.index=index;this.fetch=fetcher;this.offsets=new Map();
  }
  file(id){
    if(!Object.hasOwn(this.index.profiles,id))throw err('not_found');
    return path.join(this.dir,id+'-'+this.index.profiles[id].sha256.slice(0,12)+'.fmz');
  }
  async load(id){
    const file=this.file(id),spec=this.index.profiles[id];
    let stat;try{stat=await fsp.lstat(file);}catch{return false;}
    if(!stat.isFile()||stat.size!==spec.bytes)return false;
    if(this.offsets.get(id)?.mtime===stat.mtimeMs)return true;
    if(await digest(file)!==spec.sha256)return false;
    const handle=await fsp.open(file,'r');
    try{
      const header=Buffer.alloc(HEAD);
      if((await handle.read(header,0,HEAD,0)).bytesRead!==HEAD||header.toString('ascii',0,4)!==MAGIC)return false;
      const offsets=[HEAD];
      for(let n=0;n<576;n++){
        const len=header.readUInt32LE(4+4*n);
        if(len<40||len>4194304)return false;
        offsets.push(offsets[n]+len);
      }
      if(offsets[576]!==stat.size)return false;
      this.offsets.set(id,{offsets,mtime:stat.mtimeMs});return true;
    }finally{await handle.close();}
  }
  async download(id,ticket,progress,signal){
    const file=this.file(id),tmp=file+'.partial',spec=this.index.profiles[id];
    await fsp.mkdir(this.dir,{recursive:true});
    if(await this.load(id))return;
    for(let attempt=0;attempt<3;attempt++){
      signal.throwIfAborted();
      const st=await fsp.lstat(tmp).catch(()=>null);
      if(st&&!st.isFile())throw err('storage');
      let offset=st?.size||0;
      try{
        if(offset!==spec.bytes){
          if(offset>spec.bytes)offset=0;
          const r=await this.fetch(api+'assets/'+spec.sha256.slice(0,12)+'/'+id+'.fmz',{
            redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(1200000)]),
            headers:{Authorization:'Bearer '+ticket,...(offset?{Range:'bytes='+offset+'-'}:{})}
          });
          if(r.status===200)offset=0;
          else if(r.status!==206||r.headers.get('content-range')!=='bytes '+offset+'-'+(spec.bytes-1)+'/'+spec.bytes){
            await r.body?.cancel();throw err(r.status===403?'unauthorized':'download');
          }
          if(+r.headers.get('content-length')!==spec.bytes-offset){await r.body?.cancel();throw err('download');}
          let last=-1;
          const count=new Transform({transform(chunk,_,done){
            offset+=chunk.length;
            if(offset>spec.bytes)return done(err('integrity'));
            const p=Math.floor(100*offset/spec.bytes);
            if(last!==p){last=p;progress(p);}
            done(null,chunk);
          }});
          await pipeline(Readable.fromWeb(r.body),count,fs.createWriteStream(tmp,{flags:offset?'a':'w',mode:0o600}),{signal});
        }
        if(offset!==spec.bytes)throw err('download');
        if(await digest(tmp)!==spec.sha256){await fsp.unlink(tmp);throw err('integrity');}
        await fsp.rename(tmp,file);
        if(!await this.load(id))throw err('integrity');
        return;
      }catch(e){
        if(attempt===2||signal.aborted||e.reason==='unauthorized'||e.code==='ENOSPC')throw e;
        await new Promise(r=>setTimeout(r,800*(attempt+1)));
      }
    }
  }
  async read(id,action,view,key){
    const i=this.index.keys.indexOf(action);
    if(i<0||!Number.isInteger(view)||view<0||view>=24)throw err('not_found');
    const offsets=this.offsets.get(id)?.offsets;
    if(!offsets)throw err('unauthorized');
    const n=i*24+view,start=offsets[n],len=offsets[n+1]-start;
    const handle=await fsp.open(this.file(id),'r');
    try{
      const buf=Buffer.alloc(len);
      if((await handle.read(buf,0,len,start)).bytesRead!==len)throw err('integrity');
      const dc=crypto.createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));
      dc.setAAD(Buffer.from('feimo-zodiac-v1/'+id+'/'+action+'/v'+String(view).padStart(2,'0')+'.webp'));
      dc.setAuthTag(buf.subarray(-16));
      return Buffer.concat([dc.update(buf.subarray(12,-16)),dc.final()]);
    }finally{await handle.close();}
  }
}
module.exports={Vault,parse};
