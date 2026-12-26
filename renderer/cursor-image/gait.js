'use strict';
// The carving faces left in model space. Distances are measured on its
// original 512-unit stage. World X = toe.x - travel throughout stance.
((root)=>{
  const {sin,cos,PI,hypot,min,max,sqrt}=Math;
  const TAU=2*PI;
  const mod=x=>x-Math.floor(x);
  const ease=t=>(t=min(1,max(0,t)),t*t*(3-2*t));

  // One stride comprises a support pass and a recovery for every hoof.
  // Columns: far hind, far fore, near hind, near fore. Opposite pairs
  // support a trot, the faster leads break into a gallop or a small bound.
  const specs={
    horse:{
      move:{span:198,period:690,duty:.578,offset:[.11,.5,.61,0],
        anchor:[[159,317],[326,324]],lift:[53,39],rise:-14},
      drag:{span:138,period:675,duty:.66,offset:[.25,.5,.75,0],
        anchor:[[158,338],[350,339]],lift:[33,27],rise:-10},
      dash:{span:409,period:465,duty:.285,offset:[.387,.01,.482,.105],
        anchor:[[165,284],[341,277]],lift:[75,64],rise:17}
    },
    sheep:{
      move:{span:137,period:627,duty:.59,offset:[.18,.5,.68,0],
        anchor:[[171,344],[340,345]],lift:[36,31],rise:-21},
      drag:{span:102,period:580,duty:.68,offset:[.22,.5,.72,0],
        anchor:[[163,371],[396,356]],lift:[27,22],rise:-17},
      dash:{span:314,period:482,duty:.30,offset:[.364,0,.412,.048],
        anchor:[[134,284],[380,285]],lift:[60,48],rise:11}
    }
  };

  // Keep the original head, shoulder, flanks and tail at full resolution.
  // Follow the contour between the roots; never leave a frozen fifth hoof.
  const contours={
    horse:{
      move:[108,280, 109,351,156,385,196,392, 228,393,261,393,294,390, 350,384,380,365,389,344],
      drag:[113,358, 117,386,149,401,201,399, 238,397,282,400,311,399, 363,395,397,379,402,354],
      dash:[124,278, 127,313,144,335,180,338, 228,344,248,360,318,337, 353,330,389,313,395,279]
    },
    sheep:{
      move:[99,316, 113,377,177,401,239,402, 272,402,285,403,319,404, 365,404,398,392,415,370],
      drag:[108,381, 120,407,156,410,191,418, 244,435,314,435,367,408, 399,391,447,404,464,373],
      dash:[80,255, 80,293,89,325,116,336, 175,363,251,403,355,366, 418,348,440,332,442,293]
    }
  };
  // Position the body between the diagonal contacts. The neck follows
  // the shoulders; the tip of the tail responds later than the poll.
  function solve(skin,s) {
    const horse=skin==='horse', gallop=s.event==='dash', push=s.event==='drag';
    const spec=specs[skin][s.event];
    const stride=s.travel/spec.span;
    const cycle=mod(stride), beat=cycle*TAU, pace=s.pace;
    const {duty,span}=spec;
    const roll=sin(beat-.3);
    const load=cos(2*beat-2.28);
    const suspension=cos(beat+.64);
    const y=spec.rise+pace*(gallop?-(horse?26:28)*suspension:
      (push?3.2:horse?7.6:8.7)*load+(horse?1:2.7)*roll);
    const x=(gallop?4.5*sin(beat-.7):2.5*sin(2*beat-.8))*pace;
    const angle=pace*(gallop?.094*sin(beat-.6):
      (push?.028:horse?.032:.046)*sin(beat+.42)+.011*sin(2*beat-.25))-.038*(s.tilt||0);
    const head=pace*(horse?1:.54)*(gallop?-.046*cos(beat):.033*cos(2*beat-1.34)+.015*roll)+(push?-.012:0);
    const tail=pace*(horse?.092:.048)*sin(beat-1.17)+.020*sin(2*beat-2.3)*pace;
    const legs=spec.offset.map((offset,i)=>{
      const fore=i%2===1, near=i>=2, sign=fore?-1:1;
      const [ax,ay]=spec.anchor[fore?0:1];
      const phase=mod(stride-offset), planted=phase<duty;
      const a=(phase-duty)/(1-duty);
      const aerial=planted?0:sin(PI*a)**1.6;
      const reach=span*duty;
      const depth=near?1:-1;
      const mount=ax+depth*(horse?13:15);
      const swing=sin(TAU*(phase-.1));
      const rx=mount-256+sign*(horse?7:4)*swing*pace-(fore?horse?20:15:0)*aerial*pace;
      const ry=ay-256+(near?0:-6)-(fore?11:4)*aerial*pace;
      const root={x:256+x+rx*cos(angle)-ry*sin(angle),y:256+y+rx*sin(angle)+ry*cos(angle)};
      // Match the horizontal velocity on both sides of hoof contact.
      // The toe rolls back under the body, then reaches beyond the landing
      // position. The short projecting reach avoids a sliding foot.
      let foot=(phase-.5*duty)*span;
      if(!planted){
        const tangent=(1-duty)*span;
        foot=reach*(.5-ease(a))+tangent*a*(1-a)*(1-2*a);
        if(gallop){
          const extend=fore?.77:.22;
          const arc=ease(1-Math.abs(a-extend)/.215);
          foot+=sign*(horse?43:fore?21:16)*arc;
        }
        else foot+=(horse?14:9)*sin(2*PI*a)*aerial;
      }
      const stance=mount+sign*(push?17:gallop?15:7);
      const ground=near?455:445;
      const reachUp=gallop?ease(1-Math.abs(a-(fore?.79:.21))/.21):0;
      const lift=(spec.lift[fore?0:1]*aerial+(horse?54:50)*reachUp)*pace;
      const toe={x:stance+foot,y:ground-lift};
      const flex=planted?0:sin(PI*a)*pace;
      const rollToe=flex*((horse?-1.26:-.83)*sin(PI*(a+.18))+.13);
      // Two-link inverse kinematics. The carpus folds forward, the hock
      // backward. An articulated fetlock lets the toe roll free after push-off.
      const heel=horse?20:14;
      const ankle={x:toe.x+sin(rollToe)*heel,y:toe.y-cos(rollToe)*heel};
      const dx=ankle.x-root.x,dy=ankle.y-root.y;
      const length=max(1,hypot(dx,dy));
      const fraction=fore?.50:.54;
      const link=horse?(fore?71:68):(fore?56:54);
      const room=sqrt(max(0,link*link-.25*length*length));
      const bend=min(room,(fore?4.6:9.2)+(horse?(fore?38:25):(fore?24:17))*flex);
      const knee={x:root.x+fraction*dx+sign*bend*dy/length,
        y:root.y+fraction*dy-sign*bend*dx/length};
      return {fore,near,planted,phase,root,knee,ankle,toe,rollToe,lift};
    });
    return {x,y,angle,legs,head,tail};
  }
  const api={solve,specs,contours};
  if(typeof module==='object')module.exports=api;
  else root.ZodiacGait=api;
})(globalThis);
