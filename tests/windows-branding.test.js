'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const pkg = require('../package.json');
const lock = require('../package-lock.json');
const { launchConfig, createDesktopShortcut, setStartup } = require('../lib/windows-integration');

test('the product rename preserves the installation identity and the Windows login item', () => {
  assert.equal(pkg.name, 'feimo-community');
  assert.equal(pkg.build.appId, 'com.feimo.community');
  assert.equal(pkg.productName, 'FeiMo助手');
  assert.equal(pkg.build.productName, pkg.productName);
  assert.equal(pkg.build.win.executableName || pkg.productName, 'FeiMo助手开源版');
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages[''].version, pkg.version);
  const registered = [];
  const app = {
    isPackaged: true,
    setLoginItemSettings: x => registered.push(x),
    getLoginItemSettings: () => ({ launchItems: registered.slice(-1) }),
  };
  assert.equal(setStartup(app, true), true);
  assert.equal(setStartup(app, false), false);
  assert.deepEqual(registered.map(item => item.name), ['FeimoCommunity', 'FeimoCommunity']);
  const portable = launchConfig(app, { env: { PORTABLE_EXECUTABLE_FILE: 'portable.exe' }, execPath: 'unpacked.exe' });
  assert.deepEqual(portable, { path: 'portable.exe', args: [], name: 'FeimoCommunity' });
});

test('the in-app shortcut uses the same edition-specific name as the installer', () => {
  const app = { isPackaged: true, getPath: () => 'desktop' };
  const expected = 'FeiMo助手（开源版）';
  assert.equal(pkg.build.nsis.shortcutName || pkg.productName, expected);
  const shortcut = createDesktopShortcut(app, {
    writeShortcutLink(file, mode, params) {
      assert.equal(mode, 'create');
      assert.equal(file, path.join('desktop', expected + '.lnk'));
      assert.equal(params.target, launchConfig(app).path);
      assert.equal(params.icon, params.target);
      assert.ok(params.description.startsWith(expected));
      return true;
    }
  });
  assert.equal(shortcut, path.join('desktop', expected + '.lnk'));
});

test('upgrade migrates only this edition’s existing startup command and keeps user data', () => {
  const script = fs.readFileSync(path.join(__dirname, '../build/installer.nsh'), 'utf8');
  assert.equal(script.charCodeAt(0), 0xfeff, 'NSIS includes need the BOM to preserve Chinese legacy paths');
  assert.ok(script.includes('!define FEIMO_LOGIN_NAME "FeimoCommunity"'));
  assert.ok(script.includes('!define FEIMO_LEGACY_EXE "斐墨助手开源版.exe"'));
  assert.ok(script.includes('${IfNot} ${isUpdated}'));
  assert.ok(script.includes('"${INSTALL_REGISTRY_KEY}" "InstallLocation"'));
  assert.doesNotMatch(script, /StartupApproved|CreateHardLink|DeleteRegKey|RMDir/iu);
  assert.notEqual(pkg.build.nsis.deleteAppDataOnUninstall, true);
});
