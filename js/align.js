'use strict';
// Alignment mode: fit the circle and boxes to the real clock and shelves, and trace the bricks.
const Align = (() => {
  const $ = (id) => document.getElementById(id);
  let host = null;           // { getLayout, setLayout, changed, toWorld, scale, toast, close }
  let active = false, tool = 'shapes', corners = [], picked = null, drag = false, mouse = { x: 0, y: 0 }, pointing = false;

  const HINTS = {
    shapes: 'Clock: drag it into place, pull a white dot to stretch that side, pull the edge between dots to resize, and turn the pink knob to tilt. Orange ring: pull it to the edge of the white face, so the frame around it stays dark; click it and use the arrow keys to shift it. Shelf: move each corner so the box covers every part the light hits, underside included. Its top edge then marks where the shadow ends. Backspace removes a shelf.',
    trace: 'Click the four corners of a brick, in any order. The gaps you leave between bricks become the glowing mortar.',
  };

  function init(h) {
    host = h;
    $('tool-shapes').onclick = () => setTool('shapes');
    $('tool-trace').onclick = () => setTool('trace');
    $('save').onclick = () => host.toast(host.changed() ? 'Positions saved' : 'This browser blocked saving. Use Export file.');
    $('done').onclick = () => host.close();
    $('add-shelf').onclick = addShelf;
    $('clear').onclick = clearBricks;
    $('export').onclick = exportFile;
    $('import').onclick = () => $('file').click();
    $('file').onchange = importFile;
    // Keep Space and the arrows for the canvas instead of the last clicked button.
    $('panel').addEventListener('click', (e) => { if (e.detail && e.target.blur) e.target.blur(); });
  }

  function open(value) {
    active = value;
    corners = [];
    picked = null;
    drag = false;
    $('panel').hidden = !value;
    document.body.classList.toggle('aligning', value);
    if (value) setTool(tool);
  }

  function setTool(next) {
    tool = next;
    corners = [];
    picked = null;
    $('tool-shapes').classList.toggle('on', tool === 'shapes');
    $('tool-trace').classList.toggle('on', tool === 'trace');
    $('hint').textContent = HINTS[tool];
    refresh();
  }

  function refresh() {
    const n = host.getLayout().bricks.length;
    $('count').textContent = n ? `${n} brick${n === 1 ? '' : 's'} traced.` : 'No bricks traced yet. Living Wall uses a sample wall until you trace some.';
  }
  function commit() { if (!host.changed()) host.toast('This browser blocked saving. Use Export file.'); refresh(); }

  function addShelf() {
    const { shelves, ref } = host.getLayout();
    const shelf = Layout.boxQuad(ref.w * 0.6, ref.h * 0.3, 230, 34);
    shelves.push(shelf);
    setTool('shapes');
    picked = { kind: 'shelf', item: shelf, corner: -1 };
    commit();
  }

  function clearBricks() {
    const { bricks } = host.getLayout();
    if (!bricks.length || !confirm(`Delete all ${bricks.length} traced bricks? Export a file first if you want a backup.`)) return;
    bricks.length = 0;
    picked = null;
    corners = [];
    commit();
  }

  function exportFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(host.getLayout(), null, 1)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clock-defense-layout.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importFile(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      host.setLayout(Layout.parse(JSON.parse(await file.text())));
      picked = null;
      corners = [];
      commit();
      host.toast('Layout imported');
    } catch { host.toast('That file is not a Clock Defense layout'); }
  }

  // ---------- pointer ----------

  // Handles on the clock: right, bottom, left and top of the ellipse, then the tilt knob above it.
  const RIM = 5, TILT = 4, FACE = 6; // FACE is the ring around the white face
  function clockHandles(c) {
    const at = (x, y) => { const [dx, dy] = Geo.spin(x, y, c.tilt); return [c.x + dx, c.y + dy]; };
    return [at(c.rx, 0), at(0, c.ry), at(-c.rx, 0), at(0, -c.ry), at(0, -c.ry - 45 / host.scale())];
  }

  // What is under the pointer: { kind, item, corner } or null. Corner -1 is the whole shape.
  function find(x, y) {
    const { clock, shelves, bricks } = host.getLayout(), reach = 12 / host.scale();
    const near = (p) => Math.hypot(p[0] - x, p[1] - y) < reach;
    for (const s of shelves) {
      const k = s.findIndex(near);
      if (k >= 0) return { kind: 'shelf', item: s, corner: k };
    }
    const handle = clockHandles(clock).findIndex(near), { gap } = Geo.toClock(clock, x, y);
    if (handle >= 0) return { kind: 'clock', item: clock, corner: handle };
    const toFace = Math.abs(Geo.toClock(Geo.clockFace(clock), x, y).gap);
    if (Math.min(Math.abs(gap), toFace) < reach) return { kind: 'clock', item: clock, corner: toFace < Math.abs(gap) ? FACE : RIM };
    for (const s of shelves) if (Geo.inQuad(x, y, s)) return { kind: 'shelf', item: s, corner: -1 };
    if (gap < 0) return { kind: 'clock', item: clock, corner: -1 };
    let best = null, bestD = reach;
    for (const q of bricks) q.forEach((p, k) => {
      const c = Math.hypot(p[0] - x, p[1] - y);
      if (c < bestD) { bestD = c; best = { kind: 'brick', item: q, corner: k }; }
    });
    if (best) return best;
    const q = bricks.find((b) => Geo.inQuad(x, y, b));
    return q ? { kind: 'brick', item: q, corner: -1 } : null;
  }

  const MIN = 15;
  function resizeClock(c, k) {
    k = Math.max(k, MIN / Math.min(c.rx, c.ry));
    c.rx *= k;
    c.ry *= k;
  }

  function move({ kind, item, corner }, dx, dy) {
    if (kind !== 'clock') (corner < 0 ? item : [item[corner]]).forEach((p) => { p[0] += dx; p[1] += dy; });
    else if (corner < 0) { item.x += dx; item.y += dy; }
    else if (corner === FACE) { item.faceX += dx; item.faceY += dy; }
    else if (corner === RIM) resizeClock(item, 1 + (dx - dy) / Geo.clockSize(item));
    else if (corner === TILT) item.tilt += (dx + dy) / (item.ry + 45 / host.scale());
    else {
      // Stretch one side and leave the opposite side where it is.
      const axis = corner % 2, size = axis ? 'ry' : 'rx', sign = corner < 2 ? 1 : -1;
      const grow = Math.max(MIN - item[size], (sign * Geo.spin(dx, dy, -item.tilt)[axis]) / 2);
      const [sx, sy] = Geo.spin(axis ? 0 : sign * grow, axis ? sign * grow : 0, item.tilt);
      item[size] += grow;
      item.x += sx;
      item.y += sy;
    }
  }

  function down(e) {
    mouse = host.toWorld(e);
    pointing = true;
    if (tool === 'trace') {
      corners.push([mouse.x, mouse.y]);
      if (corners.length === 4) finishBrick();
      return;
    }
    picked = find(mouse.x, mouse.y);
    drag = Boolean(picked);
  }

  function finishBrick() {
    const q = Geo.order(corners);
    corners = [];
    const size = 8 / host.scale();
    if (Geo.area(q) < size * size) { host.toast('Those corners are too close together. Try that brick again.'); return; }
    host.getLayout().bricks.push(q);
    commit();
  }

  function moved(e) {
    const next = host.toWorld(e);
    if (drag && picked) {
      const { kind, item, corner } = picked, turn = (p) => Math.atan2(p.y - item.y, p.x - item.x);
      if (kind === 'clock' && corner === RIM) {
        const before = Math.hypot(mouse.x - item.x, mouse.y - item.y);
        if (before > 1) resizeClock(item, Math.hypot(next.x - item.x, next.y - item.y) / before);
      } else if (kind === 'clock' && corner === FACE) {
        const f = Geo.clockFace(item), before = Math.hypot(mouse.x - f.x, mouse.y - f.y);
        if (before > 1) item.face = Geo.clamp(item.face * Math.hypot(next.x - f.x, next.y - f.y) / before, 0.2, 1);
      } else if (kind === 'clock' && corner === TILT) {
        const by = turn(next) - turn(mouse);
        item.tilt += Math.atan2(Math.sin(by), Math.cos(by));
      } else move(picked, next.x - mouse.x, next.y - mouse.y);
    }
    mouse = next;
    pointing = true;
  }
  function left() { pointing = false; }
  function up() { if (drag) { drag = false; commit(); } }

  // ---------- keys ----------

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  function key(e) {
    const { bricks } = host.getLayout();
    if (ARROWS[e.code]) {
      const step = (e.shiftKey ? 10 : 1) / host.scale(), [dx, dy] = ARROWS[e.code].map((v) => v * step);
      if (corners.length) { const p = corners[corners.length - 1]; p[0] += dx; p[1] += dy; }
      else if (picked) { move(picked, dx, dy); commit(); }
    } else if (e.code === 'Backspace' || e.code === 'Delete') {
      if (corners.length) corners.pop();
      else if (tool === 'trace' && bricks.length) { corners = bricks.pop().slice(0, 3); commit(); }
      else if (picked && picked.kind === 'brick') { bricks.splice(bricks.indexOf(picked.item), 1); picked = null; commit(); }
      else if (picked && picked.kind === 'shelf') { const { shelves } = host.getLayout(); shelves.splice(shelves.indexOf(picked.item), 1); picked = null; commit(); }
    } else if (e.code === 'KeyD') {
      const source = picked && picked.kind === 'brick' ? picked.item : bricks[bricks.length - 1];
      if (!source) return true;
      const xs = source.map((p) => p[0]), width = Math.max(...xs) - Math.min(...xs);
      const copy = source.map((p) => [p[0] + width * 1.07, p[1]]);
      bricks.push(copy);
      setTool('shapes');
      picked = { kind: 'brick', item: copy, corner: -1 };
      commit();
    } else if (e.code === 'Digit1') setTool('shapes');
    else if (e.code === 'Digit2') setTool('trace');
    else if (e.code === 'Tab') $('panel').hidden = !$('panel').hidden;
    else if (e.code === 'KeyS') $('save').click();
    else if (e.code === 'Escape') { corners = []; picked = null; }
    else return false;
    return true;
  }

  // ---------- drawing ----------

  function draw(ctx, bounds) {
    const { clock, shelves, bricks } = host.getLayout(), px = 1 / host.scale();
    const dot = (x, y, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 5 * px, 0, TAU); ctx.fill(); };
    const path = (q) => { ctx.beginPath(); q.forEach((p) => ctx.lineTo(p[0], p[1])); ctx.closePath(); };
    ctx.lineJoin = 'round';

    for (const q of bricks) {
      const sel = picked && picked.item === q;
      path(q);
      ctx.fillStyle = sel ? 'rgba(255,230,0,.35)' : 'rgba(255,46,136,.22)';
      ctx.fill();
      ctx.lineWidth = 1.5 * px;
      ctx.strokeStyle = sel ? '#ffe600' : '#ff2e88';
      ctx.stroke();
      if (sel) q.forEach((p) => dot(p[0], p[1], '#ffe600'));
    }

    ctx.lineWidth = 3 * px;
    ctx.strokeStyle = picked && picked.item === clock ? '#ffe600' : '#00e5ff';
    const handles = clockHandles(clock);
    ctx.beginPath();
    Geo.clockArc(ctx, clock);
    // Cross through the middle, matching the 12-6 and 9-3 lines of the dial.
    ctx.moveTo(...handles[0]); ctx.lineTo(...handles[2]);
    ctx.moveTo(...handles[1]); ctx.lineTo(...handles[TILT]);
    ctx.stroke();
    ctx.strokeStyle = picked && picked.item === clock && picked.corner === FACE ? '#fff' : '#ff8a00';
    ctx.beginPath();
    Geo.clockArc(ctx, Geo.clockFace(clock));
    ctx.stroke();
    handles.forEach((p, i) => dot(p[0], p[1], picked && picked.item === clock && picked.corner === i ? '#ffe600' : i === TILT ? '#ff2e88' : '#fff'));
    for (const s of shelves) {
      ctx.strokeStyle = picked && picked.item === s ? '#ffe600' : '#39ff14';
      path(s);
      ctx.stroke();
      s.forEach((p, i) => dot(p[0], p[1], picked && picked.item === s && picked.corner === i ? '#ffe600' : '#fff'));
    }

    if (tool === 'trace') {
      ctx.lineWidth = px;
      ctx.strokeStyle = 'rgba(255,255,255,.45)';
      ctx.beginPath();
      ctx.moveTo(bounds.x0, mouse.y); ctx.lineTo(bounds.x1, mouse.y);
      ctx.moveTo(mouse.x, bounds.y0); ctx.lineTo(mouse.x, bounds.y1);
      ctx.stroke();
      ctx.lineWidth = 2 * px;
      ctx.strokeStyle = '#ffe600';
      ctx.beginPath();
      corners.forEach((p) => ctx.lineTo(p[0], p[1]));
      if (corners.length) ctx.lineTo(mouse.x, mouse.y);
      ctx.stroke();
      corners.forEach((p) => dot(p[0], p[1], '#ffe600'));
    }
    if (pointing) drawPointer(ctx, px);
  }

  // The system cursor is too thin to find on a wall, so draw a big one. Its middle is open to show the exact spot.
  function drawPointer(ctx, px) {
    ctx.beginPath();
    ctx.arc(mouse.x, mouse.y, 16 * px, 0, TAU);
    for (const [dx, dy] of Object.values(ARROWS)) {
      ctx.moveTo(mouse.x + dx * 7 * px, mouse.y + dy * 7 * px);
      ctx.lineTo(mouse.x + dx * 28 * px, mouse.y + dy * 28 * px);
    }
    for (const [color, width] of [['#000', 7], ['#fff', 3]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * px;
      ctx.stroke();
    }
  }

  return { init, open, down, moved, left, up, key, draw, get active() { return active; }, get corners() { return corners; } };
})();
