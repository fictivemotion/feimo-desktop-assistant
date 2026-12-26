'use strict';
(() => {
 const shell=document.getElementById('island'),compact=document.getElementById('compact');
 const sprite=document.getElementById('top-sprite');
 let frame=null,signature='',lastRects=[];
 const visible=node=>node&&node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden';
 const box=node=>{
  const r=node.getBoundingClientRect(),x=Math.floor(r.x),y=Math.floor(r.y);
  return {x,y,width:Math.ceil(r.x+r.width)-x,height:Math.ceil(r.y+r.height)-y};
 };
 function publish(force=false){
  const surface=document.body.dataset.topState;
  const rects=[];
  const append=rect=>{
   if(rect.width>0&&rect.height>0&&!rects.some(a=>rect.x>=a.x&&rect.y>=a.y&&rect.x+rect.width<=a.x+a.width&&rect.y+rect.height<=a.y+a.height))rects.push(rect);
  };
  if(surface!=='hidden'&&!document.body.classList.contains('capsule-hidden')){
   // Apply the real visible geometry after each layout change. Native
   // SetWindowRgn clips rendering too, so intermediate shell sizes can cut
   // a strip out of the capsule at a nonzero saved top distance.
   const anchor=surface==='sprite'?sprite:shell.classList.contains('collapsed')?(compact||shell):shell;
   const anchorRect=visible(anchor)?box(anchor):null;
   if(anchorRect)append(anchorRect);
   for(const node of document.querySelectorAll('#bedtime-lamp:not([hidden]),#bubble-appearance:not([hidden]),#compact-hide,#quick-pills:not([hidden]),#island-bubble:not([hidden]),#island-cards:not([hidden]) .island-pop-card:not([hidden]),dialog[open]')){
    if(!visible(node))continue;
    const rect=box(node);
    if(node.id==='island-bubble'){
     rect.x-=8;rect.y-=8;rect.width+=16;rect.height+=16;
    }
    append(rect);
   }
   for(const [id,gap]of [['quick-pills',20],['island-cards',8],['bubble-appearance',10]]){
    const node=document.getElementById(id);
    if(visible(node)){const r=box(node);append({x:r.x,y:r.y-gap,width:r.width,height:gap});}
   }
   if(surface==='sprite'&&anchorRect){
    for(const id of ['island-bubble','island-cards','bedtime-lamp']){
     const node=document.getElementById(id);
     if(!visible(node))continue;
     const rect=box(node),right=anchorRect.x+anchorRect.width;
     if(rect.y<=anchorRect.y+anchorRect.height&&rect.x>=right)append({x:right,y:anchorRect.y,width:rect.x-right,height:anchorRect.height});
    }
   }
  }
  const next=JSON.stringify(rects);
  if(force||next!==signature){signature=next;lastRects=rects;api.islandHit?.(rects);}
 }
 function schedule(){
  if(frame===null)frame=requestAnimationFrame(()=>{frame=null;publish();});
 }
 window.IslandHit=schedule;
 const resize=new ResizeObserver(schedule);
 for(const node of [shell,compact,sprite])if(node)resize.observe(node);
 const changes=new MutationObserver(schedule);
 changes.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','class','style','open']});
 for(const event of ['animationend','transitionend'])document.addEventListener(event,schedule);
 api.onIslandHitRefresh?.(()=>publish(true));
 document.addEventListener('visibilitychange',()=>publish(true));
 // Restore a dropped IPC update without recomputing layout every second.
 setInterval(()=>{
  if(lastRects.length&&document.visibilityState!=='hidden')api.islandHit?.(lastRects);
 },1000);
 publish(true);
})();
