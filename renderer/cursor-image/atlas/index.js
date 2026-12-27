'use strict';
// Shared by the overlay and its host. This is only a layout/animation contract.
// No model, frame, thumbnail or permission to use the artwork is embedded here.
((root) => {
  const fps=24,tile=256,cols=8,bridge=8,views=24;
  const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
  const ring=i=>(i%views+views)%views;
  const sector=angle=>ring(angle*12/Math.PI);
  const heading=angle=>ring(Math.round(sector(angle)));
  // Orthographic window (Blender units), then unit advance per full cycle.
  // Keep the steps in the model's local space; the camera pitch scales Y only.
  const profile=(width,walk,run,dragWalk)=>Object.freeze({width,walk,run,dragWalk});
  const profiles=Object.freeze({
    mouse:profile(2.8848,1.108,1.538,.888),ox:profile(4.2634,1.04,1.89,.82),
    tiger:profile(3.9121,1.34,2.32,1.01),rabbit:profile(3.3175,1.238,1.886,.979),
    dragon:profile(5.7012,1.93,2.84,1.54),snake:profile(3.2722,1.22,1.84,.94),
    horse:profile(4.1561,1.3,2.42,.94),sheep:profile(4.24,1.24,1.96,.94),
    monkey:profile(4.0465,.962,1.623,.767),rooster:profile(3.8956,.835,1.13,.61),
    dog:profile(3.9742,.962,1.623,.767),pig:profile(4.1691,.92,1.75,.754)
  });
  const ids=Object.freeze(Object.keys(profiles));
  const skins=Object.freeze(ids.map(id=>'zodiac-'+id));
  const hasSkin=s=>skins.includes(s);
  const identify=s=>hasSkin(s)?s.slice(7):null;
  // Entry and return are baked deformations, not screen-space tweens. The two
  // ranges must not leak into a loop, even for walk/run lengths below 24.
  const rows=[
    ['idle',32,'hover',true],['walk',16,'move',true],['run',12,'dash',true],
    ['dragWalk',16,'drag',true],['turn',24,'turn'],['left',16,'click'],
    ['right',16,'right'],['both',20,'double'],['stretch',24,'hold'],
    ['drop',24,'drop'],['roll',24,'wheelUp'],['wheelDown',24,'wheelDown'],
    ['sit',32,'sit'],['lie',32,'lie'],['sleep',32,'rest',true],['wake',42,'wake'],
    ['purr',40,'tease'],['dizzy',48,'dizzy'],['meow',28,'meow'],
    ['loading',32,'busy',true],['delete',24,'delete'],['undo',24,'undo'],
    ['copy',24,'copy'],['paste',24,'paste']
  ];
  const actions={},events={braced:'stretch'};
  for(const [key,framesMain,event,loopMain=false] of rows) {
    const frames=framesMain+2*bridge;
    actions[key]=Object.freeze({key,event,framesMain,frames,mainStart:bridge,loopMain,
      cols,rows:Math.ceil(frames/cols),tile,fps});
    events[event]=key;
  }
  Object.freeze(actions);Object.freeze(events);
  const keys=Object.freeze(Object.keys(actions));
  function url(id,key,view) {
    if(!ids.includes(id)||!keys.includes(key)||!Number.isInteger(view)||view<0||view>=views)
      throw new RangeError('Invalid zodiac atlas address');
    return 'feimo-zodiac://atlas/'+id+'/'+key+'/v'+String(view).padStart(2,'0')+'.webp';
  }
  function stride(id,key,size,angle) {
    const p=profiles[id];
    if(!p||!['walk','run','dragWalk'].includes(key))throw new RangeError('Invalid gait');
    return size*p[key]/p.width*Math.hypot(Math.cos(angle),Math.sin(angle)*Math.sin(.419));
  }
  // Fit the *window* to the projected contact, never move the OS hotspot.
  // Contacts are measured on the rendered silhouette, per model and heading.
  // Targets are blended around 23 -> 0 without discarding fractional angles.
  function contactOffset(p,contact,push,now,bounds,skin) {
    const id=identify(skin);
    if(!id||(!contact&&!push))return {x:0,y:0};
    const table=require('./contacts.json')[id];
    const a=sector(p.bearing),i=Math.floor(a),f=a-i,j=ring(i+1);
    const ease=x=>{const u=clamp(x,0,1);return u*u*(3-2*u);};
    const last=contact?Math.min(now,contact.up):0;
    const lift=contact?ease((now-contact.down)/92)*(1-ease((now-contact.up)/205)):0;
    const tap=lift*(1-push)*(contact?.side===1?1-ease((last-contact.down-160)/88):1);
    const axis=(base,k)=>{
      const target=n=>((table[i][n+k]*(1-f)+table[j][n+k]*f)-128)*p.size/tile;
      const d=(base-target(contact?.side===-1?2:0))*tap+(base-target(4))*push;
      return clamp(d,-p.size*.265,p.size*.265);
    };
    return {
      x:clamp(axis(p.px-p.x-p.size/2,0),bounds.x-p.x,bounds.x+bounds.width-p.size-p.x),
      y:clamp(axis(p.py-p.y-p.size/2,1),bounds.y-p.y,bounds.y+bounds.height-p.size-p.y)
    };
  }
  const api=Object.freeze({ids,skins,profiles,keys,actions,events,fps,tile,cols,views,bridge,
    hasSkin,identify,url,ring,heading,stride,contactOffset});
  if(typeof module==='object')module.exports=api;
  else root.FeimoAtlas=api;
})(globalThis);
