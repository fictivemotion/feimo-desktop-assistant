'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {TextAvoidance,textProbe}=require('../lib/cursor-image-avoid');

function probeFixture() {
  const ptr=process.arch==='ia32'?4:8;
  const source={
    x:-246,y:88,shape:12,beam:21,visible:true,
    window:101,focus:102,caret:false,classes:{},
  };
  function handle(buf,at,value) {
    if(ptr===8)buf.writeBigUInt64LE(BigInt(value),at);
    else buf.writeUInt32LE(value,at);
  }
  const read=textProbe({
    load:()=>source.beam,
    cursor(buf) {
      assert.equal(buf.readUInt32LE(0),16+ptr);
      buf.writeUInt32LE(+source.visible,4);handle(buf,8,source.shape);
      buf.writeInt32LE(source.x,8+ptr);buf.writeInt32LE(source.y,12+ptr);
      return true;
    },
    thread(bufId,buf) {
      assert.equal(bufId,0);assert.equal(buf.readUInt32LE(0),24+6*ptr);
      handle(buf,8+ptr,source.focus);handle(buf,8+5*ptr,source.caret?250:0);
      [12,6,13,24].forEach((v,i)=>buf.writeInt32LE(v,8+6*ptr+4*i));
      return true;
    },
    hit(coords) {
      assert.equal(Number(BigInt.asIntN(32,coords)),source.x);
      assert.equal(Number(coords>>32n),source.y);
      return source.window;
    },
    name(hwnd,out) {
      const name=source.classes[hwnd]||'ApplicationFrameWindow';
      out.write(name,0,'utf16le');return name.length;
    },
    screen(hwnd,point) {
      assert.equal(Number(hwnd),250);
      point.writeInt32LE(point.readInt32LE(0)-260,0);
      point.writeInt32LE(point.readInt32LE(4)+64,4);
      return true;
    },
  });
  return {read,source};
}

test('native probe follows replacement I-beams without requiring a mouse press',()=>{
  const {source,read}=probeFixture();
  assert.equal(read(false,0),false);
  source.shape=source.beam=42;
  assert.equal(read(false,10),true);
  source.shape=12;
  assert.equal(read(false,15),false);
});
test('native Win32 editors avoid over their entire area even with a custom cursor',()=>{
  const {source,read}=probeFixture();
  for(const [i,name] of ['Edit','RichEdit20W','RICHEDIT50W','RichEditD2DPT','WindowsForms10.EDIT.app.0','Scintilla'].entries()) {
    source.classes[++source.window]=name;
    assert.equal(read(false,i*50),true,name);
  }
  source.classes[source.focus]='Edit';source.window=200;
  assert.equal(read(false,600),false,'focus alone must not fold a distant pointer');
  assert.equal(read.focused,true);
});
test('a caret near a hovering cursor or an OS-hidden cursor works on a negative monitor',()=>{
  const {source,read}=probeFixture();
  source.caret=true;
  assert.equal(read(false,0),true);
  source.visible=false;
  assert.equal(read(false,40),true);
  source.x=-165;
  assert.equal(read(false,90),false);
  assert.equal(read.focused,true);
  source.caret=false;
  assert.equal(read(false,130),false);
  assert.equal(read.focused,false);
});

function events() {
  const a=new TextAvoidance();
  const step=(now,left=false,text=false,x=50,y=80,typing=false,manual=false)=>{
    a.sample(now,{x,y},left,text,typing,manual);
    return a.hidden;
  };
  const chord=(now,text=false,x=50,y=80,typing=false)=>step(now,true,text,x,y,typing,true);
  return {a,step,chord};
}

