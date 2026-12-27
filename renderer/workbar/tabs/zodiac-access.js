'use strict';
(()=>{
  const entries=[
    ['dragon','辰龙','珐琅云龙'],['sheep','未羊','青玉羊'],['horse','午马','举步马'],
    ['mouse','子鼠','银灵鼠'],['ox','丑牛','春耕牛'],['tiger','寅虎','绣山虎'],
    ['rabbit','卯兔','月瓷兔'],['snake','巳蛇','琉光蛇'],['monkey','申猴','黄杨灵猴'],
    ['rooster','酉鸡','剔红鸡'],['dog','戌狗','紫砂犬'],['pig','亥猪','寿山豚']
  ];
  const names=Object.fromEntries(entries.map(([id,,name])=>['zodiac-'+id,name]));
  const known=s=>Object.hasOwn(names,s);
  function portrait(skin){return 'tabs/zodiac-previews/'+skin.slice(7)+'.webp';}
  function mount(root,local=false){
    const section=document.createElement('section');
    section.className='z-models';
    section.setAttribute('aria-label','十二岁兽');
    section.innerHTML=[
      '<div class="zm-head"><strong>十二岁兽</strong><span class="zm-state"></span></div>',
      '<div class="zm-grid" role="group" aria-label="选择岁兽"></div>',
      '<div class="zm-info"><span class="zm-name"></span><span class="zm-size"></span></div>',
      '<div class="zm-status" role="status" aria-live="polite"></div>',
      '<progress class="zm-progress" max="100" hidden></progress>',
      '<div class="zm-control"><button type="button" class="zm-use"></button><button type="button" class="zm-cancel" hidden>取消下载</button>',
      '<button type="button" class="zm-group">加群获取激活码</button></div>',
      '<form class="zm-key" autocomplete="off"><input type="text" maxlength="80" spellcheck="false" autocomplete="off" aria-label="十二岁兽激活码" placeholder="输入激活码，解锁整套十二岁兽">',
      '<button type="submit">激活</button></form>',
      '<div class="zm-disclosure">付费扩展 · 整套限一台电脑，可联系群管理员换绑。每台电脑整套限试一次，首次下载后计时 60 秒，换角色时计时继续。激活后已下载形象最多离线使用 24 小时。联网验证仅发送本应用专用的设备摘要与授权信息。</div>',
      '<dialog class="zm-dialog" aria-label="加群获取激活码"><div class="zm-head"><strong>加群获取激活码</strong>',
      '<button type="button" class="zm-close" aria-label="关闭二维码">×</button></div>',
      '<div class="zm-qr"><img alt="微信加群二维码" hidden><span role="status">正在加载二维码…</span></div>',
      '<p>用微信扫一扫，入群联系管理员。<br>拿到激活码后，回到这里输入即可。</p>',
      '<button type="button" class="zm-reload">刷新二维码</button></dialog>'
    ].join('');
    const $=s=>section.querySelector(s);
    const grid=$('.zm-grid'),field=$('input'),dialog=$('dialog');
    let choice='zodiac-dragon',state={},current='',requesting=false,req=0,opened=false;
    const label=(s,text)=>{if($(s).textContent!==text)$(s).textContent=text;};
    const call=(verb,extras={})=>window.api.cursorCat({action:'zodiac',verb,skin:choice,...extras});
    function paint(){
      const busy=!!state.phase||requesting,active=state.state==='active'||local,trial=state.state==='trial';
      const expired=state.state==='expired';
      const display=state.phase&&state.selected&&known(state.selected)?state.selected:choice;
      const id=display.slice(7);
      for(const b of grid.children){
        b.setAttribute('aria-pressed',String(b.dataset.model===(local||active||trial?current:choice)));
        b.classList.toggle('zm-running',b.dataset.model===current);
        b.disabled=!!state.phase;
      }
      label('.zm-state',local?'已解锁':active?'整套已激活':trial?'试用剩余 '+state.remaining+' 秒':expired?'试用已结束':state.state==='unused'?'可试用 1 分钟':'联网验证试用资格');
      $('.zm-info').hidden=local||(active&&!known(current)&&!busy);
      label('.zm-name',(expired?'激活后可用 · ':current===display?'已选用 · ':active||trial?'':state.state==='unused'?'准备试用 · ':'已选择 · ')+names[display]);
      const ready=state.ready?.includes(id);
      label('.zm-size',local||expired?'':ready?'动画已就绪':state.sizes?.[id]?'首次下载约 '+state.sizes[id]+' MB':'');
      const tip=({checking:'正在验证授权…',downloading:'正在下载 '+names[display]+' 的动作资源 · '+state.percent+'%',starting:'正在开启试用…'})[state.phase]||state.message||'';
      label('.zm-status',tip);$('.zm-status').hidden=!tip;
      const downloading=state.phase==='downloading';
      $('.zm-progress').hidden=!downloading;
      $('.zm-progress').value=state.percent||0;
      $('.zm-cancel').hidden=!downloading;
      const use=$('.zm-use');
      use.hidden=expired||downloading||local||active||trial;
      use.disabled=busy;
      label('.zm-use',trial||active?'使用'+names[choice]:'试用 1 分钟');
      $('.zm-key').hidden=local||active;
      $('.zm-group').hidden=local;
      $('.zm-control').hidden=local;
      $('.zm-disclosure').hidden=local||active;
      field.disabled=busy;
      $('.zm-key button').disabled=busy;
      if(active)field.value='';
    }
    function update(s){
      const was=current;
      current=s.skin;state=s.zodiac||{};
      if(known(current)&&(was!==current||!opened))choice=current;
      opened=true;paint();
    }
    async function run(verb,extra){
      if(requesting&&verb!=='cancel')return;
      if(verb!=='cancel')requesting=true;
      paint();
      try{
        const s=await call(verb,extra);
        if(s)update(s);
      }catch{state={...state,message:'暂时无法更新，请重试。'};}
      finally{if(verb!=='cancel')requesting=false;paint();}
    }
    for(const [id,year,name] of entries){
      const s='zodiac-'+id,button=document.createElement('button');
      button.type='button';button.dataset.model=s;button.title=year+' · '+name;
      button.setAttribute('aria-label',button.title);
      const img=new Image();img.alt='';img.src=portrait(s);img.draggable=false;
      const text=document.createElement('span');text.textContent=name;
      button.append(img,text);
      button.onclick=()=>{
        if(requesting)return;
        choice=s;paint();
        if((local||state.state==='trial'||state.state==='active')&&choice!==current)void run('use');
      };
      grid.append(button);
    }
    $('.zm-use').onclick=()=>run(['active','trial'].includes(state.state)?'use':'trial');
    $('.zm-cancel').onclick=()=>run('cancel');
    $('.zm-key').onsubmit=e=>{
      e.preventDefault();
      const code=field.value.trim().toUpperCase();
      if(!/^[A-Z0-9 -]{8,80}$/.test(code)){
        field.setCustomValidity('请输入完整的激活码。');field.reportValidity();return;
      }
      void run('activate',{code});
    };
    field.oninput=()=>field.setCustomValidity('');
    const image=$('.zm-qr img'),qrStatus=$('.zm-qr span');
    async function qr(){
      const id=++req;
      image.hidden=true;qrStatus.hidden=false;qrStatus.textContent='正在加载二维码…';
      try{
        const data=await call('qr');
        if(id!==req||!dialog.open)return;
        if(typeof data!=='string'||!data.startsWith('data:image/png;base64,'))throw Error();
        image.src=data;await image.decode();
        if(id===req&&dialog.open){image.hidden=false;qrStatus.hidden=true;}
      }catch{if(id===req)qrStatus.textContent='二维码加载失败，请联网后刷新。';}
    }
    $('.zm-group').onclick=()=>{dialog.showModal();void qr();};
    $('.zm-reload').onclick=qr;
    $('.zm-close').onclick=()=>dialog.close();
    dialog.onclose=()=>{req++;image.removeAttribute('src');$('.zm-group').focus({preventScroll:true});};
    dialog.onclick=e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();};
    root.querySelector('.cc-palette').after(section);
    paint();
    if(!local)void run('initial');
    return update;
  }
  window.ZodiacOptions={names,portrait,known,mount};
})();
