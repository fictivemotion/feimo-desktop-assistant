'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {TextAvoidance,textProbe}=require('../lib/cursor-image-avoid');

function events() {
  const a=new TextAvoidance();
  const step=(now,left=false,text=false,x=50,y=80)=>{
    a.sample(now,{x,y},left,text);
    return a.hidden;
  };
  return {a,step};
}

test('55 ms hover and 260 ms leave delays absorb transitions between text controls',()=>{
  const {a,step}=events();
  assert.equal(step(0,false,true),false);assert.equal(step(54,false,true),false);
  assert.equal(step(55,false,true),true);
  assert.equal(a.progress(55),0);assert.equal(a.progress(155),0.5);assert.equal(a.progress(255),1);
  assert.equal(a.progress(155,true),1);
  assert.equal(step(300),true);assert.equal(step(559),true);
  assert.equal(step(565,false,true),true);assert.equal(step(600),true);
  assert.equal(step(860),false);
  assert.equal(a.progress(860),1);assert.equal(a.progress(1125),0);assert.equal(a.progress(860,true),0);
});

test('left click in text persists until the next short release, then re-arms only after leaving text',()=>{
  const {a,step}=events();
  assert.equal(step(0,true,true),true);assert.equal(step(20),true);
  assert.equal(step(900),true);assert.equal(a.locked,true);
  assert.equal(step(1100,true,true),true);assert.equal(step(1150,false,true),false);
  assert.equal(step(2050,false,true),false);assert.equal(step(2500),false);
  assert.equal(step(2740,false,true),false);assert.equal(step(2940,false,true),false);
  assert.equal(step(3000),false);assert.equal(step(3260),false);
  assert.equal(step(3300,false,true),false);assert.equal(step(3355,false,true),true);
});

test('600 ms manual hold toggles once and survives clicks, a drag and leaving the text',()=>{
  const {a,step}=events();
  assert.equal(step(0,true),false);assert.equal(step(599,true),false);
  assert.equal(step(600,true),true);assert.equal(a.manual,true);
  assert.equal(step(1300,true),true);assert.equal(step(1340),true);
  step(1400,true,true);assert.equal(step(1510,false,true),true);
  assert.equal(step(2300),true);
  step(2400,true);assert.equal(step(2440,true,true,64),true);assert.equal(a.dragging,false);
  assert.equal(step(2470,true,false,50),true);assert.equal(a.dragging,false);
  assert.equal(step(3100),true);assert.equal(a.manual,true);
  step(3400,true,true);assert.equal(step(3999,true,true),true);
  assert.equal(step(4000,true,true),false);assert.equal(a.manual,false);
  assert.equal(step(5010,true,true),false);assert.equal(step(5080,false,true),false);
  assert.equal(step(5700,false,true),false);
  assert.equal(step(6000),false);assert.equal(step(6260),false);
  step(6300,false,true);assert.equal(step(6355,false,true),true);
});

test('text drags stay automatic and a deliberate hold can upgrade automatic hiding',()=>{
  const {a,step}=events();
  assert.equal(step(0,true),false);assert.equal(step(15,true,true,57),false);assert.equal(a.dragging,true);
  assert.equal(step(550,false,false,57),true);assert.equal(a.manual,false);
  assert.equal(a.locked,true);
  assert.equal(step(1200,true),true);assert.equal(step(1300),false);
  step(1400);step(1700,false,true);assert.equal(step(1760,false,true),true);
  step(1900,true,true);assert.equal(step(2510,false,true),true);
  assert.equal(a.manual,true);assert.equal(step(3300),true);
  step(3400,true);assert.equal(step(4020),false);
  assert.equal(a.manual,false);
});

test('regular clicks do not hide, late caret at release counts and animation reverses continuously',()=>{
  const {a,step}=events();
  assert.equal(step(0,true),false);assert.equal(step(91),false);
  assert.equal(step(120,true),false);assert.equal(step(140,false,true),true);
  step(204,true,true);assert.equal(step(236,false,true),true); // double-click selection
  const progress=a.progress(275);
  step(248,true,true,100);assert.equal(step(275,false,true,100),false);assert.equal(a.progress(275),progress);
  assert.equal(a.progress(550),0);
  assert.equal(typeof textProbe(),'function');
});

test('a selection reveals the cat on the first five-pixel frame and folds it back on release',()=>{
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
  assert.equal(step(2100,true),true);assert.equal(a.manual,true);
});

test('a drag interrupts an unfinished fold, and a prior manual hold still wins',()=>{
  const {a,step}=events();
  step(0,true,true);
  assert.ok(a.progress(90)>0 && a.progress(90)<1);
  assert.equal(step(90,true,true,61),false);
  assert.equal(a.progress(90),0);
  assert.equal(step(300,false,true,61),true);
  step(500,true,true);step(1100,true,true);
  assert.equal(a.manual,true);
  assert.equal(step(1115,true,true,90),false);assert.equal(a.dragging,true);
  assert.equal(a.manual,false);
  assert.equal(step(1140,false,false,90),true);
  step(1200,true,true);step(1810,true,true);step(1820,false,true);
  assert.equal(a.manual,true);
  step(1850,true);step(1860,true,true,57);
  assert.equal(step(2300,true,true),true);assert.equal(a.dragging,false);
  assert.equal(step(2400),true);assert.equal(a.manual,true);
  step(2500,true);assert.equal(step(3100,true),false);assert.equal(step(3150),false);
});
