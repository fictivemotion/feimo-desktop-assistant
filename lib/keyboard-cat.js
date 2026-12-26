'use strict';

const fs = require('node:fs');
const file = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const {PetUpdates}=require('./keyboard-updater');
const version = '1.8.0';
const releaseUrl = 'https://github.com/fictivemotion/feimo-desktop-assistant/releases/latest';
const booleanKeys = new Set([
  'whiteOutline', 'flipHorizontal', 'enableDragAnimation', 'enableAnger', 'petInteraction', 'showKeyBadges',
  'showMouseBadges', 'showKeyLegends', 'keyboardMarquee', 'levelKeyboard', 'footEasterEgg', 'tailEasterEgg',
  'alwaysOnTop', 'autoHideFullscreen', 'fullClickThrough', 'autoHeadphonesOnMusic', 'obsHideDesktop',
  'isEnglish', 'runAsAdmin', 'autoStart', 'visible', 'edit',
]);
const numberRange = { scale: [45, 250], rotation: [-180, 180], eye: [0, 6], coat: [0, 5],
  keyboard: [0, 2], tablet: [0, 2], obs: [0, 2] };
const skinId = value => typeof value === 'string' && /^[a-z\d_-]{1,128}$/i.test(value);

function nativePet(managedByFeimo) {
  if (process.platform !== 'win32') return null;
  const koffi = require('koffi');
  const user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll');
  const find = user.func('void * __stdcall FindWindowW(str16 className, str16 title)');
  const marker = user.func('void * __stdcall GetPropW(void *hwnd, str16 name)');
  const getPid = user.func('uint32_t __stdcall GetWindowThreadProcessId(void *hwnd, _Out_ uint32_t *processId)');
  const post = user.func('bool __stdcall PostMessageW(void *hwnd, uint32_t message, uintptr_t wParam, intptr_t lParam)');
  const open = kernel.func('void * __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
  const query = kernel.func('bool __stdcall QueryFullProcessImageNameW(void *process, uint32_t flags, void *buffer, _Inout_ uint32_t *size)');
  const close = kernel.func('bool __stdcall CloseHandle(void *process)');
  const rect = user.func('bool __stdcall GetWindowRect(void *hwnd, void *rect)');
  const visible = user.func('bool __stdcall IsWindowVisible(void *hwnd)');
  return {
    window: () => find('FeimoPublicKeyboardOverlayWindowClass', null),
    isManaged: hwnd => Boolean(hwnd && marker(hwnd, 'FeimoKeyboardSettingsBridge')),
    quit: hwnd => post(hwnd, 0x10, 0, 0),
    activity: (hwnd, value) => post(hwnd, 0x8000 + 0x3a1, value, 0),
    bounds(hwnd) {
      const value=Buffer.alloc(16);
      if(!visible(hwnd)||!rect(hwnd,value))return null;
      const x=value.readInt32LE(0),y=value.readInt32LE(4);
      return {x,y,width:value.readInt32LE(8)-x,height:value.readInt32LE(12)-y};
    },
    executable(hwnd) {
      const pid = [0];
      getPid(hwnd, pid);
      const handle = open(0x1000, false, pid[0]);
      if (!handle) return '';
      try {
        const buffer = Buffer.alloc(65536), size = [buffer.length / 2];
        return query(handle, 0, buffer, size) ? buffer.subarray(0, size[0] * 2).toString('utf16le') : '';
      } finally { close(handle); }
    },
  };
}

class KeyboardPet {
  constructor({ settings, dataDir, changed, open, onBedtime, onClose, onTools, onGameToggle, pick, openPath, fetcher, resources = process.resourcesPath, managedByFeimo = false }) {
    Object.assign(this, { settings, changed, openWorkbench: open, onBedtime, onClose, onTools, pick, openPath, fetcher, managedByFeimo });
    // Native layout and skin settings are keyed by the executable's absolute
    // path. Keep the original profile identifier across native updates.
    this.localDir = path.join(dataDir, 'keyboard', 'v1');
    this.previousExecutable = path.join(dataDir, 'keyboard', 'legacy', 'FeiMoKeyboard.exe');
    this.bundled = process.defaultApp && !__dirname.includes('app.asar') ? path.join(__dirname,'../native/keyboard-cat/out/FeiMoKeyboard.exe') : path.join(resources || '', 'keyboard', 'FeiMoKeyboard.exe');
    this.executable = path.join(this.localDir, 'FeiMoKeyboard.exe');
    this.bridge = path.join(this.localDir, 'bridge');
    this.onGameToggle = managedByFeimo ? onGameToggle : null;
    this.gameMode = false;
    this.native = nativePet(managedByFeimo);
    if(managedByFeimo)this.updates=new PetUpdates({dir:this.localDir,settings,version,fetcher,
      edition:'community',notify:()=>this.changed?.(this.state())});
    this.queue = Promise.resolve();
    this.lifecycle = Promise.resolve();
  }

  enabled() { return this.settings.get('desktopPetMode')!=='off'; }

  setGameMode(active) {
    if (!this.onGameToggle || this.gameMode === !!active) return;
    this.gameMode = !!active;
    if (this.bedtimeToken) this.syncGameMode();
  }

  syncGameMode() {
    // The native cat may have elevated privileges. Its existing local bridge
    // works across that boundary without faking input or editing settings.
    const marker = path.join(this.bridge, 'game-mode');
    try {
      if (this.gameMode) fs.writeFileSync(marker, this.bedtimeToken);
      else fs.rmSync(marker, {force:true});
    } catch (error) { console.warn('[FeiMo 小猫键盘] 游戏模式同步失败', error.message); }
  }

  activity(value) {
    if(!this.managedByFeimo||!this.enabled()||this.lastActivity===value)return;
    const hwnd=this.native?.window();
    if(this.ownsWindow(hwnd)&&this.native.activity?.(hwnd,value))this.lastActivity=value;
  }

  bounds() {
    const hwnd=this.native?.window();
    return this.ownsWindow(hwnd)?this.native.bounds(hwnd):null;
  }

  ownsWindow(hwnd) {
    return Boolean(this.native?.isManaged(hwnd) && (!this.managedByFeimo ||
      this.native.executable(hwnd).toLowerCase() === this.executable.toLowerCase()));
  }

  state() {
    const hwnd = this.native?.window();
    const running = this.ownsWindow(hwnd);
    return { kind: 'keyboard', version:this.updates?.active||version, ready: fs.existsSync(this.bundled), running,
      ...this.updates?.state(),
      ...(this.managedByFeimo?{enabled:this.enabled(),managed:true}:{}),
      standalone: Boolean(hwnd && !running), starting: Boolean(this.starting), config: this.config || null,
      autoStart: this.settings.get('desktopPets', {}).keyboardCatAutoStart !== false };
  }

  async getState() {
    if (this.state().running) await this.run(() => this.exchange('get'));
    return this.state();
  }

  run(callback) {
    const task = this.queue.then(callback);
    this.queue = task.catch(() => {});
    return task;
  }

  command(value) {
    if(this.managedByFeimo&&['open','close'].includes(value?.action)){
      const operation=this.lifecycle.then(async()=>{
        if(value.action==='open'){
          await this.restore(true);
          this.settings.set('desktopPetMode','basic');
        }else{
          this.settings.set('desktopPetMode','off');
          this.onClose?.();
          await this.dispose();
        }
        const state=await this.getState();
        this.changed(state);
        return state;
      });
      this.lifecycle=operation.catch(()=>{});
      return operation;
    }
    if (value?.action === 'open') return this.launch().then(() => this.getState());
    // Network checks should not block native settings, exit or suspend.
    if(this.updates&&['autoUpdate','checkUpdate'].includes(value?.action))return this.apply(value);
    return this.run(() => this.apply(value));
  }

  async apply(value) {
    const { action, key, setting } = value || {};
    if (this.managedByFeimo && (action === 'quit' || action === 'save' || key === 'autoStart')) {
      throw new Error('请在桌宠形态中管理启动和关闭');
    }
    if (action === 'save' && typeof value.autoStart === 'boolean') {
      this.settings.set('desktopPets', { ...this.settings.get('desktopPets', {}), keyboardCatAutoStart: value.autoStart });
      return this.state();
    }
    if(action==='autoUpdate'&&this.updates){
      this.updates.toggle(setting,this.state().running);
      return this.state();
    }
    if(action==='checkUpdate'&&this.updates){
      await this.updates.check();
      return this.state();
    }
    if (!this.state().running) throw new Error('请先启动 FeiMo 小猫键盘');
    if (action === 'set') {
      const range = typeof key === 'string' && Object.hasOwn(numberRange, key) && numberRange[key];
      const valid = (booleanKeys.has(key) && typeof setting === 'boolean') ||
        (range && Number.isInteger(setting) && setting >= range[0] && setting <= range[1]) ||
        (['customSkin', 'customKeyboard'].includes(key) && skinId(setting));
      if (!valid) throw new Error('桌宠设置值无效');
      await this.exchange('set', key, String(setting));
    } else if (action === 'import' && ['skin', 'keyboard'].includes(key)) {
      const filters = key === 'skin' ? [{ name: 'FeiMo 小猫键盘皮肤', extensions: ['kurocat'] }]
        : [{ name: 'FeiMo 小猫键盘', extensions: ['kurokb', 'json'] }];
      const selected = await this.pick({ title: '导入 FeiMo 小猫键盘 资源', properties: ['openFile'], filters });
      if (selected) await this.exchange('import', key, selected);
    } else if (action === 'chooseSkinDirectory') {
      const selected = await this.pick({ title: '选择皮肤目录', properties: ['openDirectory'] });
      if (selected) await this.exchange('skinsDirectory', '', selected);
    } else if (action === 'resetSkinDirectory') {
      await this.exchange('skinsDirectory');
    } else if (action === 'openDirectory' && ['skin', 'keyboard'].includes(key)) {
      const config = await this.exchange('get');
      const dir = key === 'skin' ? config.skinsDirectory : config.keyboardsDirectory;
      await file.mkdir(dir, { recursive: true });
      const error = await this.openPath(dir);
      if (error) throw new Error(error);
    } else if (action === 'renameSkin' && skinId(key) && typeof setting === 'string' && [...setting.trim()].length <= 40 && setting.trim()) {
      await this.exchange('renameSkin', key, setting.trim());
    } else if (['removeSkin', 'removeKeyboard'].includes(action) && skinId(key)) {
      await this.exchange(action, key);
    } else if (action === 'removeSkins' && Array.isArray(value.ids) && value.ids.length && value.ids.every(skinId)) {
      for (const id of new Set(value.ids)) await this.exchange('removeSkin', id);
    } else if (['resetPosition', 'restartAdmin', 'quit'].includes(action)) {
      await this.exchange(action);
    } else throw new Error('桌宠操作无效');
    return this.state();
  }

  async exchange(verb, key = '', value = '') {
    if ([key, value].some(part => /[\r\n\0]/.test(part))) throw new Error('桌宠设置文本无效');
    const id = randomUUID();
    const request = path.join(this.bridge, 'request');
    await file.mkdir(this.bridge, { recursive: true });
    await file.writeFile(request + '.tmp', [id, verb, key, value].join('\n'));
    await file.rename(request + '.tmp', request);
    const deadline = Date.now() + 3500;
    while (Date.now() < deadline) {
      const output = await file.readFile(path.join(this.bridge, 'reply'), 'utf8').catch(() => '');
      const data = output && JSON.parse(output);
      if (data?.id === id) {
        this.config = data.state;
        if (data.error) throw new Error(data.error);
        return this.config;
      }
      await delay(65);
    }
    throw new Error('FeiMo 小猫键盘 暂未响应，请重试');
  }

  async launch() {
    if (this.starting) return this.starting;
    if (this.state().running) return;
    this.starting = this.startNative();
    try { await this.starting; }
    finally { this.starting = null; this.changed(this.state()); }
  }


  async startNative() {
    if (!this.state().ready) throw new Error('找不到随包提供的 FeiMo 小猫键盘 程序');
    const hwnd = this.native?.window();
    if (hwnd) {
      if (this.managedByFeimo) throw new Error('另一个 FeiMo助手桌宠正在运行');
      const active = this.native.executable(hwnd);
      if (!active || path.resolve(active).toLowerCase() !== this.previousExecutable.toLowerCase()) {
        throw new Error('独立 FeiMo 小猫键盘 正在运行，请先从它的菜单退出');
      }
      this.native.quit(hwnd);
      for (let i = 0; i < 40 && this.native.window(); i++) await delay(75);
      if (this.native.window()) throw new Error('旧版 FeiMo 小猫键盘 正在退出，请稍后再试');
    }
    await file.mkdir(this.bridge, { recursive: true });
    let item=await this.updates?.select();
    try{
      await this.startBinary(item);
    }catch(error){
      if(!item)throw error;
      // Only terminate the failed child we just spawned. Never touch a
      // different instance or the other edition's window.
      const child=this.child;
      if(child?.pid&&child.exitCode===null&&child.signalCode===null){
        child.kill();
        for(let i=0;i<30&&child.exitCode===null&&child.signalCode===null;i++)await delay(70);
      }
      this.updates.reject(item);
      item=item.trial?await this.updates.read('current'):null;
      await this.startBinary(item);
    }
    await this.updates?.commit(item);
    this.updates?.schedule();
  }

  async startBinary(item) {
    const temp=this.executable+'.'+randomUUID()+'.tmp';
    try{
      if(item)await file.writeFile(temp,item.data,{flag:'wx'});
      else await file.copyFile(this.bundled,temp,fs.constants.COPYFILE_EXCL);
      await file.rename(temp,this.executable);
    }finally{await file.rm(temp,{force:true});}
    await file.rm(path.join(this.bridge, 'request'), { force: true });
    await file.rm(path.join(this.bridge, 'open-settings'), { force: true });
    if (this.managedByFeimo) {
      this.lastActivity=null;
      this.bedtimeToken = randomUUID();
      await file.rm(path.join(this.bridge, 'quick-tools'), { force: true });
      if (this.onGameToggle) {
        await file.rm(path.join(this.bridge, 'shift-tools'), { force: true });
        this.syncGameMode();
      }
      await file.rm(path.join(this.bridge, 'bedtime'), { force: true });
      await file.writeFile(path.join(this.bridge, 'active'), process.pid + '\n' + this.bedtimeToken);
    }
    const child = spawn(this.executable, [], { cwd: this.localDir, windowsHide: true, detached: true, stdio: 'ignore' });
    if (this.managedByFeimo) this.child = child;
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    for (let i = 0; i < 50 && !this.state().running; i++) await delay(100);
    if (!this.state().running) throw new Error('FeiMo 小猫键盘 窗口尚未就绪');
    if(item)await this.exchange('get');
  }

  async pollNativeEvents(timer) {
    const entries = await file.readdir(this.bridge);
    // Native WM_LBUTTONDBLCLK is only sent for the cat window, not the lamp
    // or the background. Do not use a global mouse hook for this gesture.
    for (const name of ['quick-tools', 'shift-tools']) {
      if (!this.bedtimeToken || !entries.includes(name)) continue;
      const signal=path.join(this.bridge,name);
      const token=await file.readFile(signal,'utf8');
      await file.unlink(signal);
      if (this.nativeEventTimer !== timer || token !== this.bedtimeToken || !this.ownsWindow(this.native?.window())) continue;
      if (name === 'quick-tools' && this.onGameToggle) this.onGameToggle();
      else if (!this.gameMode && this.bounds()) this.onTools?.();
    }
    if (entries.includes('open-settings')) {
      const consumed = await file.unlink(path.join(this.bridge, 'open-settings')).then(() => true, () => false);
      if (consumed && this.nativeEventTimer === timer) this.openWorkbench();
    }
    if (!this.bedtimeToken || !entries.includes('bedtime') || this.nativeEventTimer !== timer) return;
    const signal = path.join(this.bridge, 'bedtime');
    const token = await file.readFile(signal, 'utf8');
    await file.unlink(signal);
    if (this.nativeEventTimer === timer && token === this.bedtimeToken && this.ownsWindow(this.native?.window())) {
      void Promise.resolve(this.onBedtime?.()).catch(error => console.warn('[FeiMo 小猫键盘]', error.message));
    }
  }

  async restore(force=false) {
    if(this.managedByFeimo&&!force&&!this.enabled())return;
    if (!this.nativeEventTimer) {
      let polling = false;
      const timer = setInterval(() => {
        if (polling) return;
        polling = true;
        void this.pollNativeEvents(timer).catch(error => {
          if (error.code !== 'ENOENT') console.warn('[FeiMo 小猫键盘]', error.message);
        }).finally(() => { polling = false; });
      }, 250);
      this.nativeEventTimer = timer;
      timer.unref();
    }
    const { autoStart, ready } = this.state();
    if (this.managedByFeimo) return this.launch();
    if (autoStart && ready) void this.launch().catch(error => console.warn('[FeiMo 小猫键盘]', error.message));
  }

  async dispose() {
    clearInterval(this.nativeEventTimer);
    this.nativeEventTimer = null;
    this.bedtimeToken = null;
    await this.starting?.catch(() => {});
    this.updates?.stop();
    await this.run(async () => {
      await file.rm(path.join(this.bridge, 'active'), { force: true });
      const hwnd = this.native?.window();
      if (this.ownsWindow(hwnd)) {
        for (let i = 0; i < 50 && this.ownsWindow(this.native.window()); i++) await delay(100);
        if (this.ownsWindow(this.native.window())) throw new Error('FeiMo 小猫键盘 尚未退出，请重试');
      }
      const child = this.child;
      if (child?.pid && child.exitCode === null && child.signalCode === null) {
        if (!hwnd) child.kill();
        for (let i = 0; i < 30 && child.exitCode === null && child.signalCode === null; i++) await delay(100);
        if (child.exitCode === null && child.signalCode === null) throw new Error('FeiMo 小猫键盘 后台进程尚未退出，请重试');
      }
      this.child = null;
      this.config = null;
    });
  }
}

module.exports = { KeyboardPet, version, releaseUrl };
