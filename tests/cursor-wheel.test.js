'use strict';
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {watchWheel} = require('../lib/cursor-wheel');

function mock(pointer = 8) {
  const hwnd = Buffer.alloc(pointer);
  hwnd.writeUInt32LE(0x123456);
  const calls = [], events = [], reads = [], slots = [];
  const win = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, isWindowMessageHooked: () => !!win.hook,
    getNativeWindowHandle: () => hwnd,
    hookWindowMessage(msg, cb) { win.msg = msg; win.hook = cb; },
    unhookWindowMessage(msg) { if (msg === win.msg) win.hook = undefined; },
  });
  const api = {
    list(out, count, size) {
      if (size !== pointer + 8 || count.readUInt32LE() * size !== out.length) return 0xffffffff;
      slots.forEach((rid, i) => rid.copy(out, i * size));
      return slots.length;
    },
    register(rid, count, size) {
      calls.push({rid: Buffer.from(rid), count, size});
      if (rid.readUInt32LE(4) === 1) slots.pop();
      else slots.push(Buffer.from(rid));
      return 1;
    },
    read(id, command, buffer, length, header) {
      reads.push([id, command, buffer.length, length.readUInt32LE(), header]);
      const {flags, delta, type, bytes} = api.sample;
      buffer.writeUInt32LE(type);
      buffer.writeUInt32LE(buffer.length, 4);
      buffer.writeUInt16LE(flags, header + 4);
      buffer.writeInt16LE(delta, header + 6);
      return bytes ?? buffer.length;
    },
  };
  function wheel(delta, flags = 0x400, type = 0, bytes) {
    api.sample = {flags, delta, type, bytes};
    win.hook?.(null, Buffer.alloc(pointer, 0x11));
  }
  return {api, win, slots, events, calls, reads, wheel, start: () => watchWheel(win, d => events.push(d), api)};
}

function unit() {
  const test = require('node:test');
  for (const width of [4, 8]) {
    test('cursor wheel receives only vertical scroll signs on ' + width * 8 + '-bit Windows', () => {
      const m = mock(width);
      const stop = m.start();
      assert.equal(m.win.msg, 0xff);
      assert.deepEqual(m.calls, [{rid: Buffer.concat([
        Buffer.from([1, 0, 2, 0, 0, 1, 0, 0]), m.win.getNativeWindowHandle(),
      ]), count: 1, size: width + 8}]);
      m.wheel(120); m.wheel(-1, 0x401);
      m.wheel(120, 0x800); // horizontal
      m.wheel(120, 0); m.wheel(0); m.wheel(120, 0x400, 1); // keyboard
      m.wheel(120, 0x400, 0, 0xffffffff); m.wheel(120, 0x400, 0, 12);
      assert.deepEqual(m.events, [1, -1]);
      assert.deepEqual(m.reads[0], [width === 4 ? 0x11111111 : 0x1111111111111111n,
        0x10000003, 32 + 2 * width, 32 + 2 * width, 8 + 2 * width]);
      const late = m.win.hook;
      stop(); stop(); late(null, Buffer.alloc(width));
      assert.equal(m.reads.length, 8);
      assert.equal(m.win.hook, undefined);
      assert.equal(m.win.listenerCount('closed'), 0);
      assert.equal(m.calls.length, 2);
      assert.deepEqual(m.calls[1].rid, Buffer.concat([Buffer.from([1, 0, 2, 0, 1, 0, 0, 0]), Buffer.alloc(width)]));
    });
  }
  test('cursor wheel respects an existing mouse, whole-page owner, unknown status, or hook', () => {
    for (const usage of [0, 2]) {
      const m = mock(), current = Buffer.alloc(16);
      current.writeUInt16LE(1); current.writeUInt16LE(usage, 2);
      m.slots.push(current);
      m.start()();
      assert.equal(m.calls.length, 0);
      assert.equal(m.win.hook, undefined);
    }
    const m = mock(), hook = () => {};
    m.win.hook = hook;
    m.start()();
    assert.equal(m.win.hook, hook);
    m.win.hook = undefined;
    m.api.list = () => 0xffffffff;
    m.start()();
    assert.equal(m.calls.length, 0);
  });
  test('cursor wheel preserves foreign registrations even if ownership changes before stop', () => {
    for (const changed of [4, 8]) {
      const m = mock(), keyboard = Buffer.alloc(16);
      keyboard.writeUInt16LE(1); keyboard.writeUInt16LE(6, 2);
      m.slots.push(keyboard);
      const stop = m.start();
      m.slots[1][changed] ^= 1;
      m.win.emit('closed'); stop();
      assert.equal(m.calls.length, 1);
      assert.equal(m.slots[0], keyboard);
      assert.equal(m.win.hook, undefined);
    }
  });
  test('cursor wheel fails quietly on registration and read errors and detaches on close', () => {
    const m = mock();
    m.api.register = () => 0;
    m.start()();
    assert.equal(m.win.hook, undefined);
    const n = mock();
    n.api.read = () => { throw new Error('unsupported'); };
    const stop = n.start();
    n.wheel(120);
    assert.equal(n.events.length, 0);
    n.win.emit('closed'); stop();
    assert.equal(n.calls.length, 2);
    assert.equal(n.slots.length, 0);
  });
}

// Optional Electron smoke test: never dispatch input to the live desktop.
async function isolated() {
  const {app, BrowserWindow} = require('electron');
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'feimo-wheel-')));
  app.disableHardwareAcceleration();
  await app.whenReady();
  const win = new BrowserWindow({show: false, focusable: false, skipTaskbar: true});
  const other = new BrowserWindow({show: false, focusable: false, skipTaskbar: true});
  const stop = watchWheel(win, () => {});
  assert.ok(win.isWindowMessageHooked(0xff));
  watchWheel(other, () => {})();
  assert.ok(!other.isWindowMessageHooked(0xff));
  stop();
  assert.ok(!win.isWindowMessageHooked(0xff));
  const remove = watchWheel(other, () => {});
  assert.ok(other.isWindowMessageHooked(0xff));
  other.destroy();
  remove(); // the closed listener already released the registration
  const finish = watchWheel(win, () => {});
  assert.ok(win.isWindowMessageHooked(0xff));
  finish();
  win.destroy();
  console.log('Isolated Electron RAWMOUSE register, guard, remove and re-register passed');
  app.exit(0);
}

if (process.versions.electron && process.env.FEIMO_STUDIO_DESKTOP?.startsWith('FeimoRecord_')) {
  isolated().catch(e => { console.error(e); require('electron').app.exit(1); });
} else unit();
