'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {GameMode} = require('../lib/game-mode');
const {CaptureHost} = require('../lib/capture-host');

function fixture(){
  const live=new Set(), changes=[];
  let current=0;
  const mode=new GameMode({
    probe:{sample:()=>({gamePid:current}),alive:id=>live.has(id)},
    change:value=>changes.push(value),
  });
  const foreground=pid=>{current=pid;if(pid)live.add(pid);mode.poll();};
  return {mode,changes,foreground,live};
}
test('fullscreen game persists through alt-tab and closes when the last game exits',()=>{
  const {mode,changes,foreground,live}=fixture();
  foreground(0);foreground(1);foreground(1);foreground(0);
  foreground(2);live.delete(1);foreground(0);
  assert.deepEqual(changes,[true]);
  live.clear();mode.poll();
  assert.deepEqual(changes,[true,false]);
});
test('manual exit is respected until that game quits, even when returning from desktop',()=>{
  const {mode,changes,foreground,live}=fixture();
  foreground(7);foreground(0);mode.toggle();foreground(7);foreground(0);foreground(7);
  assert.deepEqual(changes,[true,false]);
  live.clear();foreground(0);foreground(7);
  assert.deepEqual(changes,[true,false,true]);
});
test('manual start before a game, manual re-entry, and manual-only mode',()=>{
  const {mode,changes,foreground,live}=fixture();
  mode.toggle(); foreground(0);mode.toggle();
  mode.toggle(); foreground(4);mode.toggle();foreground(4);mode.toggle();
  live.clear();foreground(0);
  assert.deepEqual(changes,[true,false,true,false,true,false]);
  mode.probe=null;mode.toggle();mode.poll();assert.equal(mode.active,true);mode.toggle();
});
test('game mode stops middle hold and cancels a pending clipboard popup',async t=>{
  let resolve,opened=0;
  const h=new CaptureHost({settings:{get:()=>({})},electron:{screen:{getCursorScreenPoint:()=>({x:30,y:40}),getDisplayNearestPoint:()=>({workArea:{x:0,y:0,width:600,height:600}})}}});
  h.startPointer=()=>{};
  h.window=()=>({isDestroyed:()=>false,on(){},hide(){},loadFile:()=>new Promise(done=>{resolve=done}),showInactive:()=>opened++});
  const flight=h.showClipboard();
  h.setGameMode(true);resolve();await flight;
  h.showClipboard=async()=>{opened++;};
  const sample=(middle,t)=>h.samplePointer({middle,cursor:()=>({x:1,y:1})},t);
  sample(true,0);sample(true,600);h.setGameMode(false);sample(true,1500);
  assert.equal(opened,0);sample(false,1550);sample(true,1600);sample(true,2200);assert.equal(opened,1);
});
