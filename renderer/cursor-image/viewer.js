'use strict';
(() => {
  const view=document.querySelector('canvas');
  const ctx=view.getContext('2d',{alpha:true});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let actor,images,skin,animation,delay,hidden=false,folding=false;
  let compact=false,dragging=false,buttons=0,reach=242,bearing=1.19;

  function cancel(){
    cancelAnimationFrame(animation);
    clearTimeout(delay);
    animation=delay=0;
  }
  function request(){
    if(!actor||hidden||!images.hover)return;
    clearTimeout(delay);
    delay=0;
    if(!animation)animation=requestAnimationFrame(paint);
  }
  function paint(){
    animation=0;
    if(!actor||hidden||!images.hover)return;
    const now=performance.now();
    const pixels=Math.round(Math.min(432,Math.max(120,innerWidth*devicePixelRatio*2)));
    if(view.width!==pixels||view.height!==pixels)view.width=view.height=pixels;
    ctx.setTransform(pixels/512,0,0,pixels/512,0,0);
    ctx.clearRect(0,0,512,512);
    const state=actor.sample(now,reduced.matches);
    images.focus?.(state);
    view.dataset.view=String(state.view??0);
    state.yarn=document.body.dataset.toy==='on';
    state.reach=reach;
    window.ZodiacArt.paint(ctx,skin,state,images,innerWidth);
    if(view.dataset.action!==state.event)view.dataset.action=state.event;
    if(state.next===0)request();
    else if(Number.isFinite(state.next))delay=setTimeout(request,state.next);
  }

  async function load(name,bank) {
    // Avoid decoding both coats at once. The first key is also the local
    // fallback for a damaged/missing action asset. Ignore late completions.
    const decode=async (key,url)=>{
      const image=new Image();
      image.src=url||'zodiac/'+name+'/'+key+'.png';
      try{
        await image.decode();
        if(bank!==images)return;
        bank[key]=image;
        if(key==='hover'||view.dataset.action===key)request();
      }catch{
        if(bank===images)view.dataset.missing=key;
      }
    };
    await decode('hover');
    if(bank!==images)return;
    // Decode only the visible arc. A complete movement sheet is about
    // five MiB decoded; never keep all 96 sheets resident in the renderer.
    const recent=new Map(),loading=new Map(),failed=new Set();
    let wanted;
    for(const key of ['move','dash','drag','keys','play','fall'])bank[key+'Atlas']=new Array(24);
    async function fetchView(key,slot){
      const id=key+'-'+String(slot).padStart(2,'0');
      const deck=bank[key+'Atlas'];
      if(deck[slot]){
        const record=recent.get(id);
        recent.delete(id);recent.set(id,record);return;
      }
      if(loading.has(id))return loading.get(id);
      if(failed.has(id)||loading.size>=8)return;
      const task=(async()=>{
        const asset=new Image();
        asset.src=(key==='play'||key==='fall')?key+'/'+name+'-'+id.slice(-2)+'.webp':'views/'+name+'-'+id+'.webp';
        try{
          await asset.decode();
          if(bank!==images)return;
          if(asset.width!==((key==='keys'||key==='fall')?576:key==='play'?720:1152)||asset.height!==asset.width)throw Error('bad sheet');
          deck[slot]=asset;
          recent.set(id,{deck,slot});
          while(recent.size>10){
            const first=recent.keys().next().value;
            const old=recent.get(first);old.deck[old.slot]=null;recent.delete(first);
          }
          if(id===wanted)request();
        }catch{
          failed.add(id);if(bank===images)view.dataset.missing=id;
        }finally{
          loading.delete(id);
          if(bank===images&&wanted&&!recent.has(wanted)&&!failed.has(wanted))request();
        }
      })();
      loading.set(id,task);
      return task;
    }
    bank.focus=state=>{
      const key=window.ZodiacArt.sheet(state);
      const slot=state.view??0;
      wanted=key+'-'+String(slot).padStart(2,'0');
      void fetchView(key,slot);
      for(const d of [-1,1])void fetchView(key,(slot+d+24)%24);
      if(key!=='keys')void fetchView('keys',slot);
      if(key!=='play')void fetchView('play',slot);
    };
    await Promise.all([
      ...window.ZodiacMotion.events.slice(1).map(key=>decode(key)),
      ...['keys','move','drag','dash'].map(k=>fetchView(k,0))
    ]);
    if(bank!==images)return;
    if(!bank.hover)bank.hover=bank.move||bank.drop;
    view.dataset.ready=name;
    request();
  }

  document.addEventListener('zodiac-input',({detail:data})=>{
    const now=performance.now();
    if('skin' in data) {
      if(data.skin!==skin) {
        cancel();
        skin=data.skin;
        view.hidden=!skin;
        images=Object.create(null);
        delete view.dataset.ready;
        delete view.dataset.missing;
        delete view.dataset.action;
        ctx.clearRect(0,0,512,512);
        actor=skin?new window.ZodiacMotion(skin,now):null;
        if(actor){
          actor.input({compact,buttons:dragging?buttons:0,dragging,bearing,yarn:!!data.yarn},now);
          void load(skin,images);
        }
      }else actor?.input({yarn:!!data.yarn},now);
    } else if ('hidden' in data) {
      const wasHidden=hidden;
      hidden=data.hidden;
      folding=data.folding;
      if(hidden)cancel();
      if(wasHidden&&!hidden)actor?.input({reset:true,compact,bearing},now);
    } else if(actor) {
      if(Number.isFinite(data.reach))reach=data.reach;
      if(Number.isFinite(data.bearing))bearing=data.bearing;
      if(data.buttons!=null)({buttons,dragging,compact}=data);
      if(!hidden&&!folding) actor.input(data,now);
    }
    request();
  });
  addEventListener('resize',request);
  reduced.addEventListener('change',()=>{
    actor?.input({reset:true,compact,bearing},performance.now());
    request();
  });
})();
