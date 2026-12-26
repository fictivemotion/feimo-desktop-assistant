'use strict';

function workbenchBounds(area, previous) {
  const margin = 16;
  const availableWidth = Math.max(1, area.width - margin * 2);
  const availableHeight = Math.max(1, area.height - margin * 2);
  const valid = previous && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(previous[key]));
  const width = Math.round(Math.min(availableWidth, Math.max(560, valid ? previous.width : 1160)));
  const height = Math.round(Math.min(availableHeight, Math.max(460, valid ? previous.height : 810)));
  const x = valid ? previous.x : area.x + (area.width - width) / 2;
  const y = valid ? previous.y : area.y + (area.height - height) / 2;
  return {
    x: Math.round(Math.max(area.x + margin, Math.min(x, area.x + area.width - width - margin))),
    y: Math.round(Math.max(area.y + margin, Math.min(y, area.y + area.height - height - margin))),
    width, height,
  };
}

module.exports = { workbenchBounds };
