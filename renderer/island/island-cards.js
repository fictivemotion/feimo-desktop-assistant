'use strict';
(()=>{
 const root=document.createElement('aside');root.id='island-cards';root.hidden=true;root.setAttribute('aria-label','FeiMo助手提醒与回答');document.body.append(root);
 let cards=[],selected='',replyId='',follow=true,lastCount=0,stamp='',reading=false,dialogId='',lastState=null,lyricsDismissed='',focusDismissed='',lastNotice='',activityDismissed=new Set(),lastVoice='';
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
 const bubble=el('section',null,'island-message-bubble');bubble.id='island-bubble';bubble.hidden=true;bubble.setAttribute('aria-label','FeiMo助手消息气泡');
 bubble.dataset.rainGlass='';
 const preview=el('div',null,'bubble-preview'),musicTail=el('span','🎶','bubble-music-tail');musicTail.hidden=true;bubble.append(musicTail,preview);document.body.append(bubble);
 const bubbleButton=(text,label,fn,cls)=>{const b=el('button',text,cls);b.type='button';b.setAttribute('aria-label',label);b.title=label;b.onclick=e=>{e.stopPropagation();IslandWidgets.safe(fn);};bubble.append(b);return b;};
 const selectedCard=()=>cards.find(c=>c.dataset.key===selected);
 const dismissSelected=()=>{const c=selectedCard();if(!c||bubble.classList.contains('collapsing'))return;const key=c.dataset.key;bubble.classList.add('collapsing');setTimeout(()=>{if(selected===key)bubble.classList.remove('collapsing');c.querySelector('.pop-heading button:last-child')?.click();},180);};
 const dismiss=bubbleButton('<','收起气泡',dismissSelected,'bubble-close');
 const exitTranslation=bubbleButton('退出','退出翻译模式',()=>api.translationStop(),'bubble-translation-exit');
 exitTranslation.hidden=true;
 let bubbleClickTimer,replayClick=false;
 bubble.onclick=event=>{
  if(event.target.closest('button,input,a')||cards.length<2)return;
  const bounds=bubble.getBoundingClientRect();
  reading=false;
  select(event.clientX<bounds.left+bounds.width/2?-1:1);
 };
 // Wait for a possible double click before activating a bubble control or switching cards.
 bubble.addEventListener('click',event=>{
  if(replayClick||event.detail===0)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  clearTimeout(bubbleClickTimer);
  if(event.detail>1)return;
  const {target,clientX,clientY}=event;
  bubbleClickTimer=setTimeout(()=>{
   if(!target.isConnected||target.closest('[hidden]'))return;
   replayClick=true;
   try{target.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX,clientY}));}
   finally{replayClick=false;}
  },350);
 },true);
 bubble.addEventListener('dblclick',event=>{
  event.preventDefault();
  event.stopPropagation();
  clearTimeout(bubbleClickTimer);
  getSelection()?.removeAllRanges();
  window.IslandBubbleAppearance?.toggle();
 },true);
 bubble.tabIndex=0;
 bubble.title='左侧上一条，右侧下一条。双击调整外观';
 bubble.onkeydown=event=>{
  if(event.target!==bubble)return;
  if(event.key==='F2')window.IslandBubbleAppearance?.toggle();
  else if(event.key==='Delete')dismissSelected();
  else if(cards.length>1&&['ArrowLeft','ArrowRight'].includes(event.key))select(event.key==='ArrowLeft'?-1:1);
  else return;
  event.preventDefault();
 };
 const open=bubbleButton('↗','展开完整消息',()=>{reading=true;arrange();},'bubble-expand');
 const musicControls=el('div',null,'bubble-music-controls');musicControls.hidden=true;bubble.insertBefore(musicControls,exitTranslation);
 const musicButton=(command,label)=>{const b=el('button',null,'bubble-music-button');let pending=false;b.type='button';b.setAttribute('aria-label',label);b.title=label;b.onclick=e=>{e.stopPropagation();if(b.disabled||pending)return;pending=true;IslandWidgets.safe(async()=>{b.disabled=true;try{const result=await api.musicCommand(command);if(result?.error)throw Error(result.error);if(result&&typeof result.playing==='boolean')update({...lastState,music:result});}finally{pending=false;previewMessage();}});};musicControls.append(b);return b;};
 const musicToggle=musicButton('toggle','暂停音乐'),musicNext=musicButton('next','下一首');musicNext.append(ReiconFilled.create('Next',14));
 const action=(text,fn)=>{const b=el('button',text,'btn small');b.onclick=e=>{e.stopPropagation();IslandWidgets.safe(fn);};return b;};
 function update(s){lastState=s;const rows=[];for(const n of s.notices||[])if(Date.now()-(n.at||n.id)<60000&&(!n.expiresAt||Date.now()<n.expiresAt))rows.push({key:'n'+n.id,notice:n,title:n.title||'FeiMo助手提醒',text:n.text});const r=s.reply;if(r){if(replyId!==r.id){replyId=r.id;follow=true;lastCount=0;}const pages=r.pages?.length?r.pages:['让我想想喔 💭'];pages.forEach((text,i)=>rows.push({key:'r'+r.id+':'+i,reply:r,title:'FeiMo助手 · '+(i+1)+' / '+pages.length,text,index:i}));if(follow&&pages.length!==lastCount)selected=rows.at(-1).key;lastCount=pages.length;}
  const f=s.focus?.active;if(f&&f.id!==focusDismissed){const ms=f.status==='running'?Math.max(0,f.endsAt-Date.now()):f.remainingMs,seconds=Math.ceil(ms/1000),text=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')+' · '+(f.status==='paused'?'已暂停':'专注中');rows.push({key:'f'+f.id,focus:f,title:'专注倒计时',text});}  const m=s.music;if(m?.playing||(m?.available&&selectedCard()?.dataset.kind==='music')){const key=[m.player,m.title,m.artist].join('|');if(key!==lyricsDismissed){const text=window.MusicTimeline?.lineAt(m.lyrics||[],MusicTimeline.position(m))||m.title||'音乐播放中';rows.push({key:'m'+key,musicKey:key,title:m.title||'音乐',text,hasLyrics:!!m.lyrics?.length});}}
const live=s.agents?.sessions?.find(a=>a.status==='needs_input')||s.agents?.sessions?.find(a=>a.status==='running');if(live&&!activityDismissed.has('agent'))rows.push({key:'agent',kind:'agent',title:live.source||'Coding 会话',text:live.lastSummary||live.title||'正在工作…',action:'agents',actionLabel:'查看会话'});if(!live)activityDismissed.delete('agent');const pending=s.bridge?.requests?.length||0;if(pending&&!rows.some(r=>r.notice?.kind==='approval'))rows.push({key:'approval',kind:'attention',title:'等待你的决定',text:pending+' 项会话操作等待你的确认',action:'agents',actionLabel:'查看请求'});if(s.voice?.active&&s.voice.id!==lastVoice){lastVoice=s.voice.id;selected='v'+s.voice.id;activityDismissed.delete(selected);}if(!s.voice?.active)lastVoice='';if(s.voice?.active&&!activityDismissed.has('v'+s.voice.id))rows.push({key:'v'+s.voice.id,kind:'voice',title:'语音输入',text:s.voice.text?.trim()||s.voice.message||'正在听写…'});if(s.noise?.playing&&!activityDismissed.has('noise'))rows.push({key:'noise',kind:'noise',title:'白噪音',text:'白噪音播放中'});if(s.translation?.enabled&&!rows.some(r=>r.notice)&&!activityDismissed.has('translation'))rows.push({key:'translation',kind:'translation',title:'翻译官',text:s.translation.busy?'正在翻译…':'复制文本即可自动翻译'});if(!s.noise?.playing)activityDismissed.delete('noise');if(!s.translation?.enabled)activityDismissed.delete('translation');const newestNotice=rows.find(r=>r.notice)?.key;if(newestNotice&&newestNotice!==lastNotice&&!r&&!reading)selected=newestNotice;lastNotice=newestNotice||'';const signature=JSON.stringify([
   rows.map(({reply,focus,...row})=>row),
   r?.phase,r?.full,s.voice?.phase,m?.playing,m?.canToggle,m?.canNext,s.translation?.enabled,
  ]);
  if(signature===stamp)return;
  stamp=signature;if(!rows.some(x=>x.key===selected)){const previousKind=selectedCard()?.dataset.kind;selected=rows.find(x=>(x.kind|| (x.musicKey?'music':x.focus?'focus':x.reply?'reply':'notice'))===previousKind)?.key||rows[0]?.key||'';}const identity=selected.startsWith('r')?selected.slice(0,selected.lastIndexOf(':')):selected;if(identity!==dialogId){reading=false;dialogId=identity;bubble.classList.remove('collapsing');}const previous=new Map(cards.map(x=>[x.dataset.key,x]));cards=rows.map(item=>{let c=previous.get(item.key);if(!c){c=el('article',null,'island-pop-card');c.dataset.rainGlass='';c.dataset.key=item.key;c.append(el('header',null,'pop-heading'),el('div',null,'pop-body'),el('div',null,'pop-actions'));c.onclick=()=>{if(selected!==item.key){selected=item.key;follow=false;arrange();}};c.onkeydown=e=>{if(e.target===c&&['Enter',' '].includes(e.key)){e.preventDefault();selected=item.key;follow=false;arrange();}};root.append(c);}c.dataset.kind=item.kind||(item.musicKey?'music':item.focus?'focus':item.reply?'reply':'notice');c.dataset.expandable=String(!!(item.reply||item.notice?.archive||item.notice?.html||item.notice?.metrics||item.notice?.action||item.action));c.dataset.full=item.reply?.full||item.full||'';const header=c.querySelector('header');header.replaceChildren(el('strong',item.title),action('收起',()=>{reading=false;arrange();}),action('×',()=>item.kind?(activityDismissed.add(item.key),update(lastState)):item.focus?(focusDismissed=item.focus.id,update(lastState)):item.musicKey?(lyricsDismissed=item.musicKey,update(lastState)):item.reply?api.islandReplyClose():api.islandDismissNotice(item.notice.id)));const body=c.querySelector('.pop-body');if(c.dataset.text!==item.text){c.dataset.text=item.text;if(['voice','focus','noise','translation','agent','attention'].includes(c.dataset.kind)||item.musicKey){
    body.textContent=item.text;
   }else body.replaceChildren(UI.renderMarkdown(item.text));const n=item.notice;if(n){if(n.subtitle)body.prepend(el('p',n.subtitle,'pop-subtitle'));if(n.summary)body.append(el('p',n.summary));if(n.html){const rich=el('div',null,'md');if(window.DOMPurify)rich.innerHTML=DOMPurify.sanitize(n.html,{ALLOWED_TAGS:['p','div','span','br','strong','em','s','u','code','pre','blockquote','ul','ol','li','h1','h2','h3','h4','table','thead','tbody','tr','th','td','hr'],ALLOWED_ATTR:['class','data-latex','data-type'],ALLOW_DATA_ATTR:false});else rich.textContent=new DOMParser().parseFromString(n.html,'text/html').body.textContent;body.append(rich);if(window.katex)for(const node of rich.querySelectorAll('[data-latex]'))katex.render(node.getAttribute('data-latex'),node,{throwOnError:false,displayMode:node.getAttribute('data-type')==='block-math',trust:false});}if(n.metrics){const metrics=el('div',null,'pop-metrics');for(const m of n.metrics){const cell=el('span');cell.append(el('strong',String(m.value)),el('small',m.label));metrics.append(cell);}body.append(metrics);}for(const w of n.windows||[]){const meter=el('div',null,'pop-quota'),progress=el('progress');progress.max=100;progress.value=Math.max(0,Math.min(100,w.usedPercent));meter.append(el('strong',w.label+' · 剩余 '+Math.round(100-w.usedPercent)+'%'),progress);if(w.resetsAt)meter.append(el('small',new Date(w.resetsAt).toLocaleString('zh-CN')+' 重置'));body.append(meter);}}if(window.renderMathInElement&&/[\\$]/.test(item.text))renderMathInElement(body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'\\[',right:'\\]',display:true},{left:'\\(',right:'\\)',display:false},{left:'$',right:'$',display:false}],throwOnError:false,trust:false,ignoredClasses:['feimo-math']});}const controls=c.querySelector('.pop-actions');controls.replaceChildren();if(item.notice?.archive){
   if(!body.classList.contains('archive-chooser')&&s.files)FileLibraryUI.choose(body,item.notice.archive,s.files,api,()=>api.islandDismissNotice(item.notice.id));
  }else if(item.reply){controls.append(action('上一段',()=>select(-1)),action('下一段',()=>select(1)),action('复制全文',()=>api.clipboardWriteText(item.reply.full)));if(['thinking','streaming'].includes(item.reply.phase))controls.append(action('停止',()=>api.chatStop()));}else if(item.focus){controls.append(action(item.focus.status==='paused'?'继续':'暂停',()=>item.focus.status==='paused'?api.focusResume():api.focusPause()),action('结束',()=>api.focusStop()));}else{if(item.action)controls.append(action(item.actionLabel,()=>api.islandWorkbar(item.action)));if(item.notice?.action)controls.append(action(item.notice.actionLabel||'打开工作台',()=>api.islandWorkbar(item.notice.action)));}if(s.translation?.enabled)controls.append(action('退出',()=>api.translationStop()));c.tabIndex=0;return c;});for(const [key,node]of previous)if(!rows.some(x=>x.key===key))node.remove();root.hidden=!cards.length;arrange();}
 function select(step){const pool=reading&&selectedCard()?.dataset.kind==='reply'?cards.filter(c=>c.dataset.kind==='reply'):cards;if(!pool.length)return;follow=false;const i=pool.findIndex(c=>c.dataset.key===selected);selected=pool[(i+step+pool.length)%pool.length].dataset.key;arrange();}
 const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)'),textScroller=new FeimoBubbleText.Scroller(()=>reducedMotion.matches);
 function scrollBubbleText(){
  const viewport=preview.querySelector('.bubble-text'),line=preview.querySelector('.bubble-text-line');
  const kind=selectedCard()?.dataset.kind;
  const scrolling=['voice','conversation','music'].includes(kind);
  viewport?.classList.toggle('static-preview',!scrolling);
  if(viewport&&!scrolling){
   viewport.title=line.textContent;
   viewport.setAttribute('aria-label',line.textContent);
  }
  textScroller.update(viewport,line,{identity:selected,latest:kind==='voice',visible:scrolling&&!document.hidden&&!bubble.hidden&&getComputedStyle(bubble).display!=='none'});
 }
 let textFrame=null;const refreshText=()=>{if(textFrame===null)textFrame=requestAnimationFrame(()=>{textFrame=null;scrollBubbleText();});};
 new ResizeObserver(refreshText).observe(preview);reducedMotion.addEventListener('change',refreshText);document.addEventListener('visibilitychange',refreshText);document.fonts?.ready.then(()=>place());
 preview.addEventListener('wheel',event=>{const viewport=preview.querySelector('.bubble-text.manual-scroll');if(!viewport)return;viewport.scrollLeft+=event.deltaX||event.deltaY;event.preventDefault();},{passive:false});
 addEventListener('bubble-font-changed',()=>{place();requestAnimationFrame(scrollBubbleText);});
 function previewMessage(){const c=selectedCard();bubble.hidden=!c||reading;root.hidden=!c||!reading;exitTranslation.hidden=!lastState?.translation?.enabled;bubble.classList.toggle('translating',!exitTranslation.hidden);if(!c){scrollBubbleText();return;}const plain=c.dataset.kind==='voice'?(c.dataset.text||'').replace(/\s+/g,' ').trim():c.querySelector('.pop-body').textContent.trim();if(preview.dataset.kind!==c.dataset.kind){preview.dataset.kind=c.dataset.kind;const text=el('span',null,'bubble-text');text.append(el('span',plain,'bubble-text-line'+(c.dataset.kind==='voice'?' voice-transcript-line':'')));preview.replaceChildren(text);if(c.dataset.kind==='voice'){preview.append(action('暂停',()=>api.voicePause()),action('结束',()=>api.voiceFinish()));}if(c.dataset.kind==='noise'){preview.append(action('暂停',()=>api.soundscapeCommand({playing:false})));}if(c.dataset.kind==='focus'){preview.append(action(lastState.focus?.active?.status==='paused'?'继续':'暂停',()=>lastState.focus?.active?.status==='paused'?api.focusResume():api.focusPause()),action('结束',()=>api.focusStop()));}}preview.dataset.text=plain;const textNode=preview.querySelector('.bubble-text-line');if(textNode&&textNode.textContent!==plain)textNode.textContent=plain;const pauseButton=preview.querySelector('button');if(c.dataset.kind==='focus'&&pauseButton)pauseButton.textContent=lastState.focus?.active?.status==='paused'?'继续':'暂停';musicTail.hidden=c.dataset.kind!=='music';musicControls.hidden=musicTail.hidden;if(!musicControls.hidden){const m=lastState.music||{},icon=m.playing?'Pause':'Play',label=m.playing?'暂停音乐':'继续播放';if(musicToggle.dataset.playIcon!==icon){musicToggle.dataset.playIcon=icon;musicToggle.replaceChildren(ReiconFilled.create(icon,14));}musicToggle.setAttribute('aria-label',label);musicToggle.title=label;musicToggle.disabled=!m.canToggle;musicNext.disabled=!m.canNext;}bubble.classList.toggle('focus-widget',['focus','voice','noise'].includes(c.dataset.kind));bubble.classList.toggle('voice-transcript',c.dataset.kind==='voice');if(c.dataset.kind==='voice'){const pause=preview.querySelector('button');if(pause)pause.textContent=lastState.voice.phase==='paused'?'继续':'暂停';}preview.setAttribute('aria-label',c.querySelector('.pop-heading strong').textContent);open.hidden=['focus','voice','noise'].includes(c.dataset.kind)||!(c.dataset.expandable==='true'||plain.length>90);}
 function place(){
  const metrics=FeimoBubbleText.metrics(90, Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bubble-custom-font'))||undefined);
  const {font,actionFont}=metrics, control=Math.max(18,Math.round(font*1.25)), gap=Math.max(4,Math.round(font*.3));
  const edgeGap=Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--top-edge-gap'))||0;
  bubble.style.setProperty('--bubble-font',font+'px');
  bubble.style.setProperty('--bubble-control-size',control+'px');
  bubble.style.setProperty('--bubble-action-height',control+'px');
  bubble.style.setProperty('--bubble-action-font',actionFont+'px');
  bubble.style.setProperty('--bubble-gap',gap+'px');
  bubble.style.setProperty('--bubble-padding',Math.max(8,Math.round(font*.65))+'px');
  dismiss.hidden=document.body.classList.contains('hide-bubble-dismiss');
  previewMessage();
  const top=Math.max(2,edgeGap+2);
  const horizontal=window.IslandBubbleAppearance?.horizontalPosition()??null;
  const center=BubbleAppearance.topAnchor(innerWidth,horizontal);
  const span=BubbleAppearance.topAnchorSpan(innerWidth);
  bubble.dataset.placement='center';
  Object.assign(bubble.style,{left:center+'px',translate:'-50% 0',top:top+'px'});
  const text=preview.querySelector('.bubble-text');
  if(open.hidden&&!bubble.classList.contains('focus-widget')&&text&&text.clientWidth>0&&text.querySelector('.bubble-text-line').scrollWidth>text.clientWidth+1)open.hidden=false;
  const cardWidth=Math.min(460,horizontal===null?innerWidth-16:span);
  Object.assign(root.style,{left:center+'px',top:top+'px',width:cardWidth+'px',translate:'-50% 0'});
  root.style.setProperty('--read-space',Math.max(120,innerHeight-top-16)+'px');scrollBubbleText();updateActivity();requestAnimationFrame(()=>window.IslandHit?.());

 }
 function updateActivity(){
  const kind=selectedCard()?.dataset.kind;
  if(window.IslandActivity!==kind){window.IslandActivity=kind;dispatchEvent(new CustomEvent('feimo:topActivity',{detail:kind}));}
  window.IslandBubbleAppearance?.place();
  refreshLyrics();
 }
 let lastReading=false;
 function arrange(){const isReading=!!(reading&&selectedCard());if(lastReading!==isReading){lastReading=isReading;api.islandReading?.(isReading);}root.style.setProperty('--stack-depth',String(Math.min(2,Math.max(0,cards.length-1))));place();const i=cards.findIndex(c=>c.dataset.key===selected);cards.forEach((c,j)=>{const depth=(i-j+cards.length)%cards.length;c.hidden=depth>2||(reading&&selectedCard()?.dataset.kind!=='reply'&&depth!==0);c.classList.toggle('front',depth===0);c.style.setProperty('--depth',String(depth));c.style.zIndex=String(20-depth);c.querySelector('.pop-body').hidden=depth!==0;c.querySelector('.pop-actions').hidden=depth!==0;c.setAttribute('aria-label',depth===0?'当前卡片':'点击切换到此卡片');});root.classList.toggle('has-cards',!!cards.length);requestAnimationFrame(()=>window.IslandHit?.());}
 for(const node of [root,bubble]){node.onmouseenter=()=>window.IslandQuickHover?.enter('card');node.onmouseleave=e=>window.IslandQuickHover?.leave(e);}
 const merge=patch=>lastState?update({...lastState,...patch}):IslandPresentation.initial.then(s=>update({...s,...patch}));
 api.onIslandNotices?.(notices=>{
  // The full archive prompt arrives with its project list in the next host snapshot.
  if(notices.some(notice=>notice.archive)&&!lastState?.files)return;
  merge({notices});
 });
 api.onIslandMusic?.(music=>merge({music}));
 api.onFocusTick(f=>{if(lastState)update({...lastState,focus:{...lastState.focus,active:f}});});api.onIslandChanged(update);api.onVoiceChanged?.(voice=>{if(lastState)update({...lastState,voice});});api.onIslandReply(reply=>merge({reply}));new ResizeObserver(()=>window.IslandHit?.()).observe(root);const geometry=new ResizeObserver(place);for(const id of ['compact','quick-pills']){const node=document.getElementById(id);if(node)geometry.observe(node);}const dock=document.getElementById('quick-pills');if(dock)new MutationObserver(place).observe(dock,{attributes:true,attributeFilter:['hidden']});window.addEventListener('resize',place);
 // Focus and transcription have dedicated events. Only synchronized lyrics need
 // local interpolation between media samples, and only while a line is visible.
 let lyricTimer;
 function refreshLyrics(){
  clearInterval(lyricTimer);
  const music=lastState?.music;
  if(document.hidden||IslandPresentation.get()!=='sprite'||selectedCard()?.dataset.kind!=='music'||!music?.playing||!music.lyrics?.length)return;
  lyricTimer=setInterval(()=>{
   const current=lastState.music;
   const text=MusicTimeline.lineAt(current.lyrics,MusicTimeline.position(current))||current.title||'音乐播放中';
   if(selectedCard()?.dataset.text!==text)update(lastState);
  },250);
 }
 addEventListener('feimo:surface',refreshLyrics);
 document.addEventListener('visibilitychange',refreshLyrics);
 IslandPresentation.initial.then(update);
 window.IslandCards={update,place};
})();
