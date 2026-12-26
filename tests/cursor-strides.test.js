'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const sharp = require('sharp');

const side = 256, columns = 8, count = columns ** 2;
const pitch = side + 2; // Clear one-pixel border for eight-neighbour traversal.
const neighbours = [-pitch-1, -pitch, -pitch+1, -1, 1, pitch-1, pitch, pitch+1];

function silhouette(pixels, mask, queue) {
  let area = 0, margin = side, heaviest = 0, mass = 0, sx = 0, sy = 0;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const a = pixels[(y * side + x) * 4 + 3];
      if (!a) continue;
      margin = Math.min(margin, x, y, side-1-x, side-1-y);
      mass += a;
      sx += x * a;
      sy += y * a;
      // Ignore faint resampling fringes when looking for a disconnected hoof or tail.
      if (a < 32) continue;
      mask[(y+1) * pitch + x+1] = 1;
      area++;
    }
  }
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let length = 1;
    queue[0] = i;
    mask[i] = 0;
    for (let head = 0; head < length; head++) {
      const pixel = queue[head];
      for (const offset of neighbours) {
        const next = pixel + offset;
        if (mask[next]) {
          mask[next] = 0;
          queue[length++] = next;
        }
      }
    }
    heaviest = Math.max(heaviest, length);
  }
  return {pixels, area, margin, detached:area-heaviest, mass, x:sx/mass, y:sy/mass};
}

// Ignore invisible RGB and normalise by mean coverage, not the entire empty cell.
function difference(a, b) {
  let alpha = 0, colour = 0;
  const p = a.pixels, q = b.pixels;
  for (let i = 0; i < p.length; i += 4) {
    const u = p[i+3], v = q[i+3];
    if (!u && !v) continue;
    alpha += Math.abs(u-v);
    for (let c = i; c < i+3; c++) colour += Math.abs(p[c]*u - q[c]*v);
  }
  const mean = (a.mass+b.mass)/2;
  return {alpha:alpha/mean, colour:colour/(3*255*mean), shift:Math.hypot(a.x-b.x, a.y-b.y)};
}

for (const animal of ['sheep']) for (const gait of ['move','dash','drag']) {
  const name = animal+'-'+gait+'.webp';
  test(name+' has 64 connected, distinct, unclipped full-body frames and a smooth loop', async t => {
    const atlas = sharp(path.join(__dirname,'../renderer/cursor-image/strides',name));
    const {format,width,height,hasAlpha} = await atlas.metadata();
    assert.deepEqual([format,width,height,hasAlpha], ['webp',side*columns,side*columns,true]);
    const data = await atlas.toColourspace('srgb').raw().toBuffer();
    assert.equal(data.length, width*height*4);
    const mask = new Uint8Array(pitch*pitch), queue = new Uint32Array(side*side);
    const frames = [], problems = [];
    for (let n = 0; n < count; n++) {
      const pixels = Buffer.alloc(side*side*4);
      const x = (n % columns) * side, y = Math.floor(n/columns) * side;
      for (let row = 0; row < side; row++) {
        const from = ((y+row)*width+x)*4;
        data.copy(pixels, row*side*4, from, from+side*4);
      }
      const frame = silhouette(pixels, mask, queue);
      frames.push(frame);
      if (frame.area < side*side/10) problems.push('frame '+(n+1)+' nearly empty, area '+frame.area);
      if (frame.margin < 1) problems.push('frame '+(n+1)+' touches a cell edge');
      if (frame.detached > 8) problems.push('frame '+(n+1)+' has '+frame.detached+' detached pixels');
    }
    const steps = frames.map((frame,i)=>difference(frame,frames[(i+1)%count]));
    // Compare the wrap against ordinary steps only. Bound even a uniformly erratic cycle.
    const p90 = key => steps.slice(0,-1).map(step=>step[key]).sort((a,b)=>a-b)[Math.floor((count-1)*0.9)];
    const alphaLimit = Math.min(0.15, p90('alpha')*1.6);
    const colourLimit = Math.min(0.12, p90('colour')*1.6);
    const percent = value => (value*100).toFixed(2)+'%';
    steps.forEach(({alpha,colour,shift},i)=>{
      const pair = (i+1)+'→'+((i+1)%count+1);
      if (alpha < 0.0001) problems.push(pair+' repeats the silhouette');
      if (alpha > alphaLimit || colour > colourLimit || shift > 3)
        problems.push(pair+' jumps, alpha '+percent(alpha)+', colour '+percent(colour)+', centre '+shift.toFixed(2)+'px');
    });
    const wrap = steps.at(-1);
    t.diagnostic(name+' min margin '+Math.min(...frames.map(f=>f.margin))+'px, max detached '+
      Math.max(...frames.map(f=>f.detached))+', 64→1 alpha '+percent(wrap.alpha)+' (p90 '+percent(p90('alpha'))+
      '), colour '+percent(wrap.colour)+', centre '+wrap.shift.toFixed(2)+'px');
    assert.deepEqual(problems, [], name+'\n'+problems.join('\n'));
  });
}
