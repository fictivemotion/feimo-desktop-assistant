'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { KeyboardPet } = require('../lib/keyboard-cat');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feimo-cat-mode-'));
  t.after(() => fs.rmSync(root, { recursive:true, force:true }));
  const calls = [], timer = {}, token = 'this-host';
  const pet = new KeyboardPet({
    dataDir: root, resources: root, managedByFeimo:true,
    settings:{get:(_key, def) => def},
    onGameToggle:() => { pet.setGameMode(!pet.gameMode); calls.push(pet.gameMode); },
    onTools:() => calls.push('tools'), open:() => calls.push('settings')
  });
  pet.native = {
    window:() => 1, isManaged:() => true, executable:() => pet.executable,
    bounds:() => ({x:0,y:0,width:100,height:100}),
  };
  fs.mkdirSync(pet.bridge, {recursive:true});
  pet.nativeEventTimer = timer;
  pet.bedtimeToken = token;
  const marker = path.join(pet.bridge,'game-mode');
  async function signal(name, value = token, id = timer) {
    fs.writeFileSync(path.join(pet.bridge,name),value);
    await pet.pollNativeEvents(id);
  }
  return {pet, calls, signal, marker, timer};
}

test('community cat double-click toggles once, keeps right-click and Shift tools, suspends shortcuts', async t => {
  const {pet,calls,signal,marker,timer} = fixture(t);
  await signal('shift-tools');
  await signal('quick-tools');
  await pet.pollNativeEvents(timer);
  assert.equal(fs.readFileSync(marker,'utf8'),'this-host');
  await signal('open-settings');
  await signal('shift-tools');
  await signal('quick-tools');
  assert.ok(!fs.existsSync(marker));
  await signal('shift-tools');
  assert.deepEqual(calls,['tools',true,'settings',false,'tools']);
});

test('stale/foreign clicks cannot toggle game mode or recreate a stale signal', async t => {
  const {pet,calls,signal,marker} = fixture(t);
  await signal('quick-tools','stale-host');
  await signal('quick-tools','this-host',{});
  pet.native.isManaged=()=>false;
  await signal('quick-tools');
  assert.deepEqual(calls,[]);
  assert.ok(!fs.existsSync(marker));
});

test('the community cat inherits current game mode', async t => {
  const {pet,marker} = fixture(t);
  pet.bedtimeToken=null;
  pet.setGameMode(true);
  assert.ok(!fs.existsSync(marker));
  pet.bedtimeToken='new-host';
  pet.syncGameMode();
  assert.equal(fs.readFileSync(marker,'utf8'),'new-host');
  pet.setGameMode(false);
  assert.ok(!fs.existsSync(marker));
});
