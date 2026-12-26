'use strict';

window.FeiMoKeyboardSettings = (view, send, managedByFeimo) => {
  const labels = {
    whiteOutline: '白色描边', flipHorizontal: '水平翻转',
    enableDragAnimation: '拎起时播放拖拽动画', enableAnger: '打字过快时显示生气表情',
    petInteraction: '摸猫互动和呼噜特效', showKeyBadges: '按键气泡',
    showMouseBadges: '鼠标点击提示', showKeyLegends: '键盘字符',
    keyboardMarquee: '键盘跑马灯', levelKeyboard: '水平摆放键盘',
    footEasterEgg: '后脚参与多键打字', tailEasterEgg: '尾巴参与多键打字',
    alwaysOnTop: '窗口置顶', autoHideFullscreen: '全屏应用时自动隐藏',
    fullClickThrough: '完全鼠标穿透', autoHeadphonesOnMusic: '播放音乐时自动戴耳机',
    obsHideDesktop: '直播捕获时隐藏桌面小猫', isEnglish: '原生提示使用英语', runAsAdmin: '以管理员身份启动',
    autoStart: '开机启动 FeiMo 小猫键盘', visible: '显示桌宠',
  };

  const el = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const btn = (label, action, primary = false) => {
    const node = el('button', label, primary ? 'btn primary' : 'btn');
    node.type = 'button';
    node.onclick = action;
    return node;
  };
  const set = (key, setting) => send({ action: 'set', key, setting });
  const run = (action, key, setting) => send({ action, key, setting });
  const controls = new Map();
  const root = el('div', '', 'kuro-settings');
  const summary = el('section', '', 'card kuro-summary');
  const heading = el('div', '', 'kuro-summary-title');
  heading.append(el('h3', 'FeiMo 小猫键盘'));
  const version = el('span', '', 'kuro-version');
  heading.append(version);
  const status = el('p', '', 'kuro-status');
  status.setAttribute('role', 'status');
  const start = btn('开启桌宠', () => run('open'), true);
  const stop = btn(managedByFeimo?'关闭桌宠':'退出桌宠', () => run(managedByFeimo?'close':'quit'));
  const auto = el('input');
  auto.type = 'checkbox';
  auto.onchange = () => send({ action: 'save', autoStart: auto.checked });
  const autoLabel = el('label', '', 'kuro-check');
  autoLabel.append(auto, el('span', '随 FeiMo助手启动'));
  const gestureHint = el('p', '', 'kuro-status');
  const summaryActions = el('div', '', 'kuro-actions');
  summaryActions.append(start);
  if (!managedByFeimo) summaryActions.append(stop, autoLabel);
  else summaryActions.append(stop);
  summary.append(heading, status, summaryActions);
  if(managedByFeimo){
    summary.append(gestureHint);
    summary.append(el('p','小猫的状态灯会随 FeiMo助手变化。紫色代表专注，绿色代表语音，蓝色代表思考。','kuro-status'));
    summaryActions.append(btn('桌面与 Dock',()=>window.switchTab('desktop')));
  }
  root.append(summary);

  const tabs = el('div', '', 'kuro-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '桌宠设置分类');
  const categories = new Map();
  const areas = el('div');
  for (const [name, title] of [['look', '外观'], ['input', '互动'], ['system', '系统']]) {
    const fieldset = el('fieldset', '', 'kuro-sections');
    fieldset.id = 'kuro-section-' + name;
    fieldset.setAttribute('role', 'tabpanel');
    const tab = btn(title, () => choose(name));
    tab.id = 'kuro-tab-' + name;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', fieldset.id);
    fieldset.setAttribute('aria-labelledby', tab.id);
    categories.set(name, { fieldset, tab });
    tabs.append(tab);
    areas.append(fieldset);
  }
  function choose(active) {
    for (const [name, { tab, fieldset }] of categories) {
      const selected = name === active;
      tab.classList.toggle('primary', selected);
      tab.setAttribute('aria-selected', String(selected));
      fieldset.hidden = !selected;
    }
  }
  function card(category, title) {
    const section = el('section', '', 'card kuro-card');
    section.append(el('h4', title));
    categories.get(category).fieldset.append(section);
    return section;
  }
  function control(card, label, node) {
    const row = el('label', '', 'kuro-field');
    row.append(el('span', label), node);
    card.append(row);
  }
  function actionRow(card, ...buttons) {
    const row = el('div', '', 'kuro-actions');
    row.append(...buttons);
    card.append(row);
  }
  function checkbox(card, key) {
    const input = el('input');
    input.type = 'checkbox';
    input.onchange = () => set(key, input.checked);
    controls.set(key, input);
    const row = el('label', '', 'kuro-check');
    row.append(input, el('span', labels[key]));
    card.append(row);
  }
  function select(card, key, label, options) {
    const input = el('select');
    for (const [i, name] of options.entries()) input.append(new Option(name, String(i)));
    input.onchange = () => set(key, +input.value);
    controls.set(key, input);
    control(card, label, input);
    return input;
  }
  function number(card, key, label, min, max) {
    const input = el('input');
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.step = '1';
    input.onchange = () => {
      if (input.value !== '' && input.validity.valid) set(key, input.valueAsNumber);
      else input.value = state?.config?.[key] ?? '';
    };
    controls.set(key, input);
    control(card, label, input);
  }

  const coats = ['经典小黑猫', '挖煤暹罗猫', '银虎斑加白', '橘白猫', '呆猫', '狸花猫'];
  const keyboardThemes = ['经典奶白', '午夜黑', '复古米色'];
  const look = card('look', '装扮');
  const coat = select(look, 'coat', '猫咪皮肤', coats);
  const keyboard = select(look, 'keyboard', '键盘皮肤', keyboardThemes);
  coat.onchange = () => coat.value.startsWith('custom:') ? set('customSkin', coat.value.slice(7)) : set('coat', +coat.value);
  keyboard.onchange = () => keyboard.value.startsWith('custom:') ? set('customKeyboard', keyboard.value.slice(7)) : set('keyboard', +keyboard.value);
  select(look, 'eye', '瞳色', ['霓虹青绿', '暹罗蓝', '暖琥珀', '冰青', '柔琥珀', '榛色', '橄榄金']);
  actionRow(look, btn('导入皮肤', () => run('import', 'skin')), btn('导入键盘', () => run('import', 'keyboard')),
    btn('皮肤工坊', () => window.api.desktopPetsLink('skins')), btn('键盘广场', () => window.api.desktopPetsLink('keyboards')));

  const transform = card('look', '位置与大小');
  number(transform, 'scale', '缩放（%）', 45, 250);
  number(transform, 'rotation', '旋转（°）', -180, 180);
  checkbox(transform, 'whiteOutline');
  checkbox(transform, 'flipHorizontal');
  const editButton = btn('在桌面调整', () => set('edit', !state?.config?.edit), true);
  const editHint = el('p', '拖动角点缩放、拖动上方手柄旋转。按 Esc 或点「完成调整」退出。', 'kuro-status');
  actionRow(transform, editButton, btn('旋转回正', () => set('rotation', 0)), btn('重置位置与大小', () => run('resetPosition')));
  transform.append(editHint);

  const library = card('look', '本地皮肤与键盘');
  const skinDirectory = el('p', '', 'kuro-path');
  library.append(skinDirectory);
  actionRow(library, btn('更改皮肤目录', () => run('chooseSkinDirectory')), btn('恢复默认目录', () => run('resetSkinDirectory')),
    btn('打开皮肤目录', () => run('openDirectory', 'skin')), btn('打开键盘目录', () => run('openDirectory', 'keyboard')));
  const skinList = el('select');
  skinList.multiple = true;
  skinList.size = 4;
  control(library, '已导入的皮肤', skinList);
  const keyboardList = el('select');
  control(library, '已导入的键盘', keyboardList);
  const rename = el('input');
  rename.type = 'text';
  rename.placeholder = '新皮肤名称';
  rename.maxLength = 40;
  control(library, '重命名皮肤', rename);
  function pickedSkins() { return Array.from(skinList.selectedOptions, item => item.value); }
  actionRow(library,
    btn('保存名称', () => {
      const [id] = pickedSkins();
      if (pickedSkins().length === 1 && rename.value.trim()) run('renameSkin', id, rename.value.trim());
      else UI.toast('请选择一款皮肤并填写新名称', true);
    }),
    btn('删除选中皮肤', () => {
      const ids = pickedSkins();
      if (ids.length && confirm('确定删除选中的 ' + ids.length + ' 款皮肤？')) send({ action: 'removeSkins', ids });
    }),
    btn('删除选中键盘', () => {
      if (keyboardList.value && confirm('确定删除选中的键盘皮肤？')) run('removeKeyboard', keyboardList.value);
    }));

  const typing = card('input', '键盘、鼠标和数位板');
  for (const key of ['showKeyBadges', 'showMouseBadges', 'showKeyLegends', 'keyboardMarquee', 'levelKeyboard', 'footEasterEgg', 'tailEasterEgg']) checkbox(typing, key);
  select(typing, 'tablet', '数位板和触控笔', ['自动检测', '始终显示数位板', '始终显示鼠标']);
  const reaction = card('input', '动作与反应');
  for (const key of ['enableDragAnimation', 'enableAnger', 'petInteraction', 'autoHeadphonesOnMusic']) checkbox(reaction, key);

  const windowCard = card('system', '显示与启动');
  for (const key of ['visible', 'alwaysOnTop', 'autoHideFullscreen', 'fullClickThrough', 'autoStart', 'runAsAdmin', 'isEnglish']) {
    if (key !== 'autoStart' || !managedByFeimo) checkbox(windowCard, key);
  }
  const admin = btn('以管理员身份重启', () => run('restartAdmin'));
  actionRow(windowCard, admin);
  const obsCard = card('system', 'OBS 直播');
  select(obsCard, 'obs', '直播捕获模式', ['关闭', '透明窗口', '绿幕']);
  checkbox(obsCard, 'obsHideDesktop');
  const about = card('system', '版本与统计');
  const stats = el('p', '', 'kuro-status');
  const latest = el('p', '', 'kuro-status');
  latest.setAttribute('role', 'status');
  const catUpdates=el('input');catUpdates.type='checkbox';
  const catLabel=el('label','','kuro-check');
  catUpdates.onchange=()=>send({action:'autoUpdate',setting:catUpdates.checked});
  catLabel.append(catUpdates,el('span','自动更新小猫'));
  const check=btn('检查更新',()=>run('checkUpdate'));
  const updates=el('section','','card kuro-updates');
  if(managedByFeimo){
    updates.append(catLabel,el('p','每天检查一次，验证 FeiMo助手适配包后在下次启动小猫时更新。','kuro-status'));
    actionRow(updates,check,btn('版本记录', () => window.api.desktopPetsRelease()));
    updates.append(latest);summary.after(updates);
    about.append(stats);
  }else{
    actionRow(about,check,btn('版本记录', () => window.api.desktopPetsRelease()));
    about.append(stats,latest);
  }
  root.append(tabs, areas);
  view.replaceChildren(root);
  choose('look');

  let state, cursorCard;
  function optionsFor(input, builtin, custom, prefix) {
    const options = [...builtin.map((label, i) => [String(i), label]), ...custom.map(item => [prefix + item.id, item.name])];
    const signature = JSON.stringify(options);
    if (input.dataset.options === signature) return;
    const selected = new Set([...input.selectedOptions].map(option => option.value));
    input.replaceChildren(...options.map(([value, label]) => new Option(label, value, false, selected.has(value))));
    input.dataset.options = signature;
  }
  return (next, busy) => {
    state = next;
    if (managedByFeimo && next.gameMode !== undefined && !cursorCard && window.createCursorCatCard) {
      cursorCard = window.createCursorCatCard();
      summary.after(cursorCard);
    }
    const config = next.config;
    version.textContent = 'v' + next.version;
    status.textContent = !next.ready ? '桌宠组件缺失' : next.starting ? '正在启动桌宠…' : next.running ? '桌宠正在运行'
      : next.standalone ? '检测到正在运行的 FeiMo 小猫键盘，可点启动接入' : '桌宠已退出';
    start.disabled = busy || next.starting || next.running || !next.ready;
    if (managedByFeimo) {
      if(next.desktopOnly)status.textContent='纯净桌面已暂时收起小猫';
      if(next.gameMode)status.textContent+=' · 游戏模式已开启';
      gestureHint.textContent = next.gameMode
        ? 'Dock、顶部胶囊和快捷键已暂停。双击小猫或在系统托盘中退出游戏模式。'
        : (next.gameMode===false ? '全屏游戏自动进入游戏模式，双击小猫可手动切换。Shift＋双击打开快捷操作，右键打开设置。' : '双击小猫打开快捷操作，右键打开桌宠设置。') + '双击 Alt 开始对话，再按 Alt 发送，也可按住第二下说话，松开发送。';
      start.textContent=next.desktopOnly?'退出纯净桌面并启动小猫':'开启桌宠';
      start.hidden=next.running;
      stop.hidden=next.desktopOnly||(!next.running&&!next.enabled);
    }
    stop.disabled = busy || (managedByFeimo?!next.enabled:!next.running);
    auto.checked = next.autoStart;
    auto.disabled = busy;
    for (const { fieldset } of categories.values()) fieldset.disabled = busy || !next.running || !config;
    if(managedByFeimo){
      catUpdates.checked=next.autoUpdate!==false;
      catUpdates.disabled=busy;
      check.disabled=busy||next.checking;
      check.textContent=next.checking?'检查中…':'检查更新';
      latest.textContent=next.checking?'正在检查官方发布和适配包…':next.updateMessage||
        (next.lastCheck?'上次检查 · '+new Date(next.lastCheck).toLocaleString('zh-CN'):'');
      latest.hidden=!latest.textContent;
    }else if(next.latestVersion)latest.textContent='可用版本 '+next.latestVersion;
    if (!config) return;
    optionsFor(coat, coats, config.skins, 'custom:');
    optionsFor(keyboard, keyboardThemes, config.keyboards, 'custom:');
    optionsFor(skinList, [], config.skins, '');
    optionsFor(keyboardList, [], config.keyboards, '');
    for (const [key, input] of controls) {
      if (input.type === 'checkbox') input.checked = config[key];
      else if (document.activeElement !== input) {
        const custom = key === 'coat' ? config.customSkin : key === 'keyboard' ? config.customKeyboard : '';
        input.value = custom ? 'custom:' + custom : config[key];
      }
    }
    controls.get('obsHideDesktop').disabled = !config.obs;
    skinDirectory.textContent = config.skinsDirectory;
    admin.disabled = config.isElevated;
    editButton.textContent = config.edit ? '完成调整' : '在桌面调整';
    editButton.setAttribute('aria-pressed', String(config.edit));
    editHint.hidden = !config.edit;
    stats.textContent = '今日击键 ' + config.keystrokes + ' 次 · 摸猫 ' + config.petSessions + ' 次';
  };
};
