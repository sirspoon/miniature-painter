import * as DB from './store.js';
import { prepare, roleRefs, render, hexToLab } from './render.js';
import { STARTER_PAINTS, DEFAULT_ROLES } from './paints.js';

export const VERSION = '0.7';
const $ = (id) => document.getElementById(id);
const MAX_SIDE = 1400;
const DEFAULT_PAINT = {
  'Armour': 'Royal Blue', 'Metal trim': 'Gold', 'Spikes': 'Silver', 'Cloth': 'Bone', 'Leather': 'Leather Brown',
  'Skin': 'Warm Flesh', 'Hair': 'Scarlet', 'Eyes & gems': 'Emerald', 'Base': 'Dark Brown',
};

// ---------- state ----------
const S = {
  mini: null,          // saved record: {id,name,w,h,photo,labels,areas,roles,paint,schemeId,schemeName,thumb,updated}
  orig: null, prep: null, out: null, refs: null, refsDirty: true,
  origCv: document.createElement('canvas'), outCv: document.createElement('canvas'), ovCv: document.createElement('canvas'),
  tool: 'select', view: { s: 1, x: 0, y: 0 }, hold: false, showAreas: false,
  // Selection = base, plus (or minus) the latest tap's piece. Each tap is its own AI query; its piece is merged into
  // base when the next tap or brush stroke starts. Smaller/Larger change the latest piece. selHist holds earlier bases.
  base: null, piece: null, selHist: [], posTaps: [], tapQueue: [], decoding: false, sel: null, pickedArea: 0,
  crop: null, undo: [], paints: [], schemes: [],
  sam: { worker: null, ready: false, failed: false, embedded: false, token: 0, reqId: 0, pending: false },
};

// ---------- helpers ----------
const clone = (o) => JSON.parse(JSON.stringify(o));
const paintByName = (n) => S.paints.find(p => p.name === n);
function specFromPaint(p) { return { name: p.name, hex: p.hex, metal: !!p.metal, wash: 0.5, highlight: 0.35, shade: 1 }; }
function status(msg, ms) {
  const el = $('status');
  if (!msg) { el.classList.add('hidden'); return; }
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(status.t);
  if (ms) status.t = setTimeout(() => el.classList.add('hidden'), ms);
}
function download(name, blobOrUrl) {
  const a = document.createElement('a');
  a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

// ---------- AI select (worker) ----------
function samWorker() {
  if (S.sam.worker) return S.sam.worker;
  const w = new Worker(new URL('./sam-worker.js', import.meta.url), { type: 'module' });
  const files = {};
  w.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'progress') {
      files[m.file] = [m.loaded, m.total];
      let a = 0, b = 0; for (const k in files) { a += files[k][0]; b += files[k][1]; }
      status(`Downloading AI select model ${Math.round(100 * a / b)}% (first time only)`);
    } else if (m.type === 'ready') {
      S.sam.ready = true; status('Analysing photo…');
    } else if (m.type === 'embedded') {
      if (m.token !== S.sam.token) return;
      S.sam.embedded = true;
      status(`Ready: tap a part of the miniature (analysed in ${(m.ms / 1000).toFixed(1)}s, ${m.engine === 'gpu' ? 'graphics chip' : 'CPU'})`, 4000);
      runQueue();
    } else if (m.type === 'note') {
      status(m.message, 3000);
    } else if (m.type === 'mask') {
      if (m.id !== S.sam.reqId || m.token !== S.sam.token) return;
      onMasks(m.data, m.scores, m.n);
    } else if (m.type === 'error') {
      console.error('SAM:', m.message);
      if (!S.sam.embedded) { S.sam.failed = true; status('AI select unavailable (it needs internet the first time). Use the Add brush instead.', 6000); }
      else status('Selection failed: ' + m.message, 4000);
    }
  };
  w.onerror = (e) => { console.error(e); S.sam.failed = true; status('AI select could not start. Use the Add brush instead.', 6000); };
  S.sam.worker = w;
  return w;
}
const aiEngine = () => localStorage.getItem('mp-engine') === 'gpu' ? 'gpu' : 'cpu';
function embedCurrent() {
  if (!S.orig) return;
  S.sam.embedded = false; S.sam.failed = false; S.sam.token++;
  if (!S.sam.ready) status('Loading AI select…');
  else status('Analysing photo…');
  const data = S.orig.data.slice().buffer;
  samWorker().postMessage({ type: 'embed', engine: aiEngine(), data, w: S.orig.width, h: S.orig.height, token: S.sam.token }, [data]);
}
function runQueue() {
  if (S.decoding || !S.tapQueue.length) return;
  if (!S.sam.embedded) {
    if (S.sam.failed) { S.tapQueue = []; status('AI select unavailable. Use the Add brush instead.', 4000); }
    else status('Still analysing the photo, one moment…');
    return;
  }
  const t = S.tapQueue[0];
  if (!t.started) { t.started = true; commitPiece(); }
  let points = [{ x: t.x, y: t.y, label: 1 }];
  if (t.stage === 'refined') points = [...t.rel.map(q => ({ x: q.x, y: q.y, label: 1 })), { x: t.x, y: t.y, label: 0 }];
  S.decoding = true; S.sam.reqId++;
  samWorker().postMessage({ type: 'decode', id: S.sam.reqId, token: S.sam.token, points });
}
function onMasks(data, scores, n) {
  S.decoding = false;
  const t = S.tapQueue[0];
  const w = S.orig.width, sz = w * S.orig.height;
  if (!t || data.length !== n * sz) { S.tapQueue.shift(); runQueue(); return; } // from a different image size
  let masks = [];
  for (let k = 0; k < n; k++) masks.push({ m: data.slice(k * sz, (k + 1) * sz), score: scores[k] });
  for (const x of masks) x.c = despeckle(x.m, w, S.orig.height);
  masks = masks.filter(x => x.c > 0).sort((a, b) => a.c - b.c); // smallest first
  const pIdx = Math.floor(t.y * S.orig.height) * w + Math.floor(t.x * w);

  if (t.sign < 0) {
    if (t.stage !== 'refined') {
      // Exclude tap, step 1: the pieces at the tap. Then ask SAM again with the include taps whose piece
      // covers this spot plus this spot as "not this", which usually gives the part without the unwanted bit.
      t.plain = masks;
      t.rel = S.posTaps.filter(q => q.m[pIdx]);
      if (t.rel.length) { t.stage = 'refined'; runQueue(); return; }
      t.refined = [];
    } else t.refined = masks;
    S.tapQueue.shift();
    finishExclude(t, pIdx);
    runQueue();
    return;
  }

  S.tapQueue.shift();
  if (!masks.length) { status('Nothing found there, try another spot', 2000); runQueue(); return; }
  // SAM's three masks are roughly sub-part / part / whole figure, and its most confident one is often the whole
  // figure. For painting we want the part, so take the middle one unless SAM rates it poorly.
  let best = 0; masks.forEach((x, i) => { if (x.score > masks[best].score) best = i; });
  if (masks.length === 3) best = masks[1].score >= 0.5 ? 1 : (masks[0].score >= masks[2].score - 0.1 ? 0 : 2);
  // After Smaller/Larger, later taps start at that size.
  if (S.prefIdx != null) best = Math.min(S.prefIdx, masks.length - 1);
  S.piece = { masks, idx: best, sign: 1, x: t.x, y: t.y };
  rebuildSel();
  runQueue();
}
// Build the choices for an exclude tap (each a whole new selection), ordered from "cuts least" to "cuts most".
function finishExclude(t, pIdx) {
  const sel0 = S.base, sz = S.orig.width * S.orig.height;
  if (!sel0 || !sel0[pIdx]) { status('Tap on the selected (blue) area to cut part of it out', 2500); rebuildSel(); return; }
  let n0 = 0; for (let i = 0; i < sz; i++) n0 += sel0[i];
  const C = new Uint8Array(sz);
  for (const q of t.rel) for (let i = 0; i < sz; i++) if (q.m[i]) C[i] = 1;
  const cands = [];
  const add = (cut, score, refined) => {
    const sel = sel0.slice(); let c = 0;
    for (let i = 0; i < sz; i++) { if (cut(i)) sel[i] = 0; c += sel[i]; }
    if (c < n0 && !cands.some(x => Math.abs(x.c - c) < 20)) cands.push({ sel, c, score, refined });
  };
  for (const r of t.refined) if (!r.m[pIdx]) add(i => C[i] && !r.m[i], r.score, true); // keep only what SAM now says
  for (const m of t.plain) add(i => m.m[i], m.score, false);                         // remove the piece at the tap
  if (!cands.length) { status('Could not cut that out; try the Erase brush', 2500); rebuildSel(); return; }
  cands.sort((a, b) => b.c - a.c);
  let idx = -1, bestScore = -1;
  cands.forEach((x, i) => { if (x.refined && x.score > bestScore) { bestScore = x.score; idx = i; } });
  if (idx < 0) idx = 0;
  S.piece = { sign: -1, cands, idx };
  rebuildSel();
}

