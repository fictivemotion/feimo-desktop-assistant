/* Scene-space placement, pose landmarks and light/dark cursor legibility.
   drawAt renders the puppy, the host owns the 0.036 * size pointer. */
(function(root){
'use strict';
const inNode=typeof module==='object'&&module.exports;
const pups=inNode?require('./dogs.js'):root.Pups;
const newCanvas=inNode?require('@napi-rs/canvas').createCanvas:
  (w,h)=>{let canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;return canvas};
const {sin,cos,PI,min,max,hypot,abs}=Math,T=2*PI;
const clamp=(v,a=0,b=1)=>max(a,min(b,v)),ease=x=>(x=clamp(x),x*x*(3-2*x));
let buffers=new Map();
function board(n){
 if(!buffers.has(n)){
  if(buffers.size>10)buffers.delete(buffers.keys().next().value);
  buffers.set(n,[newCanvas(n,n).getContext('2d'),newCanvas(n,n).getContext('2d')])
 }
 return buffers.get(n)
}
const contactVector=pups.contactVector;
function glow(c,x,y,r,color){
 const g=c.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,color);g.addColorStop(.55,color);g.addColorStop(1,'rgba(114,92,65,0)');
 c.save();c.translate(x,y);c.scale(r,r*.146);c.fillStyle=g;c.beginPath();c.arc(0,0,1,0,T);c.fill();c.restore()
}
// All accessory paths use 120 design units of width. The pet atlas remains
// independent of these props so the host can protect the actual pointer tip.
function drawProp(c,kind,x,y,width,rotation=0,alpha=1){
 if(alpha<.001||width<=0)return;
 c.save();c.translate(x,y);c.rotate(rotation);c.scale(width/120,width/120);c.globalAlpha*=alpha;
 c.lineJoin=c.lineCap='round';
 const oval=(x,y,w,h,col)=>{c.beginPath();c.ellipse(x,y,w,h,0,0,T);c.fillStyle=col;c.fill()};
 const curve=(col,l,x,y,...p)=>{c.beginPath();c.moveTo(x,y);for(let j=0;j<p.length;j+=6)c.bezierCurveTo(...p.slice(j,j+6));c.strokeStyle=col;c.lineWidth=l;c.stroke()};
 if(kind==='bone'){
   c.beginPath();c.moveTo(-27,-10);
   c.bezierCurveTo(-35,-39,-72,-19,-51,0);
   c.bezierCurveTo(-72,20,-34,40,-27,10);
   c.bezierCurveTo(-11,9,12,9,27,10);
   c.bezierCurveTo(35,40,72,20,51,0);
   c.bezierCurveTo(72,-19,35,-39,27,-10);
   c.bezierCurveTo(13,-9,-13,-9,-27,-10);
   c.closePath();c.fillStyle='#ffffff';c.fill();c.strokeStyle='#A18A70';c.lineWidth=4.6;c.stroke();
   curve('#EFE6D8',5,-50,10,-50,20,-38,22,-34,13);
   curve('#EFE6D8',5,33,12,37,22,48,21,50,11);
   curve('#F1EADD',3.2,-27,6,-11,5,11,5,27,6)
 }else{
   // Glazed bowl, rolled ivory rim, tiny paw stamp.
   c.beginPath();c.moveTo(-47,-13);c.bezierCurveTo(-49,-4,-57,8,-58,17);
   c.bezierCurveTo(-58,36,58,36,58,17);
   c.bezierCurveTo(57,8,49,-4,47,-13);c.closePath();
   c.fillStyle='#559998';c.fill();c.strokeStyle='#366B6B';c.lineWidth=3;c.stroke();
   curve('#438383',6,-53,16,-48,30,47,30,53,16);
   oval(0,-13,51,16,'#386D6C');oval(0,-14,49,14,'#FFF4D7');oval(0,-14,40,9,'#9C6242');
   oval(0,-12,36,6,'#704535');
   curve('#95CEBE',4,-43,3,-29,8,-25,7,-21,7);
   oval(0,18,8,5.9,'#FFF3D8');for(let i=-1;i<=1;i++)oval(i*8,8+abs(i)*2,3.3,3.5,'#FFF3D8')
 }
 c.restore()
}
const food=a=>a==='meal',bone=a=>['drag','guard','catchBone'].includes(a);
function amount(o,is){
 if(is===food&&o.dinner&&o.action==='beg')return 1;
 const mix=o.previous?clamp(o.mix??1):1;
 return +is(o.action)*mix+(o.previous?+(is(o.previous.action)||is===food&&!!o.previous.dinner)*(1-mix):0)
}
function propLayout(o,r,w){
 const {width,height,angle,gallery=false,aimX,aimY}=o;
 const f=sin(angle),d=cos(angle),side=abs(d),front=max(f,0),back=max(-f,0);
 const chew=amount(o,bone),feed=amount(o,food),props=[];
 // Choose a free position around the pointer even when it touches a window edge.
 function place(kind,x,y,sz,rotation,alpha){
   if(alpha<.001)return;
   const gapX=.525*sz+1,gapY=sz*(kind==='bowl'?.285:.345)+1;
   const safe=(v,n,a)=>clamp(v,min(n,a/2),max(a-n,a/2));
   x=safe(x,gapX,width);y=safe(y,gapY,height);
   if(!gallery&&Number.isFinite(aimX)){
     const gap=o.size*.050+sz*.55;
     if(hypot(x-aimX,y-aimY)<gap){
       let best=-Infinity,X=x,Y=y;
       for(let i=0;i<24;i++){
         const a=i*T/24,v=safe(aimX+gap*1.035*cos(a),gapX,width),u=safe(aimY+gap*1.035*sin(a),gapY,height);
         const score=min(0,hypot(v-aimX,u-aimY)-gap)*200-hypot(v-x,u-y)+.31*hypot(v-r.head.x,u-r.head.y);
         if(score>best){best=score;X=v;Y=u}
       }x=X;y=Y
     }
   }
   props.push({kind,x,y,width:sz,rotation,alpha,behind:kind==='bowl'&&f<-.47})
 }
 if(chew>.001){
   const a=bone(o.action)?o:o.previous,b=a.t*T,sprung=a.action==='drag',caught=a.action==='catchBone';
   const t=a.t,bite=caught?ease((t-.075)/.285):0,fade=caught?1-ease((t-.72)/.235):1;
   const phase=sprung?b:0,bob=sprung?.037*sin(phase*2-.5):caught?0:.016*sin(b);
   let x=r.x-w*(.514*d-.035*f*sin(phase-.7)),y=r.y+w*(.066+.235*f+bob-.18*back);
   if(!gallery){
     x=aimX+w*(.182*d+.028*f*sin(phase));
     y=aimY-w*(.174*f-.035*d+bob*.45)
   }
   const gx=r.mouth.x-.008*w*d,gy=r.mouth.y+.022*w;
   x+=bite*(gx-x);y+=bite*(gy-y);
   const alpha=chew*fade*(1-bite*ease((back-.24)/.31));
   const turn=(1-bite)*(-.43*d+.18*sin(phase+.3))+bite*(.13*sin(b-.5)-.06*d);
   place('bone',x,y,max(12,w*.207)*(.84+.16*alpha),turn,alpha)
 }
 if(feed>.001){
   const x=gallery?r.x-w*(.37*d-.085*front+.217*back*back):aimX+(d<0?-1:1)*.238*w;
   const y=gallery?r.y+w*(.326+.092*f):aimY-.010*w;
   place('bowl',x,y,max(14,w*.258)*(.78+.22*feed),0,feed)
 }
 return props
}


function accent(c,o,box,ballX,ballY,w,alpha){
 let {action,t,angle}=o,{head,target}=box;
 const ink=o.dark?'#FFDF9F':'#D89340';
 c.save();c.lineCap='round';c.lineJoin='round';
 const line=(x,y,x2,y2,sz,col)=>{c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.strokeStyle=col;c.lineWidth=sz;c.stroke()};
 const arc=(x,y,r,a,b,sz,col)=>{c.beginPath();c.arc(x,y,r,a,b);c.lineWidth=sz;c.strokeStyle=col;c.stroke()};
 if(['click','double','right','pounce','paste','tease'].includes(action)){
  const beats=({click:[.38],double:[.27,.67],right:[.38],pounce:[.79],paste:[.58],tease:[.38,.74]})[action];
  for(let beat of beats){
   let u=(t-beat)/min(.42,1-beat);
   if(u>=0&&u<1){
     c.globalAlpha=(1-u)*.9;arc(ballX,ballY,w*(.047+.069*ease(u)),0,T,max(1,w*.0054),ink);
     for(let i=-1;i<=1;i++){
       const a=PI-angle+i*.7,inner=w*(.062+.042*u),outer=inner+w*.023*(1-u);
       line(ballX+inner*cos(a),ballY+inner*sin(a),ballX+outer*cos(a),ballY+outer*sin(a),max(1,w*.008),ink)
     }
   }
  }
 }
 if(action==='dizzy'&&t>.21&&t<.94){
   c.globalAlpha=clamp((t-.21)/.09)*clamp((.94-t)/.12);
   for(let i=0;i<3;i++){
     let a=T*(i/3+t*1.7),x=head.x+.176*w*cos(a),y=head.y-w*.2+w*.039*sin(a),r=w*.024;
     c.beginPath();for(let j=0;j<8;j++){let u=PI*j/4+t,r1=j%2?r*.33:r;c.lineTo(x+cos(u)*r1,y+sin(u)*r1)}c.closePath();c.fillStyle='#F6BA56';c.fill()
   }
 }
 if(action==='sleep'||action==='rest'||action==='curlSleep'){
   c.globalAlpha=action==='rest'?t:.8;
   for(let i=0;i<2;i++){
     let x=head.x+((action==='curlSleep'?-.16:.12)+.066*i)*w,y=head.y-w*((action==='curlSleep'?.261:.208)+.061*i+.012*sin(T*t+i)),s=w*(.025+.007*i);
     c.beginPath();c.moveTo(x,y);c.lineTo(x+s,y-.005*w);c.lineTo(x+.12*s,y+s);c.lineTo(x+s*1.18,y+s*.86);c.strokeStyle=o.dark?'#f9eacf':'#7A706A';c.lineWidth=max(1,w*.0068);c.stroke()
   }
 }
 if(action==='bark'||action==='busy'){
   c.globalAlpha=action==='busy'?1:Math.pow(Math.sin(PI*t),.45);
   let x=head.x-.242*w*cos(angle),y=head.y-.178*w;
   if(action==='busy'){arc(head.x,head.y-w*.319,w*.036,t*T*2,t*T*2+4.7,max(1,w*.011),ink)}
   else for(let j=0;j<3;j++){let a=-PI/2-cos(angle)*.83+(j-1)*.55;line(x+cos(a)*w*.018,y+sin(a)*w*.018,x+cos(a)*w*.054,y+sin(a)*w*.054,max(1,w*.011),ink)}
 }
 c.restore()
}
function drawAt(c,o){
 const {x,y,width,height,angle,breed,action,t,gallery=false,dark=false}=o;
 const chew=amount(o,bone),feed=amount(o,food);
 const w=o.size*(1-(gallery?.14:.028)*chew*abs(cos(angle))-(gallery?.075:.025)*feed);
 const u=w/512,d=cos(angle),f=sin(angle),n=clamp(Math.ceil(w*2*Math.min(2,Math.max(1,o.dpr||1))/24)*24,192,1008);
 const [buf,mask]=board(n);
 buf.setTransform(n/512,0,0,n/512,0,0);buf.clearRect(0,0,512,512);
 const rig=pups.draw(buf,o);
 const [rx,ry]=contactVector(angle,breed);
 const bx=gallery?x+rx*u:o.aimX,by=gallery?y+ry*u:o.aimY;
 // The rig reaches its target by bending its shoulders and neck. Only the
 // real cursor's tracking error should translate the foot plane.
 const weight=clamp(rig.contact),tip=rig.target;
 let posX=x,posY=y;
 if(!gallery){
   posX+=(-rx-226.8*d)*u;posY+=(113.7+85*f-ry)*u;
 }
 const tx=bx-rx*u,ty=by-ry*u;
 posX+=(tx-posX)*weight;posY+=(ty-posY)*weight;
 if(!gallery){
  let mx=min(.436*w,width/2),my=min(.445*w,height/2);
  posX=clamp(posX,mx,width-mx);posY=clamp(posY,my,height-my)
 }
 if(gallery){
    posX+=w*d*(chew*.092+feed*.053);posY-=w*(feed*.04+max(0,f)*chew*.03);
 }else{
    posX+=w*d*(.22*chew+.147*feed);posY-=w*(.17*f*chew+.155*feed);
    const mx=min(.48*w,width/2),my=min(.48*w,height/2);
    posX=clamp(posX,mx,width-mx);posY=clamp(posY,my,height-my)
 }
 const left=posX-w/2,top=posY-w/2;
 const map=p=>({x:left+p.x*u,y:top+p.y*u});
 const result={x:posX,y:posY,scale:w,ground:top+rig.ground*u,mouth:map(rig.mouth),nose:map(rig.nose),head:map(rig.head),target:map(tip),ballX:bx,ballY:by,contact:weight};
 const props=result.props=propLayout(o,result,w);
 function propsAt(behind){
   for(let p of props)if(p.behind===behind){
     if(p.kind==='bowl')glow(c,p.x,p.y+.207*p.width,.74*p.width,'rgba(73,58,46,.17)');
     drawProp(c,p.kind,p.x,p.y,p.width,p.rotation,p.alpha)
   }
 }
 const h=rig.lift/100;
 c.save();
 if(o.shadow!==false)glow(c,posX+6*u,top+(rig.ground-2)*u,w*(.21+.103*abs(d)-.076*h),dark?'rgba(0,0,0,.24)':'rgba(108,80,54,.135)');
 propsAt(true);
 if(!gallery||dark||w<180||o.rim){
   mask.clearRect(0,0,n,n);mask.drawImage(buf.canvas,0,0);
   mask.globalCompositeOperation='source-in';mask.fillStyle=dark?'#fff9ee':'#FFFFFF';mask.fillRect(0,0,n,n);mask.globalCompositeOperation='source-over';
   const px=max(1.05,w*.0125);
   for(let i=0;i<10;i++)c.drawImage(mask.canvas,left+cos(i*T/10)*px,top+sin(i*T/10)*px,w,w)
 }
 c.drawImage(buf.canvas,left,top,w,w);
 propsAt(false);
 accent(c,o,result,bx,by,w,weight);
 c.restore();
 return result
}
const api={drawAt,contactVector,drawProp,propLayout};if(inNode)module.exports=api;else root.PupScene=api;
})(globalThis);
