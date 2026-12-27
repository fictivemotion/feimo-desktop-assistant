'use strict';
(()=>{
  const A=window.FeimoAtlas;
  const canvas=document.querySelector('canvas');
  const out=canvas.getContext('2d',{alpha:true});
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const scratch=document.createElement('canvas'),matte=document.createElement('canvas');
  const art=scratch.getContext('2d',{alpha:true}),rim=matte.getContext('2d',{alpha:true});
  const tones={
    mouse:['#354150','#f2f6ff'],ox:['#3a2b1f','#ffe4a8'],tiger:['#492e1e','#fff2cb'],
    rabbit:['#475264','#f8fbff'],dragon:['#12384b','#ffe9ad'],snake:['#463520','#fff0b2'],
    horse:['#4d2612','#ffeed1'],sheep:['#24483f','#f3ffea'],monkey:['#583119','#ffedc1'],
    rooster:['#542118','#ffe4c2'],dog:['#463328','#ffe0bd'],pig:['#59382f','#fff0e4']
  };
  let skin,model,cache,raf,timer,last,hidden=false,fold=false,dim=0;
  function stop(){
    cancelAnimationFrame(raf);clearTimeout(timer);raf=timer=0;
  }
  function blank(){
    stop();last='';
    out.clearRect(0,0,canvas.width,canvas.height);
    for(const name of ['ready','action','frame','view','clip','missing'])delete canvas.dataset[name];
  }
  function request(){
    if(hidden||!model||cache?.disposed)return;
    clearTimeout(timer);timer=0;
    if(!raf)raf=requestAnimationFrame(draw);
  }
  function dispose(){
    cache?.dispose();blank();
    cache=model=skin=null;dim=0;
    scratch.width=matte.width=scratch.height=matte.height=1;
  }
  function paint(sheet,state,n,display){
    if(dim!==n){
      dim=n;
      for(const buffer of [canvas,scratch,matte])buffer.width=buffer.height=n;
    }
    const {image,w,h,x,y}=sheet;
    const scale=(1-.32*state.compact)*n/A.tile;
    const origin=n/2-scale*A.tile/2;
    const col=state.frame%A.cols,row=Math.floor(state.frame/A.cols);
    art.clearRect(0,0,n,n);
    art.imageSmoothingQuality='high';
    art.drawImage(image,col*w,row*h,w,h,origin+x*scale,origin+y*scale,w*scale,h*scale);
    // Two screen-space silhouette rims; the centre retains the actual material,
    // lighting and self-occlusion of the corresponding Blender pose.
    rim.globalCompositeOperation='copy';
    rim.drawImage(scratch,0,0);
    rim.globalCompositeOperation='source-in';
    out.clearRect(0,0,n,n);
    const [dark,light]=tones[model.id];
    for(const [width,tint,alpha] of [[1.63,dark,.65],[.84,light,.91]]){
      rim.fillStyle=tint;rim.fillRect(0,0,n,n);
      const r=Math.max(.8,width*n/Math.max(46,display));
      out.globalAlpha=alpha;
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4;
        out.drawImage(matte,r*Math.cos(a),r*Math.sin(a));
      }
    }
    out.globalAlpha=1;
    out.drawImage(scratch,0,0);
  }
  function draw(){
    raf=0;
    if(!model||hidden||cache.disposed)return;
    const state=model.sample(performance.now(),reduced.matches);
    const choice=cache.focus(state);
    if(choice){
      const n=Math.min(576,Math.max(160,Math.ceil(innerWidth*devicePixelRatio*1.8)));
      const tag=[state.key,state.frame,choice.view,n,Math.round(250*state.compact)].join('/');
      if(last!==tag)paint(choice.sheet,state,n,innerWidth);
      last=tag;
      canvas.dataset.ready=skin;
      canvas.dataset.action=state.event;
      canvas.dataset.clip=state.key;
      canvas.dataset.frame=String(state.frame);
      canvas.dataset.view=String(choice.view);
      delete canvas.dataset.missing;
    }
    if(fold)return;
    if(state.next===0)request();
    else if(Number.isFinite(state.next))timer=setTimeout(request,state.next);
    else if(!choice)timer=setTimeout(request,980);
  }
  function reset(){
    if(!model)return;
    const {yarn,target:bearing,compact,size}=model;
    model.input({reset:true,yarn,bearing,compact,size},performance.now());
    last='';
    request();
  }
  function handle(data){
    if('skin' in data){
      const changed=data.skin!==skin;
      if(changed&&skin)dispose();
      if(!A.hasSkin(data.skin))return false;
      if(changed){
        blank();
        skin=data.skin;
        model=new FeimoAtlasMotion.Controller(skin,performance.now());
        cache=new FeimoAtlasCache.Cache(model.id,error=>{
          if(error==='revoked'){dispose();canvas.hidden=true;return;}
          if(error)canvas.dataset.missing=error;
          request();
        });
        document.documentElement.style.transformOrigin='';
        canvas.hidden=false;
      }
      model.input({yarn:data.yarn!==false},performance.now());
    }else if('hidden' in data){
      const resume=(hidden&&!data.hidden)||(fold&&!data.folding);
      hidden=!!data.hidden;fold=!!data.folding;
      if(!skin)return false;
      if(hidden||fold)stop();
      if(resume)reset();
    }else if(!skin)return false;
    else if(!hidden&&!fold)model.input(data,performance.now());
    request();
    return true;
  }
  window.addEventListener('resize',()=>{last='';request();});
  reduced.addEventListener('change',reset);
  window.FeimoAtlasView={handle};
})();
