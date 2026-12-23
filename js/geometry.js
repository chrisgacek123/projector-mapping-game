'use strict';
// Small pure helpers shared by every other file.
const TAU = Math.PI * 2;

const Geo = {
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  lerp: (a, b, t) => a + (b - a) * t,
  rand: (a, b) => a + Math.random() * (b - a),
  smooth: (t) => { t = Geo.clamp(t, 0, 1); return t * t * (3 - 2 * t); },
  // Repeatable 0..1 "random" number for an integer.
  hash: (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); },

  centroid(q) {
    let x = 0, y = 0;
    for (const p of q) { x += p[0]; y += p[1]; }
    return [x / q.length, y / q.length];
  },
  area(q) {
    let a = 0;
    for (let i = 0; i < q.length; i++) {
      const p = q[i], n = q[(i + 1) % q.length];
      a += p[0] * n[1] - n[0] * p[1];
    }
    return Math.abs(a / 2);
  },
  // Corners may be clicked in any order; sort them clockwise on screen from the top left.
  order(q) {
    const [cx, cy] = Geo.centroid(q);
    const s = q.map((p) => [p[0], p[1]])
      .sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    let first = 0;
    s.forEach((p, i) => { if (p[0] + p[1] < s[first][0] + s[first][1]) first = i; });
    return s.slice(first).concat(s.slice(0, first));
  },
  inQuad(x, y, q) {
    let inside = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      const [xi, yi] = q[i], [xj, yj] = q[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  },
  // Closest point on segment a-b: distance d and position t (0..1).
  toSegment(x, y, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const t = Geo.clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return { t, d: Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t) };
  },
  toQuad(x, y, q) {
    if (Geo.inQuad(x, y, q)) return 0;
    let best = Infinity;
    for (let i = 0; i < q.length; i++) best = Math.min(best, Geo.toSegment(x, y, q[i], q[(i + 1) % q.length]).d);
    return best;
  },
  // Overlap of a circle and a four-cornered shape: the push-out normal and depth, or null.
  circleQuad(x, y, r, q) {
    let near = { d: Infinity };
    for (let i = 0; i < q.length; i++) {
      const a = q[i], b = q[(i + 1) % q.length], s = Geo.toSegment(x, y, a, b);
      if (s.d < near.d) near = { d: s.d, px: Geo.lerp(a[0], b[0], s.t), py: Geo.lerp(a[1], b[1], s.t), a, b };
    }
    const inside = Geo.inQuad(x, y, q);
    if (!inside && near.d >= r) return null;
    if (near.d > 1e-6) {
      const side = inside ? -1 : 1;
      return { nx: (side * (x - near.px)) / near.d, ny: (side * (y - near.py)) / near.d, depth: r - side * near.d };
    }
    // Exactly on an edge: push away from the middle.
    const [cx, cy] = Geo.centroid(q), l = Math.hypot(near.b[0] - near.a[0], near.b[1] - near.a[1]) || 1;
    let nx = (near.b[1] - near.a[1]) / l, ny = (near.a[0] - near.b[0]) / l;
    if (nx * (x - cx) + ny * (y - cy) < 0) { nx = -nx; ny = -ny; }
    return { nx, ny, depth: r };
  },

  // ---------- the clock ----------
  // A round clock seen by an off-centre projector is an ellipse { x, y, rx, ry, tilt }.
  // "Dial" angles are angles on the real, round clock. Mapping them onto the ellipse keeps
  // the turret's speed and the hour positions even on the wall.
  clockSize: (c) => Math.sqrt(c.rx * c.ry),
  // The clock's white face, inside its frame: a smaller ellipse, `face` times the size and moved by
  // (faceX, faceY), because a thick frame hides a little more of one side from a low projector.
  clockFace: (c) => ({ x: c.x + c.faceX, y: c.y + c.faceY, rx: c.rx * c.face, ry: c.ry * c.face, tilt: c.tilt }),
  spin(x, y, a) { const s = Math.sin(a), k = Math.cos(a); return [x * k - y * s, x * s + y * k]; },
  // Point at a dial angle, `out` units outside the rim (or a fraction of the way to it).
  clockPoint(c, dial, out = 0, fraction = 1) {
    const [dx, dy] = Geo.spin((c.rx * fraction + out) * Math.cos(dial - c.tilt), (c.ry * fraction + out) * Math.sin(dial - c.tilt), c.tilt);
    return [c.x + dx, c.y + dy];
  },
  // Seen from a point: gap to the rim (negative inside), its dial angle, and the rim point facing it.
  toClock(c, x, y) {
    const [lx, ly] = Geo.spin(x - c.x, y - c.y, -c.tilt), ux = lx / c.rx, uy = ly / c.ry, k = Math.hypot(ux, uy);
    if (k < 1e-9) return { gap: -Math.min(c.rx, c.ry), dial: 0, rim: Geo.clockPoint(c, 0) };
    return {
      gap: Math.hypot(lx, ly) * (1 - 1 / k), dial: Math.atan2(uy, ux) + c.tilt,
      rim: [c.x + (x - c.x) / k, c.y + (y - c.y) / k],
    };
  },
  // Adds the clock outline, or part of it between two dial angles, to the current path.
  clockArc(ctx, c, out = 0, from = 0, to = TAU) {
    ctx.ellipse(c.x, c.y, c.rx + out, c.ry + out, c.tilt, from - c.tilt, to - c.tilt);
  },
  tracePath(ctx, q) { ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); },
};