// Remove small specks from a mask and fill small holes (SAM's masks can be speckled). Returns the new pixel count.
function despeckle(m, w, h) {
  let total = 0; for (let i = 0; i < m.length; i++) total += m[i];
  const minSize = Math.max(12, total * 0.012);
  const seen = new Uint8Array(m.length), stack = new Int32Array(m.length);
  for (const val of [1, 0]) { // 1: drop small islands, 0: fill small holes (not touching the border)
    seen.fill(0);
    for (let s0 = 0; s0 < m.length; s0++) {
      if (seen[s0] || m[s0] !== val) continue;
      let n = 0, top = 0, border = false; stack[top++] = s0; seen[s0] = 1;
      const comp = [];
      while (top) {
        const i = stack[--top]; comp.push(i); n++;
        const x = i % w, y = (i / w) | 0;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
        if (x > 0 && !seen[i - 1] && m[i - 1] === val) { seen[i - 1] = 1; stack[top++] = i - 1; }
        if (x < w - 1 && !seen[i + 1] && m[i + 1] === val) { seen[i + 1] = 1; stack[top++] = i + 1; }
        if (y > 0 && !seen[i - w] && m[i - w] === val) { seen[i - w] = 1; stack[top++] = i - w; }
        if (y < h - 1 && !seen[i + w] && m[i + w] === val) { seen[i + w] = 1; stack[top++] = i + w; }
      }
      if (n <= minSize && (val === 1 || !border)) for (const i of comp) m[i] = 1 - val;
    }
  }
  let c = 0; for (let i = 0; i < m.length; i++) c += m[i];
  return c;
}

// ---------- selection ----------
function compose() {
  const sz = S.orig.width * S.orig.height, b = S.base, p = S.piece;
  const sel = b ? b.slice() : new Uint8Array(sz);
  if (p && p.sign < 0) return p.cands[p.idx].sel.slice();
  if (p) { const m = p.masks[p.idx].m; for (let i = 0; i < sz; i++) if (m[i]) sel[i] = 1; }
  return sel;
}
// Merge the latest piece into base (remembering the old base for undo).
function commitPiece() {
  if (!S.piece) return;
  pushSelHist();
  S.base = compose();
  if (S.piece.sign > 0) S.posTaps.push({ x: S.piece.x, y: S.piece.y, m: S.piece.masks[S.piece.idx].m });
  S.piece = null;
}
function pushSelHist() {
  S.selHist.push({ base: S.base ? S.base.slice() : null, nPos: S.posTaps.length });
  if (S.selHist.length > 30) S.selHist.shift();
}
function rebuildSel() {
  if (!S.orig) return;
  let sel = null, any = 0;
  if (S.base || S.piece) { sel = compose(); for (let i = 0; i < sel.length; i++) any += sel[i]; }
  S.sel = any ? sel : null;
  S.selCount = any;
  updateOverlay(); updateSelBar(); draw();
}
function clearSel() {
  S.selCount = 0; S.base = null; S.piece = null; S.prefIdx = null; S.selHist = []; S.posTaps = []; S.tapQueue = []; S.sel = null; S.pickedArea = 0;
  updateOverlay(); updateSelBar(); draw();
}
// Undo inside the current selection: drop the latest piece / brush stroke. Returns false if there was nothing.
function undoSel() {
  if (S.piece) { S.piece = null; rebuildSel(); return true; }
  if (S.selHist.length) { const e = S.selHist.pop(); S.base = e.base; S.posTaps.length = Math.min(S.posTaps.length, e.nPos); rebuildSel(); return true; }
  if (S.base) { clearSel(); return true; }
  return false;
}
function startStroke() {
  commitPiece();
  pushSelHist();
  if (!S.base) S.base = new Uint8Array(S.orig.width * S.orig.height);
}
function brushAt(ix, iy, erase) {
  const { width: w, height: h } = S.orig, b = S.base;
  const r = Math.max(1, +$('brush-size').value / S.view.s / 2);
  const x0 = Math.max(0, Math.floor(ix - r)), x1 = Math.min(w - 1, Math.ceil(ix + r));
  const y0 = Math.max(0, Math.floor(iy - r)), y1 = Math.min(h - 1, Math.ceil(iy + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if ((x - ix) ** 2 + (y - iy) ** 2 <= r * r) b[y * w + x] = erase ? 0 : 1;
  }
}

// ---------- parts (areas) & roles ----------
function pushUndo() {
  const m = S.mini;
  S.undo.push({ labels: m.labels.slice(), areas: clone(m.areas), roles: clone(m.roles), paint: clone(m.paint) });
  if (S.undo.length > 20) S.undo.shift();
  $('btn-undo').disabled = false;
}
function doUndo() {
  const u = S.undo.pop(); if (!u) return;
  Object.assign(S.mini, u);
  $('btn-undo').disabled = !S.undo.length;
  partsChanged();
}
function compactAreas() {
  const m = S.mini, used = new Uint8Array(256);
  for (const a of m.labels) used[a] = 1;
  const map = new Uint8Array(256), areas = [null];
  for (let a = 1; a < m.areas.length; a++) if (used[a] && m.areas[a]) { map[a] = areas.length; areas.push(m.areas[a]); }
  for (let i = 0; i < m.labels.length; i++) m.labels[i] = map[m.labels[i]];
  m.areas = areas;
}
// Remove stray specks from part `id`: islands under 5% of the part (and under 0.03% of the photo).
// The part's largest island always stays, so tiny parts such as eyes are safe.
function dropSpecks(L, id, w, h) {
  const seen = new Uint8Array(L.length), stack = new Int32Array(L.length), comps = [];
  let total = 0;
  for (let s0 = 0; s0 < L.length; s0++) {
    if (seen[s0] || L[s0] !== id) continue;
    const comp = []; let top = 0; stack[top++] = s0; seen[s0] = 1;
    while (top) {
      const i = stack[--top]; comp.push(i);
      const x = i % w, y = (i / w) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && !seen[j] && L[j] === id) { seen[j] = 1; stack[top++] = j; }
    }
    comps.push(comp); total += comp.length;
  }
  if (comps.length < 2) return;
  const limit = Math.min(total * 0.05, L.length * 0.0003);
  const biggest = comps.reduce((a, b) => (b.length > a.length ? b : a));
  for (const c of comps) if (c !== biggest && c.length <= limit) for (const i of c) L[i] = 0;
}
function assignSel(role) {
  if (!S.sel) return;
  const wasEditing = !!S.pickedArea;
  pushUndo();
  const m = S.mini;
  if (m.areas.length >= 250) compactAreas();
  if (S.pickedArea) for (let i = 0; i < m.labels.length; i++) if (m.labels[i] === S.pickedArea) m.labels[i] = 0;
  const id = m.areas.length, L = m.labels, w = S.orig.width, h = S.orig.height;
  m.areas.push({ role });
  const cover = $('cover-parts').checked;
  for (let i = 0; i < L.length; i++) if (S.sel[i] && (cover || !L[i])) L[i] = id;
  dropSpecks(L, id, w, h);
  // Join touching parts of the same role into this one, so a part saved in several goes edits as one.
  const join = new Set();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (L[i] !== id) continue;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      const a = j >= 0 ? L[j] : 0;
      if (a && a !== id && m.areas[a] && m.areas[a].role === role) join.add(a);
    }
  }
  if (join.size) for (let i = 0; i < L.length; i++) if (join.has(L[i])) L[i] = id;
  compactAreas();
  if (!m.paint[role]) { const p = paintByName(DEFAULT_PAINT[role]) || S.paints[(m.roles.indexOf(role) * 7) % S.paints.length]; m.paint[role] = specFromPaint(p); }
  clearSel();
  partsChanged();
  status(wasEditing ? `Saved ${role}` : `Painted as ${role}. Tap the next part.`, 2000);
}
function removePicked() {
  if (!S.pickedArea) return;
  pushUndo();
  const m = S.mini;
  for (let i = 0; i < m.labels.length; i++) if (m.labels[i] === S.pickedArea) m.labels[i] = 0;
  compactAreas(); clearSel(); partsChanged();
}
function pickAt(ix, iy) {
  const m = S.mini, a = m.labels[iy * S.orig.width + ix];
  if (!a) { status('No painted part there. Use ✦ Select to make one.', 2000); return; }
  clearSel();
  S.base = new Uint8Array(m.labels.length);
  for (let i = 0; i < m.labels.length; i++) if (m.labels[i] === a) S.base[i] = 1;
  S.pickedArea = a;
  rebuildSel();
}
function partsChanged() {
  S.refsDirty = true;
  renderRoles(); updateOverlay(); requestPaint(); saveSoon();
}

