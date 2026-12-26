'use strict';
(() => {
  const breeds = {black:'黑猫', tabby:'狸花猫', blue:'蓝猫', tangerine:'橘猫'};
  const sliders = [
    ['size','图片大小',24,128,' px'], ['offset','指针间距',8,96,' px'],
    ['follow','跟随速度',1,100,'%'], ['opacity','不透明度',30,100,'%'],
  ];
  const checks = [['yarn','毛线球'],['compact','系统菜单内缩小'],['sound','互动音效']];
  const interactions = [
    ['avoidText','文字避让','进入输入框、移到文字上或打字时自动收起，移开并停止输入后恢复。拖选时小猫会伸爪跟随。原地按住左键 0.6 秒锁定收起，再次按住 0.6 秒放出。'],
    ['dot','黑点指针','自动适配文字、链接和忙碌等状态。按 Ctrl+Alt+Shift+K 恢复系统指针。'],
    ['jump','删除轻跳','按 Delete 或 Backspace 时轻跳，不影响正常编辑。'],
  ];
  function el(tag, cls, label) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (label) node.textContent = label;
    return node;
  }

  // The picker uses the same breed illustrations as the live cursor.
  function portrait(skin, image) {
    const img = el('img');
    img.src = image?.thumbnail || '../cursor-image/'+(Object.hasOwn(breeds,skin)?skin:'black')+'.svg';
    img.alt = '';
    img.draggable = false;
    return img;
  }

  window.createCursorCatCard = () => {
    const root = el('section','card cursor-cat');
    root.setAttribute('aria-label','FeiMo 小猫光标');
    root.innerHTML = [
      '<div class="cc-header"><div class="cc-avatar"></div><div class="cc-title"><h3>FeiMo 小猫光标</h3>',
      '<div class="cc-state" role="status">读取中…</div></div>',
      '<button type="button" class="cc-expand" aria-controls="cursor-options" aria-expanded="false">皮肤与互动</button>',
      '<label class="toggle cc-master"><input type="checkbox" role="switch" aria-label="启用 FeiMo 小猫光标" disabled><span class="track"></span><span class="knob"></span></label></div>',
      '<div class="cc-error" role="alert" hidden></div>',
      '<div id="cursor-options" hidden>',
      '<div class="cc-palette"><div class="cc-choices" role="radiogroup" aria-label="皮肤"><div class="cc-breeds"></div></div></div>',
      '<div class="cc-native"><div class="cc-size">猫咪大小<div class="cc-zooms" role="group" aria-label="猫咪大小"></div></div>',
      '<div class="cc-checks"></div></div>',
      '<div class="cc-custom" hidden><div class="cc-ranges"></div>',
      '<div class="cc-info"><span>图片会跟随指针移动，点击时轻弹。</span><button type="button" class="cc-remove">移除皮肤</button></div>',
      '<div class="cc-confirm" hidden><span>移除这张皮肤？原图会保留。</span><button class="btn cc-cancel" type="button">取消</button><button class="btn cc-yes" type="button">确认移除</button></div></div>',
      '<div class="cc-interactions" role="group" aria-label="所有皮肤通用"></div>',
      '</div>'
    ].join('');
    const $ = selector => root.querySelector(selector);
    const master = $('.cc-master input'), drawer = $('#cursor-options');
    let current, revision=0, pending=false, imageKey, removeId=null;
    const button=(label, cls, click)=>{
      const btn=el('button',cls,label);
      btn.type='button';
      btn.onclick=click;
      return btn;
    };
    function error(text) {
      $('.cc-error').hidden=!text;
      $('.cc-error').textContent=text || '';
    }
    function expand(value) {
      drawer.hidden=!value;
      $('.cc-expand').setAttribute('aria-expanded',String(value));
      $('.cc-expand').textContent=value?'收起':'皮肤与互动';
      if (!value) confirmRemove(null);
    }
    $('.cc-expand').onclick=()=>{
      expand(drawer.hidden);
      if (!drawer.hidden) void refreshState();
    };
    function confirmRemove(id) {
      removeId=id;
      $('.cc-confirm').hidden=!id;
      $('.cc-remove').hidden=!!id;
      if(id)$('.cc-cancel').focus({preventScroll:true});
    }
    $('.cc-remove').onclick=()=>confirmRemove(current.skin);
    $('.cc-cancel').onclick=()=>{confirmRemove(null);$('.cc-remove').focus({preventScroll:true});};
    $('.cc-yes').onclick=()=>{
      if (!removeId||removeId!==current.skin) return;
      const id=removeId;
      confirmRemove(null);
      void send({action:'remove',id});
    };
    async function send(command) {
      if (pending) return;
      pending=true;
      const request=++revision;
      root.setAttribute('aria-busy','true');
      const focused = document.activeElement;
      master.disabled=true;
      drawer.inert=true;
      try {
        const value=await window.api.cursorCat(command);
        if (!value) throw Error('FeiMo 小猫光标暂时不可用，请稍后重试。');
        if (request===revision) render(value);
      } catch(e) {
        if (current) render(current);
        else $('.cc-state').textContent='读取失败';
        const message=e.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');
        error(message || '无法更新 FeiMo 小猫光标设置，请重试。');
      } finally {
        pending=false;
        master.disabled=!current;
        drawer.inert=false;
        root.removeAttribute('aria-busy');
        if (document.activeElement===document.body && !drawer.hidden && ['import','remove'].includes(command.action)) {
          $('.cc-choice[aria-checked=true]')?.focus({preventScroll:true});
        } else if (document.activeElement===document.body && root.contains(focused)) {
          focused.focus({preventScroll:true});
        }
      }
    }
    // Recheck the current state when returning from a game or an external dialog.
    async function refreshState() {
      if (pending || !root.checkVisibility()) return;
      if (!current) return send({action:'state'});
      const request=++revision;
      try {
        const value=await window.api.cursorCat({action:'state'});
        if (request===revision && value) render(value);
      } catch (e) {
        if (request===revision) error(e.message || '无法读取 FeiMo 小猫光标设置。');
      }
    }
    window.addEventListener('focus',refreshState);
    function set(key,value) { return send({action:'set',patch:{[key]:value}}); }
    master.onchange=()=>set('enabled',master.checked);
    for (const zoom of [75,100,125,150]) {
      const btn=button(zoom+'%','cc-zoom',()=>set('zoom',zoom));
      btn.dataset.zoom=zoom;
      $('.cc-zooms').append(btn);
    }
    for(const [key,label] of checks){
      const item=el('label','kuro-check');
      const input=el('input');
      input.type='checkbox';input.name=key;
      input.onchange=()=>set(key,input.checked);
      item.append(input,el('span','',label));
      $('.cc-checks').append(item);
    }
    for (const [key,label,description] of interactions) {
      const item=el('label','cc-interaction');
      const title=el('span','cc-label',label);
      const hint=el('span','cc-hint',description);
      const toggle=el('span','toggle cc-switch');
      const input=el('input');
      title.id='cc-label-'+key;
      hint.id='cc-hint-'+key;
      input.type='checkbox';input.name=key;
      input.setAttribute('role','switch');
      input.setAttribute('aria-labelledby',title.id);
      input.setAttribute('aria-describedby',hint.id);
      input.onchange=()=>set(key,input.checked);
      toggle.append(input,el('span','track'),el('span','knob'));
      item.append(title,toggle,hint);
      $('.cc-interactions').append(item);
    }
    for(const [key,label,min,max,suffix] of sliders){
      const item=el('label','cc-range');
      const input=el('input'),output=el('output');
      input.type='range';input.name=key;input.min=min;input.max=max;
      input.setAttribute('aria-label',label);
      input.oninput=()=>{output.textContent=input.value+suffix;};
      input.onchange=()=>set(key,input.valueAsNumber);
      item.append(el('span','',label),output,input);
      $('.cc-ranges').append(item);
    }
    const grid=$('.cc-choices');
    function addChoice(parent,id,name,image) {
      const btn=button('',image?'cc-choice cc-photo':'cc-choice',()=>{ if (id!==current?.skin) void set('skin',id); });
      btn.dataset.skin=id;
      btn.title=name;
      btn.setAttribute('role','radio');
      btn.append(portrait(id,image),el('span','cc-name',name));
      if (Object.hasOwn(breeds,id)) btn.append(window.ReiconFilled.create('CheckCircle',18));
      parent.append(btn);
    }
    for (const [id,name] of Object.entries(breeds)) addChoice($('.cc-breeds'),id,name);
    const pick=button('导入图片','cc-import',()=>send({action:'import'}));
    pick.prepend(window.ReiconFilled.create('Add',16));
    pick.title='支持 12 MB 以内的 PNG、WebP、JPG，建议使用透明背景';
    $('.cc-palette').append(pick);
    grid.onkeydown=e=>{
      if (e.altKey || e.ctrlKey || e.metaKey || pending) return;
      const choices=[...grid.querySelectorAll('[role=radio]')],i=choices.indexOf(e.target);
      if (i<0) return;
      const last=choices.length-1;
      const dest={Home:0,End:last,ArrowLeft:i?i-1:last,ArrowUp:i?i-1:last,ArrowRight:i<last?i+1:0,ArrowDown:i<last?i+1:0};
      if (!Object.hasOwn(dest,e.key)) return;
      e.preventDefault();
      const next=choices[dest[e.key]];
      next.focus();
      next.click();
    };
    function updateImages(images) {
      const signature=JSON.stringify(images.map(i=>[i.id,i.name]));
      if (imageKey===signature) return;
      imageKey=signature;
      for (const btn of grid.querySelectorAll('.cc-choice.cc-photo')) btn.remove();
      for (const image of images) addChoice(grid,image.id,image.name,image);
    }
    function render(s) {
      current=s;
      master.checked=s.enabled;
      master.disabled=pending;
      const images=s.images||[],selected=images.find(i=>i.id===s.skin);
      updateImages(images);
      if (removeId && s.skin!==removeId) confirmRemove(null);
      for (const btn of root.querySelectorAll('[data-skin]')) {
        const checked=btn.dataset.skin===s.skin;
        btn.setAttribute('aria-checked',String(checked));
        btn.tabIndex=checked?0:-1;
      }
      const avatar=$('.cc-avatar');
      if (avatar.dataset.current!==s.skin) {
        avatar.replaceChildren(portrait(s.skin,selected));
        avatar.dataset.current=s.skin;
      }
      const state=!s.enabled?'已关闭':s.paused?'已暂停':s.running?'跟随中':s.error?'启动失败':'正在启动';
      $('.cc-state').textContent=state+' · '+(selected?.name||breeds[s.skin]||'图片');
      $('.cc-state').title=$('.cc-state').textContent;
      $('.cc-native').hidden=!!selected;
      $('.cc-custom').hidden=!selected;
      for(const btn of root.querySelectorAll('[data-zoom]'))btn.setAttribute('aria-pressed',String(+btn.dataset.zoom===s.zoom));
      for(const [key] of checks)$('input[name="'+key+'"]').checked=!!s[key];
      for(const [key] of interactions)$('input[name="'+key+'"]').checked=s[key]!==false;
      for(const [key] of sliders){
        const input=$('input[name="'+key+'"]');
        if(input.matches(':active'))continue;
        input.value=s[key];input.oninput();
      }
      error(s.error || '');
    }
    window.api.onCursorCatChanged?.(value=>{
      if(!value)return;
      revision++;
      render(value);
    });
    void send({action:'state'});
    return root;
  };
})();
