'use strict';
/** 工作栏壳：页签路由、状态头、底部输入、全局键盘。 */
(() => {
  const $ = (s) => document.querySelector(s);
  const api = window.api;
  if(new URLSearchParams(location.search).has('embedded'))document.body.classList.add('embedded');

  // ---------- 页签 ----------
  const usageView=document.getElementById('view-usage');
  const agentView=document.getElementById('view-agents');
  const sessionsHeading=document.createElement('h2');
  sessionsHeading.className='agent-section-title';
  sessionsHeading.textContent='Coding 会话';
  sessionsHeading.tabIndex=-1;
  const jumpToSessions=()=>{
    sessionsHeading.focus({preventScroll:true});
    sessionsHeading.scrollIntoView({block:'start'});
  };
  agentView.prepend(usageView,sessionsHeading);
  usageView.querySelector('#u-sessions').addEventListener('click',jumpToSessions);
  usageView.classList.remove('view');usageView.classList.add('agent-usage');
  const views = {};
  for (const v of document.querySelectorAll('.view')) {
    views[v.id.replace('view-', '')] = v;
  }
  let active = 'voice',edition={coding:true},navigated=false;
  let currentRoute = 'voice';
  const navigation = window.WorkbenchNavigation;
  const actions = {
    chat:'回到最新', process:'读取剪贴板', agents:'刷新', schedule:'新建日程',
    files:'添加文件',
  };
  // These views build charts, start playback timers or subscribe to private data.
  // Load the script list in order, once per window, only on first use.
  const modules = new Map([
    ['focus', ['tabs/focus.js', 'tabs/soundscape.js']],
    ['music', ['../island/music-timeline.js', 'tabs/music.js']],
    ['tools', ['tabs/tools.js']],
    ['voice', ['tabs/voice.js', 'lib/voice-stats.js']],
  ]);
  const scripts = new Map();
  function loadScript(src) {
    if (!scripts.has(src)) {
      scripts.set(src, new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = false;
        script.onload = resolve;
        script.onerror = () => {
          scripts.delete(src);
          script.remove();
          reject(new Error('模块加载失败，请重新打开该页面。'));
        };
        document.head.appendChild(script);
      }));
    }
    return scripts.get(src);
  }
  let navigationId = 0;
  async function showModule(name, sub, id) {
    const files = modules.get(name);
    if (files) {
      await Promise.all(files.map(loadScript));
      modules.delete(name);
    }
    if (id !== navigationId) return;
    const tab = window.TABS[name];
    // The focus module already refreshes when its script runs.
    const refresh = files && name === 'focus' ? undefined : tab?.onShown?.(sub);
    if (sub && ['tools', 'focus', 'voice'].includes(name)) tab?.show(sub);
    await refresh;
  }

  function showRouteHeader(route) {
    const title = navigation.label(route);
    if (title) $('#page-title').textContent = title;
    navigation.highlight(route);
  }

  function switchTab(name) {
    navigated = true;
    const id = ++navigationId;
    let [route, sub] = String(name || 'voice').split(':');
    if (edition.coding === false && ['agents','usage'].includes(route)) route = 'chat';
    if (route === 'connections') { route = 'settings'; sub = 'connections'; }
    if (route === 'widgets') { route = 'settings'; sub = 'desktop'; }
    if (['clipboard','notes','palette'].includes(route)) { sub = route; route = 'tools'; }
    if (route === 'soundscape') { route = 'focus'; sub = 'soundscape'; }
    if (route === 'tools' && !['clipboard','notes','palette'].includes(sub)) sub = 'clipboard';
    document.body.dataset.toolSection = route === 'tools' ? sub : '';
    name = route === 'usage' ? 'agents' : route;
    if (!Object.hasOwn(views,name)) name = 'chat';
    currentRoute = [name, sub].filter(Boolean).join(':');
    if (active === 'agents' && name !== 'agents') window.TABS.usage?.onHidden?.();
    active = name;
    api.workbarScene?.(name);
    const item = name === 'tools' ? sub : name === 'settings' && sub === 'desktop' ? 'widgets' : name;
    showRouteHeader(item);
    const action = name === 'schedule' && views.schedule.classList.contains('editing') ? '返回日程' : actions[name];
    $('#page-action').textContent = action || '';
    $('#page-action').hidden = !action;
    $('#page-new-chat').hidden = name !== 'chat';
    document.getElementById('panel').dataset.activeTab = name;
    for (const [k, v] of Object.entries(views)) v.classList.toggle('active', k === name);
    if (name === 'settings') {
      const ready = views.settings.querySelector('.settings-nav') ? Promise.resolve() : window.TABS.settings.build();
      ready.then(() => {
        if (id !== navigationId) return;
        const group = sub || 'general';
        const button = Array.from(views.settings.querySelectorAll('[data-settings-group]'))
          .find(button => button.dataset.settingsGroup === group);
        button?.click();
      });
    } else {
      showModule(name, sub, id).catch(error => {
        if (id === navigationId) UI.toast(error.message, true);
      });
    }
    if(name==='agents'){
      window.TABS.usage?.onShown?.();
      if(sub==='sessions')jumpToSessions();
      else agentView.scrollTop=0;
    }
  }
  views.settings.addEventListener('click', event => {
    const group = event.target.closest('[data-settings-group]')?.dataset.settingsGroup;
    if (!group || active !== 'settings') return;
    currentRoute = 'settings:' + group;
    showRouteHeader(group === 'desktop' ? 'widgets' : 'settings');
  });
  $('#open-schedule').addEventListener('click', () => switchTab('schedule'));
  window.switchTab = switchTab;
  window.addEventListener('message',e=>{if(e.source===parent&&e.data?.type==='feimo:workbench-navigate'&&document.body.classList.contains('embedded')){document.body.classList.toggle('primary-module',!!e.data.primary);switchTab(e.data.tab);}});
  $('#page-new-chat').addEventListener('click',()=>window.TABS.chat.newConversation());
  $('#page-action').addEventListener('click', () => {
    if (active === 'chat') { const el = $('#chat-scroll'); el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }
    else if (active === 'process') $('#pt-paste').click();
    else if (active === 'agents') {$('#ag-refresh').click();window.TABS.usage?.onShown?.();}
    else if (active === 'usage') $('#u-export').click();
    else if (active === 'schedule') window.TABS.schedule.toggleEditor();
    else if(active==='files') api.fileSelect().catch(e=>UI.toast(e.message,true));
  });

  // ---------- 键盘 ----------
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || !['Escape','Tab'].includes(e.key) || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') {
      const linkBar = document.getElementById('link-confirm');
      if (linkBar?.classList.contains('show')) { linkBar.classList.remove('show'); return; }
      if (active === 'schedule' && views.schedule.classList.contains('editing')) { window.TABS.schedule.toggleEditor(); return; }
      if (active === 'settings') { switchTab('chat'); return; }
      api.hideWorkbar();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Tab') {
      e.preventDefault();
      navigation.cycle(e.shiftKey ? -1 : 1);
    }
  });

  // ---------- 底部输入 ----------
  const input = $('#input');
  const send = $('#btn-send');
  if (!document.body.classList.contains('embedded')) {
    let retainSession = false;
    const navigationControls = '#workspace-nav, #command-palette, .command-launch, #open-schedule, #btn-attention, #v-hide, [data-voice-tab], [data-settings-group]';
    const retain = event => {
      if (!event.target.closest?.('#command-palette')) retainSession = true;
    };
    // An editing or action session can contain in-memory results outside form controls.
    for (const event of ['input', 'change', 'drop', 'paste', 'submit']) document.addEventListener(event, retain, true);
    document.addEventListener('click', event => {
      const target = event.target.closest?.('button, a, [role="button"]');
      if (target && !target.closest(navigationControls)) retain(event);
    }, true);
    window.feimoWorkbenchIdleState = () => ({
      route: currentRoute,
      idle: !retainSession && !input.value && !window.TABS.chat?.isBusy() &&
        !window.TABS.process?.keepsWorkbench() &&
        !document.querySelector('dialog[open], #focus-soundscape iframe'),
    });
  }
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      doSend();
    }
  });
  input.addEventListener('focus', () => window.api.setListening(true));
  input.addEventListener('blur', () => window.api.setListening(false));
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(110, input.scrollHeight) + 'px';
  });
  input.addEventListener('paste', async (e) => {
    const items = e.clipboardData?.items || [];
    for (const it of items) {
      if (it.type.startsWith('image/')) {
        e.preventDefault();
        const file = it.getAsFile();
        const r = new FileReader();
        r.onload = () => { switchTab('process'); window.TABS.process?.loadOcrImage(r.result); };
        r.readAsDataURL(file);
        return;
      }
    }
  });
  async function doSend() {
    const text = input.value.trim();
    if (!text) return;
    if (window.TABS.chat.isBusy()) { UI.toast('正在回答中，可以先停止当前回复'); return; }
    input.value = '';
    input.style.height = 'auto';
    if (active !== 'chat') switchTab('chat');
    await window.TABS.chat.send(text);
  }
  send.addEventListener('click', doSend);
  $('#btn-paste').addEventListener('click', async () => {
    const snap = await api.clipboardSnapshot();
    if (snap.kind === 'text') {
      switchTab('process');
      window.TABS.process.loadText(snap.text);
      UI.toast('已读取剪贴板文本');
    } else if (snap.kind === 'image') {
      switchTab('process');
      window.TABS.process.loadOcrImage(snap.dataUrl);
    } else {
      UI.toast('剪贴板为空', true);
    }
  });
  $('#btn-image').addEventListener('click', async () => {
    const snap = await api.clipboardSnapshot();
    if (snap.kind === 'image') {
      switchTab('process');
      window.TABS.process.loadOcrImage(snap.dataUrl);
    } else {
      // 选择文件
      window.TABS.process.pickImageFile();
    }
  });
  $('#btn-attention').addEventListener('click', () => switchTab('agents:sessions'));

  // ---------- 状态头 ----------
  const stateChip = $('#pet-state-chip');
  const nextEvent = $('#next-event');
  const today = $('#local-date');
  const dateFormat = new Intl.DateTimeFormat('zh-CN', {month:'long',day:'numeric',weekday:'short'});
  const stateText = {
    idle: '待机中', listening: '聆听中', processing: '处理中…', agentWorking: 'Agent 工作中',
    attention: '需要注意', completed: '已完成', failed: '出错了', sleeping: '休眠中',
  };
  api.onPetState((s) => {
    stateChip.textContent = s.detail || stateText[s.state] || s.state;
    stateChip.className = 'chip ' + s.state;
  });
  let calendarRequest = 0;
  function refreshNextEvent() {
    if (document.hidden || document.body.classList.contains('embedded')) return;
    today.textContent = dateFormat.format(Date.now());
    const request = ++calendarRequest;
    api.calendarView().then((v) => {
      if (request !== calendarRequest) return;
      const now = Date.now();
      const upcoming = (v.upcoming || []).filter((i) => new Date(i.startsAtUtc).getTime() > now && !i.allDay);
      const allday = (v.today || []).filter((i) => i.allDay);
      if (upcoming.length) {
        const n = upcoming[0];
        const mins = Math.round((new Date(n.startsAtUtc).getTime() - now) / 60000);
        const when = mins > 90 ? n.startsLocal.replace(/^(\S+月\S+日)\s*/, '$1 ') : mins <= 0 ? '进行中' : mins + ' 分钟后';
        nextEvent.innerHTML = `下一项 <b>${UI.esc(n.title)}</b> · ${UI.esc(when)}`;
      } else if (allday.length) {
        nextEvent.innerHTML = `今天全天：<b>${UI.esc(allday[0].title)}</b>`;
      } else {
        nextEvent.textContent = '暂无日程';
      }
    }).catch(() => { if (request === calendarRequest) nextEvent.textContent = '查看日程'; });
  }
  api.onCalendarChanged(refreshNextEvent);
  api.onCalendarFired(() => { refreshNextEvent(); switchTab('schedule'); });

  // Agents 注意力徽标
  api.onAgentsSnapshot((snap) => {
    const btn = $('#btn-attention');
    const dot = $('#agents-dot');
    if (snap.attentionCount > 0) {
      btn.classList.remove('hidden');
      btn.textContent = `${snap.attentionCount} 个需要处理`;
      dot.classList.remove('hidden');
    } else {
      btn.classList.add('hidden');
      dot.classList.add('hidden');
    }
  });

  // 外部导航（宠物/通知点击 → 指定页签）
  api.onNavigate((tab) => switchTab(tab));

  // 热键带入的剪贴板内容
  api.onProcessLoad((text) => window.TABS.process?.loadText(text));
  api.onOcrLoadImage((dataUrl) => {
    if (dataUrl) window.TABS.process?.loadOcrImage(dataUrl);
    else UI.toast('剪贴板中没有图片', true);
  });

  // ---------- 初始化 ----------
  // window.TABS 已在 lib/ui.js 初始化，各页签模块自行注册（此处不再重置）
  (async () => {
    edition=await api.appEdition?.()||{coding:true};document.body.classList.toggle('without-coding',edition.coding===false);
    navigation.setCoding(edition.coding !== false);
    if (document.body.classList.contains('embedded')) {
      parent.postMessage({type:'feimo:workbench-ready'},'*');
      return;
    }
    // A host navigation received during window creation takes priority.
    if (!navigated) requestAnimationFrame(() => { if (!navigated) switchTab('voice'); });
    let calendarTimer;
    function updateStatus() {
      clearInterval(calendarTimer);
      if (document.hidden) return;
      refreshNextEvent();
      calendarTimer = setInterval(refreshNextEvent, 60000);
    }
    document.addEventListener('visibilitychange', updateStatus);
    updateStatus();
  })();
})();

if(document.body.classList.contains("embedded")){document.addEventListener("focusin",e=>{if(e.target.matches("input,textarea,select"))parent.postMessage({type:"feimo:workbench-busy",busy:true},"*");});document.addEventListener("focusout",()=>setTimeout(()=>parent.postMessage({type:"feimo:workbench-busy",busy:document.activeElement?.matches("input,textarea,select")},"*"),100));}
