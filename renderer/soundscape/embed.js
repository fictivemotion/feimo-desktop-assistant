// Loaded in the mirror's scope before its startup. The original UI and spatial graph stay in that frame.
let feimoWanted = false;
let feimoIsolated = true;
let feimoRevision = -1;
let feimoIdle;
let feimoOutput;
let feimoDecoding = 0;
let feimoStatus;
const feimoDecodeQueue = [];

function feimoPost(type, data = {}) {
  parent.postMessage({ type: 'feimo:soundscape:' + type, ...data }, '*');
}

function feimoGate() {
  feimoOutput = state.context.createGain();
  feimoOutput.gain.value = 0;
  return feimoOutput;
}

function feimoReport() {
  const live = state.sources.filter(source => !source.muted && source.volume > 0);
  const possible = live.some(source => !state.audio.get(source.id)?.failed);
  const status = {
    revision: feimoRevision, isolated: feimoIsolated && (!state.context || state.context.state === 'suspended'),
    playing: feimoWanted && possible,
    loading: feimoWanted && !feimoIsolated && live.some(source => {
      const record = state.audio.get(source.id);
      return !record || record.loading;
    })
  };
  const key = JSON.stringify(status);
  if (key === feimoStatus) return;
  feimoStatus = key;
  feimoPost('report', status);
}

function feimoDecodeNext() {
  while (feimoDecoding < 2 && feimoDecodeQueue.length) {
    const { id, record, context, signal, resolve, reject } = feimoDecodeQueue.shift();
    if (signal.aborted || state.context !== context || state.audio.get(id) !== record) {
      resolve(null);
      continue;
    }
    feimoDecoding++;
    fetch('assets/audio/' + id + '.ogg', { signal }).then(async response => {
      if (!response.ok) throw new Error('本地音源读取失败');
      const bytes = await response.arrayBuffer();
      if (signal.aborted) return null;
      return context.decodeAudioData(bytes);
    }).then(resolve, reject).finally(() => {
      feimoDecoding--;
      feimoDecodeNext();
    });
  }
}

function feimoDecode(id, record) {
  return new Promise((resolve, reject) => {
    record.abort = new AbortController();
    feimoDecodeQueue.push({ id, record, context: state.context, signal: record.abort.signal, resolve, reject });
    feimoDecodeNext();
  });
}

const originalDestroyAudioNode = destroyAudioNode;
destroyAudioNode = function (node) {
  node.abort?.abort();
  if (!node.voices) return;
  originalDestroyAudioNode(node);
  for (const part of [node.gain, node.carrySend, node.spatialSourceGain, node.highpass, node.splitter, node.merger]) part.disconnect();
};

const originalLoadAudioSource = loadAudioSource;
loadAudioSource = function (source) {
  return originalLoadAudioSource(source).finally(feimoReport);
};

syncAudioSources = function () {
  if (!state.context) return;
  const active = state.sources.filter(source => !source.muted && source.volume > 0);
  const ids = new Set(active.map(source => source.id));
  for (const [id, node] of state.audio) {
    if (!ids.has(id) || (node.loading && state.audioMuted)) {
      state.audio.delete(id);
      destroyAudioNode(node);
      refreshSourceLabel(id);
    }
  }
  if (state.audioMuted) return;
  for (const source of active) {
    if (!state.audio.has(source.id)) void loadAudioSource(source);
  }
};

const originalUpdateAudioMix = updateAudioMix;
updateAudioMix = function () {
  originalUpdateAudioMix();
  feimoReport();
};

function feimoRelease() {
  const context = state.context;
  if (feimoWanted || !context) return;
  for (const [id, node] of state.audio) {
    state.audio.delete(id);
    destroyAudioNode(node);
    refreshSourceLabel(id);
  }
  Object.assign(state, { context: null, master: null, directGain: null, carryGain: null, spatialGain: null, spatialMix: null });
  feimoOutput = null;
  void context.close().catch(() => {});
}

