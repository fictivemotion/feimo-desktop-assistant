'use strict';

const path=require('node:path');
const {execFile}=require('node:child_process');

const errors={
  brightness:'无法调整亮度。请检查 Windows 显示设置或显示器的 DDC/CI 开关。',
  audio:'无法切换音频输出，请在 Windows 声音设置中选择设备。',
  wifi:'未能切换 Wi-Fi，请检查飞行模式、无线电权限或硬件开关。',
  bluetooth:'未能切换蓝牙，请检查无线电权限或蓝牙适配器。',
  network:'尚未确认网络连接，请在 Windows Wi-Fi 设置中检查信号或登录要求。',
  bluetoothDevice:'无法打开 Windows 蓝牙设置。',
};
function helperPath(electron){
  return electron?.app?.isPackaged?
    path.join(process.resourcesPath,'desktop','FeimoDevices.exe'):
    path.join(__dirname,'../.native-build/desktop-devices-build/Release/FeimoDevices.exe');
}
const clean=value=>typeof value==='string'?Array.from(value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').trim()).slice(0,160).join(''):'';
function rows(raw,limit){
  const result=[],seen=new Set();
  for(const row of Array.isArray(raw)?raw:[]){
    const label=clean(row?.label);
    if(!label||typeof row.id!=='string'||!/^[a-f0-9]{32}$/.test(row.id)||seen.has(row.id))continue;
    seen.add(row.id);
    result.push({id:row.id,label,active:row.active===true});
    if(result.length>=limit)break;
  }
  return result.sort((a,b)=>Number(b.active)-Number(a.active));
}
function radio(data,name,limit){
  const enabled=typeof data?.enabled==='boolean'?data.enabled:null;
  const message=clean(data?.message)||(enabled==null?'无法读取'+name+'状态，请打开 Windows 设置。':'');
  return {enabled,items:rows(data?.items,limit),...(message?{message}:{})};
}
function snapshot(text){
  // The helper writes four independent JSON lines. Keep completed branches on
  // timeout, but never pass raw native diagnostics or unexpected fields to IPC.
  const data=Object.create(null);
  for(const line of text.split('\n')){
    if(!line.trim())continue;
    try{
      const value=JSON.parse(line);
      for(const key of ['brightness','audio','wifi','bluetooth']){
        if(value&&Object.hasOwn(value,key))data[key]=value[key];
      }
    }catch{}
  }
  const brightness=Number.isInteger(data.brightness)&&data.brightness>=0&&data.brightness<=100?data.brightness:-1;
  const audio=rows(data.audio,128);
  return {
    brightness,audio,wifi:radio(data.wifi,' Wi-Fi ',256),bluetooth:radio(data.bluetooth,'蓝牙',128),
    ...(brightness<0?{brightnessMessage:'亮度不可用，请检查内置屏幕驱动或主显示器的 DDC/CI 开关。'}:{}),
    ...(!audio.length?{audioMessage:'没有可用的音频输出，请检查 Windows 声音设置。'}:{}),
  };
}
function mixerSnapshot(text){
  let data;
  try{data=JSON.parse(text);}catch{}
  if(data?.ok!==true||!Array.isArray(data.items))throw Error('暂时无法读取应用音量，请检查音频输出后刷新。');
  const items=[],seen=new Set();
  for(const item of data.items){
    const label=clean(item?.label);
    if(!label||/[\\\/]/.test(label)||typeof item.id!=='string'||!/^[a-f0-9]{32}$/.test(item.id)||seen.has(item.id)||
       !Number.isInteger(item.volume)||item.volume<0||item.volume>100||typeof item.muted!=='boolean')continue;
    seen.add(item.id);
    const icon=typeof item.icon==='string'&&item.icon.length<=65536&&
      /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(item.icon)?item.icon:'';
    items.push({id:item.id,label,volume:item.volume,muted:item.muted,active:item.active===true,icon});
    if(items.length===128)break;
  }
  return {items,endpoint:clean(data.endpoint)};
}
function argument(state,key,value){
  if(!state)return;
  if(key==='brightness'&&state.brightness>=0&&Number.isFinite(value)&&value>=0&&value<=100)
    return String(Math.round(value));
  if((key==='wifi'||key==='bluetooth')&&state[key].enabled!==null&&typeof value==='boolean')
    return value?'1':'0';
  const listed=key==='audio'?state.audio:key==='network'&&state.wifi.enabled!==false?state.wifi.items:
    key==='bluetoothDevice'?state.bluetooth.items:[];
  if(typeof value==='string'&&listed.some(row=>row.id===value))return value;
}

class DesktopDevices {
  constructor({electron,executable,run=execFile}={}){
    this.electron=electron;
    this.executable=executable||helperPath(electron);
    this.run=run;
    this.session=new AbortController();
    this.last=null;
    this.read=null;
    this.pending=false;
    this.mixerWrites=new Map();
    this.resetMixer();
  }
  invoke(args,timeout){
    return new Promise(resolve=>{
      const options={encoding:'utf8',windowsHide:true,timeout,maxBuffer:1024*1024,signal:this.session.signal};
      try{
        this.run(this.executable,args,options,(error,stdout)=>{
          if(this.session.signal.aborted||error&&args[0]!=='state')return resolve('');
          resolve(typeof stdout==='string'?stdout:'');
        });
      }catch{resolve('');}
    });
  }
  async state(){
    if(this.session.signal.aborted)return snapshot('');
    // Only combine in-flight reads. An explicit refresh always gets the current
    // hardware state, even immediately after changing headphones or networks.
    if(!this.read){
      const read=this.invoke(['state'],2900).then(snapshot);
      this.read=read;
      read.then(value=>{
        if(this.read===read){this.last=value;this.read=null;}
      });
    }
    return structuredClone(await this.read);
  }
  resetMixer(){
    this.mixRead=null;
    this.mixIds=new Set();
  }
  async mixer(){
    if(this.session.signal.aborted)throw Error('控制中心已关闭。');
    if(!this.mixRead){
      const read=this.invoke(['mixer'],3500).then(mixerSnapshot);
      this.mixRead=read;
      read.then(data=>{
        if(this.mixRead===read)this.mixIds=new Set(data.items.map(item=>item.id));
      },()=>{
        if(this.mixRead===read)this.mixIds.clear();
      }).finally(()=>{if(this.mixRead===read)this.mixRead=null;});
    }
    return structuredClone(await this.mixRead);
  }
  async mixSet(id,key,value){
    const valid=key==='volume'?Number.isInteger(value)&&value>=0&&value<=100:
      key==='muted'&&typeof value==='boolean';
    if(!valid||!this.mixIds.has(id)||this.session.signal.aborted)throw Error('音频会话已变化，请刷新列表。');
    const action=key==='volume'?'mixVolume':'mixMute';
    const token=id+action;
    // One helper per control at a time. Always commit the last drag sample,
    // including when the panel is dismissed just after pointer-up.
    const active=this.mixerWrites.get(token);
    if(active){active.next=value;return active.done;}
    const write={next:value};
    this.mixerWrites.set(token,write);
    write.done=this.flushMixer(write,action,id,token);
    return write.done;
  }
  async flushMixer(write,action,id,token){
    try{
      while(write.next!==undefined&&!this.session.signal.aborted){
        const value=write.next;
        write.next=undefined;
        const start=Date.now();
        const text=await this.invoke([action,id,String(Number(value))],3000);
        let ok=false;
        try{ok=JSON.parse(text).ok===true;}catch{}
        if(!ok)throw Error('应用音量未能更新，请检查应用是否仍在运行。');
        const wait=90-(Date.now()-start);
        if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
        if(write.next===value)break;
      }
    }finally{this.mixerWrites.delete(token);}
  }
  async set(key,value){
    if(this.session.signal.aborted)throw Error('控制中心已关闭。');
    if(this.pending)throw Error('请等待当前设备操作完成。');
    const arg=argument(this.last,key,value);
    if(arg===undefined)throw Error('该设备当前不可用，请刷新列表后再试。');
    this.pending=true;
    if(key==='audio')this.resetMixer();
    try{
      if(key==='bluetoothDevice'){
        // Paired devices use different Windows profiles. There is no universal
        // public API to force arbitrary paired peripherals to connect.
        try{await this.electron.shell.openExternal('ms-settings:bluetooth');return true;}
        catch{throw Error(errors.bluetoothDevice);}
      }
      const timeout=key==='network'?14000:key==='wifi'||key==='bluetooth'?42000:5000;
      const response=await this.invoke([key,arg],timeout);
      if(this.session.signal.aborted)throw Error('控制中心已关闭。');
      try{if(JSON.parse(response)?.ok===true)return true;}catch{}
      if(key==='audio'){
        try{await this.electron.shell.openExternal('ms-settings:sound');}catch{}
      }
      throw Error(errors[key]);
    }finally{
      this.pending=false;
      this.read=null;
      this.last=null;
    }
  }
  stop(){
    this.session.abort();
    this.resetMixer();
    this.last=null;
    this.read=null;
  }
}

module.exports={DesktopDevices};
