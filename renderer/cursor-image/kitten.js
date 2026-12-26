// FeiMo cursor cats. A single continuous coat, with a changing line of
// action from the tail to the toes. All coordinates are in a 120-unit box.
'use strict';
(function(root){
  const {abs,max,min,sin,cos,PI,hypot}=Math;
  const mix=(a,b,t)=>a+(b-a)*t;
  const clamp=x=>min(1,max(0,x));
  const ease=t=>{t=clamp(t);return t*t*(3-2*t)};
  const coats={
    black:{fur:'#060607',light:'#080809',mark:'#29292d',ring:'#ffc333',ears:1,width:1,tail:1},
    tabby:{fur:'#94765c',light:'#a98e70',mark:'#4e392d',ring:'#fff1c6',ears:1,width:.99,tail:1},
    blue:{fur:'#2e3036',light:'#35373e',mark:'#45464a',ring:'#ffbd43',ears:.96,width:1.025,tail:1.03},
    tangerine:{fur:'#ee8b32',light:'#f9a349',mark:'#b75b21',ring:'#fff3d5',ears:.95,width:1,tail:.94}
  };
  function draw(c,breed,s={}){
    const p=coats[breed];if(!p)return;
    const {angle=0,neck=angle*.8,phase=0,time=0,seat=0,nap=0,run=0,pace=0,
      tilt=0,ear=0,blink=0,press=0,hop=0,stretch=0,paw=0,side=-1,hug=0,
      heart=0,stun=0,lag=0,roll=0,compact=0,lookX=0,lookY=0,breath=0}=s;
    const blue=breed==='blue',ginger=breed==='tangerine',tabby=breed==='tabby',striped=tabby||ginger;
    const x=sin(angle),z=cos(angle),profile=abs(x),nx=sin(neck),nz=cos(neck);
    const tuck=max(nap,roll),up=1-tuck,stand=1-seat;
    const drag=clamp(s.drag||0)*up*stand;
    const crouch=max(drag,stretch*.77),backView=ease((-z-.05)/.88);
    const bob=pace*(1.6+run*2.2)*sin(phase*2-1)*stand;
    const airborne=hop*4.6+run*pace*1.5;
    // Independent shoulder and pelvis centres. The spine lengthens at
    // extension and bows as the two pairs of paws gather under the body.
    const spring=cos(phase)*run*pace*(1-drag);
    const reach=(20.8+spring*2.7+crouch*1.5)*x*stand*up;
    const lean=(nx*4+x*2.5)*seat*up;
    const cx=60+reach*.75+lean,cy=72+z*4+bob*(1-drag*.68)+press*3+crouch*11-airborne+5*tuck;
    const rump=60-reach*.9-lean*.5-3*nap;
    const ry=69-z*6*stand+bob*.72+seat*15-airborne+roll*5-crouch*3;
    const headX=60+reach*.96+nx*(5.6+seat*2)*up+lean+nap*9+roll*5;
    const headY=48+z*3+profile*6-seat*4+press*3.5+crouch*16+breath*.94+
      pace*1.6*sin(phase*2-1.8)+bob*.46-airborne*.62+nap*32+roll*15;
    const leanHead=tilt*.82+nx*(.026+.115*crouch)+nap*.115+stun*.17*sin(time*13);
    const bulk=blue?1.018:1;
    const hips=bulk*(15.5+seat*6.8+nap*1.6+roll*4),shoulder=bulk*(15.5+nap*2);
    const shade='#fffefa',black=striped?'#201710':'#050506';
    c.save();c.lineJoin='round';c.lineCap='round';
    const scale=(1-compact*.42)*(1-roll*.1);
    c.translate(60,60+18*compact);c.scale(scale,scale);
    c.rotate(s.spin||0);c.translate(-60,-60-roll*8);
    // A low contrast wash across the entire silhouette, never an individual
    // lighting pass per joint. Limbs are tapered Béziers, without round caps.
    const wash=c.createLinearGradient(0,13,0,109);
    wash.addColorStop(0,p.light);wash.addColorStop(.67,p.fur);wash.addColorStop(1,p.fur);
    const path=(x,y)=>{const d=new Path2D();d.moveTo(x,y);return d};
    function fill(d,color){c.fillStyle=color;c.fill(d)}
    function line(d,color,w){c.strokeStyle=color;c.lineWidth=w;c.stroke(d)}
    function oval(x,y,a,b,color,rot=0){
      if(a<=.001||b<=.001)return;
      c.beginPath();c.ellipse(x,y,a,b,rot,0,PI*2);c.fillStyle=color;c.fill();
    }
    function local(x,y,r,w,h,fn){
      c.save();c.translate(x,y);c.rotate(r);c.scale(w,h);fn();c.restore();
    }
    function slash(x,y,w,len,drift,color,rot=0){
      local(x,y,rot,1,1,()=>{
        const d=path(-w,0);
        d.bezierCurveTo(-w*.6,-1,w*.5,-1,w,0);
        d.bezierCurveTo(w*.8,len*.44,drift+1,len*.89,drift,len);
        d.bezierCurveTo(drift-1,len*.8,-w,len*.48,-w,0);
        fill(d,color);
      });
    }
    // A variable-width ribbon sampled along a single curved centreline.
    // The dark markings follow its normals, including through a turn.
    const flip=ginger?-1:1;
    const swish=sin(time*2.76+lag)*4+pace*sin(phase-.4)*3;
    const d=-x+(1-profile)*flip*.19;
    const lay=seat,behind=backView;
    const rootY=ry-5,rootX=rump-10*x*stand;
    const a=[rootX,rootY];
    const whip=swish-lag*3.5;
    const b=[mix(rootX+12*d,60+flip*24,lay),mix(rootY-7,100-nap*6,lay)];
    const u=[mix(rootX+16*d+whip*.45+behind*9*flip,60+flip*35,lay),mix(38+run*5,88+nap*6,lay)];
    const v=[mix(min(114,max(6,rootX+11*d+whip+behind*11*flip)),60+flip*(39+swish*.75-29*nap),lay),
      mix(10+profile*(11+run*6)+abs(lag)*3+crouch*3,81+sin(time*2)*4+nap*8,lay)];
    function tailPoint(t,k){
      const q=1-t;
      return a[k]*q*q*q+3*b[k]*q*q*t+3*u[k]*q*t*t+v[k]*t*t*t;
    }
    const ribbon=[];
    for(let i=0;i<=28;i++){
      const t=i/28,tx=tailPoint(t,0),ty=tailPoint(t,1);
      const vx=tailPoint(t+.001,0)-tx,vy=tailPoint(t+.001,1)-ty;
      const r=p.tail*(5.0-2.9*t)/max(.00001,hypot(vx,vy));
      ribbon.push([tx-vy*r,ty+vx*r,tx+vy*r,ty-vx*r]);
    }
    function band(from,to,cap=false){
      const out=path(ribbon[from][0],ribbon[from][1]);
      for(let k=from+1;k<=to;k++)out.lineTo(ribbon[k][0],ribbon[k][1]);
      if(cap) {
        const end=ribbon[to],prev=ribbon[to-1];
        const dx=end[0]-prev[0],dy=end[1]-prev[1],m=3.5/max(.01,hypot(dx,dy));
        out.bezierCurveTo(end[0]+m*dx,end[1]+m*dy,end[2]+m*dx,end[3]+m*dy,end[2],end[3]);
      }
      for(let k=to;k>=from;k--)out.lineTo(ribbon[k][2],ribbon[k][3]);
      out.closePath();return out;
    }
    const tail=band(0,28,true);
    // Closed haunch when curled up. The belly and tail fold under the
    // chin instead of rotating the standing silhouette as a sticker.
    const curl=new Path2D();
    const nest=max(seat,roll);
    curl.ellipse(60-4*nap,mix(85,65,roll),nest*(22+nap*4),nest*(20-2*nap),.07*nap,0,2*PI);
    function paintTail(){
      fill(tail,wash);
      if(striped)for(const start of [6,12,18,24])fill(band(start,start+2),p.mark);
      if(tabby)fill(band(25,28,true),p.mark);
    }
    // Smooth dorsal and ventral curves. Walk the outline clockwise from
    // the haunch to the throat, with no seam at either shoulder.
    const xdir=x>=0?1:-1;
    const pelvis=rump*xdir,thorax=cx*xdir;
    const skullX=headX*xdir,flank=pelvis-hips,breast=thorax+shoulder;
    const backArch=ry-hips,withers=cy-shoulder;
    const curveA=mix(flank,pelvis,profile),preShoulder=mix(flank,thorax-16,profile);
    const spine=path(skullX+13.5,headY+4);
    const lower=mix(cy+14+seat*8+drag*2,90,tuck);
    spine.bezierCurveTo(skullX+12,headY+18,breast+1,cy-6,breast,cy+3);
    spine.bezierCurveTo(breast,lower-3,thorax+8,lower,thorax,lower);
    spine.bezierCurveTo(thorax-profile*10,lower-profile*4,
      pelvis+profile*9,ry+hips-5*profile,pelvis,ry+hips-1);
    spine.bezierCurveTo(pelvis-hips*.72,ry+hips,flank,ry+9,flank,ry);
    spine.bezierCurveTo(flank,ry-hips*.84,flank+profile*7,backArch,curveA,backArch);
    spine.bezierCurveTo(preShoulder,mix(backArch,withers,.19)-spring*2,
      skullX-18,headY+11-profile*8,skullX-12,headY+2);
    spine.closePath();
    const limbs=[];
    for(const fore of [false,true])for(const h of [-1,1]){
      const f=fore?1:-1,depth=f*z-h*x;
      const stride=phase+(h<0?PI:0)+(fore?0:PI*.9);
      const strideX=pace*(sin(stride)*(9.4+run*2.3)+spring*f*5.9);
      const lift=pace*max(0,cos(stride))*(7+run*2.5)+run*pace*max(0,sin(phase*2))*3;
      const usePaw=fore&&(!side||side===h);
      const touch=usePaw?paw*(1-drag):0;
      const tap=usePaw?(s.batting||0):0;
      const reachOut=fore?max(tap,drag):0;
      const jointX=(fore?cx:rump)+h*z*7.65, jointY=(fore?cy:ry)+1;
      const strideStep=strideX*(1-.38*drag);
      const toe=jointX+x*(strideStep+1+stretch*5+touch*10+tap*6)-z*h*(touch*2+tap*5);
      const footX=mix(mix(toe,60+50*x+h*z*6.7,fore?drag:0),rump+h*7,tuck);
      const heel=96+depth*3.7+pace*z*sin(stride)*3.8-2*profile-2*max(0,-depth)-lift*(1-.53*drag)-hop*(fore?3:9)-touch*25+press*2.3+reachOut*3;
      const footY=mix(mix(mix(heel,94+z*5-depth*1.65,fore?drag:0),fore?98:90,seat),86,tuck);
      const outer=bulk*(fore?7.15:8.3),foot=bulk*(fore?5.95:6.25);
      const bend=x*(fore?-1:1)*(1.6+lift*.30);
      const midY=mix(jointY,footY,.56),midX=mix(jointX,footX,.61)+bend;
      // Rotate the paw normal into the direction of reach. The shoulder
      // stays buried, while the wrist straightens as the cat pulls.
      const arm=fore?drag*x:0, theta=arm*1.55,dx=cos(theta),dy=sin(theta);
      const lowerWrist=arm*arm*6;
      const leg=path(jointX-outer,jointY);
      leg.bezierCurveTo(jointX-outer-.2,midY-5,midX-6*dx,midY+dy*7.5+lowerWrist,footX-dx*foot,footY+dy*foot);
      leg.bezierCurveTo(footX-dx*foot+dy*8.5,footY+dy*foot+dx*8.5,
        footX+dx*foot+dy*8.5,footY-dy*foot+dx*8.5,footX+dx*foot,footY-dy*foot);
      leg.bezierCurveTo(midX+6*dx,midY-dy*6.2+lowerWrist,jointX+outer+.2,midY-5,jointX+outer,jointY);
      leg.closePath();
      limbs.push({leg,depth,fore,footX,footY,jointX,jointY,h,touch});
    }
    limbs.sort((a,b)=>a.depth-b.depth);
    // One contour for the skull and both ears. The distant ear slips
    // behind the nearer one in profile, rather than mirroring the face.
    const turn=abs(nx),headScale=p.width*(1.06-.12*turn);
    const tips=1-.60*turn**4;
    const earL=-(29*p.ears-5*ear-6*tuck+4*nx),earR=-(29*p.ears+6*ear-6*tuck-4*nx);
    const face=path(-19,1);
    face.bezierCurveTo(-19,-10,-11*tips-6,earL+7,-10*tips-3,earL+1);
    face.bezierCurveTo(-8*tips,earL-5,-7*tips,-16,-4*tips,-16);
    face.quadraticCurveTo(0,-15,4*tips,-16);
    face.bezierCurveTo(7*tips,-16,8*tips,earR-5,10*tips+3,earR+1);
    face.bezierCurveTo(11*tips+6,earR+7,19,-10,19,1);
    face.bezierCurveTo(19,15,11,19,0,19);
    face.bezierCurveTo(-11,19,-19,15,-19,1);face.closePath();
    const skull=fn=>local(headX,headY,leanHead,headScale,1,fn);
    const fold=1-tuck*.62;
    const back=fn=>local(60*(1-fold),mix(82,66,roll)*(1-fold),0,xdir*fold,fold,fn);
    const facingAway=ease((.18-nz)/.52);
    const seam=striped?'rgba(78,41,20,.45)':'rgba(235,238,244,.32)';
    function pattern(){
      if(profile>.45&&striped&&seat<.8){
        back(()=>{
          c.save();c.clip(spine);
          c.globalAlpha*=ease((profile-.45)*2.55)*(1-.5*tuck)*(1-seat);
          for(let i=0;i<5;i++){
            const t=.02+i*.195,px=mix(pelvis,thorax,t);
            slash(px,mix(backArch,withers,t)-3,2.4,15+sin(i*1.7)*3,1.6-i,p.mark);
          }
          c.restore();
        });
      }
      if(behind>.05 && striped){
        c.save();c.globalAlpha*=behind*up;
        back(()=>{
          c.clip(spine);
          for(let i=0;i<3;i++){
            const y=cy-8+i*7, center=mix(thorax,pelvis,.45+.16*i);
            const arch=path(center-14,y+3);
            arch.quadraticCurveTo(center,y-7,center+14,y+3);
            arch.quadraticCurveTo(center,y-1,center-14,y+3);fill(arch,p.mark);
          }
        });
        c.restore();
      }
      if(seat>.05){
        c.save();c.globalAlpha*=seat*(1-nap)*.62;
        for(const h of [-1,1]){
          const a=path(cx+h*11,99);
          a.quadraticCurveTo(cx+h*13,95,cx+h*10,84);
          line(a,seam,.8);
        }
        c.restore();
      }
      for(const l of limbs){
        if(!striped||tuck>.99)continue;
        c.save();c.clip(l.leg);c.globalAlpha*=.9*ease((l.depth+.27)*2.8)*(1-tuck)*(l.fore?1:stand);
        const h=abs(x)>.82?(l.fore?1:-1):l.h;
        const y= mix(l.jointY,l.footY,.65),base=mix(l.jointX,l.footX,.65);
        local(base,y,l.fore?-drag*x*1.5:0,h,1,()=>{
          slash(7,-1.6,1.2,6.7,.3,p.mark,1.38);
          slash(7,3,1.05,5,-.1,p.mark,1.44);
        });c.restore();
      }
    }
    function faceDetails(){
      c.save();c.clip(face);
      if(facingAway>.05&&striped){
        c.save();c.globalAlpha*=facingAway;
        for(const h of [-1,0,1])slash(h*5.8,-12,2,11-abs(h)*1.8,h*.85,p.mark);
        c.restore();
      }
      const chin=path(-16,9);
      chin.bezierCurveTo(-12,19,11,21,16,9);
      c.save();c.globalAlpha*=.55*(1-facingAway)*(1-drag);line(chin,seam,.65);c.restore();
      if(striped&&facingAway<.99){
        c.save();c.globalAlpha*=1-facingAway;
        for(const h of [-1,0,1]){
          const xx=nx*9+5.8*h*(1-.32*turn);
          slash(xx,-11.6+abs(h)*1.2,tabby?1.55:1.28,h?7.2:8.5,nx*4.3-h*.85,p.mark);
        }
        for(const h of [-1,1]){
          if(h*nx>.72)continue;
          local(nx*3,0,0,h,1,()=>{
            slash(18,8,1.07,6.9,0,p.mark,1.20);
            slash(18,11.3,.83,5.4,.28,p.mark,1.22);
          });
        }
        c.restore();
      }
      if(facingAway<1){
        for(const h of [-1,1]){
          const bearing=neck+h*.405;
          const visible=ease((cos(bearing)+.17)/.53)*(1-facingAway);
          if(visible<.01)continue;
          const eyeX=sin(bearing)*16.7+lookX*.45;
          const eyeY=5.1+lookY*.84-h*nx*1.2;
          const closed=max(blink,hug,nap,roll*.92,stretch*.82);
          const rad=(striped?3.04:3.12)+.16*paw;
          local(eyeX,eyeY,-.045*h,visible*(1-.2*turn),1,()=>{
            if(stun>.16){
              const a=path(-3.4,1);a.bezierCurveTo(-5,-5,5,-6,3,1);a.bezierCurveTo(2,5,-2,3,-.6,.2);
              line(a,striped?black:p.ring,1.35);
            }else if(closed>.82){
              const a=path(-3.25,0);a.quadraticCurveTo(0,hug>.34?-4:3.55,3.25,0);
              line(a,striped?black:p.ring,1.45);
            }else{
              const open=1-closed;
              oval(0,0,rad+1.1,(rad+1.14)*open,p.ring);
              oval(lookX*.28,lookY*.27,rad,rad*open,black);
            }
          });
        }
      }
      c.restore();
    }
    // Trace the OUTSIDE before filling. No border around individual
    // legs, cheeks or the neck, even when crossing the profile.
    const visibleLegs=limbs.filter(l=>l.fore||seat<.98);
    const drawTail=roll<.999;
    const contour=(d)=>line(d,shade,3.6);
    if(drawTail){c.save();c.globalAlpha*=1-roll;contour(tail);c.restore();}
    if(nest>.02)contour(curl);
    back(()=>contour(spine));
    for(const l of visibleLegs)contour(l.leg);
    skull(()=>contour(face));
    if(drawTail){c.save();c.globalAlpha*=1-roll;paintTail();c.restore();}
    for(const l of visibleLegs)fill(l.leg,wash);
    back(()=>fill(spine,wash));
    if(profile<.58)oval(cx,cy,10.6,14,wash);
    if(nest>.02){
      fill(curl,wash);
      if(striped){
        c.save();c.clip(curl);c.globalAlpha*=nest;
        if(tuck>.01){
          c.save();c.globalAlpha*=tuck;
          local(54-6*nap,mix(65,47,roll),-.25,1,1,()=>{
            for(let i=-1;i<=1;i++)slash(i*7,-2,2.35,18,-i*3,p.mark);
          });c.restore();
        }
        for(const h of [-1,1])local(60+h*21,88,0,h,1,()=>{
          slash(1,-2,1.44,10,-.12,p.mark,1.18);
          slash(-.75,3,1.16,7,.35,p.mark,1.27);
        });c.restore();
      }
    }
    pattern();
    skull(()=>{
      fill(face,gradientHead());
      faceDetails();
    });
    function gradientHead(){
      const g=c.createLinearGradient(0,-31,0,19);
      g.addColorStop(0,p.light);g.addColorStop(1,p.fur);return g;
    }

    if(behind>.08&&drawTail){
      // The tail rises in front of the nape when the kitten walks away.
      c.save();c.globalAlpha*=ease((behind-.08)/.83)*stand;
      paintTail();
      const bridge=path(rootX-5,rootY-1);
      bridge.quadraticCurveTo(rootX,rootY+5,rootX+5,rootY);
      line(bridge,seam,.82);c.restore();
    }
    if(drag*profile>0){
      c.save();c.globalAlpha*=drag*profile;
      const mark=path(cx+x*8,cy+2);
      mark.bezierCurveTo(cx+x*14,cy+9,60+x*44,89,60+x*53,94);
      line(mark,seam,.92);c.restore();
    }
    if(s.batting>.05){
      const r=3+(1-s.batting)*7;
      c.save();c.globalAlpha*=s.batting*.8;
      c.beginPath();c.arc(60+side*3,109,r,0,PI*2);c.lineWidth=1.5;c.strokeStyle=shade;c.stroke();c.restore();
    }
    if(s.yarn&&tuck<.96){
      const k=(1-tuck)*(1-pace*.24);
      local(60-flip*(39+profile*6),99-paw*8-pace*4*abs(sin(phase)),(s.ball||0)-paw*2,k,k,()=>{
        oval(0,0,8.7,8.7,shade);oval(0,0,7.35,7.35,'#e87470');
        const a=path(-5,-3);a.quadraticCurveTo(0,1,5,-2);a.moveTo(-4,5);a.quadraticCurveTo(-1,0,4,-5);
        a.moveTo(0,5);a.quadraticCurveTo(2,2,5,1);line(a,'#ffe1ba',1.3);
      });
    }
    if(heart>0&&heart<1)for(const h of [-1,1]){
      const t=clamp((heart-(h>0?.18:0))/.82),k=sin(PI*t);
      if(k>.04)local(60+h*(26+12*t),41-30*t+h*4,h*.3,k,k,()=>{
        const a=path(0,6);a.bezierCurveTo(-16,-3,-4,-10,0,-4);a.bezierCurveTo(4,-10,16,-3,0,6);
        line(a,shade,2.1);fill(a,ginger?'#fc7667':'#ffbf47');
      });
    }
    c.restore();
  }
  const api={draw,coats};
  if(typeof module!=='undefined')module.exports=api;else root.FeimoKitten=api;
})(globalThis);
