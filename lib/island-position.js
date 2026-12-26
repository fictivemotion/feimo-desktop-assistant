'use strict';
const {topAnchor,topAnchorSpan}=require('./bubble-appearance');
// AppBars reserve workArea space. The island belongs to the physical screen
// edge in DIP coordinates; expanded content still clears the bottom taskbar.
function topBounds(display){
 const screen=display.bounds||display.workArea,work=display.workArea||screen;
 const width=Math.max(1,Math.min(1000,screen.width-16));
 const bottom=Math.min(screen.y+screen.height,work.y+work.height);
 return {x:Math.round(screen.x+(screen.width-width)/2),y:screen.y,width,height:Math.max(1,Math.min(640,bottom-screen.y-12))};
}
function atTopEdge(point,display,depth=8,horizontalPosition=null){
 const screen=display.bounds||display.workArea;
 if(point.y<screen.y||point.y>screen.y+depth)return false;
 if(horizontalPosition==null||horizontalPosition===0)
  return Math.abs(point.x-(screen.x+screen.width/2))<Math.min(300,screen.width/2);
 const {x,width}=topBounds(display);
 const center=x+topAnchor(width,horizontalPosition);
 return Math.abs(point.x-center)<=Math.min(topAnchorSpan(width)/2+12,screen.width/2);
}
module.exports={topBounds,atTopEdge};
