'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { KeyboardPet } = require('../lib/keyboard-cat');

test('the community FeiMo Keyboard lamp dispatches only a fresh event from the managed pet', async t => {
  const bridge = await fs.mkdtemp(path.join(os.tmpdir(), 'feimo-keyboard-lamp-'));
  t.after(() => fs.rm(bridge, { recursive: true, force: true }));
  const events = [];
  const timer = {};
  const pet = Object.assign(Object.create(KeyboardPet.prototype), {
    bridge,
    nativeEventTimer: timer,
    bedtimeToken: 'this-launch',
    native: { window: () => 'managed-window' },
    ownsWindow: hwnd => hwnd === 'managed-window',
    openWorkbench: () => events.push('settings'),
    onBedtime: () => events.push('bedtime'),
  });

  const marker = path.join(bridge, 'bedtime');
  await fs.writeFile(marker, 'previous-launch');
  await pet.pollNativeEvents(timer);
  assert.deepEqual(events, []);
  await fs.writeFile(marker, 'this-launch');
  await pet.pollNativeEvents({});
  assert.deepEqual(events, []);
  pet.native.window = () => 'standalone-window';
  await pet.pollNativeEvents(timer);
  assert.deepEqual(events, []);

  pet.native.window = () => 'managed-window';
  await fs.writeFile(marker, 'this-launch');
  await fs.writeFile(path.join(bridge, 'open-settings'), '1');
  await pet.pollNativeEvents(timer);
  await pet.pollNativeEvents(timer);
  assert.deepEqual(events, ['settings', 'bedtime']);
});
