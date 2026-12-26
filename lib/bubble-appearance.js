'use strict';
// A shared, bounded preference contract. Opacity never applies to a parent.
(function(root,factory){const value=factory();if(typeof module==='object')module.exports=value;else root.BubbleAppearance=value;})(typeof globalThis==='object'?globalThis:this,()=>{
 const clamp=(value,fallback)=>Number.isFinite(Number(value))?Math.max(0,Math.min(1,Number(value))):fallback;
 function normalize(value){
  const {topGap,horizontalPosition,night,backgroundOpacity,textColor,fontSize}=value||{};
  return {
   topGap:Number.isFinite(topGap)?Math.round(Math.max(0,Math.min(200,topGap))):0,
   horizontalPosition:Number.isFinite(horizontalPosition)?Math.round(Math.max(-100,Math.min(100,horizontalPosition))):null,
   night:night===true,backgroundOpacity:clamp(backgroundOpacity??1,1),
   textColor:/^#[\da-f]{6}$/i.test(textColor||'')?textColor:null,
   fontSize:Number.isFinite(fontSize)?Math.round(Math.max(12,Math.min(28,fontSize))):null
  };
 }
 function horizontalLeft(viewportWidth,bubbleWidth,position){
  return 8+Math.round(Math.max(0,viewportWidth-bubbleWidth-16)*(position+100)/200);
 }
 function topAnchorSpan(viewportWidth){
  return Math.max(1,Math.min(420,viewportWidth-16,Math.floor(viewportWidth*.8)));
 }
 function topAnchor(viewportWidth,position){
  if(position==null||position===0)return viewportWidth/2;
  const span=topAnchorSpan(viewportWidth);
  return horizontalLeft(viewportWidth,span,position)+span/2;
 }
 return {normalize,horizontalLeft,topAnchor,topAnchorSpan};
});
