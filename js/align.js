'use strict';
// Alignment mode: fit the circle and boxes to the real clock and shelves, and trace the bricks.
const Align = (() => {
  const $ = (id) => document.getElementById(id);
  let host = null;           // { getLayout, setLayout, changed, toWorld, scale, toast, close }
  let active = false, tool = 'shapes', corners = [], picked = null, drag = null, mouse = { x: 0, y: 0 };

  const HINTS = {
    shapes: 'Drag the circle onto the clock and pull its edge to resize. Drag each box onto a shelf and pull its corners. Click a box and press Backspace to remove it. Traced bricks can be adjusted the same way.',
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
    picked = drag = null;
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
    const shelf = { x: ref.w * 0.6, y: ref.h * 0.3, w: 230, h: 34 };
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

  // What is under the pointer: { kind, item, corner } or null.
  function find(x, y) {
    const { clock, shelves, bricks } = host.getLayout(), reach = 12 / host.scale();
    const near = (px, py) => Math.hypot(px - x, py - y) < reach;
    for (const s of shelves) {
      const k = boxCorners(s).findIndex((p) => near(p[0], p[1]));
      if (k >= 0) return { kind: 'shelf', item: s, corner: k };
    }
    const d = Math.hypot(x - clock.x, y - clock.y);
    if (Math.abs(d - clock.r) < reach) return { kind: 'clock', item: clock, corner: 0 };
    for (const s of shelves) if (x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h) return { kind: 'shelf', item: s, corner: -1 };
    if (d < clock.r) return { kind: 'clock', item: clock, corner: -1 };
    let best = null, bestD = reach;
    for (const q of bricks) q.forEach((p, k) => {
      const c = Math.hypot(p[0] - x, p[1] - y);
      if (c < bestD) { bestD = c; best = { kind: 'brick', item: q, corner: k }; }
    });
    if (best) return best;
    const q = bricks.find((b) => Geo.inQuad(x, y, b));
    return q ? { kind: 'brick', item: q, corner: -1 } : null;
  }
  const boxCorners = (s) => [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];

  function move({ kind, item, corner }, dx, dy) {
    if (kind === 'brick') (corner < 0 ? item : [item[corner]]).forEach((p) => { p[0] += dx; p[1] += dy; });
    else if (corner < 0) { item.x += dx; item.y += dy; }
    else if (kind === 'shelf') {
      const left = corner === 0 || corner === 3, top = corner < 2, min = 8;
      const w = Math.max(min, item.w + (left ? -dx : dx)), h = Math.max(min, item.h + (top ? -dy : dy));
      if (left) item.x += item.w - w;
      if (top) item.y += item.h - h;
      item.w = w;
      item.h = h;
    } else item.r = Math.max(20, item.r + dx - dy); // nudging the clock edge with arrows
  }

  function down(e) {
    mouse = host.toWorld(e);
    if (tool === 'trace') {
      corners.push([mouse.x, mouse.y]);
      if (corners.length === 4) finishBrick();
      return;
    }
    picked = find(mouse.x, mouse.y);
    if (picked) drag = { ...mouse, edge: Math.hypot(mouse.x - picked.item.x, mouse.y - picked.item.y) - picked.item.r };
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
      if (picked.kind === 'clock' && picked.corner === 0) {
        picked.item.r = Math.max(20, Math.hypot(next.x - picked.item.x, next.y - picked.item.y) - drag.edge);
      } else move(picked, next.x - mouse.x, next.y - mouse.y);
    }
    mouse = next;
  }
  function up() { if (drag) { drag = null; commit(); } }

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
    ctx.beginPath();
    ctx.arc(clock.x, clock.y, clock.r, 0, TAU);
    ctx.moveTo(clock.x - 14 * px, clock.y); ctx.lineTo(clock.x + 14 * px, clock.y);
    ctx.moveTo(clock.x, clock.y - 14 * px); ctx.lineTo(clock.x, clock.y + 14 * px);
    ctx.stroke();
    for (let i = 0; i < 4; i++) dot(clock.x + Math.cos(i * TAU / 4) * clock.r, clock.y + Math.sin(i * TAU / 4) * clock.r, '#fff');
    for (const s of shelves) {
      ctx.strokeStyle = picked && picked.item === s ? '#ffe600' : '#39ff14';
      ctx.strokeRect(s.x, s.y, s.w, s.h);
      boxCorners(s).forEach((p) => dot(p[0], p[1], '#fff'));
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
  }

  return { init, open, down, moved, up, key, draw, get active() { return active; }, get corners() { return corners; } };
})();
