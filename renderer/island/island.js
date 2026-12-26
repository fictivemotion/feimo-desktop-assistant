'use strict';
(() => {
  const {esc,icon,safe,serviceCard,musicCard}=IslandWidgets;
  const $=selector=>document.querySelector(selector);
  const shell=$('#island'),frame=$('#full-workbench'),panel=$('#live-panel'),nav=$('#pills');
  let state,expanded=false,embeddedFocused=false,collapseTimer,releaseTimer;
  let selected='workbench',workbenchTab='voice',requestedTab,navSignature='',panelSignature='';
  const embeddedTabs=new Set(['workbench','chat','desktop','desktop-pets','agents','focus','files']);
  const edited=new Set();
  document.addEventListener('pointerdown',event=>{
    const input=event.target.closest('input,textarea,select,[contenteditable="true"]');
    if(!input||expanded)return;
    void api.islandInputFocus().then(ok=>{
      if(ok&&input.isConnected)input.focus({preventScroll:true});
    }).catch(()=>{});
  },true);

  // Sleep only when the embedded route has no draft or open modal to preserve.
  function releaseWorkbench() {
    if(expanded||!frame.hasAttribute('src'))return;
    const doc=frame.contentDocument;
    const hasDraft=[...edited].some(input=>input.isConnected&&(input.value||input.textContent));
    if(embeddedFocused||hasDraft||doc?.querySelector('dialog[open],.view.editing,[aria-busy="true"]'))return;
    frame.removeAttribute('src');
    delete frame.dataset.route;
    edited.clear();
  }
  function expand(on) {
    if(expanded===!!on)return;
    expanded=!!on;
    clearTimeout(collapseTimer);
    clearTimeout(releaseTimer);
    shell.classList.toggle('collapsed',!expanded);
    if(expanded){
      $('#quick-pills').hidden=true;
      renderPanel();
    }else{
      if(frame.hasAttribute('src'))releaseTimer=setTimeout(releaseWorkbench,60000);
      panel.replaceChildren();
      panelSignature='';
    }
    window.IslandHit?.();
  }
  $('#collapse').onclick=()=>safe(()=>api.islandExpand(false));
  shell.onmouseenter=()=>clearTimeout(collapseTimer);
  shell.onmouseleave=()=>{
    clearTimeout(collapseTimer);
    if(!expanded)return;
    collapseTimer=setTimeout(()=>{
      if(!expanded||embeddedFocused||state?.bridge.requests.length||document.querySelector('input:focus,textarea:focus,select:focus,dialog[open]'))return;
      safe(()=>api.islandExpand(false));
    },650);
  };
  $('#settings').onclick=()=>safe(()=>api.islandWorkbar('settings'));
  $('#workbench').onclick=()=>safe(()=>api.islandWorkbar(selected==='workbench'?workbenchTab:requestedTab||selected));
  function update(next) {
    state=next;
    IslandPresentation.apply(next.presentation||(next.expanded?'workbench':next.idle?'hidden':'capsule'));
    expand(next.expanded);
    const count=next.bridge.requests.length;
    const badge=$('#compact-count');
    badge.hidden=!count;
    if(badge.textContent!==String(count))badge.textContent=String(count);
    if(!expanded||!next.pills)return;
    const catalog=[
      {id:'workbench',name:'工作台',icon:'Widget'},
      {id:'chat',name:'问答',icon:'ChatDots'},
      {id:'desktop',name:'桌面',icon:'Palette'},
      {id:'desktop-pets',name:'桌宠',icon:'Paw'},
      {id:'agents',name:'Agent',icon:'CodeSquare',count},
      {id:'focus',name:'专注',icon:'Timer'},
      {id:'files',name:'文件库',icon:'Folder'},
      {id:'music',name:'音乐',icon:'Music'},
      ...next.integrations,
    ];
    const visible=catalog.filter(item=>{
      if(next.edition?.coding===false&&['agents','github'].includes(item.id))return false;
      return ['workbench','desktop','desktop-pets'].includes(item.id)||next.pills.includes(item.id)||item.count;
    });
    const signature=JSON.stringify(visible.map(({id,name,count})=>[id,name,count]));
    if(signature!==navSignature){
      navSignature=signature;
      const scroll=nav.scrollLeft;
      nav.innerHTML=visible.map(item=>`<button data-pill="${esc(item.id)}" title="${esc(item.name)}">${icon(item.icon,16)} ${esc(item.name)}${item.count?`<span class="count">${item.count}</span>`:''}</button>`).join('');
      nav.scrollLeft=scroll;
    }
    if(!visible.some(item=>item.id===selected))selected='workbench';
    renderPanel();
  }
  nav.onclick=event=>{
    const button=event.target.closest('button[data-pill]');
    if(!button)return;
    selected=button.dataset.pill;
    requestedTab=selected==='workbench'?workbenchTab:selected;
    renderPanel();
  };
  nav.onwheel=event=>{
    if(!event.deltaY)return;
    event.preventDefault();
    nav.scrollLeft+=event.deltaY;
  };
  function renderPanel() {
    if(!state||!expanded)return;
    for(const button of nav.children){
      const selectedHere=button.dataset.pill===selected;
      if(button.getAttribute('aria-pressed')!==String(selectedHere))button.setAttribute('aria-pressed',String(selectedHere));
    }
    const embedded=embeddedTabs.has(selected);
    frame.hidden=!embedded;
    panel.hidden=embedded;
    if(embedded){
      const tab=selected==='workbench'?workbenchTab:requestedTab?.split(':')[0]===selected?requestedTab:selected;
      const primary=selected!=='workbench',key=tab+':'+primary;
      if(!frame.hasAttribute('src'))frame.src=frame.dataset.src;
      if(frame.dataset.route!==key){
        frame.dataset.route=key;
        frame.contentWindow?.postMessage({type:'feimo:workbench-navigate',tab,primary},'*');
      }
      return;
    }
    const music=selected==='music';
    const data=music?state.music:state.integrations?.find(item=>item.id===selected);
    if(!data)return;
    const signature=selected+JSON.stringify(music?{...data,position:undefined,sampledAt:undefined}:data);
    if(panelSignature===signature)return;
    panelSignature=signature;
    panel.replaceChildren();
    if(music)musicCard(panel,data);
    else serviceCard(panel,data);
  }
  document.addEventListener('dragover',event=>{
    event.preventDefault();
    if(!document.body.classList.contains('file-drop-active')){
      document.body.classList.add('file-drop-active');
      void api.islandReveal();
    }
  });
  document.addEventListener('dragleave',event=>{
    if(!event.relatedTarget)document.body.classList.remove('file-drop-active');
  });
  document.addEventListener('drop',event=>{
    event.preventDefault();
    document.body.classList.remove('file-drop-active');
    safe(()=>FileDrop.importTransfer(event.dataTransfer,api));
  });
  document.querySelectorAll('[data-music]').forEach(button=>button.onclick=event=>{
    event.stopPropagation();
    safe(async()=>{
      const result=await api.musicCommand(button.dataset.music);
      if(result.error)throw Error(result.error);
    });
  });
  const progress=$('#music-progress');let dragging=false,seekPending=false,lyricAnimation=null;
  const paintProgress=()=>{const m=state?.music;if(!m?.available)return;const secs=dragging?Number(progress.value):MusicTimeline.position(m);progress.max=String(m.duration||1);if(!dragging&&!seekPending)progress.value=String(secs);progress.hidden=!(m.source==='smtc'&&m.canSeek&&m.duration>0);progress.disabled=progress.hidden;document.getElementById('compact').classList.toggle('has-seek',!progress.hidden);progress.style.setProperty('--music-fill',Math.min(100,Number(progress.value)/Number(progress.max)*100)+'%');const description=MusicTimeline.clock(Number(progress.value))+' / '+(m.duration?MusicTimeline.clock(m.duration):'未知时长');progress.setAttribute('aria-valuetext',description);progress.title=progress.disabled?'此播放器暂未提供可调节的播放进度':description;};
  progress.onpointerdown=e=>{e.stopPropagation();dragging=true;progress.setPointerCapture(e.pointerId);};
  progress.oninput=()=>{dragging=true;paintProgress();lyricTick();};
  progress.onpointercancel=()=>{dragging=false;paintProgress();lyricTick();};
  progress.onchange=()=>{const seconds=Number(progress.value);dragging=false;seekPending=true;safe(async()=>{try{const result=await api.musicCommand({command:'seek',seconds});if(result.error)throw Error(result.error);if(state)state.music=result;lyricTick();}finally{seekPending=false;paintProgress();lyricTick();}});};
  progress.onpointerup=()=>{dragging=false;};progress.onclick=e=>e.stopPropagation();
  const lyricRoot=$('#compact-lyric');
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let lyricTimer,lyricWidth=0;
  function layoutLyric(){
    const span=lyricRoot.firstElementChild;
    if(!span||!lyricRoot.dataset.text)return;
    lyricAnimation?.cancel();
    lyricAnimation=null;
    const width=lyricWidth=lyricRoot.clientWidth;
    const overflow=span.scrollWidth-width;
    const animate=width>0&&overflow>1&&!reducedMotion.matches;
    lyricRoot.classList.toggle('is-long',animate);
    if(!animate)return;
    // Keep the first and last letters clear of the fades during each pause.
    const fade=Math.min(12,Math.round(width*.14));
    lyricRoot.style.setProperty('--lyric-fade',fade+'px');
    const start='translateX('+fade+'px)',end='translateX(-'+(overflow+fade)+'px)';
    const travel=(overflow+2*fade)*36;
    const duration=travel+2100;
    lyricAnimation=span.animate([
      {transform:start,offset:0},{transform:start,offset:1050/duration},
      {transform:end,offset:1-1050/duration},{transform:end,offset:1},
    ],{duration,iterations:Infinity,direction:'alternate',easing:'linear'});
  }
  // A secondary activity or a pending request can change the available width
  // without changing either the track title or the outer capsule.
  new ResizeObserver(()=>{if(lyricWidth!==lyricRoot.clientWidth)layoutLyric();}).observe(lyricRoot);
  reducedMotion.addEventListener('change',layoutLyric);
  function lyricTick(){
    const music=state?.music;
    const compact=IslandPresentation.get()==='capsule'&&$('#compact').dataset.activity==='music';
    const full=expanded&&selected==='music';
    if(!music?.available||(!compact&&!full)||document.hidden){
      lyricAnimation?.cancel();
      lyricAnimation=null;
      delete lyricRoot.dataset.text;
      return;
    }
    const secs=dragging||seekPending?Number(progress.value):MusicTimeline.position(music);
    const text=MusicTimeline.lineAt(music.lyrics||[],secs)||music.title||'正在播放';
    if(full){
      const line=panel.querySelector('.music-line');
      if(line&&line.textContent!==text)line.textContent=text;
    }
    if(!compact)return;
    paintProgress();
    if(lyricRoot.dataset.text===text)return;
    lyricRoot.dataset.text=text;
    const span=document.createElement('span');
    span.textContent=text;
    lyricRoot.replaceChildren(span);
    layoutLyric();
  }
  function syncLyrics(){
    clearInterval(lyricTimer);
    lyricTick();
    if(!document.hidden&&state?.music?.playing&&(
      IslandPresentation.get()==='capsule'&&$('#compact').dataset.activity==='music'||expanded&&selected==='music'
    ))lyricTimer=setInterval(lyricTick,250);
  }
  window.addEventListener('feimo:surface',syncLyrics);
  window.addEventListener('feimo:compactActivity',syncLyrics);
  document.addEventListener('visibilitychange',syncLyrics);
  function navigate(tab){
    requestedTab=tab;
    const route=String(tab).split(':')[0];
    selected=embeddedTabs.has(route)||route==='music'?route:'workbench';
    if(selected==='workbench')workbenchTab=tab;
    delete frame.dataset.route;
    renderPanel();
  }
  window.addEventListener('message',event=>{
    if(event.source!==frame.contentWindow)return;
    if(event.data?.type==='feimo:workbench-busy')embeddedFocused=!!event.data.busy;
    if(event.data?.type==='feimo:workbench-ready'){
      delete frame.dataset.route;
      renderPanel();
    }
  });
  frame.onload=()=>{
    edited.clear();
    embeddedFocused=false;
    if(!frame.hasAttribute('src'))return;
    frame.contentDocument?.addEventListener('input',event=>{
      if(event.target.matches('textarea,input:not([type]),input[type="text"],[contenteditable="true"]'))edited.add(event.target);
    });
    delete frame.dataset.route;
    renderPanel();
  };
  api.onIslandNavigate(navigate);
  window.FeimoNavigate=navigate;
  api.onIslandChanged(next=>{update(next);syncLyrics();});
  api.onIslandExpanded(expand);
  api.onIslandMusic?.(music=>{
    if(!state)return;
    state.music=music;
    syncLyrics();
  });
  IslandPresentation.initial.then(next=>{
    update(next);
    syncLyrics();
  }).catch(error=>UI.toast(error.message,true));
})();
