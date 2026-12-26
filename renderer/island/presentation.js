'use strict';
(() => {
  let current;
  function apply(surface) {
    if (!['hidden', 'sprite', 'capsule', 'workbench'].includes(surface) || current === surface) return;
    current = surface;
    document.body.dataset.topState = surface;
    document.body.classList.toggle('capsule-hidden', surface === 'hidden');
    document.getElementById('island').classList.toggle('idle-dot', surface === 'hidden');
    if (surface === 'hidden' || surface === 'sprite') document.getElementById('quick-pills').hidden = true;
    window.IslandCards?.place();
    window.IslandHit?.();
    window.dispatchEvent(new CustomEvent('feimo:surface', {detail:surface}));
  }
  // All three views share one initial IPC snapshot. A newer push wins a race with startup.
  let snapshot;
  api.onIslandChanged(state => { snapshot = state; });
  const initial = api.islandState().then(state => snapshot || state);
  window.IslandPresentation = { apply, get: () => current || 'hidden', initial };
  api.onIslandPresentation(apply);
})();
