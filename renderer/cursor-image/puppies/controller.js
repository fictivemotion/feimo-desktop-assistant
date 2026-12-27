'use strict';
// No DOM, OS hooks or timer ownership. Advance with an absolute monotonic
// millisecond clock, a pointer snapshot in DIP, and one-shot host receipts.
(function (root, create) {
  const api = create();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PupMotion = api;
})(globalThis, function () {
  const { PI, atan2, sin, cos, hypot, abs, min, max, exp } = Math;
  const tau = PI * 2;
  const times = Object.freeze({
    hover: 4000, move: 720, dash: 440, turn: 260, click: 260, double: 320,
    right: 300, hold: 135, drag: 640, drop: 240, wheelUp: 360, wheelDown: 360,
    delete: 300, undo: 300, copy: 260, paste: 300, rest: 900, wake: 320,
    braced: 2800, fall: 580, tease: 1500, sit: 4000, lie: 2100, sleep: 3600,
    shake: 1100, bark: 1100, busy: 3200, pounce: 520, dizzy: 2300,
    guard: 2200, catchBone: 580, meal: 3600, curlSleep: 4200,
    beg: 1800, invite: 1680, sniff: 1100
  });
  const spans = Object.freeze({ move: 183, dash: 388, drag: 272 });
  const receipts = new Set(['delete', 'undo', 'copy', 'paste', 'busy', 'bark']);
  const rests = [3000, 16400];
  const firstChoice = 8000, nextChoice = 36000, segment = 25200;
  const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
  const finite = (v, backup) => Number.isFinite(v) ? v : backup;
  const ease = x => (x = clamp(x), x * x * (3 - 2 * x));
  const frac = x => x - Math.floor(x);
  const arc = a => atan2(sin(a), cos(a));
  const pulse = (u, start, top, end) =>
    ease((u - start) / (top - start)) * (1 - ease((u - top) / (end - top)));
  const rolling = action => action === 'wheelUp' || action === 'wheelDown';
  const resting = action => ['lie', 'rest', 'sleep', 'curlSleep'].includes(action);
  function pressure(action, t) {
    switch (action) {
      case 'right':
      case 'click': return pulse(t, .115, .38, .83);
      case 'double': return max(pulse(t, .02, .27, .50), pulse(t, .415, .67, .966));
      case 'hold': return ease(t);
      case 'braced': return 1;
      case 'drop': return 1 - ease(t / .52);
      case 'pounce': return pulse(t, .60, .79, 1);
      case 'paste': return pulse(t, .17, .58, .91);
      case 'tease': return max(pulse(t, .14, .38, .54), pulse(t, .54, .74, .96));
      default: return 0;
    }
  }

  // A path of tangents alone can mistake a zigzag for two circles. Confirm
  // two signed revolutions around the same interior point over a recent arc.
  function orbit(path, x, y, now) {
    const prev = path[path.length - 1];
    if (prev && (now - prev.now > 160 || hypot(x - prev.x, y - prev.y) > 180)) path.length = 0;
    if (path.length && (hypot(x - prev.x, y - prev.y) < 3 || now - prev.now < 5)) return 0;
    path.push({x, y, now});
    while (path.length && path[0].now < now - 3800) path.shift();
    if (path.length < 24 || now - path[0].now < 400) return 0;
    let l = x, r = x, b = y, u = y, length = 0;
    const end = path.length - 1;
    for (let i = end - 1; i >= 0; --i) {
      const p = path[i], q = path[i + 1];
      length += hypot(q.x - p.x, q.y - p.y);
      l = min(l, p.x); r = max(r, p.x); b = max(b, p.y); u = min(u, p.y);
      const small = min(r - l, b - u), large = max(r - l, b - u);
      const age = now - p.now;
      if (end - i < 23 || age < 400 || length < 275 || length < .14 * age ||
          small < 36 || small < .46 * large || length < 4.5 * small ||
          hypot(p.x - x, p.y - y) > .15 * small) continue;
      const cx = (l + r) / 2, cy = (b + u) / 2;
      let signed = 0, total = 0, ax = p.x - cx, ay = p.y - cy;
      for (let j = i + 1; j <= end; ++j) {
        const bx = path[j].x - cx, by = path[j].y - cy;
        if (hypot(bx, by) < small * .19) { signed = 0; break; }
        const delta = atan2(ax * by - ay * bx, ax * bx + ay * by);
        signed += delta;
        total += abs(delta);
        ax = bx; ay = by;
      }
      if (abs(signed) >= 2 * tau - 1e-6 && abs(signed) > .85 * total) return Math.sign(signed);
    }
    return 0;
  }

  class Controller {
    constructor({random = Math.random} = {}) {
      this.random = random;
      this.plan = this.rightPress = null;
      this.walked = 0;
      this.last = null;
      this.active = this.enter = this.steps = this.speed = this.buttons = 0;
      this.lastMove = this.lastTurn = this.lastReverse = this.lastTap = this.cool = -Infinity;
      this.lastWheel = this.lastRight = -Infinity;
      this.x = this.y = this.px = this.py = this.angle = this.heading = 0;
      this.dx = this.dy = this.distance = this.reversals = 0;
      this.chord = this.dragging = this.fast = this.reduced = false;
      this.press = this.effect = this.fastSince = this.snapshot = this.previous = null;
      this.pendingRoll = '';
      this.history = [];
      this.path = [];
      this.spin = 0;
    }

    start(action, at, aimX = this.px, aimY = this.py) {
      this.effect = {action, at, aimX, aimY};
      this.pendingRoll = '';
    }

    // Sample only on entry to an idle segment. 25.2 s is exactly seven meal
    // cycles or six naps. Keeping the origin across matching segments also
    // preserves the breathing phase when the first 28 s nap continues.
    idlePlan(idle) {
      if (idle < firstChoice) return null;
      const index = idle < nextChoice ? 0 : 1 + Math.floor((idle - nextChoice) / segment);
      if (this.plan?.index === index) return this.plan;
      const before = this.plan;
      const action = this.random() < .5 ? 'meal' : 'curlSleep';
      const at = index === 0 ? firstChoice : nextChoice + (index - 1) * segment;
      const asleep = index === 1 || (index > 1 && before?.action === 'curlSleep');
      const wake = asleep && action === 'meal';
      const since = before?.action === action && !wake ? before.since : at + (wake ? times.wake : 0);
      this.plan = {index,action,at,wake,since};
      return this.plan;
    }

    // Keep at most one additional revolution. A long precision-wheel stream
    // cannot rewind a roll, build a backlog, or flip a dog mid-air.
    finish(now) {
      if (!this.effect) return;
      const end = this.effect.at + times[this.effect.action];
      if (now < end) return;
      // A dog getting back to its feet should not immediately sit again.
      if (['dizzy','busy'].includes(this.effect.action)) this.active = max(this.active, end);
      if (this.pendingRoll && now < end + times[this.pendingRoll]) this.start(this.pendingRoll, end);
      else { this.effect = null; this.pendingRoll = ''; }
    }

    pivot(dx, dy, now) {
      const h = this.history;
      h.push({dx, dy, now});
      while (h.length && now - h[0].now > 140) h.shift();
      let x = 0, y = 0, ox = 0, oy = 0;
      for (let j = h.length - 1; j >= 0; --j) {
        if (hypot(x, y) < 12) { x += h[j].dx; y += h[j].dy; }
        else if (hypot(ox, oy) < 32) { ox += h[j].dx; oy += h[j].dy; }
      }
      const a = hypot(x, y), b = hypot(ox, oy);
      if (a >= (now - this.lastTurn < 250 ? 12 : 3)) this.heading = atan2(y, -x);
      if (a < 12 || b < 12 || x * ox + y * oy >= -.52 * a * b) return;
      h.splice(0, h.length - 1);
      if (now < this.cool || this.buttons || (this.effect && this.effect.action !== 'turn')) return;
      this.reversals = now - this.lastReverse < 360 ? this.reversals + 1 : 1;
      this.lastReverse = now;
      if (this.reversals >= 3) {
        const key = this.speed > 780 ? 'dizzy' : 'shake';
        this.spin = x > 0 ? 1 : -1;
        this.start(key, now);
        this.cool = now + (key === 'dizzy' ? 5500 : times.shake + 450);
        this.reversals = this.path.length = 0;
      } else if (now - this.lastTurn >= 250) {
        this.start('turn', now);
        this.lastTurn = now;
      }
    }

    travel(dx, dy, now, dt, size, crossing = false) {
      const gap = now - this.lastMove;
      if (gap > 120) { this.fast = false; this.fastSince = null; this.history.length = 0; }
      if (!(dx || dy)) return false;
      if (!(this.dx || this.dy)) this.pendingAt = gap <= 65 ? this.lastMove : now - dt;
      this.dx += dx; this.dy += dy; this.distance += hypot(dx, dy);
      const d = hypot(this.dx, this.dy);
      if (gap > 100 && d < 3 && !crossing) return false;
      const elapsed = clamp(now - this.pendingAt, 1, 100);
      const v = min(2400, 1000 * d / elapsed);
      this.speed += (v - this.speed) * (gap > 120 ? 1 : 1 - exp(-elapsed / 34));
      if (this.speed > 900) {
        if (this.fastSince === null) this.fastSince = now;
        if (now - this.fastSince >= 80) this.fast = true;
      } else {
        this.fastSince = null;
        if (this.speed < 600) this.fast = false;
      }
      this.pivot(this.dx, this.dy, now);
      const gait = this.dragging ? 'drag' : this.fast ? 'dash' : 'move';
      const distance = min(this.distance, 1.25 * d);
      this.walked = min(22, (gap > 140 ? 0 : this.walked) + distance);
      this.steps += min(distance * 512 / (size * spans[gait]),
        elapsed / (gait === 'dash' ? 245 : gait === 'drag' ? 375 : 335));
      this.lastMove = now;
      this.dx = this.dy = this.distance = 0;
      return true;
    }

    advance(input = {}) {
      const now = finite(input.now, this.last ?? 0);
      if (this.last !== null && now < this.last) Object.assign(this, new Controller({random:this.random}));
      const first = this.last === null;
      const dt = first ? 0 : clamp(now - this.last, 0, 100);
      const size = max(1, finite(input.size, 128));
      const width = max(1, finite(input.width, 1024)), height = max(1, finite(input.height, 640));
      const x = clamp(finite(input.x, first ? width / 2 : this.px), 0, width);
      const y = clamp(finite(input.y, first ? height / 2 : this.py), 0, height);
      const buttons = finite(input.buttons, this.buttons) & 7;
      const wheel = finite(input.wheel, 0);
      const signal = receipts.has(input.signal) ? input.signal : '';
      const reduced = !!input.reduced;
      const dx = first ? 0 : x - this.px, dy = first ? 0 : y - this.py;
      const far = hypot(dx, dy) > max(360, 2.4 * size);
      const down = buttons & ~this.buttons, up = this.buttons & ~buttons;
      if (first || reduced !== this.reduced || far) {
        this.active = now;
        this.lastMove = this.lastTap = this.lastReverse = this.lastRight = -Infinity;
        this.plan = this.rightPress = null;
        this.walked = 0;
        this.path.length = this.history.length = 0;
        this.dx = this.dy = this.distance = this.reversals = 0;
        this.pendingRoll = '';
        this.effect = this.previous = this.snapshot = null;
        if (first || reduced !== this.reduced) {
          this.press = null; this.dragging = this.chord = false;
          this.angle = this.heading = x < width / 2 ? PI / 6 : 5 * PI / 6;
        }
      }
      this.reduced = reduced;
      this.px = x; this.py = y; this.buttons = buttons; this.last = now;
      this.finish(now);
      const wasAsleep = resting(this.snapshot?.action) ||
        (now - this.active >= 18000 && now - this.active < nextChoice);
      const wasDragging = this.dragging;
      const held = this.press ? now - this.press.now : 0;
      if (!reduced) {
        if (down) {
          this.effect = null;
          this.pendingRoll = '';
          this.chord = !!(buttons & 4 || (buttons & 3) === 3);
          if (this.chord || !(down & 2)) {
            this.rightPress = null;
            this.lastRight = -Infinity;
          }
          if (this.chord) {
            this.start('pounce', now);
            this.press = null; this.dragging = false; this.lastTap = -Infinity;
          } else if (down & 1) {
            const twice = now - this.lastTap <= 450 && hypot(x - this.tapX, y - this.tapY) <= 4;
            this.press = {x, y, now, twice};
            // If the first nose tap has landed, play only the second half.
            const skip = twice && now - this.firstAt >= .38 * times.click;
            this.start(twice ? 'double' : 'click', now - (skip ? .46 * times.double : 0));
          } else if (down & 2) {
            const twice = now - this.lastRight <= 450 && hypot(x - this.rightX, y - this.rightY) <= 4;
            this.rightPress = {x,y,now,twice};
            this.start(twice ? 'beg' : 'right', now);
            this.lastTap = -Infinity;
          }
        }
        if (up & 2 && this.rightPress) {
          const tap = this.rightPress;
          this.lastRight = !tap.twice && now - tap.now < 360 &&
            hypot(x - tap.x, y - tap.y) <= 4 ? now : -Infinity;
          this.rightX = tap.x; this.rightY = tap.y;
          this.rightPress = null;
        }
        if ((buttons & 1) && this.press && !this.chord) {
          if (hypot(x - this.press.x, y - this.press.y) > 5) this.dragging = true;
          if (this.dragging || now - this.press.now >= 225) this.effect = null;
        }
        if ((up & 1) && this.press) {
          if (wasDragging || (!far && hypot(x - this.press.x, y - this.press.y) > 5)) {
            this.start('catchBone', now);
            this.lastTap = -Infinity;
          } else if (held >= 225) {
            // Reverse a partially lowered muzzle from the same depth.
            const lowered = clamp((held - 225) / times.hold);
            this.start('drop', now - (1 - lowered) * .52 * times.drop);
            this.lastTap = -Infinity;
          } else {
            this.lastTap = this.press.twice ? -Infinity : now;
            this.firstAt = this.press.now;
            this.tapX = this.press.x; this.tapY = this.press.y;
          }
          this.press = null;
          this.dragging = false;
        }
        if (!buttons) this.chord = false;
        if (wheel || signal) this.lastRight = -Infinity;
        if (!buttons && signal) {
          // File and clipboard actions are host acknowledgements only.
          if (signal !== 'busy' || this.effect?.action !== 'busy') this.start(signal, now);
          this.lastTap = -Infinity;
        } else if (wheel && !buttons) {
          const key = wheel < 0 ? 'wheelUp' : 'wheelDown';
          if (rolling(this.effect?.action)) {
            if (key !== this.effect.action || now - this.lastWheel > 160 ||
                now - this.effect.at >= times[key] - 100) this.pendingRoll = key;
          } else if (!this.effect || ['turn','wake','busy','shake','dizzy','catchBone','beg'].includes(this.effect.action)) {
            this.start(key, now);
          }
          this.lastWheel = now;
        }
        if (buttons || up || wheel || signal || far || now < this.cool) {
          this.path.length = this.reversals = 0;
          this.lastReverse = -Infinity;
        } else if (dx || dy || first) {
          const prev = this.path[this.path.length - 1];
          if (!first && (!prev || now - prev.now > 160)) {
            this.path.length = 0;
            this.path.push({x:x - dx, y:y - dy, now:now - dt});
          }
          const spin = orbit(this.path, x, y, now);
          if (spin) {
            this.spin = spin;
            this.cool = now + 5500;
            this.start('dizzy', now);
            this.history.length = this.path.length = 0;
          }
        }
        const moved = !far && this.travel(dx, dy, now, dt, size, this.dragging && !wasDragging);
        if (buttons || up || signal || wheel || far || this.effect) this.walked = 0;
        if (moved && !buttons && !signal && !wheel) {
          const cue = this.effect;
          if (wasAsleep && !cue) this.start('wake', now);
          else if (cue && ((cue.action === 'wake' && now - cue.at >= 120 && this.speed > 85) ||
              (['catchBone','beg'].includes(cue.action) && hypot(cue.aimX - x, cue.aimY - y) > max(6, size * .08)) ||
              (['click','right','double','pounce','busy'].includes(cue.action) &&
                hypot(cue.aimX - x, cue.aimY - y) > max(12, size * .23)))) this.effect = null;
        }
        if (moved || buttons || up || signal || wheel || far) {
          this.active = now;
          this.plan = null;
        }
      } else this.active = now;

      const idle = now - this.active, after = now - this.lastMove;
      // Keep the settled end of the last nudge until lying down. This avoids
      // flashing the dinner pose for only 100 ms between two idle actions.
      const tease = rests.find(at => idle >= at &&
        idle < (at === rests[rests.length - 1] ? 18000 : at + times.tease));
      const plan = this.idlePlan(idle);
      let action = 'hover', t = frac(idle / times.hover);
      const cue = this.effect;
      if (reduced) t = 0;
      else if (this.dragging) {
        action = after < 105 ? 'drag' : 'guard';
        t = action === 'drag' ? frac(this.steps) : frac((after - 105) / times.guard);
        if (!Number.isFinite(t)) t = 0;
      } else if (this.press && now - this.press.now >= 225) {
        const age = now - this.press.now;
        action = age < 360 ? 'hold' : 'braced';
        t = age < 360 ? (age - 225) / times.hold : frac((age - 360) / times.braced);
      } else if (cue) {
        action = cue.action;
        t = clamp((now - cue.at) / times[action]);
      } else if (after < 100) {
        action = this.fast ? 'dash' : 'move';
        t = frac(this.steps);
      } else if (plan?.action === 'curlSleep' || plan?.index > 0) {
        if (plan.wake && idle < plan.since) {
          action = 'wake'; t = (idle - plan.at) / times.wake;
        } else {
          action = plan.action; t = frac((idle - plan.since) / times[action]);
        }
      } else if (idle >= 25900) {
        action = 'sleep'; t = frac((idle - 25900) / times.sleep);
      } else if (idle >= 25000) {
        action = 'rest'; t = (idle - 25000) / times.rest;
      } else if (idle >= 18000) {
        action = 'lie'; t = clamp((idle - 18000) / times.lie);
      } else if (tease !== undefined) {
        action = 'tease'; t = clamp((idle - tease) / times.tease);
      } else if (idle >= 12000 && idle < 12000 + times.beg) {
        action = 'beg'; t = (idle - 12000) / times.beg;
      } else if (idle >= firstChoice) {
        action = 'meal'; t = frac((idle - firstChoice) / times.meal);
      } else if (idle >= 5200 && idle < 5200 + times.invite) {
        action = 'invite'; t = (idle - 5200) / times.invite;
      } else if (idle >= 1800) {
        action = 'sit'; t = frac((idle - 1800) / times.sit);
      } else if (this.walked >= 22 && idle >= 420 && idle < 420 + times.sniff) {
        action = 'sniff'; t = (idle - 420) / times.sniff;
      }

      // The heading is continuously unwrapped. Sector 0 = left, 6 = toward
      // the viewer, 12 = right and 18 = away. Keep the step across 23 → 0.
      // Let the puppy turn towards the viewer before offering both paws.
      // Keep the chosen bearing at rest until real travel gives a new heading.
      const social = ['beg','meal','invite','curlSleep'].includes(action);
      if (social && this.snapshot?.action!==action) {
        const side = cos(this.heading)<0?-1:1;
        this.heading = PI/2 - side*({beg:.058,meal:.78,invite:1.03,curlSleep:.70})[action];
      }
      const dinner = action==='meal'||(action==='beg'&&!cue&&plan?.action==='meal');
      const delta = arc(this.heading - this.angle);
      const limit = dt * (social?.007:action === 'turn' ? .021 : .028);
      this.angle += clamp(delta * (1 - exp(-dt / 28)), -limit, limit);
      const angle = this.angle;
      const padX = min(width / 2, size * .455), padY = min(height / 2, size * .43);
      const tx = clamp(x + .443 * size * cos(angle), padX, width - padX);
      const ty = clamp(y - (.222 + .166 * sin(angle)) * size, padY, height - padY);
      const snap = reduced || first || far;
      const follow = snap ? 1 : 1 - exp(-dt / (this.dragging ? 21 : 39));
      this.x = clamp(this.x + (tx - this.x) * follow, padX, width - padX);
      this.y = clamp(this.y + (ty - this.y) * follow, padY, height - padY);
      const gap = hypot(this.x - tx, this.y - ty);
      if (gap > .38 * size) {
        this.x = tx + (this.x - tx) * .38 * size / gap;
        this.y = ty + (this.y - ty) * .38 * size / gap;
      }
      const contact = pressure(action, t);
      const anchored = ['click','double','right','pounce'].includes(action) && cue;
      const aimX = anchored ? cue.aimX : x, aimY = anchored ? cue.aimY : y;
      if (this.snapshot?.action !== action) {
        this.previous = this.snapshot;
        this.enter = now;
      }
      const blendMs = action === 'click' || action === 'double' ? 35 :
        action === 'curlSleep' ? 360 : action === 'meal' || action === 'beg' ? 180 :
        resting(action) || resting(this.previous?.action) ? 104 :
        action === 'catchBone' || action === 'guard' ? 94 : 48;
      const mix = !this.previous || reduced ? 1 : ease((now - this.enter) / blendMs);
      if (mix >= 1) this.previous = null;
      this.snapshot = {action, t, angle, contact, dinner};
      return {
        action, t, angle, x: this.x, y: this.y, contact, aimX, aimY, dinner,
        view: Math.round(frac(angle / tau) * 24) % 24,
        phase: frac(this.steps), spin: action === 'dizzy' ? this.spin : 0,
        mix, previous: this.previous, ms: times[action], still: reduced
      };
    }
  }
  return { Controller, times, spans };
});
