'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {CursorCat,normalize}=require('../lib/cursor-cat');
const {DeleteHop}=require('../lib/cursor-image');

test('Existing cursor skins opt in to the dot and edit gesture and retain explicit opt-outs',()=>{
  assert.equal(normalize().dot,true);
  assert.equal(normalize({enabled:true,skin:'sheep'}).avoidText,true);
  assert.equal(normalize({avoidText:false}).avoidText,false);
  assert.equal(normalize({skin:'sheep',enabled:true}).jump,true);
  assert.equal(normalize({dot:false}).dot,false);
  assert.equal(normalize({jump:false}).jump,false);
});
test('Delete: one continuous hop per physical press, one queued and no held-key stutter',()=>{
  const h=new DeleteHop();
  const track=Array.from({length:450},(_,t)=>h.sample(t,true));
  assert.equal(Math.max(...track),14);assert.equal(track[300],0);
  assert.ok(track.slice(300).every(v=>v===0));
  assert.ok(track.slice(1).every((v,i)=>Math.abs(v-track[i])<0.31));
  h.sample(500,false);h.sample(520,true);h.sample(552,false);
  assert.equal(h.sample(660,true),14);h.sample(690,false);
  assert.equal(Math.abs(h.sample(820,false)),0);assert.equal(h.sample(960,false),14);
  assert.equal(h.sample(1121,false),0);
});
function create(t){
  const image={win:null,async show(s){this.win={};this.jump=s.jump;this.avoidText=s.avoidText},hide(){this.win=null}};
  const theme={enabled:false,async enable(){this.enabled=true},async disable(){this.enabled=false}};
  let saved;
  const settings={get:(_,d)=>d,set:(k,s)=>saved=s};
  const c=new CursorCat({dir:'.',image,theme,settings});
  c.start(false);t.after(()=>c.stop());
  return {image,theme,c,set:patch=>c.command({action:'set',patch}),saved:()=>saved};
}
test('Avoidance survives denied selections, suspension and resume',async t=>{
  const {image,c,set,saved}=create(t);
  await set({enabled:true});
  assert.equal(image.avoidText,true);
  await set({avoidText:false});
  assert.ok(image.win&&!image.avoidText);
  c.suspend('game',true);await c.pending;
  await assert.rejects(set({skin:'dragon'}),/请选择可用的皮肤/);assert.equal(image.win,null);
  await set({skin:'horse'});assert.equal(image.win,null);
  c.suspend('game',false);await c.pending;
  assert.equal(saved().skin,'horse');
  assert.equal(image.avoidText,false);
  await set({avoidText:true});
  assert.ok(saved().avoidText&&image.avoidText);
});
test('Pointer session follows desktop pause, game/capture, skin, gesture, exit and explicit opt-out',async t=>{
  const {image,theme,c,set}=create(t);
  await set({enabled:true});assert.ok(image.win&&theme.enabled);
  c.suspend('desktop',true);await c.pending;assert.ok(!theme.enabled&&!image.win);
  c.suspend('desktop',false);await c.pending;assert.ok(theme.enabled);
  c.suspend('game',true);await c.pending;assert.ok(!theme.enabled&&!image.win);
  c.suspend('capture',true);c.suspend('game',false);await c.pending;assert.ok(!theme.enabled);
  c.suspend('capture',false);await c.pending;assert.ok(theme.enabled);
  await set({dot:false,jump:false,skin:'sheep'});assert.ok(!theme.enabled&&!image.jump);
  await set({dot:true});assert.ok(theme.enabled);await c.stop();assert.ok(!theme.enabled&&!image.win);
});
test('A pointer theme conflict never disables the cat or repeats itself on resume',async t=>{
  const {theme,image,c,set,saved}=create(t);
  theme.enable=async()=>{throw Error('快捷键占用')};
  const state=await set({enabled:true});
  assert.match(state.error,/快捷键/);assert.ok(image.win&&state.running);assert.equal(saved().dot,false);
  c.suspend('lock',true);c.suspend('lock',false);await c.pending;assert.equal(c.state().error,'');
});
test('black, cuju and pearl settings persist independently of the system pointer switch',async t=>{
  assert.equal(normalize({}).pointerStyle,'black');
  assert.equal(normalize({pointerStyle:'unsupported'}).pointerStyle,'black');
  const {set,theme,saved,c}=create(t), chosen=[];
  theme.enable=async function(style){chosen.push(style);this.enabled=true};
  await set({enabled:true,dot:false,pointerStyle:'pearl'});
  assert.equal(saved().pointerStyle,'pearl');assert.deepEqual(chosen,[]);
  await set({dot:true});
  assert.equal(chosen.at(-1),'pearl');
  await set({pointerStyle:'cuju'});assert.equal(chosen.at(-1),'cuju');
  await set({pointerStyle:'black'});assert.equal(chosen.at(-1),'black');
  await set({pointerStyle:'pearl'});
  c.suspend('game',true);await c.pending;assert.ok(!theme.enabled);
  c.suspend('game',false);await c.pending;
  assert.equal(chosen.at(-1),'pearl');
  await set({dot:false});assert.equal(saved().pointerStyle,'pearl');
});