// ---------- painting ----------
let paintQueued = false;
function requestPaint() {
  if (paintQueued) return; paintQueued = true;
  requestAnimationFrame(() => { paintQueued = false; paintNow(); });
}
function paintNow() {
  if (!S.mini || !S.orig) return;
  const m = S.mini, roles = m.roles;
  const areaRole = new Int16Array(256).fill(-1);
  m.areas.forEach((a, i) => { if (a) areaRole[i] = roles.indexOf(a.role); });
  if (S.refsDirty || !S.refs) { S.refs = roleRefs(S.prep, m.labels, areaRole, roles.length); S.refsDirty = false; }
  const paints = roles.map(r => { const p = m.paint[r]; return p ? { ...p, lab: hexToLab(p.hex) } : null; });
  render(S.out, S.orig, S.prep, m.labels, areaRole, paints, S.refs);
  S.outCv.getContext('2d').putImageData(S.out, 0, 0);
  draw();
}

// ---------- overlay ----------
const ROLE_HUES = [200, 30, 120, 280, 0, 60, 330, 160, 240, 90, 10, 300];
function updateOverlay() {
  if (!S.orig) return;
  const { width: w, height: h } = S.orig, ctx = S.ovCv.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data;
  const m = S.mini;
  if (S.showAreas) {
    const col = m.areas.map((a, i) => {
      if (!a) return null;
      const hue = (ROLE_HUES[m.roles.indexOf(a.role) % ROLE_HUES.length] + i * 23) % 360;
      const c = hsl(hue, 0.75, 0.55); return c;
    });
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, a = m.labels[i]; if (!a) continue;
      const edge = (x > 0 && m.labels[i - 1] !== a) || (y > 0 && m.labels[i - w] !== a) || (x < w - 1 && m.labels[i + 1] !== a) || (y < h - 1 && m.labels[i + w] !== a);
      const c = col[a], p = i * 4;
      if (edge) { d[p] = 0; d[p + 1] = 0; d[p + 2] = 0; d[p + 3] = 200; }
      else { d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = 120; }
    }
  }
  if (S.sel) {
    const s = S.sel;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!s[i]) continue;
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !s[i - 1] || !s[i + 1] || !s[i - w] || !s[i + w];
      const p = i * 4;
      if (edge) { d[p] = 255; d[p + 1] = 255; d[p + 2] = 255; d[p + 3] = 255; }
      else { d[p] = 76; d[p + 1] = 195; d[p + 2] = 217; d[p + 3] = 105; }
    }
  }
  // An exclude tap's cut-out shows in red (striped) until the next tap, so Cut less / Cut more are easy to judge.
  if (S.piece && S.piece.sign < 0 && S.base) {
    const b = S.base, s = S.sel;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!b[i] || (s && s[i])) continue;
      const p = i * 4, stripe = ((x + y) >> 2) & 1;
      d[p] = 255; d[p + 1] = 70; d[p + 2] = 70; d[p + 3] = stripe ? 170 : 90;
    }
  }
  ctx.putImageData(img, 0, 0);
}
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

// ---------- view / drawing ----------
const cv = $('view');
function fitView() {
  if (!S.orig) return;
  const W = cv.clientWidth, H = cv.clientHeight, w = S.orig.width, h = S.orig.height;
  const s = Math.min(W / w, H / h) * 0.96;
  S.view = { s, x: (W - w * s) / 2, y: (H - h * s) / 2 };
  draw();
}
function draw() {
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const ctx = cv.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.orig) return;
  const v = S.view;
  ctx.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * v.y);
  ctx.imageSmoothingEnabled = v.s * dpr < 2.5;
  ctx.drawImage(S.hold ? S.origCv : S.outCv, 0, 0);
  if (!S.hold && (S.sel || S.showAreas)) ctx.drawImage(S.ovCv, 0, 0);
  if (S.crop) {
    const c = S.crop, x = Math.min(c.x0, c.x1), y = Math.min(c.y0, c.y1);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    const w = S.orig.width, h = S.orig.height, cw = Math.abs(c.x1 - c.x0), ch = Math.abs(c.y1 - c.y0);
    ctx.fillRect(0, 0, w, y); ctx.fillRect(0, y + ch, w, h - y - ch); ctx.fillRect(0, y, x, ch); ctx.fillRect(x + cw, y, w - x - cw, ch);
    ctx.strokeStyle = '#e0a63a'; ctx.lineWidth = 2 / v.s; ctx.strokeRect(x, y, cw, ch);
  }
}
const toImg = (cx, cy) => [(cx - S.view.x) / S.view.s, (cy - S.view.y) / S.view.s];
function zoomAt(cx, cy, k) {
  const v = S.view, s = Math.min(40, Math.max(0.05, v.s * k)); k = s / v.s;
  v.x = cx - (cx - v.x) * k; v.y = cy - (cy - v.y) * k; v.s = s; draw();
}