test('text entry starts the fold immediately, 260 ms grace bridges adjacent controls',()=>{
  const {a,step}=events();
  assert.equal(step(0,false,true),true);assert.equal(step(54,false,true),true);
  assert.equal(a.progress(0),0);assert.equal(a.progress(100),0.5);assert.equal(a.progress(200),1);
  assert.equal(a.progress(100,true),1);
  assert.equal(step(300),true);assert.equal(step(559),true);
  assert.equal(step(565,false,true),true);assert.equal(step(600),true);
  assert.equal(step(860),false);
  assert.equal(a.progress(860),1);assert.equal(a.progress(1125),0);assert.equal(a.progress(860,true),0);
});

test('clicks and double clicks in an editor never disable avoidance or latch it on leaving',()=>{
  const {a,step}=events();
  assert.equal(step(0,true,true),true);assert.equal(step(20,false,true),true);
  assert.equal(step(900,false,true),true);
  assert.equal(step(1100,true,true),true);assert.equal(step(1150,false,true),true);
  assert.equal(step(1190,true,true),true);assert.equal(step(1230,false,true),true);
  assert.equal(step(2050,false,true),true);assert.equal(a.bypass,false);
  assert.equal(step(2500),true);assert.equal(step(2760),false);
  assert.equal(step(3000,false,true),true);
});

test('typing away from the pointer wins over an explicit hover override and ends automatically',()=>{
  const {a,step,chord}=events();
  assert.equal(step(0,false,false,50,80,true),true);
  assert.equal(step(900,false,false,85,80,true),true);
  assert.equal(step(1100),true);assert.equal(step(1360),false);
  chord(1400,true);chord(2100,true);step(2150,false,true);
  assert.ok(a.manual);
  chord(2200,true);chord(2820,true);step(2850,false,true);
  assert.ok(!a.manual && a.bypass && !a.hidden);
  assert.equal(step(2920,false,true,50,80,true),true);
  assert.ok(!a.bypass);assert.equal(step(3300,false,true),true);
  step(3500);assert.equal(step(3760),false);
});

test('600 ms Alt + primary hold toggles once and survives clicks, a drag and leaving the text',()=>{
  const {a,step,chord}=events();
  assert.equal(chord(0),false);assert.equal(chord(599),false);
  assert.equal(chord(600),true);assert.equal(a.manual,true);
  assert.equal(chord(1300),true);assert.equal(step(1340),true);
  assert.equal(a.press,null);
  step(1400,true,true);assert.equal(step(1510,false,true),true);
  assert.equal(step(2300),true);
  step(2400,true);assert.equal(step(2440,true,true,64),true);assert.equal(a.dragging,false);
  assert.equal(step(2470,true,false,50),true);assert.equal(a.dragging,false);
  assert.equal(step(3100),true);assert.equal(a.manual,true);
  chord(3400,true);assert.equal(chord(3999,true),true);
  assert.equal(chord(4000,true),false);assert.equal(a.manual,false);
  assert.equal(chord(5010,true),false);assert.equal(step(5080,false,true),false);
  assert.equal(step(5700,false,true),false);
  assert.equal(step(6000),false);assert.equal(step(6260),false);
  step(6300,false,true);assert.equal(step(6355,false,true),true);
});

test('text drags stay automatic and an Alt + primary hold can upgrade automatic hiding',()=>{
  const {a,step,chord}=events();
  assert.equal(step(0,true),false);assert.equal(step(15,true,true,57),false);assert.equal(a.dragging,true);
  assert.equal(step(550,false,false,57),true);assert.equal(a.manual,false);
  assert.equal(a.locked,true);
  assert.equal(step(1200,true),false);assert.equal(step(1300),false);
  step(1400);step(1700,false,true);assert.equal(step(1760,false,true),true);
  chord(1900,true);assert.equal(step(2510,false,true),true);
  assert.equal(a.manual,true);assert.equal(step(3300),true);
  chord(3400);assert.equal(step(4020),false);
  assert.equal(a.manual,false);
});

