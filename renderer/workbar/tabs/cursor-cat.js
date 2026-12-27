'use strict';
(() => {
  const puppies = {shiba:'栗子',tianyuan:'阿黄',shepherd:'黑麦',collie:'墨点'};
  const zodiac = {sheep:'青玉羊',horse:'举步马'};
  const breeds = {...puppies,...zodiac};
  const descriptions = {shiba:'柴犬',tianyuan:'中华田园犬',shepherd:'德国牧羊犬',collie:'边境牧羊犬',sheep:'未羊',horse:'午马'};
  // Upcoming characters are informational only, with no selection IDs or artwork.
  const upcoming = ['银鼠','铜牛','绣虎','月兔','云龙','琉蛇','灵猴','朱鸡','陶犬','粉豚'];
  const sliders = [
    ['size','图片大小',24,128,' px'], ['offset','指针间距',8,96,' px'],
    ['follow','跟随速度',1,100,'%'], ['opacity','不透明度',30,100,'%'],
  ];
  const checks = [['yarn','闲时逗球'],['compact','系统菜单内缩小'],['sound','互动音效']];
  const pointers = [
    ['black','黑球','<i aria-hidden="true" class="cc-ball"></i>'],
    ['cuju','蹴鞠球',
      '<svg aria-hidden="true" class="cc-ball" viewBox="0 0 24 24">'+
      '<path fill="#823b26" d="M11 8Q8 4 9 1A12 12 0 0 1 20 3Q15 3 11 8M11 8Q20 7 24 13A12 12 0 0 1 17 23Q20 16 11 8M11 8Q5 16 9 24A12 12 0 0 1 0 13Q3 9 11 8"/>'+
      '<path fill="none" stroke="#f8dc97" stroke-width="1.35" d="M9 1Q8 4 11 8Q20 16 17 23M20 3Q15 3 11 8Q5 16 9 24M0 13Q3 9 11 8Q20 7 24 13"/>'+
      '<circle cx="11" cy="8" r="2" fill="#ffdf99"/></svg>'],
    ['pearl','白玉云纹珠','<img class="cc-ball" src="../cursor-image/white-jade.png" alt="" draggable="false">','云纹'],
  ];
  const textHint='进入输入框、移到文字上或打字时自动收起，移开并停止输入后恢复。';
  const lockHint='按住 Alt + 左键并保持静止 0.6 秒可锁定收起，再次长按放出。';
  const interactions = [
    ['dot','球形指针','开启后替换系统箭头，自动适配文字、链接、忙碌等 16 种场景。按 Ctrl+Alt+Shift+K 恢复系统指针。'],
    ['avoidText','文字避让',textHint+lockHint],
    ['jump','删除键轻跳','按 Delete 或 Backspace 时轻跳，不影响正常编辑。'],
  ];
  function el(tag, cls, label) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (label) node.textContent = label;
    return node;
  }

  // The picker and header share the same full resolution portrait.
  function portrait(skin, image) {
    const img = el('img');
    const breed = Object.hasOwn(breeds,skin) ? skin : 'sheep';
    img.src = image?.thumbnail || (Object.hasOwn(puppies,breed)?
      '../cursor-image/puppies/'+breed+'.png':'../cursor-image/zodiac/'+breed+'/hover.png');
    img.alt = '';
    img.draggable = false;
    return img;
  }

  window.createCursorCatCard = () => {
    const root = el('section','card cursor-cat');
    root.setAttribute('aria-label','个性光标');
    root.innerHTML = [
      '<div class="cc-header"><div class="cc-avatar"></div><div class="cc-title"><h3>个性光标</h3>',
      '<div class="cc-state" role="status">读取中…</div></div>',
      '<button type="button" class="cc-expand" aria-controls="cursor-options" aria-expanded="true">收起</button>',
      '<label class="toggle cc-master"><input type="checkbox" role="switch" aria-label="启用个性光标" disabled><span class="track"></span><span class="knob"></span></label></div>',
      '<div class="cc-error" role="alert" hidden></div>',
      '<div id="cursor-options">',
      '<div class="cc-palette"><div class="cc-choices" role="radiogroup" aria-label="光标形象">',
      '<div class="cc-family" id="cc-puppies-label">小狗伙伴</div><div class="cc-breeds cc-puppies" role="group" aria-labelledby="cc-puppies-label"></div>',
      '<div class="cc-family" id="cc-zodiac-label">十二岁兽</div><div class="cc-breeds cc-zodiac" role="group" aria-labelledby="cc-zodiac-label"></div>',
      '<div class="cc-family cc-own" id="cc-own-label">自定义图片</div></div></div>',
      '<div class="cc-native"><div class="cc-size">形象大小<div class="cc-zooms" role="group" aria-label="形象大小"></div></div>',
      '<div class="cc-activities"><div class="cc-checks"></div><span class="cc-hint" id="cc-hint-yarn"></span></div></div>',
      '<div class="cc-custom" hidden><div class="cc-ranges"></div>',
      '<div class="cc-info"><span>图片会跟随指针移动，点击时轻弹。</span><button type="button" class="cc-remove">移除皮肤</button></div>',
      '<div class="cc-confirm" hidden><span>移除这张皮肤？原图会保留。</span><button class="btn cc-cancel" type="button">取消</button><button class="btn cc-yes" type="button">确认移除</button></div></div>',
      '<div class="cc-interactions" role="group" aria-label="所有皮肤通用"></div>',
      '<div class="cc-coming"><span id="cc-coming-label">十二岁兽 · 待发布</span><ul aria-labelledby="cc-coming-label"></ul></div>',
      '</div>'
    ].join('');
    const $ = selector => root.querySelector(selector);
    for (const name of upcoming) $('.cc-coming ul').append(el('li','',name));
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
        if (!value) throw Error('个性光标暂时不可用，请稍后重试。');
        if (request===revision) render(value);
      } catch(e) {
        if (current) render(current);
        else $('.cc-state').textContent='读取失败';
        const message=e.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');
        error(message || '无法更新光标设置，请重试。');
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
        if (request===revision) error(e.message || '无法读取光标设置。');
      }
    }
    window.addEventListener('focus',refreshState);
    function set(key,value) { return send({action:'set',patch:{[key]:value}}); }
    master.onchange=()=>set('enabled',master.checked);
    for (const zoom of [75,100,125,150,200,250]) {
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
      if(key==='yarn'){
        item.lastElementChild.id='cc-label-yarn';
        input.setAttribute('aria-labelledby','cc-label-yarn');
        input.setAttribute('aria-describedby','cc-hint-yarn');
      }
      $('.cc-checks').append(item);
    }
    const picker=el('div','cc-pointers');
    picker.setAttribute('role','radiogroup');
    picker.setAttribute('aria-label','球形指针样式');
    picker.setAttribute('aria-describedby','cc-hint-dot');
    for(const [id,name,art,material] of pointers) {
      const btn=button('','cc-pointer-option',()=>{
        if(btn.getAttribute('aria-checked')!=='true') void set('pointerStyle',id);
      });
      btn.dataset.pointerStyle=id;
      btn.setAttribute('role','radio');
      btn.innerHTML=art;
      const caption=el('span','cc-pointer-name',name);
      if(material) {
        const [before,after]=name.split(material);
        caption.replaceChildren(before,el('span','cc-material',material),after);
        btn.title=name;
        btn.setAttribute('aria-label',btn.title);
      }
      btn.append(caption,window.ReiconFilled.create('CheckCircle',15));
      picker.append(btn);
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
      item.append(title,toggle);
      if(key==='dot') {
        const section=el('div','cc-pointer');
        section.append(item,picker,hint);
        $('.cc-interactions').append(section);
      } else {
        item.append(hint);
        $('.cc-interactions').append(item);
      }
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
      btn.title=image ? name : name+' · '+descriptions[id];
      btn.setAttribute('role','radio');
      btn.append(portrait(id,image));
      const title=el('span','cc-name',name);
      if(image)btn.append(title);
      else {
        const caption=el('span','cc-caption');
        caption.append(title,el('span','cc-release',descriptions[id]));
        btn.append(caption,window.ReiconFilled.create('CheckCircle',18));
      }
      parent.append(btn);
    }
    for (const [id,name] of Object.entries(puppies)) addChoice($('.cc-puppies'),id,name);
    for (const [id,name] of Object.entries(zodiac)) addChoice($('.cc-zodiac'),id,name);
    const pick=button('导入图片','cc-import',()=>send({action:'import'}));
    pick.prepend(window.ReiconFilled.create('Add',16));
    pick.title='支持 12 MB 以内的 PNG、WebP、JPG，建议使用透明背景';
    $('.cc-palette').append(pick);
    grid.onkeydown=picker.onkeydown=e=>{
      if (e.altKey || e.ctrlKey || e.metaKey || pending) return;
      const choices=[...e.currentTarget.querySelectorAll('[role=radio]')],i=choices.indexOf(e.target);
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
      const puppy=Object.hasOwn(puppies,s.skin);
      const play=s.dot===false?'闲时拨动玩具球，保留系统箭头。':'闲时直接拨动指针球。';
      $('#cc-hint-yarn').textContent=(s.yarn?play:'')+(puppy?
        '左击顶球，右击歪头，连按右键作揖。中键扑球，滚轮翻滚。左键拖动追骨头，松手叼住。':
        '左右键分别拍蹄，按住左键推球，连续绕圈会转晕。');
      $('#cc-hint-avoidText').textContent=(puppy?
        '进入输入框、打字或拖选文字时自动收起，移开并停止输入后恢复。靠近屏幕边缘时，小狗会调整位置。':textHint)+lockHint;
      $('#cc-label-jump').textContent=puppy?'删除后轻跳':'删除键轻跳';
      $('#cc-hint-jump').textContent=puppy?'在斐墨助手中删除剪贴板记录、笔记或配色后，小狗会轻跳。':'按 Delete 或 Backspace 时轻跳，不影响正常编辑。';
      const style=pointers.some(([id])=>id===s.pointerStyle)?s.pointerStyle:'black';
      for (const btn of picker.children) {
        const checked=btn.dataset.pointerStyle===style;
        btn.setAttribute('aria-checked',String(checked));
        btn.tabIndex=checked?0:-1;
      }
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
