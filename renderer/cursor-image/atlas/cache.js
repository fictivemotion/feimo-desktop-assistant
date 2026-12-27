'use strict';
// One bounded cache per active rig. Decode outside the display loop; never
// wait for unrelated directions to finish before drawing the current frame.
((root)=>{
  const node=typeof module==='object';
  const A=node?require('./index'):root.FeimoAtlas;
  const margins=node?require('./margins'):root.FeimoAtlasMargins;
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const unit=A.tile;
  function crop(id,key,view) {
    const word=margins[id]?.[A.keys.indexOf(key)]?.slice(view*4,view*4+4);
    if(!word||word.length!==4)return {x:0,y:0,w:unit,h:unit};
    const [x,y,r,b]=[...word].map(c=>alphabet.indexOf(c)*4);
    return {x,y,w:unit-x-r,h:unit-y-b};
  }
  function pack(image,id,key,view) {
    const spec=A.actions[key];
    const {x,y,w,h}=crop(id,key,view);
    const full={image,x:0,y:0,w:unit,h:unit};
    if(w*h>.9*unit*unit||typeof OffscreenCanvas!=='function')return full;
    // Integer source/destination coordinates, no scaling. Every tile retains
    // its entire alpha mask and the same original-footprint origin. A common
    // crop across the two bridges and the loop prevents frame-to-frame drift.
    let surface;
    try{
      surface=new OffscreenCanvas(w*A.cols,h*spec.rows);
      const g=surface.getContext('2d',{alpha:true});
      if(!g)return full;
      g.imageSmoothingEnabled=false;
      for(let i=0;i<spec.frames;i++){
        const col=i%A.cols,row=Math.floor(i/A.cols);
        g.drawImage(image,col*unit+x,row*unit+y,w,h,col*w,row*h,w,h);
      }
      const cut=surface.transferToImageBitmap();
      image.close();
      return {image:cut,x,y,w,h};
    }catch{return full;}
    finally{if(surface){surface.width=surface.height=1;}}
  }
  async function decode(id,key,view,signal) {
    const r=await fetch(A.url(id,key,view),{signal,credentials:'omit',cache:'no-store',redirect:'error'});
    if(!r.ok)throw Object.assign(new Error('Zodiac atlas is unavailable'),{status:r.status});
    const blob=await r.blob();
    if(signal.aborted||!blob.size||blob.size>16*1024*1024)throw new Error('Invalid sheet size');
    const image=await createImageBitmap(blob);
    if(signal.aborted||image.width!==A.cols*unit||image.height!==A.actions[key].rows*unit){
      image.close();throw new Error('Invalid sheet shape');
    }
    return pack(image,id,key,view);
  }
  class Cache {
    constructor(id,notify,read=decode,limit=96*1024*1024){
      if(!A.ids.includes(id))throw new RangeError('Unknown model');
      this.id=id;this.read=read;this.limit=limit;this.notify=notify;
      this.active=new Map();this.entries=new Map();this.failures=new Map();
      this.queue=[];this.bytes=0;this.disposed=false;
    }
    evict(k){
      const data=this.entries.get(k);
      if(data){this.entries.delete(k);this.bytes-=data.bytes;data.image.close();}
    }
    dispose(){
      this.disposed=true;this.queue.length=0;
      for(const token of this.active.values())token.abort();
      this.active.clear();this.failures.clear();
      for(const k of this.entries.keys())this.evict(k);
    }
    store(k,asset){
      asset.bytes=asset.image.width*asset.image.height*4;
      this.entries.set(k,asset);this.bytes+=asset.bytes;
      for(const old of this.entries.keys()){
        if(this.entries.size<=18&&this.bytes<=this.limit)break;
        if(old!==this.wanted)this.evict(old);
      }
    }
    pump(){
      while(!this.disposed&&this.queue.length&&this.active.size<3){
        const req=this.queue.shift(),{k,key,view}=req;
        if(this.entries.has(k)||this.active.has(k)||(this.failures.get(k)||0)>performance.now())continue;
        const token=new AbortController();
        this.active.set(k,token);
        this.read(this.id,key,view,token.signal).then(sheet=>{
          if(this.disposed||token.signal.aborted){sheet.image.close();return;}
          this.store(k,sheet);
          this.failures.delete(k);
          if(this.wanted===k)this.notify();
        }).catch(error=>{
          if(this.disposed||token.signal.aborted)return;
          // A refused lease is terminal for the current rig, including any
          // prefetched directions. Never display a cached pose on revocation.
          if(error.status===401||error.status===403){
            this.dispose();this.notify('revoked');return;
          }
          this.failures.set(k,performance.now()+900);
          if(this.wanted===k)this.notify(k);
        }).finally(()=>{
          this.active.delete(k);
          this.pump();
        });
      }
    }
    focus(state){
      if(this.disposed)return null;
      const {key,view}=state;
      const k=key+':'+view;
      const hit=this.entries.get(k);
      if(this.wanted!==k||(!hit&&!this.active.has(k))){
        this.queue.length=0;
        const add=(name,v=view)=>this.queue.push({k:name+':'+v,key:name,view:v});
        this.wanted=k;add(key);
        if(key==='walk'||key==='run'||key==='dragWalk'){
          const sign=Math.sin(state.heading-view*Math.PI/12)<0?-1:1;
          add(key,A.ring(view+sign));add(key,A.ring(view-sign));
          if(key==='walk')add('run');
          if(key==='dragWalk')add('drop');
          add('idle');
        }else if(key==='idle'){
          add('walk');add('left');add('right');add('both');add('roll');add('wheelDown');
        }else if(key==='stretch'||key==='left'){
          add('dragWalk');add('drop');add('stretch');add('both');
        }else if(key==='sleep'||key==='lie'||key==='dizzy')add('wake');
        else add('idle');
        this.pump();
      }
      if(hit){
        this.entries.delete(k);this.entries.set(k,hit);
        return {sheet:hit,view};
      }
      // Keep the same foot phase during a rapid sweep. A distant heading
      // or an old skin is never substituted on a cold start.
      for(const d of [-1,1,-2,2]){
        const near=A.ring(view+d),sheet=this.entries.get(key+':'+near);
        if(sheet)return {sheet,view:near};
      }
      return null;
    }
  }
  const api={Cache,crop,pack,decode};
  if(node)module.exports=api;
  else root.FeimoAtlasCache=api;
})(globalThis);
