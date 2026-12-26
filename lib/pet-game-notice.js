'use strict';

// Reuse the disposable pet dialogue. A game notice must never acquire focus
// or leave the next conversation's close button and tool grid click-through.
const passive = new WeakSet();
function prepareDialogue(win, value) {
  const notice = value.phase === 'game';
  if (notice === passive.has(win)) return;
  win.setIgnoreMouseEvents(notice);
  win.setFocusable(!notice);
  if (notice) passive.add(win);
  else passive.delete(win);
}

function gameNotice(enabled) {
  return {phase:'game', enabled:!!enabled, text:enabled?'游戏模式已开启':'游戏模式已关闭'};
}

function noticeTimeout(value, current, dismiss) {
  const timer = setTimeout(() => {
    // A second double click or Alt conversation owns its own lifetime.
    if (current() === value) dismiss();
  }, 1650);
  timer.unref?.();
  return timer;
}

// Both input rectangles are in Electron DIP, including negative coordinates.
function dialogueBounds(pet, area, measuredHeight, state) {
  const notice = state.phase === 'game';
  const width = Math.max(1, Math.min(notice ? 148 : 348, area.width - 12));
  const height = Math.max(1, Math.min(notice ? 40 : measuredHeight, area.height));
  const center = Math.round(pet.x + (pet.width - width) / 2);
  const x = Math.max(area.x + 6, Math.min(area.x + area.width - width - 6, center));
  const gap = notice ? 3 : 6;
  const above = pet.y - height - gap;
  const preferred = above >= area.y ? above : pet.y + pet.height + gap;
  const y = Math.max(area.y, Math.min(area.y + area.height - height, preferred));
  return {x, y, width, height};
}

module.exports = {gameNotice, dialogueBounds, prepareDialogue, noticeTimeout};
