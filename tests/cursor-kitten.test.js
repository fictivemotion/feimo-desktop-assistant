'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ZodiacMotion}=require('../renderer/cursor-image/motion');
const {choreography}=require('../renderer/cursor-image/sculpture');
const {solve}=require('../renderer/cursor-image/gait');
const {followZodiac,contactOffset,CursorImage}=require('../lib/cursor-image');
const {normalize,CursorCat}=require('../lib/cursor-cat');
const fs=require('node:fs'), path=require('node:path');
const zodiac=['horse','sheep'];

test('The shipped sheep and horse agree with the picker and renderer',async t=>{
  assert.equal(normalize().skin,'sheep');
  const skins=ZodiacMotion.skins;
  assert.deepEqual([...skins].sort(),zodiac);
  for(const skin of skins)assert.ok(fs.existsSync(path.join(__dirname,'../renderer/cursor-image/zodiac',skin,'hover.png')));
  const image={hide(){this.win=false},show(s){this.win=true;this.props=s}};
  const prefs={enabled:true,skin:'sheep',zoom:125,dot:false};
  const settings={get:()=>prefs,set(){}};
  const cat=new CursorCat({dir:'.',image,settings});
  t.after(()=>cat.stop());
  assert.equal(cat.state().enabled,true);
  assert.equal(cat.state().skin,'sheep');
  cat.start(true);
  await cat.pending;
  await cat.command({action:'set',patch:{skin:'sheep'}});
  cat.suspend('desktop',false);await cat.pending;
  for(const skin of skins){
    const state=await cat.command({action:'set',patch:{skin,yarn:false}});
    assert.equal(state.running,true);
    assert.equal(image.props.skin,skin);
    assert.equal(image.props.size,90);
    assert.equal(image.props.yarn,false);
    assert.equal(image.props.image,undefined);
  }
  cat.suspend('game',true);await cat.pending;assert.ok(!cat.state().running);
  cat.suspend('game',false);await cat.pending;assert.equal(image.props.skin,skins.at(-1));
});

test('The zodiac cursor fits all four corners, handles cross-monitor jumps and stabilizes at the hotspot',()=>{
  for(const scaleFactor of [1,1.25,1.5,2]){
    const display={id:2,scaleFactor,bounds:{x:-1920,y:-250,width:1920,height:1080}};
    for(const size of [54,72,90,108,144,180]){
      let last;
      for(const x of [-1919,-1,-480])for(const y of [-250,829,136]){
        for(let i=0;i<25;i++)last=followZodiac({x,y},display,{size},last,16);
        assert.ok(last.x>=-1920&&last.x+size<=0&&last.y>=-250&&last.y+size<=830);
        assert.equal(last.moving,false);
        assert.ok(Math.hypot(x-last.x-size/2,y-last.y-size/2)>=size*.39);
      }
    }
  }
});

test('DPI and monitor changes snap to the new bounds and discard the previous heading',()=>{
  const left={id:1,scaleFactor:1,bounds:{x:-1600,y:-250,width:1600,height:1000}};
  const right={id:2,scaleFactor:2,bounds:{x:0,y:0,width:1920,height:1080}};
  for(const size of [54,72,90,108,144,180]){
    const p=followZodiac({x:-40,y:244},left,{size},null,16);
    const moving=followZodiac({x:-24,y:231},left,{size},p,16);
    assert.ok(moving.ux>0 && moving.uy<0);
    for(const screen of [right,{...left,scaleFactor:1.5}]){
      const point={x:screen.id===1?-10:12,y:225};
      assert.deepEqual(followZodiac(point,screen,{size},moving,16),followZodiac(point,screen,{size},null,16));
    }
  }
});

test('the sheep rehearsal key lifts off before landing',()=>{
  for(const skin of ['sheep']){
    const m=new ZodiacMotion(skin);
    const pose=t=>choreography(skin,m.sample(t));
    m.play('click',0);
    const raised=pose(70),strike=pose(145),landing=pose(225);
    assert.ok(strike.y<raised.y && strike.y<landing.y);
  }
});

