'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGameProbe, coversMonitor, gameIdentity } = require('../lib/game-probe');

test('full monitor is distinct from work area and maximized windows', () => {
  const leftDisplay = [-2560, -400, 0, 1040];
  assert.equal(coversMonitor(leftDisplay,leftDisplay,false,false),true);
  assert.equal(coversMonitor([-2559,-399,-1,1039],leftDisplay,false,false),true);
  assert.equal(coversMonitor([-2560,-400,0,970],leftDisplay,false,false),false);
  assert.equal(coversMonitor([-2568,-408,8,1048],leftDisplay,true,true),false);
  assert.equal(coversMonitor([0,0,1920,1080],leftDisplay,false,false),false);
  assert.equal(coversMonitor(null,leftDisplay,false,false),false);
});

test('detects borderless games via executable, library, engine or exclusive D3D', () => {
  for (const [exe,cls] of [
    ['Overwatch.exe','TankWindowClass'], ['HTGame.exe','other'], ['NTEGame.exe','other'],
    ['DeltaForceClient-Win64-Shipping.exe','other'],
    ['D:/Steam/steamapps/common/Borderlands 3/OakGame/Binaries/Win64/Borderlands3.exe','other'],
    ['D:/XboxGames/Untitled/content/custom.exe','other'],
    ['C:/Game/Sample/test.exe','other'],['javaw.exe','GLFW30'],['','UnityWndClass'],['','UnrealWindow'],
  ]) assert.equal(gameIdentity(exe,cls,()=>assert.fail('unnecessary Shell query')),true,exe||cls);
  assert.equal(gameIdentity('unknown.exe','other',true),true);
  assert.equal(gameIdentity('unknown.exe','other',false),false);
});

test('shell, browser, player, launcher, wallpaper and ordinary apps are not games', () => {
  for (const [exe,cls] of [
    ['explorer.exe','WorkerW'], ['chrome.exe','Chrome_WidgetWin_1'],['any.exe','MozillaWindowClass'],
    ['D:/Games/Tools/VLC.exe','Qt5QWindowIcon'], ['mpv.exe','mpv'], ['PotPlayerMini64.exe','PotPlayer64'],
    ['D:/Games/MyGame/Launcher.exe','UnityWndClass'], ['D:/Games/Other/NTEBrowser.exe','other'],
    ['D:/Steam/steamapps/common/wallpaper_engine/bin/other.exe','other'],
    ['FeiMo助手.exe','other'], ['FeiMo助手开源版.exe','other'], ['斐墨.exe','other'], ['斐墨助手开源版.exe','other'],
    ['powerpnt.exe','screenClass'], ['FeiMoKeyboard.exe','other'], ['FeimoStage.exe','other'],
  ]) assert.equal(gameIdentity(exe,cls,()=>assert.fail('unnecessary Shell query')),false,exe);
});

test('native probe samples without injecting input and only reports a live PID', () => {
  const probe = createGameProbe();
  const {gamePid,foregroundPid} = probe.sample();
  assert.ok(Number.isInteger(gamePid) && Number.isInteger(foregroundPid));
  assert.ok(!gamePid || gamePid === foregroundPid);
  assert.equal(probe.alive(process.pid),process.platform === 'win32');
  assert.equal(probe.alive(0),false);
  assert.equal(probe.alive(-1),false);
});