function feimoApplyTransport() {
  const audible = feimoWanted && !feimoIsolated;
  state.audioMuted = !audible;
  elements.audioButton.classList.toggle('playing', feimoWanted);
  elements.audioButton.setAttribute('aria-pressed', String(feimoWanted));
  const label = feimoWanted ? 'Pause' : 'Listen';
  elements.audioButton.querySelector('span').textContent = label;
  elements.audioButton.setAttribute('aria-label', label + ' · 白噪音');
  document.documentElement.toggleAttribute('data-voice-paused', feimoIsolated && feimoWanted);

  clearTimeout(feimoIdle);
  if (!audible) {
    if (feimoOutput) feimoOutput.gain.value = 0;
    clearInterval(state.segmentTimer);
    state.segmentTimer = 0;
    updateAudioMix();
    if (state.context?.state === 'running') {
      void state.context.suspend().then(feimoReport, feimoReport);
    }
    if (!feimoWanted && state.context) feimoIdle = setTimeout(feimoRelease, 90000);
    return;
  }
  if (!ensureAudioGraph()) {
    feimoWanted = false;
    feimoApplyTransport();
    return;
  }
  const context = state.context;
  advanceCoachmarkAfterListening();
  void context.resume().then(() => {
    if (context !== state.context || !feimoWanted || feimoIsolated) return;
    feimoOutput.gain.value = 1;
    startSegmentScheduler();
    updateAudioMix();
    runSegmentScheduler();
  }).catch(() => {
    if (context !== state.context || !feimoWanted || feimoIsolated) return;
    feimoWanted = false;
    feimoApplyTransport();
    toast('无法播放白噪音，请重新点击播放');
  });
  feimoReport();
}

startAudio = function () {
  if (feimoRevision < 0) return;
  state.audioStarted = true;
  feimoWanted = true;
  for (const [id, record] of state.audio) {
    if (record.failed) state.audio.delete(id);
  }
  feimoApplyTransport();
};

toggleAudio = function () {
  if (!feimoWanted) startAudio();
  else {
    feimoWanted = false;
    feimoApplyTransport();
  }
};

handlePlaybackVisibility = function () {
  if (!state.audioMuted && state.context) runSegmentScheduler();
};

shareSoundscape = function () {
  if (!state.sources.some(source => !source.muted)) {
    toast('请至少选择一个声音');
    return;
  }
  feimoPost('share', { url: 'https://noises.online/?soundscape=' + encodeSharedSoundscape() });
};

function feimoImportLink(text) {
  let mix;
  try {
    const url = new URL(text);
    if (url.origin !== 'https://noises.online') throw new Error();
    const share = url.searchParams.get(SHARED_PARAM);
    mix = normalizeSoundscape(share ? decodeSharedSoundscape(share) : decodeV1Genstr(url.searchParams.get(LEGACY_PARAM)));
    if (!mix?.sources.length) throw new Error();
  } catch {
    toast('无法打开这条声景分享链接');
    return;
  }
  stopWalking(false);
  for (const node of state.audio.values()) destroyAudioNode(node);
  state.audio.clear();
  applySoundscapeState(mix);
  state.selectedSourceId = null;
  state.mapSessionIds = new Set(mix.sources.filter(source => !source.muted).map(source => source.id));
  saveState();
  closeSets();
  renderZoomControls();
  renderCategories();
  renderSoundGrid();
  if (state.view === 'map') renderMap();
  else showView('map');
  updateAudioMix();
  toast('已打开分享的声景');
}

function feimoReady() {
  const importForm = document.createElement('form');
  importForm.className = 'sets-save feimo-import';
  importForm.innerHTML = '<input type="url" maxlength="8200" required placeholder="粘贴 Noises.Online 分享链接" aria-label="声景分享链接"><button type="submit">导入链接</button>';
  importForm.addEventListener('submit', event => {
    event.preventDefault();
    feimoImportLink(importForm.querySelector('input').value.trim());
  });
  elements.setsSaveForm.after(importForm);

  document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="https://"]');
    if (!link) return;
    event.preventDefault();
    feimoPost('link', { url: link.href });
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !elements.setsOverlay.hidden || !elements.mapSettingsOverlay.hidden ||
        !elements.developerOverlay.hidden || event.target.closest?.('.source-editor')) return;
    feimoPost('close');
  });
  addEventListener('message', event => {
    if (event.source !== parent) return;
    const message = event.data;
    if (message?.type === 'feimo:soundscape:copied') {
      toast(message.ok ? '声景分享链接已复制' : '无法复制分享链接');
    } else if (message?.type === 'feimo:soundscape:control' && message.revision >= feimoRevision) {
      feimoRevision = message.revision;
      feimoStatus = null;
      if (typeof message.pausedForVoice === 'boolean') feimoIsolated = message.pausedForVoice;
      if (message.playing === false) feimoWanted = false;
      if (feimoWanted || state.context) feimoApplyTransport();
      else feimoReport();
    }
  });
  feimoPost('ready');
}