const span=values=>Math.max(...values)-Math.min(...values);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function checkLeg(frames,index){
  const leg=frames[0].legs[index];
  const label=(leg.near?'near ':'far ')+(leg.fore?'front':'hind');
  const bends=[],shins=[],hooves=[];
  let contact,swing,landings=0;
  for(const {travel,legs} of frames){
    const {root,knee,ankle,toe,fore,near,planted}=legs[index];
    assert.ok(fore===leg.fore && near===leg.near && typeof planted==='boolean',label+' identity');
    const ax=knee.x-root.x,ay=knee.y-root.y,bx=ankle.x-knee.x,by=ankle.y-knee.y;
    assert.ok(Math.hypot(ax,ay)>1 && Math.hypot(bx,by)>1 && distance(ankle,toe)>1,label+' has a hoof and two leg segments');
    bends.push(Math.atan2(Math.abs(ax*by-ay*bx),ax*bx+ay*by));
    shins.push(Math.atan2(bx,by));
    hooves.push(Math.atan2(toe.x-ankle.x,toe.y-ankle.y));
    if(planted){
      if(swing){
        assert.ok(swing.y-swing.top>2,label+' clears the ground');
        assert.ok(swing.x-toe.x>3,label+' swings forward towards the left');
        landings++;swing=null;
      }
      // Subtract the body's forward travel to measure slip in the ground frame.
      contact??={worldX:toe.x-travel,y:toe.y};
      assert.ok(Math.abs(toe.x-travel-contact.worldX)<.15,label+' planted hoof slid');
      assert.ok(Math.abs(toe.y-contact.y)<.15,label+' planted hoof floated');
      contact.x=toe.x;
    }else{
      if(contact){swing={x:contact.x,y:contact.y,top:toe.y};contact=null;}
      if(swing)swing.top=Math.min(swing.top,toe.y);
    }
  }
  assert.ok(landings>=2,label+' completes multiple airborne and planted phases');
  assert.ok(span(bends)>.04 && span(shins)>.05,label+' flexes at the knee and changes lower-leg angle');
  assert.ok(span(hooves)>.06,label+' rolls the hoof at the ankle');
}

function sampleTimes(skin,event){
  // Find actual phase wraps, independent of nominal event duration and ramp-up.
  const probe=new ZodiacMotion(skin,0),times=[];
  probe.play(event,0,true);
  let previous=probe.sample(196).phase,seams=0;
  for(let t=200;t<=3800;t+=4){
    const {phase}=probe.sample(t);
    if(phase<previous){
      const remaining=2*Math.PI-previous;
      const crossing=t-4+4*remaining/(remaining+phase);
      times.push(crossing-.01,crossing+.01);seams++;
    }
    times.push(t);previous=phase;
  }
  assert.ok(seams>=2);
  return times.sort((a,b)=>a-b);
}

for(const skin of ZodiacMotion.skins)for(const event of ['move','drag','dash']){
  test(skin+' '+event+' has staggered footfalls, planted hooves and continuous joints',()=>{
    const motion=new ZodiacMotion(skin,0);
    motion.play(event,0,true);
    const frames=[];
    // After the entry blend, sample several strides and both sides of the loop seam.
    for(const t of sampleTimes(skin,event)){
      const state=motion.sample(t);
      assert.equal(state.event,event);
      assert.ok(Number.isFinite(state.travel));
      const {legs}=solve(skin,state);
      assert.equal(legs.length,4);
      const prev=frames.at(-1);
      if(prev){
        assert.ok(state.travel>=prev.travel,'travel must not reset at a cycle boundary');
        for(let i=0;i<4;i++)for(const joint of ['root','knee','ankle','toe']){
          const jump=distance(legs[i][joint],prev.legs[i][joint]);
          assert.ok(jump<.1+6*(t-prev.t),joint+' jumps at '+t+' ms');
        }
      }
      frames.push({t,travel:state.travel,legs});
    }
    for(let i=0;i<4;i++)checkLeg(frames,i);
    for(const fore of [true,false]){
      const pair=frames[0].legs.filter(l=>l.fore===fore);
      assert.equal(pair.length,2);assert.notEqual(pair[0].near,pair[1].near);
      const offset=frames.filter(({legs})=>legs.filter(l=>l.fore===fore && l.planted).length===1);
      assert.ok(offset.length>frames.length*.01,'left and right land separately');
    }
    const heights=frames.map(({legs})=>legs.reduce((sum,l)=>sum+l.root.y,0)/4);
    assert.ok(span(heights)>.25,'the trunk transfers weight with the gait');
  });
}

test('a live drag decelerates without skating, rests under load and resumes without a hoof jump',()=>{
  for(const skin of ZodiacMotion.skins){
    const motion=new ZodiacMotion(skin,0),contacts=[];
    let previous,rest,lifted=false;
    for(let t=0;t<=2080;t+=4){
      if(t%16===0 && (t<=960 || t>=1600)){
        motion.input({dx:-4,vx:-250,buttons:1,dragging:true},t);
      }
      const state=motion.sample(t);
      assert.equal(state.event,'drag');
      const {legs}=solve(skin,state);
      if(t===1320)rest=legs;
      for(const [i,{toe,planted}] of legs.entries()){
        if(planted){
          const x=toe.x-state.travel;
          contacts[i]??={x,y:toe.y};
          assert.ok(distance({x,y:toe.y},contacts[i])<.15,skin+' slipped in stance at '+t+' ms');
        }else contacts[i]=null;
        if(previous){
          assert.ok(distance(toe,previous[i].toe)<14,skin+' hoof jumped at '+t+' ms');
        }
        if(rest && t<1600)assert.ok(distance(toe,rest[i].toe)<.15,skin+' failed to settle');
        if(t>=1600 && rest[i].toe.y-toe.y>3)lifted=true;
      }
      previous=legs;
    }
    assert.ok(lifted,skin+' must lift a hoof once dragging resumes');
  }
});

