'use strict';
(()=>{
 const api=window.api,$=s=>document.querySelector(s),{safe,esc,icon}=IslandWidgets;
 const dock=$('#quick-pills'),pill=$('#compact'),title=pill.querySelector('.compact-copy strong'),status=$('#compact-status');let state,hideTimer,cardType='',utility=null;
 const controls=document.createElement('span');controls.className='compact-controls';pill.insertBefore(controls,$('#compact-open'));
 const quick=[
  ['ChatDots','问答','chat'],['Translate','翻译','translate'],['NoteText','速记','notes'],
  ['ClipboardText','剪贴板','clipboard'],['Widget','桌面','desktop'],
  ['Timer','倒计时','focus'],['CalendarDays','日程','schedule'],['Calculator','计算器','calculator'],
  ['Image','截图','screenshot'],['Music','白噪音','noise'],['Palette','配色','palette'],
  ['Broom','清洗','clean'],['MagicWand','识图','ocr'],['ChartBar','额度','quota'],['Folder','存文件','files'],
 ];
 const row=document.createElement('div');
 row.className='quick-pill-row';
 row.dataset.rainGlass='';
 const card=document.createElement('section');
 card.className='quick-card';
 card.dataset.rainGlass='';
 card.hidden=true;
 dock.append(row,card);
 const more=document.createElement('button');
 more.className='quick-pill';
 more.id='quick-more';
 function showAll(on){
  row.classList.toggle('is-expanded',on);
  more.setAttribute('aria-expanded',String(on));
  more.innerHTML=icon(on?'Minus':'Add',18)+(on?'收起':'更多');
 }
 showAll(false);
 for(const [glyph,name,type]of quick){
  const button=document.createElement('button');
  button.className='quick-pill';
  button.dataset.tool=type;
  button.innerHTML=icon(glyph,18)+' '+esc(name);
  button.onclick=()=>safe(()=>open(type));
  row.append(button);
 }
 row.insertBefore(more,row.children[5]);
 more.onclick=()=>showAll(!row.classList.contains('is-expanded'));
 const drafts={};
 let operation=0;
 function closeCard(){
  operation++;
  utility?.destroy();
  utility=null;
  card.hidden=true;
  cardType='';
  card.replaceChildren();
  for(const button of row.querySelectorAll('[aria-pressed]'))button.removeAttribute('aria-pressed');
 }
 const close=()=>{
  closeCard();
  dock.hidden=true;
  if(row.classList.contains('is-expanded'))showAll(false);
  window.IslandHit?.();
 };
 function reveal(){clearTimeout(hideTimer);if(!$('#island').classList.contains('collapsed'))return;dock.hidden=false;void api.islandReveal();}
 function enter(source='capsule'){clearTimeout(hideTimer);api.islandHover(true,source);}
 function leave(e){if(e?.relatedTarget&&(document.getElementById('island-cards')?.contains(e.relatedTarget)||document.getElementById('island-bubble')?.contains(e.relatedTarget)||document.getElementById('bubble-appearance')?.contains(e.relatedTarget))){enter('card');return;}if(e?.relatedTarget&&(dock.contains(e.relatedTarget)||pill.contains(e.relatedTarget)||document.getElementById('island-cards')?.contains(e.relatedTarget)||document.getElementById('island-bubble')?.contains(e.relatedTarget)||document.getElementById('bubble-appearance')?.contains(e.relatedTarget))){enter();return;}clearTimeout(hideTimer);hideTimer=setTimeout(()=>{if(dock.matches(':hover')||pill.matches(':hover')||document.getElementById('island-cards')?.matches(':hover')||document.getElementById('island-bubble')?.matches(':hover')||document.getElementById('bubble-appearance')?.matches(':hover')||document.getElementById('bubble-appearance')?.contains(document.activeElement)||dock.contains(document.activeElement))return;api.islandHover(false);api.islandLeave();close();},450);}
 // Leave the transport under the cursor after pausing, even if a background
 // session is running. Higher-priority voice and request states still win.
 let keepMusic=false;
 pill.addEventListener('click',event=>{
  if(event.target.closest('button[data-music]:enabled'))keepMusic=true;
 },true);
 window.IslandQuickHover={enter,leave};api.onIslandResetHover(()=>{clearTimeout(hideTimer);close();});api.onIslandPresentation(value=>{if(value!=='capsule'){keepMusic=false;close();}});
 pill.onmouseenter=()=>{enter();reveal();};pill.onmouseleave=leave;dock.onmouseenter=()=>enter('quick');dock.onmouseleave=leave;
 $('#compact-open').onclick=e=>{e.stopPropagation();close();safe(()=>api.islandWorkbar('voice'));};
 const pet=$('#compact-pet');
 if(pet)pet.onclick=event=>{
  event.stopPropagation();
  close();
  safe(()=>api.islandWorkbar('desktop-pets'));
 };
 dock.onkeydown=event=>{
  if(event.key==='Escape'){
   event.stopPropagation();
   if(!card.hidden)closeCard();
   else if(row.classList.contains('is-expanded'))showAll(false);
   else{close();safe(()=>api.islandHide());}
  }
  if(!row.contains(event.target)||!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(event.key))return;
  const buttons=[...row.querySelectorAll('button')].filter(button=>button.getClientRects().length);
  const delta={ArrowRight:1,ArrowLeft:-1,ArrowUp:-6,ArrowDown:6}[event.key];
  const at=buttons.indexOf(event.target);
  if(at<0)return;
  event.preventDefault();
  buttons[(at+delta+buttons.length)%buttons.length]?.focus();
 };
 function head(text){utility?.destroy();utility=null;card.dataset.tool=cardType;card.hidden=false;card.innerHTML=`<div class="quick-card-heading"><strong>${esc(text)}</strong><button class="icon-btn" aria-label="关闭快捷卡片">${icon('CloseCircle',16)}</button></div><div class="quick-card-body"></div>`;card.scrollTop=0;card.querySelector('.quick-card-heading button').onclick=closeCard;
  row.querySelector('[data-tool="'+cardType+'"]')?.setAttribute('aria-pressed','true');return card.querySelector('.quick-card-body');}
 const action=(root,text,fn,primary=false)=>{const b=document.createElement('button');b.className='btn small'+(primary?' primary':'');b.textContent=text;b.onclick=()=>safe(fn);root.append(b);return b;};
 async function open(type){
  if(type===cardType&&!card.hidden){closeCard();return;}
  closeCard();
  const current=operation;
  cardType=type;
  await api.islandReveal();
  if(current!==operation)return;
  if(type==='desktop'){close();await api.islandWorkbar('desktop');return;}
  if(type==='noise'){close();await api.islandWorkbar('focus:soundscape');return;}
  if(type==='translate'){close();await api.translationStart();await api.islandSprite();return;}
  if(type==='screenshot'){close();await api.screenshot();return;}
  if(type==='clean'||type==='ocr'){close();await api.islandSprite();await api.clipboardRunQuick(type==='clean'?'text':'image');return;}
  if(type==='chat'){const body=head('问 FeiMo助手'),form=document.createElement('form'),input=document.createElement('textarea'),send=document.createElement('button');input.placeholder='想问什么？';input.value=drafts.chat||'';input.oninput=()=>{drafts.chat=input.value;};input.rows=3;input.setAttribute('aria-label','快捷问答问题');send.className='btn primary';send.textContent='发送';send.type='submit';form.append(input,send);body.append(form);form.onsubmit=e=>{e.preventDefault();const text=input.value.trim();if(!text)return;drafts.chat='';close();safe(()=>api.islandQuickChat(text));};input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();form.requestSubmit();}};input.focus();return;}
    if(type==='files'){await api.fileSelect();return;}
  const root=head(({focus:'专注一会儿',schedule:'日程',calculator:'计算器',clipboard:'剪贴板',notes:'记下一个想法',palette:'精选配色',quota:'Codex 额度'})[type]);
  if(type==='focus'){const f=await api.focusState();if(current!==operation)return;root.innerHTML=`<label>时长（分钟）<input type="number" min="1" max="720" value="25" aria-label="快捷计时分钟"></label><label>任务<select aria-label="快捷计时任务">${f.labels.map(l=>`<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></label><label>方式<select aria-label="快捷计时方式"><option value="pomodoro">番茄钟</option><option value="countdown">倒计时</option></select></label>`;const presets=document.createElement('div');
   presets.className='quick-presets';
   const input=root.querySelector('input');
   for(const minutes of [5,15,25,45]){
    const button=action(presets,minutes+' 分钟',()=>{input.value=String(minutes);input.dispatchEvent(new Event('input'));});
    button.dataset.minutes=String(minutes);
   }
   input.oninput=()=>{for(const button of presets.children)button.setAttribute('aria-pressed',String(button.dataset.minutes===input.value));};
   input.oninput();
   root.prepend(presets);
   action(root,'开始计时',async()=>{if(!input.reportValidity())return;await api.focusStart({minutes:+root.querySelector('input').value,labelId:root.querySelectorAll('select')[0].value,mode:root.querySelectorAll('select')[1].value});close();},true);}
  if(type==='schedule'){utility=FeimoCalendarUI.mount(root,{api,compact:true});return;}
  if(type==='calculator'){utility=FeimoCalculatorUI.mount(root);return;}
  if(type==='notes'){
   root.innerHTML='<input aria-label="速记标题" placeholder="标题（可选）" maxlength="80"><textarea aria-label="速记内容" placeholder="记下此刻的想法…" rows="4" maxlength="30000"></textarea>';
   const title=root.querySelector('input'),text=root.querySelector('textarea');
   title.value=drafts.title||'';
   text.value=drafts.note||'';
   title.oninput=()=>{drafts.title=title.value;};
   text.oninput=()=>{drafts.note=text.value;};
   const save=action(root,'保存速记',async()=>{
    if(!text.value.trim()){text.focus();return;}
    save.disabled=true;
    try{
     await api.toolboxSaveNote({title:title.value,text:text.value});
     if(drafts.note===text.value){drafts.title='';drafts.note='';}
     if(current===operation)root.textContent='已保存到速记';
    }finally{save.disabled=false;}
   },true);
  }
  if(type==='clipboard'){
   const {clips}=await api.toolboxState();
   if(current!==operation)return;
   const search=document.createElement('input'),results=document.createElement('div');
   search.type='search';
   search.placeholder='搜索剪贴板';
   search.setAttribute('aria-label','搜索剪贴板');
   results.className='quick-results';
   root.append(search,results);
   const filter=()=>{
    const query=search.value.trim().toLowerCase();
    results.replaceChildren();
    const matches=clips.filter(clip=>(clip.kind==='image'?'图片':clip.value.toLowerCase()).includes(query));
    for(const clip of matches.slice(0,10)){
     const button=action(results,clip.kind==='image'?'复制图片':clip.value.slice(0,100),async()=>{
      await api.toolboxCopyClip(clip.id);
      if(current===operation)button.textContent='已复制';
     });
     button.classList.add('quick-clip');
     if(clip.kind==='image'){
      const img=document.createElement('img');
      img.src=clip.value;
      img.alt='剪贴板图片';
      button.prepend(img);
     }
    }
    if(!matches.length)results.textContent=query?'没有匹配项':'暂无剪贴记录';
   };
   search.oninput=filter;
   filter();
   action(root,'收录当前剪贴板',async()=>{
    await api.toolboxCapture();
    if(current===operation){closeCard();await open('clipboard');}
   },true);
  }
  if(type==='palette'){for(const p of FeimoColors.curated){const line=document.createElement('div');line.className='quick-swatches';line.setAttribute('aria-label',p.name);for(const color of p.colors){const b=document.createElement('button');b.style.background=color;b.title=color;b.setAttribute('aria-label','复制 '+color);b.onclick=()=>safe(()=>api.clipboardWriteText(color));line.append(b);}root.append(line);}}
  if(type==='quota'){const limits=(await api.agentsSnapshot()).limits?.codex;root.textContent=limits?[['短时',limits.primary],['周度',limits.secondary]].filter(([,v])=>v).map(([n,v])=>`${n}剩余 ${Math.max(0,100-v.usedPercent).toFixed(0)}%`).join(' · '):'暂无账户额度，点击刷新获取。';action(root,'刷新额度',async()=>{await api.limitsRefresh();if(current===operation){closeCard();await open('quota');}});}
 }
 const selection=new CompactState.Selection();let controlKey='';
 const switcher=document.createElement('button');switcher.id='compact-switch';switcher.className='icon-btn';switcher.innerHTML=icon('SortDownUp',16);pill.insertBefore(switcher,$('#compact-open'));
 switcher.onclick=e=>{e.stopPropagation();selection.next();render();};
 function render(){if(!state)return;const quota=row.querySelector('[data-tool=quota]');if(quota)quota.hidden=state.edition?.coding===false;
  if(!state.music?.available)keepMusic=false;
  const rows=CompactState.activities(state,Date.now(),keepMusic),current=selection.update(rows),voice=state.voice||{},f=state.focus?.active,m=state.music||{};let buttons=[];
  const changed=pill.dataset.activity!==current.id;
  pill.dataset.activity=current.id;if(title.textContent!==current.name)title.textContent=current.name;if(status.textContent!==current.line)status.textContent=current.line;status.title=current.line;
  switcher.hidden=rows.length<2;switcher.setAttribute('aria-label','切换状态显示');switcher.title=rows.length>1?`切换状态（${rows.findIndex(r=>r.id===current.id)+1}/${rows.length}）：${rows.map(r=>r.name).join('、')}`:'';
  $('#compact-music').hidden=current.id!=='music';
  if(current.id!=='music')pill.classList.remove('has-seek');
  if(changed)window.dispatchEvent(new CustomEvent('feimo:compactActivity'));
  const toggle=$('#compact-music [data-music="toggle"]');
  const musicKey=String(!!m.playing);
  if(toggle.dataset.state!==musicKey){
   toggle.dataset.state=musicKey;
   toggle.innerHTML=icon(m.playing?'Pause':'Play',14);
   toggle.title=m.playing?'暂停音乐':'继续音乐';
   toggle.setAttribute('aria-label',toggle.title);
  }
  for(const [command,can]of [['toggle','canToggle'],['previous','canPrevious'],['next','canNext']])$('#compact-music [data-music="'+command+'"]').disabled=!m[can];
  if(current.id==='voice'&&['listening','paused'].includes(voice.phase))buttons=[['Pause',voice.phase==='paused'?'继续听写':'暂停听写',()=>api.voicePause()],['Stop','结束听写',()=>api.voiceFinish()]];
  else if(current.id==='attention')buttons=[['ChatDots','查看待处理事项',()=>api.islandWorkbar('agents')]];
  else if(current.id==='focus')buttons=[[f.status==='paused'?'Play':'Pause',f.status==='paused'?'继续计时':'暂停计时',()=>f.status==='paused'?api.focusResume():api.focusPause()],['Stop','结束计时',()=>api.focusStop()]];
  else if(current.id==='noise')buttons=[['Pause','暂停白噪音',()=>api.soundscapeCommand({playing:false})]];
  const key=current.id+':'+buttons.map(b=>b[1]).join('|');if(key!==controlKey){controlKey=key;controls.replaceChildren();
  if(current.id==='voice'&&voice.phase==='listening'){const wave=document.createElement('span');wave.className='compact-wave';for(let i=0;i<4;i++)wave.append(document.createElement('i'));controls.append(wave);}for(const [glyph,label,fn]of buttons){const b=document.createElement('button');b.className='icon-btn';b.innerHTML=icon(glyph,16);b.setAttribute('aria-label',label);b.onclick=e=>{e.stopPropagation();safe(fn);};controls.append(b);}}
  controls.querySelectorAll('.compact-wave i').forEach((bar,i)=>bar.style.height=(4+(voice.level||0)*14+Math.abs(Math.sin((voice.elapsed||0)+i))*8)+'px');
 }
 const hide=document.createElement('button');hide.id='compact-hide';hide.className='capsule-hide';hide.setAttribute('aria-label','收起胶囊');hide.title='收起胶囊 · 也可向上拖动';hide.innerHTML=icon('Minus',14);pill.append(hide);hide.onclick=e=>{e.stopPropagation();close();safe(()=>api.islandHide());};let swipe=null;pill.addEventListener('pointerdown',e=>{if(e.target.closest('button,input'))return;swipe={id:e.pointerId,y:e.clientY};pill.setPointerCapture(e.pointerId);});pill.addEventListener('pointerup',e=>{if(swipe&&swipe.id===e.pointerId&&swipe.y-e.clientY>20){close();safe(()=>api.islandHide());}swipe=null;});pill.addEventListener('pointercancel',()=>{swipe=null;});pill.addEventListener('wheel',e=>{if(e.deltaY< -12&&!e.target.closest('input')){e.preventDefault();close();safe(()=>api.islandHide());}},{passive:false});
 api.onIslandChanged(s=>{state=s;render();});api.onVoiceChanged(v=>{if(state){state.voice=v;render();}});api.onFocusTick(f=>{if(state){state.focus.active=f;render();}});api.onSoundscapeChanged(n=>{if(state){state.noise=n;render();}});api.onAgentsSnapshot(a=>{if(state){state.agents=a;render();}});api.onIslandExpanded(on=>{if(on)close();});api.onIslandMusic?.(music=>{if(state){state.music=music;render();}});IslandPresentation.initial.then(s=>{state=s;render();});
 new ResizeObserver(()=>window.IslandHit?.()).observe(dock);
})();
