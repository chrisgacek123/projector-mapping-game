'use strict';
// Ties everything together: window, input, frame loop and the final "keep it dark" mask.
(() => {
  const canvas = document.getElementById('stage'), ctx = canvas.getContext('2d', { alpha: false });
  const bloom = [4, 12].map((shrink) => ({ shrink, canvas: document.createElement('canvas') }));
  const MAX_PIXELS = 2560 * 1440, STEP = 1 / 120;
  const keys = new Set();

  let layout = Layout.load();
  let view = { s: 1, ox: 0, oy: 0, dpr: 1 }, bounds;
  // Draws a dim stand-in wall, clock and shelves, for trying the game without a projector.
  let simulate = new URLSearchParams(location.search).has('demo');

  const applyView = (c) => c.setTransform(view.s * view.dpr, 0, 0, view.s * view.dpr, view.ox * view.dpr, view.oy * view.dpr);

  function resize() {
    const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight);
    const dpr = Math.min(devicePixelRatio || 1, Math.max(1, Math.sqrt(MAX_PIXELS / (w * h))));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    bloom.forEach((b) => { b.canvas.width = Math.ceil(canvas.width / b.shrink); b.canvas.height = Math.ceil(canvas.height / b.shrink); });
    const s = Math.min(w / layout.ref.w, h / layout.ref.h);
    view = { s, dpr, ox: (w - layout.ref.w * s) / 2, oy: (h - layout.ref.h * s) / 2 };
    bounds = { x0: -view.ox / s, y0: -view.oy / s, x1: (w - view.ox) / s, y1: (h - view.oy) / s };
    Game.setBounds(bounds);
    Wall.buildMask(canvas.width, canvas.height, applyView);
  }

  function useLayout(next) {
    layout = next;
    Game.setLayout(layout);
    Wall.build(layout);
    Show.build(layout);
    resize();
  }

  let toastTimer;
  function toast(text) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function setAligning(value) {
    keys.clear();
    Align.open(value);
    if (!value) useLayout(layout); // rebuild the wall from the edited bricks
  }

  // ---------- input ----------

  Align.init({
    getLayout: () => layout,
    setLayout: useLayout,
    changed: () => Layout.save(layout),
    toWorld: (e) => ({ x: (e.clientX - view.ox) / view.s, y: (e.clientY - view.oy) / view.s }),
    scale: () => view.s,
    toast,
    close: () => setAligning(false),
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!Align.active || e.button !== 0) return;
    if (document.activeElement) document.activeElement.blur();
    try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    Align.down(e);
  });
  canvas.addEventListener('pointermove', (e) => Align.moved(e)); // also while playing, so the pointer is in place when alignment opens
  canvas.addEventListener('pointerleave', () => Align.left());
  canvas.addEventListener('pointerup', () => Align.up());
  canvas.addEventListener('pointercancel', () => Align.up());

  function setShow(value) {
    keys.clear();
    Show.toggle(value);
    keepAwake();
  }

  // The show runs without anyone touching the keyboard, so ask the screen not to go to sleep.
  let awake = null;
  async function keepAwake() {
    try {
      if (!Show.on) { const lock = awake; awake = null; if (lock) await lock.release(); }
      else if (navigator.wakeLock && !document.hidden && (!awake || awake.released)) awake = await navigator.wakeLock.request('screen');
    } catch { /* optional */ }
  }
  document.addEventListener('visibilitychange', keepAwake);

  const chimeNow = () => new Date().getHours() % 12 || 12;

  // Keys that mean something else during the light show.
  const SHOW_ACTIONS = {
    ArrowRight: () => toast(Show.go(1)),
    ArrowLeft: () => toast(Show.go(-1)),
    Space: () => toast(Show.hold() ? `Staying on ${Show.scene}` : 'Changing scenes automatically'),
    KeyC: () => toast(Show.toggleFace() ? 'Clock face lit' : 'Clock face dark'),
    KeyH: () => Show.chime(chimeNow()),
    KeyL: () => { setShow(false); if (!Wall.on) Wall.toggle(); },
    KeyW: () => {},
    KeyP: () => {},
  };

  const ACTIONS = {
    KeyS: () => setShow(!Show.on),
    KeyA: () => setAligning(!Align.active),
    KeyF: () => {
      const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
      if (change) change.catch(() => toast('Fullscreen is not available here'));
    },
    KeyB: () => { simulate = !simulate; },
    KeyL: () => { if (Align.active) setAligning(false); Wall.toggle(); },
    KeyW: () => { if (Wall.on) Wall.wakeUp(); },
    KeyP: () => Game.togglePause(),
    KeyH: () => { if (!Game.info.paused) Game.startBossWave(chimeNow()); },
  };

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (Align.active) {
      if (['Enter', 'Space'].includes(e.code) && document.activeElement !== document.body) return; // let buttons work
      if (Align.key(e)) { e.preventDefault(); return; }
      if (!['KeyA', 'KeyF', 'KeyB', 'KeyL'].includes(e.code)) return;
    }
    if (Show.on && !Align.active && SHOW_ACTIONS[e.code]) {
      e.preventDefault();
      if (!e.repeat) SHOW_ACTIONS[e.code]();
      return;
    }
    if (e.code === 'Space' || e.code.startsWith('Arrow')) {
      e.preventDefault();
      if (e.code === 'Space' && !e.repeat) Game.pressSpace();
      keys.add(e.code);
    } else if (ACTIONS[e.code] && !e.repeat) ACTIONS[e.code]();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('resize', resize);

  // ---------- frame ----------

  function drawSimulated(front) {
    const { clock, shelves } = layout;
    if (!front) {
      ctx.fillStyle = '#1b100d';
      ctx.beginPath();
      for (const { q } of Wall.bricks) { ctx.moveTo(...q[0]); ctx.lineTo(...q[1]); ctx.lineTo(...q[2]); ctx.lineTo(...q[3]); ctx.closePath(); }
      ctx.fill();
      return;
    }
    const now = new Date();
    const face = Geo.clockFace(clock);
    ctx.fillStyle = '#24211e';
    clockCover();
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#6d6860';
    const hand = (turns, from, to, width) => {
      const a = turns * TAU - Math.PI / 2;
      ctx.lineWidth = width * Geo.clockSize(face);
      ctx.beginPath();
      ctx.moveTo(...Geo.clockPoint(face, a, 0, from));
      ctx.lineTo(...Geo.clockPoint(face, a, 0, to));
      ctx.stroke();
    };
    for (let i = 0; i < 12; i++) hand(i / 12, 0.82, 0.9, 0.025);
    const minutes = now.getMinutes() + now.getSeconds() / 60;
    hand((now.getHours() + minutes / 60) / 12, 0, 0.5, 0.05);
    hand(minutes / 60, 0, 0.74, 0.03);
    ctx.fillStyle = '#3a2c1f';
    ctx.beginPath();
    shelves.forEach((q) => Geo.tracePath(ctx, q));
    ctx.fill();
  }

  // Cheap glow: add shrunken copies of the picture back on top of it.
  function drawBloom() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const b of bloom) {
      const c = b.canvas.getContext('2d', { alpha: false });
      c.imageSmoothingQuality = 'medium';
      c.drawImage(canvas, 0, 0, b.canvas.width, b.canvas.height);
    }
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.38;
    ctx.imageSmoothingQuality = 'medium';
    for (const b of bloom) ctx.drawImage(b.canvas, 0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  const faceLit = () => Show.on && Show.faceLit;

  // Fills the whole clock or, while its face is lit, only the frame around the face.
  function clockCover() {
    ctx.beginPath();
    Geo.clockArc(ctx, layout.clock);
    ctx.closePath();
    if (faceLit()) {
      const face = Geo.clockFace(layout.clock);
      ctx.moveTo(...Geo.clockPoint(face, 0));
      Geo.clockArc(ctx, face);
    }
    ctx.fill('evenodd');
  }

  // Nothing may light the shelves, the clock's frame or, outside the light show, its face.
  // They are painted black after everything else.
  function keepDark() {
    ctx.fillStyle = '#000';
    clockCover();
    for (const q of layout.shelves) { ctx.beginPath(); Geo.tracePath(ctx, q); ctx.fill(); }
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    applyView(ctx);
    if (Align.active) { Align.draw(ctx, bounds); return; }
    if (simulate) drawSimulated(false);
    if (Show.on) { Show.draw(ctx); drawBloom(); }
    else {
      Wall.draw(ctx, applyView);
      Game.draw(ctx);
      drawBloom();
      Game.drawText(ctx);
    }
    keepDark();
    if (simulate) drawSimulated(true);
  }

  function advance(seconds) {
    if (Show.on) { Show.update(seconds); return; } // the game waits, frozen
    for (let left = seconds; left > 1e-6; left -= STEP) Game.update(Math.min(STEP, left), keys);
    if (!Game.info.paused) Wall.update(seconds);
  }

  let last = performance.now();
  function frame(now) {
    const dt = Geo.clamp((now - last) / 1000, 0, 0.1);
    last = now;
    Game.checkHour();
    if (Show.on) { const hour = Game.takeHour(); if (hour) Show.chime(hour); }
    if (!Align.active) advance(dt);
    render();
    requestAnimationFrame(frame);
  }

  useLayout(layout);
  if (new URLSearchParams(location.search).has('show')) setShow(true);
  requestAnimationFrame(frame);

  // For testing from the browser console.
  window.ClockDefense = { Game, Wall, Show, Align, advance, render, get layout() { return layout; } };
})();
