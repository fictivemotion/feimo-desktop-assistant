'use strict';
window.CaptureToolbar=(()=>{
  const $=id=>document.getElementById(id);
  const toolbar=$('toolbar'),panel=$('menu'),result=$('result'),size=$('size'),status=$('status');
  // Every glyph is a local 24-unit drawing. No font fallback for 文, A, T or fx.
  const glyphs={
    rect:'<rect x="3" y="4.5" width="18" height="15" rx="2.5"/>',
    ellipse:'<ellipse cx="12" cy="12" rx="9.6" ry="8.2"/>',
    line:'<path d="M3.5 20 20.5 4"/>',
    arrow:'<path d="M3.5 20.5 20 4M8.5 4H20v11.5"/>',
    pen:'<path d="m3 21 1.2-5.2L16.4 3.6a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L8.2 19.8 3 21Zm11.1-15.1 4 4"/>',
    text:'<path d="M4 7V4h16v3M12 4v16M8 20h8"/>',
    mosaic:'<path fill="currentColor" stroke="none" d="M3 3h5v5H3zm6.5 0h5v5h-5zM16 3h5v5h-5zM3 9.5h5v5H3zm13 0h5v5h-5zM3 16h5v5H3zm6.5 0h5v5h-5zm6.5 0h5v5h-5z"/><path fill="currentColor" opacity=".4" stroke="none" d="M9.5 9.5h5v5h-5z"/><path stroke="#fff" opacity=".55" stroke-width="5" stroke-linecap="butt" d="M9.5 5.5h5M3 12h5m8 0h5m-11.5 6.5h5"/>',
    recognize:'<path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path stroke-width="2.25" d="M7.5 9V7.5h9V9M12 7.5v9M10 16.5h4"/>',
    translate:'<path d="M2 5h13M8.5 2v3M12.5 5C11 10 8 14 2.5 16M5 8.2a16 16 0 0 0 6.7 6.6M12 21l5.1-12L22 21m-8.4-3.7h6.8"/>',
    palette:'<path d="M10.9 8.6 4.5 15a3.1 3.1 0 0 0-.9 2.3v1.1L2 20a1.4 1.4 0 0 0 2 2l1.6-1.6h1.1a3.1 3.1 0 0 0 2.3-.9l6.4-6.4M9.6 7.3l7.1 7.1"/><path fill="currentColor" d="m11.8 8.7 5.7-5.8a2.6 2.6 0 0 1 3.7 3.7l-5.8 5.7z"/>',
    undo:'<path d="m8.5 4-6 6 6 6M3 10h10.5c5.6 0 7.5 3 7.5 8.5"/>',
    reselect:'<path d="M3 8V5a2 2 0 0 1 2-2h3m4 0h1m4 0h2a2 2 0 0 1 2 2v3M3 12v1m0 4v2a2 2 0 0 0 2 2h3M11 11l4.2 10 1.7-4.1L21 15zM17 17l4 4"/>',
    save:'<path d="M12 2.8v12m-5.3-5 5.3 5.3 5.3-5.3M3 15v3.4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V15"/>',
    cancel:'<path stroke-width="2.2" d="m5.5 5.5 13 13m0-13-13 13"/>',
    done:'<path stroke-width="2.6" d="m4 12.5 5.2 5.2L20 6.8"/>',
    accurate:'<circle cx="10" cy="10" r="7.6"/><path d="m15.8 15.8 5.4 5.4M7 7.5h6M10 7.5v6"/>',
    clean:'<path d="M3 5h8M3 11h6M3 17h9M16 4c0 4-2 7-6 7 4 0 6 2 6 7 0-5 2-7 6-7-4 0-6-3-6-7z"/>',
    table:'<rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M3 10h18M3 15h18M9 10v10"/>',
    formula:'<path d="M14 4c-3-2-5-1-5.5 2L6.3 18c-.5 3-2 3.5-4.3 2M5 10h7m1.5 2L20 20m0-8-6.5 8"/>'
  };
  function icon(name){
    const node=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const attrs={viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':2,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':true};
    for(const [key,value]of Object.entries(attrs))node.setAttribute(key,value);
    node.innerHTML=glyphs[name];
    return node;
  }
  const tools={rect:'矩形',ellipse:'画圈',line:'划线',arrow:'箭头',pen:'画笔',text:'标注文字',mosaic:'马赛克'};
  function mount(select){
    for(const [key,label]of Object.entries(tools)){
      const button=document.createElement('button');
      button.dataset.tool=key;
      button.title=label;
      button.setAttribute('aria-label',label);
      button.append(icon(key));
      button.onclick=()=>select(key);
      $('draw-tools').append(button);
    }
    for(const button of toolbar.querySelectorAll('button[id]'))button.append(icon(button.id));
    $('result-close').append(icon('cancel'));
  }
  const scheme=matchMedia('(prefers-color-scheme:dark)');
  let theme='clear';
  function updateTheme(){
    const dark=theme==='dark'||(theme==='system'&&scheme.matches);
    document.documentElement.dataset.dark=String(dark);
    for(const el of [toolbar,panel,result])el.dataset.rainGlass=dark?'dark':'';
  }
  capture.onGlass?.(settings=>{
    theme=settings.theme||'clear';
    document.documentElement.dataset.material=settings.material==='frosted'?'frosted':'liquid';
    updateTheme();
    window.FeimoGlass.set(settings);
  });
  scheme.addEventListener('change',updateTheme);
  let anchor=null,selection=null;
  const gap=8;
  const clamp=(value,low,high)=>Math.max(low,Math.min(value,high));
  function move(node,x,y){
    node.style.left=Math.round(clamp(x,gap,innerWidth-node.offsetWidth-gap))+'px';
    node.style.top=Math.round(clamp(y,gap,innerHeight-node.offsetHeight-gap))+'px';
  }
  function layout(region=selection){
    if(!region||toolbar.hidden)return;
    selection=region;
    const {x,y,w,h}=region;
    const ht=toolbar.offsetHeight;
    const roomBelow=innerHeight-(y+h);
    const above=roomBelow<ht+gap*2&&y>roomBelow;
    move(toolbar,x,above?y-gap-ht:y+h+gap);
    const bar=toolbar.getBoundingClientRect();
    const aboveBar=bar.top-gap*2;
    const belowBar=innerHeight-bar.bottom-gap*2;
    const popAbove=aboveBar>=belowBar;
    const space=Math.max(aboveBar,belowBar);
    move(size,x,above?bar.top-size.offsetHeight-4:y-size.offsetHeight-6);
    if(anchor&&!panel.hidden){
      const button=anchor.getBoundingClientRect();
      panel.style.maxHeight=Math.max(44,space)+'px';
      move(panel,button.x+button.width/2-panel.offsetWidth/2,
        belowBar>=panel.scrollHeight+4||!popAbove?bar.bottom+gap:bar.top-panel.offsetHeight-gap);
    }
    if(!result.hidden){
      result.style.maxHeight=Math.max(68,space)+'px';
      const width=result.offsetWidth;
      const left=x+w+gap+width<=innerWidth-gap?x+w+gap:x>=width+gap*2?x-width-gap:x;
      const top=popAbove?Math.min(y+30,bar.top-result.offsetHeight-gap):Math.max(y+30,bar.bottom+gap);
      move(result,left,top);
    }
    if(!status.hidden){
      status.style.top=bar.bottom>innerHeight-status.offsetHeight-28?'12px':'auto';
    }
  }
  function closeMenu(restore=false){
    if(!anchor)return false;
    panel.hidden=true;
    anchor.setAttribute('aria-expanded','false');
    if(restore)anchor.focus({preventScroll:true});
    anchor=null;
    return true;
  }
  function menu(id,items){
    const same=anchor===$(id);
    closeMenu();
    if(same)return;
    anchor=$(id);
    anchor.setAttribute('aria-expanded','true');
    panel.setAttribute('aria-labelledby',id);
    const options=$('choices');
    options.replaceChildren();
    for(const [label,action,glyph]of items){
      const button=document.createElement('button');
      button.setAttribute('role','menuitem');
      if(glyph)button.append(icon(glyph));
      button.append(label);
      button.onclick=()=>{closeMenu();action();};
      options.append(button);
    }
    panel.hidden=false;
    panel.scrollTop=0;
    layout();
    if(anchor.matches(':focus-visible'))options.firstElementChild.focus({preventScroll:true});
  }
  // A button can be activated through its keyboard shortcut or with a mouse.
  // Pointer activation should leave Enter available to finish the capture.
  toolbar.addEventListener('pointerdown',e=>{
    if(e.button===0&&e.target.closest('button'))e.preventDefault();
  });
  document.addEventListener('pointerdown',e=>{
    if(anchor&&!anchor.contains(e.target)&&!panel.contains(e.target))closeMenu();
  },true);
  document.addEventListener('keydown',e=>{
    if(!anchor)return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();closeMenu(true);return;
    }
    if(e.key==='Tab'){closeMenu();return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const buttons=[...panel.querySelectorAll('button')];
    const index=buttons.indexOf(document.activeElement);
    const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:e.key==='ArrowDown'?(index+1)%buttons.length:index<=0?buttons.length-1:index-1;
    buttons[next].focus();
  },true);
  const resize=new ResizeObserver(()=>layout());
  for(const node of [toolbar,result,status])resize.observe(node);
  window.addEventListener('resize',()=>layout());
  return {mount,menu,layout,closeMenu};
})();