// ---------- pointer input ----------
const ptrs = new Map();
let gest = null;
function localXY(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
cv.addEventListener('pointerdown', (e) => {
  if (!S.orig) return;
  cv.setPointerCapture(e.pointerId);
  const [x, y] = localXY(e);
  ptrs.set(e.pointerId, { x, y });
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    gest = { mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, v: { ...S.view } };
    if (S.strokeActive) { S.strokeActive = false; rebuildSel(); }
    return;
  }
  if (ptrs.size > 2) return;
  const brush = S.tool === 'add' || S.tool === 'erase';
  gest = { mode: brush ? 'brush' : S.tool === 'crop' ? 'crop' : 'tap', x0: x, y0: y, moved: false, v: { ...S.view }, last: toImg(x, y) };
  if (brush && S.tool === 'erase' && !S.sel) {
    const [ix, iy] = toImg(x, y).map(Math.floor);
    const a = ix >= 0 && iy >= 0 && ix < S.orig.width && iy < S.orig.height ? S.mini.labels[iy * S.orig.width + ix] : 0;
    if (a) { pickAt(ix, iy); status(`Editing ${S.mini.areas[a].role}: erase, then ✓ Save`, 2500); }
    else { status('Nothing selected here. Erase works on the selection or on a painted part.', 2500); gest.mode = 'none'; return; }
  }
  if (brush) { S.strokeActive = true; startStroke(); const [ix, iy] = toImg(x, y); brushAt(ix, iy, S.tool === 'erase'); rebuildSelFast(); }
  if (S.tool === 'crop') { const [ix, iy] = toImg(x, y); S.crop = { x0: ix, y0: iy, x1: ix, y1: iy }; draw(); }
});
cv.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId) || !gest) return;
  const [x, y] = localXY(e);
  ptrs.set(e.pointerId, { x, y });
  if (gest.mode === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const k = d / gest.d, v0 = gest.v;
    const s = Math.min(40, Math.max(0.05, v0.s * k)), kk = s / v0.s;
    S.view = { s, x: mx - (gest.mx - v0.x) * kk, y: my - (gest.my - v0.y) * kk };
    draw(); return;
  }
  if (gest.mode === 'brush') {
    const [ix, iy] = toImg(x, y), [lx, ly] = gest.last;
    const steps = Math.max(1, Math.ceil(Math.hypot(ix - lx, iy - ly) / Math.max(1, +$('brush-size').value / S.view.s / 4)));
    for (let k = 1; k <= steps; k++) brushAt(lx + (ix - lx) * k / steps, ly + (iy - ly) * k / steps, S.tool === 'erase');
    gest.last = [ix, iy]; rebuildSelFast(); return;
  }
  if (gest.mode === 'crop') { const [ix, iy] = toImg(x, y); S.crop.x1 = ix; S.crop.y1 = iy; draw(); return; }
  if (gest.mode === 'tap') {
    if (!gest.moved && Math.hypot(x - gest.x0, y - gest.y0) > 8) gest.moved = true;
    if (gest.moved) { S.view = { ...gest.v, x: gest.v.x + x - gest.x0, y: gest.v.y + y - gest.y0 }; draw(); }
  }
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (!gest) return;
  if (gest.mode === 'pinch') { if (ptrs.size === 0) gest = null; else gest = { mode: 'none' }; return; }
  if (gest.mode === 'brush') { S.strokeActive = false; rebuildSel(); }
  if (gest.mode === 'tap' && !gest.moved && e.type === 'pointerup') {
    const [ix, iy] = toImg(gest.x0, gest.y0);
    if (ix >= 0 && iy >= 0 && ix < S.orig.width && iy < S.orig.height) onTap(Math.floor(ix), Math.floor(iy));
  }
  if (ptrs.size === 0) gest = null;
}
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = localXY(e); zoomAt(x, y, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
let fastQueued = false;
function rebuildSelFast() { if (fastQueued) return; fastQueued = true; requestAnimationFrame(() => { fastQueued = false; rebuildSel(); }); }

function onTap(ix, iy) {
  if (S.tool === 'pick') { pickAt(ix, iy); return; }
  if (S.tool === 'select') {
    S.tapQueue.push({ x: (ix + 0.5) / S.orig.width, y: (iy + 0.5) / S.orig.height, sign: $('neg-point').checked ? -1 : 1 });
    runQueue();
  }
}

// ---------- tools & panel UI ----------
document.querySelectorAll('.tool').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
function setTool(t) {
  S.tool = t;
  document.querySelectorAll('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  $('tool-opts').classList.toggle('hidden', !(t === 'add' || t === 'erase' || t === 'select'));
  $('brush-size').parentElement.classList.toggle('hidden', t === 'select');
  $('neg-point').parentElement.classList.toggle('hidden', t !== 'select');
  $('crop-bar').classList.toggle('hidden', t !== 'crop');
  if (t !== 'crop' && S.crop) { S.crop = null; draw(); }
  if (t === 'pick' && !S.showAreas) { $('show-areas').checked = true; S.showAreas = true; updateOverlay(); draw(); }
  updateSelBar();
}
function updateSelBar() {
  const on = !!S.sel && S.tool !== 'crop';
  $('btn-undo').disabled = !(S.sel || S.piece || S.selHist.length || S.undo.length);
  $('sel-bar').classList.toggle('hidden', !on);
  $('roles-box').classList.toggle('hidden', on);
  if (!on) return;
  const m = S.mini;
  const cur = S.pickedArea ? m.areas[S.pickedArea]?.role : null;
  const editing = !!S.pickedArea;
  $('sel-info').innerHTML = editing ? `Editing part: <b>${esc(cur)}</b>` : 'New selection';
  $('sel-clear').classList.toggle('hidden', editing);
  $('edit-actions').classList.toggle('hidden', !editing);
  $('sel-hint').textContent = editing
    ? 'Change it with Select taps (Exclude taps cuts bits out) or the Add / Erase brushes, then ✓ Save. Or tap another role to move it there.'
    : 'Each tap adds a piece. Tick "Exclude taps" and tap to cut bits out (shown red). Add / Erase brush the edges; ↶ undoes.';
  $('assign-label').textContent = editing ? 'Or move it to:' : 'Save it as:';
  const cut = S.piece && S.piece.sign < 0;
  $('sel-smaller').textContent = cut ? '− Cut less' : '− Smaller';
  $('sel-larger').textContent = cut ? '+ Cut more' : '+ Larger';
  $('sel-smaller').disabled = !S.piece || S.piece.idx <= 0;
  $('sel-larger').disabled = !S.piece || S.piece.idx >= pieceLen() - 1;
  const box = $('assign-roles'); box.innerHTML = '';
  m.roles.forEach(r => {
    if (editing && r === cur) return;
    const b = document.createElement('button'); b.className = 'chip';
    const p = m.paint[r];
    b.innerHTML = `<span class="sw" style="background:${p ? p.hex : 'transparent'}"></span>${esc(r)}`;
    b.onclick = () => assignSel(r);
    box.appendChild(b);
  });
  const nb = document.createElement('button'); nb.className = 'chip'; nb.textContent = '+ New role';
  nb.onclick = () => { const r = addRole(); if (r) assignSel(r); };
  box.appendChild(nb);
}
$('edit-save').onclick = () => { const r = S.mini.areas[S.pickedArea]?.role; if (r) assignSel(r); };
$('edit-cancel').onclick = () => { clearSel(); status('No changes made', 1500); };
$('edit-remove').onclick = removePicked;
const pieceLen = () => S.piece ? (S.piece.sign < 0 ? S.piece.cands.length : S.piece.masks.length) : 0;
$('sel-smaller').onclick = () => { if (S.piece && S.piece.idx > 0) { S.piece.idx--; if (S.piece.sign > 0) S.prefIdx = S.piece.idx; rebuildSel(); } };
$('sel-larger').onclick = () => { if (S.piece && S.piece.idx < pieceLen() - 1) { S.piece.idx++; if (S.piece.sign > 0) S.prefIdx = S.piece.idx; rebuildSel(); } };
$('sel-clear').onclick = clearSel;
$('show-areas').onchange = (e) => { S.showAreas = e.target.checked; updateOverlay(); draw(); };
$('btn-undo').onclick = () => { if (!undoSel()) doUndo(); };
const hold = $('btn-hold');
hold.addEventListener('pointerdown', (e) => { e.preventDefault(); S.hold = true; draw(); });
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) hold.addEventListener(ev, () => { if (S.hold) { S.hold = false; draw(); } });
hold.addEventListener('contextmenu', e => e.preventDefault());

function addRole() {
  const n = (prompt('Name of the new role (e.g. Gems, Tabard, Trim):') || '').trim();
  if (!n) return null;
  if (!S.mini.roles.includes(n)) S.mini.roles.push(n);
  renderRoles(); saveSoon();
  return n;
}
$('btn-add-role').onclick = addRole;

function renderRoles() {
  const m = S.mini, box = $('role-list');
  box.innerHTML = '';
  if (!m) return;
  const counts = {};
  m.areas.forEach(a => { if (a) counts[a.role] = (counts[a.role] || 0) + 1; });
  const order = [...m.roles].sort((a, b) => (counts[b] ? 1 : 0) - (counts[a] ? 1 : 0));
  for (const r of order) {
    const p = m.paint[r], n = counts[r] || 0;
    const el = document.createElement('div');
    el.className = 'role' + (n ? '' : ' unused');
    el.innerHTML = `<span class="sw" style="background:${p ? p.hex : 'repeating-conic-gradient(#555 0 25%,#333 0 50%) 0/10px 10px'}"></span>
      <span class="nm">${esc(r)}<div class="meta">${p ? esc(p.name || p.hex) + (p.metal ? ' · metallic' : '') : 'unpainted'} · ${n ? n + ' part' + (n > 1 ? 's' : '') : 'no parts yet'}</div></span>›`;
    el.onclick = () => openPaintEditor(r);
    box.appendChild(el);
  }
  $('scheme-name').textContent = m.schemeName ? `Scheme: ${m.schemeName}` : '';
}

// ---------- sheets ----------
function openSheet(title, build) {
  $('sheet-title').textContent = title;
  const body = $('sheet-body'); body.innerHTML = '';
  build(body);
  $('sheet').classList.remove('hidden');
}
function closeSheet() { $('sheet').classList.add('hidden'); }
$('sheet-close').onclick = closeSheet;
$('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

function openPaintEditor(role) {
  const m = S.mini;
  openSheet(role, (body) => {
    const cur = () => m.paint[role];
    const top = h(`<div class="row"><span class="sw" id="pe-sw" style="width:44px;height:44px;border-radius:10px"></span>
      <div class="grow"><b id="pe-name"></b><div class="small" id="pe-hex"></div></div>
      <input type="color" id="pe-color" title="Any colour"></div>`);
    body.appendChild(top);
    const sliders = h(`<div></div>`);
    const mk = (key, label, max) => {
      const row = h(`<div class="slider"><span>${label}</span><input type="range" min="0" max="${max}" step="0.05"><output></output></div>`);
      const inp = row.querySelector('input'), out = row.querySelector('output');
      row.sync = () => { const p = cur(); inp.disabled = !p; inp.value = p ? p[key] : 0; out.textContent = p ? Math.round(p[key] * 100) + '%' : ''; };
      inp.oninput = () => { cur()[key] = +inp.value; out.textContent = Math.round(inp.value * 100) + '%'; requestPaint(); saveSoon(); };
      sliders.appendChild(row); return row;
    };
    const sl = [mk('shade', 'Shading', 1.5), mk('wash', 'Wash (recesses)', 1), mk('highlight', 'Edge highlight', 1)];
    const metal = h(`<label class="chk" style="margin:4px 0 8px"><input type="checkbox"> Metallic finish</label>`);
    metal.querySelector('input').onchange = (e) => { if (cur()) { cur().metal = e.target.checked; requestPaint(); saveSoon(); renderRoles(); } };
    sliders.appendChild(metal);
    body.appendChild(sliders);

    const sync = () => {
      const p = cur();
      $('pe-sw').style.background = p ? p.hex : 'repeating-conic-gradient(#555 0 25%,#333 0 50%) 0/10px 10px';
      $('pe-name').textContent = p ? (p.name || 'Custom colour') : 'Unpainted';
      $('pe-hex').textContent = p ? p.hex : 'shows the bare photo';
      $('pe-color').value = p ? p.hex : '#888888';
      sl.forEach(s => s.sync());
      metal.querySelector('input').checked = !!(p && p.metal);
      body.querySelectorAll('.swatch').forEach(s => s.classList.toggle('on', !!p && s.dataset.hex === p.hex && s.title === p.name));
      renderRoles();
    };
    const setPaint = (pp) => {
      const old = cur();
      m.paint[role] = old ? { ...old, name: pp.name, hex: pp.hex, metal: !!pp.metal } : specFromPaint(pp);
      sync(); requestPaint(); saveSoon();
    };
    $('pe-color').oninput = (e) => setPaint({ name: '', hex: e.target.value, metal: cur()?.metal });

    const ranges = {};
    S.paints.forEach(p => (ranges[p.range || 'My paints'] ||= []).push(p));
    for (const [rg, list] of Object.entries(ranges)) {
      body.appendChild(h(`<div class="sec">${esc(rg)}</div>`));
      const grid = h(`<div class="swatches"></div>`);
      list.forEach(p => {
        const b = h(`<button class="swatch" title="${esc(p.name)}" data-hex="${p.hex}" style="background:${p.hex}${p.metal ? ';background-image:linear-gradient(135deg,rgba(255,255,255,.45),transparent 45%,rgba(0,0,0,.3))' : ''}"><span>${esc(p.name)}</span></button>`);
        b.onclick = () => setPaint(p);
        grid.appendChild(b);
      });
      body.appendChild(grid);
    }
    const acts = h(`<div class="row" style="margin-top:14px">
      <button id="pe-save">Save colour to my paints</button><button id="pe-none">Unpainted</button>
      <span class="grow"></span><button id="pe-ren">Rename</button><button id="pe-del" class="danger">Delete role</button></div>`);
    body.appendChild(acts);
    $('pe-save').onclick = async () => {
      const p = cur(); if (!p) return;
      const name = (prompt('Paint name:', p.name || '') || '').trim(); if (!name) return;
      const np = { id: DB.uid(), name, hex: p.hex, metal: !!p.metal, range: 'My paints' };
      await DB.put('paints', np); S.paints.push(np); p.name = name; openPaintEditor(role);
    };
    $('pe-none').onclick = () => { delete m.paint[role]; sync(); requestPaint(); saveSoon(); };
    $('pe-ren').onclick = () => {
      const n = (prompt('Rename role:', role) || '').trim();
      if (!n || n === role || m.roles.includes(n)) return;
      m.roles[m.roles.indexOf(role)] = n;
      m.areas.forEach(a => { if (a && a.role === role) a.role = n; });
      if (m.paint[role]) { m.paint[n] = m.paint[role]; delete m.paint[role]; }
      partsChanged(); openPaintEditor(n);
    };
    $('pe-del').onclick = () => {
      const used = m.areas.some(a => a && a.role === role);
      if (used && !confirm(`Delete "${role}"? Its parts go back to unpainted.`)) return;
      pushUndo();
      m.roles = m.roles.filter(r => r !== role); delete m.paint[role];
      m.areas.forEach((a, i) => { if (a && a.role === role) m.areas[i] = null; });
      for (let i = 0; i < m.labels.length; i++) if (!m.areas[m.labels[i]]) m.labels[i] = 0;
      compactAreas(); partsChanged(); closeSheet();
    };
    sync();
  });
}

// ---------- schemes ----------
const schemeDots = (roles) => `<span class="dots">${Object.values(roles).slice(0, 10).map(p => `<i style="background:${p.hex}"></i>`).join('')}</span>`;
function applyScheme(mini, sc) {
  mini.paint = clone(sc.roles);
  for (const r of Object.keys(sc.roles)) if (!mini.roles.includes(r)) mini.roles.push(r);
  mini.schemeId = sc.id; mini.schemeName = sc.name;
}
function openSchemes() {
  openSheet('Colour schemes', async (body) => {
    const m = S.mini;
    if (m) {
      const row = h(`<div class="row"><button id="sc-new" class="primary">Save current as new scheme</button></div>`);
      if (m.schemeId && S.schemes.find(s => s.id === m.schemeId)) {
        const up = h(`<button>Update "${esc(m.schemeName)}"</button>`);
        up.onclick = async () => { const sc = S.schemes.find(s => s.id === m.schemeId); sc.roles = clone(m.paint); sc.updated = Date.now(); await DB.put('schemes', sc); status('Scheme updated', 1500); openSchemes(); };
        row.appendChild(up);
      }
      body.appendChild(row);
      row.querySelector('#sc-new').onclick = async () => {
        const name = (prompt('Scheme name:', m.schemeName ? m.schemeName + ' 2' : 'My scheme') || '').trim(); if (!name) return;
        const sc = { id: DB.uid(), name, roles: clone(m.paint), updated: Date.now() };
        await DB.put('schemes', sc); S.schemes.push(sc);
        m.schemeId = sc.id; m.schemeName = name; saveSoon(); renderRoles(); openSchemes();
      };
    }
    body.appendChild(h(`<div class="sec">Saved schemes</div>`));
    const list = h(`<div class="list"></div>`);
    if (!S.schemes.length) list.appendChild(h(`<div class="small">None yet. Paint a miniature, then save its colours here to reuse them on others.</div>`));
    [...S.schemes].sort((a, b) => b.updated - a.updated).forEach(sc => {
      const it = h(`<div class="item${m && m.schemeId === sc.id ? ' cur' : ''}"><div class="grow"><b>${esc(sc.name)}</b>${schemeDots(sc.roles)}
        <div class="small">${Object.keys(sc.roles).map(esc).join(', ')}</div></div></div>`);
      const btns = h(`<div class="row" style="flex-direction:column;align-items:stretch"></div>`);
      const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; btns.appendChild(b); };
      if (m) add('Apply', () => { pushUndo(); applyScheme(m, sc); partsChanged(); closeSheet(); status(`Applied "${sc.name}"`, 1500); }, 'primary');
      add('Apply to all minis', async () => {
        if (!confirm(`Apply "${sc.name}" to every saved miniature?`)) return;
        for (const mm of await DB.all('minis')) { applyScheme(mm, sc); mm.updated = Date.now(); await DB.put('minis', mm); }
        if (m) { applyScheme(m, sc); partsChanged(); }
        status('Applied to all miniatures', 2000); closeSheet();
      });
      add('⋯', () => schemeMenu(sc));
      it.appendChild(btns); list.appendChild(it);
    });
    body.appendChild(list);
    const io = h(`<div class="row" style="margin-top:12px"><button id="sc-import">Import scheme file</button></div>`);
    io.querySelector('#sc-import').onclick = () => $('file-json').click();
    body.appendChild(io);
  });
}
function schemeMenu(sc) {
  openSheet(sc.name, (body) => {
    const menu = h(`<div class="menu"></div>`);
    const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; menu.appendChild(b); };
    add('Rename', async () => { const n = (prompt('Scheme name:', sc.name) || '').trim(); if (!n) return; sc.name = n; await DB.put('schemes', sc); openSchemes(); });
    add('Duplicate', async () => { const c = { ...clone(sc), id: DB.uid(), name: sc.name + ' (copy)', updated: Date.now() }; await DB.put('schemes', c); S.schemes.push(c); openSchemes(); });
    add('Share link (copies to clipboard)', async () => {
      const url = location.origin + location.pathname + '#scheme=' + b64url(JSON.stringify({ name: sc.name, roles: sc.roles }));
      try { await navigator.clipboard.writeText(url); status('Link copied', 1800); } catch (e) { prompt('Copy this link:', url); }
    });
    add('Export file', () => download(sc.name.replace(/[^\w -]+/g, '') + '.scheme.json', new Blob([JSON.stringify({ type: 'mini-painter-scheme', name: sc.name, roles: sc.roles }, null, 1)], { type: 'application/json' })));
    add('Delete', async () => { if (!confirm(`Delete scheme "${sc.name}"?`)) return; await DB.del('schemes', sc.id); S.schemes = S.schemes.filter(s => s.id !== sc.id); openSchemes(); }, 'danger');
    add('← Back', openSchemes);
    body.appendChild(menu);
  });
}
async function importScheme(obj) {
  if (!obj || typeof obj.roles !== 'object') throw new Error('not a scheme');
  const roles = {};
  for (const [k, v] of Object.entries(obj.roles)) {
    if (!v || !/^#[0-9a-f]{6}$/i.test(v.hex)) continue;
    roles[String(k).slice(0, 40)] = { name: String(v.name || '').slice(0, 40), hex: v.hex, metal: !!v.metal,
      wash: +v.wash || 0, highlight: +v.highlight || 0, shade: v.shade == null ? 1 : +v.shade };
  }
  const sc = { id: DB.uid(), name: String(obj.name || 'Imported scheme').slice(0, 60), roles, updated: Date.now() };
  await DB.put('schemes', sc); S.schemes.push(sc);
  return sc;
}
$('btn-schemes').onclick = openSchemes;

// ---------- miniatures library ----------
function openLibrary() {
  openSheet('Miniatures', async (body) => {
    const imp = h(`<div class="row"><button class="primary">Import photo</button></div>`);
    imp.firstElementChild.onclick = () => $('file-photo').click();
    body.appendChild(imp);
    const list = h(`<div class="list" style="margin-top:10px"></div>`);
    const minis = (await DB.all('minis')).sort((a, b) => b.updated - a.updated);
    if (!minis.length) list.appendChild(h(`<div class="small">No miniatures yet.</div>`));
    minis.forEach(mm => {
      const it = h(`<div class="item${S.mini && S.mini.id === mm.id ? ' cur' : ''}"><img src="${mm.thumb}"><div class="grow"><b>${esc(mm.name)}</b>${schemeDots(mm.paint)}
        <div class="small">${mm.schemeName ? esc(mm.schemeName) : ''}</div></div></div>`);
      const btns = h(`<div class="row" style="flex-direction:column;align-items:stretch"></div>`);
      const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; btns.appendChild(b); };
      add('Open', async () => { closeSheet(); await saveNow(); openMini(mm.id); }, 'primary');
      add('Rename', async () => { const n = (prompt('Name:', mm.name) || '').trim(); if (!n) return; mm.name = n; if (S.mini && S.mini.id === mm.id) { S.mini.name = n; $('mini-name').textContent = n; } await DB.put('minis', S.mini && S.mini.id === mm.id ? S.mini : mm); openLibrary(); });
      add('Delete', async () => { if (!confirm(`Delete "${mm.name}"?`)) return; await DB.del('minis', mm.id); if (S.mini && S.mini.id === mm.id) { S.mini = null; S.orig = null; showEmpty(true); } openLibrary(); }, 'danger');
      it.appendChild(btns); list.appendChild(it);
    });
    body.appendChild(list);
  });
}
$('btn-library').onclick = openLibrary;

