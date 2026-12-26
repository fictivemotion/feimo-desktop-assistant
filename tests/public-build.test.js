'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {binaries, verifySources, verifyMappings, invalidBinaries, isX64} = require('../scripts/native-resources.cjs');
const {build} = require('../package.json');

function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feimo-build-check-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('a clean checkout validates source separately from mandatory package binaries', t => {
  const out = execFileSync(process.execPath,[path.resolve(__dirname,'../scripts/check-public.cjs'),'--source'],{encoding:'utf8'});
  assert.match(out,/14 resource mappings/);
  const dir = scratch(t);
  assert.equal(invalidBinaries(dir).length,11);
  assert.deepEqual(invalidBinaries(dir,true),binaries.map(b=>b.to));
});

test('the source check reports missing native inputs before compilation', t => {
  const dir = scratch(t);
  assert.throws(() => verifySources(dir,build.extraResources), error => {
    for (const file of ['native/desktop/dock.cpp','native/cursor-theme/pointer.cpp',
      'native/keyboard-cat/FeimoProfile.hpp','scripts/after-pack.cjs']) {
      assert.ok(error.message.includes(file),file);
    }
    return true;
  });
});

test('a missing, repeated, filtered or misdirected native resource fails the manifest check', () => {
  const all = build.extraResources;
  verifyMappings(all);
  assert.throws(() => verifyMappings(all.slice(1)), /incomplete/);
  for(const wrong of [all[1],{...all[0],to:'desktop/wrong.exe'}, {...all[0],filter:['!**/*']}]) {
    assert.throws(() => verifyMappings([wrong,...all.slice(1)]),/incomplete/);
  }
});

test('the PE check rejects zero-byte, non-PE, x86, and DLL/EXE mismatches', t => {
  const dir = scratch(t), exe=path.join(dir,'probe.exe'), dll=path.join(dir,'probe.dll');
  const data = Buffer.alloc(512);
  fs.writeFileSync(exe,'');
  assert.equal(isX64(exe),false);
  fs.writeFileSync(exe,data);
  assert.equal(isX64(exe),false);
  data.write('MZ'); data.writeUInt32LE(128,60); data.write('PE',128);
  data.writeUInt16LE(0x14c,132); data.writeUInt16LE(0x20b,152);
  fs.writeFileSync(exe,data);
  assert.equal(isX64(exe),false);
  data.writeUInt16LE(0x8664,132); data.writeUInt16LE(0x2000,150);
  fs.writeFileSync(exe,data);
  assert.equal(isX64(exe),false);
  fs.writeFileSync(dll,data);
  assert.equal(isX64(dll),true);
});
