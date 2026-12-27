'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {performance}=require('node:perf_hooks');
const api='https://www.shangancard.me/feimo-api/zodiac/v1/';
const publicKey='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA+FwrmAhjsplOOvtHbdIn8vasdQo1BaNAv+EQQMpckvU=\n-----END PUBLIC KEY-----';
const states=['active','trial','unused','expired'];
const enc=b=>b.toString('base64url');
const decode=s=>Buffer.from(s,'base64url');
const err=(key='unavailable')=>Object.assign(new Error('授权服务暂时不可用。'),{reason:key});
const seconds=()=>Math.floor(Date.now()/1000);
async function machine(){
  if(process.platform!=='win32')throw err('identity');
  const {stdout}=await promisify(execFile)(path.join(process.env.SystemRoot||'C:\\Windows','System32','reg.exe'),
    ['query','HKLM\\SOFTWARE\\Microsoft\\Cryptography','/v','MachineGuid','/reg:64'],{windowsHide:true,timeout:4000});
  const guid=stdout.match(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i)?.[0];
  if(!guid)throw err('identity');
  return crypto.createHash('sha256').update('com.feimo.community/zodiac/device/v1\0'+guid.toLowerCase()).digest('hex');
}
function identity(){
  const keys=crypto.generateKeyPairSync('ed25519');
  return {device:keys.publicKey.export({format:'jwk'}).x,private:keys.privateKey.export({format:'jwk'})};
}
function request(action,id,install,code=''){
  const nonce=enc(crypto.randomBytes(16)),ts=seconds();
  const text=['feimo-zodiac-v1',action,id.device,ts,nonce,code,install].join('\n');
  const key=crypto.createPrivateKey({format:'jwk',key:id.private});
  const proof=enc(crypto.sign(null,Buffer.from(text),key));
  return {device:id.device,ts,nonce,proof,install,...(action==='activate'?{code}:{})};
}
function verify(msg,id,install,nonce,key=publicKey){
  if(!msg||typeof msg.payload!=='string'||msg.payload.length>4096||typeof msg.signature!=='string')throw err('signature');
  const bytes=decode(msg.payload);
  if(!crypto.verify(null,bytes,key,decode(msg.signature)))throw err('signature');
  const c=JSON.parse(bytes);
  if(c.v!==1||c.product!=='feimo-zodiac'||c.device!==id.device||c.install!==install||
     (nonce&&c.nonce!==nonce)||!states.includes(c.state)||!Number.isSafeInteger(c.iat)||
     !Number.isSafeInteger(c.exp)||c.exp>c.iat+86400||
     (c.state==='trial'&&(!Number.isSafeInteger(c.trialEnd)||c.exp!==c.trialEnd||c.exp>c.iat+60))||
     (['active','trial'].includes(c.state)&&(!c.key||decode(c.key).length!==32)))throw err('signature');
  return c;
}
class Entitlement {
  constructor({dir,safeStorage,fetcher=globalThis.fetch,machineId=machine,verifyKey=publicKey}){
    this.dir=dir;this.file=path.join(dir,'entitlement.dat');
    this.safe=safeStorage;this.fetch=fetcher;this.machine=machineId;this.key=verifyKey;
  }
  async load(){
    if(!this.started)this.started=this.init().catch(e=>{this.started=null;throw e;});
    await this.started;
  }
  async init(){
    if(!this.safe?.isEncryptionAvailable())throw err('identity');
    this.install=await this.machine();
    fs.mkdirSync(this.dir,{recursive:true});
    let saved;
    try{saved=JSON.parse(this.safe.decryptString(fs.readFileSync(this.file)));}catch{}
    if(saved?.id?.private?.kty==='OKP' && saved.id.device===saved.id.private.x && saved.install===this.install){
      this.id=saved.id;
      try{
        const c=verify(saved.proof,this.id,this.install,null,this.key);
        if(c.state==='active'&&c.iat<=seconds()+120&&seconds()>=saved.at-2&&c.exp>seconds()){
          this.set(c,saved.proof);
        }
      }catch{}
    }else this.id=identity();
    this.save();
  }
  save(){
    const b=this.safe.encryptString(JSON.stringify({id:this.id,install:this.install,at:seconds(),
      proof:this.claim?.state==='active'?this.proof:null}));
    const tmp=this.file+'.new';
    fs.writeFileSync(tmp,b,{mode:0o600});fs.renameSync(tmp,this.file);
  }
  set(c,proof){
    this.proof=proof;this.claim=c;
    this.deadline=performance.now()+Math.max(0,c.exp-seconds())*1000;
  }
  state(){
    const c=this.claim;
    if(!c)return 'unknown';
    if(c.state==='expired')return 'expired';
    if(c.exp<=seconds()+(this.skew||0)||performance.now()>=this.deadline||seconds()+120<c.iat)return c.state==='trial'?'expired':'unknown';
    return c.state;
  }
  material(){
    if(['active','trial'].includes(this.state()))return decode(this.claim.key);
    throw err('unauthorized');
  }
  async ask(action,code='',signal){
    await this.load();
    const req=request(action,this.id,this.install,code);
    const response=await this.fetch(api+action,{method:'POST',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(req),
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(16000)]):AbortSignal.timeout(16000)});
    if(+response.headers.get('content-length')>16384)throw err();
    const msg=await response.json();
    if(!response.ok)throw err(typeof msg?.error==='string'?msg.error:'unavailable');
    const c=verify(msg,this.id,this.install,req.nonce,this.key);
    if(Math.abs(seconds()-c.iat)>120)throw err('clock_skew');
    this.set(c,{payload:msg.payload,signature:msg.signature});
    this.deadline=performance.now()+Math.max(0,c.exp-c.iat)*1000;
    this.skew=c.iat-seconds();
    this.ticket=typeof msg.ticket==='string'?msg.ticket:'';
    this.save();
    return this.state();
  }
}
module.exports={Entitlement,verify,identity,request,api,err};
