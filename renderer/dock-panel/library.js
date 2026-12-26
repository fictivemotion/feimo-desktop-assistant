'use strict';
(() => {
  const fold=value=>String(value??'').normalize('NFKC').toLowerCase().trim();
  const rowStep=94;
  function prepare(items){
    return items.map(item=>({...item,name:fold(item.label),terms:fold(item.keywords)}));
  }
  function match(items,query){
    const q=fold(query);
    if(!q)return items;
    const words=q.split(/\s+/),buckets=[[],[],[],[]];
    for(const item of items){
      if(!words.every(w=>item.name.includes(w)||item.terms.includes(w)))continue;
      const rank=item.name===q?0:item.name.startsWith(q)?1:item.name.includes(q)?2:3;
      buckets[rank].push(item);
    }
    return buckets.flat();
  }
  // One extra row on each side. Do not create a button or ask the shell for an
  // icon for every shortcut on the system when the card first opens.
  function range(count,width,height,y){
    const columns=Math.max(1,Math.min(6,Math.floor(width/84)));
    const rows=Math.ceil(count/columns);
    const offset=Math.max(0,Math.min(y,rows*rowStep-height));
    const first=Math.max(0,Math.floor(offset/rowStep)-1);
    const end=Math.ceil((offset+height)/rowStep)+1;
    return {columns,from:first*columns,to:Math.min(end*columns,count),pad:first*rowStep,height:rows*rowStep};
  }
  if(typeof module!=='undefined'&&module.exports){module.exports={prepare,match,range};return;}

  // Reicon Filled 1.2.4, MIT, see assets/icons/reicon/LICENSE.
  const shapes={"Magnifier":"M 14.81 14.81 C 15.2 14.42 15.83 14.42 16.23 14.81 L 21.71 20.29 C 22.1 20.68 22.1 21.32 21.71 21.71 C 21.32 22.1 20.68 22.1 20.29 21.71 L 14.81 16.23 C 14.42 15.83 14.42 15.2 14.81 14.81 Z M 2 10.33 C 2 5.73 5.73 2 10.33 2 C 14.94 2 18.67 5.73 18.67 10.33 C 18.67 14.94 14.94 18.67 10.33 18.67 C 5.73 18.67 2 14.94 2 10.33 Z M 10.33 4 C 6.84 4 4 6.84 4 10.33 C 4 13.83 6.84 16.67 10.33 16.67 C 13.83 16.67 16.67 13.83 16.67 10.33 C 16.67 6.84 13.83 4 10.33 4 Z M 21 21 L 15.52 15.52 M 10.33 17.67 C 14.38 17.67 17.67 14.38 17.67 10.33 C 17.67 6.28 14.38 3 10.33 3 C 6.28 3 3 6.28 3 10.33 C 3 14.38 6.28 17.67 10.33 17.67 Z","Refresh":"M12.08 2.25C7.29 2.25 3.34 5.91 2.96 10.58H2C1.7 10.58 1.42 10.77 1.31 11.05C1.19 11.33 1.26 11.65 1.47 11.87L3.15 13.53C3.44 13.82 3.92 13.82 4.21 13.53L5.89 11.87C6.1 11.65 6.17 11.33 6.05 11.05C5.94 10.77 5.66 10.58 5.36 10.58H4.47C4.85 6.75 8.1 3.75 12.08 3.75C14.85 3.75 17.27 5.21 18.62 7.39C18.83 7.75 19.29 7.86 19.65 7.64C20 7.42 20.11 6.96 19.89 6.61C18.29 3.99 15.39 2.25 12.08 2.25Z M20.84 10.47C20.55 10.18 20.08 10.18 19.79 10.47L18.1 12.13C17.88 12.35 17.82 12.67 17.93 12.95C18.05 13.23 18.32 13.42 18.63 13.42H19.53C19.15 17.25 15.88 20.25 11.88 20.25C9.1 20.25 6.67 18.79 5.32 16.61C5.1 16.25 4.64 16.14 4.29 16.36C3.93 16.58 3.82 17.04 4.04 17.39C5.65 20.01 8.56 21.75 11.88 21.75C16.69 21.75 20.65 18.09 21.03 13.42H22C22.3 13.42 22.58 13.23 22.69 12.95C22.81 12.67 22.74 12.35 22.53 12.13L20.84 10.47Z","PinTack":"M 12 22.67 c -0.55 0 -1 -0.45 -1 -1 v -5.33 c 0 -0.55 0.45 -1 1 -1 s 1 0.45 1 1 v 5.33 c 0 0.55 -0.45 1 -1 1 Z M 18.57 12 c -0.35 -0.61 -0.77 -1.18 -1.24 -1.72 V 5 c 0 -2.02 -1.64 -3.67 -3.67 -3.67 h -3.33 c -2.02 0 -3.67 1.64 -3.67 3.67 v 5.28 c -0.47 0.53 -0.88 1.11 -1.24 1.72 -0.75 1.29 -1.23 2.7 -1.42 4.21 -0.04 0.29 0.05 0.57 0.24 0.79 0.19 0.22 0.46 0.34 0.75 0.34 H 19 c 0.29 0 0.56 -0.12 0.75 -0.34 0.19 -0.22 0.28 -0.5 0.24 -0.79 -0.19 -1.51 -0.67 -2.92 -1.42 -4.21 Z M 19 16.33 c -0.12 -0.93 -0.42 -2.35 -1.29 -3.83 -0.45 -0.77 -0.94 -1.37 -1.37 -1.83 V 5 c 0 -1.47 -1.19 -2.67 -2.67 -2.67 h -3.33 c -1.47 0 -2.67 1.19 -2.67 2.67 v 5.67 c -0.44 0.46 -0.93 1.07 -1.37 1.83 -0.87 1.49 -1.17 2.9 -1.29 3.83 H 19 Z"};
  function symbol(name,size=16){
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('width',size);svg.setAttribute('height',size);
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',shapes[name]);path.setAttribute('fill','currentColor');
    if(name==='Magnifier')path.setAttribute('fill-rule','evenodd');
    svg.append(path);return svg;
  }

  window.createDockLibrary=({api,el,icon,button,command,appIcon,showMenu,closeMenu,content,actions,count,status})=>{
    const search=el('div','lib-search'),field=el('input','lib-input');
    field.type='text';field.autocomplete='off';field.spellcheck=false;field.maxLength=100;
    field.setAttribute('aria-label','搜索应用');field.setAttribute('enterkeyhint','go');
    field.placeholder='搜索应用或输入拼音';
    const clear=button('清空搜索',()=>{field.value='';filter();field.focus();},'icon',false);
    clear.append(icon('CloseCircle'));clear.hidden=true;
    search.append(symbol('Magnifier',17),field,clear);
    actions.before(search);
    const refresh=button('刷新应用库',async()=>{
      if(refresh.disabled)return;
      refresh.disabled=true;refresh.setAttribute('aria-busy','true');
      try{await command({type:'refreshLibrary'});}
      finally{refresh.disabled=false;refresh.removeAttribute('aria-busy');}
    },'icon',false);
    refresh.title='刷新应用库';refresh.append(symbol('Refresh',18));actions.append(refresh);
    const grid=el('div','lib-grid'),blank=el('div','lib-empty');
    grid.setAttribute('role','list');grid.setAttribute('aria-label','应用列表');
    blank.setAttribute('role','status');
    const foot=el('div','lib-foot'),help=el('span',null,'拖到 Dock 固定');
    foot.append(symbol('PinTack',14),help,el('span','lib-keys','方向键选择 · Enter 打开'));
    content.append(grid,blank);content.after(foot);
    count.setAttribute('aria-live','polite');
    let source=[],results=[],current=0,cols=1,view='',pending,dragging,frame=0,disposed=false;
    let ready=false,loading=true,message='',suppressClick=false;
    const cache=new Map(),reading=new Set();
    let queue=[],revision=0;
    function fill(id,url){
      const target=tiles.get(id);
      if(!target||!url)return;
      target.querySelector('.app-icon')?.replaceWith(appIcon({label:target.title,icon:url}));
    }
    function pump(){
      while(!disposed&&reading.size<5&&queue.length){
        const item=queue.shift(),id=item.id;
        if(!tiles.has(id)||cache.has(id)||reading.has(id))continue;
        const generation=revision;
        reading.add(id);
        api.libraryIcon(id).then(url=>{
          if(disposed||generation!==revision||!url)return;
          cache.set(id,url);
          if(cache.size>128)cache.delete(cache.keys().next().value);
          fill(id,url);
        }).catch(()=>{}).finally(()=>{
          reading.delete(id);
          if(!disposed&&generation!==revision&&tiles.has(id))queue.push(item);
          pump();
        });
      }
    }
    const tiles=new Map();
    function tile(item,index){
      const row=el('div','lib-item');
      row.setAttribute('role','listitem');row.setAttribute('aria-posinset',index+1);
      row.setAttribute('aria-setsize',results.length);
      const main=button(item.label,async()=>{
        if(suppressClick||dragging||main.hasAttribute('aria-busy'))return;
        main.setAttribute('aria-busy','true');
        try{await command({type:'launchApp',id:item.id});}finally{main.removeAttribute('aria-busy');}
      },'lib-open',false);
      main.title=item.label;main.setAttribute('aria-haspopup','menu');
      main.draggable=/^[a-f0-9]{32}$/.test(item.token);
      main.addEventListener('dragstart',event=>{
        if(!main.draggable||!event.dataTransfer)return event.preventDefault();
        const transfer=event.dataTransfer;
        transfer.clearData();
        transfer.setData('text/plain','feimo-library:'+item.token);
        transfer.effectAllowed='copy';
        const image=main.querySelector('img');
        if(image?.naturalWidth)transfer.setDragImage(image,image.width/2,image.height/2);
        dragging=item.id;closeMenu();row.classList.add('lib-dragging');
        void api.command({type:'libraryDrag',id:item.id,value:true});
      });
      main.addEventListener('dragend',()=>{
        dragging=null;suppressClick=true;row.classList.remove('lib-dragging');
        setTimeout(()=>{suppressClick=false;},0);
        void api.command({type:'libraryDrag',id:item.id,value:false});
        if(pending){const next=pending;pending=null;update(next);}
        schedule();
      });
      main.append(appIcon({label:item.label,icon:cache.get(item.id)}),el('span','lib-name',item.label));
      const label=item.pinned?'已固定到 Dock':'固定到 Dock';
      const pin=button(label+' · '+item.label,async()=>{
        if(pin.disabled)return;
        pin.disabled=true;
        if(!await command({type:'pinApp',id:item.id}))pin.disabled=false;
      },'lib-pin',false);
      pin.title=label;pin.disabled=!!item.pinned;
      pin.append(item.pinned?icon('CheckCircle',16):symbol('PinTack',15));
      row.dataset.pinned=String(!!item.pinned);
      const focus=()=>{current=index;mark();};
      main.onfocus=pin.onfocus=focus;
      row.oncontextmenu=e=>{
        e.preventDefault();
        if(!dragging){focus();showMenu(main,item,e);}
      };
      row.append(main,pin);tiles.set(item.id,main);
      return row;
    }
    function mark(){
      const selected=results[current]?.id;
      for(const [id,node] of tiles){
        const active=id===selected;
        node.tabIndex=active?0:-1;
        node.nextElementSibling.tabIndex=active?0:-1;
        node.classList.toggle('lib-first',active&&!!field.value.trim()&&document.activeElement===field);
      }
    }
    function draw(){
      if(disposed||dragging||!results.length)return;
      const area=range(results.length,content.clientWidth,content.clientHeight,content.scrollTop);
      cols=area.columns;
      const key=[cols,area.from,area.to].join('/');
      if(view===key)return;
      view=key;
      const focus=grid.contains(document.activeElement),isPin=document.activeElement?.classList.contains('lib-pin');
      tiles.clear();
      const batch=document.createDocumentFragment();
      const visible=results.slice(area.from,area.to);
      visible.forEach((item,i)=>batch.append(tile(item,area.from+i)));
      grid.style.height=area.height+'px';grid.style.paddingTop=area.pad+'px';
      grid.style.gridTemplateColumns='repeat('+cols+', minmax(0,1fr))';
      grid.replaceChildren(batch);mark();
      const button=tiles.get(results[current]?.id);
      if(focus){
        if(button)(isPin&&!button.nextElementSibling.disabled?button.nextElementSibling:button).focus({preventScroll:true});
        else field.focus({preventScroll:true});
      }
      queue=visible;pump();
    }
    function schedule(){
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});
    }
    function filter(reset=true){
      const old=results[current]?.id;
      results=match(source,field.value);
      current=reset?0:Math.max(0,results.findIndex(item=>item.id===old));
      if(reset){content.scrollTop=0;status.textContent='';}
      clear.hidden=!field.value;view='';
      count.textContent=loading?'':String(results.length);
      count.setAttribute('aria-label',results.length+' 个应用');
      grid.hidden=!results.length;blank.hidden=!grid.hidden;
      if(grid.hidden){
        grid.replaceChildren();tiles.clear();queue=[];
        blank.replaceChildren(loading?icon('Hourglass',24):field.value?symbol('Magnifier',24):icon('Widget',24),
          el('span',null,loading?'正在读取应用…':message||(field.value?'没有匹配的应用':'暂未找到应用')));
      }else draw();
    }
    function update(data){
      if(dragging){pending=data;return;}
      if(data.libraryRevision!==revision){
        revision=data.libraryRevision;
        cache.clear();queue=[];
      }
      loading=data.loading;message=data.message;
      source=prepare(data.items||[]);
      filter(false);
      if(!ready){ready=true;field.focus({preventScroll:true});}
    }
    function keyDown(e){
      if(e.isComposing||e.altKey||e.metaKey||dragging)return false;
      const input=document.activeElement===field;
      if((e.ctrlKey&&e.key.toLowerCase()==='f')||(!input&&e.key==='/')){
        e.preventDefault();field.focus();field.select();return true;
      }
      if(e.key==='Escape'&&field.value){
        e.preventDefault();clear.click();return true;
      }
      if(!results.length||(!input&&!grid.contains(document.activeElement)))return false;
      if(e.key==='Enter'&&input){
        e.preventDefault();
        if(!e.repeat)focusAt(current,false)?.click();
        return true;
      }
      if(input&&e.key!=='ArrowDown'&&e.key!=='ArrowUp')return false;
      const dest={ArrowLeft:current-1,ArrowRight:current+1,ArrowUp:input?results.length-1:current-cols,
        ArrowDown:input?0:current+cols,Home:0,End:results.length-1,
        PageDown:current+cols*Math.max(1,Math.floor(content.clientHeight/rowStep)),
        PageUp:current-cols*Math.max(1,Math.floor(content.clientHeight/rowStep))};
      if(!Object.hasOwn(dest,e.key))return false;
      e.preventDefault();focusAt(dest[e.key]);return true;
    }
    function focusAt(index,focus=true){
      current=Math.max(0,Math.min(results.length-1,index));
      const y=Math.floor(current/cols)*rowStep;
      if(y<content.scrollTop)content.scrollTop=y;
      else if(y+rowStep>content.scrollTop+content.clientHeight)content.scrollTop=y+rowStep-content.clientHeight;
      draw();mark();
      const node=tiles.get(results[current]?.id);
      if(focus)node?.focus({preventScroll:true});
      return node;
    }
    field.onfocus=field.onblur=mark;
    field.oninput=()=>{if(!dragging)filter();};
    const observer=new ResizeObserver(draw);
    observer.observe(content);
    content.addEventListener('scroll',schedule,{passive:true});
    return {update,keyDown,destroy(){
      disposed=true;observer.disconnect();cancelAnimationFrame(frame);
      content.removeEventListener('scroll',schedule);search.remove();foot.remove();
      count.removeAttribute('aria-live');count.removeAttribute('aria-label');
    }};
  };
})();
