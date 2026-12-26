'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalize, horizontalLeft } = require('../lib/bubble-appearance');

test('older preferences keep their existing appearance and use the default horizontal position', () => {
 const old = { topGap: 64, night: true, backgroundOpacity: 0.6, fontSize: 20 };
 assert.deepEqual(normalize(old), {...old, textColor: null, horizontalPosition: null});
 assert.equal(normalize(null).horizontalPosition, null);
 assert.equal(normalize({ horizontalPosition: 0 }).horizontalPosition, 0);
 assert.equal(normalize({ horizontalPosition: -250 }).horizontalPosition, -100);
 assert.equal(normalize({ horizontalPosition: 349 }).horizontalPosition, 100);
 assert.equal(normalize({ horizontalPosition: '35' }).horizontalPosition, null);
});

test('horizontal endpoints keep both edges inside desktop and narrow overlays', () => {
 for (const [viewport,width] of [[1000,170],[1000,560],[320,256]]) {
  assert.equal(horizontalLeft(viewport,width,-100),8);
  assert.equal(horizontalLeft(viewport,width,100)+width,viewport-8);
  assert.ok(Math.abs(horizontalLeft(viewport,width,0)+(width-viewport)/2)<1);
 }
});
