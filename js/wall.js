'use strict';
// Living Wall: breathing bricks, veins in the mortar, a creature behind it all, ripples and cracks.
const Wall = (() => {
  const { clamp, lerp, rand, smooth, hash } = Geo;
  const HEARTBEATS = 1.5;  // seconds of heartbeat before the wall starts to wake
  const WAKE_TIME = 4.5;   // seconds for the wake-up to cross the wall

  let clock, unit = 1;
  let bricks = [], veins = [], gap = 10, brickW = 150, brickH = 50, maxDist = 1, waveLength = 400;
  let on = false, power = 0, age = 0, time = 0;
  let ripples = [], cracks = [], creature = null;
  const mask = document.createElement('canvas'), glow = document.createElement('canvas');

  const median = (list, fallback) => list.length ? list.sort((a, b) => a - b)[list.length >> 1] : fallback;

  // ---------- building ----------

  function build(layout) {
    clock = layout.clock;
    unit = clock.r / 165;
    const quads = (layout.bricks.length ? layout.bricks : Layout.sampleBricks(layout)).map(Geo.order);
    bricks = quads.map((q, i) => {
      const [cx, cy] = Geo.centroid(q);
      return {
        q, cx, cy, i, phase: hash(i) * 0.9, dist: Math.max(0, Math.hypot(cx - clock.x, cy - clock.y) - clock.r),
        lift: 0, heat: 0, under: 0, wake: 0, ox: 0, oy: 0,
      };
    });
    const side = (q, a, b) => Math.hypot(q[a][0] - q[b][0], q[a][1] - q[b][1]);
    brickW = median(quads.map((q) => (side(q, 0, 1) + side(q, 3, 2)) / 2), 150);
    brickH = median(quads.map((q) => (side(q, 0, 3) + side(q, 1, 2)) / 2), 50);
    gap = measureGap(quads);
    maxDist = Math.max(1, ...bricks.map((b) => b.dist)) + brickW;
    waveLength = maxDist * 0.55;
    buildVeins(quads);
    cracks = [];
    ripples = [];
    creature = null;
  }

  // Typical mortar width: how far each brick is from its nearest neighbour.
  function measureGap(quads) {
    const found = [];
    quads.slice(0, 80).forEach((q, i) => {
      let best = Infinity;
      quads.forEach((other, j) => { if (i !== j) for (const p of q) best = Math.min(best, Geo.toQuad(p[0], p[1], other)); });
      if (best < brickH) found.push(best);
    });
    return clamp(median(found, brickH * 0.2), brickH * 0.08, brickH * 0.5);
  }

  // The mortar as a network: junctions at brick corners, links along brick sides.
  // A shortest-path tree grown from the clock through that network gives the branching veins.
  function buildVeins(quads) {
    const nodes = [];
    const nodeAt = (x, y) => {
      let k = nodes.findIndex((n) => Math.hypot(n.x - x, n.y - y) < gap * 0.9);
      if (k < 0) k = nodes.push({ x, y, links: new Map(), cost: Infinity, parent: -1, load: 1, done: false }) - 1;
      return k;
    };
    const rings = quads.map((q) => {
      const [cx, cy] = Geo.centroid(q);
      const normal = (a, b) => {
        let nx = b[1] - a[1], ny = a[0] - b[0];
        const l = Math.hypot(nx, ny) || 1;
        if (nx * (a[0] - cx) + ny * (a[1] - cy) < 0) { nx = -nx; ny = -ny; }
        return [nx / l, ny / l];
      };
      return q.map((p, i) => {
        const n1 = normal(q[(i + 3) % 4], p), n2 = normal(p, q[(i + 1) % 4]);
        return nodeAt(p[0] + (n1[0] + n2[0]) * gap / 2, p[1] + (n1[1] + n2[1]) * gap / 2);
      });
    });

    const inClock = (n) => Math.hypot(n.x - clock.x, n.y - clock.y) < clock.r;
    const link = (a, b) => {
      if (a === b) return;
      const A = nodes[a], B = nodes[b];
      if (inClock(A) && inClock(B)) return;
      const cost = Math.hypot(A.x - B.x, A.y - B.y) * (0.6 + 0.8 * hash(Math.min(a, b) * 971 + Math.max(a, b)));
      A.links.set(b, cost);
      B.links.set(a, cost);
    };
    const total = nodes.length;
    for (const ring of rings) {
      for (let i = 0; i < 4; i++) {
        const a = ring[i], b = ring[(i + 1) % 4];
        const pa = [nodes[a].x, nodes[a].y], pb = [nodes[b].x, nodes[b].y];
        const stops = [{ k: a, t: 0 }, { k: b, t: 1 }];
        for (let k = 0; k < total; k++) {
          if (k === a || k === b) continue;
          const near = Geo.toSegment(nodes[k].x, nodes[k].y, pa, pb);
          if (near.d < gap * 0.6 && near.t > 0 && near.t < 1) stops.push({ k, t: near.t });
        }
        stops.sort((m, n) => m.t - n.t);
        for (let s = 1; s < stops.length; s++) link(stops[s - 1].k, stops[s].k);
      }
    }

    // Everything under the clock is a root; untouched islands start at their own nearest point.
    nodes.forEach((n) => { if (inClock(n) && n.links.size) n.cost = 0; });
    const visited = [];
    for (;;) {
      let k = -1, near = -1;
      nodes.forEach((n, i) => {
        if (n.done || !n.links.size) return;
        if (n.cost < Infinity && (k < 0 || n.cost < nodes[k].cost)) k = i;
        n.reach = n.reach ?? Math.hypot(n.x - clock.x, n.y - clock.y);
        if (near < 0 || n.reach < nodes[near].reach) near = i;
      });
      if (k < 0) { if (near < 0) break; k = near; }
      const n = nodes[k];
      n.done = true;
      visited.push(k);
      if (n.cost === Infinity) n.cost = 0;
      n.links.forEach((c, m) => { if (!nodes[m].done && n.cost + c < nodes[m].cost) { nodes[m].cost = n.cost + c; nodes[m].parent = k; } });
    }

    veins = [];
    for (let i = visited.length - 1; i >= 0; i--) {
      const n = nodes[visited[i]];
      if (n.parent < 0) continue;
      const p = nodes[n.parent];
      p.load += n.load;
      const width = gap * clamp(0.14 + 0.13 * Math.log2(1 + n.load), 0.2, 0.95);
      const pieces = Math.max(1, Math.round(Math.hypot(n.x - p.x, n.y - p.y) / (28 * unit)));
      for (let s = 0; s < pieces; s++) {
        const x1 = lerp(p.x, n.x, s / pieces), y1 = lerp(p.y, n.y, s / pieces);
        const x2 = lerp(p.x, n.x, (s + 1) / pieces), y2 = lerp(p.y, n.y, (s + 1) / pieces);
        const dist = Math.max(0, Math.hypot((x1 + x2) / 2 - clock.x, (y1 + y2) / 2 - clock.y) - clock.r);
        veins.push({ x1, y1, x2, y2, dist, size: Math.min(3, Math.floor(width / gap * 4)) });
      }
    }
  }

  const trace = (c, q) => {
    c.moveTo(q[0][0], q[0][1]);
    c.lineTo(q[1][0], q[1][1]);
    c.lineTo(q[2][0], q[2][1]);
    c.lineTo(q[3][0], q[3][1]);
    c.closePath();
  };

  // Mortar stencil: the bricks grown by about one gap, minus the bricks themselves.
  function buildMask(width, height, applyView) {
    mask.width = glow.width = width;
    mask.height = glow.height = height;
    const c = mask.getContext('2d');
    applyView(c);
    c.beginPath();
    bricks.forEach((b) => trace(c, b.q));
    c.lineJoin = 'round';
    c.lineWidth = gap * 1.7;
    c.fill();
    c.stroke();
    c.globalCompositeOperation = 'destination-out';
    c.fill();
  }

  // ---------- events ----------

  function toggle() { on = !on; if (on) wakeUp(); return on; }
  function wakeUp() { on = true; age = 0; power = 1; ripples = []; cracks = []; creature = null; }

  // strength: about 0.4 for a glancing hit, 1 for a hit on the clock, more for a boss.
  function hit(x, y, strength, crackAngle) {
    if (!on || age < HEARTBEATS) return;
    ripples.push({ x, y, strength, age: 0 });
    if (ripples.length > 14) ripples.shift();
    if (crackAngle !== undefined) {
      const arms = strength > 1.2 ? 5 : 3;
      for (let i = 0; i < arms; i++) {
        addCrack(x, y, crackAngle + ((i - (arms - 1) / 2) * 1.9) / arms + rand(-0.15, 0.15), rand(260, 440) * unit * strength);
      }
      if (cracks.length > 30) cracks.splice(0, cracks.length - 30);
      if (creature) { creature.tx = x; creature.ty = y; creature.rush = 1.6; }
    }
  }

  function brickNear(x, y) {
    let near = null;
    for (const b of bricks) {
      if (Math.abs(b.cx - x) > brickW * 1.5 || Math.abs(b.cy - y) > brickW * 1.5) continue;
      const d = Geo.toQuad(x, y, b.q);
      if (d === 0) return b;
      if (d < gap) near = b;
    }
    return near;
  }

  function addCrack(x0, y0, angle0, length0) {
    const segments = [], todo = [{ x: x0, y: y0, angle: angle0, left: length0, at: 0, w: 1 }];
    while (todo.length && segments.length < 160) {
      const p = todo.pop();
      const home = p.angle;
      let misses = 0;
      while (p.left > 0 && misses < 4) {
        const step = rand(9, 22) * unit;
        p.angle = lerp(p.angle, home, 0.35) + rand(-0.75, 0.75);
        const x = p.x + Math.cos(p.angle) * step, y = p.y + Math.sin(p.angle) * step;
        const brick = brickNear((x + p.x) / 2, (y + p.y) / 2);
        if (brick) { segments.push({ x1: p.x, y1: p.y, x2: x, y2: y, at: p.at, w: p.w, brick }); misses = 0; } else misses++;
        p.x = x; p.y = y; p.at += step; p.left -= step;
        if (Math.random() < 0.16 && p.w > 0.4) {
          todo.push({ x, y, angle: p.angle + (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1), left: p.left * 0.55, at: p.at, w: p.w * 0.6 });
        }
      }
    }
    cracks.push({ segments, age: 0 });
  }

  // ---------- updating ----------

  function update(dt) {
    if (!on) power = Math.max(0, power - dt / 1.2);
    if (power <= 0) return;
    time += dt;
    age += dt;
    ripples.forEach((r) => { r.age += dt; });
    ripples = ripples.filter((r) => r.age < 3);
    cracks.forEach((c) => { c.age += dt; });
    cracks = cracks.filter((c) => c.age < 5);
    if (age > HEARTBEATS + WAKE_TIME && bricks.length) moveCreature(dt);

    const speed = maxDist / WAKE_TIME;
    for (const b of bricks) {
      const since = age - HEARTBEATS - b.dist / speed;
      b.wake = smooth(since / 0.9) * power;
      const pop = since > 0 && since < 1.6 ? Math.sin((since / 1.6) * Math.PI) * (1 - since / 1.6) * 2 : 0;
      b.breath = 0.5 + 0.5 * Math.sin(time * 1.5 - b.dist * 0.007 / unit + b.phase);

      let wave = 0;
      for (const r of ripples) {
        const off = (Math.hypot(b.cx - r.x, b.cy - r.y) - r.age * 620 * unit) / (85 * unit);
        wave += r.strength * Math.exp(-off * off) * (1 - r.age / 3);
      }
      b.under = 0;
      if (creature) {
        for (const s of creature.body) {
          const d2 = ((b.cx - s.x) ** 2 + (b.cy - s.y) ** 2) / (brickW * 0.62 * s.size) ** 2;
          if (d2 < 5) b.under = Math.max(b.under, Math.exp(-d2) * s.size);
        }
        b.under *= creature.shown;
      }
      b.heat = clamp(wave + pop * 0.5, 0, 1);
      b.lift = (0.3 * b.breath + pop * 0.8 + Math.min(1.5, wave) + b.under * 1.5) * b.wake;
      b.ox = -b.lift * brickH * 0.09;
      b.oy = -b.lift * brickH * 0.17;
    }
  }

  // A long body that follows its head from brick to brick.
  function moveCreature(dt) {
    const pick = () => bricks[Math.floor(Math.random() * bricks.length)];
    if (!creature) {
      const far = bricks.reduce((a, b) => (b.dist > a.dist ? b : a));
      const next = pick();
      creature = { x: far.cx, y: far.cy, angle: Math.atan2(next.cy - far.cy, next.cx - far.cx), tx: next.cx, ty: next.cy, rush: 0, shown: 0, trail: [], body: [], swim: 0 };
    }
    const c = creature;
    c.shown = Math.min(1, c.shown + dt / 1.5);
    c.rush = Math.max(0, c.rush - dt);
    if (Math.hypot(c.tx - c.x, c.ty - c.y) < brickW) { const n = pick(); c.tx = n.cx; c.ty = n.cy; }
    let turn = Math.atan2(c.ty - c.y, c.tx - c.x) - c.angle;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    c.angle += clamp(turn, -1.9 * dt, 1.9 * dt) * (c.rush ? 2 : 1);
    c.swim += dt * 5;
    const v = brickW * (c.rush ? 2.6 : 1.15) * dt, heading = c.angle + Math.sin(c.swim) * 0.5;
    c.x += Math.cos(heading) * v;
    c.y += Math.sin(heading) * v;

    const spacing = brickW * 0.08, last = c.trail[0];
    if (!last || Math.hypot(last.x - c.x, last.y - c.y) > spacing) c.trail.unshift({ x: c.x, y: c.y });
    c.trail.length = Math.min(c.trail.length, 52);
    c.body = [{ x: c.x, y: c.y, size: 1 }];
    for (let i = 4; i < c.trail.length; i += 4) c.body.push({ ...c.trail[i], size: 1 - (i / 52) * 0.7 });
  }

  // ---------- drawing ----------

  function draw(ctx, applyView) {
    if (power <= 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    drawCreature(ctx, applyView);
    drawVeins(ctx);
    // Raised bricks last, so that their shadows fall on their neighbours.
    [...bricks].sort((a, b) => a.lift - b.lift).forEach((b) => drawBrick(ctx, b));
    drawCracks(ctx);
    drawHeartbeat(ctx);
    ctx.restore();
  }

  // Drawn on its own layer and cut to the mortar, so it is only ever seen through the gaps.
  function drawCreature(ctx, applyView) {
    if (!creature) return;
    const g = glow.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, glow.width, glow.height);
    applyView(g);
    g.globalCompositeOperation = 'lighter';
    creature.body.forEach((s, i) => {
      const r = brickW * 0.75 * s.size, fill = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
      fill.addColorStop(0, `hsla(${95 + i * 5}, 100%, 58%, .75)`);
      fill.addColorStop(1, `hsla(${125 + i * 5}, 100%, 45%, 0)`);
      g.fillStyle = fill;
      g.fillRect(s.x - r, s.y - r, r * 2, r * 2);
    });
    g.globalCompositeOperation = 'source-over';
    const a = creature.angle, blink = Math.sin(time * 1.7) > 0.96 ? 0.1 : 1;
    for (const s of [-1, 1]) {
      g.fillStyle = '#fff36b';
      g.beginPath();
      g.ellipse(creature.x + Math.cos(a + s * 0.8) * brickH * 0.6, creature.y + Math.sin(a + s * 0.8) * brickH * 0.6,
        brickH * 0.3, brickH * 0.3 * blink, 0, 0, TAU);
      g.fill();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(mask, 0, 0);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = creature.shown * power;
    ctx.drawImage(glow, 0, 0);
    ctx.restore();
  }

  const VEIN_COLORS = ['#5a0036', '#8d0048', '#c9005a', '#ff1464', '#ff5a4d', '#ffa23a', '#ffe98a'];

  function drawVeins(ctx) {
    const front = (age - HEARTBEATS) * (maxDist / WAKE_TIME), levels = VEIN_COLORS.length;
    if (front <= 0) return;
    const groups = new Map();
    for (const v of veins) {
      if (v.dist > front) continue;
      // Double beat travelling outwards: bright at its head, fading behind it.
      const p = time * 0.55 - v.dist / waveLength, f = p - Math.floor(p);
      let level = Math.exp(-f * 7) + (f > 0.2 ? 0.65 * Math.exp(-(f - 0.2) * 7) : 0);
      level = Math.max(level, 1 - (front - v.dist) / (170 * unit));
      const key = Math.min(levels - 1, Math.floor(clamp(level, 0, 1) * levels)) * 4 + v.size;
      if (!groups.has(key)) groups.set(key, new Path2D());
      const path = groups.get(key);
      path.moveTo(v.x1, v.y1);
      path.lineTo(v.x2, v.y2);
    }
    ctx.globalAlpha = power;
    [...groups.keys()].sort((a, b) => a - b).forEach((key) => {
      ctx.strokeStyle = VEIN_COLORS[key >> 2];
      ctx.lineWidth = gap * (0.28 + (key % 4) * 0.22);
      ctx.stroke(groups.get(key));
    });
    ctx.globalAlpha = 1;
  }

  function drawBrick(ctx, b) {
    const { q, cx, cy, lift, ox, oy, wake } = b;
    if (wake <= 0.001) { ctx.fillStyle = '#000'; ctx.beginPath(); trace(ctx, q); ctx.fill(); return; }
    const grow = 1 + lift * 0.035;
    const top = q.map((p) => [cx + (p[0] - cx) * grow + ox, cy + (p[1] - cy) * grow + oy]);

    let hue = 268 + 70 * Math.sin(cx * 0.0021 / unit + time * 0.21) + 42 * Math.sin(cy * 0.004 / unit - time * 0.27);
    hue = lerp(hue, 120, clamp(b.under * 1.1, 0, 0.9));
    hue = lerp(hue, hue > 215 ? 385 : 45, b.heat * 0.85);
    const light = (11 + 17 * b.breath + 26 * b.heat + 14 * b.under) * wake;

    if (lift > 0.04) {
      const s = lift * brickH * 0.2;
      ctx.fillStyle = 'rgba(0,0,0,.6)';
      ctx.beginPath();
      trace(ctx, q.map((p) => [p[0] + s * 0.7, p[1] + s]));
      ctx.fill();
      for (let i = 0; i < 4; i++) {
        const n = (i + 1) % 4;
        // Sides 0..3 are top, right, bottom, left; light comes from the top left.
        ctx.fillStyle = b.under > 0.15
          ? `hsl(105 100% ${(12 + 45 * b.under) * wake}%)`
          : `hsl(${hue} 95% ${light * [1.3, 0.35, 0.22, 1][i]}%)`;
        ctx.beginPath();
        trace(ctx, [q[i], q[n], top[n], top[i]]);
        ctx.fill();
      }
    }

    const face = ctx.createLinearGradient(top[0][0], top[0][1], lerp(top[3][0], top[2][0], 0.35), top[2][1]);
    face.addColorStop(0, `hsl(${hue + 12} 92% ${light * 1.35}%)`);
    face.addColorStop(1, `hsl(${hue - 12} 96% ${light * 0.6}%)`);
    ctx.fillStyle = face;
    ctx.beginPath();
    trace(ctx, top);
    ctx.fill();

    ctx.lineWidth = Math.max(1, brickH * 0.045);
    ctx.strokeStyle = `hsl(${hue + 20} 100% ${Math.min(85, light * 2.1)}%)`;
    ctx.beginPath();
    ctx.moveTo(...top[3]); ctx.lineTo(...top[0]); ctx.lineTo(...top[1]);
    ctx.stroke();
    ctx.strokeStyle = `hsl(${hue - 20} 90% ${light * 0.28}%)`;
    ctx.beginPath();
    ctx.moveTo(...top[1]); ctx.lineTo(...top[2]); ctx.lineTo(...top[3]);
    ctx.stroke();
  }

  function drawCracks(ctx) {
    for (const c of cracks) {
      const life = (1 - c.age / 5) * power, reach = c.age * 1500 * unit;
      const wide = new Path2D(), fine = new Path2D();
      for (const s of c.segments) {
        if (s.at > reach) continue;
        const path = s.w > 0.7 ? wide : fine, { ox, oy } = s.brick;
        path.moveTo(s.x1 + ox, s.y1 + oy);
        path.lineTo(s.x2 + ox, s.y2 + oy);
      }
      const hot = Math.max(0, 1 - c.age / 1.6);
      ctx.globalAlpha = Math.min(1, life * 1.6);
      for (const [path, w] of [[wide, 1], [fine, 0.55]]) {
        ctx.strokeStyle = '#ff4a00'; ctx.lineWidth = 8 * w * unit; ctx.stroke(path);
        ctx.strokeStyle = `hsl(${lerp(32, 55, hot)} 100% ${lerp(55, 92, hot)}%)`; ctx.lineWidth = 3 * w * unit; ctx.stroke(path);
      }
    }
    ctx.globalAlpha = 1;
  }

  // The two thumps that open the wake-up sequence.
  function drawHeartbeat(ctx) {
    for (const start of [0, 0.32, 0.95, 1.27]) {
      const t = (age - start) / 0.7;
      if (t < 0 || t > 1) continue;
      ctx.globalAlpha = (1 - t) * power;
      ctx.strokeStyle = '#ff1464';
      ctx.lineWidth = 16 * unit * (1 - t) + 1;
      ctx.beginPath();
      ctx.arc(clock.x, clock.y, clock.r + (8 + 90 * t) * unit, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  return {
    build, buildMask, toggle, wakeUp, hit, update, draw,
    get on() { return on; },
    get bricks() { return bricks; },
    get stats() { return { bricks: bricks.length, veins: veins.length, gap, ripples: ripples.length, cracks: cracks.length, creature, age }; },
  };
})();
