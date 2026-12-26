'use strict';

// This contract is independent of extraResources. An accidentally removed
// mapping must fail the build even when the remaining files all exist.
const fs = require('node:fs');
const path = require('node:path');
const targets = [
  ['desktop-native', 'desktop', 'FeimoDesktop.dll'],
  ['desktop-cursor', 'cursor-theme', 'FeimoPointer.exe'],
  ['desktop-memory', 'desktop/memory', 'FeimoMemory.exe'],
  ['desktop-library', 'desktop/library', 'FeimoLibrary.exe'],
  ['desktop-devices', 'desktop/devices', 'FeimoDevices.exe'],
  ['desktop-stage', 'desktop/stage', 'FeimoStage.exe'],
  ['desktop-tray', 'desktop/tray', 'FeimoTray.exe'],
  ['desktop-notifications', 'desktop/notifications', 'FeimoNotifications.exe'],
  ['capture-ocr', 'capture/ocr', 'FeimoText.exe'],
  ['capture-region', 'capture/region', 'FeimoRegion.exe'],
];
const binaries = targets.map(([build, , file]) => ({
  from: '.native-build/' + build + '-build/Release/' + file, to: 'desktop/' + file
}));
binaries.push({from: 'native/keyboard-cat/out/FeiMoKeyboard.exe', to: 'keyboard/FeiMoKeyboard.exe'});
const notices = [
  {from: 'native/keyboard-cat/LICENSE', to: 'keyboard/LICENSE'},
  {from: 'native/desktop/memory', to: 'desktop/licenses/memory'},
  {from: 'vendor/atrium-desktop/LICENSE', to: 'desktop/licenses/window-switcher.txt'}
];
const sources = [
  ...targets.map(([,src]) => 'native/' + src + '/CMakeLists.txt'),
  ...targets.map(([,src]) => {
    const unit = ({desktop:'dock','cursor-theme':'pointer'})[src] || path.posix.basename(src);
    return 'native/' + src + '/' + unit + '.cpp';
  }),
  ...['BedtimeLamp','GameMode','Profile','Settings'].map(name => 'native/keyboard-cat/Feimo' + name + '.hpp'),
  'scripts/after-pack.cjs', 'scripts/build-native.ps1', 'native/desktop/tiles.cjs', 'native/desktop/codex-icon.png',
  'native/keyboard-cat/fetch-source.cjs', 'native/keyboard-cat/integrate.cjs', 'native/keyboard-cat/build.ps1',
  'renderer/workbar/tabs/desktop-glyphs.js', 'assets/icons/feimo-orb.png',
  'assets/icons/feimo-orb-strip.png', 'assets/icons/feimo-orb-music-strip.png'
];
const memoryFiles = ['LICENSE', 'README.md', 'memory.cpp', 'test.inc', 'CMakeLists.txt'];
const runtime = [
  '@koromix/koffi-win32-x64/win32_x64/koffi.node',
  ...['sherpa-onnx.node','onnxruntime.dll','onnxruntime_providers_shared.dll',
    'sherpa-onnx-c-api.dll','sherpa-onnx-cxx-api.dll'].map(f => 'sherpa-onnx-win-x64/' + f)
];

function verifyMappings(resources) {
  const expected = [...binaries,...notices];
  if (!Array.isArray(resources) || resources.length !== expected.length ||
      !expected.every(({from,to}) => resources.some(r => r && r.from === from && r.to === to &&
        Object.keys(r).length === 2))) {
    throw new Error('Unexpected or incomplete build.extraResources. Check all 11 binaries and 3 license mappings.');
  }
}
function requireFiles(root, names) {
  const bad = names.filter(name => {
    const info = fs.lstatSync(path.join(root,name), {throwIfNoEntry:false});
    return !info?.isFile() || !info.size;
  });
  if (bad.length) throw new Error('Missing or empty files: ' + bad.join(', '));
}
function verifySources(root, resources) {
  verifyMappings(resources);
  requireFiles(root, [...sources, notices[0].from, notices[2].from,
    ...memoryFiles.map(n => notices[1].from + '/' + n)]);
}

// Reject placeholders and wrong-architecture artifacts before invoking the installer.
function isX64(file) {
  const info = fs.lstatSync(file, {throwIfNoEntry:false});
  if (!info?.isFile() || info.size < 256) return false;
  const fd = fs.openSync(file,'r');
  try {
    const header = Buffer.alloc(64);
    if (fs.readSync(fd,header,0,64,0) !== 64 || header.readUInt16LE(0) !== 0x5a4d) return false;
    const pe = header.readUInt32LE(60);
    if (pe < 64 || pe + 26 > info.size || fs.readSync(fd,header,0,26,pe) !== 26) return false;
    return header.readUInt32LE(0) === 0x4550 && header.readUInt16LE(4) === 0x8664 &&
      header.readUInt16LE(24) === 0x20b &&
      !!(header.readUInt16LE(22) & 0x2000) === /\.(dll|node)$/i.test(file);
  } finally { fs.closeSync(fd); }
}
function invalidBinaries(root, packed=false) {
  return binaries.map(b => packed ? b.to : b.from).filter(n => !isX64(path.join(root,n)));
}
function verifyUnpacked(appOutDir, exe) {
  const root = path.join(appOutDir,'resources');
  const bad = invalidBinaries(root,true);
  if (!isX64(path.join(appOutDir,exe))) bad.push(exe);
  const modules = path.join(root,'app.asar.unpacked','node_modules');
  bad.push(...runtime.filter(n => !isX64(path.join(modules,n))));
  if (bad.length) throw new Error('Invalid Windows x64 package contents: ' + bad.join(', '));
  requireFiles(root,['app.asar', notices[0].to, notices[2].to, ...memoryFiles.map(n => notices[1].to + '/' + n)]);
}
module.exports = {verifySources, verifyMappings, invalidBinaries, verifyUnpacked, isX64, binaries};