// ---------- menu ----------
$('btn-menu').onclick = () => openSheet('More', (body) => {
  const menu = h(`<div class="menu"></div>`);
  const add = (label, fn) => { const b = h(`<button>${label}</button>`); b.onclick = () => { fn(); }; menu.appendChild(b); };
  add('Import photo', () => { closeSheet(); $('file-photo').click(); });
  if (S.mini) add('Save painted image (PNG)', () => { S.outCv.toBlob(b => download((S.mini.name || 'mini') + '.png', b)); closeSheet(); });
  add('Fit to screen', () => { fitView(); closeSheet(); });
  add(`AI select engine: ${aiEngine() === 'gpu' ? 'Graphics chip (experimental)' : 'CPU (reliable)'} – change`, () => {
    localStorage.setItem('mp-engine', aiEngine() === 'gpu' ? 'cpu' : 'gpu');
    closeSheet();
    status(`Switched to ${aiEngine() === 'gpu' ? 'graphics chip (experimental)' : 'CPU'}`, 2000);
    clearSel(); if (S.orig) embedCurrent();
  });
  add('Paints', openPaints);
  add('Back up everything (file)', backup);
  add('Restore from back-up file', () => { closeSheet(); $('file-json').click(); });
  add('About, licence & credits', openAbout);
  add('How to use', () => openSheet('How to use', (b) => b.appendChild(h(`<div class="small" style="font-size:14px;color:var(--text)">
    <p><b>1. Import</b> a photo. Plain grey or white undercoated minis on a dark background work best. Crop it with ⛶ Crop.</p>
    <p><b>2. Select</b> a part by tapping it. Tap more spots to grow the selection, tick "Exclude taps" and tap to cut bits out, or use − Smaller / + Larger. Fix edges with the Add / Erase brushes (pinch to zoom in).</p>
    <p><b>3. Give it a role</b> (Armour, Cloth, Skin…). Every part with the same role gets the same paint.</p>
    <p><b>4. Paint</b>: tap a role to choose its colour, shading, wash, edge highlight and metallic finish. Hold ◐ Original to compare.</p>
    <p><b>5. Schemes</b> save the role colours so you can apply them to other miniatures, or all of them at once, and share them as a link or file.</p>
    <p>✎ Edit: tap a finished part to reshape it (Select taps, Add / Erase), then ✓ Save, or move it to another role. Erase with nothing selected edits the part under your finger.</p>
    <p class="small">Version ${VERSION}. The AI select model (~14 MB) downloads the first time; after that the app works offline.</p></div>`))));
  body.appendChild(menu);
  body.appendChild(h(`<div class="small" style="margin-top:10px;text-align:center">Mini Painter v${VERSION}</div>`));
});

