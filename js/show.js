'use strict';
// Light Show: no game, just the bricks and the clock. Every brick is a small 3D block that a scene
// can push, tilt, flip or throw. The clock acts as the lamp: sides facing it are bright and shadows
// fall away from it, which is what makes the movement look real on a flat wall.
const Show = (() => {
  const { clamp, lerp, rand, smooth, hash } = Geo;
  const SCENE_TIME = 40, MORPH = 4;
  const mod = (a, n) => ((a % n) + n) % n;
  const deg = (a) => (a * 180) / Math.PI;

  let clock, unit = 1, H = 50, W = 150, gap = 10, bricks = [], maxDist = 1, middle = [0, 0];
  let on = false, held = false, faceLit = true, time = 0, age = 0;
  let scene = 0, last = 0, sceneAge = 0, morph = 1;
  let drops = [], nextDrop = 0, rings = [], swap = { at: 0, moves: new Map() };

  // ---------- scenes ----------
  // Each scene fills in a pose for one brick:
  //   z height above the wall, in brick heights (below 0 sinks into it)
  //   sx, sy slide · tu, tv lean sideways / up-down · rx flip · rz twist
  //   h, h2 front and back hue · l brightness · g, gh brightness and hue of the light behind the wall

  const SCENES = [
    { name: 'Breathe', face: 'tunnel', hue: 300, pose(b, p, t) {
      const a = t * 1.15 - b.k * 0.0062 + b.r1 * 0.7, w = 0.5 + 0.5 * Math.sin(a);
      p.z = -0.55 + 2 * Math.pow(w, 1.4);
      p.tu = 0.35 * Math.cos(a) * b.ax;
      p.tv = 0.35 * Math.cos(a) * b.ay;
      p.h = 290 + 80 * Math.sin(b.dial + t * 0.17) + 50 * Math.sin(b.k * 0.004 - t * 0.3);
      p.l = 13 + 37 * w;
      p.g = 14 + 40 * (1 - w); p.gh = p.h + 140;
    } },
    { name: 'Clockwork', face: 'swirl', hue: 45, pose(b, p) {
      // The real second hand sweeps the wall and lifts bricks like piano keys.
      const now = new Date(), s = now.getSeconds() + now.getMilliseconds() / 1000, m = now.getMinutes() + s / 60;
      const hand = (turns) => turns * TAU - Math.PI / 2;
      const behind = mod(hand(s / 60) - b.dial, TAU), lead = smooth(1 - (TAU - behind) / 0.16);
      const key = Math.max(lead, Math.exp(-behind * 3)), trail = Math.exp(-behind * 0.75);
      const beam = (angle, wide) => { const d = Math.abs(mod(angle - b.dial + Math.PI, TAU) - Math.PI); return Math.exp(-((d / wide) ** 2)); };
      const minute = beam(hand(m / 60), 0.14), hour = beam(hand((now.getHours() + m / 60) / 12), 0.2) * smooth((620 - b.k) / 200);
      const off = (b.k - (s % 1) * 900) / 80, tick = Math.exp(-off * off) * (1 - (s % 1) * 0.7);
      p.z = 0.1 + 2.1 * key + 0.8 * tick + 1.1 * minute + 1.1 * hour;
      p.h = lerp(lerp(48 - (1 - trail) * 150, 185, minute), 325, hour);
      p.l = 9 + 26 * trail + 24 * key + 16 * tick + 30 * Math.max(minute, hour);
      p.g = 10 + 45 * tick; p.gh = 30;
    } },
    { name: 'Tide', face: 'tunnel', hue: 195, pose(b, p, t) {
      const a = (b.cx + b.cy * 0.55) * 0.0062 / unit - t * 1.25, a2 = (b.cx * 0.4 - b.cy) * 0.011 / unit - t * 0.85;
      const h = Math.sin(a) + 0.5 * Math.sin(a2), foam = smooth((h - 0.65) / 0.8);
      p.z = 0.75 + 0.95 * h;
      p.tu = 0.75 * Math.cos(a);
      p.tv = 0.4 * Math.cos(a) - 0.3 * Math.cos(a2);
      p.sx = Math.cos(a) * gap * 0.8;
      p.h = 232 - 28 * h - 25 * foam;
      p.l = 22 + 12 * h + 26 * foam;
      p.g = 12 + 34 * (1 - foam); p.gh = 322;
    } },
    { name: 'Flip', face: 'swirl', hue: 325, pose(b, p, t) {
      const at = t / 6.5 - b.k * 0.0007 - b.r1 * 0.035, n = Math.floor(at), turn = smooth((at - n) / 0.24);
      const color = (i) => i * 137 + 35 * Math.sin(b.dial * 2 + i) + b.r2 * 22;
      p.rx = turn * Math.PI;
      p.z = 0.35 + Math.sin(p.rx) * 0.9;
      p.h = color(n); p.h2 = color(n + 1);
      p.l = 32 + 10 * Math.sin(p.rx);
      p.g = 12 + 48 * Math.sin(p.rx); p.gh = 45;
    } },
    { name: 'Rain', face: 'tunnel', hue: 215, pose(b, p) {
      let sum = 0, x = 0, y = 0, pull = 0;
      for (const d of drops) {
        const far = Math.hypot(b.cx - d.x, b.cy - d.y) / unit, off = (far - d.age * 300) / 75;
        const w = Math.exp(-off * off) * (1 - d.age / 4);
        sum += w; pull += Math.exp(-((off + 1.6) ** 2)) * (1 - d.age / 4);
        x += Math.cos(d.hue / 180 * Math.PI) * w; y += Math.sin(d.hue / 180 * Math.PI) * w;
      }
      const wet = clamp(sum * 1.4, 0, 1);
      p.z = 0.2 + 1.7 * Math.min(1.5, sum) - 0.8 * Math.min(1, pull);
      p.h = wet > 0.01 ? turnTo(228, deg(Math.atan2(y, x)), wet) : 228;
      p.l = 10 + 44 * wet;
      p.g = 9 + 50 * wet; p.gh = p.h + 40;
    } },
    { name: 'Vortex', face: 'swirl', hue: 180, pose(b, p, t) {
      const a = b.dial * 3 + b.k * 0.0085 - t * 1.5, s = Math.sin(a), arm = Math.pow(0.5 + 0.5 * s, 2);
      p.z = -0.35 + 2 * arm;
      p.sx = -b.ay * Math.cos(a) * H * 0.34;
      p.sy = b.ax * Math.cos(a) * H * 0.34;
      p.rz = 0.09 * Math.cos(a);
      p.h = deg(b.dial) + b.k * 0.2 - t * 32;
      p.l = 14 + 38 * arm;
      p.g = 12 + 32 * (1 - arm); p.gh = p.h + 180;
    } },
    { name: 'Shuffle', face: 'tunnel', hue: 145, pose(b, p, t) {
      const m = swap.moves.get(b);
      p.z = 0.3 + 0.12 * Math.sin(t * 1.3 + b.r1 * TAU);
      p.h = b.color;
      p.l = 31 + 5 * Math.sin(t * 1.3 + b.r1 * TAU);
      p.g = 16; p.gh = 265;
      if (!m) return;
      const e = smooth((swap.at - m.wait) / 1.7), arc = Math.sin(e * Math.PI);
      p.sx = (m.to.cx - b.cx) * e;
      p.sy = (m.to.cy - b.cy) * e;
      p.z += arc * (m.over ? 1.9 : -0.28);
      p.rz = arc * (m.over ? 0.12 : 0);
      p.l += arc * (m.over ? 14 : -8);
      p.g += arc * 40;
    } },
    { name: 'Void', face: 'eye', hue: 20, pose(b, p, t) {
      // The wall bursts open, hangs in the air over a molten glow, then pulls itself back together.
      const f = mod(t, 15) - b.k * 0.0016 - b.r1 * 0.7, e = smooth((f - 0.6) / 2.4) * (1 - smooth((f - 7.5) / 3));
      const fly = b.r2 < 0.7 ? e : e * 0.12, way = b.r1 > 0.5 ? 1 : -1, float = Math.sin(t * 0.9 + b.r2 * 20);
      p.z = 0.25 + fly * (2.4 + 3.6 * b.r1) + 0.25 * fly * float + (e > 0 ? 0 : 0.1 * float);
      p.sx = fly * unit * (b.ax * (50 + 110 * b.r1) + 14 * float);
      p.sy = fly * unit * (b.ay * (50 + 110 * b.r1) + 14 * Math.cos(t * 0.8 + b.r1 * 20));
      p.rx = fly * way * TAU + 0.3 * fly * float;
      p.rz = fly * way * (0.35 + 0.3 * float);
      p.h = 262 + 55 * b.r2 + 25 * Math.sin(t * 0.4 + b.dial); p.h2 = p.h + 150;
      p.l = 25 + 14 * fly;
      p.g = 14 + e * (40 + 12 * Math.sin(t * 2.2 - b.k * 0.012)); p.gh = 14 + 26 * Math.sin(t * 0.7 + b.k * 0.006);
    } },
  ];

  const newPose = () => ({ z: 0, sx: 0, sy: 0, tu: 0, tv: 0, rx: 0, rz: 0, h: 0, h2: null, l: 0, g: 0, gh: 0 });
  function pose(s, b) {
    const p = newPose();
    s.pose(b, p, time);
    if (p.h2 === null) p.h2 = p.h;
    return p;
  }
  // From one hue to another the short way round the color wheel.
  const turnTo = (a, b, t) => a + (mod(b - a + 180, 360) - 180) * t;
  function mix(a, b, t) {
    for (const k in a) a[k] = k[0] === 'h' || k === 'gh' ? turnTo(a[k], b[k], t) : lerp(a[k], b[k], t);
    return a;
  }

  // ---------- control ----------

  const SHUFFLE_HUES = [325, 190, 48, 275, 145, 12];

  function build(layout) {
    clock = layout.clock;
    unit = Geo.clockSize(clock) / 165;
    middle = [layout.ref.w / 2, layout.ref.h / 2];
    ({ brickW: W, brickH: H, gap } = Wall.size);
    bricks = Wall.bricks.map(({ q, cx, cy, i }) => {
      const near = Geo.toClock(clock, cx, cy), d = Math.hypot(cx - clock.x, cy - clock.y) || 1;
      return {
        q, cx, cy, dial: near.dial, dist: Math.max(0, near.gap), k: Math.max(0, near.gap) / unit,
        ax: (cx - clock.x) / d, ay: (cy - clock.y) / d, // direction away from the clock
        r1: hash(i + 0.5), r2: hash(i + 900.5), color: SHUFFLE_HUES[Math.floor(hash(i + 77) * SHUFFLE_HUES.length)], p: null,
      };
    });
    maxDist = Math.max(1, ...bricks.map((b) => b.dist));
    for (const b of bricks) {
      b.near = bricks.filter((o) => o !== b && Math.abs(o.cx - b.cx) < W * 1.4 && Math.abs(o.cy - b.cy) < (H + gap) * 1.4);
    }
    drops = []; rings = []; swap = { at: 0, moves: new Map() };
  }

  function toggle(value = !on) {
    if (value && !on) { age = 0; sceneAge = 0; morph = 1; rings = []; }
    on = value;
  }
  function go(step) {
    last = scene;
    scene = mod(scene + step, SCENES.length);
    sceneAge = 0;
    morph = 0;
    return SCENES[scene].name;
  }
  function hold() { held = !held; return held; }
  function toggleFace() { faceLit = !faceLit; return faceLit; }
  // On the hour: one shock wave through the wall for every strike.
  function chime(hours) { rings = Array.from({ length: hours }, (_, i) => ({ age: -1.5 * i })); }

  function update(dt) {
    time += dt;
    age += dt;
    sceneAge += dt;
    morph = Math.min(1, morph + dt / MORPH);
    if (!held && sceneAge > SCENE_TIME) go(1);

    drops.forEach((d) => { d.age += dt; });
    drops = drops.filter((d) => d.age < 4);
    if ((nextDrop -= dt) <= 0 && bricks.length) {
      const b = bricks[Math.floor(Math.random() * bricks.length)];
      drops.push({ x: b.cx, y: b.cy, age: 0, hue: rand(0, 360) });
      nextDrop = rand(0.35, 1);
    }
    rings.forEach((r) => { r.age += dt; });
    rings = rings.filter((r) => r.age < 4);
    if ((swap.at += dt) > 3) startSwap();

    const before = SCENES[last], now = SCENES[scene];
    for (const b of bricks) {
      const u = b.dist / maxDist;
      // Scene changes and the opening spread outwards from the clock.
      const t = smooth(morph * 2 - u);
      b.p = t >= 1 ? pose(now, b) : t <= 0 ? pose(before, b) : mix(pose(before, b), pose(now, b), t);
      for (const r of rings) {
        if (r.age < 0) continue;
        const off = (b.k - r.age * 560) / 85, w = Math.exp(-off * off) * (1 - r.age / 4);
        b.p.z += 1.8 * w; b.p.l += 30 * w; b.p.g += 40 * w;
      }
      const wake = smooth(age * 0.9 - u * 1.8);
      b.p.z *= wake; b.p.l *= wake; b.p.g *= wake;
    }
  }

  function startSwap() {
    for (const [b, m] of swap.moves) b.next = m.to.color;
    // A brick's color travels with it, so hand colors over where the bricks landed.
    for (const b of swap.moves.keys()) b.color = b.next;
    swap = { at: 0, moves: new Map() };
    for (const b of [...bricks].sort(() => Math.random() - 0.5)) {
      if (swap.moves.has(b) || Math.random() < 0.35) continue;
      const free = b.near.filter((o) => !swap.moves.has(o));
      if (!free.length) continue;
      const o = free[Math.floor(Math.random() * free.length)], wait = rand(0, 1.1);
      swap.moves.set(b, { to: o, over: true, wait });
      swap.moves.set(o, { to: b, over: false, wait });
    }
  }

  // ---------- drawing ----------

  // Wall point at height z, as seen by someone standing in front of the middle of the wall.
  function project([x, y, z]) {
    const s = 1500 / (1500 - Math.min(z / unit, 900));
    return [middle[0] + (x - middle[0]) * s - z * 0.1, middle[1] + (y - middle[1]) * s - z * 0.28];
  }
  function fill(ctx, points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    Geo.tracePath(ctx, points);
    ctx.fill();
  }
  const hsl = (h, l) => `hsl(${h.toFixed(1)} 96% ${clamp(l, 0, 88).toFixed(1)}%)`;

  function draw(ctx) {
    ctx.save();
    ctx.lineJoin = 'round';
    // Light behind the wall: it shows through the mortar and wherever a brick has left its place.
    ctx.lineWidth = gap * 1.5;
    for (const b of bricks) {
      if (!b.p || b.p.g < 0.5) continue;
      ctx.strokeStyle = hsl(b.p.gh, b.p.g);
      ctx.beginPath();
      Geo.tracePath(ctx, b.q);
      ctx.stroke();
    }
    for (const b of bricks) if (b.p) drawSocket(ctx, b);
    bricks.filter((b) => b.p).sort((a, b) => a.p.z - b.p.z).forEach((b) => drawBrick(ctx, b));
    drawRim(ctx);
    if (faceLit) drawFace(ctx);
    ctx.restore();
  }

  // The hole a brick leaves: dark side walls around a glowing back.
  function drawSocket(ctx, { q, cx, cy, p }) {
    fill(ctx, q, hsl(p.gh, p.g * 0.22));
    if (p.g < 1) return;
    const back = q.map(([x, y]) => [cx + (x - cx) * 0.9, cy + (y - cy) * 0.72 + H * 0.06]);
    const glow = ctx.createLinearGradient(q[0][0], q[0][1], q[3][0], q[3][1]);
    glow.addColorStop(0, hsl(p.gh - 15, p.g * 0.35));
    glow.addColorStop(1, hsl(p.gh + 15, p.g * 0.95));
    fill(ctx, back, glow);
  }

  // Corner numbers of the block's faces: 0-3 front, 4-7 back. All run clockwise seen from outside.
  const FACES = [[4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0], [0, 1, 2, 3]];

  function drawBrick(ctx, b) {
    const { q, cx, cy, ax, ay, p } = b;
    if (p.l < 0.3) { fill(ctx, q, '#000'); return; }
    const flying = Math.abs(p.rx) > 0.01, top = p.z * H, thick = H * 0.55;
    const pivot = top - thick / 2, sinX = Math.sin(p.rx), cosX = Math.cos(p.rx), sinZ = Math.sin(p.rz), cosZ = Math.cos(p.rz);
    const place = (point, z) => {
      const x = point[0] - cx;
      let y = point[1] - cy;
      if (flying) { const dz = z - pivot; z = pivot + dz * cosX + y * sinX; y = y * cosX - dz * sinX; }
      return [cx + p.sx + x * cosZ - y * sinZ, cy + p.sy + x * sinZ + y * cosZ, z];
    };
    const front = q.map((c) => place(c, top + H * (((c[0] - cx) / W) * p.tu + ((c[1] - cy) / H) * p.tv)));
    // A brick still sitting in the wall reaches back to its surface; a loose one shows its full thickness.
    const back = q.map((c) => place(c, flying ? top - thick : top < 0 ? 0 : Math.max(0, top - H * 1.1)));
    const solid = front.concat(back), flat = solid.map(project), sunk = top < 0 && !flying;

    if (sunk) { ctx.save(); ctx.beginPath(); Geo.tracePath(ctx, q); ctx.clip(); }
    else if (top > 1) {
      // Shadow, thrown away from the clock and softer the higher the brick is.
      const reach = top * 0.42;
      fill(ctx, front.map(([x, y]) => [x + ax * reach, y + ay * reach + top * 0.12]), `rgba(0,0,0,${(0.72 / (1 + p.z * 0.16)).toFixed(2)})`);
    }

    FACES.forEach((f, i) => {
      const s = f.map((k) => flat[k]);
      const area = (s[2][0] - s[0][0]) * (s[3][1] - s[1][1]) - (s[3][0] - s[1][0]) * (s[2][1] - s[0][1]);
      if (sunk ? i === 0 : area <= 0.5) return;
      const [o, m, n] = [solid[f[0]], solid[f[1]], solid[f[3]]];
      const u = [m[0] - o[0], m[1] - o[1], m[2] - o[2]], v = [n[0] - o[0], n[1] - o[1], n[2] - o[2]];
      let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
      const size = Math.hypot(nx, ny, nz) || 1;
      nx /= size; ny /= size; nz /= size;
      const light = p.l * clamp(0.5 + 0.5 * Math.abs(nz) - 0.75 * (nx * ax + ny * ay), 0.14, 1.5);
      if (i > 0 && i < 5) { fill(ctx, s, hsl(p.h - 14, light)); return; }

      const hue = i ? p.h : p.h2, [mx, my] = Geo.centroid(s), r = W * 0.4;
      const shade = ctx.createLinearGradient(mx - ax * r, my - ay * r * 0.6, mx + ax * r, my + ay * r * 0.6);
      shade.addColorStop(0, hsl(hue + 16, light * 1.3));
      shade.addColorStop(1, hsl(hue - 16, light * 0.62));
      fill(ctx, s, shade);
      // Lit edges toward the clock, dark ones away from it.
      ctx.lineWidth = Math.max(1, H * 0.05);
      for (const bright of [false, true]) {
        ctx.strokeStyle = bright ? hsl(hue + 24, light * 1.9 + 4) : hsl(hue - 20, light * 0.28);
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const c = s[k], d = s[(k + 1) % 4];
          if (((c[0] + d[0]) / 2 - mx) * ax + ((c[1] + d[1]) / 2 - my) * ay < 0 !== bright) continue;
          ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]);
        }
        ctx.stroke();
      }
    });
    if (sunk) ctx.restore();
  }

  const strike = () => rings.reduce((v, r) => (r.age < 0 ? v : Math.max(v, 1 - r.age / 1.2)), 0);

  // Halo, twelve hour lamps and a comet that follows the real second hand.
  function drawRim(ctx) {
    const hue = turnTo(SCENES[last].hue, SCENES[scene].hue, smooth(morph)), beat = Math.max(strike(), 0.5 + 0.5 * Math.sin(time * 1.15));
    const ring = (out, width, color, from, to) => {
      ctx.strokeStyle = color; ctx.lineWidth = width * unit;
      ctx.beginPath(); Geo.clockArc(ctx, clock, out * unit, from, to); ctx.stroke();
    };
    ring(17, 34, '#000');
    ring(5, 6, hsl(hue, 45 + 25 * beat));
    const now = new Date(), s = now.getSeconds() + now.getMilliseconds() / 1000, head = (s / 60) * TAU - Math.PI / 2;
    for (let i = 0; i < 20; i++) ring(21, 12 - i * 0.45, hsl(hue + 60 + i * 5, 70 - i * 3.3), head - (i + 1.15) * 0.055, head - i * 0.055);
    for (let i = 0; i < 12; i++) {
      const [x, y] = Geo.clockPoint(clock, (i / 12) * TAU - Math.PI / 2, 21 * unit);
      const wave = 0.5 + 0.5 * Math.sin(time * 2.4 - (i / 12) * TAU);
      ctx.fillStyle = hsl(hue + i * 30, 35 + 40 * Math.max(wave, strike()));
      ctx.beginPath(); ctx.arc(x, y, (5 + 4 * wave) * unit, 0, TAU); ctx.fill();
    }
  }

  function drawFace(ctx) {
    ctx.save();
    ctx.beginPath();
    Geo.clockArc(ctx, clock);
    ctx.clip();
    ctx.fillStyle = '#000';
    ctx.fill();
    // From here on the clock is a circle of radius 1, whatever ellipse it is on the wall.
    ctx.translate(clock.x, clock.y);
    ctx.rotate(clock.tilt);
    ctx.scale(clock.rx, clock.ry);
    ctx.rotate(-clock.tilt);
    const a = SCENES[last], b = SCENES[scene], t = smooth(morph), wake = smooth(age / 1.5);
    if (t < 1) { ctx.globalAlpha = wake; FACE[a.face](ctx, a.hue); }
    ctx.globalAlpha = wake * t;
    FACE[b.face](ctx, b.hue);
    ctx.restore();
  }

  const disc = (ctx, x, y, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };

  const FACE = {
    // A tunnel through the clock into the wall, its far end drifting around.
    tunnel(ctx, hue) {
      const n = 11, slide = mod(time * 0.9, 2);
      for (let i = n + 1; i > 0; i--) {
        const r = Math.pow(clamp((i + slide - 1) / n, 0, 1.1), 1.5) * 1.05, deep = 1 - Math.min(1, r);
        disc(ctx, deep * 0.24 * Math.cos(time * 0.5), deep * 0.24 * Math.sin(time * 0.7), r,
          i % 2 ? hsl(hue + deep * 130 + time * 12, 10 + 48 * r) : hsl(hue + 40 + deep * 130, 3 + 7 * r));
      }
    },
    // Curved blades turning like a turbine.
    swirl(ctx, hue) {
      const blades = 12;
      for (let i = 0; i < blades; i++) {
        const a = (i / blades) * TAU + time * 0.45, step = TAU / blades;
        const point = (r, turn) => [r * Math.cos(a + turn + r * 1.5), r * Math.sin(a + turn + r * 1.5)];
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let k = 1; k <= 12; k++) ctx.lineTo(...point(k * 0.09, 0));
        for (let k = 12; k > 0; k--) ctx.lineTo(...point(k * 0.09, step * 0.62));
        ctx.closePath();
        const shade = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
        shade.addColorStop(0, hsl(hue + i * 30 + time * 20, 12));
        shade.addColorStop(1, hsl(hue + i * 30 + time * 20, 56));
        ctx.fillStyle = shade;
        ctx.fill();
      }
      disc(ctx, 0, 0, 0.13 + 0.03 * Math.sin(time * 2.3), hsl(hue, 75));
    },
    // The clock becomes an eye that looks around the room and blinks.
    eye(ctx, hue) {
      const look = (s) => { const k = Math.floor(time / 2.3), t = smooth((time / 2.3 - k) * 5); return lerp(hash(k + s), hash(k + 1 + s), t) - 0.5; };
      const x = look(3) * 0.75, y = look(50) * 0.4, blink = mod(time, 5.3), open = blink < 0.36 ? Math.abs(blink / 0.18 - 1) : 1;
      disc(ctx, 0, 0, 1.02, hsl(hue - 20, 9));
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-1, 0); ctx.quadraticCurveTo(0, -1.5 * open, 1, 0); ctx.quadraticCurveTo(0, 1.5 * open, -1, 0);
      ctx.clip();
      disc(ctx, 0, 0, 1, hsl(48, 80));
      disc(ctx, x, y, 0.53, hsl(hue - 15, 28));
      ctx.lineWidth = 0.022;
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * TAU, r = 0.42 + 0.09 * hash(i + 5);
        ctx.strokeStyle = hsl(hue + 35 * hash(i + 9), 42 + 26 * hash(i + 31));
        ctx.beginPath(); ctx.moveTo(x + 0.15 * Math.cos(a), y + 0.15 * Math.sin(a)); ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); ctx.stroke();
      }
      disc(ctx, x, y, 0.23 + 0.05 * Math.sin(time * 1.4), '#000');
      disc(ctx, x - 0.13, y - 0.15, 0.07, '#fff');
      ctx.restore();
    },
  };

  return {
    build, toggle, go, hold, toggleFace, chime, update, draw,
    get on() { return on; },
    get faceLit() { return faceLit; },
    get scene() { return SCENES[scene].name; },
    get names() { return SCENES.map((s) => s.name); },
    get bricks() { return bricks; },
  };
})();
