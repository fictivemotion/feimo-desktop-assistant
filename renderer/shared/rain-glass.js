'use strict';
(() => {
  const root=document.documentElement;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const selector='[data-rain-glass]';
  const films=new Map();
  let rain=false,timer,stamp=0,atlas;

  // Reuse a tiny, optically shaded bead rather than a filter or a WebGL
  // context per card. No screenshot or desktop pixels are sampled.
  function bead(){
    if(atlas)return atlas;
    atlas=document.createElement('canvas');
    atlas.width=atlas.height=36;
    const g=atlas.getContext('2d');
    const lens=g.createRadialGradient(17,10,1,18,17,15);
    lens.addColorStop(0,'rgba(27,47,68,.49)');
    lens.addColorStop(.55,'rgba(55,78,91,.17)');
    lens.addColorStop(.80,'rgba(255,255,255,.52)');
    lens.addColorStop(.96,'rgba(237,249,255,.96)');
    lens.addColorStop(1,'rgba(99,135,161,.44)');
    g.beginPath();
    g.arc(18,17,14.8,0,Math.PI*2);
    g.shadowColor='#1e334170';g.shadowBlur=2;g.shadowOffsetY=1.5;
    g.fillStyle=lens;g.fill();
    g.shadowColor='transparent';
    g.lineWidth=1.8;g.strokeStyle='#1a25397a';
    g.beginPath();g.arc(18,17,14,Math.PI*1.04,Math.PI*1.85);g.stroke();
    g.fillStyle='#fff';
    g.beginPath();g.ellipse(12,8,3.4,1.65,-.6,0,Math.PI*2);g.fill();
    g.beginPath();g.arc(17,6,1,0,Math.PI*2);g.fill();
    return atlas;
  }
  function particle(layer,atTop=false){
    const large=Math.random()<.23;
    const radius=large?1.8+Math.random()*2.3:.52+Math.random()*1.12;
    return {x:Math.random()*layer.w,y:atTop?-radius:Math.random()*layer.h,radius,
      life:0,wait:Math.random()*(large?5:18),speed:0,bias:Math.random()*5};
  }
  function paint(layer,seconds){
    const {ctx,w,h,drops}=layer;
    if(!ctx)return;
    ctx.clearRect(0,0,w,h);
    for(let i=0;i<drops.length;i++){
      const p=drops[i];
      p.life+=seconds;
      const r=p.radius;
      if(p.life>p.wait){
        p.speed=Math.min(8+r*r*4.2,p.speed+seconds*r*18);
        p.y+=seconds*p.speed;
        p.x+=Math.sin(p.bias+p.y*.12)*seconds*r*.7;
        if(p.y>h+r){
          drops[i]=particle(layer,true);
          continue;
        }
      }
      if(p.speed>8&&r>1.5){
        // A thin, tapering trail breaks into smaller beads behind the drop.
        const tail=Math.min(p.y,p.speed*.68);
        ctx.globalAlpha=.19;
        ctx.fillStyle='#edfaff';
        ctx.beginPath();
        ctx.moveTo(p.x-r*.43,p.y);ctx.lineTo(p.x,p.y-tail);ctx.lineTo(p.x+r*.43,p.y);ctx.fill();
        if(tail>9)ctx.drawImage(bead(),p.x-r*.29,p.y-tail,r*.78,r*.9);
      }
      ctx.globalAlpha=r>1.8?.86:.73;
      const size=r*2.5,stretch=1+Math.min(.47,p.speed*.006);
      ctx.drawImage(bead(),p.x-size/2,p.y-size*.54*stretch,size,size*stretch);
    }
  }
  function disposeRain(layer){
    layer.canvas?.remove();
    layer.canvas=layer.ctx=layer.drops=null;
  }
  function hasMotion(){
    if(!rain||document.hidden||motion.matches)return false;
    for(const layer of films.values())if(layer.ctx)return true;
    return false;
  }
  function animate(){
    timer=undefined;
    if(!hasMotion())return;
    const now=performance.now(),dt=Math.min(.15,(now-stamp)/1000);
    stamp=now;
    for(const layer of films.values())paint(layer,dt);
    timer=setTimeout(animate,50);
  }
  function syncAnimation(){
    if(!hasMotion()){
      clearTimeout(timer);timer=undefined;
    }else if(!timer){
      stamp=performance.now();timer=setTimeout(animate,50);
    }
  }
  function update(layer){
    if(!rain||!layer.visible||document.hidden||!layer.w||!layer.h){
      disposeRain(layer);return;
    }
    const {w,h}=layer;
    if(!layer.canvas){
      layer.canvas=document.createElement('canvas');
      layer.ctx=layer.canvas.getContext('2d');
      layer.film.append(layer.canvas);
    }
    const scale=Math.min(devicePixelRatio||1,2,Math.sqrt(500000/(w*h)));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    if(layer.drops&&layer.canvas.width===width&&layer.canvas.height===height)return;
    layer.canvas.width=width;layer.canvas.height=height;
    layer.ctx?.setTransform(width/w,0,0,height/h,0,0);
    const count=Math.min(146,Math.max(3,Math.round(w*h/1120)));
    layer.drops=Array.from({length:count},()=>particle(layer));
    paint(layer,0);
  }
  const resize=new ResizeObserver(entries=>{
    for(const {target,contentRect} of entries){
      const layer=films.get(target.parentElement);
      if(!layer)continue;
      layer.w=contentRect.width;layer.h=contentRect.height;update(layer);
    }
    syncAnimation();
  });
  const visibility=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      const layer=films.get(target.parentElement);
      if(!layer)continue;
      layer.visible=isIntersecting;
      update(layer);
    }
    syncAnimation();
  });
  function mount(node){
    if(films.has(node)||!node.isConnected)return;
    const film=document.createElement('span');
    film.className='rg-film';film.setAttribute('aria-hidden','true');
    film.append(document.createElement('i'));
    node.append(film);
    films.set(node,{film,w:0,h:0,visible:false});
    resize.observe(film);visibility.observe(film);
  }
  function detach(node,layer){
    resize.unobserve(layer.film);visibility.unobserve(layer.film);
    disposeRain(layer);layer.film.remove();films.delete(node);
  }
  function scan(){
    for(const [node,layer] of films){
      if(!node.isConnected||!node.matches(selector)||!layer.film.isConnected)detach(node,layer);
    }
    document.querySelectorAll(selector).forEach(mount);
    syncAnimation();
  }
  const changes=new MutationObserver(records=>{
    for(const record of records){
      if(record.type==='attributes'||[...record.addedNodes,...record.removedNodes].some(n=>
        n.nodeType===1&&(n.matches(selector)||n.querySelector(selector)||n.classList.contains('rg-film')&&!n.isConnected))){
        scan();break;
      }
    }
  });
  function set({glass=true,rain:wet=false}={}){
    const enabled=glass!==false;
    rain=enabled&&wet===true;
    root.dataset.glass=enabled?'on':'off';
    root.dataset.rain=rain?'on':'off';
    if(enabled){
      changes.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-rain-glass']});
      scan();
      for(const layer of films.values())update(layer);
    }else{
      changes.disconnect();for(const pair of films)detach(...pair);
    }
    if(!rain)atlas=null;
    syncAnimation();
  }
  document.addEventListener('visibilitychange',()=>{
    for(const layer of films.values())update(layer);
    syncAnimation();
  });
  motion.addEventListener('change',syncAnimation);
  window.FeimoGlass={set};
  set();
  (window.widgetApi||window.widgetRail||window.api)?.onGlass?.(set);
})();
