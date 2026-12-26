'use strict';

const icons = {calendar:'CalendarDays',todo:'ClipboardText',files:'Folder',notes:'NoteText',chat:'ChatDots'};
const rail = document.querySelector('nav');
const buttons = new Map();
let drag = null;
let hoverTimer;

async function action(button, value) {
  try {
    await window.widgetRail.action(button.tab.id, value);
  } catch (error) {
    if (button.isConnected) button.title = error.message;
  }
}

function createTab(tab) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.kind = tab.kind;
  const face = document.createElement('span');
  face.dataset.rainGlass = '';
  face.append(ReiconFilled.create(icons[tab.kind],20));
  button.append(face);
  button.addEventListener('click', event => {
    if (event.detail && button.ignoreClick) return;
    void action(button,'open');
  });
  button.addEventListener('pointerenter', () => {
    clearTimeout(hoverTimer);
    if (button.tab.collapseBehavior !== 'smart' || drag) return;
    hoverTimer = setTimeout(() => {
      if (!drag && button.isConnected && button.matches(':hover')) void action(button,'open');
    },300);
  });
  button.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
  button.addEventListener('pointerdown', event => {
    clearTimeout(hoverTimer);
    button.ignoreClick = false;
    if (event.button !== 0 || button.tab.locked || drag) return;
    button.setPointerCapture(event.pointerId);
    // The rail stays anchored to the work area throughout the drag. Local
    // coordinates stay in the same DIP space as the tab positions.
    drag = {button, pointerId:event.pointerId, x:event.clientX, y:event.clientY, frame:0, moved:false};
  });
  button.addEventListener('lostpointercapture',finish);
  rail.append(button);
  buttons.set(tab.id,button);
  return button;
}

// A native shape change during reordering can retarget pointerup to the
// neighbouring tab. Track the pointer on the rail, independent of its target.
document.addEventListener('pointermove', event => {
  if (!drag || drag.pointerId !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!drag.moved) {
    if (Math.hypot(dx,dy) < 6) return;
    drag.moved = drag.button.ignoreClick = true;
    void action(drag.button,{phase:'start'});
  }
  drag.pending = {phase:'move',dx,dy};
  if (!drag.frame) drag.frame = requestAnimationFrame(() => {
    if (!drag) return;
    drag.frame = 0;
    void action(drag.button,drag.pending);
  });
});

function finish(event) {
  if (!drag || drag.pointerId !== event.pointerId) return;
  const {button,x,y,frame,moved} = drag;
  drag = null;
  cancelAnimationFrame(frame);
  if (!moved) return;
  const phase = event.type === 'pointerup' ? 'end' : 'cancel';
  void action(button,{phase,dx:event.clientX-x,dy:event.clientY-y});
}
document.addEventListener('pointerup',finish,true);
document.addEventListener('pointercancel',finish,true);

window.widgetRail.onTabs(tabs => {
  for (const [id,button] of buttons) {
    if (tabs.some(tab => tab.id === id)) continue;
    button.remove();
    buttons.delete(id);
  }
  for (const tab of tabs) {
    const button = buttons.get(tab.id) || createTab(tab);
    button.tab = tab;
    button.title = tab.title;
    button.setAttribute('aria-label','展开'+tab.title);
    button.dataset.side = tab.dockSide;
    button.dataset.theme = tab.theme;
    button.dataset.material = tab.material;
    button.dataset.moving = String(tab.moving);
    button.dataset.undock = String(tab.undock);
    button.style.setProperty('--surface-alpha',tab.opacity);
    // The shaped strip has no Windows backdrop brush. Only tint the tab faces.
    const surface=FeimoWidgetMaterials.appearance(tab.material,tab.opacity,tab.materialIntensity,false);
    button.style.setProperty('--surface-tint',surface.tint);
    button.style.setProperty('--surface-grain',surface.grain);
    button.style.setProperty('--corner',Math.min(tab.radius,20)+'px');
    button.style.top = tab.y+'px';
    button.style.height = tab.height+'px';
    button.style.cursor = tab.locked ? 'pointer' : tab.moving ? 'grabbing' : 'grab';
  }
});
