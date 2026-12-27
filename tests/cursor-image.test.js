'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {CursorImage,followPoint} = require('../lib/cursor-image');
const display = {id:1, scaleFactor:1.25, bounds:{x:-1440,y:-180,width:1440,height:1080}};
const cfg = {size:64, offset:16, follow:65};

test('cursor sprite stays on the active display without covering the pointer',()=>{
  let previous=null;
  for(const x of [-1439,-1390,-1350,-1298,-1280,-51,-1,-38,-73,-84,-90,-115]) {
    for(const y of [-180,16,350,510,591,830,888]){
      previous=followPoint({x,y},display,cfg,previous,16);
      assert.ok(previous.x>=-1440 && previous.x+64<=0);
      assert.ok(previous.y>=-180 && previous.y+64<=900);
      assert.ok(x<previous.x||x>previous.x+64||y<previous.y||y>previous.y+64);
    }
  }
  const other={id:2,scaleFactor:2,bounds:{x:0,y:0,width:1920,height:1080}};
  const p=followPoint({x:2,y:200},other,cfg,previous,16);
  assert.equal(p.x,18);assert.equal(p.y,216);assert.equal(p.moving,false);
});

test('cursor follower uses per-second easing and remembers the side near a screen edge',()=>{
  const start=followPoint({x:-90,y:60},display,cfg,null,0);
  const edge=followPoint({x:-75,y:60},display,cfg,start,12);
  assert.equal(edge.left,true);
  assert.equal(followPoint({x:-90,y:60},display,cfg,edge,16).left,true);
  const slow=followPoint({x:-600,y:200},display,{...cfg,follow:1},start,16);
  const fast=followPoint({x:-600,y:200},display,{...cfg,follow:100},start,16);
  assert.ok(fast.x<slow.x);
  assert.equal(followPoint({x:-600,y:200},display,cfg,edge,16).left,false);
});

test('invalid cursor images never open a window',async()=>{
  const view=new CursorImage({});
  await assert.rejects(view.show({image:'https://invalid.example/cat.png'}),/PNG/);
  for(const skin of ['black','tabby','blue','tangerine','ginger'])await assert.rejects(view.show({skin}),/PNG/);
  view.hide();view.hide();
  assert.equal(view.win,null);assert.equal(view.timer,null);
});

test('each zodiac cursor has 18 transparent event poses and no obsolete renderer artwork',async()=>{
  const fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
  const root=path.join(__dirname,'..','renderer','cursor-image');
  assert.deepEqual(fs.readdirSync(root).filter(name=>/\.svg$|^kitten\.js$/i.test(name)),[]);
  const poses=['hover','move','dash','turn','click','double','right','hold','drag','drop',
    'wheelUp','wheelDown','delete','undo','copy','paste','rest','wake'];
  for(const skin of ['sheep','horse']){
    const dir=path.join(root,'zodiac',skin);
    const files=fs.readdirSync(dir).filter(name=>name.endsWith('.png')).sort();
    assert.deepEqual(files,poses.map(pose=>pose+'.png').sort(),skin);
    for(const name of files){
      const image=sharp(path.join(dir,name));
      const {format,width,height,hasAlpha}=await image.metadata();
      assert.deepEqual([format,width,height,hasAlpha],['png',512,512,true],skin+'/'+name);
      const alpha=await image.extractChannel('alpha').raw().toBuffer();
      assert.ok(alpha.includes(0)&&alpha.includes(255),skin+'/'+name+' must contain both artwork and transparency');
    }
  }
});

test('arc crossing a display boundary uses int32 coordinates, never negative zero',()=>{
  const {dipPixel}=require('../lib/cursor-image');
  assert.deepEqual([-.51,-.5,-.01,-0,0,.49,.5].map(dipPixel),[-1,0,0,0,0,0,1]);
});
