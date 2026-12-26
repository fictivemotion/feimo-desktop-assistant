'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {presentation,Visibility}=require('../lib/island-visibility'),{IslandHost}=require('../lib/island-host'),{Feedback}=require('../lib/feedback');
test('outside click clears a busy capsule hover without hiding the active sprite',()=>{let refreshed=0;const h={settings:{get:()=>({mode:'island'})},expanded:false,cursorInside:()=>false,persistent:()=>true,hasCards:()=>false,hoverCapsule:true,inputEditing:true,visibility:new Visibility(),win:{webContents:{send:()=>{}}},activity:()=>refreshed++,updateHit:()=>{},hide:()=>assert.fail('active sprite must remain')};h.visibility.hover=true;IslandHost.prototype.outsideClick.call(h);assert.equal(h.hoverCapsule,false);assert.equal(h.visibility.hover,false);assert.equal(h.inputEditing,false);assert.equal(refreshed,1);assert.equal(h.visibility.manual,false);});
test('top sprite size is bounded and message presence keeps the character beside its bubble',()=>{const {spriteSize}=require('../lib/island-visibility');assert.equal(spriteSize(undefined),90);assert.equal(spriteSize(2),24);assert.equal(spriteSize(500),180);assert.equal(spriteSize(113.3),113);assert.equal(presentation({sprite:true,card:true,hoverCapsule:true,edge:true}),'capsule');assert.equal(presentation({sprite:true,card:true,expanded:true}),'workbench');});
test('sprite presentation bridges hidden and capsule while expansion retains priority',()=>{assert.equal(presentation({idle:true,sprite:true}),'hidden');assert.equal(presentation({sprite:true}),'sprite');assert.equal(presentation({sprite:true,hoverCapsule:true}),'capsule');assert.equal(presentation({sprite:true,edge:true}),'sprite');assert.equal(presentation({sprite:true,expanded:true}),'workbench');assert.equal(presentation({sprite:false}),'capsule');});
test('automatic voice episode wakes sprite once; manual hiding survives ongoing voice polls',()=>{let voice={active:false};const sent=[],h={settings:{get:()=>({mode:'island'})},electron:{screen:{getCursorScreenPoint:()=>({x:0,y:500}),getPrimaryDisplay:()=>({workArea:{x:0,y:0,width:1000,height:800}})}},visibility:new Visibility(),music:{state:{playing:false}},getVoice:()=>voice,getSoundscape:()=>({playing:false}),hasCards:()=>false,persistent:()=>voice.active,cursorInside:()=>false,changed:()=>{},win:{webContents:{send:(c,v)=>sent.push([c,v])}}};IslandHost.prototype.activity.call(h);voice={active:true,id:'first'};IslandHost.prototype.activity.call(h);assert.equal(h.presentation,'sprite');h.visibility.hide();for(let i=0;i<10;i++)IslandHost.prototype.activity.call(h);assert.equal(h.presentation,'hidden');voice={active:true,id:'second'};IslandHost.prototype.activity.call(h);assert.equal(h.presentation,'sprite');h.hoverCapsule=true;IslandHost.prototype.activity.call(h);assert.equal(h.presentation,'capsule');h.hoverCapsule=false;IslandHost.prototype.activity.call(h);assert.equal(h.presentation,'sprite');});
test('music uses the top notification surface and the screen edge can open the capsule', () => {
 const bounds = { x: 0, y: 0, width: 1000, height: 800 };
 let cursorY = 400;
 const host = Object.assign(Object.create(IslandHost.prototype), {
  settings: { get: key => key === 'ui' ? { mode: 'island' } : {} },
  electron: { screen: { getCursorScreenPoint: () => ({ x: 500, y: cursorY }), getPrimaryDisplay: () => ({ bounds, workArea: bounds }) } },
  visibility: new Visibility(), music: { state: { playing: true } },
  persistent: () => true,
  hasCards: () => false, cursorInside: () => false, changed: () => {},
 });
 host.activity();
 assert.equal(host.presentation, 'sprite');
 cursorY = 0;
 host.activity();
 assert.equal(host.presentation, 'capsule');
 cursorY = 400;
 host.activity();
 assert.equal(host.presentation, 'sprite');
});
test('voice prelude acknowledgement is awaited and silent settings skip the prelude',async()=>{const messages=[],f=new Feedback({settings:{get:()=>({})},send:m=>messages.push(m)});f.voice('starting');let done=false;const task=f.beforeVoice().then(()=>done=true),cue=messages.at(-1);assert.equal(cue.type,'prelude');assert.equal(cue.cue,'pop');assert.equal(done,false);f.done(cue.id);await task;assert.equal(done,true);assert.equal(f.blocked,true);const muted=new Feedback({settings:{get:()=>({enabled:false})},send:()=>assert.fail()});await muted.beforeVoice();});