test('regular clicks do not hide, late caret at release counts and animation reverses continuously',()=>{
  const {a,step}=events();
  assert.equal(step(0,true),false);assert.equal(step(91),false);
  assert.equal(step(120,true),false);assert.equal(step(140,false,true),true);
  step(204,true,true);assert.equal(step(236,false,true),true); // double-click selection
  const progress=a.progress(275);
  step(248,true,false,100);assert.equal(step(275,false,false,100),false);assert.equal(a.progress(275),progress);
  assert.equal(a.progress(550),0);
  assert.equal(typeof textProbe(),'function');
});

test('a selection reveals the avatar on the first five-pixel frame and folds it back on release',()=>{
  const {a,step}=events();
  step(0,false,true);step(55,false,true);
  assert.equal(a.progress(300),1);
  assert.equal(step(320,true,true),true);
  assert.equal(step(335,true,true,54),true);
  assert.equal(a.dragging,false);
  assert.equal(step(350,true,true,53,84),false); // diagonal distance exactly five
  assert.equal(a.dragging,true);
  assert.equal(a.progress(350),0);assert.equal(a.progress(350,true),0);
  assert.equal(step(370,true,false,50),false); // crosses a gap and returns to the original point
  assert.equal(step(1450,true,true),false);
  assert.equal(a.dragging,true);assert.equal(a.manual,false);
  assert.equal(step(1500,false,true),true);
  assert.equal(a.dragging,false);assert.equal(a.progress(1500),0);
  assert.equal(a.progress(1600),.5);assert.equal(a.progress(1700),1);
  assert.equal(a.locked,true);assert.equal(a.manual,false);
  assert.equal(step(1900,true),true);assert.equal(step(1990),false);
});

test('a plain drag cannot latch a hover delay or become a hold after the pointer stops',()=>{
  const {a,step}=events();
  step(0,false,true);step(60,false,true);
  assert.equal(step(310),true); // text was left less than 260 ms ago
  assert.equal(step(325,true),true);
  assert.equal(step(345,true,false,55),false);assert.equal(a.dragging,true);
  assert.equal(step(420,true,true,114),false); // ordinary drag briefly passes over text
  assert.equal(step(950,true),false);assert.equal(a.dragging,true);
  assert.equal(step(1370),false);
  assert.equal(a.dragging,false);assert.equal(a.locked,false);assert.equal(a.manual,false);
  assert.equal(step(1500,true),false);assert.equal(step(2099,true),false);
  assert.equal(step(2100,true),false);assert.equal(a.manual,false);
});

test('a drag interrupts an unfinished fold, and a prior Alt + primary hold still wins',()=>{
  const {a,step,chord}=events();
  step(0,true,true);
  assert.ok(a.progress(90)>0 && a.progress(90)<1);
  assert.equal(step(90,true,true,61),false);
  assert.equal(a.progress(90),0);
  assert.equal(step(300,false,true,61),true);
  step(500,true,true);step(1100,true,true);
  assert.equal(a.manual,false);
  assert.equal(step(1115,true,true,90),false);assert.equal(a.dragging,true);
  assert.equal(a.manual,false);
  assert.equal(step(1140,false,false,90),true);
  chord(1200,true);chord(1810,true);step(1820,false,true);
  assert.equal(a.manual,true);
  step(1850,true);step(1860,true,true,57);
  assert.equal(step(2300,true,true),true);assert.equal(a.dragging,false);
  assert.equal(step(2400),true);assert.equal(a.manual,true);
  chord(2500);assert.equal(chord(3100),false);assert.equal(step(3150),false);
});

test('primary hold plays while visible and restores a manual fold on a fresh press',()=>{
  const {a,chord,step}=events();
  for(const t of [0,599,600,1200,30000]){
    a.sample(t,{x:50,y:80},true,false,false);
    assert.equal(a.manual,false);
    assert.equal(a.hidden,false);
    assert.equal(a.progress(t),0);
  }
  assert.equal(step(30100),false);
  chord(30200);assert.equal(chord(30800),true);step(30900);
  assert.equal(step(31000,true),true);
  assert.equal(step(31599,true),true);
  assert.equal(step(31600,true),false);
  assert.equal(a.manual,false);
  assert.equal(step(35000,true),false,'one toggle until release');
  assert.equal(step(35100),false);
});

