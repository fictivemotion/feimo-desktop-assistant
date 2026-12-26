'use strict';

(() => {
  const api = window.api;
  const root = document.getElementById('focus-soundscape');
  const origin = 'feimo-soundscape://local';
  const prefix = 'feimo:soundscape:';
  let frame, frameId, pageTimer, loading;

  function control(value) {
    frame?.contentWindow?.postMessage({ ...value, type: prefix + 'control' }, origin);
  }

  function showError(text) {
    clearTimeout(pageTimer);
    if (frame) api.soundscapeDetach(frameId);
    frame = null;
    root.innerHTML = '<div class="card soundscape-setup"><p role="status"></p><button class="btn primary" type="button">选择素材目录</button><button class="btn" type="button">重试</button></div>';
    root.querySelector('p').textContent = text;
    const [choose, retry] = root.querySelectorAll('button');
    choose.onclick = async () => {
      choose.disabled = retry.disabled = true;
      try {
        const value = await api.soundscapeSelect();
        if (value) showPage(value);
      } catch (error) { showError(error.message); }
      finally { choose.disabled = retry.disabled = false; }
    };
    retry.onclick = load;
  }

  function showPage(value) {
    if (value?.url !== origin + '/index.html') {
      showError(value?.error || '白噪音界面未能打开，请重试。');
      return;
    }
    frame = document.createElement('iframe');
    frame.title = '白噪音 · Noises.Online 声景';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    frame.setAttribute('allow', "autoplay; microphone 'none'; camera 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
    frameId = crypto.randomUUID();
    frame.src = value.url;
    root.replaceChildren(frame);
    pageTimer = setTimeout(() => showError('声景界面加载超时，请重试。'), 12000);
  }

  async function load() {
    if (frame || loading) return;
    loading = true;
    root.innerHTML = '<p class="soundscape-setup" role="status">正在打开白噪音…</p>';
    try { showPage(await api.soundscapePage()); }
    catch (error) { showError(error.message); }
    finally { loading = false; }
  }

  addEventListener('message', async event => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== origin) return;
    const value = event.data;
    const id = frameId;
    if (value?.type === prefix + 'ready') {
      try {
        const state = await api.soundscapeAttach(id);
        if (id !== frameId || !frame) return;
        if (!state) { showError('白噪音已在另一个工作台打开。'); return; }
        clearTimeout(pageTimer);
        control(state);
      } catch (error) { if (id === frameId) showError(error.message); }
    } else if (value?.type === prefix + 'report') {
      api.soundscapeReport(id, value);
    } else if (value?.type === prefix + 'close') {
      void api.hideWorkbar();
    } else if (value?.type === prefix + 'share' || value?.type === prefix + 'link') {
      const copy = value.type === prefix + 'share';
      const ok = await api.soundscapeLink(id, value.url, copy).catch(() => false);
      if (copy && id === frameId) frame?.contentWindow?.postMessage({ type: prefix + 'copied', ok }, origin);
    }
  });
  api.onSoundscapeControl(value => { if (value.frame === frameId) control(value); });
  addEventListener('pagehide', () => { if (frame) api.soundscapeDetach(frameId); });
  window.TABS.soundscape = { onShown: load };
})();
