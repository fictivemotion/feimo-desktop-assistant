'use strict';
(() => {
  const view=document.querySelector('canvas');
  const ctx=view.getContext('2d',{alpha:true});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let rig,breed,animation,delay,hidden=false,props={};
  function cancel(){
    cancelAnimationFrame(animation);clearTimeout(delay);animation=delay=0;
  }
  function request(){
    if(!rig||hidden)return;
    clearTimeout(delay);delay=0;
    if(!animation)animation=requestAnimationFrame(paint);
  }
  function paint(){
    animation=0;
    if(!rig||hidden)return;
    const now=performance.now(),still=reduced.matches;
    const pixels=Math.round(Math.min(448,Math.max(120,innerWidth*devicePixelRatio*1.8)));
    if(view.width!==pixels)view.width=view.height=pixels;
    ctx.setTransform(pixels/120,0,0,pixels/120,0,0);
    ctx.clearRect(0,0,120,120);
    const state=rig.sample(now,still);
    state.yarn=document.body.dataset.yarn==='on';
    window.FeimoKitten.draw(ctx,breed,state);
    if(still)return;
    const rest=rig.rest(now);
    // Never run a full-speed loop for an unattended or sleeping cat.
    if(rest<760 || (rest>rig.mood.wait && rest<rig.mood.wait+750) ||
        (rest>rig.mood.nap && rest<rig.mood.nap+1550) || now-rig.shake<2100)request();
    else delay=setTimeout(request,state.nap>.97?112:54);
  }
  document.addEventListener('kitten-input',event=>{
    const data=event.detail;
    if('skin' in data) {
      if(data.skin!==breed){
        cancel();breed=data.skin;
        rig=breed?new window.FeimoMotion(breed,performance.now()):null;
        view.hidden=!breed;
        if(rig)rig.move(props,performance.now());
      }
    }else if('hidden' in data) {
      hidden=data.hidden;
      if(hidden)cancel();
    }else if(rig&&!hidden){
      if(!data.wheel)props={buttons:data.buttons,dragging:data.dragging,compact:data.compact};
      rig.move({...props,...data},performance.now());
    }
    request();
  });
  addEventListener('resize',request);
  reduced.addEventListener('change',request);
})();