test('a restore tolerates jitter and Alt changes, but rejects clicks and prior drags',()=>{
  const {a,chord,step}=events();
  chord(0);chord(620);
  assert.equal(step(2300,true),true,'releasing only Alt does not begin a second hold');
  step(2450);
  step(2500,true);assert.equal(step(3099),true);
  step(3200,true);step(3300,true,false,53,84);
  assert.equal(step(4120,true),true,'crossing and returning does not resume a drag');
  step(4150);
  step(4200,true);chord(4310);step(4450,true);
  assert.equal(step(4800,true,false,54),false,'Alt transitions do not reset a restore');
  chord(5500,false,80);assert.equal(a.dragging,false);
  assert.equal(step(6100,false,false,80),false);
  assert.equal(a.manual,false);
  chord(7000);assert.equal(chord(7600),true);step(7630);
  step(7700,true);assert.equal(step(8305),false,'button-up can be the first sample over 600 ms');
});

test('plain restore clears only the manual lock and respects typing and text selection',()=>{
  for(const typing of [false,true]) {
    const a=new TextAvoidance();
    const sample=(ms,left,text,active,alt=false,x=50)=>a.sample(ms,{x,y:80},left,text,active,alt,true);
    sample(0,true,false,false,true);sample(600,true,false,false,true);sample(650,false);
    sample(800,true,true,typing);sample(1450,true,true,typing);
    assert.ok(!a.manual && a.hidden && !a.bypass);
    sample(1520,true,false,typing,false,80);
    assert.ok(a.hidden && !a.dragging);
    sample(1610,false,false,false,false,80);
    assert.equal(a.hidden,true);
    sample(1880,false,false,false,false,80);
    assert.equal(a.hidden,false);
  }
});

test('a brief chord, a five-pixel pan or releasing Alt cannot start a manual fold',()=>{
  const {a,step,chord}=events();
  chord(0);assert.equal(step(599),false);
  chord(1000);chord(1050,false,53,84); // exactly five pixels
  assert.equal(chord(1650),false);
  assert.equal(a.dragging,true);
  assert.equal(step(1720),false);
  chord(2000);step(2180,true);
  assert.equal(chord(2600),false);
  assert.equal(step(3100,true),false,'Alt release cancels time already accumulated');
  assert.equal(step(3300,true),false);
  assert.equal(step(3450),false);
  chord(3500);assert.equal(chord(4100,false,54),true,'minor hand tremor is allowed');
  assert.equal(a.manual,true);
});

test('adding Alt late counts only the chord, and cannot convert a prior drag to a fold',()=>{
  const {a,step,chord}=events();
  step(0,true);assert.equal(step(4000,true),false);
  assert.equal(chord(4010),false);assert.equal(chord(4609),false);
  assert.equal(chord(4610),true);
  assert.equal(step(4720,true),true);
  assert.equal(chord(4810),true);assert.equal(chord(5590),true,'one toggle until primary release');
  step(5650);
  chord(5800);assert.equal(chord(6400),false);step(6450);
  step(6600,true,true);step(6700,true,true,70);
  assert.equal(chord(6800,true,70),false);assert.equal(chord(7800,true,70),false);
  assert.ok(a.dragging && !a.manual);
  assert.equal(step(7900,false,true,70),true);
  assert.equal(a.manual,false);
});

test('an explicit Alt + primary unlock never overrides active typing',()=>{
  const {a,step,chord}=events();
  chord(0);chord(600);step(640);
  chord(700,true);assert.equal(chord(1300,true,50,80,true),true);
  assert.equal(a.manual,false);assert.equal(a.bypass,false);
  assert.equal(step(1350,false,true),true);
  assert.equal(step(1400),true);
  assert.equal(step(1660),false);
});
