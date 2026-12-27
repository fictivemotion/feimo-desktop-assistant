'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const A=require('../renderer/cursor-image/atlas');
const {Controller,indexAt}=require('../renderer/cursor-image/atlas/controller');
const {Cache,crop}=require('../renderer/cursor-image/atlas/cache');
const contacts=require('../renderer/cursor-image/atlas/contacts.json');
const margins=require('../renderer/cursor-image/atlas/margins');
const tau=2*Math.PI;
const next=()=>new Promise(resolve=>setImmediate(resolve));

test('rig layout covers the 292,032 authored frames and all camera cuts',()=>{
  assert.deepEqual(A.ids,'mouse ox tiger rabbit dragon snake horse sheep monkey rooster dog pig'.split(' '));
  assert.deepEqual(A.keys,'idle walk run dragWalk turn left right both stretch drop roll wheelDown sit lie sleep wake purr dizzy meow loading delete undo copy paste'.split(' '));
  assert.equal(A.identify('zodiac-dragon'),'dragon');
  for(const name of ['horse','cat','zodiac-../dog','shiba','zodiac-toString','zodiac-sheep.png',null])
    assert.equal(A.hasSkin(name),false);
  for(const args of [['../','idle',0],['mouse','constructor',6],['dog','left',24],['ox','walk',.25]])
    assert.throws(()=>A.url(...args),RangeError);
  const urls=new Set();
  let total=0,source=0,cached=0;
  for(const id of A.ids){
    assert.equal(contacts[id].length,24);
    assert.equal(margins[id].length,24);
    for(const [i,key] of A.keys.entries()){
      const a=A.actions[key];
      assert.equal(a.frames,a.framesMain+16);
      assert.equal(a.mainStart,8);
      assert.equal(a.rows,Math.ceil(a.frames/8));
      assert.equal(margins[id][i].length,96);
      for(let v=0;v<24;v++){
        const url=A.url(id,key,v);
        assert.equal(url,'feimo-zodiac://atlas/'+id+'/'+key+'/v'+String(v).padStart(2,'0')+'.webp');
        urls.add(url);
        assert.equal(A.heading((v-24)*tau/24),v);
        const {x,y,w,h}=crop(id,key,v);
        assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=256&&y+h<=256);
        total+=a.frames;
        source+=256**2*a.rows*8;
        cached+=w*h*a.rows*8;
      }
    }
  }
  assert.equal(urls.size,6912);
  assert.equal(total,292032);
  assert.ok(cached/source<.5);
});

test('entry and exit clips stay in range, no transition frames during stride loops',()=>{
  for(const key of A.keys){
    const spec=A.actions[key],observed=new Set();
    for(let ms=0;ms<2000;ms++){
      const f=indexAt(key,ms,spec.loopMain?undefined:2000,(ms%1000)/1000);
      assert.ok(f>=0&&f<spec.frames&&Number.isInteger(f),key);
      if(spec.loopMain&&ms>=480)assert.ok(f>=8&&f<8+spec.framesMain,key);
      observed.add(f);
    }
    assert.ok(observed.size>=Math.min(16,spec.framesMain),key);
  }
});

test('all mapped clips are reachable from actual pointer/receipt/idle sequences on each rig',()=>{
  for(const skin of A.skins){
    const found=new Set();
    const run=(events)=>{
      const c=new Controller(skin);
      for(const [ms,data] of events){
        if(data)c.input(data,ms);
        const s=c.sample(ms);
        found.add(s.key);
        assert.ok(s.frame<A.actions[s.key].frames&&s.frame>=0);
      }
    };
    run([[0],[3200],[8300],[14000],[21500],[26000],[26050,{dx:5}]]);
    run([[0,{dx:10}],[12,{dx:10}],[24,{dx:-10}]]);
    run([[0,{dx:18}],[40,{dx:38}],[82,{dx:56}]]);
    run([[0,{buttons:1}],[280],[300,{buttons:1,dragging:true,dx:8}],[420],[500,{buttons:0}]]);
    run([[0,{buttons:2}],[35,{buttons:0}],[70,{buttons:1}],[90,{buttons:0,doubleClick:true}]]);
    run([[1,{wheel:1}],[24,{wheel:-1}],[700,{busy:true}]]);
    run(['delete','copy','paste','undo'].map((receipt,i)=>[i*55,{receipt}]));
    for(const sign of [-1,1]){
      const c=new Controller(skin);
      for(let i=1;i<=128;i++){
        const a=sign*i*tau/64,b=sign*(i-1)*tau/64;
        c.input({dx:65*(Math.cos(a)-Math.cos(b)),dy:65*(Math.sin(a)-Math.sin(b))},i*16);
        const s=c.sample(i*16);found.add(s.key);
        if(i<128)assert.notEqual(s.key,'dizzy');
        else {assert.equal(s.key,'dizzy');assert.equal(s.spin,sign);}
      }
      c.input({buttons:1},2100);assert.equal(c.sample(2100).key,'left');
    }
    assert.deepEqual([...found].sort(),[...A.keys].sort(),skin);
  }
});

