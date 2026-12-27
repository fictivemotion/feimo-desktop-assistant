'use strict';
// One real-time rig per overlay. Window placement and native pointer ownership
// stay in the host. Keep the motion in display coordinates even near an edge.
(() => {
  const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{alpha:true});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let skin='',controller,frame,raf,timer,hidden=false,folding=false,play=true,size=0;
  let lastDraw=0,renderState=null;
  function cancel(){
    cancelAnimationFrame(raf);clearTimeout(timer);raf=timer=0;
  }
  function reset(){
    controller=new PupMotion.Controller();
    lastDraw=0;renderState=null;size=0;
  }
  function request(){
    if(!skin||!frame||hidden)return;
    clearTimeout(timer);timer=0;
    if(!raf)raf=requestAnimationFrame(draw);
  }
  function step(now,extra){
    const target=frame.size*(frame.compact?.72:1);
    size=size&&!reduced.matches?size+(target-size)*(1-Math.exp(-Math.max(0,now-lastDraw)/56)):target;
    if(Math.abs(size-target)<.06)size=target;
    lastDraw=now;
    renderState=controller.advance({...frame,size,now,reduced:reduced.matches,...extra});
    return renderState;
  }
  function draw(){
    raf=0;
    if(!skin||!frame||hidden)return;
    const now=performance.now();
    const s=step(now);
    const {side,left,top}=frame;
    const n=Math.min(1152,Math.ceil(side*devicePixelRatio*(size<100?1.36:1)));
    if(canvas.width!==n||canvas.height!==n)canvas.width=canvas.height=n;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,n,n);
    ctx.setTransform(n/side,0,0,n/side,-left*n/side,-top*n/side);
    ctx.imageSmoothingQuality='high';
    const pose=!play&&s.action==='tease'?{...s,action:'sit',contact:0,mix:1,previous:null}:s;
    const result=PupScene.drawAt(ctx,{...pose,breed:skin,size,width:frame.width,height:frame.height,
      dpr:devicePixelRatio,shadow:false});
    canvas.dataset.action=pose.action;
    canvas.dataset.view=String(pose.view);
    canvas.dataset.ready=skin;
    if(s.still)return;
    // No need to redraw a sleeping companion at the display refresh rate.
    if(!folding && s.mix===1 && ['sleep','curlSleep','meal','lie','sit','hover'].includes(pose.action)){
      timer=setTimeout(request,['sleep','curlSleep'].includes(pose.action)?65:28);
    }else request();
  }
  function handle(data){
    if('skin' in data){
      const next=Object.hasOwn(Pups.breeds,data.skin)?data.skin:'';
      play=data.yarn!==false;
      if(skin!==next){
        cancel();skin=next;frame=null;reset();
        document.documentElement.style.transformOrigin='';
      }
      if(skin){canvas.hidden=false;request();}
      return !!skin;
    }
    if('hidden' in data){
      if((hidden&&!data.hidden)||(folding&&!data.folding))reset();
      hidden=!!data.hidden;folding=!!data.folding;
      if(hidden)cancel();
      if(!skin)return false;
      request();return true;
    }
    if(!skin)return false;
    const now=performance.now();
    if(data.puppy){
      const p=data.puppy;
      if(!frame||frame.id!==p.id||frame.scaleFactor!==p.scaleFactor||frame.size!==p.size||
         frame.width!==p.width||frame.height!==p.height)reset();
      const previous=frame?.buttons;
      frame={...p,buttons:data.buttons&7,compact:!!data.compact};
      document.documentElement.style.transformOrigin=(p.x-p.left)+'px '+(p.y-p.top)+'px';
      // Sample button transitions even if down and up arrive within one refresh.
      if(!hidden&&!folding && (previous!==frame.buttons||data.dx||data.dy))step(now);
    } else if(frame&&!hidden&&!folding){
      if(data.wheel)step(now,{wheel:-Math.sign(data.wheel)});
      if(data.receipt)step(now,{signal:data.receipt});
    }
    request();
    return true;
  }
  reduced.addEventListener('change',()=>{reset();request();});
  window.addEventListener('resize',request);
  window.FeimoPuppy={handle};
})();
