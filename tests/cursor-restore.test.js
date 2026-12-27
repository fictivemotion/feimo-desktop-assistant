'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {CursorImage,DeleteHop}=require('../lib/cursor-image');
const {TextAvoidance}=require('../lib/cursor-image-avoid');
const {skins}=require('../renderer/cursor-image/atlas');

test('cursor host consumes the restoring hold once and forwards the next ordinary gesture', t=>{
  let now=0;
  t.mock.method(performance,'now',()=>now);
  const display={bounds:{x:0,y:0,width:1920,height:1080},scaleFactor:1.25,id:1};
  assert.equal(skins.length,12);
  for(const coat of ['shiba','shepherd','tianyuan','collie',...skins,'']){
    const point={x:750,y:540};
    const screen={getCursorScreenPoint:()=>point,getDisplayNearestPoint:()=>display};
    const host=new CursorImage({screen});
    const poses=[];
    Object.assign(host,{
      win:{isDestroyed:()=>false,setBounds(){},webContents:{send(name,p){if(name==='cursor-image:pose')poses.push(p);}}},
      config:{coat,size:70,offset:20,follow:100,dot:true},buttons:0,hop:new DeleteHop(),
      avoid:new TextAvoidance(),readText:()=>false,readTyping:()=>false,lastMove:0,
    });
    const tick=(ms,buttons=0,alt=false)=>{
      now=ms;
      host.readButtons=()=>buttons;
      host.readAlt=()=>alt;
      try { host.tick(); } finally {clearTimeout(host.timer);}
    };
    tick(0);tick(75,1,true);tick(680,1,true);
    tick(920,1);tick(1800,1);tick(1820);tick(2100);
    assert.ok(host.avoid.manual && host.lastFold===1);
    poses.length=0;
    tick(2250,1);tick(2849,1);assert.ok(host.avoid.manual);
    tick(2850,1);tick(3150,1);tick(3600,1);
    assert.equal(host.buttons,1,'probe retains physical state');
    assert.ok(!host.avoid.manual && !host.folded && host.lastFold===0,coat);
    point.x+=18;tick(3750,1);tick(3800);
    assert.ok(poses.length>0);
    assert.ok(poses.every(p=>!(p.buttons&1)&&!(p.click&1)&&!p.dragging&&!p.doubleClick),'restore must not trigger play: '+coat);
    tick(3900,1);
    assert.equal(poses.at(-1).click,1);
    tick(4700,1);
    assert.equal(host.avoid.manual,false);
    point.x+=10;tick(4750,1);
    assert.ok(poses.at(-1).dragging);
    tick(4800);
  }
});
