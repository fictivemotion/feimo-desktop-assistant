'use strict';

window.WorkbenchNavigation = (() => {
  // One catalogue drives the sidebar, keyboard cycling and the command palette.
  const groups = [
    ['助手', [
      ['voice', '语音听写', 'Microphone', '语音输入 麦克风 录音 dictation'],
      ['chat', '问答', 'ChatDots', '对话 提问 人工智能 AI'],
      ['process', '快捷处理', 'MagicWand', '文字清洗 提取 图片识别 OCR'],
      ['files', '文件库', 'Folder', '文件管理 项目 资料'],
      ['agents', 'Agent', 'CodeSquare', '开发 编程 会话 Codex Claude'],
    ]],
    ['工作区', [
      ['schedule', '日程', 'CalendarDays', '提醒 日历 计划 calendar'],
      ['focus', '专注计时', 'Timer', '番茄钟 倒计时'],
      ['clipboard', '剪贴板', 'ClipboardText', '复制粘贴 历史记录'],
      ['notes', '速记', 'NoteText', '备忘录 笔记'],
      ['palette', '配色', 'Palette', '颜色 色板 取色'],
      ['music', '音乐', 'Music', '播放器 歌词'],
    ]],
    ['个性化', [
      ['desktop', '桌面', 'Widget', 'Dock 程序坞 启动 任务栏 图标 隐藏 美化'],
      ['desktop-pets', '桌宠', 'Paw', 'FeiMo 小猫键盘 猫 互动 按键气泡 对话'],
      ['widgets', '悬浮卡片', 'Copy', '桌面卡片 小组件'],
    ]],
  ];
  const actions = [
    ['desktop:apps', '应用库', 'Widget', '应用启动器 开始菜单 已安装程序'],
    ['settings', '设置', 'Setting', '偏好 常规'],
    ['usage', 'Token 用量', 'ChartBar', 'Agent 消耗 统计'],
    ['voice:recognition', '语音识别服务', 'Soundwave', '听写 离线 ASR'],
    ['voice:dictionary', '热词词典', 'DocumentText', '语音 纠正 识别'],
    ['voice:polish', 'AI 校对', 'MagicWand', '语音 润色'],
    ['focus:soundscape', '白噪音', 'Music', '声景 睡眠 环境音'],
    ['focus:stats', '专注统计', 'ChartBar', '计时 记录 热力图'],
    ['settings:model', '模型设置', 'Cpu', 'AI 服务 密钥 API'],
    ['settings:shortcuts', '快捷键', 'Keyboard', '热键'],
    ['settings:connections', '服务连接', 'Widget', 'GitHub 在线歌词 语音合成'],
    ['settings:privacy', '隐私设置', 'ShieldLock', '安全'],
    ['theme:dark', '切换到深色主题', 'Moon', '外观 夜间 暗色'],
    ['theme:light', '切换到浅色主题', 'Sun', '外观 日间 亮色'],
    ['theme:system', '主题跟随系统', 'Widget', '外观 自动'],
  ];
  const all = [...groups.flatMap(([, items]) => items), ...actions];
  const labels = new Map(all.map(([id, label]) => [id, label]));
  const nav = document.getElementById('tabs');
  const dialog = document.getElementById('command-palette');
  const query = document.getElementById('command-query');
  const list = document.getElementById('command-results');
  const empty = document.getElementById('command-empty');
  const theme = document.getElementById('theme-switch');
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const storage = {
    read(key) { try { return localStorage.getItem(key); } catch { return null; } },
    write(key, value) { try { localStorage.setItem(key, value); } catch { /* Transient profile. */ } },
  };
  let selected = -1;
  let coding = true;
  let themeChoice = storage.read('workbench.theme') || 'system';
  let recent = (storage.read('workbench.recent') || '').split(',').filter(id => labels.has(id));
  const enabled = id => coding || !['agents', 'usage'].includes(id);

  function setTheme() {
    const dark = themeChoice === 'system' ? systemDark.matches : themeChoice === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const next = dark ? '浅色' : '深色';
    theme.title = '切换到' + next + '主题';
    theme.setAttribute('aria-label',theme.title);
    theme.replaceChildren(ReiconFilled.create(dark ? 'Sun' : 'Moon', 17));
  }
  function chooseTheme(value) {
    themeChoice = value;
    storage.write('workbench.theme',themeChoice);
    setTheme();
  }
  theme.onclick = () => chooseTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  systemDark.addEventListener('change',setTheme);
  setTheme();

  for(const [name, entries] of groups) {
    const group = document.createElement('section');
    group.setAttribute('aria-label',name);
    const title = document.createElement('h2');
    title.textContent = name;
    group.append(title);
    for (const [id, label, icon] of entries) {
      const button = document.createElement('button');
      button.className = 'tab';
      button.dataset.tab = id;
      button.title = label;
      button.setAttribute('aria-label', label);
      const caption = document.createElement('span');
      caption.className = 'nav-label';
      caption.textContent = label;
      button.append(ReiconFilled.create(icon, 17), caption);
      if (id === 'agents') {
        const dot = document.createElement('span');
        dot.id = 'agents-dot';
        dot.className = 'dot hidden';
        button.append(dot);
      }
      group.append(button);
    }
    nav.append(group);
  }
  const tabs = [...document.querySelectorAll('#workspace-nav .tab')];
  for (const button of tabs) button.onclick = () => window.switchTab(button.dataset.tab);

  function highlight(id) {
    for (const tab of tabs) {
      const active = tab.dataset.tab === id;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-current', active ? 'page' : 'false');
      if (active && nav.contains(tab)) tab.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  function cycle(step) {
    const routes = tabs.filter(tab => enabled(tab.dataset.tab));
    const position = Math.max(0, routes.findIndex(tab => tab.classList.contains('active')));
    window.switchTab(routes[(position + step + routes.length) % routes.length].dataset.tab);
  }
  function select(index) {
    if (selected >= 0) list.children[selected]?.setAttribute('aria-selected','false');
    if (!list.children.length) {
      selected = -1;
      query.removeAttribute('aria-activedescendant');
      return;
    }
    selected = (index + list.children.length) % list.children.length;
    const row = list.children[selected];
    row.setAttribute('aria-selected','true');
    row.scrollIntoView({block:'nearest'});
    query.setAttribute('aria-activedescendant', row.id);
  }
  function search() {
    const text = query.value.trim().toLowerCase();
    const parts = text.split(/\s+/);
    const matches = all.filter(([id, label, , keywords]) => {
      const terms = [id, label, keywords].join(' ').toLowerCase();
      return enabled(id) && parts.every(part => terms.includes(part));
    });
    const rank = ([id,label]) => {
      if (!text) return recent.includes(id) ? recent.indexOf(id) : recent.length;
      if (label.toLowerCase() === text || id === text) return 0;
      return label.toLowerCase().startsWith(text) ? 1 : 2;
    };
    matches.sort((a,b) => rank(a) - rank(b));
    const fragment = document.createDocumentFragment();
    for (const [id, label, icon] of matches) {
      const row = document.createElement('div');
      row.id = 'route-' + id.replace(':', '-');
      row.dataset.route = id;
      row.setAttribute('role', 'option');
      row.append(ReiconFilled.create(icon,18), document.createTextNode(label));
      if (!text && recent.includes(id)) {
        const hint = document.createElement('small');
        hint.textContent = '最近使用';
        row.append(hint);
      }
      fragment.append(row);
    }
    list.replaceChildren(fragment);
    list.scrollTop = 0;
    empty.hidden = matches.length > 0;
    select(0);
  }
  function open() {
    if (dialog.open) return;
    query.value = '';
    dialog.showModal();
    search();
    query.focus();
  }
  function choose(row) {
    if (!row) return;
    const id = row.dataset.route;
    recent = [id, ...recent.filter(item => item !== id)].slice(0,4);
    storage.write('workbench.recent',recent.join(','));
    dialog.close();
    if (id.startsWith('theme:')) chooseTheme(id.slice(6));
    else window.switchTab(id);
  }
  for (const button of document.querySelectorAll('.command-launch')) button.onclick = open;
  document.getElementById('command-close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
  });
  query.oninput = search;
  list.onclick = event => choose(event.target.closest('[data-route]'));
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (dialog.open && event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      if (!dialog.open && document.querySelector('dialog[open]')) return;
      event.preventDefault();
      open();
    } else if (dialog.open && ['ArrowDown','ArrowUp','Enter'].includes(event.key)) {
      if (event.key === 'Enter' && event.target !== query) return;
      event.preventDefault();
      if (event.key === 'Enter') choose(list.children[selected]);
      else select(selected + (event.key === 'ArrowDown' ? 1 : -1));
    }
  });
  return {
    highlight, cycle,
    label: id => labels.get(id),
    setCoding: enabled => { coding = enabled; },
  };
})();
