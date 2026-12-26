'use strict';
(() => {
  const api=window.api;
  const $=id=>document.getElementById(id);
  const panel=$('panel'),content=$('content'),actions=$('actions'),menu=$('menu');
  const labels={home:'FeiMo助手',library:'应用库',quickSettings:'控制中心',schedule:'日历',notifications:'通知中心',running:'系统托盘',folder:'文件夹',toast:'新通知'};
  const title=$('name'),rename=$('rename'),folderLabel=$('folder-label'),back=$('back');
  let state,month,menuOpener,lastHeight=0,limit=560,adjusting=false,queued,drag=null;
  let devicePage='',saving=false,dragFrame=0,chat,library,mixer;
  const el=(tag,cls,text)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!==undefined)node.textContent=text;
    return node;
  };
  const icon=(name,size=16)=>ReiconFilled.create(name,size);
  const dayKey=date=>[date.getFullYear(),date.getMonth(),date.getDate()].join('-');
  function button(label,action,cls,showLabel=true){
    const b=el('button',cls,showLabel?label:undefined);
    b.type='button';
    b.setAttribute('aria-label',label);
    b.dataset.focus=label;
    b.onclick=()=>typeof action==='function'?action():void command(action);
    return b;
  }
  function glyph(name,label,action){
    const b=button(label,action,'icon',false);
    b.title=label;
    b.append(icon(name,17));
    return b;
  }
  async function command(value){
    const id=state?.id;
    if(value.type!=='resize')$('status').textContent='';
    try{
      const result=await api.command(value);
      if(result?.error)throw Error(result.error);
      return true;
    }catch(error){
      if(id===state?.id&&value.type!=='resize')$('status').textContent=error?.message||'暂时无法完成这项操作';
      return false;
    }
  }
  function measure(){
    if(panel.hidden)return;
    const height=Math.max(1,Math.min(limit,Math.ceil(panel.offsetHeight)+20));
    if(height===lastHeight)return;
    lastHeight=height;
    void command({type:'resize',height});
  }
  new ResizeObserver(measure).observe(panel);
  function empty(glyphName,label){
    const node=el('div','empty');
    node.append(icon(glyphName,25),el('span','',label));
    return node;
  }
  const deviceNames={wifi:'Wi-Fi',bluetooth:'蓝牙',audio:'音频输出',mixer:'音量合成器'};
  const artwork={
    wifi:'M2 8.3a15.3 15.3 0 0 1 20 0 M5.4 11.9a10.3 10.3 0 0 1 13.2 0 M8.7 15.5a5.2 5.2 0 0 1 6.6 0 M12 19h.01',
    bluetooth:'M5.8 6.2 17.9 17 11.5 22V2l6.4 5L5.8 17.8',
    audio:'M3 14v-2a9 9 0 0 1 18 0v2 M3 14a2 2 0 0 1 2-2h2v8H5a2 2 0 0 1-2-2z M21 14a2 2 0 0 0-2-2h-2v8h2a2 2 0 0 0 2-2z',
    mixer:'M5 3v4m0 4v10M12 3v10m0 4v4M19 3v5m0 4v9M3 7h4v4H3z M10 13h4v4h-4z M17 8h4v4h-4z',
    muted:'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
    refresh:'M20 5v5h-5 M4 19v-5h5 M4 9a8.4 8.4 0 0 1 15.7.8 M20 15a8.4 8.4 0 0 1-15.7-.8',
    volume:'M3 9h4l5-4v14l-5-4H3z M16 9a4.4 4.4 0 0 1 0 6 M19 6a8.5 8.5 0 0 1 0 12',
    brightness:'M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
    display:'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM12 17v4m-4 0h8',
    power:'M12 2v9M6.2 5.3a9 9 0 1 0 11.6 0',
    chevron:'m9 5 7 7-7 7',
  };
  function deviceIcon(name,size=19){
    const ns='http://www.w3.org/2000/svg';
    const art=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'path');
    art.setAttribute('viewBox','0 0 24 24');art.setAttribute('aria-hidden','true');
    for(const key of ['width','height'])art.setAttribute(key,size);
    line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');
    line.setAttribute('stroke-width',name==='wifi'?2.4:1.9);
    line.setAttribute('stroke-linejoin','round');line.setAttribute('stroke-linecap','round');
    line.setAttribute('d',artwork[name]);art.append(line);
    return art;
  }
  function goToDevice(id){
    const target=id?'返回控制中心':deviceNames[devicePage]+'列表';
    devicePage=id;
    $('status').textContent='';
    render(state);
    content.scrollTop=0;
    if(id)back.focus({preventScroll:true});
    else [...content.querySelectorAll('button')].find(b=>b.dataset.focus===target)?.focus({preventScroll:true});
  }
  back.append(icon('ArrowLeft',17));
  back.onclick=()=>goToDevice('');
  function deviceButton(label,value,css){
    const b=button(label,async()=>{
      if(b.getAttribute('aria-busy')==='true')return;
      b.setAttribute('aria-busy','true');
      try{await command(value);}finally{b.removeAttribute('aria-busy');}
    },css,false);
    return b;
  }
  function radioTile(key){
    const radio=state.devices?.[key];
    const enabled=radio?.enabled;
    const active=radio?.items?.find(item=>item.active);
    const label=deviceNames[key];
    const group=el('div','radio-tile');
    const ready=typeof enabled==='boolean';
    const main=ready?deviceButton((enabled?'关闭':'开启')+label,{type:'device',key,value:!enabled},'radio-toggle')
      :button(label+'设置',{type:'settings',id:key},'radio-toggle',false);
    if(!state.devices)main.disabled=true;
    main.dataset.focus=key+'-toggle';
    if(ready)main.setAttribute('aria-pressed',String(enabled));
    main.setAttribute('title',main.getAttribute('aria-label'));
    main.append(deviceIcon(key,18));
    const detail=button(label+'列表',()=>goToDevice(key),'radio-detail',false);
    const info=el('span','detail');
    const hint=!state.devices?'正在读取…':enabled===false?'已关闭':active?.label||(enabled?'已开启':'系统设置');
    info.append(el('strong','ellipsis',label),el('span','small ellipsis',hint));
    detail.title=hint;
    detail.append(info,deviceIcon('chevron',13));
    group.append(main,detail);
    return group;
  }
  function slider(key,label,current){
    const value=typeof current==='number'&&current>=0?Math.round(current):-1;
    const section=el('div','slider');
    const target=key==='volume'?'audio':'brightness';
    const shortcut=key==='volume'?
      button('切换音频输出',()=>goToDevice('audio'),'icon',false):
      button('Windows '+label+'设置',{type:'settings',id:target},'icon',false);
    shortcut.title=shortcut.getAttribute('aria-label');
    shortcut.append(deviceIcon(key));
    section.append(shortcut);
    if(value<0){
      const text=!state.devices&&key==='brightness'?'正在读取屏幕亮度…':label+'不可用，打开系统设置';
      const open=button(text,{type:'settings',id:target},'slider-fallback small');
      open.disabled=!state.devices&&key==='brightness';
      if(key==='brightness'&&state.devices?.brightnessMessage)open.title=state.devices.brightnessMessage;
      open.append(icon('ArrowUpRight',14));
      section.append(open);
      return section;
    }
    const input=el('input'),out=el('output');
    input.type='range';input.min=0;input.max=100;input.value=value;
    input.setAttribute('aria-label',label);input.dataset.focus=key;
    function paint(){
      out.textContent=input.value+'%';
      input.style.setProperty('--fill',out.textContent);
      input.setAttribute('aria-valuetext',out.textContent);
    }
    paint();
    input.oninput=paint;
    input.onchange=async()=>{
      const value=Number(input.value);
      const ok=await command(key==='volume'?{type:'volume',value}:{type:'device',key,value});
      if(!input.isConnected)return;
      if(!ok){input.value=current;paint();return;}
      if(key==='volume')state={...state,volume:value};
      else if(state.devices)state={...state,devices:{...state.devices,brightness:value}};
    };
    input.onpointerdown=event=>{adjusting=true;input.setPointerCapture(event.pointerId);};
    input.onlostpointercapture=input.onpointercancel=input.onpointerup=()=>{
      if(!adjusting)return;
      adjusting=false;
      // Native range change is dispatched at the end of the pointer sequence.
      setTimeout(()=>{
        if(!queued||adjusting||!input.isConnected)return;
        const next=queued;
        queued=null;
        const value=Number(input.value);
        render(key==='volume'?{...next,volume:value}:next.devices?{...next,devices:{...next.devices,brightness:value}}:next);
      },0);
    };
    section.append(input,out);
    return section;
  }
  function deviceList(key){
    const label=deviceNames[key];
    const radio=key!=='audio'?state.devices?.[key]:null;
    const items=key==='audio'?state.devices?.audio:radio?.items;
    if(key!=='audio'&&typeof radio?.enabled==='boolean'){
      const toggle=deviceButton((radio.enabled?'关闭':'开启')+label,{type:'device',key,value:!radio.enabled},'action radio-switch');
      toggle.dataset.focus=key+'-switch';
      toggle.setAttribute('role','switch');toggle.setAttribute('aria-checked',String(radio.enabled));
      toggle.append(deviceIcon(key),el('strong','',label),el('span','small',radio.enabled?'已开启':'已关闭'),el('i','switch'));
      content.append(toggle);
    }
    if(items?.length&&radio?.enabled!==false&&key!=='audio'){
      content.append(el('p','small device-caption',key==='wifi'?'已保存的网络':'已配对设备 · 在 Windows 中管理连接'));
    }
    const list=el('div','devices');
    const commandKey={wifi:'network',bluetooth:'bluetoothDevice',audio:'audio'}[key];
    if(items?.length&&radio?.enabled!==false){
      for(const item of items){
        const b=deviceButton(item.label,{type:'device',key:commandKey,value:item.id},'device-row');
        b.dataset.focus=key+'-'+item.id;
        b.setAttribute('aria-pressed',String(!!item.active));
        b.title=item.label;
        b.append(deviceIcon(key,17),el('span','ellipsis',item.label));
        if(item.active)b.append(icon('CheckCircle',18));
        else if(key==='bluetooth')b.append(icon('ArrowUpRight',15));
        list.append(b);
      }
    }
    const message=key==='audio'?state.devices?.audioMessage:radio?.message;
    if(!list.childElementCount||message){
      const hint=!state.devices?'正在读取设备…':message||(radio?.enabled===false?label+' 已关闭':'暂无可选择的设备');
      list.append(el('p','small device-note',hint));
    }
    const open=button('打开 Windows '+label+' 设置',{type:'settings',id:key},'action device-settings');
    open.prepend(icon('Setting'));open.append(icon('ArrowUpRight',14));
    content.append(list,open);
  }
  function quickSettings(){
    if(devicePage==='mixer'){
      mixer=window.createDockMixer({api,el,button,deviceIcon,content,actions,status:$('status')});
      return;
    }
    const refresh=deviceButton('刷新设备',{type:'refreshDevices'},'icon');
    refresh.title='刷新设备';refresh.append(deviceIcon('refresh',17));
    actions.append(refresh);
    if(devicePage){deviceList(devicePage);return;}
    const grid=el('div','tiles');
    const output=button('音频输出列表',()=>goToDevice('audio'),'radio-tile audio-tile',false);
    const current=state.devices?.audio?.find(item=>item.active)?.label;
    const audio=el('span','detail');
    audio.append(el('strong','ellipsis','音频输出'),el('span','small ellipsis',current||(state.devices?'选择设备':'正在读取…')));
    const mark=el('span','radio-toggle');mark.append(deviceIcon('audio',18));
    output.append(mark,audio,deviceIcon('chevron',13));
    if(current)output.title=current;
    const mix=button('音量合成器列表',()=>goToDevice('mixer'),'radio-tile audio-tile mix-tile',false);
    const art=el('span','radio-toggle');art.append(deviceIcon('mixer',18));
    const info=el('span','detail');
    info.append(el('strong','ellipsis','音量合成器'),el('span','small ellipsis','分应用调节'));
    mix.append(art,info,deviceIcon('chevron',13));
    grid.append(radioTile('wifi'),radioTile('bluetooth'),output,mix);
    const sliders=el('div','field sliders');
    sliders.append(slider('brightness','屏幕亮度',state.devices?.brightness),slider('volume','系统音量',state.volume));
    const links=el('div','system-links');
    for(const [name,label,id] of [['wifi','网络','network'],['display','显示','display'],['power','电源','power']]){
      const link=button(label,{type:'settings',id});
      link.prepend(deviceIcon(name,15));link.title='打开 Windows '+label+'设置';
      links.append(link);
    }
    content.append(grid,sliders,links);
  }
  function calendar(){
    const now=new Date();
    month??=new Date(now.getFullYear(),now.getMonth(),1);
    const year=month.getFullYear(),index=month.getMonth();
    const field=el('div','field'),row=el('div','month'),buttons=el('div','row');
    const change=delta=>{
      month=delta===0?null:new Date(year,index+delta,1);
      render(state);
    };
    buttons.append(glyph('ArrowLeft','上个月',()=>change(-1)),button('今天',()=>change(0),'today'),glyph('ArrowRight','下个月',()=>change(1)));
    row.append(el('strong','',year+' 年 '+(index+1)+' 月'),buttons);
    const grid=el('div','calendar');
    for(const day of '一二三四五六日')grid.append(el('span','weekday',day));
    const offset=(month.getDay()+6)%7;
    const weeks=Math.ceil((new Date(year,index+1,0).getDate()+offset)/7);
    for(let i=0;i<weeks*7;i++){
      const date=new Date(year,index,i-offset+1);
      const today=dayKey(date)===dayKey(now);
      const slot=el('span',today?'current':date.getMonth()===index?'':'outside',date.getDate());
      if(today)slot.setAttribute('aria-current','date');
      grid.append(slot);
    }
    field.append(row,grid);
    const open=button('打开 FeiMo助手日程',{type:'open',id:'calendar'},'action',false);
    const detail=el('span','detail');
    detail.append(el('strong','',now.toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})),el('span','small','打开 FeiMo助手日程'));
    open.append(el('span','daystamp',now.getDate()),detail,icon('ArrowUpRight'));
    content.append(field,open);
  }
  function closeMenu(focus=false){
    if(menu.hidden)return;
    menu.hidden=true;
    if(focus&&menuOpener?.isConnected)menuOpener.focus({preventScroll:true});
    menuOpener=null;
  }
  function showMenu(opener,item,point){
    closeMenu();
    menuOpener=opener;
    const items=state.items||[];
    const at=items.findIndex(entry=>entry.id===item.id);
    const entries=state.id==='library'?[
      ['打开','launchApp'],[item.pinned?'已固定到 Dock':'固定到 Dock','pinApp'],
    ]:[
      ['向左移','sortFolder',items[at-1]?.id],
      ['向右移','sortFolder',items[at+1]?.id],
      ['移出文件夹','extract'],['在 Dock 隐藏','hide'],['取消固定','remove'],
    ];
    menu.replaceChildren();
    for(const [name,type,to] of entries){
      const option=button(name,()=>{
        closeMenu(true);
        void command({type,id:item.id,...(to?{to}:{})});
      });
      option.setAttribute('role','menuitem');
      option.disabled=(type==='sortFolder'&&!to)||(type==='pinApp'&&item.pinned);
      menu.append(option);
    }
    menu.hidden=false;
    const box=opener.getBoundingClientRect();
    const x=point?.clientX||box.right,y=point?.clientY||box.bottom;
    menu.style.left=Math.max(11,Math.min(innerWidth-menu.offsetWidth-11,x-menu.offsetWidth))+'px';
    menu.style.top=Math.max(11,Math.min(innerHeight-menu.offsetHeight-11,y))+'px';
    menu.querySelector('button:enabled')?.focus({preventScroll:true});
  }
  function appIcon(item){
    const fallback=()=>el('span','app-icon',Array.from(item.label||'应用')[0]);
    if(!/^data:image\/(png|x-icon|webp|jpeg|bmp);base64,/i.test(item.icon))return fallback();
    const img=el('img','app-icon');
    img.alt='';img.draggable=false;img.onerror=()=>img.replaceWith(fallback());img.src=item.icon;
    return img;
  }
  function trayList(items){
    if(!items.length){
      content.append(empty('Widget',state.message||'暂无系统托盘图标'));
      return;
    }
    const list=el('div','tray-list');
    for(const item of items){
      const entry=button(item.label,{type:'tray',id:item.id,action:'open'},'tray-entry',false);
      entry.dataset.focus='tray-'+item.id;
      entry.title=item.label;
      entry.append(appIcon(item),el('span','ellipsis',item.label));
      entry.oncontextmenu=event=>{
        event.preventDefault();
        const row=entry.getBoundingClientRect();
        void command({type:'tray',id:item.id,action:'context',rowTop:Math.max(0,Math.round(row.top))});
      };
      list.append(entry);
    }
    content.append(list);
    if(state.message)content.append(el('p','small device-note',state.message));
  }
  function editName(){
    if(!state?.id.startsWith('folder:')||!rename.hidden)return;
    closeMenu();
    rename.hidden=false;
    title.hidden=$('count').hidden=actions.hidden=true;
    folderLabel.value=state.label||'';
    folderLabel.focus({preventScroll:true});
    folderLabel.select();
  }
  function finishName(label){
    saving=false;
    rename.hidden=true;
    folderLabel.readOnly=false;
    $('save-name').disabled=$('cancel-name').disabled=false;
    title.hidden=$('count').hidden=actions.hidden=false;
    const next=queued||state;
    queued=null;
    $('status').textContent='';
    render(label?{...next,label}:next);
    title.focus({preventScroll:true});
  }
  async function saveName(){
    if(rename.hidden||saving)return;
    const label=folderLabel.value.trim();
    if(!label){
      $('status').textContent='请填写文件夹名称';
      folderLabel.focus();
      return;
    }
    if(label===state.label){finishName();return;}
    const id=state.id;
    saving=true;
    folderLabel.readOnly=true;
    $('save-name').disabled=$('cancel-name').disabled=true;
    const ok=await command({type:'renameFolder',id,label});
    if(state?.id!==id)return;
    if(ok)finishName(label);
    else{
      saving=false;folderLabel.readOnly=false;
      $('save-name').disabled=$('cancel-name').disabled=false;
      folderLabel.focus();
    }
  }
  rename.onsubmit=event=>{event.preventDefault();void saveName();};
  $('save-name').append(icon('CheckCircle',19));
  $('cancel-name').append(icon('CloseCircle',19));
  $('cancel-name').onclick=()=>finishName();
  title.ondblclick=editName;
  title.oncontextmenu=event=>{
    if(state?.id.startsWith('folder:')){event.preventDefault();editName();}
  };
  title.onkeydown=event=>{
    if(event.key==='Enter'||event.key===' '){event.preventDefault();editName();}
  };
  function trackDrop(){
    if(!drag?.moved)return;
    const {x,y}=drag;
    const box=content.getBoundingClientRect();
    const inside=x>=box.left&&x<box.right&&y>=box.top&&y<box.bottom;
    const target=inside?document.elementFromPoint(x,y)?.closest('.folder>.item'):null;
    if(drag.target!==target){
      drag.target?.classList.remove('insert');
      drag.target=target;
      if(target&&target!==drag.row)target.classList.add('insert');
    }
    const speed=y<box.top+20?-6:y>box.bottom-20?6:0;
    if(inside&&speed&&!dragFrame){
      const old=content.scrollTop;
      content.scrollTop+=speed;
      if(content.scrollTop!==old)dragFrame=requestAnimationFrame(()=>{dragFrame=0;trackDrop();});
    }
  }
  function finishDrag(event,drop=false){
    if(!drag||event&&event.pointerId!==drag.pointer)return;
    const {row,target,moved,ghost,button:source}=drag;
    drag=null;
    cancelAnimationFrame(dragFrame);dragFrame=0;
    if(moved){
      ghost.remove();
      row.classList.remove('dragging');target?.classList.remove('insert');
      source.suppressClick=true;
      setTimeout(()=>{source.suppressClick=false;},0);
    }
    if(queued)setTimeout(()=>{
      if(!queued||drag)return;
      const next=queued;queued=null;render(next);
    },0);
    if(drop&&moved&&target&&row!==target)void command({type:'sortFolder',id:row.dataset.id,to:target.dataset.id});
  }
  function enableDrag(source,row){
    source.onpointerdown=event=>{
      if(event.button!==0||drag||!rename.hidden)return;
      source.setPointerCapture(event.pointerId);
      drag={button:source,row,pointer:event.pointerId,startX:event.clientX,startY:event.clientY};
    };
    source.onpointermove=event=>{
      if(!drag||drag.pointer!==event.pointerId)return;
      drag.x=event.clientX;drag.y=event.clientY;
      if(!drag.moved){
        if(Math.hypot(drag.x-drag.startX,drag.y-drag.startY)<5)return;
        drag.moved=true;
        row.classList.add('dragging');
        drag.ghost=source.querySelector('.app-icon').cloneNode(true);
        drag.ghost.classList.add('drag-preview');
        drag.ghost.setAttribute('aria-hidden','true');
        document.body.append(drag.ghost);
      }
      drag.ghost.style.transform='translate('+(drag.x-20)+'px,'+(drag.y-20)+'px)';
      trackDrop();
    };
    source.onpointerup=event=>finishDrag(event,true);
    source.onpointercancel=source.onlostpointercapture=event=>finishDrag(event);
  }
  function folderList(items){
    actions.append(glyph('SortDownUp','解散文件夹',{type:'ungroup',id:state.id}));
    if(!items.length){content.append(empty('Folder','文件夹里还没有应用'));return;}
    const list=el('div','folder');
    for(const item of items){
      const row=el('div','item');
      row.dataset.id=item.id;
      const main=button(item.label,()=>{
        if(!main.suppressClick&&rename.hidden)void command({type:'open',id:item.id});
      },'item-main',false);
      main.title=item.label;
      main.dataset.focus='app-'+item.id;
      main.append(appIcon(item));
      const text=el('span','detail');text.append(el('strong','ellipsis',item.label));main.append(text);
      const more=button('管理 '+item.label,()=>showMenu(more,item),'icon',false);
      more.append(el('span','','•••'));more.dataset.focus='more-'+item.id;
      more.setAttribute('aria-haspopup','menu');
      row.oncontextmenu=event=>{event.preventDefault();if(rename.hidden)showMenu(more,item,event);};
      enableDrag(main,row);
      row.append(main,more);list.append(row);
    }
    content.append(list);
  }
  function notice(item,toast=false){
    const node=toast?button('打开通知中心',{type:'open',id:'notifications'},'notice toast-card',false):el('article','notice field');
    const row=el('div','row small');
    const date=new Date(item.at);
    const time=Number.isFinite(date.getTime())?date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
    row.append(el('span','ellipsis',item.app||'FeiMo助手'),el('span','',time));
    node.append(row,el('strong','',item.title||item.label||'新通知'));
    if(item.body)node.append(el('p','',item.body));
    return node;
  }
  function notifications(items){
    const {status='off',message}=state.notificationState||{};
    const active=status==='granted'||status==='pending';
    if(items.length)actions.append(glyph('Broom','清空本地通知',{type:'clear'}));
    const receive=button(active?'关闭系统通知接收':'开启系统通知接收',{type:'configure',notifications:!active},'action',false);
    receive.disabled=status==='unavailable'||status==='pending';
    const detail=el('span','detail');
    const copy={off:'接收系统通知',granted:'已接收系统通知',pending:'正在请求授权',denied:'重新授权系统通知',unavailable:'系统通知暂不可用'};
    detail.append(el('strong','',copy[status]||copy.off));
    if(message)detail.append(el('span','small',message));
    receive.append(icon('Bell',18),detail,icon(active?'CheckCircle':'ArrowUpRight'));
    content.append(receive);
    const list=el('div','notice-list');
    for(const item of items)list.append(notice(item));
    if(!items.length)list.append(empty('Bell','暂无新通知'));
    content.append(list);
  }
  function render(next){
    if(!next||typeof next.id!=='string')return;
    const changed=state?.id!==next.id||panel.hidden;
    if(!changed&&(adjusting||drag||!rename.hidden)){queued=next;return;}
    const startEditing=next.editing&&(changed||!state?.editing);
    const scroll=changed?0:content.scrollTop;
    const focused=changed?null:document.activeElement?.dataset.focus;
    closeMenu();
    if(changed){
      month=null;lastHeight=0;adjusting=false;queued=null;devicePage='';
      finishDrag();saving=false;
      rename.hidden=true;folderLabel.readOnly=false;
      $('save-name').disabled=$('cancel-name').disabled=false;
      title.hidden=$('count').hidden=actions.hidden=false;
      $('status').textContent='';
    }
    state=next;
    const card=next.id.startsWith('folder:')?'folder':next.id;
    const items=Array.isArray(next.items)?next.items:[];
    limit=Math.min(card==='running'?750:card==='library'?604:560,Math.max(1,Math.round(Number(next.maxHeight)||560)));
    const root=document.documentElement;
    root.dataset.dark=String(!!next.dark);
    root.style.setProperty('--size',limit+'px');
    root.style.setProperty('--origin',Math.max(0,Math.min(100,Number(next.origin)||0))+'%');
    panel.dataset.rainGlass=menu.dataset.rainGlass=next.dark?'dark':'';
    window.FeimoGlass.set({glass:next.glass!==false,rain:next.rain===true});
    panel.dataset.card=card;
    panel.dataset.tight=String(limit<360);
    panel.hidden=false;
    // A new Dock snapshot can arrive during a stream, text selection or IME composition.
    if(!changed&&card==='home'){chat?.music(next.playing);measure();return;}
    if(!changed&&card==='library'){library.update(next);measure();return;}
    if(!changed&&card==='quickSettings'&&devicePage==='mixer'&&mixer){measure();return;}
    mixer?.destroy();mixer=null;
    library?.destroy();library=null;
    if(chat)chat.avatar.hidden=card!=='home';
    back.hidden=!devicePage;
    title.textContent=deviceNames[devicePage]||(card==='folder'?next.label:null)||labels[card]||'FeiMo助手';
    if(card==='folder'){
      title.tabIndex=0;title.title='双击或右键重命名';
      title.setAttribute('aria-label',title.textContent+'，按 F2 重命名');
    }else{
      title.removeAttribute('tabindex');title.removeAttribute('title');title.removeAttribute('aria-label');
    }
    const count=card==='notifications'?next.unread:['running','folder'].includes(card)?items.length:0;
    $('count').textContent=count?String(count):'';
    actions.replaceChildren();content.replaceChildren();
    if(card==='home'){
      if(!chat){
        chat=window.createDockChat({api,el,icon,button,command,history:next.history});
        title.before(chat.avatar);
      }
      chat.music(next.playing);
      actions.append(glyph('ArrowUpRight','打开工作台',{type:'open',id:'home'}));
      content.append(chat.log,chat.form);
      chat.focus();
    }
    else if(card==='library'){
      library=window.createDockLibrary({api,el,icon,button,command,appIcon,showMenu,closeMenu,
        content,actions,count:$('count'),status:$('status')});
      library.update(next);
    }
    else if(card==='quickSettings')quickSettings();
    else if(card==='schedule')calendar();
    else if(card==='running')trayList(items);
    else if(card==='folder')folderList(items);
    else if(card==='notifications')notifications(items);
    else if(card==='toast')content.append(notice(items[0]||next,true));
    actions.append(glyph('CloseCircle','关闭',{type:'close'}));
    content.scrollTop=scroll;
    if(focused)[...panel.querySelectorAll('[data-focus]')].find(n=>n.dataset.focus===focused)?.focus({preventScroll:true});
    if(startEditing)editName();
    if(changed){
      panel.classList.remove('enter');
      void panel.offsetHeight;
      panel.classList.add('enter');
    }
    measure();
  }
  document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))closeMenu();});
  document.addEventListener('keydown',event=>{
    if(event.isComposing||event.defaultPrevented)return;
    if(menu.hidden&&library?.keyDown(event))return;
    if(event.key==='F2'&&state?.id.startsWith('folder:')){event.preventDefault();editName();return;}
    if(event.key==='Escape'){
      if(!menu.hidden)closeMenu(true);
      else if(drag)finishDrag();
      else if(!rename.hidden){if(!saving)finishName();}
      else if(devicePage)goToDevice('');
      else void command({type:'close'});
      return;
    }
    if(menu.hidden)return;
    if(event.key==='Tab'){closeMenu(true);return;}
    if(!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    const nodes=[...menu.querySelectorAll('button:enabled')];
    nodes[(nodes.indexOf(document.activeElement)+(event.key==='ArrowUp'?-1:1)+nodes.length)%nodes.length].focus();
  });
  api.onPanel(render);
})();
