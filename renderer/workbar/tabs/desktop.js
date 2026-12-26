'use strict';
(() => {
  const view=document.getElementById('view-desktop');
  if(!view)return;
  const api=window.api;
  const glyphs=window.DesktopGlyphs;
  function vector(shape){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','1.85');
    svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    svg.innerHTML=shape;
    return svg;
  }
  const el=(tag,cls,text)=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  const button=(label,handler,cls='btn')=>{
    const node=el('button',cls,label);
    node.type='button';
    node.onclick=handler;
    return node;
  };
  let state,section='dock',selected='home',revision=0,apps=[],query='',loaded=32,clockTimer;
  const art=new Map();
  const folderSelection=new Set();
  let draftName='';
  const error=reason=>UI.toast(reason.message||String(reason),true);
  const icons=new Map();
  const loadImage=node=>{
    const id=node.dataset.id;
    if(!icons.has(id))icons.set(id,api.desktopIcon(id).catch(()=>''));
    icons.get(id).then(url=>{
      if(!node.isConnected||!url)return;
      const img=el('img');
      img.alt='';img.src=url;
      node.classList.add('custom-icon');node.replaceChildren(img);
    });
  };
  const visible=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting){
      visible.unobserve(target);loadImage(target);
    }
  },{root:view,rootMargin:'120px'});
  function icon(id){
    const node=el('span','desk-icon');
    node.setAttribute('aria-hidden','true');
    const folder=state.folders.find(f=>f.id===id);
    if(folder){
      node.classList.add('desk-folder');
      for(const pin of folder.items.slice(0,4))node.append(icon(pin));
    }else if(id==='home'){
      node.append(document.querySelector('#brand picture').cloneNode(true));
    }else{
      const key=Object.hasOwn(glyphs,id)?id:'apps';
      if(!art.has(key))art.set(key,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(glyphs.svg(key)));
      const img=el('img');img.alt='';img.src=art.get(key);
      node.append(img);
      if(key==='apps'){node.dataset.id=id;visible.observe(node);}
    }
    return node;
  }
  function title(id){
    return state.tools[id]||state.folders.find(f=>f.id===id)?.label||state.pins.find(p=>p.id===id)?.label||'应用';
  }
  async function command(value){
    try{await api.desktopCommand(value);return true;}
    catch(reason){error(reason);await refresh();return false;}
  }
  function configure(key,value){return command({type:'configure',[key]:value});}
  function row(label,control,hint){
    const node=el('label','desk-row'),copy=el('span','desk-copy',label);
    if(hint)copy.append(el('small','',hint));
    node.append(copy,control);
    return node;
  }
  function toggle(key,label,hint){
    const input=el('input','desk-toggle');
    input.type='checkbox';input.checked=state[key];input.setAttribute('role','switch');
    input.dataset.config=key;
    if(state.only&&(key==='enabled'||key==='hide')){
      input.disabled=true;
      hint='纯净桌面保留 Dock，全屏时自动收起';
    }
    if(key==='rain'&&!state.glass){input.disabled=true;input.checked=false;}
    if(key==='notifications'&&state.notificationState?.status==='pending')input.disabled=true;
    input.onchange=async()=>{
      input.disabled=true;
      await configure(key,input.checked);
      input.disabled=false;
    };
    return row(label,input,hint);
  }
  function select(key,label,options){
    const input=el('select');
    for(const [id,name] of options)input.append(new Option(name,String(id)));
    input.value=String(state[key]);
    if(input.selectedIndex<0)input.selectedIndex=0;
    input.onchange=()=>configure(key,key==='monitor'?(input.value==='null'?null:Number(input.value)):input.value);
    return row(label,input);
  }
  function card(name){
    const content=el('section','desk-card');
    content.dataset.rainGlass='light';
    content.append(el('h3','',name));return content;
  }
  function wallpaper(){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 1000 270');
    svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('aria-hidden','true');
    svg.classList.add('desk-landscape');
    svg.innerHTML=`<defs>
      <linearGradient id="desk-dawn" x2=".34" y2="1"><stop stop-color="#fff0dd"/><stop offset="1" stop-color="#ffae80"/></linearGradient>
      <linearGradient id="desk-coral" x2=".36" y2="1"><stop stop-color="#ffb477"/><stop offset="1" stop-color="#f43c56"/></linearGradient>
      <linearGradient id="desk-iris" x1=".21" x2=".9" y2=".72"><stop stop-color="#f7a1e0"/><stop offset=".56" stop-color="#bf92fc"/><stop offset="1" stop-color="#837ffa"/></linearGradient>
      <linearGradient id="desk-cobalt" x2=".6" y2="1"><stop stop-color="#b2daff"/><stop offset="1" stop-color="#2846ed"/></linearGradient>
    </defs>
    <path fill="url(#desk-dawn)" d="M0 0H1000V270H0Z"/>
    <path fill="#ffb37e" d="M0 180C150 135 160 64 370 0H1000V270H0Z"/>
    <path fill="url(#desk-coral)" d="M0 252C185 129 269 135 413 0H1000V270H0Z"/>
    <path fill="url(#desk-iris)" d="M92 270C406 48 462 323 886 0H1000V270Z"/>
    <path fill="url(#desk-cobalt)" d="M333 270C608 216 743 233 1000 13V270Z"/>
    <path fill="#192588" fill-opacity=".57" d="M625 270C758 249 875 208 1000 202V270Z"/>`;
    return svg;
  }
  function updateClock(){
    clearTimeout(clockTimer);
    const clock=view.querySelector('.desk-clock');
    if(!clock||document.hidden||!view.classList.contains('active'))return;
    const now=new Date();
    clock.querySelector('strong').textContent=now.toTimeString().slice(0,5);
    clock.querySelector('small').textContent=[now.getFullYear(),now.getMonth()+1,now.getDate()].join('/');
    clockTimer=setTimeout(updateClock,60030-Date.now()%60000);
  }
  document.addEventListener('visibilitychange',updateClock);
  function statusArea(){
    const group=el('div','desk-status');
    const clock=button('',()=>command({type:'open',id:'schedule'}),'desk-clock');
    clock.append(el('strong'),el('small'));
    clock.setAttribute('aria-label','查看日历');
    clock.title='查看日历';
    const bell=button('',()=>command({type:'open',id:'notifications'}),'desk-bell');
    bell.append(vector('<path d="M20 16.5a3 3 0 0 1-1.1-2.3V10a6.9 6.9 0 0 0-13.8 0v4.2A3 3 0 0 1 4 16.5Q2 19 5 19h14q3 0 1-2.5ZM9.8 21a2.5 2.5 0 0 0 4.4 0"/>'));
    bell.title='查看通知';
    bell.setAttribute('aria-label',bell.title);
    const wifi=button('',()=>command({type:'open',id:'quickSettings'}),'desk-wifi');
    wifi.append(vector('<path d="M5 20a10 10 0 1 1 14 0" opacity=".4"/><path d="M5 20a10 10 0 1 1 17-9M6 11a9.5 9.5 0 0 1 12 0m-9 3a5 5 0 0 1 6 0m-4 3a1.6 1.6 0 0 1 2 0"/>'));
    wifi.title='快速设置';
    wifi.setAttribute('aria-label',wifi.title);
    const stage=button('',()=>command({type:'open',id:'stage'}),'desk-switcher');
    stage.append(vector('<rect x="2" y="6" width="16" height="14" rx="2.4"/><path d="M6 3a2 2 0 0 1 2-1h12a2 2 0 0 1 2 2v10a2 2 0 0 1-1 2"/>'));
    stage.title='台前调度';
    stage.setAttribute('aria-label',stage.title);
    const running=button('',()=>command({type:'open',id:'running'}),'desk-running');
    running.append(vector('<path d="m4 15.5 8-8 8 8"/>'));
    running.title='系统托盘 · 右键打开应用菜单';
    running.setAttribute('aria-label',running.title);
    group.append(stage,running,wifi,clock,bell);
    return group;
  }
  function magnify(bank,bar){
    const tiles=Array.from(bank.children);
    const hint=el('span','desk-hint');
    const caption=el('span');
    hint.append(caption);
    hint.setAttribute('aria-hidden','true');
    bar.append(hint);
    const zoom=state.zoom&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame,hot=-1;
    function point(x,target){
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        if(!bank.isConnected)return;
        // Each button keeps its hit area. Only its artwork moves along the wave.
        const rect=bank.getBoundingClientRect(),step=rect.width/tiles.length;
        if(!step)return;
        const center=target?tiles.indexOf(target):Math.max(0,Math.min(tiles.length-1,(x-rect.left)/step-.5));
        const active=Math.round(center);
        if(active<0)return;
        if(zoom){
          // Use the same integrated cosine wave and artwork sampling span as dock.cpp.
          const ratio=Number(bar.style.getPropertyValue('--step'));
          const offset=d=>{
            const u=Math.max(-1,Math.min(1,d/1.91));
            return 1.91*.332*ratio*(u+Math.sin(u*Math.PI)/Math.PI);
          };
          for(const [i,tile] of tiles.entries()){
            const d=i-center,span=.31/ratio;
            const gain=(offset(d+span)-offset(d-span))/.62;
            tile.style.setProperty('--swell',1+gain);
            tile.style.setProperty('--offset',offset(d));
          }
          bar.style.setProperty('--west',offset(-.5-center-.225/ratio));
          bar.style.setProperty('--east',-offset(tiles.length-.5-center+(.225+Number(bar.style.getPropertyValue('--tail')))/ratio));
          bar.classList.add('waving');
        }
        if(hot!==active){
          hot=active;
          caption.textContent=tiles[hot].getAttribute('aria-label');
          const tipX=bank.offsetLeft+step*(hot+.5);
          const margin=hint.offsetWidth/2+8;
          const track=bar.parentElement;
          const min=track.scrollLeft-bar.offsetLeft+margin;
          const clamped=Math.max(min,Math.min(min+track.clientWidth-2*margin,tipX));
          hint.style.left=clamped+'px';
          hint.style.setProperty('--arrow',tipX-clamped+'px');
          hint.classList.add('active');
        }
      });
    }
    function reset(){
      cancelAnimationFrame(frame);
      hot=-1;
      bar.classList.remove('waving');
      hint.classList.remove('active');
      for(const tile of tiles){
        tile.style.removeProperty('--swell');
        tile.style.removeProperty('--offset');
      }
    }
    bank.onpointermove=e=>{if(e.pointerType!=='touch')point(e.clientX);};
    bank.onpointerleave=bank.onpointercancel=bank.onfocusout=reset;
    bank.onfocusin=e=>{if(e.target.matches(':focus-visible'))point(0,e.target);};
  }
  function dock(){
    const frame=el('section','desk-preview');
    const track=el('div','desk-track');
    const bar=el('div','desk-shelf');
    bar.setAttribute('role','group');
    bar.setAttribute('aria-label','Dock 预览');
    const bank=el('div','desk-bank');
    bar.dataset.theme=state.theme;
    bar.dataset.rainGlass=state.theme==='dark'?'dark':'light';
    bar.dataset.material=state.material;
    bar.style.setProperty('--count',state.order.length);
    const editor=el('div','desk-editor');
    function selectItem(id){
      selected=id;
      for(const node of bank.children)node.setAttribute('aria-pressed',String(node.dataset.key===id));
      const index=state.order.indexOf(id);
      const left=button('左移',()=>command({type:'move',id,direction:-1}));
      const right=button('右移',()=>command({type:'move',id,direction:1}));
      const grouped=state.folders.some(f=>f.id===id);
      const remove=button(grouped?'解散':'移除',()=>command({type:grouped?'ungroup':'remove',id}),'btn danger');
      left.disabled=index<=0;right.disabled=index>=state.order.length-1;remove.hidden=id==='home';
      editor.replaceChildren(el('strong','',title(id)),left,right,remove);
      if(state.pins.some(pin=>pin.id===id)){
        const hide=button('隐藏',()=>command({type:'hide',id}));
        hide.title='从 Dock 移除，运行时也不显示';
        editor.append(hide);
      }
    }
    for(const id of state.order){
      const tile=button('',()=>selectItem(id),'desk-tile');
      tile.dataset.key=id;tile.setAttribute('aria-label',title(id));
      tile.append(icon(id));bank.append(tile);
    }
    bar.append(bank);
    if(state.status)bar.append(statusArea());
    magnify(bank,bar);
    selectItem(state.order.includes(selected)?selected:state.order[0]);
    const preview=button('在桌面预览',()=>command({type:'reveal'}),'desk-demo');
    preview.disabled=!state.enabled;
    track.append(bar);
    frame.append(wallpaper(),track,preview);
    const stage=el('div','desk-stage');stage.append(frame,editor);
    const controls=card('程序坞');
    function slider(key,label,min,max){
      const input=el('input'),output=el('output'),control=el('span','desk-size');
      input.type='range';input.min=min;input.max=max;input.value=state[key];input.dataset.config=key;
      input.setAttribute('aria-label',label);
      control.append(input,output);
      input.oninput=resize;
      input.onchange=()=>configure(key,Number(input.value));
      return {input,output,row:row(label,control)};
    }
    const size=slider('size','图标大小',24,72),gap=slider('gap','图标间距',2,40);
    function resize(){
      for(const slider of [size,gap])slider.output.textContent=slider.input.value+' px';
      const edge=Number(size.input.value),ratio=state.status?Math.max(34,Math.min(edge,54))/edge:0;
      bar.style.setProperty('--tile',edge+'px');
      bar.style.setProperty('--step',1+gap.input.value/edge);
      bar.style.setProperty('--control-ratio',ratio);
      bar.style.setProperty('--tail',6.4*ratio);
    }
    resize();
    controls.append(toggle('enabled','开启 Dock','单击小精灵对话，双击清理内存。普通权限下仅整理符合条件的最小化应用。'),size.row,gap.row,
      toggle('zoom','悬停放大'),toggle('hide','应用最大化时隐藏','桌面常驻，全屏自动收起。移到屏幕底边唤出'),
      toggle('running','显示运行中的应用','含文件夹中已启动的应用，单击切换或最小化'),
      toggle('status','显示状态区','台前调度、系统托盘、控制中心、日历与通知'));
    if(state.displays.length>1)controls.append(select('monitor','显示位置',[[null,'主显示器'],...state.displays.map(d=>[d.id,d.name])]));
    const surface=card('桌面外观');
    surface.append(toggle('glass','全局液态玻璃','应用于 Dock、顶部与语音胶囊、气泡和贴边卡片'),
      toggle('rain','雨滴效果',state.glass?'在玻璃表面显示动态雨滴':'请先开启液态玻璃'),
      select('material','Dock 材质',[['liquid','液态玻璃'],['frosted','磨砂玻璃']]),
      select('theme','Dock 外观',[['clear','透明'],['dark','深石墨'],['light','浅雾白'],['system','跟随 Windows']]));
    surface.querySelector('select').disabled=!state.glass;
    const alerts=card('通知气泡');
    const permission=state.notificationState;
    alerts.append(toggle('notifications','显示消息预览',permission?.status==='granted'?
      '新消息气泡可能显示发件人和正文。':'开启后请允许 FeiMo助手读取 Windows 通知。'));
    if(permission?.message)alerts.append(el('p','desk-help',permission.message));
    const items=card('添加快捷操作');
    const choices=el('div','desk-choices');
    for(const [id,label] of Object.entries(state.tools)){
      if(id==='apps'||state.order.includes(id))continue;
      const add=button(label,()=>{selected=id;command({type:'add',id});},'desk-add');
      add.prepend(icon(id));choices.append(add);
    }
    const actions=el('div','desk-add-actions');
    actions.append(button('从应用库添加',()=>window.switchTab('desktop:apps')),button('选择本机程序',()=>command({type:'pick'})));
    items.append(choices,actions,el('p','desk-help','可直接把应用快捷方式拖到桌面上的 Dock，叠放到已有应用上即可分组。'));
    const links=card('桌面组件');
    links.append(button('小猫与语音对话',()=>window.switchTab('desktop-pets'),'desk-link'),button('悬浮卡片与贴边布局',()=>window.switchTab('widgets'),'desk-link'));
    const left=el('div','desk-side');left.append(controls,surface,alerts);
    const side=el('div','desk-side');side.append(items);
    if(state.pins.length||state.folders.length)side.append(folderManager());
    if(state.hiddenApps.length)side.append(hiddenManager());
    side.append(links);
    const grid=el('div','desk-grid');grid.append(left,side);
    view.append(stage,grid);
    if(state.status)updateClock();
    if(track.scrollWidth>track.clientWidth){
      const tile=bank.querySelector('[aria-pressed=true]');
      if(tile)track.scrollLeft=bar.offsetLeft+bank.offsetLeft+tile.offsetLeft-(track.clientWidth-tile.offsetWidth)/2;
    }
  }
  const unfolded=new Set();
  function folderManager(){
    const content=card('应用文件夹');
    const individual=state.pins.filter(pin=>state.order.includes(pin.id));
    for(const id of folderSelection)if(!individual.some(pin=>pin.id===id))folderSelection.delete(id);
    for(const folder of state.folders){
      const details=el('details','desk-group');
      details.dataset.folder=folder.id;
      details.open=unfolded.has(folder.id);
      details.ontoggle=()=>{
        if(!details.isConnected)return;
        if(details.open)unfolded.add(folder.id);
        else unfolded.delete(folder.id);
      };
      const summary=el('summary','desk-folder-title');
      summary.append(icon(folder.id),el('span','',folder.label),el('small','',String(folder.items.length)));
      const name=el('input');
      name.value=folder.label;name.maxLength=28;name.setAttribute('aria-label','文件夹名称');
      const rename=button('重命名',()=>command({type:'renameFolder',id:folder.id,label:name.value.trim()}));
      rename.disabled=true;
      name.oninput=()=>rename.disabled=!name.value.trim()||name.value.trim()===folder.label;
      name.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)rename.click();};
      const tools=el('div','desk-folder-edit');tools.append(name,rename);
      details.append(summary,tools);
      for(const id of folder.items){
        const entry=el('div','desk-folder-entry');
        const extract=button('移出',()=>command({type:'extract',id}),'desk-pin');
        extract.title='将此应用单独放到 Dock';
        const position=folder.items.indexOf(id);
        const shift=(delta,caption)=>{
          const to=folder.items[position+delta];
          const move=button(caption,()=>command({type:'sortFolder',id,to}),'desk-pin desk-shift');
          move.disabled=!to;
          move.setAttribute('aria-label',(delta<0?'前移 ':'后移 ')+title(id));
          return move;
        };
        entry.append(icon(id),el('span','',title(id)),shift(-1,'↑'),shift(1,'↓'),extract);
        details.append(entry);
      }
      const actions=el('div','desk-add-actions');
      actions.append(button('打开文件夹',()=>command({type:'open',id:folder.id})),
        button('解散文件夹',()=>command({type:'ungroup',id:folder.id})));
      details.append(actions);
      content.append(details);
    }
    if(individual.length>=2){
      const choices=el('div','desk-pins');
      const name=el('input');name.placeholder='文件夹名称（可选）';name.maxLength=28;name.value=draftName;
      name.setAttribute('aria-label','新文件夹名称');
      name.oninput=()=>draftName=name.value;
      const create=button('创建文件夹',async()=>{
        const ids=state.order.filter(id=>folderSelection.has(id));
        if(ids.length<2)return;
        create.disabled=true;
        if(await command({type:'folder',ids,label:name.value.trim()})){folderSelection.clear();draftName='';}
        else create.disabled=false;
      });
      create.disabled=folderSelection.size<2;
      for(const pin of individual){
        const pick=button('',()=>{
          if(folderSelection.has(pin.id))folderSelection.delete(pin.id);else folderSelection.add(pin.id);
          pick.setAttribute('aria-pressed',String(folderSelection.has(pin.id)));
          create.disabled=folderSelection.size<2;
        },'desk-pick');
        pick.append(icon(pin.id),el('span','',pin.label));
        pick.setAttribute('aria-pressed',String(folderSelection.has(pin.id)));
        choices.append(pick);
      }
      const tools=el('div','desk-folder-edit');tools.append(name,create);
      content.append(el('p','desk-help','选择两个或更多已固定的应用即可创建文件夹。'),choices,tools);
    }else if(!state.folders.length){
      content.append(el('p','desk-help','再固定一个应用，即可在这里组合文件夹。'));
    }
    return content;
  }
  function hiddenManager(){
    const content=card('已从 Dock 隐藏');
    content.append(el('p','desk-help','这些应用运行时也会隐藏。恢复显示不会自动固定到 Dock。'));
    for(const {id,label} of state.hiddenApps){
      const entry=el('div','desk-folder-entry');
      entry.append(el('span','',label),button('恢复显示',()=>command({type:'unhide',id}),'desk-pin'));
      content.append(entry);
    }
    return content;
  }
  function library(){
    const search=el('input','desk-query');search.type='search';search.value=query;
    search.placeholder='搜索本机应用或输入拼音';search.setAttribute('aria-label','搜索已安装应用');
    const head=el('div','desk-search');
    head.append(search,button('刷新',()=>fetchApps(true)),button('选择本机程序',()=>command({type:'pick'})));
    const results=el('div','desk-results');
    const more=button('显示更多',()=>{loaded+=32;list();});
    function list(){
      visible.disconnect();
      const terms=query.trim().toLowerCase().split(/\s+/);
      const matches=apps.filter(item=>{
        const key=(item.label+' '+(item.keywords||'')).toLowerCase();
        return terms.every(term=>key.includes(term));
      });
      const nodes=matches.slice(0,loaded).map(app=>{
        const row=el('article','desk-app');
        const open=button(app.label,()=>command({type:'launchApp',id:app.id}),'desk-app-open');
        open.title='打开 '+app.label;
        open.prepend(icon(app.id));
        const pin=state.pins.find(p=>p.catalogId===app.id);
        const add=button(pin?'已固定':'固定',()=>command(pin?{type:'remove',id:pin.id}:{type:'pinApp',id:app.id}),'desk-pin');
        add.title=pin?'从 Dock 移除':'固定到 Dock';add.setAttribute('aria-pressed',String(!!pin));
        row.append(open,add);return row;
      });
      if(!nodes.length)nodes.push(el('p','desk-empty',apps.length?'没有匹配的应用':'暂时没有找到应用'));
      results.replaceChildren(...nodes);
      more.hidden=matches.length<=loaded;
    }
    async function fetchApps(force=false){
      if(force)icons.clear();
      results.textContent='正在读取本机应用…';
      try{apps=await api.desktopApps(force);if(results.isConnected)list();}
      catch(reason){results.textContent='读取失败，请刷新重试。';error(reason);}
    }
    search.oninput=()=>{query=search.value;loaded=32;list();};
    search.onkeydown=event=>{
      if(event.key==='Enter'&&!event.isComposing)results.querySelector('.desk-app-open')?.click();
    };
    view.append(head,results,more);
    if(apps.length)list();else void fetchApps();
    if(!query)search.focus({preventScroll:true});
  }
  async function refresh(){
    const current=++revision;
    const next=await api.desktopHub();
    if(!next||current!==revision||!view.classList.contains('active'))return;
    clearTimeout(clockTimer);
    state={status:true,material:'liquid',theme:'clear',gap:12,glass:true,rain:false,notifications:false,
      folders:[],hiddenApps:[],...next,order:next.order.filter(id=>id!=='apps')};
    window.FeimoGlass?.set(state);
    const prev=view.scrollTop;
    visible.disconnect();
    const head=el('div','desk-bar'),tabs=el('div','desk-tabs');
    for(const [key,name] of [['dock','Dock'],['apps','应用库']]){
      const tab=button(name,()=>window.switchTab('desktop:'+key),'desk-tab');
      tab.setAttribute('aria-pressed',String(section===key));tabs.append(tab);
    }
    const iconsAction=button(state.icons==null?'桌面图标不可用':state.icons?'隐藏桌面图标':'恢复桌面图标',()=>command({type:'open',id:'icons'}));
    iconsAction.disabled=state.icons==null;
    const clean=button(state.only?'退出纯净桌面':'只显示 Dock',async()=>{
      clean.disabled=true;
      await command({type:'desktopOnly',enabled:!state.only});
      clean.disabled=false;
    },'desk-clean');
    clean.setAttribute('aria-pressed',String(!!state.only));
    clean.disabled=!state.only&&state.icons==null;
    const desktopActions=el('div','desk-visibility');
    if(!state.only)desktopActions.append(iconsAction);
    desktopActions.append(clean);
    head.append(tabs,desktopActions);
    view.replaceChildren(head);
    const caption=el('p','desk-clean-hint',state.only?
      '纯净桌面已开启。退出后会恢复原来的桌面图标、卡片、小猫、顶部胶囊和任务栏设置。':
      '「只显示 Dock」会收起桌面图标、卡片、小猫和顶部胶囊，并自动隐藏 Windows 任务栏。右键 Dock 可恢复。');
    view.append(caption);
    if(state.error)view.append(el('p','desk-error',state.error));
    if(section==='apps')library();else dock();
    view.scrollTop=prev;
  }
  api.onDesktopHubChanged?.(()=>{if(view.classList.contains('active'))void refresh().catch(error);});
  window.TABS ||= {};
  window.TABS.desktop={onShown(sub){
    section=sub==='apps'?'apps':'dock';view.scrollTop=0;
    return refresh();
  }};
})();