function openAbout() {
  openSheet('About', (body) => body.appendChild(h(`<div style="font-size:14px">
    <p><b>Mini Painter v${VERSION}</b></p>
    <p>Copyright © 2026 sirspoon. All rights reserved. See <a href="LICENSE" target="_blank" style="color:var(--acc)">LICENSE</a>.</p>
    <p class="small">Built with open-source software, used under their licences:</p>
    <ul class="small">
      <li>Transformers.js (Hugging Face) – Apache License 2.0</li>
      <li>ONNX Runtime Web (Microsoft) – MIT License</li>
      <li>SlimSAM model (Xenova/slimsam-77-uniform), derived from Segment Anything (Meta) – Apache License 2.0</li>
    </ul>
    <p class="small">Full notices: <a href="THIRD_PARTY_NOTICES.md" target="_blank" style="color:var(--acc)">THIRD_PARTY_NOTICES.md</a>.
    Paint names in the starter list are generic descriptions, not product names.</p></div>`)));
}

function openPaints() {
  openSheet('Paints', (body) => {
    body.appendChild(h(`<div class="small">Add your own paints with a name and colour, then pick them when painting a role.</div>`));
    const form = h(`<div class="row" style="margin:8px 0"><input type="text" id="np-name" placeholder="Paint name" style="flex:1;width:auto">
      <input type="color" id="np-hex" value="#a5161c"><label class="chk"><input type="checkbox" id="np-metal"> Metal</label>
      <input type="text" id="np-range" placeholder="Range" style="width:100px" value="My paints"><button id="np-add" class="primary">Add</button></div>`);
    body.appendChild(form);
    $('np-add').onclick = async () => {
      const name = $('np-name').value.trim(); if (!name) return;
      const p = { id: DB.uid(), name, hex: $('np-hex').value, metal: $('np-metal').checked, range: $('np-range').value.trim() || 'My paints' };
      await DB.put('paints', p); S.paints.push(p); openPaints();
    };
    const list = h(`<div class="list"></div>`);
    S.paints.filter(p => p.range !== 'Starter').forEach(p => {
      const it = h(`<div class="item"><span class="sw" style="width:30px;height:30px;border-radius:6px;background:${p.hex}"></span><div class="grow"><b>${esc(p.name)}</b><div class="small">${esc(p.range)} · ${p.hex}${p.metal ? ' · metal' : ''}</div></div><button class="danger">Delete</button></div>`);
      it.querySelector('button').onclick = async () => { await DB.del('paints', p.id); S.paints = S.paints.filter(x => x !== p); openPaints(); };
      list.appendChild(it);
    });
    body.appendChild(list);
    body.appendChild(h(`<div class="small" style="margin-top:8px">Plus ${STARTER_PAINTS.length} starter paints.</div>`));
  });
}

