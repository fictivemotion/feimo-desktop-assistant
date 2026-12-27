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
    c.imageSmoothingQuality='high';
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
  function playKey(s) {
    const p=s.play;
    if(!p||s.still||p.dizzy||s.event==='double')return 0;
    if(p.push>0 && (s.braced||s.event!=='drag'||p.push<.97))return 16+Math.ceil(8*p.push);
    if(s.event==='drag')return 0;
    const left=Math.max(p.left,Math.cos(s.heading||0)>=0?p.tease:0);
    const right=Math.max(p.right,Math.cos(s.heading||0)<0?p.tease:0);
    if(!left&&!right)return 0;
    return (left>=right?0:8)+Math.ceil(8*Math.max(left,right));
  }
  function sheet(s){
    if(s.play?.dizzy)return 'fall';
    if(s.event==='click'||s.event==='right'||(s.event==='drag'&&s.play?.push<.97))return 'play';
    if(playKey(s))return 'play';
    return !s.still&&!s.braced&&['move','drag','dash'].includes(s.event)?s.event:'keys';
  }
  function silhouette(ctx,skin,s,images) {
    const image=images[s.frame]||images.hover;
    if(!image)return;
    const view=s.view??0,p=s.play||{},dizzy=p.dizzy||0;
    const key=sheet(s),moving=key!=='play'&&key!=='keys'&&key!=='fall';
    const play=key==='play' && images.playAtlas?.[view];
    const fall=key==='fall' && lookup(images,'fall',view);
    const atlas=fall||play||lookup(images,moving?key:'keys',view);
    ctx.save();
    ctx.translate(256,256);
    if(atlas){
      const cols=play?5:moving?8:4,tile=atlas.width/cols;
      // One opaque pose at a time. Preserve the exact footfall across turns.
      let index=play?playKey(s):moving?(Math.round(s.phase*64/(2*PI))+(skin==='horse' && key==='drag'?36:0))%64:
        Math.max(0,keyOrder.indexOf(s.braced?'braced':s.frame));
      if(dizzy){
        const t=p.dizzyTime,down=ease((t-115)/475)*(1-ease((t-1620)/565));
        const sway=sin(t/78)*.16*dizzy*(1-.91*down);
        index=fall?Math.round(15*down):(down>.45?13:0);
        ctx.rotate((p.spin||1)*(sway+(fall?0:down*.34)));
        ctx.scale(1-.07*dizzy,1-.07*dizzy);
      }else if(play){
        const tap=Math.max(p.left,p.right,p.tease)*(1-p.push);
        ctx.translate(0,-5*sin(PI*tap));
        ctx.rotate(.025*(p.right-p.left)*(1-p.push));
      }else if(!moving&&!s.still&&!s.braced){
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
    const p=state.play;
    const touch=Math.max(p.left,p.right,p.push,p.tease);
    const x=256-(202+18*touch)*Math.cos(angle),y=363+57*Math.sin(angle)-23*abs(sin(state.phase))-63*sin(PI*touch);
    ctx.save();
    ctx.translate(x,y);
    ctx.globalAlpha=.97*Math.max(touch,state.pace);
    ctx.beginPath();ctx.arc(0,0,22,0,2*PI);
    const g=ctx.createRadialGradient(-8,-10,1,0,0,23);
    g.addColorStop(0,'#fff0c8');g.addColorStop(.4,'#c8492c');g.addColorStop(1,'#54251b');
    ctx.fillStyle=g;ctx.fill();
    ctx.strokeStyle='#fffef8';ctx.lineWidth=4;ctx.stroke();
    ctx.strokeStyle='#422019';ctx.lineWidth=1.8;ctx.stroke();
    ctx.rotate(-state.phase-1.5*touch);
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
    if(!images?.hover)return;
    ctx.save();
    const size=1-.36*state.compact;
    ctx.translate(256,256);
    ctx.scale(size,size);
    ctx.translate(-256,-256);
    silhouette(ctx,skin,state,images);
    ctx.restore();
  }

  function accents(ctx,state){
    const p=state.play;
    if(!p||state.still)return;
    if(state.yarn && !p.dizzy && (p.tease||p.left||p.right||p.push||state.pace))football(ctx,state);
    if(p.dizzy){
      ctx.save();
      ctx.translate(256,90+10*sin(p.dizzyTime/200));
      ctx.globalAlpha=p.dizzy;
      ctx.rotate(.16*p.spin);
      ctx.beginPath();ctx.ellipse(0,0,127,28,0,0,2*PI);
      ctx.strokeStyle='#724623';ctx.lineWidth=10;ctx.stroke();
      ctx.strokeStyle='#fff2ab';ctx.lineWidth=5;ctx.stroke();
      for(let i=0;i<3;i++){
        const a=p.spin*p.dizzyTime/180+i*2*PI/3;
        ctx.save();ctx.translate(127*Math.cos(a),28*sin(a));ctx.rotate(a*.55);
        ctx.beginPath();
        for(let j=0;j<10;j++){
          const r=j%2?13:29;
          ctx.lineTo(r*sin(j*PI/5),-r*Math.cos(j*PI/5));
        }
        ctx.closePath();
        ctx.strokeStyle='#68411b';ctx.lineWidth=9;ctx.lineJoin='round';ctx.stroke();
        ctx.fillStyle=i===0?'#fffbd2':'#ffcb43';ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }
  }

  // Two narrow rims follow only the alpha silhouette. Their widths are in
  // screen DIP, so the inner jade glint stays visible at 125% and 150% DPI.
  function paint(ctx,skin,state,images,dip=72){
    const art=buffer(ctx);
    if(dip<=56 && state.event==='dash'){
      // Reserve the outer rim on the smallest setting, including toe-off.
      art.save();art.translate(256,256);art.scale(.965,.965);art.translate(-256,-256);
      draw(art,skin,state,images);art.restore();
    }else draw(art,skin,state,images);
    const mask=buffer(art);
    mask.drawImage(art.canvas,0,0,stage,stage);
    const width=stage/Math.max(48,dip)*(1-.36*state.compact);
    function rim(tint,r,alpha){
      mask.globalCompositeOperation='source-in';
      mask.fillStyle=tint;mask.fillRect(0,0,stage,stage);
      mask.globalCompositeOperation='source-over';
      ctx.globalAlpha=alpha;
      for(let i=0;i<8;i++){
        const a=PI*i/4;
        ctx.drawImage(mask.canvas,width*r*Math.cos(a),width*r*sin(a),stage,stage);
      }
    }
    ctx.save();
    rim(skin==='horse'?'#502610':'#284c47',1.92,.80);
    rim(skin==='horse'?'#fff0cf':'#f5ffed',1.02,.98);
    ctx.globalAlpha=1;
    ctx.drawImage(art.canvas,0,0,stage,stage);
    accents(ctx,state);
    ctx.restore();
  }
  const api={draw,paint,sheet,choreography};
  if(typeof module==='object') module.exports=api;
  else root.ZodiacArt=api;
})(globalThis);
