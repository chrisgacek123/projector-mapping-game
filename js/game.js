'use strict';
// The arcade game: asteroids, turret, shots, shelves and hourly boss waves.
const Game = (() => {
  const { clamp, rand } = Geo;
  const HEALTH = 12;
  const FONT = '"Futura", "Avenir Next", "Trebuchet MS", sans-serif';
  const HUES = [18, 48, 95, 165, 190, 285, 325];

  let layout, bounds, unit = 1;
  let state = 'title', paused = false; // state: title | play | over
  let asteroids = [], shots = [], sparks = [], rings = [];
  let score = 0, best = 0, health = HEALTH, level = 1, kills = 0, spawnIn = 1, overFor = 0, shake = 0;
  let boss = null, pendingHour = null, banner = null;
  let hourKey = hourOf(new Date());
  const turret = { angle: -Math.PI / 2, speed: 0, cooldown: 0, flash: 0 };
  try { best = Number(localStorage.getItem('clock-defense-best')) || 0; } catch { /* storage is optional */ }

  function hourOf(d) { return `${d.toDateString()} ${d.getHours()}`; }

  function setLayout(next) { layout = next; unit = Geo.clockSize(layout.clock) / 165; }
  function setBounds(b) { bounds = b; }

  function start() {
    asteroids = []; shots = []; sparks = []; rings = [];
    score = 0; health = HEALTH; level = 1; kills = 0; spawnIn = 0.6; boss = null; banner = null; paused = false;
    state = 'play';
  }

  // ---------- spawning ----------

  // Point just outside the picture, seen from the clock in the direction of a dial angle.
  function aim(dial) {
    const { clock } = layout, [px, py] = Geo.clockPoint(clock, dial), d = Math.hypot(px - clock.x, py - clock.y);
    return [(px - clock.x) / d, (py - clock.y) / d];
  }

  function edgePoint(angle, r) {
    const { x, y } = layout.clock, [dx, dy] = aim(angle);
    const tx = dx > 0 ? (bounds.x1 + r - x) / dx : dx < 0 ? (bounds.x0 - r - x) / dx : Infinity;
    const ty = dy > 0 ? (bounds.y1 + r - y) / dy : dy < 0 ? (bounds.y0 - r - y) / dy : Infinity;
    const t = Math.min(tx, ty);
    return { x: x + dx * t, y: y + dy * t, t };
  }

  function addAsteroid(x, y, r, speed, extra = {}) {
    const n = Math.round(rand(9, 13)), heading = Math.atan2(layout.clock.y - y, layout.clock.x - x) + rand(-0.12, 0.12);
    const a = {
      x, y, r, speed, vx: Math.cos(heading) * speed, vy: Math.sin(heading) * speed,
      rot: rand(0, TAU), spin: rand(-0.8, 0.8), hue: HUES[Math.floor(Math.random() * HUES.length)],
      shape: Array.from({ length: n }, () => rand(0.8, 1.1)),
      hp: r > 30 * unit ? 2 : 1, bounces: 0, drift: 0, entering: true, flash: 0, number: 0, ...extra,
    };
    asteroids.push(a);
    return a;
  }

  function spawnAsteroid() {
    const r = (Math.random() < 0.3 ? 36 : rand(17, 25)) * unit;
    // Prefer the longer approach, so that a clock near an edge stays fair.
    const [a, b] = [edgePoint(rand(0, TAU), r), edgePoint(rand(0, TAU), r)];
    const p = a.t > b.t ? a : b;
    addAsteroid(p.x, p.y, r, rand(62, 88) * unit * (1 + level * 0.07));
  }

  // One boss per hour, each arriving from its own number on the clock.
  function startBossWave(hours) {
    if (state !== 'play') start();
    boss = { hours, sent: 0, next: 2.5 };
    say(`${hours} O'CLOCK`, hours === 1 ? 'One boss incoming' : `${hours} bosses incoming`, 3.5);
  }

  function updateBossWave(dt) {
    boss.next -= dt;
    if (boss.sent < boss.hours && boss.next <= 0) {
      boss.sent++;
      boss.next = 2.8;
      const r = 62 * unit, p = edgePoint((boss.sent / 12) * TAU - Math.PI / 2, r);
      addAsteroid(p.x, p.y, r, 48 * unit, { hp: 7, number: boss.sent, hue: (boss.sent * 47) % 360 });
    }
    if (boss.sent === boss.hours && !asteroids.some((a) => a.number)) {
      score += boss.hours * 100;
      health = HEALTH;
      say('HOUR SURVIVED', `Clock repaired, +${boss.hours * 100}`, 3);
      boss = null;
      spawnIn = 2;
    }
  }

  // Called every frame, also while paused; the wave then waits until play resumes.
  function checkHour(now = new Date()) {
    const key = hourOf(now);
    if (key === hourKey) return;
    hourKey = key;
    // A computer waking from sleep mid-hour should not fire a late wave.
    if (now.getMinutes() < 5) pendingHour = now.getHours() % 12 || 12;
  }

  // Hands the waiting hour to another mode instead of starting a wave.
  function takeHour() { const h = pendingHour; pendingHour = null; return h; }

  function say(title, detail, seconds) { banner = { title, detail, left: seconds }; }

  // ---------- effects ----------

  function burst(x, y, hue, count, force) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), v = rand(0.2, 1) * force * unit;
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(0.3, 0.9), hue: hue + rand(-18, 18) });
    }
    if (sparks.length > 500) sparks.splice(0, sparks.length - 500);
  }
  const ring = (x, y, hue, size) => rings.push({ x, y, hue, size: size * unit, age: 0 });

  // ---------- updating ----------

  function update(dt, keys) {
    if (pendingHour && !paused) { const h = pendingHour; pendingHour = null; startBossWave(h); }
    if (paused) return;
    if (banner && (banner.left -= dt) <= 0) banner = null;
    shake = Math.max(0, shake - dt * 2.5);
    moveTurret(dt, keys);
    if (state === 'play') {
      if (boss) updateBossWave(dt);
      else if ((spawnIn -= dt) <= 0) { spawnAsteroid(); spawnIn = rand(0.8, 1.2) * Math.max(0.65, 2.3 - level * 0.17); }
    } else if (state === 'over') overFor += dt;

    for (const s of shots) { s.x += s.vx * dt; s.y += s.vy * dt; }
    asteroids.forEach((a) => moveAsteroid(a, dt));
    hitAsteroids();

    const m = 400 * unit, inside = (o, by) => o.x > bounds.x0 - by && o.x < bounds.x1 + by && o.y > bounds.y0 - by && o.y < bounds.y1 + by;
    shots = shots.filter((s) => !s.dead && inside(s, 0));
    asteroids = asteroids.filter((a) => !a.dead && inside(a, a.bounces > 6 ? a.r : m));
    for (const s of sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 1 - 1.5 * dt; s.vy *= 1 - 1.5 * dt; s.life -= dt; }
    sparks = sparks.filter((s) => s.life > 0);
    rings.forEach((r) => { r.age += dt; });
    rings = rings.filter((r) => r.age < 0.6);
  }

  function moveTurret(dt, keys) {
    const turn = (keys.has('ArrowRight') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('ArrowUp') ? 1 : 0);
    turret.speed += (turn * 3.4 - turret.speed) * Math.min(1, dt * 14);
    turret.angle += turret.speed * dt;
    turret.cooldown -= dt;
    turret.flash = Math.max(0, turret.flash - dt * 8);
    if (state === 'play' && keys.has('Space') && turret.cooldown <= 0) {
      const [x, y] = Geo.clockPoint(layout.clock, turret.angle, 58 * unit), [dx, dy] = aim(turret.angle);
      shots.push({ x, y, vx: dx * 850 * unit, vy: dy * 850 * unit });
      turret.cooldown = 0.17;
      turret.flash = 1;
    }
  }

  function moveAsteroid(a, dt) {
    const { clock, shelves } = layout;
    a.rot += a.spin * dt;
    a.flash = Math.max(0, a.flash - dt * 6);
    a.drift -= dt;
    // Gentle pull, so a deflected asteroid curves back; after many bounces it is let go.
    if (a.drift <= 0 && a.bounces <= 6) {
      const dx = clock.x - a.x, dy = clock.y - a.y, d = Math.hypot(dx, dy) || 1;
      a.vx += (dx / d) * a.speed * 0.9 * dt;
      a.vy += (dy / d) * a.speed * 0.9 * dt;
      const v = Math.hypot(a.vx, a.vy), max = a.speed * 1.25;
      if (v > max) { a.vx *= max / v; a.vy *= max / v; }
    }
    a.x += a.vx * dt;
    a.y += a.vy * dt;

    // Off-screen asteroids slip past shelves until they are clear of them inside the picture.
    // Otherwise a shelf at the very edge would trap whatever arrives from behind it.
    if (a.x < bounds.x0 || a.x > bounds.x1 || a.y < bounds.y0 || a.y > bounds.y1) a.entering = true;
    else if (a.entering) a.entering = shelves.some((s) => Geo.circleQuad(a.x, a.y, a.r * 0.95, s));

    for (const s of shelves) {
      if (a.entering) break;
      const c = Geo.circleQuad(a.x, a.y, a.r * 0.95, s);
      if (!c) continue;
      a.x += c.nx * c.depth;
      a.y += c.ny * c.depth;
      const into = a.vx * c.nx + a.vy * c.ny;
      if (into >= 0) continue;
      a.vx -= 2 * into * c.nx;
      a.vy -= 2 * into * c.ny;
      const twist = rand(-0.35, 0.35), cos = Math.cos(twist), sin = Math.sin(twist), vx = a.vx;
      a.vx = vx * cos - a.vy * sin;
      a.vy = vx * sin + a.vy * cos;
      a.bounces++;
      a.drift = 0.9;
      a.spin = -a.spin * 1.3;
      const px = a.x - c.nx * a.r, py = a.y - c.ny * a.r;
      burst(px, py, a.hue, 8, 160);
      Wall.hit(px, py, 0.45);
    }

    const near = Geo.toClock(clock, a.x, a.y);
    if (state === 'play' && near.gap < a.r * 0.8) {
      a.dead = true;
      const [x, y] = near.rim;
      health -= a.number ? 2 : 1;
      shake = a.number ? 1 : 0.6;
      burst(x, y, 10, a.number ? 70 : 30, 380);
      ring(x, y, 10, a.number ? 260 : 150);
      Wall.hit(x, y, a.number ? 1.5 : 1, Math.atan2(y - clock.y, x - clock.x));
      if (health <= 0) endGame();
    }
  }

  function hitAsteroids() {
    for (const s of shots) {
      const a = asteroids.find((t) => !t.dead && Math.hypot(t.x - s.x, t.y - s.y) < t.r + 5 * unit);
      if (!a) continue;
      s.dead = true;
      a.flash = 1;
      burst(s.x, s.y, a.hue, 5, 180);
      if (--a.hp > 0) continue;
      a.dead = true;
      burst(a.x, a.y, a.hue, a.number ? 80 : 24, a.number ? 460 : 280);
      ring(a.x, a.y, a.hue, a.r * 2.6 / unit);
      Wall.hit(a.x, a.y, a.number ? 1.1 : 0.55);
      score += a.number ? 50 : a.r > 30 * unit ? 15 : 10;
      const pieces = a.number ? 3 : a.r > 30 * unit ? 2 : 0;
      for (let i = 0; i < pieces; i++) {
        const t = rand(0, TAU);
        const b = addAsteroid(a.x + Math.cos(t) * a.r * 0.5, a.y + Math.sin(t) * a.r * 0.5, rand(15, 20) * unit, 85 * unit, { hue: a.hue, drift: 0.7 });
        b.vx = Math.cos(t) * b.speed;
        b.vy = Math.sin(t) * b.speed;
      }
      if (++kills % 12 === 0 && !boss) { level++; say(`LEVEL ${level}`, '', 1.6); }
    }
  }

  function endGame() {
    health = 0;
    state = 'over';
    overFor = 0;
    boss = null;
    banner = null;
    asteroids.forEach((a) => burst(a.x, a.y, a.hue, 14, 240));
    asteroids = [];
    if (score > best) { best = score; try { localStorage.setItem('clock-defense-best', best); } catch { /* optional */ } }
  }

  // Space on the title and game-over screens; the pause stops a held trigger from restarting.
  function pressSpace() { if (state === 'title' || (state === 'over' && overFor > 1)) start(); }
  function togglePause() { if (state === 'play') paused = !paused; }

  // ---------- drawing ----------

  function draw(ctx) {
    ctx.save();
    if (shake > 0) ctx.translate(rand(-7, 7) * shake * unit, rand(-7, 7) * shake * unit);
    ctx.lineJoin = 'round';
    asteroids.forEach((a) => drawAsteroid(ctx, a));

    ctx.lineCap = 'round';
    ctx.lineWidth = 6 * unit;
    ctx.strokeStyle = '#fffb8a';
    ctx.beginPath();
    for (const s of shots) { ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.03, s.y - s.vy * 0.03); }
    ctx.stroke();

    for (const s of sparks) {
      ctx.fillStyle = `hsla(${s.hue}, 100%, 62%, ${Math.min(1, s.life * 2)})`;
      ctx.fillRect(s.x - 2.5 * unit, s.y - 2.5 * unit, 5 * unit, 5 * unit);
    }
    for (const r of rings) {
      const t = r.age / 0.6;
      ctx.strokeStyle = `hsla(${r.hue}, 100%, 62%, ${1 - t})`;
      ctx.lineWidth = 9 * unit * (1 - t) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.size * Math.sqrt(t), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    drawRim(ctx);
  }

  function drawAsteroid(ctx, a) {
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.rot);
    ctx.beginPath();
    a.shape.forEach((k, i) => {
      const t = (i / a.shape.length) * TAU;
      ctx.lineTo(Math.cos(t) * a.r * k, Math.sin(t) * a.r * k);
    });
    ctx.closePath();
    ctx.fillStyle = a.flash > 0 ? `hsl(${a.hue} 100% ${20 + 60 * a.flash}%)` : `hsl(${a.hue} 85% 13%)`;
    ctx.fill();
    ctx.lineWidth = (a.number ? 7 : 4.5) * unit;
    ctx.strokeStyle = `hsl(${a.hue} 100% 62%)`;
    ctx.stroke();
    ctx.lineWidth = 2 * unit;
    for (const [x, y, r] of [[-0.3, -0.25, 0.2], [0.35, 0.3, 0.15], [0.2, -0.45, 0.1]]) {
      if (a.number) break;
      ctx.beginPath();
      ctx.arc(x * a.r, y * a.r, r * a.r, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    if (a.number) label(ctx, String(a.number), a.x, a.y, 56 * unit, '#fff', 'center');
  }

  // Health marks and turret sit just outside the clock, which itself stays dark.
  function drawRim(ctx) {
    const { clock } = layout;
    ctx.lineCap = 'butt';
    ctx.lineWidth = 7 * unit;
    for (let i = 0; i < HEALTH; i++) {
      const a = -Math.PI / 2 + (i / HEALTH) * TAU;
      ctx.strokeStyle = i < health ? `hsl(${health > 4 ? 165 : 0} 100% 50%)` : '#26262c';
      ctx.beginPath();
      Geo.clockArc(ctx, clock, 12 * unit, a + 0.04, a + TAU / HEALTH - 0.04);
      ctx.stroke();
    }
    if (state === 'over') return;
    ctx.save();
    const [dx, dy] = aim(turret.angle);
    ctx.translate(...Geo.clockPoint(clock, turret.angle, 22 * unit));
    ctx.rotate(Math.atan2(dy, dx));
    ctx.scale(unit, unit);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.fillStyle = '#003a52';
    ctx.strokeStyle = '#00e5ff';
    ctx.beginPath();
    ctx.moveTo(0, -24); ctx.lineTo(14, -13); ctx.lineTo(38, -5); ctx.lineTo(38, 5); ctx.lineTo(14, 13); ctx.lineTo(0, 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (turret.flash > 0) {
      ctx.fillStyle = `rgba(255, 251, 138, ${turret.flash})`;
      ctx.beginPath();
      ctx.arc(42, 0, 13 * turret.flash, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function label(ctx, text, x, y, size, color, align) {
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * 0.3;
    ctx.strokeStyle = '#000';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  const HELP = '← → rotate   Space fire   L living wall   S light show   A align   F fullscreen   P pause   H test boss wave';

  // Text keeps its own size, whatever the size of the clock, and always stays inside the picture.
  function drawText(ctx) {
    const u = layout.ref.h / 1080, m = 48 * u;
    if (state !== 'title') {
      label(ctx, String(score), bounds.x0 + m, bounds.y0 + m, 42 * u, '#ffe600', 'left');
      label(ctx, `LEVEL ${level}`, bounds.x0 + m, bounds.y0 + m + 42 * u, 20 * u, '#00e5ff', 'left');
    }
    let title, detail;
    if (paused) [title, detail] = ['PAUSED', 'P to resume'];
    else if (state === 'title') [title, detail] = ['CLOCK DEFENSE', 'Space to play'];
    else if (state === 'over') [title, detail] = ["TIME'S UP", `Score ${score} · Best ${best} · Space to play again`];
    else if (banner) ({ title, detail } = banner);
    if (title) {
      const widest = (size, text) => { ctx.font = `700 ${size}px ${FONT}`; return ctx.measureText(text).width; };
      const spot = findRoom(Math.max(widest(68 * u, title), widest(25 * u, detail || '')) + 24 * u, 130 * u, m);
      label(ctx, title, spot.x, spot.y - 25 * u * spot.scale, 68 * u * spot.scale, '#ff2e88', 'center');
      if (detail) label(ctx, detail, spot.x, spot.y + 40 * u * spot.scale, 25 * u * spot.scale, '#fff', 'center');
    }
    if (state === 'title') label(ctx, HELP, (bounds.x0 + bounds.x1) / 2, bounds.y1 - m, 19 * u, '#9be8ff', 'center');
  }

  // The side of the clock where a w x h block of text fits best: its middle, and how far to shrink it.
  function findRoom(w, h, m) {
    const { clock, shelves } = layout, { x, y, rx, ry, tilt } = clock, sin = Math.sin(tilt), cos = Math.cos(tilt);
    // Half the clock's width and height, with room for the turret.
    const cw = Math.hypot(rx * cos, ry * sin) + 70 * unit, ch = Math.hypot(rx * sin, ry * cos) + 70 * unit;
    const x0 = bounds.x0 + m, x1 = bounds.x1 - m, y0 = bounds.y0 + m, y1 = bounds.y1 - m * 1.7; // the keys are listed below y1
    let best = null;
    for (const [l, t, r, b] of [[x0, y + ch, x1, y1], [x0, y0, x1, y - ch], [x + cw, y0, x1, y1], [x0, y0, x - cw, y1]]) {
      const scale = Math.min(1, (r - l) / w, (b - t) / h);
      if (scale <= 0) continue;
      const hw = (w * scale) / 2, hh = (h * scale) / 2;
      const spot = { scale, x: clamp(x, l + hw, r - hw), y: clamp(y, t + hh, b - hh) };
      // Shelves are painted black, so text there would lose a piece.
      const cut = shelves.some((q) => {
        const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
        return Math.max(...xs) > spot.x - hw && Math.min(...xs) < spot.x + hw && Math.max(...ys) > spot.y - hh && Math.min(...ys) < spot.y + hh;
      });
      const worth = cut ? scale * 0.4 : scale;
      if (!best || worth > best.worth) best = { ...spot, worth };
    }
    return best || { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale: 1 };
  }

  return {
    setLayout, setBounds, update, checkHour, takeHour, startBossWave, pressSpace, togglePause, draw, drawText, start,
    get info() { return { state, paused, score, health, level, asteroids, shots, boss, pendingHour, turret }; },
  };
})();
