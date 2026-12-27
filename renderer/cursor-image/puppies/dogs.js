/* 斐墨 · 四犬  /  complete vector puppets, 512 units, foot line 455.
   Public surface: draw(ctx, {breed,action,t,angle,previous?,mix?}) -> landmarks
   No artwork, runtime or filesystem dependencies. */
(function(root){
'use strict';
const {sin,cos,PI,atan2,hypot,min,max,abs,sqrt,pow}=Math, TAU=2*PI;
const sat=x=>max(0,min(1,x)),smooth=x=>(x=sat(x),x*x*(3-2*x)),ramp=(x,a,b)=>smooth((x-a)/(b-a)),pulse=(x,a,b,c)=>ramp(x,a,b)*ramp(x,c,b), mix=(a,b,t)=>a+(b-a)*t;
const angleDiff=(a,b)=>atan2(sin(b-a),cos(b-a));
const breeds={
 tianyuan:{name:'中华田园犬',nick:'阿黄',coat:'#EEB56E',ear:'#B96939',shadow:'#D59753',bib:'#FFF1D8',light:'#F9CD91',paws:'#FFF2DD',head:1,neck:0,earLen:1,tail:1},
 shiba:{name:'柴犬',nick:'栗子',coat:'#ED9146',ear:'#CE6D37',shadow:'#CF6D38',bib:'#FFF3DE',light:'#F9B37C',paws:'#FFF3DE',head:1.055,neck:8,earLen:.82,tail:.78},
 shepherd:{name:'德国牧羊犬',nick:'黑麦',coat:'#403834',ear:'#302A29',shadow:'#2E2927',bib:'#D29458',light:'#F4BF80',paws:'#D59455',head:.98,neck:-9,earLen:1.2,tail:.74},
 collie:{name:'边境牧羊犬',nick:'墨点',coat:'#39393D',ear:'#25252A',shadow:'#25252B',bib:'#FFFAF1',light:'#504E52',paws:'#FFF9EF',head:1.04,neck:0,earLen:.9,tail:1.12}
};
const ink='#120F10',eyes='#090809',pink='#EA7970';
function ellipse(c,k,x,y,w,h,a=0){if(w<.04||h<.04)return;c.beginPath();c.ellipse(x,y,w,h,a,0,TAU);c.fillStyle=k;c.fill()}
function fill(c,k){c.closePath();c.fillStyle=k;c.fill()}
function stroke(c,k,w){c.lineWidth=w;c.lineCap=c.lineJoin='round';c.strokeStyle=k;c.stroke()}
function shape(c,k,x,y,...v){c.beginPath();c.moveTo(x,y);for(let i=0;i<v.length;i+=6)c.bezierCurveTo(...v.slice(i,i+6));fill(c,k)}
function curve(c,k,w,x,y,...v){c.beginPath();c.moveTo(x,y);for(let i=0;i<v.length;i+=6)c.bezierCurveTo(...v.slice(i,i+6));stroke(c,k,w)}
function pose(A,t){
 t=sat(t);const b=TAU*t,s=sin(b),q=cos(b),six=sin(3*b),a=sin(PI*t),E=(x,y)=>ramp(t,x,y),P=(x,y,z)=>pulse(t,x,y,z);
 let p={bunny:0,beg:0,clap:0,plump:0,invite:0,sniff:0,lick:0,brace:0,run:0,dragging:0,stand:1,lift:0,lean:0,reach:0,bow:0,fore:0,back:0,tilt:0,look:0,nod:0,ear:0,flick:0,blink:0,smile:0,tongue:0,wag:0,tail:0,curl:0,sit:0,lie:0,nap:0,tuck:0,roll:0,rollWeight:0,rollSide:0,pawL:0,pawR:0,contact:0,breath:0,spread:0,earLeft:0,yaw:0,chin:0,bodyTwist:0,headRoll:0};
 let drag=A==='drag',run=A==='dash',moving=run||drag||A==='move';
 function push(u){p.brace=u;p.bow=u;p.reach+=13*u;p.fore+=25*u;p.nod+=.30*u;p.contact=u;p.ear-=.17*u;p.tilt-=.055*u}
 function hit(u,side){p.contact=max(p.contact,u);p.reach+=25*u;p.bow+=.62*u;p.fore+=17*u;p.nod+=.21*u;p.ear-=.29*u;p.tilt+=side*.085*u;p.lean+=7*u;if(side>0)p.pawR+=u;else p.pawL+=u}
 function fall(u,side){p.roll=side*1.64*u;p.rollSide=side*16*u;p.rollWeight=u;p.tuck=.84*u;p.blink=u;p.ear-=.22*u;p.lean-=7*u}
 if(moving){p.stand=0;p.run=+run;p.dragging=+drag;
   p.fore=(run?18*cos(b-3.86):6*cos(2*b+.2))+(drag?3:0);
   p.back=(run?16*cos(b-2.67):5.5*cos(2*b-1.1));
   p.spread=run?4-18*cos(b+.07):0;p.lift=run?21*pow(max(0,cos(b-.09)),3):0;p.nod=(run?.069:.027)*sin((run?1:2)*b-.83);
   p.chin=(run?8:3)*sin((run?1:2)*b-(run?2.04:.9));p.tilt=.034*s;
   p.ear=run?-.35+.18*sin(b-1):-.083+.085*sin(2*b-.74);
   p.flick=.045*sin(2*b-1.43);p.wag=(drag?.99:.52)*sin((drag?2:1)*b-1.1);p.tail=(run?-14:drag?20:10)*sin((drag?2:1)*b-1.16)+(run?-25:0);
   p.smile=run?.95:drag?.16:.16;p.tongue=run?.7+.18*sin(b-.5):0;
   if(drag){
     // Two buoyant bounds, with opposite lead paws and a different landing on each side.
     const air=pow(.5-.5*cos(2*b),1.36);
     p.bunny=sin(b-.38);p.lift=27*air;p.fore=13*cos(2*b+.32);p.back=11*cos(2*b-1.66);
     p.spread=2-12*cos(2*b+.95);p.tilt=.085*s;p.bodyTwist=.118*sin(b-.47);
     p.look=-.18*sin(b-.37);p.nod=.068*sin(2*b-1.13);p.chin=5*sin(2*b-.8);
     p.ear=-.18+.22*sin(2*b-1.28);p.flick=.08*sin(2*b-1.96);p.smile=.92;p.tongue=.6+.23*cos(2*b-.75)
   }
 }else switch(A){
 case 'guard':{
   p.bow=.29+.05*s;p.fore=8+5*s;p.pawL=.66+.12*q;p.look=.07*sin(b);p.tilt=.16*sin(b-.7);
   p.earLeft=.25*P(.11,.23,.41);p.blink=P(.55,.59,.63);p.wag=.88*sin(4*b);p.tail=15*sin(4*b-.4);
   p.smile=.66;p.tongue=.47+.12*s;break}
 case 'catchBone':{
   const load=P(0,.12,.32),air=P(.09,.36,.69),land=P(.52,.68,.83);
   p.lift=25*air;p.back=15*load+16*land;p.fore=12*(load+land);
   p.lean=12*air;p.reach=16*air;p.pawL=.83*air;p.pawR=.62*air;
   p.tilt=-.14*a;p.nod=.16*load-.16*air+.26*land;p.ear=-.32*air+.22*land;
   p.smile=.96*P(0,.18,.38)+.66*P(.72,.87,1);p.tongue=.51*P(.73,.86,1);
   p.blink=P(.32,.46,.72);p.wag=.86*sin(2*b);p.tail=12*sin(2*b-.5)*a;break}
 case 'meal':{
   const down=P(.18,.36,.56)+.57*P(.64,.73,.86),up=P(.40,.61,.74);
   p.sit=1;p.breath=3.6*sin(2*b);p.fore=9*down;p.chin=21*down-9*up;p.nod=.46*down-.13*up;
   p.look=.17*sin(b+.12);p.tilt=.13*sin(b-.8);p.bow=.23*down;
   p.earLeft=.33*P(.04,.10,.20);p.blink=max(P(.27,.303,.37),P(.78,.81,.85));
   p.wag=(.58+.29*up)*sin(4*b);p.tail=12*sin(4*b-.6);
   p.lick=P(.48,.555,.63);p.smile=.74*P(.02,.12,.24);p.tongue=p.smile*.76;break}
 case 'beg':{
   const raised=E(.04,.25)*(1-E(.79,.985)),beat=P(.21,.33,.47)+P(.45,.57,.70)+.72*P(.66,.755,.855);
   p.sit=1;p.beg=raised;p.clap=beat;p.fore=-16*raised+14*beat;p.chin=-7*raised+8*beat;
   p.lean=-23*raised;p.reach=-9*raised;p.nod=.24*beat-.15*raised;p.tilt=.07*sin(2*b)*a;
   p.wag=.88*sin(4*b)*a;p.ear=.12*beat;p.flick=.14*sin(4*b)*raised;
   p.blink=max(P(.22,.33,.435),P(.46,.57,.68));p.smile=.86*raised;p.tongue=.55*raised;break}
 case 'invite':{
   const low=E(.02,.21)*(1-E(.82,.99)),bop=low*(.5+.5*sin(3*b-.66));
   p.invite=low;p.bow=.84*low;p.fore=36*low+14*bop;p.back=-26*low-8*bop;
   p.brace=.76*low;p.reach=12*low;p.lean=-10*low;p.nod=.19*low-.13*bop;
   p.pawL=.33*P(.27,.34,.42);p.pawR=.33*P(.52,.61,.70);
   p.tilt=.135*sin(2*b)*low;p.look=.12*s*low;p.wag=.955*sin(8*b)*low;
   p.tail=low*(12+18*sin(8*b-.73));p.flick=.12*sin(3*b)*low;p.smile=.93*low;
   p.tongue=(.74+.22*sin(3*b-.55))*low;p.blink=P(.49,.54,.60);break}
 case 'sniff':{
   const dip=E(0,.24)*(1-E(.69,1)),taps=P(.16,.32,.48)+P(.44,.59,.78);
   p.sniff=dip;p.bow=.83*dip;p.chin=20*dip+11*taps;p.fore=29*dip+6*taps;
   p.reach=9*dip;p.nod=.50*dip+.08*taps;p.look=.27*s*dip;p.earLeft=.23*P(.61,.77,.94);
   p.wag=.52*sin(2*b)*a;p.blink=P(.54,.61,.68);p.tilt=.075*s*dip;break}
 case 'curlSleep':{
   p.plump=1;p.lie=1;p.nap=1;p.blink=1;p.breath=4.5*s;p.chin=1.9*s;
   p.flick=.18*P(.38,.42,.49);p.earLeft=-.19*P(.36,.43,.52);
   p.tail=5*P(.61,.66,.79);p.wag=.07*sin(2*b);break}
 case 'hover':p.breath=3.5*s;p.blink=max(P(.19,.219,.245),P(.772,.803,.839));p.earLeft=.23*P(.36,.42,.55);p.flick=.07*sin(2*b);p.wag=.43*sin(b*2)+.18*s;p.tail=5*s;p.tilt=.068*P(.51,.63,.94);p.nod=.027*s;p.chin=1.8*s;break;
 case 'click':case 'right':{
   let side=A==='click'?-1:1,anticipate=P(0,.135,.32),h=P(.115,.38,.83),rec=P(.56,.79,1);
   hit(h,side);p.lean-=17*anticipate;p.reach-=10*anticipate+3*rec;p.fore+=8*anticipate-5*rec;p.back-=6*h;p.chin-=7*anticipate;p.flick=.18*sin(2*b)*a;p.blink=.83*P(.3,.39,.51);p.wag=s*.75;p.tail=11*a;
   if(side>0){p.look=.18*s;p.tilt+=.14*P(.38,.64,1)} break}
 case 'double':hit(P(.02,.27,.5),-1);hit(P(.415,.67,.966),1);p.lift=9*P(.24,.45,.65);p.wag=.95*sin(b*2);p.ear+=.09*sin(b*2);p.blink=.93*P(.605,.674,.77);break;
 case 'hold':case 'braced':{let u=A==='hold'?smooth(t):1;push(u);p.wag=.92*sin(2*b)*u;p.breath=2*s*u;p.tail=9*s*u;p.back-=3*u;p.blink=P(.61,.67,.71);break}
 case 'drop':push(1-E(0,.52));p.fore+=11*P(.14,.33,.5);p.lift+=9*P(.32,.57,.86);p.tail=-10*s;p.wag=.96*s;p.ear+=.25*sin(b*2)*a;p.smile=.9*a;p.tongue=P(.21,.57,.94);break;
 case 'delete':case 'pounce':{
   let j=sat((t-.18)/.63),air=4*j*(1-j),load=P(0,.17,.3)+.87*P(.705,.833,1);
   p.lift=(A==='delete'?73:54)*air;p.fore+=23*load;p.back+=29*load;p.tuck=air;p.tilt=.106*s;p.nod=.155*-sin(b)*a;p.chin=10*load;p.wag=.81*s;p.ear=-.29*air+.24*P(.65,.81,1);p.smile=air;p.tongue=.79*air;p.tail=-24*s;p.blink=load;p.spread=-9*air;
   if(A==='pounce'){p.pawL=p.pawR=air;p.reach=12*air;p.contact=P(.6,.79,1);p.nod+=.22*p.contact;p.bow+=p.contact*.5}break}
 case 'wheelUp':case 'wheelDown':{
   let side=A==='wheelUp'?-1:1,u=E(.065,.935),fold=P(0,.23,.51)+P(.55,.805,1);
   p.roll=side*TAU*u;p.rollSide=side*23*sin(TAU*u);p.rollWeight=sin(PI*u);p.tuck=E(0,.24)*E(1,.76);p.ear=-.4*fold;p.fore=24*fold;p.back=17*fold;p.wag=-side*.66*a;p.tail=-16*fold;p.blink=E(.08,.235)*(1-E(.72,.9));p.headRoll=side*.25*sin(TAU*u);break}
 case 'turn':p.look=.64*a;p.bodyTwist=.19*sin(b);p.earLeft=.28*a;p.wag=-.93*a;p.tilt=-.11*a;p.pawL=.53*a;p.lift=5*a;break;
 case 'undo':p.look=1.15*P(0,.37,1);p.bodyTwist=.20*a;p.lean=-14*a;p.earLeft=-.34*a;p.tilt=.12*s;p.wag=-a;p.pawR=.7*a;p.nod=-.12*a;break;
 case 'copy':p.earLeft=.28*a;p.pawL=.43*a;p.tilt=.27*a;p.look=.15*s;p.nod=-.12*a;p.wag=.68*s;p.reach=7*P(.2,.55,.82);p.blink=P(.48,.57,.65);break;
 case 'paste':p.contact=P(.17,.58,.91);p.bow=.91*p.contact;p.fore=22*p.contact;p.nod=.32*p.contact;p.reach=15*p.contact;p.pawR=.72*a;p.wag=.97*s;p.smile=.9*P(.05,.25,.71);p.tongue=.7*P(.15,.38,.62);p.ear=.22*s;break;
 case 'tease':p.bow=.91*a;p.fore=32*a;p.back=-7*a;p.wag=sin(3*b)*a;p.pawL=.84*P(.13,.34,.62);p.pawR=.84*P(.48,.71,.94);p.look=.18*s;p.tilt=.14*s;p.nod=.26*a;p.contact=max(P(.14,.38,.54),P(.54,.74,.96));p.reach=16*p.contact;p.smile=.8*a;break;
 case 'sit':p.sit=1;p.breath=3*s;p.blink=P(.28,.315,.36);p.wag=.59*sin(2*b);p.headRoll=.13*P(.44,.72,.97);p.earLeft=.23*P(.16,.21,.38);p.tongue=.64*P(.34,.5,.89);p.smile=.73*P(.28,.48,.95);break;
 case 'lie':p.lie=1;p.wag=.3*sin(2*b);p.blink=P(.13,.27,.41);p.nod=.045*s;p.breath=3*s;p.chin=2*s;break;
 case 'rest':case 'sleep':p.lie=1;p.nap=1;p.blink=1;p.flick=.12*P(.37,.4,.49);p.wag=.10*s;p.breath=3.6*s;p.chin=1.3*s;break;
 case 'wake':p.lie=1-E(.18,.90);p.nap=1-E(0,.42);p.blink=1-E(.09,.37)+P(.41,.52,.65);p.back=-26*P(.12,.46,.86);p.nod=-.24*a;p.earLeft=.34*a;p.wag=sin(2*b)*a;p.smile=P(.16,.50,.72);p.tongue=p.smile;p.fore=8*a;break;
 case 'shake':p.look=.55*six*a;p.tilt=.26*sin(3*b-.88)*a;p.earLeft=.31*six*a;p.flick=-.42*six*a;p.blink=.93*a;p.wag=sin(b*2)*a;p.fore=12*a;p.bodyTwist=.12*sin(3*b-.8)*a;break;
 case 'bark':{let h=P(.04,.23,.44)+P(.39,.62,.87);p.smile=h;p.tongue=.8*h;p.nod=-.39*h;p.fore=-11*h;p.ear=.22*h;p.pawR=.65*h;p.wag=.83*sin(2*b);p.blink=.8*h;break}
 case 'busy':p.sit=1;p.blink=P(.31,.354,.403);p.look=.33*s;p.headRoll=.20*sin(b-.33);p.earLeft=.24*q;p.wag=-.56*s;p.pawR=.5*P(.35,.51,.75);break;
 case 'fall':fall(smooth(t),1);break;
 case 'dizzy':{let v=E(.17,.39)*(1-E(.65,.93));fall(v,1);p.look=.55*sin(3*b)*(1-v)*a;p.chin=8*sin(b*2);p.tilt=.31*sin(2*b)*a;p.earLeft=-.4*a;p.wag=.58*s;p.blink=max(v,P(.82,.89,1));break}
 }
 p.legs=[];
 for(let i=0;i<4;i++){
   const fore=i%2,side=i<2?-1:1;
   let ph=(t-(run?[.211,.47,.295,.545]:[.207,.5,.707,0])[i]+1)%1,duty=run?.29:drag?.655:.584,span=run?388:drag?272:183;
   const u=sat((ph-duty)/(1-duty)),arc=pow(max(0,sin(PI*u)),1.65),swing=sin(TAU*u);
   let along=(duty*.5-ph)*span,lift=0,bend=0;
   if(ph>=duty){along=span*(duty*(smooth(u)-.5)-(1-duty)*u*(1-u)*(1-2*u));lift=arc*(run?43:drag?26:34);bend=arc*(run?31:18);along+=run?(fore?27:-27)*pulse(u,fore?.5:0,fore?.81:.22,fore?1:.48):-9*swing*arc}
   if(!moving){along=lift=bend=0}else if(drag){
     const g=((2*t+(fore?.08:.44)+side*.041)%1),swing=max(0,sin(PI*sat((g-.42)/.58)));
     const lead=side*sin(b+.2),open=cos(TAU*g-.83);
     along=31*open+(fore?18:9)*lead+(fore?7:-6);
     lift=pow(swing,1.52)*(fore?38:33)+max(0,-lead)*7;bend=22*swing
   }
   let paw=fore?(side<0?p.pawL:p.pawR):0;
   along+=(fore?86:31)*p.lie+(fore?35:17)*p.sit+(fore?58:0)*paw+(fore?-13:16)*p.tuck;
   lift+=paw*43+(fore?40:31)*p.tuck;bend+=22*paw+18*p.tuck+12*p.lie;
   p.legs.push({along,lift,bend})
 }
 return p;
}
function interpolate(prev,p,w){for(let k of Object.keys(p))if(k==='legs'){for(let i=0;i<4;i++)interpolate(prev[k][i],p[k][i],w)}else if(k==='roll')p[k]=prev[k]+w*angleDiff(prev[k],p[k]);else p[k]=mix(prev[k],p[k],w);return p}


// One smooth signed-distance field for the head, back, belly, shoulders, legs
// and planted toes. March its zero contour, including the gaps between legs.
// This avoids both limb seams and the convex "skirt" of a radial hull.
const grid=97,step=6,lo=-32,N=grid*grid,field=new Float32Array(N),
 adj1=new Int32Array(N*2),adj2=new Int32Array(N*2),xx=new Float32Array(N*2),yy=new Float32Array(N*2),pool=new Int32Array(N*2);
function merge(i,v,k){
 const old=field[i],h=max(0,k-abs(old-v));field[i]=min(old,v)-h*h/(4*k);
}
function oval(x,y,rx,ry,k){
 const w=1/(rx*rx),h=1/(ry*ry),s=min(rx,ry)*.5;
 const a=max(1,Math.floor((x-lo-rx-k*1.55)/step)),b=min(grid-2,Math.ceil((x-lo+rx+k*1.55)/step));
 for(let r=max(1,Math.floor((y-lo-ry-k*1.55)/step)),end=min(grid-2,(y-lo+ry+k*1.55)/step);r<=end;r++){
   let v=lo+r*step-y,q=v*v*h-1,idx=r*grid+a;
   for(let j=a;j<=b;j++,idx++){let u=lo+j*step-x;merge(idx,(u*u*w+q)*s,k)}
 }
}
function link(A,B,ra,rb,k){
 const dx=B.x-A.x,dy=B.y-A.y,len=max(.001,dx*dx+dy*dy),gap=max(ra,rb)+k+4;
 const a=max(1,Math.floor((min(A.x,B.x)-lo-gap)/step)),b=min(grid-2,Math.ceil((max(A.x,B.x)-lo+gap)/step));
 for(let r=max(1,Math.floor((min(A.y,B.y)-lo-gap)/step)),end=min(grid-2,(max(A.y,B.y)-lo+gap)/step);r<=end;r++){
   let y=lo+r*step-A.y,idx=r*grid+a;
   for(let j=a;j<=b;j++,idx++){
     let x=lo+j*step-A.x,t=sat((x*dx+y*dy)/len),X=x-t*dx,Y=y-t*dy;
     merge(idx,sqrt(X*X+Y*Y)-mix(ra,rb,t),k)
   }
 }
}
function limbs(leg){
 const {r,b,v,ankle,toe,fore,scale}=leg,S=scale;
 // The wrist stays broad right down to the squat metacarpal pad.
 // A loaded paw flattens against the ground, a free one curls in.
 const s=leg.support;
 link(r,b,(fore?46:49)*S,(fore?34.7:35.6)*S,leg.fillet*S);
 link(b,ankle,(fore?34.7:35.6)*S,30.6*S,5*S);
 link(ankle,v,30.6*S,28.9*S,3.6*S);
 oval(toe.x,toe.y,(28.7+1.3*s)*S,(24-2.8*s)*S,9*S);
}
function join(a,b){
 if(adj1[a]===-1)adj1[a]=b;else adj2[a]=b;
 if(adj1[b]===-1)adj1[b]=a;else adj2[b]=a;
}
function surface(c,color){
 adj1.fill(-1);let count=0;
 // A crossing has the same index whether entered from either grid cell.
 for(let r=1;r<grid-1;r++)for(let j=1;j<grid-1;j++){
   const i=r*grid+j,q=field[i],A=q<0,B=field[i+1]<0,C=field[i+grid+1]<0,D=field[i+grid]<0;
   if(A===B&&A===C&&A===D)continue;
   const top=i*2,left=top+1,right=top+3,bot=top+2*grid;
   if(A!==B){xx[top]=lo+(j+q/(q-field[i+1]))*step;yy[top]=lo+r*step;pool[count++]=top}
   if(A!==D){xx[left]=lo+j*step;yy[left]=lo+(r+q/(q-field[i+grid]))*step;pool[count++]=left}
   if(A!==B){
     if(B!==C&&C!==D){
       if((q+field[i+1]+field[i+grid]+field[i+grid+1]<0)===A){join(top,right);join(bot,left)}
       else{join(top,left);join(bot,right)}
     }else join(top,B!==C?right:C!==D?bot:left)
   }else if(B!==C)join(right,C!==D?bot:left);else join(bot,left)
 }
 c.beginPath();
 for(let j=0;j<count;j++){
   const start=pool[j];if(adj1[start]<0)continue;
   let a=start,b=adj1[start];
   c.moveTo((xx[a]+xx[b])/2,(yy[a]+yy[b])/2);
   for(let i=0;i<count;i++){
     if(b<0||adj1[b]<0)break;
     const z=adj1[b]===a?adj2[b]:adj1[b];adj1[b]=-1;
     c.quadraticCurveTo(xx[b],yy[b],(xx[b]+xx[z])/2,(yy[b]+yy[z])/2);
     a=b;b=z;if(a===start)break
   }
   c.closePath()
 }
 c.fillStyle=color;c.fill('evenodd')
}
function skin(c,color,forms,front){
 field.fill(1e4);
 for(let form of forms)oval(...form);
 for(let leg of front)limbs(leg);
 surface(c,color)
}
// A continuous variable-width brush follows the motion of each paw or tail.
function brush(c,col,A,B,C,D,w0,w1,bulge=0,tip=null,offset=.75){
 const N=15,pts=[];
 for(let i=0;i<=N;i++){
   let t=i/N,r=1-t,a=r*r*r,b=3*r*r*t,g=3*r*t*t,h=t*t*t;
   let x=A.x*a+B.x*b+C.x*g+D.x*h,y=A.y*a+B.y*b+C.y*g+D.y*h,w=mix(w0,w1,smooth(t))+bulge*sin(PI*t);pts.push({x,y,w})
 }
 function coat(start,color){
   let L=[],R=[],prev=0;
   for(let i=start;i<=N;i++){
     const p=pts[i],q=pts[min(N,i+1)],v=pts[max(0,i-1)],dx=q.x-v.x,dy=q.y-v.y,l=hypot(dx,dy);
     const angle=l>.1?atan2(dy,dx):prev;prev=angle;
     const x=sin(angle)*p.w,y=-cos(angle)*p.w;L.push([p.x+x,p.y+y]);R.unshift([p.x-x,p.y-y])
   }
   c.beginPath();for(let a of L.concat(R))c.lineTo(...a);fill(c,color);
   for(let i=start;i<=N;i++){
     const p=pts[i];
     if(i===start||i===N||hypot(p.x-pts[i-1].x,p.y-pts[i-1].y)<.45*p.w)ellipse(c,color,p.x,p.y,p.w,p.w)
   }
 }
 coat(0,col);if(tip)coat(Math.round(N*offset),tip)
}
// Calibrate the ball once in each heading. The contact point is a shoulder
// target, not a translation of the whole animal. A planted foot must not skate.
const aims=new Map();
function contactVector(angle,breed){
 const key=breed+'@'+angle;
 if(aims.has(key))return aims.get(key);
 const a=paint(null,{breed,angle,action:'click',t:.38},false),
       b=paint(null,{breed,angle,action:'right',t:.38},false),
       hold=paint(null,{breed,angle,action:'braced',t:0},false);
 const out=a.map((v,j)=>.3*(v+b[j])+.4*hold[j]);
 if(aims.size>768)aims.clear();
 aims.set(key,out);return out
}
function paint(c,o,faceOnly){
 const breed=o.breed||'tianyuan',k=breeds[breed],sh=breed==='shiba',gs=breed==='shepherd',bc=breed==='collie',cn=breed==='tianyuan',dark=bc||gs;
 const act=o.action||'hover',t=o.t||0;
 let p=pose(act,t),a=o.angle??PI/2;
 if(o.previous&&o.mix<1)interpolate(pose(o.previous.action,o.previous.t),p,sat(o.mix));
 const roll=p.roll,co=cos(roll),si=sin(roll),curl=p.rollWeight,flop=act==='fall'||act==='dizzy';
 a+=p.bodyTwist;
 const d=cos(a),f=sin(a),sd=abs(d),df=max(f,0),away=max(-f,0);
 const Y=a+p.look+.14*d*sd+.44*p.nap*d+p.plump*(.61*d-.19*f);
 const F=sin(Y),D=cos(Y),absD=abs(D),absF=abs(F),toward=max(0,F),vis=ramp(F,-.41,-.145),sight=ramp(F,-.48,-.18);
 const scale=faceOnly?1.51:.907,ax=256,ay=faceOnly?265:455;
 if(c){c.save();c.translate(ax,ay);c.scale(scale,scale);c.translate(-256,-(faceOnly?224:455))}
 function screen(pt){return {x:ax+(pt.x-256)*scale,y:ay+(pt.y-(faceOnly?224:455))*scale}}
 const going=1-p.stand;
 // Front toes stay planted while the rib cage settles over the supporting paw.
 const weight=sin(2*PI*t-.14)*(going*(1-.67*p.run-.5*p.dragging))+.9*(p.pawL-p.pawR);
 const lateral=weight*f;

 const base=425-p.lift,origin=256+curl*9*sd+p.bunny*(23*f+6*d),shadowPlane=base-11;
 const forward=60+p.lean+p.spread*.6-18*p.sit-17*p.nap;
 const aft=-75+p.lean-p.spread*.7+13*p.sit+5*p.nap;
 const centerHeight=136+8*f*f*(1-p.lie)-59*p.lie-9*p.sit,load=10*p.bow;
 const tuck=1-.51*curl;
 const proj=(z,l,h)=>({x:origin-z*d*tuck+l*f,y:base+.322*f*z+.244*d*l-h,depth:z*f+l*d});
 let hip=proj(aft,0,centerHeight-p.back*.82-46*p.sit+5+6*p.bow);
 let chest=proj(forward,0,centerHeight-p.fore-load-p.breath+10+27*p.sit);
 let R=proj(79+p.lean+19*p.sit*-1+9*p.lie-17*p.nap+p.reach*.8+p.spread*.3,0,
         211+6*f*f*(1-p.lie)-106*p.lie-11*p.nap+21*p.sit-39*p.bow-.9*p.fore-p.chin-p.breath+(gs?8:0)-away*14*(p.lift/73));
 chest.x+=9.8*lateral;hip.x-=5.7*lateral;R.x+=8.1*lateral-D*(11+p.reach*.17);R.y+=F*5+7*p.lift/77+6*p.nap;
 // A sleeping pup curves its spine around the forepaws. It is viewed
 // from the same ground plane as all standing and running poses.
 const nest=p.plump,sideCos=cos(a-.73),sideSin=sin(a-.73);
 if(nest){
   hip.x=mix(hip.x,256+62*sideCos,nest);hip.y=mix(hip.y,322-24*sideSin-1.05*p.breath,nest);
   chest.x=mix(chest.x,256-23*sideCos-28*sideSin,nest);chest.y=mix(chest.y,333+8*sideSin-p.breath,nest);
   R.x=mix(R.x,256-79*sideCos,nest);R.y=mix(R.y,339+24*sideSin-.44*p.breath,nest)
 }
 hip.x+=p.invite*12*f*sin(8*TAU*t-.6);
 const bx=256+tuck*4*d,by=base-119-(gs?9:0);
 // Bunch into a rolling loaf. Body, ears and feet pivot together. A second
 // local rotation makes the head arrive before the rump and spring back last.
 const turn=roll+p.headRoll*.27,cs=cos(turn),sn=sin(turn);
 let centerX=256+p.rollSide,centerY=by+12*curl-13*curl*abs(si);
 function curlPt(v,x,y,w=curl){
   let X=mix(v.x,x,w),Y=mix(v.y,y,w);
   return {x:centerX+(X-bx)*cs-(Y-by)*sn,y:centerY+(X-bx)*sn+(Y-by)*cs,depth:v.depth}
 }
 let head=curlPt(R,bx-19*d,by+7),A=curlPt(chest,bx+9*d,by-4),B=curlPt(hip,bx+44*d,by-6);
 let hX=head.x,hY=head.y;
 const tilt=turn+p.tilt+p.headRoll*.62-p.nod*D+.055*sin(a*2)-.20*nest*sideCos;
 const ht=cos(tilt),st=sin(tilt),z=(faceOnly?1:.957)*(1-.145*curl-.116*nest)*(sh?1.045:bc?1.029:gs?.983:1);
 function mapHead(x,y){return {x:hX+z*(ht*x-st*y),y:hY+z*(st*x+ht*y)}}
 function local(){c.translate(hX,hY);c.rotate(tilt);c.scale(z,z)}
 const skull=gs?107:sh?116:bc?116:112,W=skull-12*absD*absD,H=gs?104:sh?94:98;
 const ex=-D*(65+6*absD),ey=16+3*toward-3*absD-18*max(0,-F);
 const nx=-D*(gs?115:sh?100:105),ny=ey+(gs?36:24)+toward*6+p.bow*6-5*absD+11*p.sniff;
 const angle=o.angle??PI/2,d0=cos(angle),f0=sin(angle),rear=ramp(-f0,.30,.61);
 function aim(){
   const tip=mapHead(nx,ny);
   return {x:mix(tip.x,hX-119*d0/scale,rear),y:mix(tip.y,hY+119*f0/scale,rear)}
 }
 if(!c||(!faceOnly&&p.contact>0)){
   const L=hypot(-d0,.36+.87*f0)||1,T=screen(aim());
   const current=[T.x-256-d0*36/L,T.y-256+(.36+.87*f0)*36/L];
   if(!c)return current;
   const goal=contactVector(angle,breed),w=p.contact*p.contact/scale;
   const dx=(goal[0]-current[0])*w,dy=(goal[1]-current[1])*w;
   hX+=dx;hY+=dy;head.x=hX;head.y=hY;
   A.x+=dx*.42;A.y+=dy*.44;
 }
 const nose=mapHead(nx,ny),jaw=mapHead(nx*.81,ny+14),forehead=mapHead(0,-9),chin=mapHead(-D*8,29);
 const mcolor=gs?'#2C2827':k.bib;
 function ear(e,upper){
   // e = dog's left/right. No sheet mirroring when the face crosses centre.
   let sx=e*F,x=sx*(gs?66:76)+D*28+e*D*D*21,y=-49+16*e*D+6*absD;
   const isNear=e*D>0,flip=sx>=0?1:-1;
   let focus=gs||sh,fold=cn&&e===1,bend=bc||fold;
   if(upper&&!(isNear&&(bend||sh||gs||cn)))return;
   let sweep=(.19+.17*nest+p.flick+(e<0?p.earLeft:0))*sx+.10*D-p.ear*D*.83;
   let axis=e*F+.38*D;
   c.save();local();c.translate(x,y);c.rotate(sweep);
   c.scale((axis<0?-1:1)*(1-.14*absD),1-.31*curl);
   if(upper)c.globalAlpha*=ramp(e*D,.18,.485);
   if(bc){
     // Soft folded black ears with a pointed tip near the cheek.
     shape(c,k.ear,-49,7,-48,-15,-25,-59,3,-64,22,-66,54,-25,58,12,60,40,51,61,37,60,20,59,11,31,-49,7)
   }else if(fold){
     shape(c,k.ear,-50,19,-54,-18,-30,-54,-9,-55,8,-58,47,-38,60,-8,75,28,53,57,39,59,21,64,1,35,-50,19)
   }else{
     let len=gs?112:sh?85:91;
     shape(c,isNear?k.coat:k.shadow,-57,17,-40,-20,-9,-len+1,16,-len,34,-len-1,41,-len+12,43,-len+44,46,9,34,33,11,51,-2,54,-38,47,-57,17);
     if(F>-.32){
       c.globalAlpha*=ramp(F,-.32,.22);
       shape(c,gs?'#94634F':sh?'#CA663A':'#D98B51',-15,-24,-5,-42,9,-len+19,18,-len+19,28,-len+19,30,-28,21,-7,8,-9,-5,-14,-15,-24)
     }
   }
   c.restore()
 }
 function tail(){
   let v=p.wag,n=(bc?1.15:gs?.87:1)*v,lean=p.lie,high=p.tail;
   function at(b,u,z){return curlPt(proj(aft-b,u,centerHeight+z-23*p.sit-p.back*.75),bx+d*43+u*.14,by+10)}
   const root=at(26,0,21),vis=ramp(curl,.97,.45)*(1-nest);
   if(vis<.002)return;
   c.save();c.globalAlpha*=vis;
   if(sh){
     let sign=Math.tanh((d+.13*f*n+.31*f)*3.2);
     c.translate(root.x+df*n*p.invite*73,root.y-15*df*p.invite);c.rotate(turn+.29*n+.125*high/14+.28*n*p.invite);
     c.scale((sign<0?-1:1)*(.15+.85*abs(sign))*(.60+.40*sd)*(1-.47*curl),1-.37*lean-.4*curl);
     c.translate(17*n+f*17,33*df+23*lean);
     curve(c,f<-.55?'#DC7638':k.coat,53,0,5,69,6,89,-68,47,-94,6,-120,-42,-72,-15,-43,-3,-29,19,-36,20,-52);
     curve(c,'#FFF0CF',25,13,-20,51,-30,51,-71,25,-75,5,-80,-11,-62,0,-53);
   }else{
     const long=bc||gs,up=cn?1:.42;
     const hindView=ramp(-f,.36,.94);
     const S=at(77,15*n+hindView*26,7-lean*48+13*p.run),M=at(130,34*n+hindView*53+6,mix(long?-29:87,31,p.run)+high*.63+26*n-45*lean);
     const end=at(mix(long?125-12*p.dragging:80,147,p.run)-lean*114,46+(65-14*p.dragging+32*df*p.invite)*n+47*hindView-lean*24,mix(long?77:143,62,p.run)-67*lean+high*.97+34*n-46*df-46*hindView);
     brush(c,f<-.32?k.shadow:k.coat,root,S,M,end,long?27:19,cn?13:gs?12:15,long?9:3,bc||cn?k.bib:null,.8)
   }
   c.restore()
 }
 const feet=p.legs.map((leg,i)=>{
   const fore=i%2!==0,e=i<2?-1:1,offset=fore?forward:aft;
   let paw=fore?(e<0?p.pawL:p.pawR):0;
   // Weight shifts over the stance foot. The opposite wrist sweeps
   // inward on recovery, leaving a soft arch under the chest.
   const swing=sat(leg.lift/35),support=1-swing;
   const build=1+(sh||bc?.135:gs?.046:.102);
   const lane=(fore?43:44)*build-2*swing+3*p.lie+fore*p.invite*16,band=46*build;
   const setDown=fore?weight*e:-weight*e;
   const root=proj(offset,e*band,centerHeight-8-(fore?p.fore:p.back)*.57-(fore?load:0));
   const brace=p.brace;
   const reach=fore?(10+116*brace+14*paw-23*p.lie):-9;
   const along=leg.along*mix(1,1/scale,going)+p.stand*e*d*(fore?-4:5)*(1-p.lie)+reach-p.spread*(fore?.5:-.56);
   const foot=proj(offset+along-p.lean*p.stand,lane*e,28.8*build+leg.lift*.99+2*p.lie);
   root.x+=lateral*(fore?9:-4);
   const K=proj(offset+along*(.42+.12*brace*fore)+(fore?-1:1)*(4+leg.bend*.94),e*(lane+1),(centerHeight+leg.lift)*.52-4-4*p.lie-3*setDown-21*brace*fore);
   K.x+=lateral*(fore?4:-2);
   const r=curlPt(root,bx+(fore?-1:1)*d*29+e*33,by+30),
         b=curlPt(K,bx+(fore?-1:1)*d*42+e*49,by+54),
         v=curlPt(foot,bx+(fore?-1:1)*d*47+e*49,by+(fore?84:66));
   if(nest){
     for(let point of [r,b,v]){
       const end=point===v,arm=point===b;
       const x=256+(fore?-62:52)*sideCos+e*(end?35:24)*sideSin;
       point.x=mix(point.x,x,nest);
       point.y=mix(point.y,(end?388:arm?361:321)+(fore?12:-14)*sideSin+e*5*sideCos,nest)
     }
   }
   if(p.beg&&!fore){
     // Sit into the haunches. The two hind feet roll out as the wrists lift.
     const w=p.beg;
     const contact=proj(-16,e*62,27);
     v.x=mix(v.x,contact.x,w);v.y=mix(v.y,contact.y+21*df,w);
     b.x=mix(b.x,contact.x+15*d,w);b.y=mix(b.y,contact.y-22+9*df,w)
   }
   if(p.beg&&fore){
     const w=p.beg;
     // Elbows stay at the ribs while the wrists rise together.
     const elbow=proj(48,56*e,82-8*p.clap);
     const palm=proj(106+18*p.clap,31*e,144-40*p.clap+e*1.4);
     for(const [point,goal] of [[b,elbow],[v,palm]]){
        point.x=mix(point.x,goal.x,w);point.y=mix(point.y,goal.y,w)
     }
   }
   const runway=fore?1.0:.85;
   const ankle={x:mix(v.x,b.x,.37)+3.5*d*co,y:mix(v.y,b.y,.33)+2*si};
   const toe={x:v.x-((6+8*support)*d*co-1.1*e*f)*runway,y:v.y+si*5+6-5*swing};
   // Near shoulder and thigh share the body's outer contour even at 45°.
   const facing=(fore?f:-f),behind=e*d+.61*facing;
   const shade=ramp(behind,0,-.74);
   return {r,b,v,ankle,toe,e,fore,paw,support,dep:root.depth,far:behind<0,fillet:5+29*ramp(behind,0,.28),shade,scale:build*(1-.24*curl+.026*setDown*support)}
 }).sort((a,b)=>a.dep-b.dep);
 let fr=feet.filter(q=>!q.far);
 if(!faceOnly){
   if(f>-.13)tail();
   for(let q of feet)if(q.far){
     field.fill(1e4);limbs(q);surface(c,k.coat);c.save();c.globalAlpha*=.78*q.shade;c.fillStyle=k.shadow;c.fill("evenodd");c.restore()
   }
 }
 ear(-1,false);ear(1,false);
 const rr=sh?93:bc?93:gs?87:91;
 let forms=[[forehead.x,forehead.y,W*.98*z,H*.95*z,24],[chin.x,chin.y,W*1.034*z,H*.734*z,32]];
 if(!faceOnly){
  forms.push([A.x,A.y,rr+4,(83-17*p.lie),46],[B.x,B.y,rr+2+18*nest,86-15*p.lie+34*nest,52],
    [mix(A.x,B.x,.48),mix(A.y,B.y,.48),84,82-15*p.lie,34]);
 }
 if(!faceOnly&&p.beg>.001){
    const front=proj(-19,0,65);
    forms.push([mix(B.x,front.x,p.beg),mix(B.y,front.y,p.beg),105*p.beg,65*p.beg,20*p.beg])
 }
 if(vis>.02)forms.push([jaw.x,jaw.y,(40+5*absD)*z*vis,(35+4*absD)*z*vis,26]);
 skin(c,k.coat,forms,faceOnly?[]:fr);
 c.save();c.clip('evenodd');
 // Muzzle and cheek colour are printed into the same skin as the belly.
 c.save();local();c.globalAlpha*=vis;
 if(bc){
   c.save();c.translate(ex-2*D,0);c.scale(.49+.51*toward,1);
   shape(c,k.bib,-19,-106,-32,-86,-8,-48,-12,-12,-14,38,-43,39,-59,61,-66,88,-45,101,0,116,40,104,65,85,51,57,20,31,11,11,14,-30,17,-62,35,-85,16,-105,5,-110,-10,-111,-19,-106);
   c.restore()
 }
 if(gs){
   for(let e of [-1,1]){
     c.save();c.translate(ex,ey);c.scale(e,1);
     const n=ramp(e*D,-.87,-.29);c.globalAlpha*=n;
     shape(c,k.bib,23,43,34,23,64,11,94,23,94,50,75,68,50,73,28,82,13,58,23,43);c.restore()
   }
 }
 if(sh){
   c.save();c.translate(ex,ey);
   c.scale(D>0?1:-1,1);
   shape(c,k.bib,-125,12,-101,4,-93,45,-51,36,-27,31,-26,14,0,14,24,13,30,37,56,36,86,37,102,13,111,22,120,43,66,83,2,86,-66,89,-135,55,-125,12);c.restore()
 }
 c.save();c.translate(nx,ny);c.scale(1,1-.23*p.bow);
 const mw=cn?49:gs?50:bc?53:55;
 c.scale(D>=0?1:-1,1);
 shape(c,mcolor,-mw,13,-mw,-14,-20,-22,0,-21,26,-23,mw*.81+14*absD,-12,mw,11,mw+7,40,26,54,0,54,-36,54,-mw-8,37,-mw,13);
 c.restore();
 c.restore();c.restore();
 if(!faceOnly){
  if(co<-.5 && curl>.5){
    for(let q of fr){
       let spot=-co-.5;ellipse(c,gs?k.bib:dark?'#DFA486':'#D98864',q.toe.x,q.toe.y,8*spot*2,6*spot*2,turn)
    }
  }
  if(f<=-.13)tail()
  if(nest>.001){
    // Tip lands between the chin and toes, with a delayed breathing beat.
    const dir=sideCos,wind=sideSin;
    const baseX=256+dir*102+wind*23;
    c.save();c.globalAlpha*=nest;
    const baseY=323-12*wind-p.breath;
    const endX=256-dir*72+wind*31;
    brush(c,k.shadow,{x:baseX,y:baseY},{x:256+dir*180+wind*64,y:419-15*wind},
       {x:256+dir*63+wind*75,y:449+4*p.wag},{x:endX,y:404+17*wind-p.tail},
       31,sh?21:bc?19:16,6,gs?k.bib:bc||cn?k.bib:'#FFF0CF',.76);
    c.restore()
  }
  if(p.beg>.05&&f>-.8){
    // Shallow shading on the wrist makes the raised forepaws read on the chest.
    for(const q of feet)if(q.fore){
       const {v,b,e}=q,n=p.beg*ramp(f,-.76,-.11)*(q.far?.65:1);
       const u=v.x,y=v.y;
       c.save();c.globalAlpha*=n*sat((p.beg-.13)/.56);
       const dx=b.x-u,dy=b.y-y;
       const s=q.scale;
       curve(c,k.shadow,64*s,b.x,b.y,b.x,b.y-1,u+.18*dx,y+.1*dy,u,y+1);
       curve(c,k.coat,56*s,b.x,b.y-2,b.x,b.y-1,u+.18*dx,y+.1*dy,u,y-2);
       c.translate(u,y-3);c.rotate(-.17*e+.18*D);c.scale(s,s);
       const pad=gs||bc?'#E9A78F':'#DC8061';
       ellipse(c,pad,0,5,11,8);
       for(let toe of [-1,0,1])ellipse(c,pad,toe*11,-10+3*abs(toe),4.1,5.2);
       c.restore()
    }
  }
 }
 // Ear tips hinge with a delay. The camera-side ear is the only overlap.
 ear(1,true);ear(-1,true);
 c.save();local();
 for(let e of [-1,1]){
   let near=e*D>0;
   const eyeVis=near?sight:ramp(F,.35,.695);
   if(eyeVis<.04)continue;
   let x=ex+e*(gs?39:42)*(near?.4+.60*F:F);
   let y=ey+e*D*6;
   c.save();c.translate(x,y);c.scale(eyeVis,eyeVis);
   if(sh||gs)ellipse(c,gs?'#DF9E5C':'#FFEBCE',e*4,-24,11,6.8,-e*.25);
   if((cn||sh)&&(near||df>.77))ellipse(c,cn?'#E79460':'#DC7043',e*22,16,10,5.6,.12*e);
   if(p.blink>.72){
     let rise=p.nap||p.lie?6:-7;
     curve(c,dark?'#120F10':ink,5.7,-11,1,-5,rise,4,rise,11,1)
   }else{
     const r=(dark?11:10.4)*(1-.08*absD);
     if(dark)ellipse(c,gs?'#825639':'#6F6861',0,.4,r+1.5,r*(1-p.blink*.88)+1.4);
     ellipse(c,'#100F10',0,0,r,r*(1-p.blink*.88));
     if(p.blink<.44)ellipse(c,'#FFF9E9',-2.8,-3.45,2.95,2.86)
   }
   c.restore()
 }
 if(vis>.025){
   c.save();c.translate(nx,ny);c.scale((D>=0?1:-1)*vis,vis);
   let lip=11*absD,open=sat(p.smile);
   c.save();c.translate(lip,13);
   if(open>.18){
     const h=15+open*14;
     shape(c,'#402422',-18,1,-10,7,12,6,19,0,25,h,6,h+6,0,h+6,-10,h+6,-20,h,-18,1);
     if(p.tongue>.01){
       let len=12+23*p.tongue;
       shape(c,pink,-11,12,-7,7,10,7,13,11,18,len+5,10,len+13,1,len+13,-9,len+13,-15,len+2,-11,12)
     }
   }else{
     if(absD<.88)curve(c,'#4A3029',3.9,-18,4,-12,11,-4,10,0,4);
     curve(c,gs?'#130E0D':'#49312A',4.2,0,4,4,10,14,12,21,3)
   }
   c.restore();
   if(p.lick>.003){
     c.save();c.translate(3,24);c.rotate(.5*p.lick);
     ellipse(c,pink,0,-13*p.lick,10,21*p.lick);c.restore()
   }
   c.scale(1-absD*.13,1);
   shape(c,'#141113',-16,-5,-12,-14,11,-14,16,-5,21,4,10,14,-1,14,-11,14,-21,4,-16,-5);
   c.restore()
 }
 c.restore();
 c.restore();
 const present=aim();
 return {nose:screen(nose),mouth:screen(mapHead(nx+8*D,ny+26)),target:screen(present),head:screen(head),contact:p.contact,feet:feet.map(z=>screen(z.v)),ground:screen({x:256,y:425+12*sd+22*df+26*away}).y,lift:p.lift*scale,angle:a}
}
function draw(c,o){return paint(c,o,false)}
function portrait(c,breed,o={}){return paint(c,{breed,angle:PI/2,action:'hover',t:0,...o},true)}
const api={draw,portrait,pose,breeds,contactVector};if(typeof module==='object'&&module.exports)module.exports=api;else root.Pups=api;
})(globalThis);
