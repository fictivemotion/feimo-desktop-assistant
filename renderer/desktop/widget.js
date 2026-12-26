'use strict';
(()=>{
 const bridge=window.widgetApi,$=id=>document.getElementById(id),shell=$('widget'),content=$('widget-content'),status=$('widget-status');let hoverTimer=null,leaveTimer=null,pointerInside=false,resizing=false,dockDrag=null,suppressDockClick=false;let item=null,calendar=null,chat=null,route='list',generation=0,disposed=false,query='',project='',folder='',referenceRelative='',notes=[],dirty=false;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
 const run=async fn=>{try{status.textContent='';return await fn();}catch(error){status.textContent=error.message||String(error);}};
 const button=(text,fn,cls='dw-button')=>{const b=el('button',text,cls);b.type='button';b.onclick=()=>run(fn);return b;};
 const call=(method,value)=>bridge.call(method,value),save=patch=>run(()=>bridge.update(item.id,patch));
 const api={calendarComplete:value=>call('calendarComplete',value),calendarView:value=>call('calendarView',value),calendarAdd:value=>call('calendarAdd',value),calendarUpdate:value=>call('calendarUpdate',value),calendarRemove:(source,externalId,options)=>call('calendarRemove',{source,externalId,...options}),calendarCategorySave:value=>call('calendarCategorySave',value),calendarPlan:value=>call('calendarPlan',value),calendarPlanCancel:value=>call('calendarPlanCancel',value),onCalendarChanged:bridge.onCalendarChanged,onCalendarPlannerProgress:bridge.onCalendarPlannerProgress};
 const fileApi={fileManage:value=>call('fileManage',value),fileImportInto:value=>call('fileImportInto',value),fileCreate:value=>call('fileCreate',value),fileDrag:bridge.fileDrag,filePath:bridge.filePath};
 const date=value=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
 let parked=false,releaseTimer,refreshTimer,loading=null,mounted=false;
 const loaded=new Map();
 function loadAsset(src){
  if(loaded.has(src))return loaded.get(src);
  const task=new Promise((resolve,reject)=>{
   const css=src.endsWith('.css');
   const node=document.createElement(css?'link':'script');
   if(css){node.rel='stylesheet';node.href=src;}
   else{node.async=false;node.src=src;}
   node.onload=resolve;
   node.onerror=()=>{loaded.delete(src);node.remove();reject(Error('卡片组件加载失败，请收起后重新展开。'));};
   document.head.insertBefore(node,document.querySelector('link[href="../shared/desktop-widgets.css"]'));
  });
  loaded.set(src,task);
  return task;
 }
 function loadMarkdown(){
  return Promise.all([
   '../../node_modules/marked/lib/marked.umd.js','../../node_modules/dompurify/dist/purify.min.js',
   '../../node_modules/katex/dist/katex.min.css','../../node_modules/katex/dist/katex.min.js','../shared/markdown.js',
  ].map(loadAsset));
 }
 async function mount(){
  if(item.kind==='calendar')await Promise.all(['../shared/island-widgets.css','../../lib/calendar/model.js','../shared/calendar-ui.js'].map(loadAsset));
  if(item.kind==='files')await Promise.all(['../shared/island-widgets.css','../shared/file-management.css','../shared/file-management-ui.js','../shared/reicon-duotone.js','../shared/file-library-ui.js'].map(loadAsset));
  if(item.kind==='chat')await Promise.all([loadMarkdown(),loadAsset('chat.css'),loadAsset('chat.js')]);
  if(disposed||parked||item.collapsed)return;
  mounted=true;
  if(item.kind==='chat'){
   chat=FeimoChat.mount(content,{call,onChanged:bridge.onQaChanged,filePath:bridge.filePath,onInteraction:scheduleCollapse});
  }else if(item.kind==='calendar'){
   calendar=FeimoCalendarUI.mount(content,{api,desktop:true,initialView:item.calendarView,
    onModeChange:mode=>save({calendarView:mode}),onViewChange:()=>clearTimeout(leaveTimer)});
  }else await refresh();
 }
 function showContent(){
  if(parked||item.collapsed||loading)return;
  if(mounted){void run(()=>calendar?calendar.refresh():refresh());return;}
  loading=run(mount).finally(()=>loading=null);
 }
 function updateControls(){
  if($('widget-settings').hidden)return;
  const controls=$('widget-controls');
  const key=JSON.stringify(Object.fromEntries(Object.entries(item).filter(([name])=>
   !['bounds','collapsed','nativeMaterials','nativeSupported','effectiveMaterial','avoiding','temporarilyHidden','dragging','radius','theme','material','materialIntensity','opacity'].includes(name))));
  if(shell._controlsKey!==key){
   shell._controlsKey=key;
   controls.replaceChildren(FeimoDesktopSettings.controls(item,save));
   if(item.groupId)controls.append(button('移出组合',()=>bridge.detach()));
  }
  FeimoDesktopSettings.syncAppearance(controls,item);
 }
 function apply(next){
  if(disposed)return;
  const previous=item;
  item=next;
  if(item.collapsed)window.FileManagementUI?.dismiss();
  document.title='FeiMo助手 · '+item.title;
  $('widget-title').textContent=item.title;
  $('widget-title').title=item.groupId?'已组合 '+item.groupCount+' 张卡片，移动与宽度联动':item.title;
  shell.dataset.kind=item.kind;
  shell.dataset.theme=item.theme;
  shell.dataset.material=item.material||'transparent';
  const appearance=FeimoWidgetMaterials.appearance(item.material,item.opacity,item.materialIntensity,item.nativeMaterials!==false&&!(item.dockSide&&item.collapsed));
  shell.style.setProperty('--dw-tint',appearance.tint);
  shell.style.setProperty('--dw-grain',appearance.grain);
  shell.dataset.materialFallback=String(appearance.fallback);
  shell.dataset.collapsed=String(item.collapsed);
  shell.dataset.docked=String(!!item.dockSide);
  shell.dataset.dockSide=item.dockSide||'';
  const header=shell.querySelector('.dw-header'),tab=!!item.dockSide&&item.collapsed;
  header.tabIndex=tab?0:-1;
  header.setAttribute('role',tab?'button':'group');
  header.setAttribute('aria-label',tab?'展开'+item.title+'卡片':item.title);
  header.title=tab?item.title+' · 点击展开，拖动移出侧边':'';
  $('widget-title').tabIndex=item.collapsed&&!tab?0:-1;
  shell.dataset.locked=String(item.locked);
  shell.dataset.dragging=String(!!item.dragging);
  shell.style.setProperty('--dw-alpha',item.opacity);
  shell.style.setProperty('--dw-font',item.fontSize+'px');
  shell.style.setProperty('--dw-radius',item.radius+'px');
  if(!previous)$('widget-icon').replaceChildren(ReiconFilled.create(FeimoDesktopSettings.icons[item.kind],18));
  if(previous?.collapsed!==item.collapsed){
   $('collapse').replaceChildren(ReiconFilled.create(item.collapsed?'Add':'Minus',16));
   $('collapse').title=item.collapsed?'展开卡片':'收起卡片';
   $('collapse').setAttribute('aria-label',$('collapse').title);
   if(item.collapsed)clearTimeout(refreshTimer);
  }
  $('lock').setAttribute('aria-pressed',String(item.locked));
  $('lock').title=item.locked?'解锁位置与大小':'锁定位置与大小';
  $('lock').setAttribute('aria-label',$('lock').title);
  $('resize').hidden=item.locked||item.collapsed;
  updateControls();
  if(!previous||previous.collapsed!==item.collapsed)showContent();
  else if(item.days!==previous.days||item.todoLayout!==previous.todoLayout||
    item.folderIconSize!==previous.folderIconSize||item.folderIconStyle!==previous.folderIconStyle)void run(refresh);
  scheduleCollapse();
 }
 async function refresh(){
  if(disposed||!mounted||parked||item.collapsed||['calendar','chat'].includes(item.kind)||route!=='list')return;
  if(content.contains(document.activeElement)&&document.activeElement.matches('input:not([type=checkbox]),textarea,select'))return;
  const id=++generation;
  const data=await call(item.kind==='todo'?'calendarView':item.kind==='files'?'files':'notes');
  if(disposed||id!==generation||route!=='list'||parked||item.collapsed)return;
  if(item.kind==='todo')renderTodo(data);
  else if(item.kind==='files')renderFiles(data);
  else{notes=data;renderNotes();}
 }
 function scheduleRefresh(){
  clearTimeout(refreshTimer);
  if(parked||!item||item.collapsed)return;
  refreshTimer=setTimeout(()=>void run(refresh),90);
 }
 function offerRelease(){
  if(!parked||disposed)return;
  if(chat?.isBusy()||window.FileManagementUI?.isBusy()||dirty||route!=='list'||calendar?.isEditing()||
    query||project||folder||!$('widget-settings').hidden){
   releaseTimer=setTimeout(offerRelease,30000);
   return;
  }
  bridge.releaseIdle();
 }
 function setParked(value){
  parked=value;
  clearTimeout(releaseTimer);
  clearTimeout(leaveTimer);
  clearTimeout(refreshTimer);
  if(parked){
   generation++;
   releaseTimer=setTimeout(offerRelease,20000);
  }else if(item){
   showContent();
   scheduleCollapse();
  }
 }
 function renderTodo(data){
  const wasOpen=content.querySelector('.dw-completed')?.open;
  const scrolled=content.scrollTop;
  content.replaceChildren();
  const top=el('div',undefined,'dw-list-heading');
  const pending=data.items.filter(value=>!value.completed);
  const label=item.days===1?'今天':'未来 '+item.days+' 天';
  const viewToggle=button(item.todoLayout==='list'?'四象限':'时间线',()=>save({todoLayout:item.todoLayout==='list'?'matrix':'list'}));
  top.append(el('span',label+' · '+pending.length+' 项待办'),viewToggle,button('日程',()=>call('openSchedule')));
  content.append(top);
  const row=value=>{const wrapper=el('div',undefined,'dw-todo-row'),check=el('input'),copy=el('div');check.type='checkbox';check.checked=value.completed;check.setAttribute('aria-label',(value.completed?'取消完成 ':'完成 ')+value.title);check.onchange=()=>run(async()=>{check.disabled=true;try{await call('todoDone',{key:value.completionKey,done:check.checked});await refresh();}finally{check.disabled=false;}});copy.append(el('strong',value.title),el('small',value.allDay?new Date(value.startsAtUtc).toLocaleDateString('zh-CN')+' · 全天':date(value.startsAtUtc)));wrapper.dataset.done=String(value.completed);wrapper.style.setProperty('--event-color',value.color);wrapper.append(check,copy);return wrapper;};
  if(!pending.length){
   content.append(el('p',data.items.length?'已完成全部事项':'这个时段暂无待办','dw-empty'));
  }else if(item.todoLayout==='list'){
   const timeline=el('section',undefined,'dw-timeline');
   for(const task of pending.sort((a,b)=>Date.parse(a.startsAtUtc)-Date.parse(b.startsAtUtc)))timeline.append(row(task));
   content.append(timeline);
  }else{
   const matrix=el('div',undefined,'dw-matrix'),soon=Date.now()+86400000;
   const quadrant=value=>value.priority==='urgent'?0:value.priority==='important'?1:+new Date(value.startsAtUtc)<=soon?2:3;
   for(const [index,title]of ['重要且紧急','重要不紧急','紧急不重要','其他事项'].entries()){
    const list=pending.filter(v=>quadrant(v)===index);
    const section=el('section',undefined,'dw-todo-group');
    section.dataset.quadrant=index;
    const heading=el('div',undefined,'dw-quadrant-heading');
    heading.append(el('h2',title),el('span',String(list.length),'dw-count'));
    const tasks=el('div',undefined,'dw-quadrant-tasks');
    for(const v of list)tasks.append(row(v));
    section.append(heading,tasks);
    matrix.append(section);
   }
   content.append(matrix);
  }
  const completed=data.items.filter(v=>v.completed);
  if(completed.length){
   const details=el('details',undefined,'dw-completed');
   details.append(el('summary','已完成 · '+completed.length));
   details.ontoggle=()=>{
    if(details.open&&details.childElementCount===1)for(const v of completed)details.append(row(v));
   };
   details.open=!!wasOpen;
   content.append(details);
  }
  content.scrollTop=scrolled;
 }
 function searchBar(placeholder,onInput){const input=el('input',undefined,'dw-search');input.placeholder=placeholder;input.setAttribute('aria-label',placeholder);input.value=query;input.oninput=()=>{query=input.value;onInput();};return input;}
 function renderFiles(data){content.replaceChildren();const tools=el('div',undefined,'dw-file-tools'),list=el('div',undefined,'dw-file-list');if(!data.projects.some(p=>p.id===project)){project='';folder='';referenceRelative='';}else if(folder&&!data.projects.find(p=>p.id===project).folders.some(f=>f.id===folder)){folder='';referenceRelative='';}tools.append(button('新建文件夹',()=>FileManagementUI.create(fileApi,data,refresh,project,folder)),button('文件夹首页',()=>{project='';folder='';referenceRelative='';query='';search.value='';paint();}),button('引入文件夹',async()=>{await call('fileLinkFolder',{projectId:data.projects.find(p=>p.id===project)?.external?'':project});await refresh();}),button('打开文件库',()=>call('openFiles')));const search=searchBar('搜索文件名…',paint),location=el('div'),bar=el('div',undefined,'dw-file-browser-bar');bar.append(search,location);content.append(tools,bar,list);FileManagementUI.drop(shell,()=>({projectId:project||undefined,folderId:folder||undefined,relative:referenceRelative}),fileApi,refresh,error=>status.textContent=error.message);paint();
  function fileLocation(data,selected,selectedFolder,relative='',navigateRelative){
   const nav=el('nav',undefined,'dw-file-location'),trail=el('div',undefined,'dw-file-breadcrumbs');nav.setAttribute('aria-label','文件夹路径');
   const go=(p='',f='')=>{project=p;folder=f;referenceRelative='';query='';search.value='';paint();},parts=[{name:'文件库',action:()=>go()}];
   if(selected){parts.push({name:selected.name,action:()=>go(selected.id)});const chain=[],seen=new Set();let current=selectedFolder;while(current&&!seen.has(current.id)){seen.add(current.id);chain.unshift(current);current=selected.folders.find(f=>f.id===current.parentId);}for(const f of chain)parts.push({name:f.name,action:()=>go(selected.id,f.id)});const segments=relative.split('/').filter(Boolean);segments.forEach((name,i)=>parts.push({name,action:()=>navigateRelative(segments.slice(0,i+1).join('/'))}));}
   parts.forEach((p,i)=>{if(i)trail.append(el('span','›','dw-path-divider'));const b=button(p.name,p.action,'dw-path-part');b.title=p.name;if(i===parts.length-1)b.setAttribute('aria-current','page');trail.append(b);});nav.append(trail);
   const up=button('返回上一级',()=>{if(relative&&navigateRelative)navigateRelative(relative.split('/').slice(0,-1).join('/'));else if(selectedFolder)go(selected.id,selectedFolder.parentId||'');else go();},'dw-button dw-file-up');up.disabled=!selected;nav.append(up);return nav;
  }
  function paint(){list.replaceChildren();const selected=data.projects.find(p=>p.id===project),selectedFolder=selected?.folders.find(f=>f.id===folder);bar.hidden=!!(selected?.external||selectedFolder?.external);location.replaceChildren(fileLocation(data,selected,selectedFolder));if(bar.hidden){FileLibraryUI.referenceView(list,{api:{...fileApi,fileLibrary:()=>call('files'),fileBrowse:value=>call('fileBrowse',value),fileOpen:id=>call('fileOpen',id),fileUnlink:id=>call('fileUnlink',id)},project:selected,folder:selectedFolder?.external?selectedFolder:null,iconSize:item.folderIconSize,iconStyle:item.folderIconStyle,initialRelative:referenceRelative,renderNavigation:({relative,navigate})=>fileLocation(data,selected,selectedFolder,relative,navigate),onNavigate:relative=>referenceRelative=relative,onBack:()=>{if(selectedFolder?.external)folder=selectedFolder.parentId||'';else project='';referenceRelative='';paint();},onUnlinked:async()=>{if(selected?.external)project='';folder='';referenceRelative='';await refresh();}});return;}if(!selected&&!query){const gallery=el('div',undefined,'dw-folder-gallery');gallery.dataset.iconStyle=item.folderIconStyle;gallery.style.setProperty('--dw-folder-size',item.folderIconSize+'px');data.projects.forEach((p,i)=>{const files=data.files.filter(f=>f.projectId===p.id),b=button('',()=>{project=p.id;folder='';referenceRelative='';paint();},'project-folder');const art=FileLibraryUI.folderArt(p.name,i,files,item.folderIconStyle==='compact'||item.folderIconSize<96);if(p.external&&!art.classList.contains('mini'))art.querySelector('.folder-front small').textContent=p.available===false?'原位置暂不可用':'原位置引用';b.append(art,el('span',p.name+(p.external?' · 引用':''),'folder-caption'));b.setAttribute('aria-label','打开项目 '+p.name+'，'+files.length+' 份资料');FileManagementUI.context(b,{type:'project',id:p.id,name:p.name,alias:p.external,isDirectory:true,hasFolders:p.folders.length>0},fileApi,data,refresh);FileManagementUI.drop(b,{projectId:p.id},fileApi,refresh);gallery.append(b);});list.append(gallery);if(!data.projects.length)list.append(el('p','文件库尚无项目，打开工作台即可导入。','dw-empty'));return;}
   if(selected){const heading=el('div',undefined,'dw-file-heading');heading.append(FileLibraryUI.folderArt('',data.projects.indexOf(selected),[],true),el('strong',selected.name+(folder?' / '+selected.folders.find(f=>f.id===folder)?.name:'')));list.append(heading);if(!query&&selected.folders?.length){const folders=el('div',undefined,'dw-subfolders');for(const f of selected.folders.filter(f=>(f.parentId||'')===(folder||''))){const b=button(f.name+(f.external?' · 引用':''),()=>{folder=f.id;referenceRelative='';paint();});b.prepend(ReiconFilled.create('Folder',18));FileManagementUI.context(b,{type:'folder',id:f.id,name:f.name,alias:f.external,isDirectory:true},fileApi,data,refresh);FileManagementUI.drop(b,{projectId:selected.id,folderId:f.id},fileApi,refresh);folders.append(b);}list.append(folders);}}
   const rows=data.files.filter(f=>(!project||f.projectId===project)&&(!folder||query||f.folderId===folder)&&f.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));for(const f of rows){const b=button('',()=>call('fileOpen',f.id),'dw-file-row');b.append(FileLibraryUI.fileIcon(f));const copy=el('span');copy.append(el('strong',f.name),el('small',(data.projects.find(p=>p.id===f.projectId)?.name||'文件库')+' · '+f.createdAt.slice(0,10)));b.append(copy);b.title='点击定位；拖出文件；右键管理 '+f.name;FileManagementUI.drag(b,f.id,fileApi);FileManagementUI.context(b,{type:'file',id:f.id,name:f.name},fileApi,data,refresh);list.append(b);}if(!rows.length)list.append(el('p',query?'没有匹配的文件':'此文件夹尚无资料。','dw-empty'));
  }
 }
 function renderNotes(){content.replaceChildren();const top=el('div',undefined,'dw-list-heading'),list=el('div');top.append(el('span',notes.length+' 条速记'),button('新增',()=>editNote()));content.append(top,searchBar('搜索速记…',paint),list);function paint(){list.replaceChildren();const rows=notes.filter(n=>(n.title+' '+n.text).toLowerCase().includes(query.toLowerCase()));for(const n of rows){const b=button('',()=>readNote(n),'dw-note-row');b.append(el('strong',n.title),el('span',n.text.replace(/\s+/g,' ').slice(0,100)),el('small',date(n.at)));list.append(b);}if(!rows.length)list.append(el('p',query?'没有匹配的速记':'把一闪而过的想法留在这里。','dw-empty'));}paint();}
 function back(){if(dirty&&!confirm('速记尚未保存，放弃修改吗？'))return;dirty=false;route='list';void run(refresh);}
 async function readNote(n){await loadMarkdown();if(disposed||route!=='list')return;route='read';content.replaceChildren();const actions=el('div',undefined,'dw-list-heading');actions.append(button('返回列表',back),button('编辑',()=>editNote(n)));const article=el('article',undefined,'dw-note-reader');article.append(el('h2',n.title),SafeMarkdown.render(n.text));article.addEventListener('click',event=>{if(event.target.closest('a')){event.preventDefault();status.textContent='链接已保留在速记正文中。';}});content.append(actions,article);}
 function editNote(n){route='edit';dirty=false;content.replaceChildren();const form=el('form',undefined,'dw-note-editor'),heading=el('div',undefined,'dw-list-heading'),saveButton=el('button','保存','dw-primary'),title=el('input'),text=el('textarea');title.placeholder='速记标题（可选）';title.setAttribute('aria-label','速记标题');title.maxLength=80;text.setAttribute('aria-label','速记正文');text.placeholder='记下想法，支持 Markdown…';text.maxLength=30000;text.required=true;title.value=n?.title||'';text.value=n?.text||'';title.oninput=text.oninput=()=>dirty=true;heading.append(button('返回列表',back),saveButton);if(n)heading.append(button('删除',async()=>{if(confirm('删除这条速记？')){await call('noteDelete',n.id);dirty=false;route='list';await refresh();}}));form.append(heading,title,text);form.onsubmit=event=>{event.preventDefault();void run(async()=>{saveButton.disabled=true;try{await call('noteSave',{id:n?.id,title:title.value,text:text.value});dirty=false;route='list';await refresh();}finally{saveButton.disabled=false;}});};content.append(form);text.focus();}
 $('lock').replaceChildren(ReiconFilled.create('Lock',15));
 $('lock').onclick=()=>save({locked:!item.locked});
 $('settings').replaceChildren(ReiconFilled.create('Setting',17));
 $('collapse').onclick=()=>save({collapsed:!item.collapsed});
 function toggleSettings(open){
  $('widget-settings').hidden=!open;
  $('settings').setAttribute('aria-expanded',String(open));
  if(open){
   shell._controlsKey=null;
   updateControls();
   if(item.collapsed)void save({collapsed:false});
  }
  scheduleCollapse();
 }
 $('settings').onclick=()=>toggleSettings($('widget-settings').hidden);
 $('settings-close').onclick=()=>toggleSettings(false);
 document.addEventListener('keydown',event=>{
  if(event.isComposing||event.defaultPrevented||!item||parked)return;
  if(event.key==='Escape'&&!$('widget-settings').hidden){
   toggleSettings(false);
   $('settings').focus();
   event.preventDefault();
   return;
  }
  if(!event.ctrlKey||event.altKey||event.shiftKey||item.collapsed||!$('widget-settings').hidden)return;
  const key=event.key.toLowerCase();
  const search=content.querySelector('.dw-search');
  if(key==='f'&&search){search.focus();search.select();}
  else if(key==='n'&&item.kind==='notes'&&route==='list')editNote();
  else if(key==='s'&&route==='edit'){
   const form=content.querySelector('.dw-note-editor');
   if(!form.querySelector('.dw-primary').disabled)form.requestSubmit();
  }else return;
  event.preventDefault();
 });
 $('resize').onpointerdown=event=>{if(item.locked||item.collapsed)return;event.preventDefault();resizing=true;clearTimeout(leaveTimer);const start={x:event.screenX,y:event.screenY,bounds:{...item.bounds}},node=event.currentTarget;node.setPointerCapture(event.pointerId);node.onpointerup=last=>{node.releasePointerCapture(last.pointerId);node.onpointerup=null;resizing=false;void save({bounds:{...start.bounds,width:start.bounds.width+last.screenX-start.x,height:start.bounds.height+last.screenY-start.y}});};};
 function busy(){return chat?.isBusy()||window.FileManagementUI?.isBusy()||!!dockDrag||dirty||route==='edit'||resizing||!$('widget-settings').hidden||calendar?.isEditing()||!!content.querySelector('.fc-add-menu')||document.activeElement?.matches('input,textarea,select');}
 function scheduleCollapse(){clearTimeout(leaveTimer);if(parked||disposed||!item||item.collapsed||item.collapseBehavior!=='smart'||pointerInside||busy())return;leaveTimer=setTimeout(()=>{if(!pointerInside&&!busy()&&!disposed)void save({collapsed:true});},item.collapseDelay||1200);}
 document.addEventListener('file-management-interaction',()=>{clearTimeout(leaveTimer);setTimeout(scheduleCollapse,0);});
 shell.addEventListener('pointerenter',()=>{pointerInside=true;clearTimeout(leaveTimer);});shell.addEventListener('pointerleave',()=>{pointerInside=false;clearTimeout(hoverTimer);scheduleCollapse();});
 const title=$('widget-title');title.tabIndex=0;title.setAttribute('role','button');title.setAttribute('aria-label','展开卡片内容');title.addEventListener('click',()=>{if(suppressDockClick)return;if(item?.collapsed)void save({collapsed:false});});title.addEventListener('keydown',event=>{if(item?.collapsed&&['Enter',' '].includes(event.key)){event.preventDefault();void save({collapsed:false});}});title.addEventListener('pointerenter',()=>{if(item?.collapsed&&!item.dockSide&&item.collapseBehavior==='smart')hoverTimer=setTimeout(()=>{if(pointerInside&&!disposed)void save({collapsed:false});},150);});title.addEventListener('pointerleave',()=>clearTimeout(hoverTimer));
 const dockHeader=shell.querySelector('.dw-header');
 dockHeader.addEventListener('click',()=>{if(suppressDockClick){suppressDockClick=false;return;}if(item?.dockSide&&item.collapsed)void save({collapsed:false});});
 dockHeader.addEventListener('keydown',event=>{if(item?.dockSide&&item.collapsed&&['Enter',' '].includes(event.key)){event.preventDefault();void save({collapsed:false});}});
 dockHeader.addEventListener('pointerdown',event=>{if(!item||item.locked||event.button!==0||event.target.closest('nav,button,input,select'))return;event.preventDefault();dockDrag={mode:item.dockSide&&item.collapsed?'dockDrag':'moveDrag',x:event.screenX,y:event.screenY,pointerId:event.pointerId,moved:false,frame:0,pending:null};dockHeader.setPointerCapture(event.pointerId);void run(()=>bridge[dockDrag.mode]({phase:'start'}));});
 dockHeader.addEventListener('pointermove',event=>{const drag=dockDrag;if(!drag)return;const dx=event.screenX-drag.x,dy=event.screenY-drag.y;drag.moved ||= Math.hypot(dx,dy)>=6;if(!drag.moved)return;drag.pending={phase:'move',dx,dy};if(!drag.frame)drag.frame=requestAnimationFrame(()=>{drag.frame=0;if(dockDrag===drag&&drag.pending)void run(()=>bridge[drag.mode](drag.pending));});});
 dockHeader.addEventListener('pointerup',event=>{const drag=dockDrag;if(!drag)return;dockDrag=null;cancelAnimationFrame(drag.frame);dockHeader.releasePointerCapture(event.pointerId);const dx=event.screenX-drag.x,dy=event.screenY-drag.y;suppressDockClick=drag.moved||Math.hypot(dx,dy)>=6;void run(()=>bridge[drag.mode]({phase:'end',dx,dy}));});
 const cancelDock=()=>{if(!dockDrag)return;const mode=dockDrag.mode;cancelAnimationFrame(dockDrag.frame);dockDrag=null;void run(()=>bridge[mode]({phase:'cancel'}));};
 dockHeader.addEventListener('pointercancel',cancelDock);dockHeader.addEventListener('lostpointercapture',cancelDock);
 title.addEventListener('dblclick',()=>{if(item?.collapsed)void save({collapsed:false});});shell.addEventListener('focusout',()=>setTimeout(scheduleCollapse,0));shell.addEventListener('pointerup',()=>{resizing=false;scheduleCollapse();});
 bridge.onLayoutError?.(message=>status.textContent=message);
 bridge.onChanged(apply);
 bridge.onParked?.(setParked);
 for(const subscribe of [bridge.onDataChanged,bridge.onFilesChanged,bridge.onNotesChanged,bridge.onCalendarChanged]){
  subscribe(()=>{if(item&&!['calendar','chat'].includes(item.kind))scheduleRefresh();});
 }
 // Files and notes have change notifications. Only the to-do horizon changes with time.
 const clock=setInterval(()=>{if(item?.kind==='todo')scheduleRefresh();},60000);
 addEventListener('pagehide',()=>{
  disposed=true;
  clearInterval(clock);
  clearTimeout(refreshTimer);
  clearTimeout(releaseTimer);
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  calendar?.destroy();
  chat?.destroy();
 });
 void run(async()=>{const initial=await bridge.state();if(!item)apply(initial);});
})();
