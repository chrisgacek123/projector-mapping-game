'use strict';
// Where the real objects are on the wall, and how that is stored.
// Positions are in "wall" units: pixels of a ref.w x ref.h picture that is fitted to the window,
// so the same window size always lands on exactly the same spot of the wall.
const Layout = (() => {
  const KEY = 'clock-defense-layout-v1';

  const defaults = () => ({
    ref: { w: 1920, h: 1080 },
    clock: { x: 740, y: 540, r: 165 },
    shelves: [
      { x: 1210, y: 290, w: 230, h: 34 },
      { x: 1390, y: 523, w: 230, h: 34 },
      { x: 1210, y: 756, w: 230, h: 34 },
    ],
    bricks: [], // each brick is four [x, y] corners
  });

  // Returns a clean copy, or throws when the data is not a usable layout.
  function parse(raw) {
    const num = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('bad number'); return v; };
    const pos = (v) => { if (num(v) <= 0) throw new Error('bad size'); return v; };
    if (!raw || !Array.isArray(raw.shelves) || raw.shelves.length !== 3 || !Array.isArray(raw.bricks)) throw new Error('bad layout');
    return {
      ref: { w: pos(raw.ref.w), h: pos(raw.ref.h) },
      clock: { x: num(raw.clock.x), y: num(raw.clock.y), r: pos(raw.clock.r) },
      shelves: raw.shelves.map((s) => ({ x: num(s.x), y: num(s.y), w: pos(s.w), h: pos(s.h) })),
      bricks: raw.bricks.map((q) => {
        if (!Array.isArray(q) || q.length !== 4) throw new Error('bad brick');
        return q.map((p) => [num(p[0]), num(p[1])]);
      }),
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

  return { defaults, parse, load, save, sampleBricks };
})();
