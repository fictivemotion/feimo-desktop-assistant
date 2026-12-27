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
    const state=actor.sample(now,reduced.matches);
    if(images.focus?.(state)===false){request();return;}
    const pixels=Math.round(Math.min(512,Math.max(160,innerWidth*devicePixelRatio*2)));
    if(view.width!==pixels||view.height!==pixels)view.width=view.height=pixels;
    ctx.setTransform(pixels/512,0,0,pixels/512,0,0);
    ctx.clearRect(0,0,512,512);
    view.dataset.view=String(state.view??0);
    state.yarn=document.body.dataset.toy==='on';
    state.reach=reach;
    window.ZodiacArt.paint(ctx,skin,state,images,innerWidth);
    if(view.dataset.action!==state.event)view.dataset.action=state.event;
    if(state.next===0)request();
    else if(Number.isFinite(state.next))delay=setTimeout(request,state.next);
  }

  // HTMLImageElement.decode() can still leave a 9 MP WebP decode on the
  // first draw. Decode the local bytes into a ready-to-draw bitmap off-thread.
  function readSheet(url){
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('GET',url);
      xhr.responseType='blob';
      xhr.onload=()=>xhr.status<400&&xhr.response?.size?resolve(xhr.response):reject(Error('empty sheet'));
      xhr.onerror=()=>reject(Error('unreadable sheet'));
      xhr.send();
    });
  }

  async function load(name,bank) {
    // Avoid decoding both coats at once. The first key is also the local
    // fallback for a damaged/missing action asset. Ignore late completions.
    const decode=async (key,url)=>{
      const image=new Image();
      try{
        // A resized transparent window can leave decode() pending even
        // after these small fallback PNGs have loaded. Atlases use bitmaps.
        await new Promise((resolve,reject)=>{
          image.onload=resolve;
          image.onerror=reject;
          image.src=url||'zodiac/'+name+'/'+key+'.png';
        });
        if(bank!==images)return;
        bank[key]=image;
        if(key==='hover'||view.dataset.action===key)request();
      }catch{
        if(bank===images)view.dataset.missing=key;
      }
    };
    await decode('hover');
    if(bank!==images)return;
    // A full 384 px gait sheet takes 36 MiB decoded. Use the prefiltered
    // 192 px set for small, rapidly changing views and bound decoded bytes.
    const recent=new Map(),loading=new Map(),failed=new Set();
    let wanted,since=0,bytes=0,waiting;
    const moving=['move','drag','dash'];
    for(const key of ['move','dash','drag','keys','play','fall'])bank[key+'Atlas']=new Array(24);
    function release(id){
      const entry=recent.get(id);
      if(!entry)return;
      entry.deck[entry.slot].close();
      entry.deck[entry.slot]=null;
      bytes-=entry.size;
      recent.delete(id);
    }
    bank.dispose=()=>{for(const id of recent.keys())release(id);};
    async function fetchView(key,slot,compact=false){
      const gait=moving.includes(key);
      const id=key+'-'+String(slot).padStart(2,'0');
      const deck=bank[key+'Atlas'];
      const side=gait?(compact?1536:3072):key==='play'?1920:1536;
      if(deck[slot]?.width>=side){
        const record=recent.get(id);
        recent.delete(id);recent.set(id,record);return;
      }
      if(loading.has(id))return loading.get(id);
      if(failed.has(id)||loading.size>=4)return;
      const task=(async()=>{
        const url=(key==='play'||key==='fall')?key+'/'+name+'-'+id.slice(-2)+'.webp':(compact?'compact/':'views/')+name+'-'+id+'.webp';
        try{
          const blob=await readSheet(url);
          if(bank!==images)return;
          const asset=await createImageBitmap(blob);
          if(bank!==images){asset.close();return;}
          if(asset.width!==side||asset.height!==side){asset.close();throw Error('bad sheet');}
          const size=side*side*4;
          release(id);
          deck[slot]=asset;
          recent.set(id,{deck,slot,size});bytes+=size;
          while(bytes>144*1024*1024 || recent.size>10){
            const first=recent.keys().next().value;
            const old=recent.get(first);
            if(first===wanted){recent.delete(first);recent.set(first,old);continue;}
            release(first);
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
      const id=key+'-'+String(slot).padStart(2,'0');
      const now=performance.now();
      if(id!==wanted){wanted=id;since=now;}
      // Keep both neighboring headings warm while turning. Upgrade only the
      // current heading in place, without discarding a visible gait frame.
      const gait=moving.includes(key),settled=now-since>=45;
      void fetchView(key,slot,gait&&(!settled||innerWidth*devicePixelRatio<=120));
      for(const d of [-1,1])void fetchView(key,(slot+d+24)%24,gait);
      if(key==='keys'){
        void fetchView('play',slot);
        void fetchView('move',slot,true);
      }else if(!gait){
        void fetchView('keys',slot);
        if(key==='play'&&state.play?.push)void fetchView('drag',slot,true);
      }
      else if(key==='move'&&settled)void fetchView('dash',slot,true);
      // A newly selected action may still be decoding. Retain its preceding
      // frame briefly instead of flashing the unrelated side-view artwork.
      const deck=bank[key+'Atlas'];
      if(!failed.has(id)&&!(key==='play'?deck[slot]:deck.some(Boolean))){
        waiting??=now;
        if(now-waiting<85)return false;
      }else waiting=undefined;
      return true;
    };
    await Promise.all([
      ...window.ZodiacMotion.events.slice(1).map(key=>decode(key)),
      fetchView('keys',0)
    ]);
    if(bank!==images)return;
    if(!bank.hover)bank.hover=bank.move||bank.drop;
    view.dataset.ready=name;
    request();
  }

  document.addEventListener('zodiac-input',({detail:data})=>{
    if(window.FeimoPuppy.handle(data)){
      if('skin' in data){
        cancel();images?.dispose?.();images=actor=skin=null;
      }
      // Keep the shared overlay visibility in sync while another rig is active.
      if('hidden' in data){hidden=data.hidden;folding=data.folding;}
      return;
    }
    const now=performance.now();
    if('skin' in data) {
      if(data.skin!==skin) {
        cancel();
        images?.dispose?.();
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
