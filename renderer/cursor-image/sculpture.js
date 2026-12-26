'use strict';
// The pose keys have a common 512 px stage and a ground line at 455.
// Each joint line begins in a clear area and crosses the articulation.
// The remaining points enclose only the movable part of that carving.
// The parts are rigid: pivot at the socket with an overlap behind the trunk.
((root)=>{
  const {abs,sin,PI}=Math;
  const gait=typeof module==='object'?require('./gait'):root.ZodiacGait;
  const clamp=t=>Math.min(1,Math.max(0,t));
  const ease=t=>(t=clamp(t),t*t*(3-2*t));
  const pulse=(t,start,peak,end)=>ease((t-start)/(peak-start))*ease((end-t)/(end-peak));
  const flight=t=>4*clamp(t)*(1-clamp(t));
  const stage=512;
  const anatomy={
    horse:{
      hover:{
        head:[111,243,301,214,314,19,55,19,55,230],
        tail:[309,224,362,263,381,321,463,334,470,91,315,90],
        front:[125,274,141,367,127,434,36,415,35,260]
      },
      click:{
        head:[123,295,253,259,286,235,310,86,30,79,35,288],
        tail:[295,239,364,264,382,295,392,318,410,336,464,343,474,112,300,105],
        front:[118,336,141,389,122,449,52,444,35,327]
      },
      right:{
        head:[87,221,218,247,291,223,304,44,58,42],
        tail:[276,240,326,288,460,335,476,116,302,139]
      },
      double:{head:[108,204,278,205,321,184,323,23,30,22,14,192]},
      drop:{head:[120,236,257,250,309,220,317,71,24,73,28,218]},
      undo:{head:[115,226,252,241,311,207,311,46,29,44,30,219]},
      paste:{head:[149,306,263,222,298,109,12,107,9,342,139,342]},
      wake:{head:[111,220,250,243,287,210,287,46,31,41,35,211]},
      hold:{head:[114,210,242,239,303,206,307,21,58,30,60,204]},
      wheelDown:{head:[126,329,249,242,273,128,18,149,12,402,118,402]},
      rest:{head:[161,310,282,174,304,103,19,101,19,415,161,415]}
    },
    sheep:{
      hover:{
        head:[121,187,276,218,357,201,355,26,42,29,38,181],
        tail:[330,206,405,262,456,212,448,130,353,138]
      },
      click:{
        head:[123,162,260,164,339,149,348,13,76,14,66,157],
        tail:[328,155,411,203,454,114,354,85]
      },
      hold:{
        head:[105,320,272,182,265,75,223,63,7,92,11,339],
        tail:[329,165,409,199,457,87,358,74]
      },
      double:{head:[102,197,262,192,321,182,314,62,20,58,17,190]},
      drop:{head:[105,216,294,229,343,197,338,31,35,37,28,202]},
      wheelUp:{head:[117,179,277,196,331,168,338,21,42,25,39,167]},
      copy:{head:[73,268,274,214,289,67,27,69,27,308,83,305]},
      undo:{head:[112,186,274,208,341,192,337,31,10,19,12,181]},
      wake:{head:[92,225,273,210,308,186,307,36,26,51,39,211]},
      right:{head:[100,194,300,221,361,40,343,10,59,8,65,178]},
      rest:{tail:[328,181,423,254,458,149,361,128]}
    }
  };

  function around(ctx,x,y,a) {
    ctx.translate(x,y);
    ctx.rotate(a);
    ctx.translate(-x,-y);
  }
  // Opposing round caps at each socket stay hidden behind the torso.
  // Precompute winding once instead of scanning polygons on every animation tick.
  const socket=new Map();
  for(const poses of Object.values(anatomy))for(const rig of Object.values(poses)){
    for(const p of Object.values(rig)){
      const [x,y,X,Y]=p;
      let area=p.at(-2)*y-p.at(-1)*x;
      for(let i=2;i<p.length;i+=2)area+=p[i-2]*p[i+1]-p[i-1]*p[i];
      const sign=Math.sign(area);
      socket.set(p,{cx:(x+X)/2,cy:(y+Y)/2,nx:sign*(Y-y),ny:sign*(x-X)});
    }
  }
  function jointClip(ctx,p,torso) {
    const [x,y,X,Y]=p, {nx,ny}=socket.get(p);
    const pad=torso?-.18:.16;
    const ox=nx*pad,oy=ny*pad;
    ctx.beginPath();
    if(torso)ctx.rect(-1,-1,stage+2,stage+2);
    ctx.moveTo(x,y);
    ctx.bezierCurveTo(x+ox,y+oy,X+ox,Y+oy,X,Y);
    for(let i=4;i<p.length;i+=2)ctx.lineTo(p[i],p[i+1]);
    ctx.closePath();
    ctx.clip(torso?'evenodd':'nonzero');
  }
  function articulate(ctx,img,parts,angles) {
    if(!parts) {ctx.drawImage(img,0,0,stage,stage);return;}
    ctx.save();
    for(const key of Object.keys(parts)){
      const angle=angles[key];
      if(!angle||abs(angle)<.001)continue;
      const p=parts[key], {cx,cy}=socket.get(p);
      ctx.save();
      around(ctx,cx,cy,angle);
      jointClip(ctx,p,false);
      ctx.drawImage(img,0,0,stage,stage);
      ctx.restore();
    }
    for(const key of Object.keys(parts)){
      if(angles[key]&&abs(angles[key])>=.001)jointClip(ctx,parts[key],true);
    }
    ctx.drawImage(img,0,0,stage,stage);
    ctx.restore();
  }

  function choreography(skin,s) {
    const horse=skin==='horse', t=s.t, u=s.u;
    const beat=sin(PI*u), wave=sin(2*PI*u);
    const part={};
    let x=0,y=0,angle=0;
    switch(s.event) {
      case 'move':
      case 'drag':
      case 'dash': {
        const g=gait.solve(skin,s);
        return {x:g.x,y:g.y,angle:g.angle,part:{head:g.head,tail:g.tail}};
      }
      case 'turn':
        x=10*wave; y=-9*beat; angle=.055*wave;
        break;
      case 'click':
        if(horse) {
          const load=pulse(t,0,70,145), strike=pulse(t,70,145,241);
          part.front=.50*load-.16*strike;
          part.head=.062*load-.071*strike;
          part.tail=-.12*pulse(t,40,135,258);
          y=-3*load+6*strike; angle=-.035*strike;
        } else {
          // 52 px of lift is already in the carved key. Restore the ground
          // line on take-off and landing. The apex comes at 145 ms.
          const air=flight((t-65)/160);
          y=52*(1-air)+5*pulse(t,0,40,65)+7*pulse(t,225,248,300);
          angle=.045*wave;
          part.head=.045*wave;part.tail=.12*sin(2*PI*u-.5);
        }
        break;
      case 'double':
        part.head=(horse?.068:.054)*wave;
        angle=(horse?.045:.063)*wave;
        y=horse?-10*beat:21*(1-flight(u));
        break;
      case 'right':
        part.head=(horse?.095:.11)*pulse(t,0,98,245);
        part.tail=-.235*pulse(t,90,184,300);
        angle=.033*wave;
        break;
      case 'hold':
        part.head=(horse?.051:-.082)*ease(u);
        x=(horse?0:-10)*ease(u);angle=-.023*ease(u);
        break;
      case 'drop':
        part.head=.049*wave;x=-10*wave; y=-8*beat; angle=.052*wave;
        break;
      case 'wheelUp':
      case 'wheelDown': {
        const up=s.event==='wheelUp', scroll=pulse(t,0,110,s.end);
        y=(up?-15:6)*scroll;
        angle=(up?.045:-.028)*scroll+.015*sin(t/52)*s.roll;
        part.head=-.055*scroll;
        break;
      }
      case 'delete':
      case 'undo': {
        const retreat=s.event==='delete';
        part.head=.041*wave;
        x=(retreat?1:-1)*(horse?21:30)*beat;
        y=horse?-7*beat:(retreat?31:28)*(1-flight(u));
        angle=(retreat?-1:1)*.039*wave;
        break;
      }
      case 'copy':
      case 'paste':
        part.head=-.049*beat;
        x=-(s.event==='copy'?9:14)*beat;
        angle=(s.event==='copy'?-.034:-.062)*beat;
        y=4*beat;
        break;
      case 'rest':
        part.head=-.034*wave;part.tail=.031*wave;y=-7*(1-ease(u));angle=.033*(1-ease(u));
        break;
      case 'wake':
        part.head=.066*wave; angle=.061*wave; y=12*(1-ease(2*u))-8*pulse(u,.2,.49,1);
        break;
      default: {
        const attention=pulse(t,650,808,1050);
        const breathe=sin(s.at/585);
        part.head=.011*breathe+.052*attention;
        part.front=.029*breathe+.08*attention;
        part.tail=.026*sin(s.at/435)+.074*pulse(t,740,855,1090);
        break;
      }
    }
    if(s.press) {
      y+=5*s.press; angle-=.024*s.press;
      part.front=(part.front||0)+.075*s.press;
    }
    return {x,y,angle,part};
  }
  const transitions=new WeakMap();
  function buffer(ctx) {
    let c=transitions.get(ctx);
    if (!c) {
      const sheet=typeof OffscreenCanvas==='function' ? new OffscreenCanvas(1,1) :
        ctx.canvas.ownerDocument?.createElement('canvas') || new ctx.canvas.constructor(1,1);
      c=sheet.getContext('2d',{alpha:true});
      transitions.set(ctx,c);
    }
    const matrix=ctx.getTransform();
    const side=Math.min(512,Math.max(96,Math.round(stage*Math.hypot(matrix.a,matrix.b))));
    if(c.canvas.width!==side) c.canvas.width=c.canvas.height=side;
    c.setTransform(side/stage,0,0,side/stage,0,0);
    c.clearRect(0,0,stage,stage);
    return c;
  }
  const keyOrder=['hover','turn','click','double','right','hold','drop','wheelUp','wheelDown','delete','undo','copy','paste','rest','wake','braced'];
  function lookup(images,key,view){
    const deck=images[key+'Atlas'];
    if(!deck||!Array.isArray(deck))return null;
    if(deck[view])return deck[view];
    // The nearest decoded pose keeps the same step while a new view arrives.
    for(let n=1;n<13;n++){
      const image=deck[(view+n)%24]||deck[(view+24-n)%24];
      if(image)return image;
    }
    return null;
  }
  function silhouette(ctx,skin,s,images) {
    const image=images[s.frame]||images.hover;
    if(!image)return;
    const moving=!s.still&&!s.braced&&!!gait.specs[skin][s.event];
    const view=s.view??0;
    const atlas=lookup(images,moving?s.event:'keys',view);
    ctx.save();
    ctx.translate(256,256);
    if(atlas){
      const cols=moving?8:4,tile=atlas.width/cols;
      const index=moving?Math.round(s.phase*64/(2*PI))%64:
        Math.max(0,keyOrder.indexOf(s.braced?'braced':s.frame));
      if(!moving&&!s.still&&!s.braced){
        const m=choreography(skin,s);
        const a=s.heading||0, along=Math.cos(a);
        ctx.translate(m.x*along,m.y-m.x*.3*Math.sin(a));
        ctx.rotate(m.angle*along);
        if(s.event==='hover'){
          const breath=.006*sin(s.at/570);
          ctx.translate(0,-190*breath);
          ctx.scale(1-.42*breath,1+breath);
        }
      }
      ctx.drawImage(atlas,(index%cols)*tile,Math.floor(index/cols)*tile,tile,tile,-256,-256,512,512);
      ctx.restore();
      return;
    }
    if((s.artworkFace??s.face)===1)ctx.scale(-1,1);
    const move=s.still||s.braced||moving?null:choreography(skin,s);
    if(move){ctx.translate(move.x,move.y);ctx.rotate(move.angle);}
    ctx.translate(-256,-256);
    articulate(ctx,image,anatomy[skin][s.frame],move?.part||{});
    ctx.restore();
  }
  function football(ctx,state){
    const angle=state.heading??(state.face===1?PI:0);
    const x=256-217*Math.cos(angle),y=359+59*Math.sin(angle)-18*abs(sin(state.phase));
    ctx.save();
    ctx.translate(x,y);
    ctx.globalAlpha=.94*state.pace*state.mix;
    ctx.beginPath();ctx.arc(0,0,22,0,2*PI);
    const g=ctx.createRadialGradient(-8,-10,1,0,0,23);
    g.addColorStop(0,'#fff0c8');g.addColorStop(.4,'#c8492c');g.addColorStop(1,'#54251b');
    ctx.fillStyle=g;ctx.fill();
    ctx.strokeStyle='#fffef8';ctx.lineWidth=4;ctx.stroke();
    ctx.strokeStyle='#422019';ctx.lineWidth=1.8;ctx.stroke();
    ctx.rotate(-state.phase);
    ctx.strokeStyle='#f6da94';ctx.lineWidth=2.2;
    for(let i=0;i<6;i++){
      const a=PI*i/3;
      ctx.beginPath();ctx.moveTo(-3,-4);
      ctx.quadraticCurveTo(14*Math.cos(a-.56),14*Math.sin(a-.56),21*Math.cos(a),21*Math.sin(a));
      ctx.stroke();
    }
    ctx.beginPath();ctx.arc(-3,-4,3.5,0,2*PI);ctx.fillStyle='#f6da94';ctx.fill();
    ctx.restore();
  }
  function draw(ctx,skin,state,images) {
    if (!images?.hover) return;
    ctx.save();
    const size=1-.36*state.compact;
    ctx.translate(256,256);
    ctx.scale(size,size);
    ctx.translate(-256,-256);
    if (state.previous && state.mix<1) {
      // Short changes of exposure between separately posed sculptures. Blend
      // premultiplied colour once, without darkening their shared silhouette.
      const temp=buffer(ctx);
      silhouette(temp,skin,state.previous,images);
      ctx.save();
      ctx.globalAlpha=1-state.mix;
      ctx.drawImage(temp.canvas,0,0,stage,stage);
      temp.clearRect(0,0,stage,stage);
      silhouette(temp,skin,state,images);
      ctx.globalCompositeOperation='lighter';
      ctx.globalAlpha=state.mix;
      ctx.drawImage(temp.canvas,0,0,stage,stage);
      ctx.restore();
    } else silhouette(ctx,skin,state,images);
    if(state.yarn && state.event==='move' && state.pace>0)football(ctx,state);
    ctx.restore();
  }
  const api={draw,choreography};
  if(typeof module==='object') module.exports=api;
  else root.ZodiacArt=api;
})(globalThis);
