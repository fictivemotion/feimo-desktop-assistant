'use strict';
const path=require('node:path');
const fs=require('node:fs');
const {Vault,parse}=require('./vault');
const {Entitlement,err}=require('./entitlement');
const index=require('./packs.json');
const {performance}=require('node:perf_hooks');
const models=Object.keys(index.profiles);
const has=id=>typeof id==='string'&&id.startsWith('zodiac-')&&models.includes(id.slice(7));
const errors={
  invalid_code:'激活码有误，请检查后重试。',seat_limit:'此码已绑定另一台电脑，请联系群管理员换绑。',
  invalid_request:'请检查激活码格式。',already_active:'本机已解锁整套十二岁兽。',revoked:'授权已撤销，请联系群管理员。',
  clock_skew:'系统时间不准确，请先同步 Windows 时钟。',rate_limited:'操作较频繁，稍等片刻再试。',
  identity:'无法安全保存授权，请检查 Windows 账户和数据目录权限。',signature:'授权回执校验失败，请检查客户端版本。',
  integrity:'文件校验未通过，请重新下载。',download:'资源下载中断，再试一次可继续下载。',
  expired:'试用已结束。输入激活码即可解锁全部十二只。',storage:'无法安全写入动画缓存，请检查目录。',
  unauthorized:'需要重新验证授权，请重试。',unavailable:'暂时无法连接授权服务，请检查网络后重试。'
};
function register(protocol){
  return {scheme:'feimo-zodiac',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}};
}
class Access{
  constructor({dir,electron,notify,auth,vault}){
    this.root=path.join(dir,'zodiac-v1');
    this.auth=auth||new Entitlement({dir:this.root,safeStorage:electron?.safeStorage});
    this.vault=vault||new Vault(path.join(this.root,'packs'),index);
    this.notify=notify;
    this.phase='';this.progress=0;this.message='';this.current='';this.running=false;
    if(electron?.session?.fromPartition){
      const session=electron.session.fromPartition('feimo-zodiac-view');
      this.protocol=session.protocol;
      this.protocol.handle('feimo-zodiac',req=>this.respond(req));
    }
    this.watch=setInterval(()=>this.check(),500);
    this.watch.unref?.();
  }
  status(){
    const state=this.auth.state();
    const remaining=state==='trial'?Math.max(0,Math.ceil((this.auth.deadline-performance.now())/1000)):0;
    return {state,remaining,phase:this.phase,percent:this.progress,message:this.message,
      selected:this.current,ready:[...this.vault.offsets.keys()],sizes:Object.fromEntries(
        models.map(k=>[k,Math.ceil(index.profiles[k].bytes/1048576)]))};
  }
  check(){
    if(this.closed||!this.host)return;
    const s=this.status();
    if(this.last!==s.state+s.remaining){
      this.last=s.state+s.remaining;
      if(s.state==='expired'&&this.auth.claim?.state==='trial')this.message=errors.expired;
      this.notify();
    }
    if(has(this.host.config.skin)&&!this.permitted(this.host.config.skin)&&!this.reverting&&!this.restoring){
      this.reverting=true;
      void this.revert().finally(()=>{this.reverting=false;});
    }
    if(s.state==='active'&&!this.running&&this.auth.deadline-performance.now()<5*60*1000&&Date.now()>(this.nextRefresh||0)){
      this.nextRefresh=Date.now()+120000;
      void this.command({verb:'refresh'});
    }
  }
  async qr(){
    const r=await fetch('https://www.shangancard.me/feimo-api/zodiac/group.png',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
    const n=Number(r.headers.get('content-length'));
    if(!r.ok||r.headers.get('content-type')!=='image/png'||!n||n>1024*1024)throw err();
    const b=Buffer.from(await r.arrayBuffer());
    if(b.length!==n||b.toString('hex',0,8)!=='89504e470d0a1a0a')throw err();
    return 'data:image/png;base64,'+b.toString('base64');
  }
  async respond(req){
    const parts=parse(req.url);
    if(!parts||req.method!=='GET'||!this.host||!this.host.config.enabled||
       this.host.config.skin!=='zodiac-'+parts[1]||!this.permitted(this.host.config.skin))return new Response(null,{status:403});
    try{
      const data=await this.vault.read(parts[1],parts[2],+parts[3],this.auth.material());
      if(!this.permitted('zodiac-'+parts[1]))throw err('unauthorized');
      return new Response(data,{headers:{'Content-Type':'image/webp','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}});
    }catch{return new Response(null,{status:404});}
  }
  permitted(skin){
    return has(skin)&&this.vault.offsets.has(skin.slice(7))&&['active','trial'].includes(this.auth.state());
  }
  bind(host){this.host=host;}
  async revert(){
    const host=this.host;
    return host.enqueue(async()=>{
      if(this.closed||!has(host.config.skin)||this.permitted(host.config.skin))return;
      const fallback=host.settings.get('zodiacReturn')||{};
      const skin=typeof fallback.skin==='string'&&!has(fallback.skin)&&
        (['shiba','tianyuan','shepherd','collie'].includes(fallback.skin)||host.images.some(e=>e.id===fallback.skin))?fallback.skin:'shiba';
      host.config={...host.config,skin,enabled:fallback.enabled!==false};
      host.save();await host.sync();host.emit();
    });
  }
  async restore(){
    const host=this.host,skin=host.config.skin;
    if(!has(skin))return;
    this.restoring=true;
    try{
      await this.auth.load();
      if(this.auth.state()!=='active')await this.auth.ask('status');
      if(!await this.vault.load(skin.slice(7))||!this.permitted(skin))throw err(this.auth.state()==='expired'?'expired':'unauthorized');
    }catch(e){this.message=errors[e.reason]||errors.unavailable;}
    finally{this.restoring=false;}
    if(this.closed||host.config.skin!==skin)return;
    if(!this.permitted(skin))await this.revert();
    else{await host.schedule();void this.command({verb:'refresh'});}
  }
  async command({verb,skin,code}){
    if(this.closed)return;
    if(verb==='cancel'){this.stopper?.abort();return;}
    if(!['use','trial','activate','refresh','initial'].includes(verb))return;
    const background=verb==='initial'||verb==='refresh';
    // A cold start can still be checking the saved device. Never discard a
    // deliberate activation if it races the first state notification.
    if(this.checking&&!background)await this.checking;
    if(this.closed||this.running)return;
    if(verb!=='refresh'&&verb!=='initial'&&!has(skin))throw err('not_found');
    if(verb==='initial'&&!fs.existsSync(this.auth.file))return;
    this.running=true;
    let done;
    if(background)this.checking=new Promise(resolve=>{done=resolve;});
    const ac=this.stopper=new AbortController();
    const show=phase=>{this.phase=phase;this.notify();};
    if(verb!=='initial'&&verb!=='refresh')this.current=skin;
    this.message='';this.progress=0;
    try{
      show('checking');
      await this.auth.load();
      if(verb==='initial'){
        if(this.auth.state()!=='active')await this.auth.ask('status','',ac.signal);
        return;
      }
      let state=this.auth.state();
      if(verb==='activate'){
        if(typeof code!=='string'||!/^[a-zA-Z0-9 -]{8,80}$/.test(code))throw err('invalid_code');
        state=await this.auth.ask('activate',code,ac.signal);
        if(state!=='active')throw err('invalid_code');
        this.message='已激活，十二只岁兽均可使用。';
      }else if(verb==='refresh'||!['active','trial'].includes(state)){
        state=await this.auth.ask('status','',ac.signal);
      }
      if(verb==='refresh')return;
      if(state==='expired')throw err('expired');
      if(state==='unused'&&verb!=='trial')throw err('unauthorized');
      const id=skin.slice(7);
      if(!await this.vault.load(id)){
        if(!this.auth.ticket)state=await this.auth.ask('status','',ac.signal);
        if(!this.auth.ticket||state==='expired')throw err('expired');
        show('downloading');
        await this.vault.download(id,this.auth.ticket,n=>{this.progress=n;this.notify();},ac.signal);
      }
      ac.signal.throwIfAborted();
      if(this.auth.state()==='unused'&&verb==='trial'){
        show('starting');
        state=await this.auth.ask('trial','',ac.signal);
      }
      ac.signal.throwIfAborted();
      if(!this.permitted(skin))throw err(this.auth.state()==='expired'?'expired':'unauthorized');
      if(!this.closed)await this.host.command({action:'set',patch:{skin,enabled:true}},this);
    }catch(e){
      if(!this.closed)this.message=ac.signal.aborted?'已取消。':e.code==='ENOSPC'?'磁盘空间不足，请清理后再试。':
        errors[e.reason]||(this.phase==='downloading'?errors.download:errors.unavailable);
    }finally{
      this.phase='';this.running=false;this.stopper=null;
      if(done){this.checking=null;done();}
      if(!this.closed){this.notify();this.check();}
    }
  }
  stop(){this.closed=true;clearInterval(this.watch);this.stopper?.abort();this.protocol?.unhandle('feimo-zodiac');}
}
module.exports={Access,has,register};
