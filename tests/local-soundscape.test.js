'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { LocalSoundscape, LocalSoundscapeFiles, origin, publicLink } = require('../lib/local-soundscape');
const { AudioIsolation } = require('../lib/voice/audio-isolation');

function fixture() {
  const soundscape = new LocalSoundscape(() => {});
  const sender = new EventEmitter();
  const commands = [];
  sender.isDestroyed = () => false;
  sender.send = (event, value) => commands.push({ event, ...value });
  const frame = 'test-frame';
  const report = value => soundscape.report(sender, frame, { revision: commands.at(-1)?.revision ?? 0, ...value });
  return { soundscape, sender, frame, report, commands };
}

test('microphone waits for the matching local player to acknowledge silence', async () => {
  const { soundscape, sender, frame, report } = fixture();
  soundscape.attach(sender, frame);
  report({ playing: true });
  const events = [];
  const guard = new AudioIsolation({
    soundscape,
    output: { begin: async () => events.push('mute'), end: async () => events.push('restore') }
  });
  const start = guard.begin();
  await new Promise(setImmediate);
  assert.equal(soundscape.view().pausedForVoice, true);
  report({ revision: 0, isolated: true });
  await new Promise(setImmediate);
  assert.deepEqual(events, []);
  report({ isolated: true, playing: true });
  await start;
  assert.deepEqual(events, ['mute']);

  soundscape.command({ playing: false });
  report({ revision: 1, playing: true, isolated: true });
  assert.equal(soundscape.view().playing, false);
  await guard.end();
  assert.deepEqual(events, ['mute', 'restore']);
  assert.deepEqual(soundscape.view(), { playing: false, loading: false, pausedForVoice: false });
});

test('voice isolation starts without opening the page and respects concurrent voice sources', async () => {
  const { soundscape, sender, frame, commands, report } = fixture();
  await soundscape.suspendForVoice('dictation');
  assert.equal(commands.length, 0);
  assert.equal(soundscape.attach(sender, frame).pausedForVoice, true);
  const wait = soundscape.suspendForVoice('conversation');
  report({ isolated: true });
  await wait;
  soundscape.resumeAfterVoice('dictation');
  assert.equal(soundscape.view().pausedForVoice, true);
  assert.equal(commands.at(-1).pausedForVoice, true);
  soundscape.resumeAfterVoice('conversation');
  assert.equal(commands.at(-1).pausedForVoice, false);
});

test('closed player releases the voice wait and cannot leave stale playback status', async () => {
  const { soundscape, sender, frame, report } = fixture();
  soundscape.attach(sender, frame);
  report({ playing: true });
  const wait = soundscape.suspendForVoice();
  sender.emit('render-process-gone');
  await wait;
  report({ playing: true });
  assert.equal(soundscape.view().playing, false);
});

test('unconfigured mirrors return missing source and serve no assets', async () => {
  const files = new LocalSoundscapeFiles({});
  await assert.rejects(files.mount(), /请选择/);
  assert.equal((await files.respond(new Request(origin + '/index.html'))).status, 404);
});

test('shared soundscapes use the original site and external links have approved origins', () => {
  assert.equal(publicLink('https://noises.online/?soundscape=abc', true), 'https://noises.online/?soundscape=abc');
  assert.equal(publicLink('https://noises.online/elsewhere?soundscape=abc', true), null);
  assert.equal(publicLink('https://mynoise.net/donate.php'), 'https://mynoise.net/donate.php');
  assert.equal(publicLink('https://example.com/?soundscape=abc', true), null);
});