test('the overlay accepts only confirmed operations while an active carving is visible',()=>{
  const sent=[],theme={prefersReducedMotion:false};
  const view=new CursorImage({nativeTheme:theme});
  view.win={isDestroyed:()=>false,webContents:{send:(...args)=>sent.push(args)}};
  view.config={coat:'sheep'};
  assert.equal(view.receipt('click'),false);
  for(const key of ['folded','dragging']){
    view[key]=true;assert.equal(view.receipt('copy'),false);view[key]=false;
  }
  theme.prefersReducedMotion=true;
  assert.equal(view.receipt('copy'),false);
  theme.prefersReducedMotion=false;
  assert.equal(view.receipt('copy'),true);
  assert.equal(view.receipt('copy'),false);
  assert.deepEqual(sent,[['cursor-image:receipt','copy']]);
});

test('a slow walk never starts backwards or drifts to centre after the final contact',()=>{
  const display={id:1,scaleFactor:1,bounds:{x:0,y:0,width:1440,height:960}};
  for(const size of [48,72,128])for(const sign of [-1,1]){
    const point={x:710,y:465};
    let prev=followZodiac(point,display,{size},null,16);
    for(let i=0;i<214;i++){
      point.x+=sign;
      const pos=followZodiac(point,display,{size},prev,16);
      assert.ok(sign*(pos.x-prev.x)>=.74,'walk must progress even at a slow start');
      prev=pos;
    }
    const final=prev;
    for(let i=0;i<60;i++){
      prev=followZodiac(point,display,{size},prev,16);
      assert.equal(prev.x,final.x);
      assert.equal(prev.y,final.y);
      assert.equal(prev.moving,false);
    }
  }
});

test('visible arc stays inside the monitor without covering the hotspot at edges and drag reversals',()=>{
  const bounds={x:-1440,y:-25,width:1440,height:900};
  const display={id:2,scaleFactor:1.5,bounds};
  for(const size of [54,72,90,108,144,180])for(const dragging of [true,false]){
    let last;
    for(let i=0;i<720;i++){
      const point={x:-720+Math.round(719*Math.cos(i*.023)),y:425+Math.round(449*Math.sin(i*.043))};
      last=followZodiac(point,display,{size},last,10,dragging);
      assert.ok(last.x>=bounds.x && last.x+size<=0 && last.y>=bounds.y && last.y+size<=875);
      const r=Math.hypot(last.x+size/2-point.x,last.y+size/2-point.y);
      assert.ok(r>=size*.39);
      assert.ok(Math.abs(last.reach-r*512/size)<1e-6);
    }
  }
});

test('a full circle has the same radius in every direction and faces the actual pointer',()=>{
  const display={id:7,scaleFactor:1.25,bounds:{x:-1440,y:-25,width:1440,height:900}};
  for(const size of [54,72,90,108,144,180]){
    let p,point;
    const visited=new Set();
    for(let i=0;i<361;i++){
      const a=i*Math.PI/90;
      point={x:-720+160*Math.cos(a),y:425+160*Math.sin(a)};
      p=followZodiac(point,display,{size},p,10);
      const x=p.x+size/2-point.x,y=p.y+size/2-point.y;
      const r=Math.hypot(x,y);
      assert.ok(Math.abs(r-(.425*size+4))<1e-6);
      assert.ok(Math.abs(Math.cos(p.bearing)*r-x)<1e-6 && Math.abs(Math.sin(p.bearing)*r+y)<1e-6);
      visited.add((Math.round(Math.atan2(y,x)*12/Math.PI)+24)%24);
    }
    assert.equal(visited.size,24);
    const far=p.radius;
    for(let i=0;i<30;i++)p=followZodiac(point,display,{size},p,16,true);
    assert.ok(p.radius<far && !p.moving);
  }
});

test('pushing uses the projected rim through the rear view and never moves the native pointer',()=>{
  const bounds={x:-1440,y:0,width:1440,height:900},display={bounds,id:4,scaleFactor:1.5};
  for(const skin of zodiac)for(const size of [54,72,90,108,144,180]){
    const point=Object.freeze({x:-800,y:500});
    let before;
    for(let i=0;i<=360;i++){
      const bearing=i*Math.PI/180;
      const last=followZodiac(point,display,{size},null,16,true);
      const p=followZodiac(point,display,{size},{...last,bearing},16,true);
      const shift=contactOffset(p,null,1,100,bounds,skin);
      const x=p.x+shift.x+size/2-point.x,y=p.y+shift.y+size/2-point.y;
      if(before)assert.ok(Math.hypot(x-before.x,y-before.y)<Math.max(2,2*size/108),'discontinuous push at '+i);
      if(i===270)assert.ok(Math.abs(y-(skin==='horse'?102:117)*size/512-5.5)<.01);
      if(i===0)assert.ok(Math.abs(x-(skin==='horse'?206:208)*size/512-5.5)<.01);
      before={x,y};
    }
  }
});
