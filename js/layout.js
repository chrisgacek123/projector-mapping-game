'use strict';
// Where the real objects are on the wall, and how that is stored.
// Positions are in "wall" units: pixels of a ref.w x ref.h picture that is fitted to the window,
// so the same window size always lands on exactly the same spot of the wall.
const Layout = (() => {
  const KEY = 'clock-defense-layout-v1';

  const boxQuad = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

  const defaults = () => ({
    ref: { w: 1920, h: 1080 },
    clock: { x: 740, y: 540, rx: 165, ry: 165, tilt: 0, face: 0.82, faceX: 0, faceY: 0 },
    // One shelf, right at the edge of the picture. Alignment mode can add more.
    shelves: [boxQuad(1690, 523, 230, 34)], // four [x, y] corners each
    bricks: [], // each brick is four [x, y] corners
  });

  // Returns a clean copy, or throws when the data is not a usable layout.
  function parse(raw) {
    const num = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('bad number'); return v; };
    const pos = (v) => { if (num(v) <= 0) throw new Error('bad size'); return v; };
    if (!raw || !Array.isArray(raw.shelves) || !Array.isArray(raw.bricks)) throw new Error('bad layout');
    const quad = (q) => {
      if (!Array.isArray(q) || q.length !== 4) throw new Error('bad shape');
      return q.map((p) => [num(p[0]), num(p[1])]);
    };
    const { clock } = raw;
    return {
      ref: { w: pos(raw.ref.w), h: pos(raw.ref.h) },
      // Older layouts stored a round clock (r) and upright boxes (x, y, w, h).
      clock: { x: num(clock.x), y: num(clock.y), rx: pos(clock.rx ?? clock.r), ry: pos(clock.ry ?? clock.r), tilt: num(clock.tilt ?? 0),
        face: Geo.clamp(num(clock.face ?? 0.82), 0.2, 1), faceX: num(clock.faceX ?? 0), faceY: num(clock.faceY ?? 0) },
      shelves: raw.shelves.map((s) => (Array.isArray(s) ? quad(s) : boxQuad(num(s.x), num(s.y), pos(s.w), pos(s.h)))),
      bricks: raw.bricks.map(quad),
    };
  }

  function load() {
    try {
      const text = localStorage.getItem(KEY);
      return text ? parse(JSON.parse(text)) : defaults();
    } catch (err) {
      console.warn('Saved layout could not be read; using the default one.', err);
      return defaults();
    }
  }

  function save(layout) {
    try { localStorage.setItem(KEY, JSON.stringify(layout)); return true; } catch (err) { console.warn(err); return false; }
  }

  // Stand-in running-bond wall, used until real bricks have been traced.
  function sampleBricks({ ref }) {
    const w = 150, h = 50, gap = 11, out = [];
    for (let row = 0, y = 6; y < ref.h; row++, y += h + gap) {
      for (let x = row % 2 ? -(w + gap) / 2 : 6; x < ref.w; x += w + gap) {
        const j = (k) => (Geo.hash(out.length * 8 + k) - 0.5) * 4;
        out.push([[x + j(0), y + j(1)], [x + w + j(2), y + j(3)], [x + w + j(4), y + h + j(5)], [x + j(6), y + h + j(7)]]);
      }
    }
    return out;
  }

  return { boxQuad, defaults, parse, load, save, sampleBricks };
})();