async function backup() {
  const minis = await DB.all('minis');
  const toUrl = (b) => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
  const out = { type: 'mini-painter-backup', version: 1, schemes: S.schemes, paints: S.paints.filter(p => p.range !== 'Starter'), minis: [] };
  for (const m of minis) out.minis.push({ ...m, photo: await toUrl(m.photo), labels: await toUrl(new Blob([m.labels])) });
  download('mini-painter-backup.json', new Blob([JSON.stringify(out)], { type: 'application/json' }));
}
async function restore(obj) {
  for (const sc of obj.schemes || []) { await DB.put('schemes', sc); }
  for (const p of obj.paints || []) { await DB.put('paints', p); }
  for (const m of obj.minis || []) {
    const photo = await (await fetch(m.photo)).blob();
    const labels = new Uint8Array(await (await fetch(m.labels)).arrayBuffer());
    await DB.put('minis', { ...m, photo, labels });
  }
  await loadLibraries();
}

$('file-json').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (obj.type === 'mini-painter-backup') { await restore(obj); status('Back-up restored', 2000); openLibrary(); }
    else { const sc = await importScheme(obj); status(`Imported "${sc.name}"`, 2000); openSchemes(); }
  } catch (err) { alert('Could not read that file: ' + err.message); }
};

// ---------- importing & opening minis ----------
$('btn-import-empty').onclick = () => $('file-photo').click();
$('file-photo').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  closeSheet();
  try { await importPhoto(f, f.name.replace(/\.[^.]+$/, '')); } catch (err) { alert('Could not open that image: ' + err.message); }
};
export async function importPhoto(blob, name) {
  await saveNow();
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), hh = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  c.getContext('2d').drawImage(bmp, 0, 0, w, hh);
  const photo = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  const paint = {};
  // Start from the last-used scheme's colours if there is one, otherwise defaults.
  const last = S.mini ? S.mini.paint : null;
  for (const r of DEFAULT_ROLES) { const p = paintByName(DEFAULT_PAINT[r]); if (p) paint[r] = specFromPaint(p); }
  const mini = {
    id: DB.uid(), name: name || 'Miniature', w, h: hh, photo, labels: new Uint8Array(w * hh), areas: [null],
    roles: last ? [...new Set([...S.mini.roles])] : [...DEFAULT_ROLES], paint: last ? clone(last) : paint,
    schemeId: S.mini?.schemeId || null, schemeName: S.mini?.schemeName || null, thumb: '', updated: Date.now(),
  };
  mini.thumb = thumbOf(c);
  await DB.put('minis', mini);
  await openMini(mini.id);
  if (S.orig) status('Tip: use ⛶ Crop to trim the photo, then tap a part to select it', 4000);
}
function thumbOf(c) {
  const t = document.createElement('canvas'), k = 112 / Math.max(c.width, c.height);
  t.width = Math.round(c.width * k); t.height = Math.round(c.height * k);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.8);
}
async function openMini(id) {
  const m = await DB.get('minis', id); if (!m) return;
  S.mini = m; S.undo = []; $('btn-undo').disabled = true;
  localStorage.setItem('mp-last', id);
  $('mini-name').textContent = m.name;
  const bmp = await createImageBitmap(m.photo);
  setImage(bmp);
  showEmpty(false);
  clearSel(); setTool('select');
  renderRoles(); fitView(); requestPaint();
  embedCurrent();
}
function setImage(src) {
  const w = src.width, hh = src.height;
  for (const c of [S.origCv, S.outCv, S.ovCv]) { c.width = w; c.height = hh; }
  const ctx = S.origCv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  S.orig = ctx.getImageData(0, 0, w, hh);
  S.out = new ImageData(w, hh);
  S.prep = prepare(S.orig);
  S.refsDirty = true;
}
function showEmpty(on) { $('empty').classList.toggle('hidden', !on); if (on) { $('mini-name').textContent = 'Mini Painter'; renderRoles(); draw(); } }

