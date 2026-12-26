'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {gameNotice, dialogueBounds, prepareDialogue, noticeTimeout} = require('../lib/pet-game-notice');

test('mode notice follows the cat in DIP and switches sides at the top edge', () => {
  const area = {x:-1280, y:-400, width:1280, height:720};
  const cat = {x:-1100,y:70,width:180,height:90};
  const state = gameNotice(true);
  assert.deepEqual(dialogueBounds(cat,area,180,state), {x:-1084,y:27,width:148,height:40});
  assert.deepEqual(dialogueBounds({...cat,x:-1290,y:-384},area,90,state), {x:-1274,y:-291,width:148,height:40});
  assert.equal(dialogueBounds({...cat,x:-120},area,80,state).x,-154);
  assert.deepEqual(dialogueBounds(cat,area,165,{phase:'answer'}),{x:-1184,y:-101,width:348,height:165});
});

test('a second click or an Alt conversation supersedes the previous dismissal', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let value=gameNotice(true);
  assert.equal(value.text,'游戏模式已开启');
  const watch=()=>noticeTimeout(value,()=>value,()=>{value=null;});
  watch();
  t.mock.timers.tick(950);
  value=gameNotice(false);
  watch();
  t.mock.timers.tick(701);
  assert.equal(value.text,'游戏模式已关闭');
  t.mock.timers.tick(949);
  assert.equal(value,null);
  value=gameNotice(false);
  watch();value={phase:'listening'};
  t.mock.timers.tick(1650);
  assert.equal(value.phase,'listening');
});

test('the shared window is click-through only while showing game feedback',()=>{
  const events=[];
  const win={setIgnoreMouseEvents:value=>events.push(['pass',value]),setFocusable:value=>events.push(['focus',value])};
  prepareDialogue(win,{phase:'tools'});
  prepareDialogue(win,gameNotice(true));
  prepareDialogue(win,gameNotice(false));
  prepareDialogue(win,{phase:'answer'});
  assert.deepEqual(events,[['pass',true],['focus',false],['pass',false],['focus',true]]);
});
