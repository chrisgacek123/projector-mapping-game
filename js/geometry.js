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
  // Overlap of a circle and a box: the push-out normal and depth, or null.
  circleBox(x, y, r, b) {
    const px = Geo.clamp(x, b.x, b.x + b.w), py = Geo.clamp(y, b.y, b.y + b.h);
    const dx = x - px, dy = y - py, d = Math.hypot(dx, dy);
    if (d >= r) return null;
    if (d > 0) return { nx: dx / d, ny: dy / d, depth: r - d };
    const sides = [
      { nx: -1, ny: 0, e: x - b.x }, { nx: 1, ny: 0, e: b.x + b.w - x },
      { nx: 0, ny: -1, e: y - b.y }, { nx: 0, ny: 1, e: b.y + b.h - y },
    ].sort((a, c) => a.e - c.e);
    return { nx: sides[0].nx, ny: sides[0].ny, depth: sides[0].e + r };
  },
};