// crop
$('crop-cancel').onclick = () => setTool('select');
$('crop-apply').onclick = async () => {
  const c = S.crop; if (!c) return;
  S.sam.embedded = false; S.sam.token++;
  const x = Math.max(0, Math.round(Math.min(c.x0, c.x1))), y = Math.max(0, Math.round(Math.min(c.y0, c.y1)));
  const x2 = Math.min(S.orig.width, Math.round(Math.max(c.x0, c.x1))), y2 = Math.min(S.orig.height, Math.round(Math.max(c.y0, c.y1)));
  const w = x2 - x, hh = y2 - y;
  if (w < 20 || hh < 20) { status('Drag a bigger box', 1500); return; }
  const m = S.mini;
  const cc = document.createElement('canvas'); cc.width = w; cc.height = hh;
  cc.getContext('2d').drawImage(S.origCv, x, y, w, hh, 0, 0, w, hh);
  const labels = new Uint8Array(w * hh);
  for (let yy = 0; yy < hh; yy++) labels.set(m.labels.subarray((y + yy) * S.orig.width + x, (y + yy) * S.orig.width + x + w), yy * w);
  m.labels = labels; m.w = w; m.h = hh;
  m.photo = await new Promise(r => cc.toBlob(r, 'image/jpeg', 0.92));
  m.thumb = thumbOf(cc);
  S.crop = null; S.undo = []; $('btn-undo').disabled = true;
  setImage(cc); clearSel(); setTool('select'); fitView(); compactAreas(); partsChanged(); embedCurrent();
};

// ---------- saving ----------
let saveT = null;
function saveSoon() { clearTimeout(saveT); saveT = setTimeout(saveNow, 700); }
async function saveNow() {
  clearTimeout(saveT);
  if (!S.mini) return;
  S.mini.updated = Date.now();
  await DB.put('minis', S.mini);
}
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

// ---------- start ----------
async function loadLibraries() {
  const mine = await DB.all('paints');
  S.paints = [...STARTER_PAINTS, ...mine];
  S.schemes = await DB.all('schemes');
}
window.addEventListener('resize', () => { if (S.orig) fitView(); else draw(); });
async function importFromHash() {
  if (!location.hash.startsWith('#scheme=')) return;
  try { const sc = await importScheme(JSON.parse(unb64url(location.hash.slice(8)))); status(`Added scheme "${sc.name}". Open Schemes to apply it.`, 4000); }
  catch (e) { status('That scheme link could not be read', 3000); }
  history.replaceState(null, '', location.pathname);
}
async function start() {
  $('ver-empty').textContent = `Version ${VERSION}`;
  $('ver-tag').textContent = `v${VERSION}`;
  status(`Mini Painter v${VERSION}`, 2500);
  await loadLibraries();
  await importFromHash();
  window.addEventListener('hashchange', importFromHash);
  const last = localStorage.getItem('mp-last');
  if (last && await DB.get('minis', last)) await openMini(last);
  else showEmpty(true);
  setTool('select');
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    // When an update replaces an older version that's running, reload once so the new files are used.
    const hadOld = !!navigator.serviceWorker.controller;
    setTimeout(() => sessionStorage.removeItem('mp-reloaded'), 8000);
    navigator.serviceWorker.addEventListener('controllerchange', async () => {
      if (!hadOld || sessionStorage.getItem('mp-reloaded')) return;
      sessionStorage.setItem('mp-reloaded', '1');
      status('Updating to the new version…');
      await saveNow();
      location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  }
}
start();
window.MP = { S, updateOverlay, draw, clearSel, undoSel, startStroke, brushAt, rebuildSel, importPhoto, assignSel, setTool, onTap, openPaintEditor, requestPaint, applyScheme, importScheme };
