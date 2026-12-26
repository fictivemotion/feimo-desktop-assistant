'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Motion}=require('../renderer/cursor-image/motion');
const {coats}=require('../renderer/cursor-image/kitten');
const {followKitten}=require('../lib/cursor-image');
const {normalize,CursorCat}=require('../lib/cursor-cat');


test('The kitten picker and renderer agree on four coats and preserve saved choices',async t=>{
  assert.equal(normalize().skin,'black');
  const skins=Object.keys(coats);
  assert.deepEqual(skins,['black','tabby','blue','tangerine']);
  const image={hide(){this.win=false},show(s){this.win=true;this.props=s}};
  const native={available:()=>false,stop(){},ready:false,current(){return null}};
  const prefs={enabled:true,skin:'ginger',zoom:125,dot:false};
  const settings={get:()=>prefs,set(){}};
  const cat=new CursorCat({dir:'.',image,settings,native});
  t.after(()=>cat.stop());
  assert.equal(cat.state().enabled,true);
  assert.equal(cat.state().skin,'tangerine');
  assert.equal(normalize({skin:'black'}).skin,'black');
  cat.start(true);
  await cat.pending;
  await cat.command({action:'set',patch:{skin:'tabby'}});
  cat.suspend('desktop',false);await cat.pending;
  for(const skin of skins){
    const state=await cat.command({action:'set',patch:{skin,yarn:false}});
    assert.equal(state.running,true);
    assert.equal(image.props.skin,skin);
    assert.equal(image.props.size,90);
    assert.equal(image.props.yarn,false);
    assert.ok(!native.ready);
  }
  cat.suspend('game',true);await cat.pending;assert.ok(!cat.state().running);
  cat.suspend('game',false);await cat.pending;assert.equal(image.props.skin,'tangerine');
});
test('Head leads the shoulders, footsteps change pace, non-moving cats sit, sleep and wake',()=>{
  for(const skin of Object.keys(coats)){
    const m=new Motion(skin);
    m.move({vx:520},0);
    let f=m.sample(16);
    assert.ok(f.neck>f.angle);
    for(let t=32;t<820;t+=16){m.move({vx:560},t);f=m.sample(t)}
    assert.ok(f.run>.98&&f.pace>.98&&Math.sin(f.angle)>.98);
    for(let t=820;t<=4280;t+=20)f=m.sample(t);
    assert.ok(f.seat>.98&&f.nap<.01);
    for(let t=4300;t<=10800;t+=70)f=m.sample(t);
    assert.ok(f.nap>.98&&f.pace<.01);
    m.move({click:1,buttons:1},10900);
    for(let t=10900;t<=11000;t+=10)f=m.sample(t);
    assert.ok(f.paw>.99);assert.ok(f.nap<.3);
    m.move({buttons:0},11010);
    assert.ok(m.sample(11140).stretch>.9);
  }
});
test('Wheel turns complete a single revolution, reduced motion disables moving poses',()=>{
  const m=new Motion('blue');
  m.move({wheel:-1},12);
  m.move({wheel:-1},176);
  const middle=m.sample(342);
  assert.ok(Math.abs(middle.spin+Math.PI)<1e-5);
  assert.ok(middle.roll>.99);
  assert.equal(m.sample(700).spin,0);
  m.move({hop:true},800);
  assert.equal(m.sample(921).hop,1);
  assert.deepEqual(m.sample(924,true),m.sample(2001,true));
});
test('Deliberate repeated changes of direction evoke a smile, jitter cannot trigger it',()=>{
  const m=new Motion('tangerine');
  for(let i=0;i<10;i++)m.move({vx:i%2?45:-45},i*80);
  assert.equal(m.sample(800).hug,0);
  for(let i=0;i<5;i++)m.move({vx:i%2?550:-550},900+i*128);
  assert.ok(m.sample(1650).hug>.9);
  assert.equal(m.sample(3700).hug,0);
});
test('The kitten fits all four corners, handles cross-monitor jumps and stabilizes at the hotspot',()=>{
  for(const scaleFactor of [1,1.25,1.5,2]){
    const display={id:2,scaleFactor,bounds:{x:-1920,y:-250,width:1920,height:1080}};
    for(const size of [54,72,90,108]){
      let last;
      for(const x of [-1919,-1,-480])for(const y of [-250,829,136]){
        for(let i=0;i<25;i++)last=followKitten({x,y},display,{size},last,16);
        assert.ok(last.x>=-1920&&last.x+size<=0&&last.y>=-250&&last.y+size<=830);
        assert.equal(last.moving,false);
        assert.ok(y>=last.y+size||y<=last.y);
      }
    }
  }
});

test('Upwards heading can turn in either direction, including slow drags with no click animation',()=>{
  for(const skin of Object.keys(coats)){
    let now=0,frame;
    const motion=new Motion(skin);
    for(const [vx,vy] of [[0,-500],[-430,0],[0,-190],[510,0],[0,14],[0,-23],[16,0]]){
      for(let j=0;j<28;j++){
        motion.move({vx,vy,buttons:1,dragging:true},now+=12);
        frame=motion.sample(now);
      }
      assert.ok((vx*Math.sin(frame.angle)+vy*Math.cos(frame.angle))/Math.hypot(vx,vy)>.98);
      assert.ok(frame.drag>.99);
    }
    for(let j=0;j<45;j++)frame=motion.sample(now+=16);
    assert.ok(frame.pace<.03 && frame.drag>.99 && Math.sin(frame.angle)>.99);
    motion.move({buttons:0},now);
    for(let j=0;j<32;j++)frame=motion.sample(now+=16);
    assert.ok(frame.drag<.001);
  }
});