test('movement follows real travel, does not invent strides on window corrections or jump at 23→0',()=>{
  for(const skin of A.skins){
    const c=new Controller(skin);
    c.input({bearing:23*tau/24,dx:-4,size:112},0);
    let s=c.sample(16);
    assert.equal(s.view,23);const p=s.phase;
    assert.ok(p>0&&p<.3);
    c.input({bearing:.04,dx:0,advance:0},24);
    s=c.sample(66);
    assert.equal(s.view,0);
    assert.ok(s.phase>=p&&s.phase<.35);
    c.input({bearing:Math.PI,dx:12,advance:0},410);
    s=c.sample(460);
    const phase=s.phase;
    c.input({dx:8,advance:0},470);assert.equal(c.sample(500).phase,phase);
    assert.equal(c.sample(650).key,'idle');
    c.input({buttons:1,dragging:true,dx:10},670);
    assert.equal(c.sample(683).key,'dragWalk');
    assert.equal(c.sample(890).key,'stretch');
    c.input({buttons:0},912);
    assert.equal(c.sample(915).key,'drop');
    assert.equal(c.sample(920,true).next,Infinity);
    c.input({reset:true,yarn:false,bearing:Math.PI},990);
    assert.equal(c.sample(4350).key,'idle');
    assert.equal(c.sample(4450).view,12);
  }
});

test('projected contacts stay inside a negative-coordinate display at every corner and scale',()=>{
  const bounds={x:-1920,y:-160,width:1920,height:1080};
  for(const skin of A.skins)for(const size of [24,72,180])for(const pos of [[-1920,-160],[-1,-160],[-1,919],[-1920,919],[-900,240]]){
    const [px,py]=pos;
    for(let i=0;i<24;i++){
      const bearing=i*tau/24,r=size*.425+4;
      const x=Math.max(bounds.x,Math.min(-size,px-size/2+Math.cos(bearing)*r));
      const y=Math.max(bounds.y,Math.min(920-size,py-size/2-Math.sin(bearing)*r));
      for(const side of [1,-1])for(const push of [0,.5,1]){
        const shift=A.contactOffset({x,y,size,bearing,px,py},{down:0,up:Infinity,side},push,100,bounds,skin);
        assert.ok(x+shift.x>=-1920&&x+shift.x+size<=.001);
        assert.ok(y+shift.y>=-160&&y+shift.y+size<=920.001);
      }
    }
  }
});

test('decoder keeps atlas bytes bounded and releases in-flight images on skin or entitlement changes',async()=>{
  let live=0,peak=0,active=0,maxActive=0;
  const read=async(id,key,view)=>{
    active++;maxActive=Math.max(maxActive,active);await next();active--;
    if(key==='loading')throw Object.assign(new Error('denied'),{status:403});
    live++;peak=Math.max(peak,live);
    return {image:{width:1024,height:1024,close(){live--;}}};
  };
  let reason;
  const cache=new Cache('rabbit',v=>{reason=v;},read,12*1024*1024);
  const req=(key,view)=>cache.focus({key,view,heading:view*tau/24});
  for(let i=0;i<40;i++){req('walk',i%24);await next();await next();}
  assert.ok(maxActive<=3&&peak<=4);
  assert.ok(cache.bytes<=12*1024*1024);
  req('loading',0);await next();await next();await next();
  assert.equal(reason,'revoked');assert.equal(cache.disposed,true);
  assert.equal(live,0);assert.equal(cache.bytes,0);
  const late=new Cache('dog',()=>assert.fail('late completion'),read);
  late.focus({key:'idle',view:0});late.dispose();
  await next();await next();
  assert.equal(live,0);assert.equal(late.entries.size,0);
});
