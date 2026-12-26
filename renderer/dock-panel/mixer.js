'use strict';
// Only the open mixer owns a refresh timer. No session data is persisted.
window.createDockMixer=({api,el,button,deviceIcon,content,actions,status})=>{
  const refresh=button('刷新应用音量',()=>load(true),'icon',false);
  refresh.title='刷新应用音量';
  refresh.append(deviceIcon('refresh',17));
  actions.append(refresh);
  const output=el('div','mix-endpoint small'),label=el('span','ellipsis','正在读取音频输出…');
  output.append(deviceIcon('audio',15),label);
  const group=el('div','mix-group field');
  group.setAttribute('aria-label','应用音量');
  group.setAttribute('role','group');
  const message=el('div','empty mix-empty','正在读取应用音量…');
  message.setAttribute('role','status');
  group.append(message);
  content.append(output,group);

  const rows=new Map();
  let timer,closed=false,reading=false,pending=0,revision=0,dragging=false;
  async function save(row,key,value){
    status.textContent='';
    pending++;revision++;
    let result;
    try{result=await api.command({type:'mixSet',id:row.id,key,value});}
    catch{result={error:'暂时无法调节应用音量。'};}
    pending--;
    if(closed||!result?.error)return;
    status.textContent=result.error;
    if(!pending)void load(false);
  }
  function create(item){
    const root=el('div','mix-app'),art=el('span','mix-art');
    const body=el('div','mix-body'),top=el('div','mix-top'),track=el('div','slider');
    const name=el('strong','ellipsis'),amount=el('output'),input=el('input');
    input.type='range';input.min=0;input.max=100;input.step=1;
    const row={id:item.id};
    const mute=button('静音',()=>{
      paintMute(!row.muted);
      void save(row,'muted',row.muted);
    },'icon mix-mute',false);
    function paintMute(muted){
      row.muted=muted;
      root.dataset.muted=String(muted);
      mute.title=(muted?'取消静音':'静音')+' · '+name.textContent;
      mute.setAttribute('aria-label',name.textContent+' 静音');
      mute.setAttribute('aria-pressed',String(muted));
      mute.replaceChildren(deviceIcon(muted?'muted':'volume',17));
    }
    function paintVolume(){
      amount.textContent=input.value+'%';
      input.setAttribute('aria-valuetext',amount.textContent);
      input.style.setProperty('--fill',amount.textContent);
    }
    input.oninput=input.onchange=()=>{
      paintVolume();
      const value=Number(input.value);
      if(row.volume===value)return;
      row.volume=value;
      void save(row,'volume',value);
    };
    input.onpointerdown=e=>{dragging=true;input.setPointerCapture(e.pointerId);};
    input.onlostpointercapture=input.onpointerup=input.onpointercancel=()=>{dragging=false;};
    top.append(name,amount);track.append(input);body.append(top,track);
    root.append(art,body,mute);
    row.root=root;
    row.update=data=>{
      name.textContent=name.title=data.label;
      art.title=data.active?'音频会话活跃':'音频会话空闲';
      art.dataset.active=String(data.active);
      if(row.icon!==data.icon||row.label!==data.label){
        row.label=data.label;row.icon=data.icon;
        art.textContent=Array.from(data.label)[0].toUpperCase();
        if(data.icon){
          const img=el('img');
          img.alt='';img.draggable=false;
          img.onerror=()=>{if(img.isConnected)art.textContent=Array.from(data.label)[0].toUpperCase();};
          img.src=data.icon;
          art.replaceChildren(img);
        }
      }
      input.setAttribute('aria-label',data.label+' 音量');
      input.value=row.volume=data.volume;
      paintVolume();paintMute(data.muted);
    };
    return row;
  }
  function render(data){
    label.textContent=label.title=data.endpoint||'当前音频输出';
    const live=new Set(data.items.map(item=>item.id));
    for(const [id,row] of rows){
      if(!live.has(id)){row.root.remove();rows.delete(id);}
    }
    message.hidden=!!data.items.length;
    message.textContent='在应用中播放声音后，即可在这里调节音量。';
    // Keep existing sliders in place when active sessions change order.
    for(const item of data.items){
      let row=rows.get(item.id);
      if(!row){
        row=create(item);rows.set(item.id,row);group.append(row.root);
      }
      row.update(item);
    }
  }
  async function load(manual){
    if(closed||reading)return;
    clearTimeout(timer);
    const sample=revision;
    reading=true;
    try{
      if(pending||dragging)return;
      if(manual){refresh.setAttribute('aria-busy','true');status.textContent='';}
      const data=await api.command({type:'mixer'});
      if(closed||revision!==sample||dragging)return;
      if(!Array.isArray(data?.items))throw Error(data?.error||'暂时无法读取应用音量。');
      render(data);
    }catch(error){
      if(closed||revision!==sample||dragging)return;
      label.textContent='音频输出不可用';label.removeAttribute('title');
      for(const row of rows.values())row.root.remove();
      rows.clear();message.hidden=false;
      message.textContent=error.message||'请稍后刷新。';
    }finally{
      reading=false;
      refresh.removeAttribute('aria-busy');
      if(!closed)timer=setTimeout(()=>load(false),pending||dragging?600:3500);
    }
  }
  void load(false);
  return {destroy(){closed=true;clearTimeout(timer);}};
};
