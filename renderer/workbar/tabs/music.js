'use strict';
(() => {
  const view = document.getElementById('view-music');
  const card = document.createElement('article');
  card.className = 'card workbench-music';
  view.append(card);
  let music = {}, signature = '';
  function update(value) {
    music = value || {};
    if (!view.classList.contains('active')) return;
    const next = JSON.stringify({ ...music, position: undefined, sampledAt: undefined });
    if (signature !== next) {
      signature = next;
      IslandWidgets.musicCard(card, music);
    }
    lyric();
  }
  function lyric() {
    if (!view.classList.contains('active')) return;
    const line = card.querySelector('.music-line');
    if (!line) return;
    const text = MusicTimeline.lineAt(music.lyrics || [], MusicTimeline.position(music)) || music.title;
    if (text && line.textContent !== text) line.textContent = text;
  }
  api.onIslandChanged(state => update(state.music));
  setInterval(lyric, 200);
  window.TABS.music = { onShown: () => IslandWidgets.safe(async () => update((await api.islandState()).music)) };
})();
