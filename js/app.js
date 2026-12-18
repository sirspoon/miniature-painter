import * as DB from './store.js';
import { SYMBOLS, symbolMask, symbolThumb } from './symbols.js';
import { prepare, roleRefs, render, edgeBand, surfaceWarp, hexToLab, autoColours, rgbToLab, labToHex, valueBoxes, cleanMarkings } from './render.js';
import { STARTER_PAINTS, DEFAULT_ROLES } from './paints.js';
import { BRAND_PAINTS } from './paints-tap.js';
import { partFeatures, adjacency, suggest, tidyPlan, FEAT_V } from './namer.js';
import { splitByColour } from './colsplit.js';
import { edgeField, ring } from './edgefx.js';

export const VERSION = '11.3';
const $ = (id) => document.getElementById(id);
const MAX_SIDE = 1400;
const DEFAULT_PAINT = {
  'Armour': 'Royal Blue', 'Metal trim': 'Gold', 'Spikes': 'Silver', 'Cloth': 'Bone', 'Leather': 'Leather Brown',
  'Skin': 'Warm Flesh', 'Hair': 'Scarlet', 'Eyes & gems': 'Emerald', 'Base': 'Dark Brown',
};

// ---------- state ----------
// The picture is painted directly: mini.labels holds, for every pixel, 0 (unpainted) or the role's index + 1.
// Tools: Tap fill (the AI finds the piece you tap and paints it the active colour), Brush and Eraser
// (a tap with the Eraser unpaints the piece you tap). The latest tap can be made smaller or larger afterwards.
const S = {
  paintRange: localStorage.getItem('mp-range') || 'All paints', paintSnap: localStorage.getItem('mp-snap') === '1',
  projects: [], project: null, // (v4.6) all projects, and the open model's
  mini: null,          // saved record: {id,name,w,h,photo,labels,parts?,roles,paint,schemeId,schemeName,thumb,updated}
  orig: null, prep: null, edges: null, out: null, refs: null, refsDirty: true,
  origCv: document.createElement('canvas'), outCv: document.createElement('canvas'), ovCv: document.createElement('canvas'),
  tool: 'fill', active: 0, view: { s: 1, x: 0, y: 0 }, hold: false, outlines: false,
  last: null,          // the latest tap fill / tap erase, for Smaller / Larger: {kind, before, masks|cands, idx, ...}
  taps: [],            // earlier tap fills (their AI piece), used to cut bits out of them with the Eraser
  tapQueue: [], decoding: false, stroke: null, prefShift: 0,
  // Two modes: 'paint' (tools: fill, brush, erase) and 'parts' (ptools: pick, split, join, remove; S.tool is 'none'
  // there, so one finger moves the picture). mini.parts holds a part id per pixel (0 = none).
  mode: 'paint', ptool: 'pick', paintTool: 'fill', partsSeq: 0, joinSel: 0,
  selPart: 0, // Parts mode: the chosen part, which the Brush adds to and the Eraser rubs out of
  crop: null, undo: [], redo: [], paints: [], schemes: [],
  sam: { worker: null, ready: false, failed: false, embedded: false, token: 0, reqId: 0 },
};

// ---------- helpers ----------
const clone = (o) => JSON.parse(JSON.stringify(o));
const paintByName = (n) => S.paints.find(p => p.name === n);
// v7.9: the finish for a Speedpaint (with its three colours): tuned so the app, painting the poster's own sculpt (its photo
// painted with Blinding Light, near white), matches the poster's photos of it painted with each Speedpaint (mean colour
// difference ΔE 13.6 with the swatch cubes' colours and the usual finish → 3.2; tools/posters/README.md). Metallic ones
// need a lower highlight: the metallic finish already adds the glints (local contrast 44.6 v the poster's 42.6).
const CONTRAST_FIN = { shade: 0.8, wash: 0.25, highlight: 0.7 }, contrastFin = (pp) => ({ ...CONTRAST_FIN, highlight: pp.metal ? 0.3 : CONTRAST_FIN.highlight });
const LABS = new WeakMap();
// v7.8: the paint of list nearest to a colour (distance in CIE Lab), with that distance; null for an empty list
function nearestPaint(hex, list) {
  const [l, a, b] = hexToLab(hex); let best = null, bd = 1e9;
  for (const p of list) { let q = LABS.get(p); if (!q || q.hex !== p.hex) LABS.set(p, q = Object.assign(hexToLab(p.hex), { hex: p.hex })); const d = Math.hypot(q[0] - l, q[1] - a, q[2] - b); if (d < bd) { bd = d; best = p; } }
  return best && { p: best, d: bd };
}
function specFromPaint(p) { return { name: p.name, hex: p.hex, metal: !!p.metal, wash: 0.5, highlight: 0.35, shade: 1 }; }
function status(msg, ms) {
  const el = $('status');
  if (!msg) { el.classList.add('hidden'); status.timed = false; return; }
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(status.t); status.timed = !!ms;
  if (ms) status.t = setTimeout(() => el.classList.add('hidden'), ms);
}
// v4.5: the photo and the painted picture side by side (one above the other for a wide photo), labelled
function beforeAfter() {
  const w = S.origCv.width, h = S.origCv.height, wide = w > h * 1.3, g = Math.round(Math.max(w, h) * 0.02);
  const c = document.createElement('canvas'); c.width = wide ? w : w * 2 + g; c.height = wide ? h * 2 + g : h;
  const x = c.getContext('2d'); x.fillStyle = '#15171c'; x.fillRect(0, 0, c.width, c.height);
  const at = [[0, 0], wide ? [0, h + g] : [w + g, 0]];
  x.drawImage(S.origCv, ...at[0]); x.drawImage(S.outCv, ...at[1]);
  const fs = Math.max(12, Math.round(Math.min(w, h) * 0.045)), pad = Math.round(fs * 0.4);
  x.font = `600 ${fs}px system-ui, sans-serif`; x.textBaseline = 'top';
  ['Before', 'After'].forEach((t, k) => { const [ox, oy] = at[k], tw = x.measureText(t).width;
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(ox + pad, oy + pad, tw + pad * 2, fs + pad * 1.4);
    x.fillStyle = '#fff'; x.fillText(t, ox + pad * 2, oy + pad * 1.7); });
  return c;
}
// v5.7: a model's photo and painted picture (canvases), for the project's side-by-side image. The open model as it is;
// another is painted off-screen: its data is swapped into S just for the paint, which is synchronous, so nothing else
// ever sees the swap. It's painted in the project's colours, as it would be when opened.
const SWAP = ['mini', 'orig', 'prep', 'refs', 'refsDirty', 'band', 'bandKey', 'warp', 'blendBX', 'blendRefKey', 'out', 'outCv', 'cleanPrep', 'cleanFor', 'cleanKey', 'partsVer', 'stroke', 'outFor'];
const newCv = (w, hh) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; return c; };
// v7.4: sc: painted in that saved scheme instead (on a copy: the model itself isn't changed)
async function paintedOf(m, p, sc = null) {
  const copy = (src) => { const c = newCv(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; };
  const live = !!(S.mini && S.orig && m.id === S.mini.id);
  if (live && !sc) { paintNow(true); return [copy(S.origCv), copy(S.outCv)]; }
  if (!live) { migrate(m); applyLook(m, p); } else m = S.mini;
  if (sc) { m = { ...m, roles: [...m.roles], paint: clone(m.paint) }; applyScheme(m, sc); }
  let a, orig, prep;
  if (live) { a = copy(S.origCv); orig = S.orig; prep = S.prep; }
  else { const bmp = await createImageBitmap(m.photo), w = bmp.width, hh = bmp.height, g = (a = newCv(w, hh)).getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0); if (!m.labels || m.labels.length !== w * hh) return [a, copy(a)];
    orig = g.getImageData(0, 0, w, hh); prep = prepare(orig); }
  const w = orig.width, hh = orig.height, b = newCv(w, hh), keep = {};
  for (const k of SWAP) keep[k] = S[k];
  try { Object.assign(S, { mini: m, orig, prep, refs: null, refsDirty: true, band: null, bandKey: null, warp: null, out: new ImageData(w, hh), outCv: b,
      cleanPrep: null, cleanFor: null, cleanKey: null, partsVer: -1, stroke: null }); paintNow(true); }
  finally { Object.assign(S, keep); }
  return [a, b];
}
// v7.4: a grid of pictures (rows of canvases), all at one height, as one image: cols[c] tags the first row's pictures
// (top left), rows[r] the first picture of each row (bottom left). (v5.7: photos along the top, painted beneath.)
function sideBySide(grid, cols, rows, showNames = true, same = false) {
  // v8.8 (issue #7): same = every picture in a box of the same size (the widest shape among them), centred in it
  const R = grid.length, A = Math.max(...grid.flat().map(cv => cv.width / cv.height)), ar = grid.map(row => row.map(cv => same ? A : cv.width / cv.height));
  const rowW = (H, g) => Math.max(...ar.map(rr => rr.reduce((s, x) => s + Math.round(H * x), 0) + g * (rr.length + 1)));
  let H = Math.min(1200, Math.max(...grid.flat().map(cv => cv.height)));
  const fits = (H) => { const g = Math.round(H * 0.03), W = rowW(H, g), T = H * R + g * (R + 1); return W <= 12000 && W * T <= 4e7; }; // (for phones)
  while (H > 100 && !fits(H)) H = Math.floor(H * 0.9);
  const g = Math.round(H * 0.03), c = newCv(rowW(H, g), H * R + g * (R + 1));
  const x = c.getContext('2d'); x.fillStyle = '#15171c'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
  const fs = Math.max(12, Math.round(H * 0.04)), pad = Math.round(fs * 0.4);
  x.font = `600 ${fs}px system-ui, sans-serif`; x.textBaseline = 'top';
  const tag = (t, ox, oy, maxW) => { while (t.length > 1 && x.measureText(t).width > maxW - pad * 4) t = t.slice(0, -2) + '…';
    const tw = x.measureText(t).width; x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(ox + pad, oy + pad, tw + pad * 2, fs + pad * 1.4);
    x.fillStyle = '#fff'; x.fillText(t, ox + pad * 2, oy + pad * 1.7); };
  grid.forEach((row, r) => { let ox = g; const oy = g + r * (H + g);
    row.forEach((cv, k) => { const w = Math.round(H * ar[r][k]);
      if (same) { const a = cv.width / cv.height, dw = Math.round(H * a); x.fillStyle = '#0d0e12'; x.fillRect(ox, oy, w, H); x.drawImage(cv, ox + Math.round((w - dw) / 2), oy, dw, H); }
      else x.drawImage(cv, ox, oy, w, H);
      if (showNames && r === 0 && cols[k]) tag(cols[k], ox, oy, w);
      if (showNames && k === 0 && rows[r]) tag(rows[r], ox, oy + H - fs - pad * 3.4, w);
      ox += w + g; }); });
  return c;
}
function download(name, blobOrUrl) {
  const a = document.createElement('a');
  a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const b64url = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
const roleName = (v) => v ? S.mini.roles[v - 1] : 'unpainted';
const snapOn = () => $('snap').checked;
const protectOn = () => $('protect').checked;
const UNPAINTED_BG = 'repeating-conic-gradient(#555 0 25%,#333 0 50%) 0/10px 10px';

// ---------- AI select (worker) ----------
// AI 3D shape (v3.9, experimental): the depth map comes from depth-worker.js, once per photo (kept in mini.depth);
// mini.shape 'ai' makes patterns and transfers follow it instead of the parts' outlines.
function depthWorker() {
  if (S.depthW) return S.depthW;
  const w = S.depthW = new Worker(new URL('./depth-worker.js', import.meta.url), { type: 'module' }), files = {};
  w.onmessage = (ev) => { const m = ev.data;
    if (m.type === 'progress') { files[m.file] = [m.loaded, m.total]; let a = 0, b = 0; for (const k in files) { a += files[k][0]; b += files[k][1]; }
      status(m.cached ? 'Loading the AI 3D model (already on this device)…' : `Downloading the AI 3D model ${Math.round(100 * a / b)}% (first time only, ~27 MB)`); }
    else if (m.type === 'working') status('Working out the 3D shape… (a few seconds)');
    else if (m.type === 'depth' || m.type === 'error') { const q = S.depthWant; S.depthWant = null;
      if (!q || q.token !== m.token) return;
      if (m.type === 'error') { status('The AI 3D shape failed: ' + m.message, 4000); return; }
      q.mini.depth = { w: m.w, h: m.h, data: new Uint16Array(m.data) }; saveSoon();
      if (q.mini === S.mini) { S.warp = null; requestPaint(); status(`3D shape ready (${(m.ms / 1000).toFixed(1)}s): patterns and transfers follow it`, 3000); refreshShapeRows(); } }
  };
  return w;
}
function wantDepth() {
  const m = S.mini; if (!m || m.depth || (S.depthWant && S.depthWant.mini === m)) return;
  S.depthTok = (S.depthTok || 0) + 1; S.depthWant = { mini: m, token: S.depthTok };
  const data = S.orig.data.slice().buffer;
  depthWorker().postMessage({ data, w: S.orig.width, h: S.orig.height, token: S.depthTok }, [data]);
}
// "Shape: Outline | 🧠 AI 3D" (in the Pattern tab and in Transfers)
function shapeRow() {
  const m = S.mini, row = h(`<div class="row shape-row small"><span>Shape from</span><div class="chips"><button class="chip" data-s="outline" title="Guess the shape from each part's outline (as if rounded)">Outline</button><button class="chip" data-s="ai" title="Let an AI work out the 3D shape from the photo (experimental; downloads ~27 MB the first time)">🧠 AI 3D <small>beta</small></button></div></div>`);
  row.querySelectorAll('.chip').forEach(b => b.onclick = () => { m.shape = b.dataset.s; S.warp = null; requestPaint(); saveSoon(); refreshShapeRows(); if (m.shape === 'ai') wantDepth(); });
  row.sync = () => row.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', (m.shape || 'outline') === b.dataset.s));
  row.sync(); return row;
}
function refreshShapeRows() { document.querySelectorAll('.shape-row').forEach(r => r.sync && r.sync()); }
// v4.1: once a model has downloaded, ask the browser to keep this app's storage (models, photos) even when the
// phone is short of space (Chrome decides by itself, no question asked; an installed app is normally allowed)
function keepStorage() { if (S.askedPersist || !navigator.storage?.persist) return; S.askedPersist = true;
  navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {}); }
function samWorker() {
  if (S.sam.worker) return S.sam.worker;
  const w = new Worker(new URL('./sam-worker.js', import.meta.url), { type: 'module' });
  const files = {};
  w.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'progress') {
      files[m.file] = [m.loaded, m.total];
      let a = 0, b = 0; for (const k in files) { a += files[k][0]; b += files[k][1]; }
      status(m.cached ? 'Loading the AI select model (already on this device)…' : `Downloading AI select model ${Math.round(100 * a / b)}% (first time only)`);
      if (!m.cached && a >= b) keepStorage();
    } else if (m.type === 'ready') {
      S.sam.ready = true; status('Analysing photo…');
    } else if (m.type === 'embedded') {
      if (m.token !== S.sam.token) return;
      S.sam.embedded = true;
      status(`Ready (analysed in ${(m.ms / 1000).toFixed(1)}s, ${m.engine === 'gpu' ? 'graphics chip' : 'CPU'})`, 4000);
      runQueue();
    } else if (m.type === 'partsProgress') {
      if (m.token === S.sam.token && S.tapQueue[0]?.id === m.id) status(m.pass === 2 ? 'Finding parts… now looking for any it missed' : `Finding parts… ${Math.round(100 * m.done / m.total)}%`);
    } else if (m.type === 'parts') {
      if (m.token !== S.sam.token) return;
      S.decoding = false;
      if (S.tapQueue[0]?.kind === 'parts' && S.tapQueue[0].id === m.id) { const q = S.tapQueue.shift(); if (q.split) onSplit(m, q.split); else onParts(m); }
      runQueue();
    } else if (m.type === 'tidied') {
      if (m.token !== S.sam.token || m.id !== S.tidyId) return;
      S.tidying = false; $('btn-tidy').disabled = false;
      if (!S.mini.parts || S.partsVer !== S.tidyVer) { if (S.tidyFound) foundParts(S.tidyFound); else status('The parts changed meanwhile: press ✨ Tidy edges again.', 2500); return; }
      if (S.tidyFound) { S.mini.parts = new Uint8Array(m.parts); tidyParts(); foundParts(S.tidyFound); return; }
      pushUndo(); S.mini.parts = new Uint8Array(m.parts); tidyParts();
      partsChanged(); status(`Edges tidied (${m.moved} px moved). ↶ undoes it.`, 2500);
      console.log(`tidy: ${m.moved} px, ${Math.round(m.ms)} ms`);
    } else if (m.type === 'partEmb') {
      const r = S.embReq; if (r && r.id === m.id) { S.embReq = null; r.done(m.token === S.sam.token ? m.emb : null); }
    } else if (m.type === 'note') {
      status(m.message, 3000);
    } else if (m.type === 'mask') {
      if (m.id !== S.sam.reqId || m.token !== S.sam.token) return;
      onMasks(m.data, m.scores, m.n, m.info);
    } else if (m.type === 'error') {
      console.error('SAM:', m.message);
      if (m.token != null && m.token !== S.sam.token) return; // from a photo no longer open
      if (S.embReq) { const r = S.embReq; S.embReq = null; r.done(null); return; }
      if (S.tidying) { S.tidying = false; updatePartsCount(); if (S.tidyFound) { foundParts(S.tidyFound); return; } }
      S.decoding = false; S.tapQueue = [];
      if (!S.sam.embedded) { S.sam.failed = true; status('AI select unavailable (it needs internet the first time). Use the Brush instead.', 6000); }
      else status('That tap failed: ' + m.message, 4000);
    }
  };
  w.onerror = (e) => { console.error(e); S.sam.failed = true; status('AI select could not start. Use the Brush instead.', 6000); };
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
    if (S.sam.failed) { S.tapQueue = []; status('AI select unavailable. Use the Brush instead.', 4000); }
    else status('Still analysing the photo, one moment…');
    return;
  }
  const t = S.tapQueue[0];
  if (t.kind === 'parts') {
    t.started = true; S.decoding = true;
    const opts = t.split ? { minScore: 0.6, minStab: 0.6, coverFrac: 0.01 } : { figure: true };
    samWorker().postMessage({ type: 'parts', id: t.id, token: S.sam.token, points: partPoints(t.split), opts, snap: false });
    status(t.split ? 'Looking for smaller parts in that part…' : 'Finding parts… (you can carry on; taps wait until it is done)');
    return;
  }
  if (t.kind === 'more' && S.last !== t.target) { S.tapQueue.shift(); updateLastBar(); runQueue(); return; } // outdated
  t.started = true;
  let points = t.pts ? t.pts.map(q => ({ x: q.x, y: q.y, label: 1 })) : [{ x: t.x, y: t.y, label: 1 }]; // a scribble: points along it
  if (t.scribPlain) points = points.concat(t.fence); // a scribble's second question: fenced in
  if (t.stage === 'refined') points = [...t.rel.map(q => ({ x: q.x, y: q.y, label: 1 })), { x: t.x, y: t.y, label: 0 }];
  if (t.kind === 'more') for (let a = 0; a < 8; a++) // a ring of "not here" points fences the AI in: a smaller piece
    points.push({ x: t.x + t.r / S.orig.width * Math.cos(a * Math.PI / 4), y: t.y + t.r / S.orig.height * Math.sin(a * Math.PI / 4), label: 0 });
  S.decoding = true; S.sam.reqId++;
  samWorker().postMessage({ type: 'decode', id: S.sam.reqId, token: S.sam.token, points, snap: snapOn() });
}
function onMasks(data, scores, n, info) {
  S.decoding = false;
  const t = S.tapQueue[0];
  const w = S.orig.width, h = S.orig.height, sz = w * h;
  if (!t || data.length !== n * sz) { S.tapQueue.shift(); runQueue(); return; } // from a different image size
  let masks = [];
  for (let k = 0; k < n; k++) masks.push({ m: data.slice(k * sz, (k + 1) * sz), score: scores[k], level: info ? info[k].level : 0.5 });
  const pIdx = Math.floor(t.y * h) * w + Math.floor(t.x * w);
  for (const x of masks) { despeckle(x.m, w, h); if (t.samples) keepTouched(x.m, w, h, t.samples); else if (t.stage !== 'refined') localise(x.m, w, h, pIdx); x.c = count1(x.m); }
  if (t.kind === 'more') { S.tapQueue.shift(); addSizes(t.target, masks.filter(x => x.c >= 15 && x.m[pIdx])); runQueue(); return; }
  if (t.samples && t.fence && t.fence.length && !t.scribPlain) { t.scribPlain = masks; runQueue(); return; } // now the fenced question
  if (t.scribPlain) masks = scribbleSizes(t.scribPlain.concat(masks), t, w, h);
  masks = gradeSizes(masks.filter(x => x.c > 0), pIdx, t.stage !== 'refined' && !t.samples); // smallest first

  if (t.kind === 'erase') {
    if (t.stage !== 'refined') {
      finishLast();
      // Tap erase, step 1: the pieces at the tap. Then, if earlier tap fills of this colour cover the spot, ask the
      // AI again with those taps as "yes" and this spot as "no": that usually gives the part without the unwanted bit.
      t.plain = masks;
      const under = S.mini.labels[pIdx];
      t.rel = S.taps.filter(q => q.value === under && q.masks[q.idx].m[pIdx]);
      if (t.rel.length) { t.stage = 'refined'; runQueue(); return; }
      t.refined = [];
    } else t.refined = masks;
    S.tapQueue.shift();
    finishErase(t, pIdx);
    runQueue();
    return;
  }

  S.tapQueue.shift();
  if (!masks.length) { status('Nothing found there, try another spot', 2000); runQueue(); return; }
  // SAM's three masks are roughly sub-part / part / whole figure, and its most confident one is often the whole
  // figure. For painting we want the part, so take the middle one unless SAM rates it poorly.
  const origs = masks.filter(x => x.level === 0.5);
  const partIdx = addGuessedPart(masks, pIdx); // tapping a guessed part: that part is the size chosen
  let bo = 0; origs.forEach((x, i) => { if (x.score > origs[bo].score) bo = i; });
  if (origs.length === 3) bo = origs[1].score >= 0.5 ? 1 : (origs[0].score >= origs[2].score - 0.1 ? 0 : 2);
  const defIdx = Math.max(0, masks.indexOf(origs[bo]));
  // after Smaller/Larger, later taps keep that many steps from SAM's choice
  let best = Math.max(0, Math.min(masks.length - 1, defIdx + (S.prefShift || 0)));
  // Zoomed in on a detail: you're aiming at what's on screen, so step down while the piece is mostly off-screen.
  let shrunk = false;
  if (partIdx >= 0) best = partIdx;
  else if (t.samples) best = scribbleSize(masks, t.samples, t.reachA);
  else while (best > 0 && offFrac(masks[best].m) > 0.33) { best--; shrunk = true; }
  finishLast();
  let before = pushUndo();
  if (t.layer === 'parts') { if (!S.mini.parts) S.mini.parts = new Uint8Array(before.length); before = S.mini.parts.slice(); }
  const under = before[pIdx], value = t.value;
  S.last = { kind: 'fill', layer: t.layer, before, masks, idx: best, defIdx: partIdx >= 0 || t.samples ? best : defIdx, part: partIdx >= 0 || !!t.samples, value, under, protect: t.layer === 'parts' ? false : protectOn(), x: t.x, y: t.y, scribble: !!t.samples, noSmaller: !!t.samples };
  applyLast();
  if (!t.samples) queueMoreSizes(S.last, origs);
  if (t.layer === 'parts') { S.selPart = value; status((t.samples ? (masks[best].clip ? 'New part, kept to your scribble (+ Larger for the AI\'s whole piece).' : 'New part from your scribble.') : 'New part.') + ' − Smaller / + Larger to adjust.' + (S.last.offscreen ? OFFSCREEN : ''), 2200); runQueue(); return; }
  const what = roleName(value);
  status((under && under !== value ? `${what}: painted over ${roleName(under)}.` : `Painted ${what}. − Smaller / + Larger to adjust.`)
    + (shrunk ? ' Zoomed in, so it took the piece on screen (+ Larger for more).' : '') + (S.last.offscreen ? OFFSCREEN : ''), S.last.offscreen || shrunk ? 4000 : 2200);
  runQueue();
}
// More sizes for a tap, found in the background after it's painted: the AI is asked again with a ring of "not here"
// points around the tap, at radii below SAM's smallest piece (smaller pieces) and between its smallest and middle
// pieces (in-between sizes). Pieces that are new (not within 15% of a size already offered) join − Smaller / + Larger.
function queueMoreSizes(t, origs) {
  if (!origs.length) return;
  const half = bboxHalf;
  const rS = half(origs[0].m), rM = origs.length > 1 ? half(origs[1].m) : rS * 2;
  const radii = [rS * 0.55, rS * 0.3];
  if (rM > rS * 1.6) radii.push(Math.sqrt(rS * rM));
  t.pending = 0;
  for (const r of radii) if (r >= 3) { S.tapQueue.push({ kind: 'more', target: t, x: t.x, y: t.y, r }); t.pending++; }
  updateLastBar();
}
// Half the size of a mask's bounding box, in pixels.
function bboxHalf(m) {
  const w = S.orig.width; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let i = 0; i < m.length; i++) if (m[i]) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return Math.max(0, Math.max(x1 - x0, y1 - y0) / 2);
}
// − Smaller at the smallest size: ask for a piece about half that size.
function askSmaller(t) {
  if (t.noSmaller || t.wantSmaller) return;
  const r = bboxHalf(t.masks[0].m) * 0.5;
  if (r < 3 || t.masks[0].c < 30) { t.noSmaller = true; status('That is the smallest piece here. Use the Brush or Eraser for finer detail.', 3000); updateLastBar(); return; }
  t.wantSmaller = t.masks[0]; t.askR = r; t.pending = (t.pending || 0) + 1;
  S.tapQueue.push({ kind: 'more', target: t, x: t.x, y: t.y, r });
  status('Looking for a smaller piece…', 2000);
  updateLastBar(); runQueue();
}
function addSizes(t, found) {
  if (S.last !== t) return;
  t.pending = Math.max(0, (t.pending || 1) - 1);
  const cur = t.masks[t.idx], def = t.masks[t.defIdx];
  // keep the sizes nested: a new piece is trimmed to the smallest of SAM's own pieces that is bigger than it, so
  // − Smaller never paints somewhere the bigger size didn't
  const sams = t.masks.filter(y => y.level === 0.5).sort((a, b) => a.c - b.c);
  for (const x of found) {
    const outer = sams.find(y => y.c > x.c);
    if (outer) { let c = 0; for (let i = 0; i < x.m.length; i++) if (x.m[i] && !outer.m[i]) x.m[i] = 0; else if (x.m[i]) c++; x.c = c; }
    if (x.c >= 15 && !t.masks.some(y => Math.abs(y.c - x.c) < 0.15 * Math.max(y.c, x.c))) { x.level = 0.4; t.masks.push(x); }
  }
  t.masks.sort((a, b) => a.c - b.c);
  t.idx = t.masks.indexOf(cur); t.defIdx = t.masks.indexOf(def);
  if (t.wantSmaller) {
    const was = t.wantSmaller;
    if (t.masks[0] !== was) { t.wantSmaller = null; t.idx = 0; t.touched = true; if (!t.part) S.prefShift = t.idx - t.defIdx; applyLast(); return; }
    if (t.askR >= 6) { // nothing new: try once more with a tighter ring
      t.askR /= 2; t.pending++; S.tapQueue.push({ kind: 'more', target: t, x: t.x, y: t.y, r: t.askR }); updateLastBar(); return;
    }
    t.wantSmaller = null;
    t.noSmaller = true; status('That is the smallest piece the AI finds here. Use the Brush or Eraser for finer detail.', 3000);
  }
  // untouched since the tap, and later taps should keep a size from before: pick it again from the fuller list
  if (!t.touched && S.prefShift && !t.part) {
    const i = Math.max(0, Math.min(t.masks.length - 1, t.defIdx + S.prefShift));
    if (i !== t.idx) { t.idx = i; applyLast(); return; }
  }
  updateLastBar();
}
// ---------- Scribble ----------
// In Parts mode, a drag with ✦ Pick is a scribble along something: up to 10 points along it go to the AI as "this",
// and the smallest of its pieces covering most of the scribble is chosen (− Smaller / + Larger as usual).
function finishScribble(path) {
  const w = S.orig.width, h = S.orig.height, samples = [];
  for (let k = 1; k < path.length; k++) { // the path every ~2 px, as pixel indices
    const [ax, ay] = path[k - 1], [bx, by] = path[k], d = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.ceil(d / 2));
    for (let j = 0; j < m; j++) { const x = Math.floor(ax + (bx - ax) * j / m), y = Math.floor(ay + (by - ay) * j / m); if (x >= 0 && y >= 0 && x < w && y < h) samples.push(y * w + x); }
  }
  if (samples.length < 3) return;
  const id = newPartId(); if (!id) { status('Too many parts: join or remove some first.', 2500); return; }
  const N = Math.min(10, samples.length), pts = [];
  for (let k = 0; k < N; k++) { const i = samples[Math.round(k * (samples.length - 1) / Math.max(1, N - 1))]; pts.push({ x: (i % w + 0.5) / w, y: (Math.floor(i / w) + 0.5) / h }); }
  // How far the scribble reaches: about a fingertip (14 screen px) either side of the line, in photo pixels. A second
  // question to the AI puts "not here" points just beyond that, all round the scribble, for pieces that stay inside it.
  const R = Math.max(3, 14 / S.view.s), D = R + Math.max(3, 12 / S.view.s), negs = [];
  const xy = samples.map(i => [i % w, Math.floor(i / w)]), step = Math.max(1, Math.round(R / 2));
  const far = (x, y) => { for (let k = 0; k < xy.length; k += step) if (Math.hypot(xy[k][0] - x, xy[k][1] - y) < 0.9 * D) return false; return x >= 0 && y >= 0 && x < w && y < h; };
  const sp = Math.max(1, Math.round(D / 2)); // a sample every ~D along the line: the points either side of it
  for (let k = 0; k < xy.length; k += sp) {
    const a = xy[Math.max(0, k - sp)], b = xy[Math.min(xy.length - 1, k + sp)], [x, y] = xy[k];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    for (const sg of [1, -1]) { const nx = x - dy * D * sg, ny = y + dx * D * sg; if (far(nx, ny)) negs.push([nx, ny]); }
    if (k === 0 || k + sp >= xy.length) for (const [ex, ey] of k === 0 ? [[x - dx * D, y - dy * D]] : [[x + dx * D, y + dy * D]]) if (far(ex, ey)) negs.push([ex, ey]);
  }
  const ends = xy[xy.length - 1], [lx, ly] = ends, a2 = xy[Math.max(0, xy.length - 1 - sp)];
  { let dx = lx - a2[0], dy = ly - a2[1]; const l = Math.hypot(dx, dy) || 1; if (far(lx + dx / l * D, ly + dy / l * D)) negs.push([lx + dx / l * D, ly + dy / l * D]); }
  const NN = Math.min(16, negs.length), fence = [];
  for (let k = 0; k < NN; k++) { const [x, y] = negs[Math.round(k * (negs.length - 1) / Math.max(1, NN - 1))]; fence.push({ x: (x + 0.5) / w, y: (y + 0.5) / h, label: 0 }); }
  S.tapQueue = S.tapQueue.filter(q => q.kind !== 'more' || q.started);
  S.tapQueue.push({ kind: 'fill', layer: 'parts', x: pts[0].x, y: pts[0].y, pts, samples, R, fence, value: id });
  runQueue();
}
// keep only the pieces of a mask that the scribble touches
function keepTouched(M, w, h, samples) {
  const comps = components(M, w, h); if (comps.length < 2) return;
  const lab = new Int32Array(M.length).fill(-1); comps.forEach((c, k) => { for (const i of c) lab[i] = k; });
  const hit = new Uint8Array(comps.length); for (const i of samples) if (lab[i] >= 0) hit[lab[i]] = 1;
  comps.forEach((c, k) => { if (!hit[k]) for (const i of c) M[i] = 0; });
}
// The size first shown for a scribble: the smallest of the AI's pieces that covers most of it (85%) and isn't much
// bigger than what was scribbled over (3x the area within a fingertip of the line); if none is, the smallest piece
// cut to the scribble's reach that covers most of it (zoomed in on a thin trim, the AI's pieces are often far too big).
function scribbleSize(masks, samples, reachA) {
  const cover = (k) => { let c = 0; for (const i of samples) c += masks[k].m[i]; return c / samples.length; };
  let first = -1, bi = -1, bc = -1;
  for (let k = 0; k < masks.length; k++) { if (masks[k].clip) continue;
    const f = cover(k);
    if (f >= 0.85) { if (first < 0) first = k; if (!reachA || masks[k].c <= 3 * reachA) return k; }
    else if (f > bc) { bc = f; bi = k; } }
  let cut = -1, cf = -1;
  for (let k = 0; k < masks.length; k++) { if (!masks[k].clip) continue;
    const f = cover(k); if (f >= 0.85) { cut = k; break; } if (f > cf) { cf = f; cut = k; } }
  if (cut >= 0 && (first >= 0 || cf >= 0.5)) return cut;
  return first >= 0 ? first : Math.max(0, bi);
}
// a scribble's sizes: the AI's pieces (asked plainly, and fenced in) and, smallest, those pieces cut to the scribble's
// reach (a fingertip either side of the line), so even a big piece can be brought down to what was scribbled over
function stamp(samples, w, h, r) {
  const M = new Uint8Array(w * h), r2 = r * r, R = Math.ceil(r), step = Math.max(1, Math.round(r / 3));
  for (let k = 0; k < samples.length; k += step) { const cx = samples[k] % w, cy = Math.floor(samples[k] / w);
    for (let y = Math.max(0, cy - R); y <= Math.min(h - 1, cy + R); y++) for (let x = Math.max(0, cx - R); x <= Math.min(w - 1, cx + R); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r2) M[y * w + x] = 1; }
  return M;
}
function scribbleSizes(masks, t, w, h) {
  const reach = stamp(t.samples, w, h, t.R); t.reachA = count1(reach);
  masks = masks.filter(x => x.c > 0);
  const extra = [];
  for (const x of masks) { const m = new Uint8Array(x.m.length); let c = 0; for (let i = 0; i < m.length; i++) if (x.m[i] && reach[i]) { m[i] = 1; c++; }
    if (c >= 15 && c < 0.85 * x.c) extra.push({ m, c, score: x.score, level: 0.4, clip: true }); }
  const wand = colourWand(t.samples, stamp(t.samples, w, h, 2 * t.R), w, h);
  if (wand) extra.push(wand);
  return masks.concat(extra);
}
// The colour under the scribble, spread out to 2 fingertips from the line through pixels of about the same colour
// (a trim scribbled along stops where the chainmail next to it starts).
function colourWand(samples, zone, w, h) {
  const D = S.orig.data, n = samples.length;
  let r = 0, g = 0, b = 0; for (const i of samples) { r += D[i * 4]; g += D[i * 4 + 1]; b += D[i * 4 + 2]; } r /= n; g /= n; b /= n;
  const dist = (i) => Math.hypot(D[i * 4] - r, D[i * 4 + 1] - g, D[i * 4 + 2] - b);
  const ds = samples.map(dist).sort((a, b) => a - b), thr = Math.max(20, Math.min(60, 1.8 * ds[Math.floor(n * 0.8)]));
  const m = new Uint8Array(w * h), st = []; let c = 0;
  for (const i of samples) if (!m[i] && dist(i) <= thr) { m[i] = 1; c++; st.push(i); }
  while (st.length) { const i = st.pop(), x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < m.length && !m[j] && zone[j] && dist(j) <= thr) { m[j] = 1; c++; st.push(j); } }
  if (c < 15) return null;
  despeckle(m, w, h);
  return { m, c: count1(m), score: 0.8, level: 0.4, clip: true, wand: true };
}
// The sizes offered for a tap, smallest first: SAM's three pieces, any extra pieces the worker sends and, smallest of
// all, the patch between the sculpt's lines at the tap inside SAM's smallest piece (more sizes come from queueMoreSizes).
// Near-duplicate sizes (within 15%) are dropped, keeping SAM's own.
function gradeSizes(masks, p, patch) {
  const out = masks.filter(x => x.level === 0.5).sort((a, b) => a.c - b.c);
  for (const x of masks.filter(x => x.level !== 0.5).sort((a, b) => a.c - b.c))
    if (x.c >= 15 && !out.some(y => Math.abs(y.c - x.c) < 0.15 * Math.max(y.c, x.c))) out.push(x);
  const small = out.find(x => x.level === 0.5); // SAM's own smallest piece
  if (patch && S.edges && small) {
    const m = crevicePatch(small.m, p), c = m ? count1(m) : 0;
    if (c >= 15 && c < small.c * 0.85 && !out.some(y => Math.abs(y.c - c) < 0.15 * Math.max(y.c, c))) out.push({ m, c, score: small.score, level: 1 });
  }
  return out.sort((a, b) => a.c - b.c);
}
// The region inside mask M around pixel p not crossing the crevice map, plus the line pixels along its edge.
function crevicePatch(M, p) {
  const w = S.orig.width, h = S.orig.height, E = S.edges, n = M.length;
  if (!M[p] || E[p]) { // start from the nearest open pixel of M within a few pixels
    const px = p % w, py = (p / w) | 0; let best = -1, bd = 1e9;
    for (let y = Math.max(0, py - 8); y <= Math.min(h - 1, py + 8); y++) for (let x = Math.max(0, px - 8); x <= Math.min(w - 1, px + 8); x++) {
      const i = y * w + x, d = (x - px) ** 2 + (y - py) ** 2; if (M[i] && !E[i] && d < bd) { bd = d; best = i; }
    }
    if (best < 0) return null; p = best;
  }
  const R = new Uint8Array(n), stack = new Int32Array(n); let top = 0;
  R[p] = 1; stack[top++] = p;
  while (top) {
    const i = stack[--top], x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < n && !R[j] && M[j] && !E[j]) { R[j] = 1; stack[top++] = j; }
  }
  for (let d = 0; d < 2; d++) { // take in the line pixels next to it (inside M), two deep
    const add = [];
    for (let i = 0; i < n; i++) if (!R[i] && M[i] && E[i]) {
      const x = i % w;
      if ((x > 0 && R[i - 1]) || (x < w - 1 && R[i + 1]) || (i >= w && R[i - w]) || (i + w < n && R[i + w])) add.push(i);
    }
    for (const i of add) R[i] = 1;
  }
  return R;
}
// Tap erase: choices from "removes least" to "removes most"; each is a mask of pixels to unpaint.
function finishErase(t, pIdx) {
  const L = S.mini.labels, sz = L.length, under = L[pIdx];
  if (!under) { status('Nothing painted there to remove', 2000); return; }
  const C = new Uint8Array(sz);
  for (const q of t.rel) { const m = q.masks[q.idx].m; for (let i = 0; i < sz; i++) if (m[i]) C[i] = 1; }
  const cands = [];
  const add = (cut, score, refined, plainIdx) => {
    const clear = new Uint8Array(sz); let c = 0;
    for (let i = 0; i < sz; i++) if (L[i] === under && cut(i)) clear[i] = 1;
    localise(clear, S.orig.width, S.orig.height, pIdx); c = count1(clear);
    if (c && !cands.some(x => Math.abs(x.c - c) < 20)) cands.push({ clear, c, score, refined, plainIdx });
  };
  for (const r of t.refined) if (!r.m[pIdx]) add(i => C[i] && !r.m[i], r.score, true, -1); // keep only what the AI now says
  t.plain.forEach((m, k) => add(i => m.m[i], m.score, false, k));                        // remove the piece at the tap
  if (!cands.length) { status('Could not find a piece there; drag the Eraser instead', 2500); return; }
  cands.sort((a, b) => a.c - b.c);
  let idx = -1, bestScore = -1;
  cands.forEach((x, i) => { if (x.refined && x.score > bestScore) { bestScore = x.score; idx = i; } });
  if (idx < 0) { // SAM's middle-sized piece at the tap
    const origs = t.plain.filter(x => x.level === 0.5), mid = t.plain.indexOf(origs[Math.min(1, origs.length - 1)]);
    idx = cands.findIndex(x => x.plainIdx === mid); if (idx < 0) idx = 0;
  }
  finishLast();
  const before = pushUndo();
  S.last = { kind: 'erase', before, cands, idx, under };
  applyLast();
  status(`Removed ${roleName(under)} there. − Less / + More to adjust.` + (S.last.offscreen ? OFFSCREEN : ''), S.last.offscreen ? 4000 : 2200);
}
// Re-apply the latest tap (after Smaller / Larger) on top of the picture as it was before the tap.
function applyLast() {
  const t = S.last; if (!t) return;
  const L = t.layer === 'parts' ? S.mini.parts : S.mini.labels, B = t.before, sz = L.length, w = S.orig.width, h = S.orig.height;
  L.set(B);
  const changed = new Uint8Array(sz);
  if (t.kind === 'fill') {
    const m = t.masks[t.idx].m, v = t.value, u = t.under;
    // "Keep other colours": fill only unpainted pixels and the colour you tapped on (so a tap replaces what's under
    // your finger but doesn't spill over neighbouring colours).
    for (let i = 0; i < sz; i++) if (m[i] && B[i] !== v && (!t.protect || !B[i] || B[i] === u)) { L[i] = v; changed[i] = 1; }
    for (const comp of strayBits(changed, w, h)) for (const i of comp) { L[i] = B[i]; changed[i] = 0; }
    // what's left after skipping other colours may have split: keep the bit at the tap and what's next to it
    const keep = changed.slice();
    if (!t.scribble) localise(keep, w, h, Math.floor(t.y * h) * w + Math.floor(t.x * w));
    for (let i = 0; i < sz; i++) if (changed[i] && !keep[i]) { L[i] = B[i]; changed[i] = 0; }
  } else {
    const c = t.cands[t.idx].clear;
    for (let i = 0; i < sz; i++) if (c[i]) { L[i] = 0; changed[i] = 1; }
  }
  t.changed = changed;
  t.offscreen = offscreen(changed);
  partsChanged();
}
// The share of a mask's pixels outside the picture area on screen (0 when the whole picture is visible).
function offFrac(M) {
  const v = S.view, w = S.orig.width, h = S.orig.height;
  const vx0 = -v.x / v.s, vy0 = -v.y / v.s, vx1 = (cv.clientWidth - v.x) / v.s, vy1 = (cv.clientHeight - v.y) / v.s;
  if (vx0 <= 0 && vy0 <= 0 && vx1 >= w && vy1 >= h) return 0;
  let n = 0, out = 0;
  for (let y = 0; y < h; y++) {
    const inY = y >= vy0 && y < vy1, row = y * w;
    for (let x = 0; x < w; x++) if (M[row + x]) { n++; if (!inY || x < vx0 || x >= vx1) out++; }
  }
  return n ? out / n : 0;
}
// Does the mask reach outside the part of the picture on screen? (Then a zoomed-in tap may have painted out of sight.)
function offscreen(M) {
  const v = S.view, w = S.orig.width, h = S.orig.height;
  const vx0 = Math.max(0, -v.x / v.s), vy0 = Math.max(0, -v.y / v.s);
  const vx1 = Math.min(w, (cv.clientWidth - v.x) / v.s), vy1 = Math.min(h, (cv.clientHeight - v.y) / v.s);
  if (vx0 <= 0 && vy0 <= 0 && vx1 >= w && vy1 >= h) return false;
  for (let y = 0; y < h; y++) {
    const inY = y >= vy0 && y < vy1, row = y * w;
    for (let x = 0; x < w; x++) if (M[row + x] && (!inY || x < vx0 || x >= vx1)) return true;
  }
  return false;
}
const OFFSCREEN = ' Some of it is off-screen: zoom out to check.';
const count1 = (M) => { let c = 0; for (let i = 0; i < M.length; i++) c += M[i]; return c; };
// Keep only the piece at the tap (pixel p) and pieces within a small gap of it: the AI's outline sometimes includes a
// separate region far away (an arm, a bit of sash). A part split by a strap or a crevice stays whole.
function localise(M, w, h, p) {
  if (S.noLocalise) return; // tests only
  const comps = components(M, w, h);
  if (comps.length < 2) return;
  const px = p % w, py = (p / w) | 0, own = new Int32Array(M.length).fill(-1);
  comps.forEach((c, k) => { for (const i of c) own[i] = k; });
  let main = own[p];
  if (main < 0) { // tap just outside the mask: the nearest piece
    let bd = Infinity;
    comps.forEach((c, k) => { for (const i of c) { const d = (i % w - px) ** 2 + ((i / w | 0) - py) ** 2; if (d < bd) { bd = d; main = k; } } });
  }
  const gap = Math.max(4, Math.round(0.012 * Math.max(w, h)));
  const keep = new Uint8Array(comps.length); keep[main] = 1;
  // grow the kept set: a piece within `gap` pixels (chamfer distance) of a kept piece is kept too
  for (let round = 0; round < 4; round++) {
    const D = new Float32Array(M.length).fill(1e9);
    for (let i = 0; i < M.length; i++) if (own[i] >= 0 && keep[own[i]]) D[i] = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; let d = D[i];
      if (x > 0) d = Math.min(d, D[i - 1] + 1);
      if (y > 0) { d = Math.min(d, D[i - w] + 1); if (x > 0) d = Math.min(d, D[i - w - 1] + 1.414); if (x < w - 1) d = Math.min(d, D[i - w + 1] + 1.414); }
      D[i] = d;
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x; let d = D[i];
      if (x < w - 1) d = Math.min(d, D[i + 1] + 1);
      if (y < h - 1) { d = Math.min(d, D[i + w] + 1); if (x < w - 1) d = Math.min(d, D[i + w + 1] + 1.414); if (x > 0) d = Math.min(d, D[i + w - 1] + 1.414); }
      D[i] = d;
    }
    let grew = false;
    comps.forEach((c, k) => { if (!keep[k] && c.some(i => D[i] <= gap)) { keep[k] = 1; grew = true; } });
    if (!grew) break;
  }
  comps.forEach((c, k) => { if (!keep[k]) for (const i of c) M[i] = 0; });
}
// The latest tap is final once something else happens: keep only its chosen piece for later tap erases.
function finishLast() {
  const t = S.last; if (!t) return;
  if (t.kind === 'fill' && t.layer !== 'parts') {
    t.masks = [t.masks[t.idx]]; t.idx = 0; t.before = null; t.changed = null; t.undoLen = S.undo.length;
    S.taps.push(t); if (S.taps.length > 24) S.taps.shift();
  }
  S.last = null;
  updateLastBar(); updateOverlay(); draw();
}
function stepLast(d) {
  const t = S.last; if (!t) return;
  const n = t.kind === 'fill' ? t.masks.length : t.cands.length;
  const i = t.idx + d;
  if (i < 0 && t.kind === 'fill') { askSmaller(t); return; }
  if (i < 0 || i >= n) return;
  t.idx = i; t.touched = true; if (t.kind === 'fill' && !t.part) S.prefShift = i - t.defIdx;
  applyLast();
  if (t.offscreen) status(OFFSCREEN.trim(), 3000);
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
// Stray bits of a mask: islands under 5% of it (and under 0.03% of the photo). The largest island always stays.
function strayBits(M, w, h) {
  const seen = new Uint8Array(M.length), stack = new Int32Array(M.length), comps = [];
  let total = 0;
  for (let s0 = 0; s0 < M.length; s0++) {
    if (seen[s0] || !M[s0]) continue;
    const comp = []; let top = 0; stack[top++] = s0; seen[s0] = 1;
    while (top) {
      const i = stack[--top]; comp.push(i);
      const x = i % w, y = (i / w) | 0;
      if (x > 0 && !seen[i - 1] && M[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < w - 1 && !seen[i + 1] && M[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && !seen[i - w] && M[i - w]) { seen[i - w] = 1; stack[top++] = i - w; }
      if (y < h - 1 && !seen[i + w] && M[i + w]) { seen[i + w] = 1; stack[top++] = i + w; }
    }
    comps.push(comp); total += comp.length;
  }
  if (comps.length < 2) return [];
  const limit = Math.min(total * 0.05, M.length * 0.0003);
  const biggest = comps.reduce((a, b) => (b.length > a.length ? b : a));
  return comps.filter(c => c !== biggest && c.length <= limit);
}

// ---------- edges (for the snapping brush) ----------
// Crevices and outlines: pixels clearly darker than their surroundings (prep.D = lightness minus its local mean).
// Only strong, long lines count (the darkest ~3% of the figure's pixels, short fragments dropped): with more, textured
// areas were boxed in and strokes did almost nothing on a phone (v0.8).
function computeEdges(prep, frac = 0.03, minComp = Math.max(15, Math.round(prep.L.length * 6e-5))) {
  const { L, D } = prep, n = L.length, hist = new Uint32Array(400);
  let cnt = 0;
  for (let i = 0; i < n; i++) if (L[i] > 18) { const v = Math.max(0, Math.min(399, (-D[i] * 10) | 0)); hist[v]++; cnt++; }
  let thr = 2.5, c = 0;
  if (cnt) for (let k = 399; k >= 0; k--) { c += hist[k]; if (c >= cnt * frac) { thr = Math.max(1, k / 10); break; } }
  const E0 = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (-D[i] > thr) E0[i] = 1;
  // drop short fragments (texture, small details): only long lines stop the brush
  if (minComp) for (const comp of components(E0, prep.w, prep.h, true)) if (comp.length < minComp) for (const i of comp) E0[i] = 0;
  // thicken by a pixel so small gaps in the lines close and strokes can't slip through diagonally
  const w = prep.w, h = prep.h, E = E0.slice();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!E0[i] && (E0[i - 1] || E0[i + 1] || E0[i - w] || E0[i + w] || E0[i - w - 1] || E0[i - w + 1] || E0[i + w - 1] || E0[i + w + 1])) E[i] = 1;
  }
  return E;
}

// 8-connected components of a mask (lists of pixel indices)
function components(M, w, h) {
  const seen = new Uint8Array(M.length), out = [], stack = [];
  for (let s0 = 0; s0 < M.length; s0++) {
    if (!M[s0] || seen[s0]) continue;
    const comp = []; stack.push(s0); seen[s0] = 1;
    while (stack.length) {
      const i = stack.pop(); comp.push(i);
      const x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx; if (M[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    out.push(comp);
  }
  return out;
}

// ---------- brush / eraser ----------
// In Parts mode strokes work on the parts map: the Brush extends the part the stroke starts on (or makes a new part
// when it starts on no part); the Eraser rubs parts out.
function startStroke(ix, iy, erase) {
  finishLast();
  const layer = S.mode === 'parts' ? 'parts' : 'labels';
  let before = pushUndo();
  if (layer === 'parts') { if (!S.mini.parts) S.mini.parts = new Uint8Array(before.length); before = S.mini.parts.slice(); }
  const L = strokeLayer(layer), w = S.orig.width;
  let start = L[Math.floor(iy) * w + Math.floor(ix)] || 0, value = erase ? 0 : S.active + 1, protect = protectOn(), only = 0;
  if (layer === 'parts') {
    // the chosen part (if none: the part under the finger, or for the Brush a new part). The Brush fills areas in no
    // part and takes over the part the stroke starts on (so a new part can be carved out of an old one), but no other
    // part; the Eraser only rubs out the chosen part
    if (!S.selPart || (erase && !partSize(S.selPart))) S.selPart = start || (erase ? 0 : newPartId());
    if (!S.selPart) { dropUndo(); status(erase ? 'Tap a part to choose it first.' : 'Too many parts: join or remove some first.', 2500); return; }
    if (erase) only = S.selPart; else { value = S.selPart; protect = true; }
    updateSelRow();
  }
  // The Eraser rubs out exactly what's under it: snapped, it barely removed anything in detailed areas.
  // (Neither tick box applies to it; ↶ undoes a slip.)
  S.stroke = { erase, layer, value, start, only, protect, snap: !erase && snapOn() && !!S.edges,
    T: new Uint8Array(L.length), before, first: true, n: 0 };
  dab(ix, iy);
}
// Parts Eraser with "Give to the part next to it": what was rubbed out goes to the part next to it (other than the
// part it came from), spreading in from the edges of the rubbed-out area; bits touching no other part stay in none.
function giveToNeighbours(st) {
  const P = S.mini.parts, B = st.before, w = S.orig.width, n = P.length;
  const gone = (i) => B[i] && !P[i] && st.T[i];
  let q = [];
  for (let i = 0; i < n; i++) if (gone(i)) {
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < n && P[j] && !gone(j) && P[j] !== B[i]) { q.push(i, P[j]); break; }
  }
  while (q.length) { // breadth first, a ring at a time
    const nq = [];
    for (let k = 0; k < q.length; k += 2) {
      const i = q[k], id = q[k + 1]; if (P[i]) continue;
      P[i] = id;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < n && !P[j] && gone(j) && B[j] !== id) nq.push(j, id);
    }
    q = nq;
  }
}
// After a parts stroke: stray islands of a part (any piece but its biggest, under ~0.02% of the photo) join what's
// around them, and small holes inside one part are filled with it, so edits don't leave lace behind. Kept (v3.7):
// islands of the part just drawn or rubbed out (keepId, all but 1-3 pixel crumbs: the owner's armour spikes, one part
// in several small pieces, vanished as they were drawn), any island at least a quarter the size of its part's biggest,
// and holes the Eraser just made (touched: the stroke's pixels).
function tidyParts(keepId = 0, touched = null) {
  const P = S.mini.parts; if (!P) return;
  const w = S.orig.width, n = P.length, minPx = Math.max(30, Math.round(n * 0.0002));
  const comp = new Int32Array(n).fill(-1), comps = [], stack = [], nb = (i) => { const x = i % w; return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]; };
  for (let s0 = 0; s0 < n; s0++) {
    if (comp[s0] >= 0) continue;
    const id = P[s0], k = comps.length, px = [s0]; comp[s0] = k; stack.push(s0);
    while (stack.length) { const i = stack.pop(); for (const j of nb(i)) if (j >= 0 && j < n && comp[j] < 0 && P[j] === id) { comp[j] = k; stack.push(j); px.push(j); } }
    comps.push({ id, px });
  }
  const biggest = new Map();
  comps.forEach((c, k) => { const b = biggest.get(c.id); if (b == null || comps[b].px.length < c.px.length) biggest.set(c.id, k); });
  comps.forEach((c, k) => {
    if (c.px.length >= minPx || (c.id && biggest.get(c.id) === k)) return;
    if (c.id && (c.id === keepId ? c.px.length >= 4 : c.px.length * 4 >= comps[biggest.get(c.id)].px.length)) return;
    const cnt = new Map(); let edge = false;
    for (const i of c.px) { const x = i % w; if (x === 0 || x === w - 1 || i < w || i >= n - w) edge = true;
      for (const j of nb(i)) if (j >= 0 && j < n && comp[j] !== k) cnt.set(P[j], (cnt.get(P[j]) || 0) + 1); }
    if (!c.id && (edge || cnt.size !== 1 || cnt.has(0))) return; // a gap that isn't a hole inside one part
    if (!c.id && touched && c.px.some(i => touched[i])) return; // a hole rubbed out on purpose
    let best = 0, bc = -1; for (const [v, m] of cnt) if (m > bc) { bc = m; best = v; }
    for (const i of c.px) { P[i] = best; comp[i] = -2; }
  });
}
const chosenPartSize = () => S.mode === 'parts' && S.mini && S.ptool !== 'join' ? partSize(S.selPart) : 0; // (Join has its own)
const partSize = (id) => { const P = S.mini.parts; let c = 0; if (P && id) for (let i = 0; i < P.length; i++) if (P[i] === id) c++; return c; };
// The row showing the chosen part (Brush / Eraser in Parts mode).
function updateSelRow() {
  const t = S.ptool, c0 = chosenPartSize();
  // v10.1 (owner): ✨ Find parts reads ✨ Find subparts while a part is chosen (it then looks inside that part only)
  const fb = $('btn-parts'); fb.textContent = c0 ? '✨ Find subparts' : '✨ Find parts';
  fb.title = c0 ? 'Let the AI break the chosen part into smaller parts (✕ beside the chosen part to find all the parts instead)' : 'Let the AI find all the parts (takes a little while)';
  const on = S.mode === 'parts' && (t === 'brush' || t === 'erase' || t === 'split' || (t === 'none' && !!S.mini?.parts) || !!c0);
  $('sel-row').classList.toggle('hidden', !on);
  if (!on) return;
  const id = S.selPart, c = c0, col = id ? PART_COLS[id % PART_COLS.length] : null;
  const nm = partName(id) ? '<b>' + esc(partName(id)) + '</b>' : 'this part', px = ` <span class="small">(${c} px)</span>`;
  $('sel-sw').style.background = col ? `rgb(${col.join(',')})` : UNPAINTED_BG;
  $('sel-name').innerHTML = t === 'split' ? (c ? `Draw a line across ${nm} to cut it` : 'Tap the part to split') // v9.8
    : t === 'none' || t === 'pick' || t === 'name' ? (c ? `Chosen: ${nm}${px}` : 'Tap a part to choose it')
    : !id ? 'No part chosen: tap a part' : c ? `Editing ${nm}${px}` : 'Editing a new part: draw it with the Brush';
  $('sel-del').disabled = !c;
  $('sel-new').classList.toggle('hidden', t === 'split' || t === 'pick' || t === 'name');
  $('sel-x').classList.toggle('hidden', !c);
}
const strokeLayer = (layer) => layer === 'parts' ? S.mini.parts : S.mini.labels;
// Can the stroke change this pixel? With "Keep other colours" the brush paints unpainted pixels, its own colour and
// the colour it started on. The eraser removes everything under it: limited to the colour it started on, a stroke
// begun on a speck of another colour seemed to do nothing (v0.9).
function strokeMay(st, v) {
  if (st.erase || !st.protect) return true;
  if (!v || v === st.value || v === st.start || v === st.next) return true;
  // v7.1: a Parts Brush stroke started inside the chosen part takes over the first other part it goes into, as if it
  // had started there (before, it could only fill areas in no part, so starting inside did nothing after ✨ Find parts)
  if (st.layer === 'parts' && st.start === st.value && !st.next) { st.next = v; return true; }
  return false;
}
function dab(ix, iy) {
  const st = S.stroke; if (!st) return;
  const L = strokeLayer(st.layer), { width: w, height: h } = S.orig, T = st.T, E = S.edges;
  const r = Math.max(1, +$('brush-size').value / S.view.s / 2), r2 = r * r;
  const x0 = Math.max(0, Math.floor(ix - r)), x1 = Math.min(w - 1, Math.ceil(ix + r));
  const y0 = Math.max(0, Math.floor(iy - r)), y1 = Math.min(h - 1, Math.ceil(iy + r));
  if (x0 > x1 || y0 > y1) return;
  const inC = (x, y) => (x - ix) ** 2 + (y - iy) ** 2 <= r2;
  const set = (i) => { if (T[i]) return; T[i] = 1; if ((!st.only || L[i] === st.only) && strokeMay(st, L[i]) && L[i] !== st.value) { L[i] = st.value; st.n++; } };
  if (!st.snap) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inC(x, y)) set(y * w + x);
    return;
  }
  // Snapping: grow from what this stroke already covers (or the dab's centre) inside the brush circle, without
  // crossing crevice lines, so the stroke stays on the part it started on. Line pixels next to it get painted too.
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, seen = new Uint8Array(bw * bh), stack = [];
  const push = (x, y) => { const k = (y - y0) * bw + (x - x0); if (!seen[k]) { seen[k] = 1; stack.push(x, y); } };
  const grow = () => {
    const region = [], lines = [];
    while (stack.length) {
      const y = stack.pop(), x = stack.pop(), i = y * w + x;
      region.push(i);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < x0 || nx > x1 || ny < y0 || ny > y1 || !inC(nx, ny)) continue;
        const j = ny * w + nx;
        if (E[j]) { if (!T[j]) lines.push(j); continue; }   // paint into the line, but don't cross it
        push(nx, ny);
      }
    }
    return { region, lines };
  };
  let area = 0, part = null;
  if (st.first) {
    // First dab: the patches between lines under the brush. Take the one under the centre if it's a fair size,
    // otherwise the biggest (a stroke started right on a crevice or a small detail picks the part around it).
    st.first = false;
    let best = -1, bd = 1e9;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!inC(x, y)) continue; area++;
      const d = (x - ix) ** 2 + (y - iy) ** 2; if (!E[y * w + x] && d < bd) { bd = d; best = y * w + x; }
    }
    let centre = null, biggest = null;
    if (best >= 0) { push(best % w, (best / w) | 0); centre = biggest = grow(); }
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!inC(x, y) || E[y * w + x] || seen[(y - y0) * bw + (x - x0)]) continue;
      push(x, y); const c = grow(); if (!biggest || c.region.length > biggest.region.length) biggest = c;
    }
    part = centre && centre.region.length >= area * 0.15 ? centre : biggest;
    // inside fine texture everything is boxed in (hair strands, chainmail): brush normally for this stroke
    if (!part || part.region.length < area * 0.08) { st.snap = false; dab(ix, iy); return; }
  } else {
    // Later dabs grow only from what the stroke already covers, so it stays on the part it started on.
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (T[i] && !E[i] && inC(x, y)) push(x, y); }
    if (!stack.length) { st.blocked = (st.blocked || 0) + 1; return; } // held at a line
    part = grow();
  }
  const { region, lines } = part;
  // Paint up to 3 pixels into the lines the stroke touched (never out the other side), so crevices don't stay bare.
  for (let d = 0, cur = lines; d < 3 && cur.length; d++) {
    const nxt = [];
    for (const j of cur) {
      if (T[j]) continue;
      set(j);
      const x = j % w, y = (j / w) | 0;
      for (const k of [x > x0 ? j - 1 : -1, x < x1 ? j + 1 : -1, y > y0 ? j - w : -1, y < y1 ? j + w : -1])
        if (k >= 0 && E[k] && !T[k] && inC(k % w, (k / w) | 0)) nxt.push(k);
    }
    cur = nxt;
  }
  for (const i of region) set(i);
}
function endStroke() {
  const st = S.stroke; if (!st) return;
  S.stroke = null;
  if (st.layer === 'parts' && st.n) { if (st.erase && $('give').checked) giveToNeighbours(st); tidyParts(st.erase ? st.only : st.value, st.erase ? st.T : null); }
  if (!st.n) { dropUndo(); }
  if (st.blocked > 4 && !S.toldSnap) { S.toldSnap = true; status('Snap to edges kept the stroke on its part. Start a new stroke on the next part, or untick Snap to edges.', 4500); }
  partsChanged();
}

// ---------- undo / redo ----------
// v10.7: ↷ redo. ↶ puts the state it leaves on S.redo; ↷ takes it back (and puts the state it leaves on S.undo). Any new
// change (a new undo step, or any edit that saves, such as a paint colour, which has no undo step of its own) empties
// S.redo, so ↷ never undoes a later change. A step that's taken back unused (dropUndo) gives the redo steps back.
function snapshot() {
  const m = S.mini;
  return { labels: m.labels.slice(), roles: clone(m.roles), paint: clone(m.paint), parts: m.parts ? m.parts.slice() : null, names: clone(m.partNames || {}), clean: { ...(m.clean || {}) }, tr: clone(m.transfers || []), scheme: [m.schemeId || null, m.schemeName || null], keep: m.keep || null };
}
function pushUndo() {
  const u = snapshot(); S.undo.push(u);
  if (S.undo.length > 15) S.undo.shift();
  if (S.redo.length) { S.redoKept = S.redo; S.redo = []; } else S.redoKept = null;
  updateUndo();
  return u.labels;
}
function dropUndo() { // a step pushed for a change that didn't happen after all
  S.undo.pop(); if (S.redoKept) { S.redo = S.redoKept; S.redoKept = null; } updateUndo();
}
function dropRedo() { if (S.redo.length || S.redoKept) { S.redo = []; S.redoKept = null; updateUndo(); } }
function doUndo() {
  if (S.tapQueue.length) {
    const g = S.tapQueue.find(q => q.kind === 'parts'); if (g) samWorker().postMessage({ type: 'cancelParts', id: g.id });
    S.tapQueue = []; status('Cancelled', 1200); return;
  }
  const u = S.undo.pop(); if (!u) return;
  S.redo.push(snapshot()); if (S.redo.length > 15) S.redo.shift(); S.redoKept = null;
  S.taps = S.taps.filter(q => q.undoLen <= S.undo.length);
  restoreStep(u);
}
function doRedo() {
  if (S.tapQueue.length) return;
  const u = S.redo.pop(); if (!u) return;
  S.undo.push(snapshot()); if (S.undo.length > 15) S.undo.shift(); S.redoKept = null;
  restoreStep(u);
}
function restoreStep(u) {
  S.last = null;
  S.mini.labels = u.labels; S.mini.roles = u.roles; S.mini.paint = u.paint;
  if ('parts' in u) { S.mini.parts = u.parts; S.joinSel = 0; }
  if (u.names) S.mini.partNames = u.names;
  if ('keep' in u) { if (u.keep) S.mini.keep = u.keep; else delete S.mini.keep; }
  if (u.clean) S.mini.clean = u.clean;
  if (u.scheme) { S.mini.schemeId = u.scheme[0]; S.mini.schemeName = u.scheme[1]; } // (v7.6: ↶ after putting a scheme on puts the model back on its old one too)
  if (u.tr) { S.mini.transfers = u.tr; S.trSel = Math.min(S.trSel ?? -1, u.tr.length - 1); renderTransfers(); }
  S.edRole = null; S.grpSnap = null; // the paint editor shows the restored paint
  S.active = Math.min(S.active, S.mini.roles.length - 1);
  S.restoring = true; try { partsChanged(); } finally { S.restoring = false; }
  updateUndo();
}
function updateUndo() { $('btn-undo').disabled = !S.undo.length; $('btn-redo').disabled = !S.redo.length; }
function resetUndo() { S.undo = []; S.redo = []; S.redoKept = null; updateUndo(); }
function partsChanged() {
  clipToOutline();
  S.refsDirty = true; S.partsVer = (S.partsVer || 0) + 1;
  pruneNames(); paintFollowsParts();
  if (S.mode === 'parts') updateSelRow();
  renderPalette(); updateLastBar(); updateOverlay(); requestPaint(); saveSoon();
}

// v8.5 (issue #5): ⭘ Outline the model: a loop drawn round the miniature (mini.keep, the points as 0..1 of the photo).
// Everything outside it is background: no parts and no paint there, now or later (parts and paint are cut back to it
// whenever they change).
function outlineMask(m) {
  const K = m && m.keep, w = S.orig?.width, h = S.orig?.height; if (!K || K.length < 3 || !w) return null;
  const key = w + 'x' + h + JSON.stringify(K); if (S.keepKey === key) return S.keepMask;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.beginPath(); K.forEach(([x, y], k) => k ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h)); g.closePath(); g.fill();
  const d = g.getImageData(0, 0, w, h).data, M = new Uint8Array(w * h); for (let i = 0; i < M.length; i++) M[i] = d[i * 4 + 3] > 127 ? 1 : 0;
  S.keepKey = key; S.keepMask = M; return M;
}
function clipToOutline() {
  const m = S.mini; if (!m || S.stroke) return; const M = outlineMask(m); if (!M || M.length !== m.labels.length) return;
  const P = m.parts && m.parts.length === M.length ? m.parts : null, L = m.labels;
  for (let i = 0; i < M.length; i++) if (!M[i]) { L[i] = 0; if (P) P[i] = 0; }
}
function setOutline(path) {
  const w = S.orig.width, h = S.orig.height;
  if (!path || path.length < 8) { status('Draw right round the miniature', 1800); return; }
  let len = 0; for (let k = 1; k < path.length; k++) len += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
  let area = 0; for (let k = 0; k < path.length; k++) { const a = path[k], b = path[(k + 1) % path.length]; area += a[0] * b[1] - b[0] * a[1]; }
  if (Math.abs(area) / 2 < w * h * 0.005) { status('That loop is very small: draw right round the miniature', 2500); return; }
  finishLast(); pushUndo();
  const step = Math.max(1, Math.floor(path.length / 400)); // (at most ~400 points kept)
  S.mini.keep = path.filter((_, k) => k % step === 0).map(([x, y]) => [Math.max(0, Math.min(1, x / w)), Math.max(0, Math.min(1, y / h))]);
  partsChanged(); status('Outside the outline is background now (↶ undoes it).', 2500); void len;
}
$('lasso-done').onclick = () => setTool(S.mode === 'parts' ? 'none' : 'fill');
$('lasso-clear').onclick = () => { if (!S.mini.keep) return; pushUndo(); delete S.mini.keep; S.keepKey = null; partsChanged(); draw(); status('Outline removed (↶ undoes it).', 1800); };
// Part names (mini.partNames: id → name). Names of parts that no longer exist are dropped, as new parts reuse ids.
function pruneNames() {
  const N = S.mini && S.mini.partNames; if (!N) return;
  const P = S.mini.parts; if (!P) { S.mini.partNames = {}; return; }
  const seen = new Uint8Array(256); for (let i = 0; i < P.length; i++) seen[P[i]] = 1;
  for (const k of Object.keys(N)) if (!seen[k]) delete N[k];
  const C = S.mini.clean; if (C) for (const k of Object.keys(C)) if (!seen[k]) delete C[k]; // (Remove markings, v5.3)
}
// Paint follows the parts (v2.9): each part is all one colour, the one most of it has (so what's added to a part takes
// its colour, and a piece split off or picked out of a painted area keeps that colour until it's painted or named).
function paintFollowsParts() {
  const m = S.mini, P = m && m.parts, L = m && m.labels; if (!P || P.length !== L.length || S.stroke) return;
  const cnt = new Uint32Array(65536);
  for (let i = 0; i < P.length; i++) if (P[i]) cnt[(P[i] << 8) | L[i]]++;
  const col = new Int16Array(256).fill(-1);
  for (let id = 1; id < 256; id++) { let b = -1, bn = 0; for (let v = 0; v < 256; v++) { const c = cnt[(id << 8) | v]; if (c > bn) { bn = c; b = v; } } col[id] = b; }
  for (let i = 0; i < P.length; i++) { const id = P[i]; if (id && L[i] !== col[id]) L[i] = col[id]; }
}
// part names and colours are listed A–Z (v5.1), numbers in order (Colour 2 before Colour 10)
const abc = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
const partName = (id) => (id && S.mini.partNames && S.mini.partNames[id]) || '';

// ---------- painting ----------
// The photo data the paint is shaded with: the photo's own, or (v5.3, "Remove markings" on some parts) with markings
// smoothed out of those parts (made once, kept until the parts or the ticked parts change)
function paintPrep() {
  const m = S.mini, C = m.clean, P = m.parts; if (!C || !P || P.length !== m.labels.length) return S.prep;
  const ids = Object.keys(C).map(Number).filter(Boolean); if (!ids.length) return S.prep;
  const key = ids.sort((a, b) => a - b).join() + '|' + S.partsVer;
  if (S.cleanFor !== S.prep || S.cleanKey !== key) { S.cleanPrep = cleanMarkings(S.prep, P, ids); S.cleanFor = S.prep; S.cleanKey = key; }
  return S.cleanPrep;
}
// v8.4 (issue #2): the primer the paint goes over: on a grey photo it starts as grey (paint a little darker and less vivid,
// as over a mid-grey undercoat), on a colour photo as white (as before); ⋯ More in the paint editor changes it
const PRIMERS = { white: 0, grey: 0.5, black: 1 };
const primerOf = (m) => m.primer || (S.orig && !colourPhoto() ? 'grey' : 'white');
let paintQueued = false;
function requestPaint() {
  groupTick(); // (v7.1: a change in the paint editor goes to the rest of the colour's group)
  if (paintQueued) return; paintQueued = true;
  requestAnimationFrame(() => { paintQueued = false; paintNow(); });
}
function paintNow(noDraw = false) {
  if (!S.mini || !S.orig) return;
  const m = S.mini, roles = m.roles;
  const areaRole = new Int16Array(256).fill(-1);
  for (let i = 0; i < roles.length && i < 255; i++) areaRole[i + 1] = i;
  const lab = (hx) => hx ? hexToLab(hx) : null;
  const W = S.orig.width, H = S.orig.height;
  const PR = PRIMERS[primerOf(m)] ?? 0; // v8.4: the primer under the paint
  const BX = {}; // (v4.7: the boxes transitions are measured across, filled in below once the surface warp is known)
  const paints = roles.map((r, ri) => { const p = m.paint[r]; if (!p) return null;
    const q = { ...p, lab: hexToLab(p.hex), shadeLab: lab(p.shadeHex), washLab: lab(p.washHex), hiLab: lab(p.hiHex), primer: PR };
    const P = p.pattern;
    // v8.6 (issue #3): each of a pattern's two colours may fade into another colour across each part (v9.6: any colour,
    // the old ◐ Blend pattern became this; linear or radial, each part or the whole colour, bent like a pattern; off: not shown)
    const fadeOf = (F, own) => F && F.hex && !F.off ? { pt2: { lab: hexToLab(F.hex), shade: F.shade ?? own.shade, wash: F.wash ?? own.wash, highlight: F.highlight ?? own.highlight,
      metal: F.metal ?? own.metal, shadeLab: lab(F.shadeHex), washLab: lab(F.washHex), hiLab: lab(F.hiHex), primer: PR },
      lin: F.type !== 'radial', c: Math.cos((F.angle ?? 90) * Math.PI / 180), s: Math.sin((F.angle ?? 90) * Math.PI / 180), from: F.from ?? 0, to: F.to ?? 1,
      cx: F.cx ?? 0.5, cy: F.cy ?? 0.5, op: F.opacity ?? 1, whole: F.across === 'colour', ri: ri + 1, curve: F.curve || 0, folds: F.folds || 0, bx: BX } : null;
    if (P && PATTERNS[P.kind]) { // the pattern's second colour: its own shade / wash / highlight and finish (v4.0), else the main colour's finish
      const sz = Math.max(2, P.size * Math.max(W, H)), asp = P.stretch || 1, an = (P.angle || 0) * Math.PI / 180;
      q.pat = { pt2: { lab: hexToLab(P.hex), shade: P.shade ?? q.shade, wash: P.wash ?? q.wash, highlight: P.highlight ?? q.highlight,
        metal: P.metal ?? q.metal, shadeLab: lab(P.shadeHex), washLab: lab(P.washHex), hiLab: lab(P.hiHex), primer: PR }, size: sz, asp, c: Math.cos(an), s: Math.sin(an),
        curve: P.curve ?? 1, folds: P.folds ?? 0.5, ox: P.sx || 0, oy: P.sy || 0, g: Math.hypot(1 / sz, 1 / (sz * asp)),
        kind: P.kind, ratio: P.ratio ?? PATTERNS[P.kind].ratio ?? 0.5, op: P.opacity ?? 1 };
    }
    delete q.fade; const f1 = fadeOf(p.fade, q); if (f1) q.fade = f1;
    if (q.pat) { const f2 = fadeOf(P.fade, q.pat.pt2); if (f2) q.pat.pt2.fade = f2; }
    return q; });
  // which colours are painted (a colour set to Unpainted shows the photo): the edge band depends on it too
  const isP = new Uint8Array(256); paints.forEach((p, r) => { if (p && r < 255) isP[r + 1] = 1; });
  const pk = isP.join('');
  if ((S.refsDirty && !S.stroke) || !S.refs || (pk !== S.bandKey && !S.stroke)) {
    S.refs = roleRefs(paintPrep(), m.labels, areaRole, roles.length); S.refsDirty = false;
    const w = S.orig.width, h = S.orig.height;
    S.band = edgeBand(S.orig, m.labels, isP, w, h, Math.max(3, Math.round(Math.max(w, h) / 280))); S.bandKey = pk;
    S.warp = null;
  }
  const TR = (m.transfers || []).filter(t => trShown(m, t)); // (v7.1: a transfer tied to another scheme isn't shown)
  if (!S.warp && (TR.length || paints.some(p => p && (p.pat || p.fade)))) // (only once a pattern or transfer needs it)
    S.warp = surfaceWarp(m.labels, m.parts && m.parts.length === m.labels.length ? m.parts : null, W, H, paintPrep().L, m.shape === 'ai' ? m.depth || null : null);
  if (paints.some(p => p && (p.fade || (p.pat && p.pat.pt2.fade)))) { // (each part's box, and each colour's)
    BX.l = valueBoxes(m.labels, W, H, 256);
    BX.r = valueBoxes(S.warp.reg, W, H, 1300);
  }
  S.blendBX = BX.l ? BX : null; S.blendRefKey = null; // (for the fade handles on the picture)
  // transfers: where on the picture, which area they sit on (they stay inside it), their paint, shaded like the paint under them
  const trs = S.warp ? TR.map(t => { if (SYMBOLS[t.shape]?.edge) return edgeTransfer(t, W, H, areaRole);
    const sm = symbolMask(t.shape, t.text), cx = t.x * W, cy = t.y * H;
    const ci = Math.max(0, Math.min(H - 1, Math.round(cy))) * W + Math.max(0, Math.min(W - 1, Math.round(cx))), r = areaRole[m.labels[ci]], an = (t.angle || 0) * Math.PI / 180;
    return { mask: sm.mask, S: sm.S, cx, cy, wcIdx: ci, region: S.warp.reg[ci], size: Math.max(4, t.size * Math.max(W, H)), c: Math.cos(an), s: Math.sin(an),
      curve: t.curve ?? 1, folds: t.folds ?? 0.5, op: t.opacity ?? 1, ref: r >= 0 && S.refs[r] ? S.refs[r] : 60, cdf: r >= 0 && S.refs.cdf ? S.refs.cdf[r] : null, lo: r >= 0 && S.refs.lo ? S.refs.lo[r] : null,
      paint: { lab: hexToLab(t.hex), shade: t.shade ?? TR_DEFS.shade, wash: t.wash ?? TR_DEFS.wash, highlight: t.highlight ?? TR_DEFS.highlight, metal: !!t.metal,
        shadeLab: lab(t.shadeHex), washLab: lab(t.washHex), hiLab: lab(t.hiHex), primer: PR } }; }) : [];
  render(S.out, S.orig, paintPrep(), m.labels, areaRole, paints, S.refs, S.stroke || window.MP_NOBAND ? null : S.band, S.warp, trs); // (MP_NOBAND: for comparing in tests)
  S.outCv.getContext('2d').putImageData(S.out, 0, 0); S.outFor = m.id; // (v7.6: which model S.outCv shows, for its thumbnail)
  if (!noDraw) draw();
}

// v6.4: a transfer along an edge (Edge flames): the area nearest its anchor (which can be just off the part), the
// stretch of that area's edge it runs along and how far in (edgeField, kept until the area, the anchor, the stretch or
// the height change), and its tongues' shape (cheap, so the sliders show at once)
// (v6.5: spacing `gap` and `skip` as shares of the photo's long side, so a longer flame isn't a wider one; v6.4 kept
// `width`, the spacing as a share of the height)
const EDGE_DEFS = { size: 0.035, gap: 0.021, thick: 1, span: 0.4, lean: 0.4, vary: 0.5, join: 0, skip: 0.01 };
const edgeGap = (t) => t.gap ?? (t.width ?? 0.6) * (t.size ?? EDGE_DEFS.size);
function edgeTransfer(t, W, H, areaRole) {
  const m = S.mini, reg = S.warp.reg, M = Math.max(W, H), ax = t.x * W, ay = t.y * H;
  let ci = -1; // (the nearest painted pixel)
  for (let r = 0, X = Math.round(ax), Y = Math.round(ay), R = Math.round(M / 15); r <= R && ci < 0; r++) { let bd = Infinity;
    ring(X, Y, r, W, H, (x, y) => { const i = y * W + x; if (!reg[i]) return; const d = (x - ax) ** 2 + (y - ay) ** 2; if (d < bd) { bd = d; ci = i; } }); }
  if (ci < 0) return { edge: true, field: null };
  const Hp = Math.max(3, (t.size ?? EDGE_DEFS.size) * M), span = (t.span ?? EDGE_DEFS.span) >= 0.999 ? Infinity : null;
  S.edgeCache ||= new WeakMap(); let C = S.edgeCache.get(S.warp); if (!C) S.edgeCache.set(S.warp, C = new Map());
  // (the stretch: a share of the area's whole edge, so first the whole edge's length, kept per area)
  const reg0 = reg[ci], skip = Math.round((t.skip ?? EDGE_DEFS.skip) * M * 2) / 2, lk = 'len' + reg0 + '|' + skip; // (bits up to ~2 × skip px are smoothed over)
  const full = C.get(lk) ?? (() => { const f = edgeField(reg, W, H, reg0, ci % W, Math.floor(ci / W), Infinity, 0, skip); const L = f ? f.edgeLen : 0; C.set(lk, L); return L; })();
  const spanPx = span ?? Math.max(Hp, (t.span ?? EDGE_DEFS.span) * full), key = [reg0, Math.round(ax), Math.round(ay), Math.round(spanPx), Math.round(Hp), skip].join();
  let field = C.get(key); if (!field) { field = edgeField(reg, W, H, reg0, ax, ay, spanPx, Hp + 2, skip); C.set(key, field);
    if (C.size > 24) for (const k of C.keys()) { if (!k.startsWith('len')) { C.delete(k); break; } } } // (sliders make a new one each step: the oldest go)
  const r = areaRole[m.labels[ci]];
  return { edge: true, field, H: Hp, P: Math.max(2, edgeGap(t) * M), thick: t.thick ?? 1, lean: t.lean ?? EDGE_DEFS.lean, vary: t.vary ?? EDGE_DEFS.vary, join: t.join ?? 0,
    half: spanPx / 2, op: t.opacity ?? 1, ref: r >= 0 && S.refs[r] ? S.refs[r] : 60, cdf: r >= 0 && S.refs.cdf ? S.refs.cdf[r] : null, lo: r >= 0 && S.refs.lo ? S.refs.lo[r] : null,
    paint: { lab: hexToLab(t.hex), shade: t.shade ?? TR_DEFS.shade, wash: t.wash ?? TR_DEFS.wash, highlight: t.highlight ?? TR_DEFS.highlight, metal: !!t.metal,
      shadeLab: t.shadeHex ? hexToLab(t.shadeHex) : null, washLab: t.washHex ? hexToLab(t.washHex) : null, hiLab: t.hiHex ? hexToLab(t.hiHex) : null } };
}

// ---------- overlay ----------
// Outlines (optional): a thin dark line wherever two colours meet, so you can see exactly where each colour ends.
// The latest tap: its piece is outlined in dashed white (fill) or shown striped red (removed), until the next action.
// Where to write each named part's name: its pixel furthest from the part's edge (a quick 2-pass distance map).
function nameSpots(P, w, h) {
  const N = S.mini.partNames; if (!N || !Object.keys(N).length) return null;
  const D = new Uint16Array(P.length), best = new Int32Array(256).fill(-1), bd = new Uint16Array(256);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, id = P[i]; if (!id || !N[id]) continue;
    const a = x > 0 && P[i - 1] === id ? D[i - 1] : 0, b = y > 0 && P[i - w] === id ? D[i - w] : 0; D[i] = Math.min(a, b) + 1; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x, id = P[i]; if (!id || !N[id]) continue;
    const a = x < w - 1 && P[i + 1] === id ? D[i + 1] : 0, b = y < h - 1 && P[i + w] === id ? D[i + w] : 0;
    const d = Math.min(D[i], Math.min(a, b) + 1); D[i] = d; if (d > bd[id]) { bd[id] = d; best[id] = i; } }
  const out = [];
  for (let id = 1; id < 256; id++) if (best[id] >= 0) out.push({ x: best[id] % w + 0.5, y: ((best[id] / w) | 0) + 0.5, name: N[id], id });
  return out;
}
function updateOverlay() {
  if (!S.orig || !S.mini) return;
  const { width: w, height: h } = S.orig, ctx = S.ovCv.getContext('2d');
  const img = ctx.createImageData(w, h), d = img.data, L = S.mini.labels;
  S.ovOn = false;
  updatePartsCount();
  const P = S.mini.parts && S.mini.parts.length === L.length ? S.mini.parts : null, inParts = S.mode === 'parts';
  const sel = inParts && S.ptool !== 'join' ? S.selPart : 0; // (v10.1: the chosen part shows with every tool but Join)
  const tp = !inParts && S.mode === 'paint' && S.byParts ? S.tapPart : 0;
  const tr = Math.max(1, Math.round(Math.max(w, h) / 350)); // (its outline's width: thick enough to see on a phone)
  if (P) { // guessed parts: a tint each on what's still unpainted, and a light line between parts
    S.ovOn = true; const NM = S.mini.partNames || {};
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, id = P[i], p = i * 4;
      if (tp && id === tp && ((x < w - tr && P[i + tr] !== id) || (y < h - tr && P[i + tr * w] !== id) || x < tr || y < tr || P[i - tr] !== id || P[i - tr * w] !== id)) { // the part tapped in Paint (v5.0)
        const s = ((x + y) >> (2 + (tr >> 1))) & 1; d[p] = s ? 255 : 30; d[p + 1] = s ? 170 : 20; d[p + 2] = s ? 20 : 10; d[p + 3] = 255; continue; }
      if (!inParts && (L[i] || !id)) continue; // painting: a tint on unpainted parts only
      if (inParts && ((x < w - 1 && P[i + 1] !== id) || (y < h - 1 && P[i + w] !== id) || (x > 0 && P[i - 1] !== id) || (y > 0 && P[i - w] !== id))) {
        if (sel && id === sel) { const s = ((x + y) >> 2) & 1; d[p] = s ? 255 : 30; d[p + 1] = s ? 170 : 20; d[p + 2] = s ? 20 : 10; d[p + 3] = 255; continue; }
        d[p] = d[p + 1] = d[p + 2] = 255; d[p + 3] = 150; continue;
      }
      if (!id) continue;
      if (sel && id === sel) { const c = PART_COLS[id % PART_COLS.length]; d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = 175; continue; }
      if (id === S.joinSel) { const s = ((x + y) >> 2) & 1; d[p] = 255; d[p + 1] = 190; d[p + 2] = 40; d[p + 3] = s ? 190 : 110; continue; }
      if (inParts && S.unnamedOnly) { // v7.0: ❔ Unnamed: the parts without a name striped bright, the named ones darkened
        if (NM[id]) { d[p] = d[p + 1] = d[p + 2] = 0; d[p + 3] = 110; }
        else { const s = ((x + y) >> (2 + (tr >> 1))) & 1; d[p] = 255; d[p + 1] = s ? 40 : 120; d[p + 2] = s ? 200 : 230; d[p + 3] = s ? 190 : 140; }
        continue; }
      const c = PART_COLS[id % PART_COLS.length]; d[p] = c[0]; d[p + 1] = c[1]; d[p + 2] = c[2]; d[p + 3] = inParts ? (sel ? 45 : 110) : 60; // other parts dimmed while one is chosen
    }
  }
  S.nameSpots = P && inParts ? nameSpots(P, w, h) : null;
  if (S.outlines) {
    S.ovOn = true;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, a = L[i];
      if ((x < w - 1 && L[i + 1] !== a && (a || L[i + 1])) || (y < h - 1 && L[i + w] !== a && (a || L[i + w]))) {
        const p = i * 4; d[p] = 10; d[p + 1] = 10; d[p + 2] = 12; d[p + 3] = 230;
      }
    }
  }
  const t = S.last;
  if (t && t.changed) {
    S.ovOn = true;
    const c = t.changed;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!c[i]) continue;
      const p = i * 4;
      if (t.kind === 'erase') { const s = ((x + y) >> 2) & 1; d[p] = 255; d[p + 1] = 60; d[p + 2] = 60; d[p + 3] = s ? 170 : 70; continue; }
      const edge = x === 0 || y === 0 || x === w - 1 || y === h - 1 || !c[i - 1] || !c[i + 1] || !c[i - w] || !c[i + w];
      if (edge) { const s = ((x + y) >> 2) & 1; d[p] = s ? 255 : 0; d[p + 1] = s ? 255 : 0; d[p + 2] = s ? 255 : 0; d[p + 3] = 255; }
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ---------- Guess parts ----------
// The AI is asked about a grid of points over the figure (in the worker), giving a map of parts. Tapping a part with
// Tap fill then paints all of it (with − Smaller / + Larger as usual). The base is recognised and painted straight away.
const PART_COLS = Array.from({ length: 24 }, (_, k) => { // well-spread hues
  const hh = (k * 137.508) % 360, f = (n) => { const q = (n + hh / 30) % 12; return Math.round(255 * (0.6 - 0.35 * Math.max(-1, Math.min(q - 3, 9 - q, 1)))); };
  return [f(0), f(8), f(4)];
});
function partPoints(pid) {
  const w = S.orig.width, h = S.orig.height, L = S.prep.L, pts = [];
  if (pid) { // splitting a part: about 40 points spread over it
    const P = S.mini.parts; let c = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let i = 0; i < P.length; i++) if (P[i] === pid) { c++; const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const step = Math.max(3, Math.sqrt(c / 40));
    for (let y = y0 + step / 2; y <= y1; y += step) for (let x = x0 + step / 2; x <= x1; x += step)
      if (P[Math.floor(y) * w + Math.floor(x)] === pid) pts.push({ x: x / w, y: y / h });
    return pts;
  }
  const step = Math.max(w, h) / 24; // the whole photo: 24 across the longer side, skipping the dark background
  for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step)
    if (L[Math.floor(y) * w + Math.floor(x)] > 18) pts.push({ x: x / w, y: y / h });
  return pts;
}
function guessParts() {
  if (!S.mini || !S.orig) return;
  if (S.sam.failed) { status('AI select unavailable, so parts can\'t be guessed.', 3000); return; }
  if (S.tapQueue.some(q => q.kind === 'parts')) { status('Already finding parts…', 1500); return; }
  finishLast();
  S.tapQueue.push({ kind: 'parts', id: ++S.partsSeq });
  if (!S.sam.embedded) status('Parts will be found once the photo is analysed…');
  runQueue();
}
// The worker's map (pieces painted biggest first) becomes parts: each connected area is a part, scraps under
// ~0.1% of the photo join the part next to them (or stay unassigned).
export function cleanParts(L16, w, h, minPx = Math.max(40, Math.round(L16.length * 0.001))) {
  const n = L16.length, seen = new Uint8Array(n), stack = [], comps = [];
  for (let s0 = 0; s0 < n; s0++) {
    const id = L16[s0]; if (!id || seen[s0]) continue;
    const comp = [s0]; seen[s0] = 1; stack.push(s0);
    while (stack.length) {
      const i = stack.pop(), x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < n && !seen[j] && L16[j] === id) { seen[j] = 1; stack.push(j); comp.push(j); }
    }
    comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);
  const out = new Uint8Array(n); let k = 0;
  for (const c of comps) { if (c.length < minPx || k >= 254) break; k++; for (const i of c) out[i] = k; }
  for (let it = 0; it < 6; it++) { // scraps join a neighbouring part
    let changed = 0; const prev = out.slice();
    for (let i = 0; i < n; i++) if (!prev[i] && L16[i]) {
      const x = i % w, v = (x > 0 && prev[i - 1]) || (x < w - 1 && prev[i + 1]) || (i >= w && prev[i - w]) || (i + w < n && prev[i + w]);
      if (v) { out[i] = v; changed++; }
    }
    if (!changed) break;
  }
  return { parts: out, n: k };
}
// Areas of the figure (the AI's outline of the whole model) that no part covers become parts of their own, if at
// least ~0.1% of the photo; smaller ones join the part next to them.
export function addMissed(parts, n, fig, w, h) {
  const L = new Uint16Array(parts.length);
  for (let i = 0; i < L.length; i++) L[i] = parts[i] ? parts[i] : fig[i] ? 65535 : 0;
  const minPx = Math.max(40, Math.round(L.length * 0.001)), seen = new Uint8Array(L.length), stack = [];
  for (let s0 = 0; s0 < L.length; s0++) {
    if (L[s0] !== 65535 || seen[s0]) continue;
    const comp = [s0]; seen[s0] = 1; stack.push(s0);
    while (stack.length) { const i = stack.pop(), x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < L.length && !seen[j] && L[j] === 65535) { seen[j] = 1; stack.push(j); comp.push(j); } }
    if (comp.length >= minPx && n < 254) { n++; for (const i of comp) parts[i] = n; }
  }
  // small leftovers of the figure join the part they touch (spreading in from the parts, breadth first)
  const q = new Int32Array(parts.length); let qh = 0, qt = 0;
  for (let i = 0; i < parts.length; i++) if (parts[i]) q[qt++] = i;
  while (qh < qt) { const i = q[qh++], x = i % w, v = parts[i];
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
      if (j >= 0 && j < parts.length && !parts[j] && fig[j]) { parts[j] = v; q[qt++] = j; } }
  return n;
}
// The base: parts that sit entirely in the lowest 30% of the figure and are wide (the base top and its rim).
function findBase(P, n, w, h) {
  const bx = Array.from({ length: n + 1 }, () => [1e9, 1e9, -1, -1]);
  let fx0 = 1e9, fy0 = 1e9, fx1 = -1, fy1 = -1;
  for (let i = 0; i < P.length; i++) { const id = P[i]; if (!id) continue; const x = i % w, y = (i / w) | 0, b = bx[id];
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y;
    if (x < fx0) fx0 = x; if (y < fy0) fy0 = y; if (x > fx1) fx1 = x; if (y > fy1) fy1 = y; }
  const fw = fx1 - fx0, fh = fy1 - fy0, ids = [];
  for (let id = 1; id <= n; id++) { const b = bx[id]; if (b[2] < 0) continue;
    if (b[1] >= fy0 + 0.7 * fh && b[2] - b[0] >= 0.3 * fw && b[3] >= fy1 - 0.15 * fh) ids.push(id); }
  return ids;
}
function onParts(m) {
  const w = S.orig.width, h = S.orig.height;
  if (m.labels.length !== w * h) return;
  let { parts, n } = cleanParts(m.labels, w, h);
  S.figMask = m.fig || null; S.figTok = S.sam.token; // the AI's outline of the whole model (not saved; for this photo only)
  if (m.fig) n = addMissed(parts, n, m.fig, w, h);
  if (!n) { status('No parts found. Tap parts one by one instead.', 3000); return; }
  // v6.0: on a painted photo, parts holding clearly different paints are split along them (an unpainted one is left as it is)
  const cs = splitByColour(S.orig, parts, n); if (cs.split.length) console.log(`split by paint colour: ${JSON.stringify(cs.split)} (spread ${cs.spread.toFixed(1)})`);
  n = cs.n;
  if (m.figInfo) console.log('figure', JSON.stringify(m.figInfo));
  pushUndo();
  S.mini.parts = parts; S.mini.partNames = {}; S.joinSel = 0; S.selPart = 0;
  console.log(`parts: ${n} (${m.n} pieces, ${m.decodes} decodes, ${(m.ms / 1000).toFixed(1)}s)`);
  // tidy the edges first (a fraction of a second, in the same undo step), then recognise the base
  if (S.sam.embedded) { tidyEdgesNow(n); return; }
  foundParts(n);
}
function foundParts(n) {
  const w = S.orig.width, h = S.orig.height, parts = S.mini.parts; if (!parts) return;
  let msg = `Found ${n} parts. Split, join or pick parts to tidy them, then 🎨 Paint: tap a part to choose its colour.`;
  const bi = S.mini.roles.indexOf('Base'), base = findBase(parts, n, w, h);
  if (bi >= 0 && base.length) {
    const L = S.mini.labels, set = new Uint8Array(n + 1); for (const id of base) set[id] = 1;
    for (let i = 0; i < L.length; i++) if (set[parts[i]] && !L[i]) L[i] = bi + 1;
    msg = `Found ${n} parts and painted the base. Split, join or pick parts to tidy them, then 🎨 Paint: tap a part to choose its colour.`;
  }
  partsChanged(); status(S.refN ? `Found ${n} parts. ✨ Name from project names them like your other models in “${S.project?.name || 'the project'}”.` : msg, 5000);
  offerFigCrop();
}
// v10.0 (owner: Find parts struggled on a screenshot where the model was small, with a logo and other models round it).
// The AI sees the whole photo at a fixed size, so a model that fills little of it gets few, coarse parts, and most of
// the AI's points land off the model. After Find parts, if the box round the model's outline (plus a margin) is under 40%
// of the photo, offer to crop to it and find the parts again (once per model and photo).
function figCropBox() {
  const F = S.figMask, w = S.orig.width, h = S.orig.height; if (!F || S.figTok !== S.sam.token || F.length !== w * h) return null;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (F[y * w + x]) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (n < 400) return null;
  // the AI's outline can miss a piece (on the owner's squig, the top of its helmet): parts that touch the outline and not
  // the photo's edges count too
  const P = S.mini.parts;
  if (P && P.length === w * h) {
    const bx = new Int32Array(256 * 4).fill(-1), touch = new Uint8Array(256), edge = new Uint8Array(256), d = 4;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, id = P[i]; if (!id) continue;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge[id] = 1;
      if (!touch[id] && (F[i] || (x >= d && F[i - d]) || (x < w - d && F[i + d]) || (y >= d && F[i - d * w]) || (y < h - d && F[i + d * w]))) touch[id] = 1;
      const b = id * 4; if (bx[b] < 0) { bx[b] = x; bx[b + 1] = y; bx[b + 2] = x; bx[b + 3] = y; }
      else { if (x < bx[b]) bx[b] = x; if (x > bx[b + 2]) bx[b + 2] = x; if (y < bx[b + 1]) bx[b + 1] = y; if (y > bx[b + 3]) bx[b + 3] = y; } }
    for (let id = 1; id < 256; id++) if (touch[id] && !edge[id]) { const b = id * 4;
      x0 = Math.min(x0, bx[b]); y0 = Math.min(y0, bx[b + 1]); x1 = Math.max(x1, bx[b + 2]); y1 = Math.max(y1, bx[b + 3]); }
  }
  const m = 0.08 * Math.max(x1 - x0, y1 - y0);
  return { x0: Math.max(0, x0 - m), y0: Math.max(0, y0 - m), x1: Math.min(w, x1 + 1 + m), y1: Math.min(h, y1 + 1 + m) };
}
function offerFigCrop() {
  const key = S.mini.id + '|' + S.sam.token; if (window.MP_NOFIGCROP || S.figCropAsked === key) return;
  const b = figCropBox(); if (!b) return;
  const frac = (b.x1 - b.x0) * (b.y1 - b.y0) / (S.orig.width * S.orig.height); if (frac > 0.4) return;
  S.figCropAsked = key;
  const go = (adjust) => { closeSheet(); S.refindAfterCrop = true; setTool('crop'); S.crop = { ...b }; draw();
    if (adjust) status('Drag the box or its corners, then Crop: the parts are found again after.', 4000); else $('crop-apply').onclick(); };
  openSheet('The model is small in this photo', (body) => {
    body.appendChild(h(`<p class="small">It fills about ${Math.max(1, Math.round(frac * 100))}% of the photo. The AI looks at the whole photo at one size, so a small model gets few, rough parts. Cropping the photo to the model and finding the parts again gives much finer ones. (A crop can't be undone.)</p>`));
    const row = h('<div class="row" style="flex-wrap:wrap;gap:8px"><button class="primary fc-go">✂ Crop to the model and find again</button><button class="fc-adj">Adjust the box first</button><button class="fc-no">Keep these parts</button></div>');
    row.querySelector('.fc-go').onclick = () => go(false); row.querySelector('.fc-adj').onclick = () => go(true); row.querySelector('.fc-no').onclick = closeSheet;
    body.appendChild(row);
  });
}
// Tap fill on a guessed part: put the part among the sizes (in place of a SAM size within 15% of it) and return its index.
function addGuessedPart(masks, pIdx) {
  const P = S.mode === 'paint' && S.mini.parts && S.mini.parts.length === S.mini.labels.length ? S.mini.parts : null;
  const id = P ? P[pIdx] : 0; if (!id) return -1;
  const m = new Uint8Array(P.length); let c = 0;
  for (let i = 0; i < P.length; i++) if (P[i] === id) { m[i] = 1; c++; }
  const part = { m, c, level: 0.6, score: 1 };
  const j = masks.findIndex(x => Math.abs(x.c - c) < 0.15 * Math.max(x.c, c));
  if (j >= 0) masks[j] = part; else { masks.push(part); masks.sort((a, b) => a.c - b.c); }
  return masks.indexOf(part);
}
// v8.2 (issue #1): ✂ Split with a drag cuts the parts along the line drawn. Each end of the line carries on straight
// until it leaves the part it ends in, so the line needn't reach the part's edges. In each connected piece of a part
// that the line crosses, the bits on either side become separate parts (the biggest keeps the part's id and name);
// slivers under ~0.5% of the piece stay with it, and the line's own pixels go to the side next to them.
export function cutPartsAlong(P, w, h, path, only = 0) { // only: cut just this part (0: every part the line crosses)
  if (!P || path.length < 2) return 0;
  const pts = path.map(([x, y]) => [x, y]);
  const extend = (a, b) => { // carry on from b, away from a, while inside b's part
    let dx = b[0] - a[0], dy = b[1] - a[1]; const l = Math.hypot(dx, dy); if (l < 1e-6) return null;
    dx /= l; dy /= l; const bi = Math.floor(b[1]) * w + Math.floor(b[0]);
    const pid = b[0] >= 0 && b[1] >= 0 && b[0] < w && b[1] < h ? P[bi] : 0; if (!pid) return null;
    let x = b[0], y = b[1];
    for (let k = 0; k < w + h; k++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h || P[Math.floor(ny) * w + Math.floor(nx)] !== pid) break; x = nx; y = ny; }
    return [x + dx * 1.5, y + dy * 1.5];
  };
  // the ends' directions from a few px back along the line (a wobble at the very end shouldn't steer it)
  const back = (arr) => { const e = arr[arr.length - 1]; for (let k = arr.length - 2; k >= 0; k--) if (Math.hypot(arr[k][0] - e[0], arr[k][1] - e[1]) >= 6) return arr[k]; return arr[0]; };
  const e1 = extend(back(pts), pts[pts.length - 1]), e0 = extend(back(pts.slice().reverse()), pts[0]);
  if (e0) pts.unshift(e0); if (e1) pts.push(e1);
  const cut = new Uint8Array(w * h), crossed = new Set();
  const mark = (x, y) => { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= w || y >= h) return; const i = y * w + x; if (P[i] && (!only || P[i] === only)) { cut[i] = 1; crossed.add(P[i]); } };
  for (let k = 1; k < pts.length; k++) { // a 4-connected line (no diagonal gaps for a fill to slip through)
    const [ax, ay] = pts[k - 1], [bx, by] = pts[k], m = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 3));
    let px = Math.floor(ax), py = Math.floor(ay); mark(ax, ay);
    for (let j = 1; j <= m; j++) { const x = Math.floor(ax + (bx - ax) * j / m), y = Math.floor(ay + (by - ay) * j / m);
      if (x !== px && y !== py) mark(x, py); mark(x, y); px = x; py = y; }
  }
  if (!crossed.size) return only ? piecesBySide(P, w, h, path, only) : 0;
  const used = new Uint8Array(256); for (let i = 0; i < P.length; i++) used[P[i]] = 1;
  const freeId = () => { for (let k = 1; k < 256; k++) if (!used[k]) { used[k] = 1; return k; } return 0; };
  const comp = new Int32Array(w * h), stack = []; let nc = 0, made = 0;
  const flood = (s, pid, lab, ok) => { // label the 4-connected pixels of part pid from s (ok: may enter); returns them
    const out = []; comp[s] = lab; stack.push(s);
    while (stack.length) { const i = stack.pop(); out.push(i); const x = i % w;
      for (const j of [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) if (j >= 0 && j < P.length && P[j] === pid && comp[j] !== lab && ok(j)) { comp[j] = lab; stack.push(j); } }
    return out;
  };
  const whole = new Int32Array(w * h); // the part's connected pieces before the cut
  for (const pid of crossed) {
    // the pieces the line crosses
    const pieces = new Map(); comp.fill(0); let wl = 0;
    for (let i = 0; i < P.length; i++) if (cut[i] && P[i] === pid && !whole[i]) { wl++; const px = flood(i, pid, -wl, () => true); for (const j of px) whole[j] = wl; pieces.set(wl, px); }
    for (const [, px] of pieces) {
      comp.fill(0); const subs = [];
      for (const i of px) if (!cut[i] && !comp[i]) subs.push(flood(i, pid, ++nc, (j) => !cut[j]));
      const minPx = Math.max(12, px.length * 0.005), big = subs.filter(s => s.length >= minPx).sort((a, b) => b.length - a.length);
      if (big.length < 2) continue;
      const id = new Map(); id.set(big[0], pid);
      for (let k = 1; k < big.length; k++) { const nid = freeId(); if (!nid) break; id.set(big[k], nid); made++; }
      for (const [s, nid] of id) for (const i of s) P[i] = nid;
      // the line's pixels and slivers: to the neighbouring new part, a ring at a time
      const inPiece = new Uint8Array(w * h); for (const i of px) inPiece[i] = 1;
      const settled = new Uint8Array(w * h); for (const [s] of id) for (const i of s) settled[i] = 1;
      let todo = px.filter(i => !settled[i]), guard = 0;
      while (todo.length && guard++ < 4096) {
        const next = [], assign = [];
        for (const i of todo) { const x = i % w; let got = 0;
          for (const j of [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) if (j >= 0 && j < P.length && inPiece[j] && settled[j]) { got = P[j]; break; }
          if (got) assign.push([i, got]); else next.push(i); }
        if (!assign.length) break;
        for (const [i, v] of assign) { P[i] = v; settled[i] = 1; }
        todo = next;
      }
    }
  }
  return made || (only ? piecesBySide(P, w, h, path, only) : 0);
}
// v9.8 (owner: eyes and gums were one part in separate bits, and a line between them "didn't cut it"): a part made of
// separate bits that the line doesn't cut is split by which side of the line (carried on straight past its ends) each bit
// is on; the side with more of the part keeps its id. Returns 1 if it split, else 0.
function piecesBySide(P, w, h, path, pid) {
  const pts = path.filter((p, k) => !k || Math.hypot(p[0] - path[k - 1][0], p[1] - path[k - 1][1]) > 0.5); if (pts.length < 2) return 0;
  const comp = new Int32Array(w * h), pieces = [], stack = [];
  for (let s = 0; s < P.length; s++) if (P[s] === pid && !comp[s]) {
    const lab = pieces.length + 1; let n = 0, sx = 0, sy = 0; comp[s] = lab; stack.push(s);
    while (stack.length) { const i = stack.pop(), x = i % w; n++; sx += x; sy += (i - x) / w;
      for (const j of [i - w, i + w, x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1]) if (j >= 0 && j < P.length && P[j] === pid && !comp[j]) { comp[j] = lab; stack.push(j); } }
    pieces.push({ n, c: [sx / n + 0.5, sy / n + 0.5] });
  }
  if (pieces.length < 2) return 0;
  const side = ([cx, cy]) => { // the sign of the side of the nearest segment (the end segments carry on straight)
    let best = Infinity, sg = 0;
    for (let k = 1; k < pts.length; k++) { const [ax, ay] = pts[k - 1], [bx, by] = pts[k], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      let t = ((cx - ax) * dx + (cy - ay) * dy) / l2; if (k > 1) t = Math.max(0, t); if (k < pts.length - 1) t = Math.min(1, t);
      const d = Math.hypot(ax + dx * t - cx, ay + dy * t - cy); if (d < best) { best = d; sg = Math.sign(dx * (cy - ay) - dy * (cx - ax)); } }
    return sg >= 0 ? 1 : -1; };
  pieces.forEach(p => { p.s = side(p.c); });
  const a = pieces.filter(p => p.s > 0).reduce((t, p) => t + p.n, 0), b = pieces.filter(p => p.s < 0).reduce((t, p) => t + p.n, 0);
  if (!a || !b) return 0;
  const used = new Uint8Array(256); for (let i = 0; i < P.length; i++) used[P[i]] = 1;
  let nid = 0; for (let k = 1; k < 256; k++) if (!used[k]) { nid = k; break; } if (!nid) return 0;
  const move = a >= b ? -1 : 1;
  for (let i = 0; i < P.length; i++) if (comp[i] && pieces[comp[i] - 1].s === move) P[i] = nid;
  return 1;
}
function cutParts(path) {
  const w = S.orig.width, h = S.orig.height, P = S.mini.parts;
  if (!P) { status('No parts yet: ✨ Find parts, or ✦ Pick them one by one.', 2500); return; }
  const before = P.slice(); pushUndo();
  const only = S.selPart && partSize(S.selPart) ? S.selPart : 0; // v9.8: with a part chosen, the line cuts only that part
  const n = cutPartsAlong(P, w, h, path, only);
  if (!n) { P.set(before); dropUndo(); status(only ? 'That line doesn\'t cut the chosen part in two. Draw right across it.' : 'That line doesn\'t cut a part in two. Draw right across a part.', 3000); return; }
  partsChanged(); status(n === 1 ? 'Cut into 2 parts.' : `Cut off ${n} new parts.`, 2500);
}
// Split: the guess again, inside one part only, with finer points and less strict pieces. The part's area is then
// divided into the connected areas found (each at least 3% of the part); "can't" if only one comes out.
function onSplit(m, pid) {
  const w = S.orig.width, h = S.orig.height, P = S.mini.parts;
  if (!P || m.labels.length !== w * h) return;
  const L16 = new Uint16Array(P.length); let c = 0;
  for (let i = 0; i < P.length; i++) if (P[i] === pid) { c++; L16[i] = m.labels[i] || 65535; } // 65535: in no piece
  const { parts: sub, n } = cleanParts(L16, w, h, Math.max(20, Math.round(c * 0.03)));
  if (n < 2) { status('The AI finds no smaller parts in that one. Use the Brush or Eraser to paint within it.', 3500); return; }
  let max = 0; for (let i = 0; i < P.length; i++) if (P[i] > max) max = P[i];
  if (max + n - 1 > 255) { status('Too many parts to split further.', 2500); return; }
  pushUndo();
  for (let i = 0; i < P.length; i++) if (P[i] === pid && sub[i] > 1) P[i] = max + sub[i] - 1;
  partsChanged(); status(`Split into ${n} parts.`, 2500);
}
// The two modes. Parts mode: taps act on the parts (one finger moves the picture); Paint mode: the usual tools.
function setMode(mode) {
  if (mode === S.mode) return;
  finishLast();
  if (status.timed) status(''); // (v10.5: a passing message about the last mode, e.g. Fade added…, goes with it)
  if (mode !== 'paint') openColours(false);
  if (S.mode === 'transfers') { S.trPlace = null; S.trMove = false; S.trAdd = false; }
  if (mode === 'parts' || mode === 'transfers') { if (S.mode === 'paint') S.paintTool = S.tool === 'none' ? S.paintTool : S.tool; S.mode = mode; setTool('none'); }
  else { S.mode = 'paint'; S.joinSel = 0; setTool(S.paintTool || 'fill'); }
  document.querySelectorAll('#modes button').forEach(b => b.classList.toggle('on', b.dataset.mode === S.mode));
  $('palette').classList.toggle('hidden', S.mode !== 'paint'); updateByParts();
  for (const id of ['ptools', 'parts-opts']) $(id).classList.toggle('hidden', S.mode !== 'parts');
  $('tr').classList.toggle('hidden', S.mode !== 'transfers');
  updateSelRow(); if (S.mode === 'paint') renderPalette(); if (S.mode === 'transfers') renderTransfers(); updateColTab();
  setPtool(S.mode === 'parts' ? S.ptool : S.ptool, true);
  updateOverlay(); draw();
  // the two panels differ in height: a picture that hasn't been moved or zoomed is fitted to the new space
  refitSoon();
}
function setPtool(t, keep) {
  if (!keep && t !== S.ptool) finishLast();
  S.ptool = t; S.joinSel = 0;
  document.querySelectorAll('[data-ptool]').forEach(b => b.classList.toggle('on', b.dataset.ptool === t));
  if (!brushTool()) S.cursor = null;
  updateToolOpts(); updateSelRow(); updateHint(); updateOverlay(); draw();
}
// The options row: brush size for brush-like tools; Snap / Keep other colours (or parts) for taps and brushes.
function updateToolOpts() {
  const parts = S.mode === 'parts', t = parts ? S.ptool : S.tool;
  $('brush-opt').classList.toggle('hidden', !brushTool());
  $('tool-opts').classList.toggle('hidden', S.tool === 'crop' || S.mode === 'transfers' || (parts ? !(t === 'brush' || t === 'erase' || t === 'pick') : !!S.byParts));
  $('protect-opt').classList.toggle('hidden', parts);
  $('give-opt').classList.toggle('hidden', !(parts && t === 'erase'));
}
function updatePartsCount() {
  const P = S.mini && S.mini.parts; let n = 0;
  if (P) { const seen = new Uint8Array(256); for (let i = 0; i < P.length; i++) seen[P[i]] = 1; for (let k = 1; k < 256; k++) n += seen[k]; }
  let un = 0; if (P && S.unnamedOnly) { const N = S.mini.partNames || {}, seen = new Uint8Array(256); for (let i = 0; i < P.length; i++) seen[P[i]] = 1; for (let k = 1; k < 256; k++) if (seen[k] && !N[k]) un++; }
  $('parts-count').textContent = P ? `${n} part${n === 1 ? '' : 's'}${S.unnamedOnly ? `, ${un} unnamed` : ''}` : 'no parts yet';
  $('btn-unnamed').disabled = !P; $('btn-unnamed').classList.toggle('on', !!S.unnamedOnly);
  $('btn-parts-more').disabled = !P;
  $('btn-tidy').disabled = !P || !!S.tidying;
  $('btn-namefrom').classList.toggle('hidden', !S.refN || !P); $('btn-namefrom').disabled = !!S.naming;
}
function newPartId() { // the lowest id not in use (ids go up to 255)
  const P = S.mini.parts, used = new Uint8Array(256); if (P) for (let i = 0; i < P.length; i++) used[P[i]] = 1;
  for (let k = 1; k < 256; k++) if (!used[k]) return k;
  return 0;
}
function partTap(ix, iy) {
  const w = S.orig.width, i = iy * w + ix, P = S.mini.parts, pid = P ? P[i] : 0;
  // v9.8: with no tool (or ✂ Split) a tap only chooses a part, so you can choose one, then ✂ Split and draw the line
  if (S.ptool === 'none' || S.ptool === 'split') {
    if (!P) { status('No parts yet: ✨ Find parts, or ✦ Pick them one by one.', 2500); return; }
    S.selPart = pid; updateSelRow(); updateOverlay(); draw();
    if (!pid) status('Nothing chosen.', 1200);
    else if (S.ptool === 'split') status('Now draw a line across it to cut it there (or ✨ Find subparts).', 2500);
    return;
  }
  if (S.ptool === 'pick') { // the AI outlines what's tapped; it becomes a new part (− Smaller / + Larger as usual)
    const id = newPartId(); if (!id) { status('Too many parts: join or remove some first.', 2500); return; }
    S.tapQueue = S.tapQueue.filter(q => q.kind !== 'more' || q.started);
    S.tapQueue.push({ kind: 'fill', layer: 'parts', x: (ix + 0.5) / w, y: (iy + 0.5) / S.orig.height, value: id }); runQueue(); return;
  }
  if (!pid) { status(S.ptool === 'brush' || S.ptool === 'erase' ? 'That\'s not in a part. Tap a part to choose it, or ＋ New part.' : P ? 'Tap a tinted part.' : 'No parts yet: ✨ Find parts, or ✦ Pick them one by one.', 2500); return; }
  if (S.ptool === 'name') { S.selPart = pid; updateOverlay(); draw(); openNameSheet(pid); return; }
  if (S.ptool === 'erase' || S.ptool === 'brush') { // a tap chooses the part to edit
    // v4.2: with the Eraser, a double tap on the chosen part removes it (a quick double tap on a part that wasn't
    // chosen only chooses it, so choosing can't remove a part by mistake)
    if (S.ptool === 'erase' && pid === S.selPart) {
      const now = performance.now(), lt = S.lastPartTap;
      if (lt && lt.pid === pid && now - lt.t < 450) { S.lastPartTap = null; removePart(pid); return; }
      S.lastPartTap = { pid, t: now }; status('Double-tap the chosen part to remove all of it (↶ undoes).', 1800); return;
    }
    S.lastPartTap = null;
    S.selPart = pid; updateSelRow(); updateOverlay(); draw(); return;
  }
  // join: the first part tapped is kept; each part tapped after it joins it
  if (!S.joinSel || S.joinSel === pid) { S.joinSel = S.joinSel === pid ? 0 : pid; status(S.joinSel ? 'Now tap the parts to join to it.' : 'Nothing chosen.', 2000); updateOverlay(); draw(); return; }
  pushUndo(); const olds = [partRole(pid), partRole(S.joinSel)].map(k => S.mini.roles[k - 1]);
  for (let k = 0; k < P.length; k++) if (P[k] === pid) P[k] = S.joinSel;
  // v8.9 (issue #8): the joined part is all one name and that name's colour. Before, it kept the first part's name but took
  // the colour most of it had (often the other part's), so name and colour disagreed.
  const was = partName(pid), keep = partName(S.joinSel) || was;
  if (keep) { (S.mini.partNames ||= {})[S.joinSel] = keep;
    const k = ensureRole(keep) + 1, L = S.mini.labels; if (k > 0) for (let i = 0; i < P.length; i++) if (P[i] === S.joinSel) L[i] = k; }
  if (S.selPart === pid) S.selPart = S.joinSel;
  partsChanged(); dropUnusedColours(olds); status(was && keep && lc(was) !== lc(keep) ? `Joined into “${keep}” (that part was “${was}”). Tap more parts to add them.` : 'Joined. Tap more parts to add them.', 2500);
}
function findSubparts() { // ✨ Find subparts: the AI breaks the chosen part into smaller parts
  const pid = S.selPart; if (!pid || !partSize(pid)) { status('Tap a part to choose it first.', 2000); return; }
  if (S.tapQueue.some(q => q.kind === 'parts')) { status('Still looking…', 1200); return; }
  S.tapQueue.push({ kind: 'parts', id: ++S.partsSeq, split: pid }); runQueue();
}
$('sel-x').onclick = () => { S.selPart = 0; S.lastPartTap = null; updateSelRow(); updateOverlay(); draw(); status('Nothing chosen: ✨ Find parts looks at the whole model.', 2200); };
$('sel-new').onclick = () => { const id = newPartId(); if (!id) { status('Too many parts: join or remove some first.', 2500); return; } S.selPart = id; if (S.ptool !== 'brush') setPtool('brush'); updateSelRow(); updateOverlay(); draw(); };
$('sel-del').onclick = () => removePart(S.selPart);
function removePart(id) {
  const P = S.mini.parts; if (!id || !P) return;
  finishLast(); pushUndo(); for (let k = 0; k < P.length; k++) if (P[k] === id) P[k] = 0;
  S.selPart = 0; partsChanged(); status('Part removed. ↶ undoes it.', 1800);
}
// 🏷 Name: a sheet with a text box and suggestions (names used on this model, its colours, names used before)
const NAME_EXTRA = ['Base rim', 'Face', 'Gloves', 'Boots', 'Cloak', 'Belt', 'Weapon', 'Shield', 'Gold', 'Silver', 'Wings', 'Pads'];
function recentNames() { try { return JSON.parse(localStorage.getItem('mp-part-names') || '[]'); } catch { return []; } }
function rememberName(n) { const r = recentNames().filter(x => x.toLowerCase() !== n.toLowerCase()); r.unshift(n); localStorage.setItem('mp-part-names', JSON.stringify(r.slice(0, 40))); }
function setPartName(pid, n) {
  const N = S.mini.partNames || (S.mini.partNames = {});
  if ((N[pid] || '') === n) return;
  pushUndo(); const old = n && S.mini.roles[partRole(pid) - 1];
  if (n) { N[pid] = n; rememberName(n); if (addProjName(S.project, n)) saveProject(S.project); // naming a part paints it in that name's colour
    const k = ensureRole(n) + 1, P = S.mini.parts, L = S.mini.labels;
    if (k > 0) for (let i = 0; i < P.length; i++) if (P[i] === pid) L[i] = k; } else delete N[pid];
  partsChanged(); if (old) dropUnusedColours([old]); status(n ? `Named “${n}”. Tap the next part.` : 'Name removed.', 1800);
}
function openNameSheet(pid) {
  const cur = partName(pid), seen = new Set(), list = [];
  const add = (n) => { if (n && !seen.has(n.toLowerCase())) { seen.add(n.toLowerCase()); list.push(n); } };
  const P = S.project, pnames = []; // v4.6: the project's names first (with their colours)
  if (P) { P.names.forEach(add); Object.keys(P.paint).forEach(add); pnames.push(...list.splice(0)); }
  Object.values(S.mini.partNames || {}).forEach(add); S.mini.roles.forEach(add); recentNames().forEach(add);
  DEFAULT_ROLES.forEach(add); NAME_EXTRA.forEach(add);
  openSheet(cur ? `Rename “${cur}”` : 'Name this part', (body) => {
    const row = h('<div class="row"><input id="pname-in" class="grow" maxlength="40" placeholder="e.g. Cloak, Skin, Gems"><button class="primary" id="pname-ok">✓</button></div>');
    body.appendChild(row);
    const inp = row.querySelector('input'); inp.value = cur;
    const done = (n) => { closeSheet(); setPartName(pid, (n || '').trim().slice(0, 40)); };
    row.querySelector('button').onclick = () => done(inp.value);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(inp.value); });
    const chipsOf = (names) => { const chips = h('<div class="chips name-chips"></div>');
      for (const n of names) { const k = projKey(P, n);
        const b = h(`<button class="chip">${k ? `<span class="sw" style="background:${P.paint[k].hex}"></span>` : ''}${esc(n)}</button>`); if (n === cur) b.classList.add('on'); b.onclick = () => done(n); chips.appendChild(b); }
      return chips; };
    pnames.sort(abc); list.sort(abc);
    if (pnames.length) { body.appendChild(h(`<p class="small">In the project <b>${esc(P.name)}</b> (its colours go with them):</p>`)); body.appendChild(chipsOf(pnames)); }
    body.appendChild(h(`<p class="small">${pnames.length ? 'Other names:' : 'Or tap one:'}</p>`));
    body.appendChild(chipsOf(list));
    if (cur) { const rm = h('<p><button class="danger">Remove the name</button></p>'); rm.querySelector('button').onclick = () => done(''); body.appendChild(rm); }
  });
}
// a colour for a part name (case aside, an existing one), with the default paint for that name if there is one
// In a colour photo, a new colour starts as the colour of the parts with that name in the photo (photoPaint).
// An existing default colour that nothing is painted with yet (and no scheme set) takes it too.
// v4.6: a name with a colour in the model's project gets that colour (before the photo's or a default one).
function ensureRole(n) {
  const m = S.mini, pk = projKey(S.project, n); let i = m.roles.findIndex(r => r.toLowerCase() === n.toLowerCase());
  if (i >= 0) {
    const r = m.roles[i], fresh = DEFAULT_ROLES.includes(r) && !m.schemeName && !m.labels.includes(i + 1) && !m.photoPaint?.[r];
    // (an existing colour is never replaced by the project's here: that undid changes not saved yet, v4.7; opening
    // the model brings the project's colours in. Only a default colour nothing's painted with yet takes it, once.)
    if (fresh) { const pp = pk ? clone(S.project.paint[pk]) : photoPaint(r);
      if (pp) { m.paint[r] = !pk && m.paint[r]?.pattern ? { ...pp, pattern: m.paint[r].pattern } : pp; (m.photoPaint ||= {})[r] = 1; leaveBase(r); } } // (keeping a pattern or blend added meanwhile)
    return i;
  }
  if (m.roles.length >= 250) return -1;
  if (pk) n = pk;
  m.roles.push(n); i = m.roles.length - 1;
  if (pk) { m.paint[n] = clone(S.project.paint[pk]); leaveBase(n); return i; }
  const pp = photoPaint(n);
  if (pp) { m.paint[n] = pp; (m.photoPaint ||= {})[n] = 1; }
  else if (!m.paint[n]) m.paint[n] = specFromPaint(paintByName(DEFAULT_PAINT[n]) || STARTER_PAINTS[(i * 7 + 3) % STARTER_PAINTS.length]);
  leaveBase(n); // (a colour given automatically isn't a change to ask about when leaving, v6.9)
  return i;
}
// The photo's colour of the parts named n (or, with none, of what's painted with colour n): the median colour of
// the pixels at the brightness the paint is drawn at (60% of the way up, as roleRefs), so painting it looks like the
// photo. null for a grey photo (fewer than 1 in 10 of the parts' pixels clearly coloured) or nothing to measure.
const METAL_WORDS = /metal|silver|gold|chain|mail|steel|iron|bronze|brass|copper|gilt|blade|sword|axe|rivet/i;
function photoPaint(n) {
  const m = S.mini, P = m.parts, D = S.orig && S.orig.data; if (!D) return null;
  const ln = n.toLowerCase(), N = m.partNames || {}, ids = new Uint8Array(256);
  let any = false; if (P) for (const [id, nm] of Object.entries(N)) if (nm.toLowerCase() === ln) { ids[id] = 1; any = true; }
  const ri = m.roles.indexOf(n) + 1, L = m.labels, px = [];
  for (let i = 0; i < L.length; i++) if (any ? ids[P[i]] : ri && L[i] === ri) px.push(i);
  if (px.length < 20 || !colourPhoto()) return null;
  const lab = px.map(i => rgbToLab(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]));
  const Ls = lab.map(c => c[0]).sort((a, b) => a - b), ref = Ls[Math.floor(Ls.length * 0.6)];
  let near = lab.filter(c => Math.abs(c[0] - ref) <= 5); if (near.length < 10) near = lab;
  const med = (k) => { const v = near.map(c => c[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const hex = labToHex(Math.max(15, ref), med(1), med(2)), [l, a, b] = hexToLab(hex);
  let best = null, bd = 1e9; for (const p of S.paints) { const q = hexToLab(p.hex), d = Math.hypot(q[0] - l, q[1] - a, q[2] - b); if (d < bd) { bd = d; best = p; } }
  return { name: best && bd < 8 ? '≈ ' + best.name : 'Photo colour', hex, metal: METAL_WORDS.test(n), wash: 0.5, highlight: 0.35, shade: 1 };
}
// Is this a colour photo? Judged on the parts (or the whole photo), once per photo.
function colourPhoto() {
  if (S.colourTok === S.sam.token && S.colourFor === S.orig) return S.colourIs;
  const D = S.orig.data, P = S.mini.parts, n = D.length / 4; let c = 0, t = 0;
  for (let i = 0; i < n; i += 7) { if (P && !P[i]) continue; const [, a, b] = rgbToLab(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]); t++; if (Math.hypot(a, b) > 18) c++; }
  S.colourTok = S.sam.token; S.colourFor = S.orig; S.colourIs = t > 0 && c >= 0.1 * t;
  return S.colourIs;
}
// 🏷 Paint parts by their names: each named part gets the colour of the same name (added if missing)
$('btn-byname').onclick = () => {
  const m = S.mini, P = m.parts, N = m.partNames || {}; if (!P) return;
  const ids = Object.keys(N).map(Number); if (!ids.length) return;
  finishLast(); pushUndo();
  const roleOf = new Uint8Array(256), added = [];
  for (const id of ids) {
    const n = N[id], had = m.roles.some(r => r.toLowerCase() === n.toLowerCase()), i = ensureRole(n);
    if (i < 0) continue; if (!had) added.push(n);
    roleOf[id] = i + 1;
  }
  const L = m.labels; for (let k = 0; k < L.length; k++) if (roleOf[P[k]]) L[k] = roleOf[P[k]];
  const cols = new Set(ids.map(id => roleOf[id]).filter(Boolean)).size;
  partsChanged(); status(`Painted ${ids.length} named part${ids.length === 1 ? '' : 's'} in ${cols} colour${cols === 1 ? '' : 's'}${added.length ? ` (new: ${added.join(', ')})` : ''}. ↶ undoes it.`, 4000);
};
document.querySelectorAll('#modes button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
document.querySelectorAll('[data-ptool]').forEach(b => b.addEventListener('click', () => setPtool(b.dataset.ptool === S.ptool ? 'none' : b.dataset.ptool)));
$('btn-parts').onclick = () => { if (chosenPartSize()) findSubparts(); else guessParts(); };
// ✨ Tidy edges: the worker pulls the parts' outlines onto the photo's edges (see tidyEdges in sam-worker.js)
function tidyEdgesNow(found) { // found: called by ✨ Find parts with the number of parts (no undo step of its own)
  if (!S.mini.parts) { status('No parts yet: ✨ Find parts, or ✦ Pick them.', 2000); return; }
  if (!S.sam.embedded) { status('One moment: the photo is still being analysed.', 2000); return; }
  finishLast();
  S.tidyId = (S.tidyId || 0) + 1; S.tidyVer = S.partsVer; S.tidyFound = found || 0;
  const parts = S.mini.parts.slice().buffer;
  const fig = S.figMask && S.figTok === S.sam.token && S.figMask.length === S.mini.parts.length ? S.figMask : null;
  samWorker().postMessage({ type: 'tidy', id: S.tidyId, token: S.sam.token, parts, fig }, [parts]);
  S.tidying = true; $('btn-tidy').disabled = true; status('Tidying edges…');
}
$('btn-tidy').onclick = () => tidyEdgesNow();
// v10.5 (UI review): Clear (all the parts) moved from beside the everyday buttons into ⋯
$('btn-parts-more').onclick = () => openSheet('Parts', (body) => {
  const menu = h('<div class="menu"><button id="btn-parts-clear" class="danger">🗑 Remove all the parts <span class="small">(the paint stays)</span></button></div>');
  menu.querySelector('button').onclick = () => { closeSheet(); clearParts(); }; body.appendChild(menu); });
function clearParts() {
  if (!S.mini.parts || !confirm('Remove all the parts? The paint stays.')) return;
  finishLast(); pushUndo(); S.mini.parts = null; S.mini.partNames = {}; S.joinSel = 0; S.selPart = 0; partsChanged(); status('Parts cleared.', 1500);
};

// ---------- view / drawing ----------
const cv = $('view');
function fitView() {
  if (!S.orig) return;
  const W = cv.clientWidth, H = cv.clientHeight, w = S.orig.width, h = S.orig.height;
  const s = Math.min(W / w, H / h) * 0.96;
  S.view = { s, x: (W - w * s) / 2, y: (H - h * s) / 2, fit: true };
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
  if (!S.hold && S.ovOn) ctx.drawImage(S.ovCv, 0, 0);
  if (S.crop) {
    const c = S.crop, x = Math.min(c.x0, c.x1), y = Math.min(c.y0, c.y1);
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    const w = S.orig.width, h = S.orig.height, cw = Math.abs(c.x1 - c.x0), ch = Math.abs(c.y1 - c.y0);
    ctx.fillRect(0, 0, w, y); ctx.fillRect(0, y + ch, w, h - y - ch); ctx.fillRect(0, y, x, ch); ctx.fillRect(x + cw, y, w - x - cw, ch);
    ctx.strokeStyle = '#e0a63a'; ctx.lineWidth = 2 / v.s; ctx.strokeRect(x, y, cw, ch);
    const hs = 14 / v.s; ctx.fillStyle = '#e0a63a'; // v8.5: the corners to drag
    for (const [cx, cy] of [[x, y], [x + cw, y], [x, y + ch], [x + cw, y + ch]]) ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
  }
  if (S.lassoShown && !S.hold) { // v8.5: the model's outline (outside darkened) and the one being drawn
    const w = S.orig.width, h = S.orig.height, K = S.mini && S.mini.keep;
    if (K && K.length > 2) { ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.rect(0, 0, w, h); K.forEach(([px, py], k) => k ? ctx.lineTo(px * w, py * h) : ctx.moveTo(px * w, py * h)); ctx.closePath(); ctx.fill('evenodd');
      ctx.strokeStyle = '#e0a63a'; ctx.lineWidth = 2 / v.s; ctx.beginPath(); K.forEach(([px, py], k) => k ? ctx.lineTo(px * w, py * h) : ctx.moveTo(px * w, py * h)); ctx.closePath(); ctx.stroke(); }
    if (S.lasso && S.lasso.length > 1) { ctx.strokeStyle = '#e0a63a'; ctx.lineWidth = 3 / v.s; ctx.setLineDash([8 / v.s, 6 / v.s]); ctx.beginPath(); S.lasso.forEach(([px, py], k) => k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.stroke(); ctx.setLineDash([]); }
  }
  if (S.nameSpots && S.mode === 'parts' && !S.hold) { // part names, at a fixed size on screen
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // v10.5 (UI review): a name that would sit on one already drawn is left out (the chosen part's first, then the
    // rest in order), so the names don't pile up into a jumble; zooming in shows more of them
    const put = [], W = cv.width / dpr, H = cv.height / dpr;
    for (const t of [...S.nameSpots].sort((a, b) => (b.id === S.selPart) - (a.id === S.selPart))) {
      const sx = v.x + t.x * v.s, sy = v.y + t.y * v.s, tw = ctx.measureText(t.name).width + 10;
      if (sx + tw / 2 < 0 || sx - tw / 2 > W || sy < -9 || sy > H + 9) continue;
      const bx = [sx - tw / 2 - 2, sy - 11, sx + tw / 2 + 2, sy + 11];
      if (t.id !== S.selPart && put.some(q => bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1])) continue;
      put.push(bx);
      ctx.fillStyle = t.id === S.selPart && S.ptool === 'name' ? 'rgba(224,166,58,.95)' : 'rgba(20,22,28,.78)';
      ctx.beginPath(); ctx.roundRect(sx - tw / 2, sy - 9, tw, 18, 9); ctx.fill();
      ctx.fillStyle = t.id === S.selPart && S.ptool === 'name' ? '#1b1406' : '#fff'; ctx.fillText(t.name, sx, sy + 0.5);
    }
    ctx.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * v.y);
  }
  const tsel = S.mode === 'transfers' && !S.hold && S.mini?.transfers?.[S.trSel];
  if (tsel) { // a dashed ring round the chosen transfer
    const W = S.orig.width, H = S.orig.height, r = tsel.size * Math.max(W, H) * 0.62 + 4 / v.s;
    ctx.lineWidth = 2 / v.s; ctx.setLineDash([6 / v.s, 5 / v.s]);
    for (const [col, off] of [['rgba(0,0,0,.6)', 1.5 / v.s], ['rgba(255,214,120,.95)', 0]]) {
      ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(tsel.x * W + off, tsel.y * H + off, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  const bc = blendCtx(); if (bc) { drawBlendHandles(ctx, bc, v, dpr); ctx.setTransform(dpr * v.s, 0, 0, dpr * v.s, dpr * v.x, dpr * v.y); }
  // brush outline while painting
  if (S.scribble && S.scribble.length > 1) { // the scribble being drawn
    ctx.lineWidth = 4 / v.s; ctx.lineCap = ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(224,166,58,.9)';
    ctx.beginPath(); S.scribble.forEach(([x, y], k) => k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
  }
  if (S.cursor && brushTool()) {
    const [cx, cy] = S.cursor, r = +$('brush-size').value / v.s / 2;
    ctx.lineWidth = 1.5 / v.s; ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  }
}
// the brush-like tool in use, if any: 'brush' or 'erase' (in either mode)
const brushTool = () => { const t = S.mode === 'parts' ? S.ptool : S.tool; return t === 'brush' || t === 'erase' ? t : null; };
const toImg = (cx, cy) => [(cx - S.view.x) / S.view.s, (cy - S.view.y) / S.view.s];
function zoomAt(cx, cy, k) {
  const v = S.view, s = Math.min(40, Math.max(0.05, v.s * k)); k = s / v.s;
  v.x = cx - (cx - v.x) * k; v.y = cy - (cy - v.y) * k; v.s = s; v.fit = false; draw();
}

// ---------- pointer input ----------
// Tap fill: tap = fill, drag = move. Brush: drag = paint. Eraser: tap = remove the piece, drag = rub out.
// Two fingers always pinch-zoom and move.
const ptrs = new Map();
let gest = null;
function localXY(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
const inImg = (ix, iy) => ix >= 0 && iy >= 0 && ix < S.orig.width && iy < S.orig.height;
cv.addEventListener('pointerdown', (e) => {
  if (!S.orig) return;
  cv.setPointerCapture(e.pointerId);
  const [x, y] = localXY(e);
  ptrs.set(e.pointerId, { x, y });
  if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    gest = { mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, v: { ...S.view } };
    // a second finger means zoom, not paint: undo the stroke the first finger just started
    if (S.stroke) { const st = S.stroke; S.stroke = null; strokeLayer(st.layer).set(st.before); dropUndo(); partsChanged(); }
    if (gest && gest.tr && gest.moved) { gest.tr.x = gest.t0[0]; gest.tr.y = gest.t0[1]; dropUndo(); requestPaint(); } // (and the transfer's slide)
    S.scribble = null;
    S.cursor = null;
    return;
  }
  if (ptrs.size > 2) return;
  // v4.9: a blend's handle under the finger is dragged
  const bh = blendHit(x, y); if (bh) { gest = { mode: 'blendh', h: bh, moved: false }; return; }
  // v4.4: with ◐ Original locked on, the picture only moves and zooms (taps and strokes do nothing)
  if (S.holdLock) { gest = { mode: 'tap', locked: true, x0: x, y0: y, moved: false, v: { ...S.view } }; return; }
  const [ix, iy] = toImg(x, y);
  if (S.tool === 'crop') { // v10.0 (owner): a corner (or a side) moves by as much as the finger does; anywhere else
    // one finger moves the picture and two zoom (v8.5's new box from outside / move from inside got in the way of that)
    const c = S.crop, v = S.view;
    if (c) { const cs = [[c.x0, c.y0, 'x0', 'y0'], [c.x1, c.y0, 'x1', 'y0'], [c.x0, c.y1, 'x0', 'y1'], [c.x1, c.y1, 'x1', 'y1']];
      let best = null, bd = 32; for (const k of cs) { const d = Math.hypot(v.x + k[0] * v.s - x, v.y + k[1] * v.s - y); if (d < bd) { bd = d; best = k; } }
      if (!best) { // a side: within 16 px of it, between the corners
        const X0 = v.x + Math.min(c.x0, c.x1) * v.s, X1 = v.x + Math.max(c.x0, c.x1) * v.s, Y0 = v.y + Math.min(c.y0, c.y1) * v.s, Y1 = v.y + Math.max(c.y0, c.y1) * v.s;
        const inX = x > X0 && x < X1, inY = y > Y0 && y < Y1, kx = c.x0 < c.x1, ky = c.y0 < c.y1;
        if (inY && Math.abs(x - X0) < 16) best = [0, 0, kx ? 'x0' : 'x1', null]; else if (inY && Math.abs(x - X1) < 16) best = [0, 0, kx ? 'x1' : 'x0', null];
        else if (inX && Math.abs(y - Y0) < 16) best = [0, 0, null, ky ? 'y0' : 'y1']; else if (inX && Math.abs(y - Y1) < 16) best = [0, 0, null, ky ? 'y1' : 'y0']; }
      if (best) { gest = { mode: 'cropc', kx: best[2], ky: best[3], at: [ix, iy], c0: { ...c }, moved: false }; return; } }
    gest = { mode: 'tap', locked: true, x0: x, y0: y, moved: false, v: { ...S.view } }; return;
  }
  if (S.tool === 'lasso') { gest = { mode: 'lasso', moved: false }; S.lasso = [[ix, iy]]; draw(); return; }
  const bt = brushTool();
  // The Eraser, and the Brush in Parts mode, wait to see if this is a tap (remove the piece / choose the part) or a drag
  const wait = bt === 'erase' || (bt === 'brush' && S.mode === 'parts');
  const scrib = S.mode === 'parts' && (S.ptool === 'pick' || S.ptool === 'split'); // ✦ Pick: a tap picks, a drag scribbles; ✂ Split: a drag cuts
  const mode = scrib ? 'swait' : wait ? 'wait' : bt || 'tap';
  gest = { mode, erase: bt === 'erase', x0: x, y0: y, moved: false, v: { ...S.view }, last: [ix, iy] };
  // v3.6: ✥ Move on: a drag anywhere slides the chosen transfer along with the finger (a tap still puts it there)
  const tsel = S.mode === 'transfers' && S.trMove && S.mini?.transfers?.[S.trSel];
  if (tsel) Object.assign(gest, { mode: 'trmove', tr: tsel, t0: [tsel.x, tsel.y] });
  if (mode === 'brush') {
    if (S.mode === 'paint' && !S.mini.roles.length) { status('Add a colour first', 2000); gest.mode = 'none'; return; }
    S.cursor = [ix, iy]; startStroke(ix, iy, false); strokeShow();
  }
});
cv.addEventListener('pointermove', (e) => {
  const [x, y] = localXY(e);
  if (!ptrs.has(e.pointerId) || !gest) {
    if (e.pointerType === 'mouse' && S.orig && brushTool()) { S.cursor = toImg(x, y); draw(); }
    return;
  }
  ptrs.set(e.pointerId, { x, y });
  if (gest.mode === 'pinch' && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const k = d / gest.d, v0 = gest.v;
    const s = Math.min(40, Math.max(0.05, v0.s * k)), kk = s / v0.s;
    S.view = { s, x: mx - (gest.mx - v0.x) * kk, y: my - (gest.my - v0.y) * kk, fit: false };
    draw(); return;
  }
  if (gest.mode === 'blendh') { gest.moved = true; dragBlend(gest.h, ...toImg(x, y)); return; }
  if (gest.mode === 'swait' && !gest.moved) {
    if (Math.hypot(x - gest.x0, y - gest.y0) < 8) return;
    gest.moved = true; gest.mode = 'scribble'; S.scribble = [gest.last];
  }
  if (gest.mode === 'scribble') { S.scribble.push(toImg(x, y)); draw(); return; }
  if (gest.mode === 'wait' && !gest.moved) {
    if (Math.hypot(x - gest.x0, y - gest.y0) < 6) return;
    gest.moved = true; gest.mode = 'brush';
    const [lx, ly] = gest.last; startStroke(lx, ly, gest.erase);
  }
  if (gest.mode === 'brush') {
    const [ix, iy] = toImg(x, y), [lx, ly] = gest.last;
    const steps = Math.max(1, Math.ceil(Math.hypot(ix - lx, iy - ly) / Math.max(1, +$('brush-size').value / S.view.s / 4)));
    for (let k = 1; k <= steps; k++) dab(lx + (ix - lx) * k / steps, ly + (iy - ly) * k / steps);
    gest.last = [ix, iy]; S.cursor = [ix, iy]; strokeShow(); return;
  }
  if (gest.mode === 'crop') { const [ix, iy] = toImg(x, y); S.crop.x1 = ix; S.crop.y1 = iy; draw(); return; }
  if (gest.mode === 'cropc') { const [ix, iy] = toImg(x, y), W = S.orig.width, H = S.orig.height, c0 = gest.c0;
    if (gest.kx) S.crop[gest.kx] = Math.max(0, Math.min(W, c0[gest.kx] + ix - gest.at[0])); if (gest.ky) S.crop[gest.ky] = Math.max(0, Math.min(H, c0[gest.ky] + iy - gest.at[1])); draw(); return; }
  if (gest.mode === 'cropm') { const [ix, iy] = toImg(x, y), c0 = gest.c0, W = S.orig.width, H = S.orig.height;
    const dx = Math.max(-Math.min(c0.x0, c0.x1), Math.min(W - Math.max(c0.x0, c0.x1), ix - gest.at[0])), dy = Math.max(-Math.min(c0.y0, c0.y1), Math.min(H - Math.max(c0.y0, c0.y1), iy - gest.at[1]));
    S.crop = { x0: c0.x0 + dx, y0: c0.y0 + dy, x1: c0.x1 + dx, y1: c0.y1 + dy }; draw(); return; }
  if (gest.mode === 'lasso') { S.lasso.push(toImg(x, y)); draw(); return; }
  if (gest.mode === 'trmove') {
    if (!gest.moved) { if (Math.hypot(x - gest.x0, y - gest.y0) < 8) return; gest.moved = true; finishLast(); pushUndo(); }
    const t = gest.tr, k = S.view.s;
    t.x = Math.max(0, Math.min(1, gest.t0[0] + (x - gest.x0) / k / S.orig.width));
    t.y = Math.max(0, Math.min(1, gest.t0[1] + (y - gest.y0) / k / S.orig.height));
    requestPaint(); draw(); return;
  }
  if (gest.mode === 'tap') {
    if (!gest.moved && Math.hypot(x - gest.x0, y - gest.y0) > 8) gest.moved = true;
    if (gest.moved) { S.view = { ...gest.v, x: gest.v.x + x - gest.x0, y: gest.v.y + y - gest.y0, fit: false }; draw(); }
  }
});
function strokeShow() { if (S.stroke && S.stroke.layer === 'parts') { updateOverlay(); draw(); } else requestPaint(); }
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (!gest) return;
  if (gest.mode === 'pinch') { if (ptrs.size === 0) gest = null; else gest = { mode: 'none' }; return; }
  if (gest.mode === 'brush') { endStroke(); if (e.pointerType !== 'mouse') S.cursor = null; draw(); }
  if (gest.mode === 'scribble') { const path = S.scribble; S.scribble = null; draw(); if (e.type === 'pointerup') { if (S.ptool === 'split') cutParts(path); else finishScribble(path); } }
  if (gest.mode === 'lasso') { const path = S.lasso; S.lasso = null; if (e.type === 'pointerup') setOutline(path); draw(); }
  if (gest.mode === 'crop' && Math.abs(S.crop.x1 - S.crop.x0) * S.view.s < 12 && Math.abs(S.crop.y1 - S.crop.y0) * S.view.s < 12) { const w = S.orig.width, h = S.orig.height; S.crop = { x0: w * 0.05, y0: h * 0.05, x1: w * 0.95, y1: h * 0.95 }; draw(); } // (a tap, not a box)
  if (gest.mode === 'blendh') { if (gest.moved) saveSoon(); gest = ptrs.size ? { mode: 'none' } : null; return; }
  if (gest.mode === 'trmove' && gest.moved) { if (e.type === 'pointercancel') { gest.tr.x = gest.t0[0]; gest.tr.y = gest.t0[1]; } requestPaint(); draw(); saveSoon(); }
  if ((gest.mode === 'tap' || gest.mode === 'wait' || gest.mode === 'swait' || gest.mode === 'trmove') && !gest.moved && !gest.locked && e.type === 'pointerup') {
    const [ix, iy] = toImg(gest.x0, gest.y0);
    if (inImg(ix, iy)) { S.tapAt = performance.now(); onTap(Math.floor(ix), Math.floor(iy)); }
  }
  if (ptrs.size === 0) gest = null;
}
cv.addEventListener('pointerup', endPtr);
cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && S.cursor && !ptrs.size) { S.cursor = null; draw(); } });
cv.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = localXY(e); zoomAt(x, y, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });

function onTap(ix, iy) {
  const w = S.orig.width, h = S.orig.height, x = (ix + 0.5) / w, y = (iy + 0.5) / h;
  if (S.mode === 'parts') { partTap(ix, iy); return; }
  if (S.mode === 'transfers') { if (S.trPlace || S.trMove) placeTransfer(x, y); else pickTransfer(x, y); return; }
  if (S.byParts) { openPartAt(ix, iy); return; }
  if (S.tool === 'erase') {
    if (!S.mini.labels[iy * w + ix] && !S.tapQueue.length) { status('Nothing painted there. Drag to rub out, or tap a painted bit.', 2200); return; }
    S.tapQueue = S.tapQueue.filter(q => q.kind !== 'more' || q.started);
    S.tapQueue.push({ kind: 'erase', x, y });
  } else if (S.tool === 'fill') {
    if (!S.mini.roles.length) { status('Add a colour first', 2000); return; }
    S.tapQueue = S.tapQueue.filter(q => q.kind !== 'more' || q.started); // a new tap: stop looking for more sizes
    S.tapQueue.push({ kind: 'fill', x, y, value: S.active + 1 });
  } else if (S.tool === 'none') status('Nothing chosen: drag to move. Choose a tool to paint.', 2000);
  else return;
  runQueue();
}

// Paint mode on a model with parts: a tap opens that part's colour (openPartAt; before v5.0 it painted the part). The drawing
// tools (Tap fill, Brush, Eraser, Snap, Keep other colours) are hidden then: changing what's in a part is done in Parts.
function hasParts() { const P = S.mini && S.mini.parts; if (!P || P.length !== S.mini.labels.length) return false; for (let i = 0; i < P.length; i++) if (P[i]) return true; return false; }
function updateByParts() {
  const on = !!S.mini && S.mode === 'paint' && hasParts();
  if (on && S.tool !== 'fill' && S.tool !== 'crop') setTool('fill');
  if (on !== !!S.byParts) { S.byParts = on; updateToolOpts(); updateHint(); }
  $('tools').classList.toggle('hidden', S.mode !== 'paint' || on);
}
// v5.0: paint mode on a model with parts: a tap opens the tapped part's colour below (it no longer paints the part with
// the chosen colour). An unpainted part gets a colour of its own first. The editor then offers "This part:" to move it to
// another colour (or one of its own), and ⧉ Copy / 📋 Paste to copy a whole colour set-up between parts.
function partRole(id) { // the colour (role index + 1) most of part id has, 0 = unpainted
  const m = S.mini, P = m.parts, L = m.labels, c = new Uint32Array(256); if (!P || !id) return 0;
  for (let i = 0; i < P.length; i++) if (P[i] === id) c[L[i]]++;
  let b = 0, bn = 0; for (let v = 0; v < 256; v++) if (c[v] > bn) { bn = c[v]; b = v; } return b;
}
function partsIn(k) { // the part ids painted with colour k (role index + 1)
  const m = S.mini, P = m.parts, L = m.labels; if (!P || !k) return [];
  const c = new Uint32Array(65536); for (let i = 0; i < P.length; i++) if (P[i]) c[(P[i] << 8) | L[i]]++;
  const out = [];
  for (let id = 1; id < 256; id++) { let b = -1, bn = 0; for (let v = 0; v < 256; v++) { const n = c[(id << 8) | v]; if (n > bn) { bn = n; b = v; } } if (b === k) out.push(id); }
  return out;
}
function uniqueRole(base) {
  const has = (n) => S.mini.roles.some(r => r.toLowerCase() === n.toLowerCase());
  if (!has(base)) return base; let i = 2; while (has(`${base} ${i}`)) i++; return `${base} ${i}`;
}
function relabelPart(id, k) { const m = S.mini, P = m.parts, L = m.labels; for (let i = 0; i < P.length; i++) if (P[i] === id) L[i] = k; }
// v9.8 (owner): when a part moves to another colour, its old colour goes if nothing uses it any more (painted nowhere on the
// model, no part named after it, not in the model's scheme, not just added), so the colours don't fill up with the
// "Colour 7"s left over from finding parts. Call after the labels are final, with the old colours' names. ↶ brings it back.
function dropUnusedColours(names) {
  const m = S.mini; let gone = 0;
  const named = new Set(Object.values(m.partNames || {}).map(lc)), sc = m.schemeId && S.schemes.find(x => x.id === m.schemeId);
  const inScheme = (r) => !!sc && Object.keys(sc.roles || {}).some(x => lc(x) === lc(r));
  for (const r of new Set(names.filter(Boolean))) {
    const k = m.roles.indexOf(r) + 1; if (!k || r === S.keepRole || named.has(lc(r)) || inScheme(r) || m.labels.includes(k)) continue;
    if (!gone) finishLast();
    m.roles.splice(k - 1, 1); delete m.paint[r]; gone++;
    const L = m.labels; for (let i = 0; i < L.length; i++) if (L[i] > k) L[i]--;
    if (S.active >= k) S.active = Math.max(0, S.active - 1); if (S.edRole === r) S.edRole = null;
  }
  if (gone) { S.taps = []; renderPalette(); updateOverlay(); requestPaint(); saveSoon(); }
  return gone;
}
function nameAfterColour(id, n) { // names are colours: a named part moved to another colour takes that colour's name
  if (!partName(id)) return; S.mini.partNames[id] = n; if (addProjName(S.project, n)) saveProject(S.project);
}
function openPartAt(ix, iy) {
  const m = S.mini, w = S.orig.width, id = m.parts[iy * w + ix];
  // v9.7 (owner): a tap off the parts chooses nothing: no colour, no paint editor, no fade points over the picture
  if (!id) { S.tapPart = 0; S.noSel = true; renderPalette(); updateHint(); updateOverlay(); requestAnimationFrame(draw);
    status('Nothing chosen. Tap a part to see its colour (to make that spot a part: 🧩 Parts, ✦ Pick).', 2500); return; }
  S.tapPart = id; S.noSel = false;
  let k = partRole(id); const nm = partName(id), what = nm ? `“${nm}”` : 'That part';
  if (!k) { // not painted yet: give it a colour (its name's, or a new one with the photo's colour)
    if (m.roles.length >= 250) { status('That is the most colours a miniature can have.', 2500); return; }
    finishLast(); pushUndo();
    let i = nm ? ensureRole(nm) : -1;
    if (i < 0) { const n = uniqueRole('Colour ' + (m.roles.length + 1)); m.roles.push(n); i = m.roles.length - 1; S.keepRole = n; }
    k = i + 1; relabelPart(id, k);
    const n = m.roles[i]; if (!m.paint[n] || !nm) { m.paint[n] = photoPaint(n) || m.paint[n] || specFromPaint(STARTER_PAINTS[(i * 7 + 3) % STARTER_PAINTS.length]); leaveBase(n); }
    S.active = i; S.edRole = null; partsChanged(); updateHint();
    status(`${what} wasn't painted: it's now “${n}”. Choose its paint below.`, 3000);
  } else { S.active = k - 1; S.edRole = null; renderPalette(); updateHint();
    status(`${what}: ${m.roles[k - 1]}`, 1200); }
  updateOverlay(); requestAnimationFrame(draw);
}
// the colour clipboard (kept between models)
function getClip() { if (S.clip === undefined) { try { S.clip = JSON.parse(localStorage.getItem('mp-clip') || 'null'); } catch { S.clip = null; } if (S.clip) blendToFade(S.clip.spec); } return S.clip; }
function setClip(c) { S.clip = c; try { localStorage.setItem('mp-clip', JSON.stringify(c)); } catch {} }

// ---------- tools & panel UI ----------
// Tapping the chosen tool again chooses nothing: then one finger moves the picture (instead of two).
document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool === S.tool ? 'none' : b.dataset.tool)));
// v10.5 (UI review): help text that took room for good sits behind ⓘ (v10.6: folded to start with; ⓘ opens or shuts it)
const tipsHidden = new Set(JSON.parse(localStorage.getItem('mp-tips') || '[]'));
const saveTips = () => localStorage.setItem('mp-tips', JSON.stringify([...tipsHidden]));
const tipsOpen = new Set(JSON.parse(localStorage.getItem('mp-tips-open') || '[]'));
function infoTip(text, key) {
  const el = h(`<div class="itip"><button class="ibtn" title="Help: show or hide" aria-label="Help">ⓘ</button><div class="small itxt">${text}</div></div>`);
  el.classList.toggle('open', tipsOpen.has(key)); // (v10.6: they start folded, just the ⓘ; open or shut as last left)
  el.querySelector('.ibtn').onclick = () => { const o = !el.classList.contains('open'); el.classList.toggle('open', o);
    if (o) tipsOpen.add(key); else tipsOpen.delete(key); localStorage.setItem('mp-tips-open', JSON.stringify([...tipsOpen])); };
  return el;
}
const HINTS = {
  part: () => '', // (v11.3: no tip here: the 🎨 Colours tab and the picture say it)
  fill: () => `Tap a part to paint it <b>${esc(activeName())}</b>. Tapping a colour replaces it. Drag to move, pinch to zoom.`,
  brush: () => `Drag to paint <b>${esc(activeName())}</b>. Two fingers move and zoom.`,
  erase: () => 'Tap a painted bit to remove it, or drag to rub out. Two fingers move and zoom.',
  crop: () => '',
  lasso: () => '',
  none: () => 'Nothing chosen: drag to move the picture, pinch to zoom. Tap a tool to paint again.',
};
const PHINTS = {
  pick: 'Tap something, or scribble along it, to make it a part (− Smaller / + Larger to adjust). Or ✨ Find parts to let the AI find them all.',
  split: 'Tap a part to choose it, then draw a line across it to cut it in two there (only the chosen part is cut). ✨ Find subparts breaks the chosen part into smaller parts (a few seconds).',
  join: 'Tap a part, then the parts to join to it.',
  name: 'Tap a part to name it. Give parts the names of colours (Armour, Skin…) and in 🎨 Paint, 🏷 Paint parts by their names paints them all at once.',
  brush: 'Tap a part to choose it, then drag to add to it. A stroke takes over the part it starts on, or (started inside the chosen part) the first part it goes into, and areas in no part; never more. ＋ New part to draw a new one.',
  erase: 'Tap a part to choose it, then drag to rub out of it (other parts are left alone; with "Give to the part next to it", the part next door takes it over).',
  none: 'No tool: tap a part to choose it (then ✂ Split, 🖌 Brush… work on it), drag to move the picture, pinch to zoom.',
};
const activeName = () => S.mini && S.mini.roles[S.active] || '';
function setTool(t) {
  if (S.mode === 'parts' && t !== 'none' && t !== 'crop' && t !== 'lasso') setMode('paint'); // a paint tool (e.g. after cropping)
  if (t !== S.tool) finishLast();
  S.tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  updateToolOpts();

  $('crop-bar').classList.toggle('hidden', t !== 'crop');
  $('lasso-bar').classList.toggle('hidden', t !== 'lasso');
  if (t !== 'crop' && S.crop) { S.crop = null; draw(); }
  if (t === 'crop' && !S.crop && S.orig) { const w = S.orig.width, h = S.orig.height; S.crop = { x0: w * 0.05, y0: h * 0.05, x1: w * 0.95, y1: h * 0.95 }; draw(); } // (v8.5: a box to start from, with corners to drag)
  if (t !== 'lasso' && S.lasso) S.lasso = null;
  if (t === 'lasso' || S.lassoShown) { S.lassoShown = t === 'lasso'; draw(); }
  if (!brushTool()) S.cursor = null;
  cv.style.cursor = t === 'none' ? 'grab' : '';
  updateHint();
}
// v10.5 (UI review): the tool's tip shows until its ⓘ is tapped (remembered, for that tool); then ⓘ on the picture shows it
function updateHint() {
  const key = S.mode === 'transfers' ? '' : S.mode === 'parts' ? 'p:' + S.ptool : 'h:' + (S.byParts && S.tool === 'fill' ? 'part' : S.tool);
  const html = !key ? '' : S.mode === 'parts' ? (PHINTS[S.ptool] || '') : (HINTS[key.slice(2)] || (() => ''))();
  const shut = tipsHidden.has('hint:' + key); S.hintKey = key;
  $('hint').innerHTML = html && !shut ? `<div class="itip open"><button class="ibtn" title="Hide this tip (ⓘ on the picture shows it again)" aria-label="Hide this tip">ⓘ</button><div class="small itxt">${html}</div></div>` : '';
  $('hint').classList.toggle('hidden', !html || shut);
  $('btn-tip').classList.toggle('hidden', !html || !shut || !S.mini);
  const b = $('hint').querySelector('.ibtn'); if (b) b.onclick = () => { tipsHidden.add('hint:' + key); saveTips(); updateHint(); };
}
$('btn-tip').onclick = () => { tipsHidden.delete('hint:' + S.hintKey); saveTips(); updateHint(); };
function updateLastBar() {
  const t = S.last;
  $('last-bar').classList.toggle('hidden', !t);
  if (!t) return;
  const n = t.kind === 'fill' ? t.masks.length : t.cands.length;
  $('last-info').innerHTML = t.layer === 'parts' ? 'New part' : t.kind === 'fill'
    ? `<span class="sw" style="background:${S.mini.paint[roleName(t.value)]?.hex || 'transparent'}"></span> Painted <b>${esc(roleName(t.value))}</b>`
    : `Removed <b>${esc(roleName(t.under))}</b>`;
  if (n > 1) $('last-info').innerHTML += ` <span class="small">size ${t.idx + 1}/${n}${t.pending ? ' · finding more…' : ''}</span>`;
  $('last-smaller').textContent = t.kind === 'fill' ? '− Smaller' : '− Less';
  $('last-larger').textContent = t.kind === 'fill' ? '+ Larger' : '+ More';
  $('last-smaller').disabled = t.idx <= 0 && (t.kind !== 'fill' || t.noSmaller || !!t.wantSmaller);
  $('last-larger').disabled = t.idx >= n - 1;
}
$('last-smaller').onclick = () => stepLast(-1);
$('last-larger').onclick = () => stepLast(1);
$('last-undo').onclick = doUndo;
$('last-ok').onclick = finishLast;
$('btn-unnamed').onclick = () => { S.unnamedOnly = !S.unnamedOnly; updateOverlay(); draw();
  if (S.unnamedOnly) status('Striped: parts without a name. 🏷 Name, then tap one to name it.', 2500); };
$('outlines').onchange = (e) => { S.outlines = e.target.checked; updateOverlay(); draw(); };
$('btn-undo').onclick = doUndo;
$('btn-redo').onclick = doRedo;
// ⛶ Full screen (v3.8): hides the browser's bars. Browsers only allow it from a tap, so once it's been switched on it
// comes back with the first tap after the app opens (until it's switched off with the button).
{ const el = document.documentElement, ok = !!(document.fullscreenEnabled && el.requestFullscreen);
  const isFull = () => !!document.fullscreenElement;
  const enter = () => el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  const show = () => { $('btn-full').textContent = isFull() ? '🗗' : '⛶'; $('btn-full').title = isFull() ? 'Leave full screen' : 'Full screen'; };
  const toggle = () => { if (isFull()) { localStorage.removeItem('mp-full'); document.exitFullscreen().catch(() => {}); } else { localStorage.setItem('mp-full', '1'); enter(); } };
  if (ok) {
    $('btn-full').classList.remove('hidden'); $('btn-full-empty').classList.remove('hidden');
    $('btn-full').onclick = toggle; $('btn-full-empty').onclick = () => { if (!isFull()) toggle(); };
    document.addEventListener('fullscreenchange', show);
    if (localStorage.getItem('mp-full') && !matchMedia('(display-mode: standalone)').matches) document.addEventListener('pointerup', (e) => { if (!isFull() && !e.target.closest('#btn-full,#btn-full-empty')) enter(); }, { once: true, capture: true });
  }
}
const hold = $('btn-hold');
// ◐ Original: hold to see the photo. v4.3: held a moment (0.8 s since v4.4) it locks on (🔒) until it's tapped again,
// anything below or above the picture is touched, or a key is pressed; v4.4: the picture can still be moved and zoomed.
const HOLD_LOCK_MS = 800;
function holdOff() { clearTimeout(S.holdTimer); S.holdLock = false; S.hold = false; hold.classList.remove('holding', 'locked'); hold.textContent = '◐ Original'; draw(); }
hold.addEventListener('pointerdown', (e) => { e.preventDefault();
  if (S.holdLock) { S.holdTap = true; holdOff(); return; } // (the tap that unlocks it)
  S.hold = true; hold.classList.add('holding'); draw();
  clearTimeout(S.holdTimer);
  S.holdTimer = setTimeout(() => { if (!S.hold) return; S.holdLock = true; hold.classList.remove('holding'); hold.classList.add('locked');
    hold.textContent = '🔒 Original'; status('Showing the original: move and zoom as you like; tap 🔒 Original (or anything below) to go back', 2500); }, HOLD_LOCK_MS);
});
for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) hold.addEventListener(ev, () => {
  if (S.holdTap) { S.holdTap = false; return; }
  if (S.hold && !S.holdLock) holdOff(); });
// anything else unlocks it (and still does what it does)
document.addEventListener('pointerdown', (e) => { if (S.holdLock && !hold.contains(e.target) && e.target !== cv) holdOff(); }, true);
document.addEventListener('keydown', (e) => { if (S.holdLock && e.key.toLowerCase() !== 'o') holdOff(); }, true); // (O toggles it: see the shortcuts)
// v9.2 (issue #13): keyboard shortcuts (not while typing in a box). ? lists them.
const SHORTCUTS = [['O', 'Original photo on / off'], ['Tab / Shift+Tab', 'Next / previous mode (🧩 Parts, 🎨 Paint, ⭐ Transfers)'],
  ['Ctrl+Z', 'Undo'], ['Ctrl+Y / Ctrl+Shift+Z', 'Redo'], ['[ / ]', 'Previous / next colour (🎨 Paint)'], ['− / +', 'Smaller / larger (after a tap)'], ['Enter', 'Done (✓) with the last tap'],
  ['Esc', 'Close a sheet; cancel crop or outline; choose no tool'], ['0', 'Fit the picture to the screen'],
  ['T  B  E', '🎨 Paint: Tap fill, Brush, Eraser'], ['P  S  J  N  B  E', '🧩 Parts: Pick, Split, Join, Name, Brush, Eraser'], ['?', 'This list']];
function shortcutsSheet() { openSheet('⌨ Keyboard shortcuts', (b) => b.appendChild(h(`<table class="keys small">${SHORTCUTS.map(([k, d]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(d)}</td></tr>`).join('')}</table>`))); }
document.addEventListener('keydown', (e) => {
  const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
  if (e.altKey) return;
  const k = e.key, sheetOpen = !$('sheet').classList.contains('hidden');
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z' && !e.shiftKey) { if (!sheetOpen && S.mini) { e.preventDefault(); doUndo(); } return; }
  if ((e.ctrlKey || e.metaKey) && (k.toLowerCase() === 'y' || (k.toLowerCase() === 'z' && e.shiftKey))) { if (!sheetOpen && S.mini) { e.preventDefault(); doRedo(); } return; }
  if (e.ctrlKey || e.metaKey) return;
  if (k === 'Escape') { if (sheetOpen) { closeSheet(); return; } if (S.tool === 'crop' || S.tool === 'lasso') { setTool(S.mode === 'parts' ? 'none' : 'fill'); return; }
    if (S.mode === 'parts' && S.ptool !== 'none') setPtool('none'); else if (S.mode === 'paint' && S.tool !== 'none') setTool('none'); return; }
  if (k === '?') { shortcutsSheet(); return; }
  if (sheetOpen || !S.mini || !$('home').classList.contains('hidden') || !$('title').classList.contains('hidden')) return;
  const lk = k.length === 1 ? k.toLowerCase() : k;
  if (lk === 'o') { if (S.holdLock || S.hold) holdOff(); else { S.hold = true; S.holdLock = true; hold.classList.add('locked'); hold.textContent = '🔒 Original'; draw(); } return; }
  if (k === 'Tab') { e.preventDefault(); const M = ['parts', 'paint', 'transfers'], i = M.indexOf(S.mode); setMode(M[(i + (e.shiftKey ? 2 : 1)) % 3]); return; }
  if (lk === '0') { fitView(); return; }
  if (lk === '-' || lk === '_') { if (S.last) stepLast(-1); return; }
  if (lk === '+' || lk === '=') { if (S.last) stepLast(1); return; }
  if (k === 'Enter') { if (S.last) finishLast(); return; }
  if ((lk === '[' || lk === ']') && S.mode === 'paint' && S.mini.roles.length) { const n = S.mini.roles.length; setActive((S.active + (lk === ']' ? 1 : n - 1)) % n); return; }
  if (S.mode === 'paint') { const tk = { t: 'fill', b: 'brush', e: 'erase' }[lk]; if (tk && !S.byParts) setTool(tk); return; }
  if (S.mode === 'parts') { const pk = { p: 'pick', s: 'split', j: 'join', n: 'name', b: 'brush', e: 'erase' }[lk]; if (pk) setPtool(pk); }
});
hold.addEventListener('contextmenu', e => e.preventDefault());

function addRole() {
  if (S.mini.roles.length >= 250) { alert('That is the most colours a miniature can have.'); return null; }
  const n = (prompt('Name of the new colour (e.g. Gems, Tabard, Trim):') || '').trim();
  if (!n) return null;
  if (!S.mini.roles.includes(n)) S.mini.roles.push(n);
  const i = S.mini.roles.indexOf(n); S.keepRole = n;
  if (!S.mini.paint[n]) S.mini.paint[n] = specFromPaint(paintByName(DEFAULT_PAINT[n]) || STARTER_PAINTS[(i * 7 + 3) % STARTER_PAINTS.length]);
  setActive(i); saveSoon();
  return n;
}
function setActive(i) {
  S.active = i; S.noSel = false;
  renderPalette(); updateHint();
}

// Which colours the palette shows: once parts have names, only the colours of those names and colours in use (the
// others, like defaults or a scheme's extra colours, stay in the model but out of the way); before that, all of them.
// 1 = shown (a part name, or every colour while no part has a name), 2 = shown after them as "Also painted", 0 = hidden
function shownRoles(m, used) {
  const names = new Set(Object.values(m.parts && m.partNames || {}).map(n => n.toLowerCase()));
  return m.roles.map((r, i) => !names.size || names.has(r.toLowerCase()) ? 1 : used[i + 1] || r === S.keepRole ? 2 : 0); // keepRole: just added with + Colour
}
// The colour palette: tap a colour to paint with it; tap the chosen one again to change its paint.
// v7.3: the colours under the picture: hold and drag to reorder, hold and let go to select (listeners added once)
dragSort($('chips'), '.chip.pal', (names) => { const p = S.mini && projById(S.mini.projectId); if (p) setOrder(p, names); }, (n) => S.palUI?.toggle(n));
// v7.1: what's done in the paint editor counts as a change to the colour, which goes to the rest of its group
for (const ev of ['pointerdown', 'input', 'change', 'click', 'keydown']) $('pe').addEventListener(ev, () => { S.grpAt = performance.now(); }, true);
function renderPalette() {
  const m = S.mini, box = $('chips');
  box.innerHTML = '';
  if (!m) return;
  const proj = projById(m.projectId);
  if (!S.palSel || S.palSel.mid !== m.id) S.palSel = { mid: m.id, set: new Set() };
  for (const n of [...S.palSel.set]) if (!m.roles.some(r => lc(r) === baseOf(n))) S.palSel.set.delete(n);
  if (S.active >= m.roles.length) S.active = Math.max(0, m.roles.length - 1);
  if (m.parts && m.partNames) for (const n of new Set(Object.values(m.partNames))) ensureRole(n); // (names given before v2.5)
  const used = new Uint8Array(256);
  for (const v of m.labels) used[v] = 1;
  const shown = shownRoles(m, used);
  if (!shown[S.active]) { const i = shown.findIndex(v => v === 1); if (i >= 0) S.active = i; else { const j = shown.findIndex(v => v); if (j >= 0) S.active = j; } }
  const byName = (x, y) => byOrder(projById(m.projectId), m.roles[x], m.roles[y]); // (v7.0: the project's colour order, set by dragging on the project screen)
  const order = [...m.roles.keys()].filter(i => shown[i] === 1).sort(byName).concat([...m.roles.keys()].filter(i => shown[i] === 2).sort(byName));
  const none = S.noSel && S.byParts; // (v9.7: a tap off the parts chose nothing)
  order.forEach((i) => { const r = m.roles[i];
    // v9.8: no "Other colours:" label (the owner took them for spare parts); those colours just follow the named ones
    const p = m.paint[r];
    const b = document.createElement('button');
    b.className = 'chip pal' + (i === S.active && !none ? ' on' : '') + (used[i + 1] ? ' used' : ''); b.dataset.n = r;
    b.innerHTML = `<span class="sw" style="background:${p ? p.hex : UNPAINTED_BG}"></span>${esc(r)}`;
    b.onclick = (e) => { if (proj && (e.shiftKey || e.ctrlKey || e.metaKey || S.palSel.set.size)) { S.palUI.toggle(r); return; } openColours(false); if (i !== S.active || none) setActive(i); };
    // v10.2: its pattern's Colour 2 and what it fades to, to group on their own (tap to select); v10.5: joined on to it
    const subs = proj && p ? subChips(r, p, 'pal-sub') : [];
    // v11.1 (the owner): a tap on a fade / ◆2 tag opens that paint; holding it selects it to group, as for a colour
    for (const c2 of subs) { const want = SUB_TAB[subOf(c2.dataset.n)];
      c2.onclick = (e) => { if (e.shiftKey || e.ctrlKey || e.metaKey || S.palSel.set.size) { S.palUI?.toggle(c2.dataset.n); return; }
        openColours(false); S.peWant = want; if (i === S.active && !none && S.edRole === r && S.edMini === m) { S.peWant = null; S.edShow?.(want); } else setActive(i); };
      holdSel(c2, () => S.palUI?.toggle(c2.dataset.n)); }
    box.appendChild(chipUnit(b, subs));
  });
  // v7.3: hold a colour and drag to change the order, or hold and let go (or shift-click) to select it for 🔗 Group,
  // as on the project screen
  $('pal-grp')?.remove();
  if (proj) { const ui = S.palUI = groupUI(proj, S.palSel.set, box, (n) => S.palSel.set.size ? 'Tap to select or deselect' : n === lc(m.roles[S.active]) ? 'Its paint is below' : S.byParts ? 'Show its paint' : 'Paint with it', renderPalette);
    ui.bar.id = 'pal-grp'; box.after(ui.bar); ui.view(); } else S.palUI = null;
  const nb = document.createElement('button'); nb.className = 'chip'; nb.textContent = '+ Colour';
  nb.onclick = addRole;
  box.appendChild(nb);
  // v3.5: one row of colours while they fit (two rows, scrolling sideways, once there are more)
  box.classList.remove('two'); if (box.scrollWidth > box.clientWidth + 4) box.classList.add('two');
  // the chosen colour's paint editor, always shown under the colours (rebuilt when another colour is chosen)
  const r = m.roles[S.active];
  if (!r || none) $('cd-part').replaceChildren(); // (v11.3: the part's line, in the colours list)
  if (!r) { $('pe').innerHTML = '<div class="small">Add a colour to start.</div>'; S.edRole = null; }
  else if (none) { $('pe').innerHTML = '<div class="small pe-none">Nothing chosen: tap a part, or a colour above, to see its paint.</div>'; S.edRole = null; }
  else if (S.edRole !== r || S.edMini !== m) openPaintEditor(r);
  else S.edView?.(); // (its paint may have changed elsewhere, e.g. a part's name took the photo's colour)
  $('btn-byname').classList.toggle('hidden', !namesToPaint(m));
  if (S.trMini !== m || !$('tr').children.length || S.trScheme !== m.schemeId) renderTransfers(); // (v7.1: and when the scheme changes: transfers belong to schemes)
  updateByParts();
  $('scheme-name').textContent = m.schemeName ? `Scheme: ${m.schemeName}` : '';
  updateColTab();
}
// v11.1 (the owner: not everything at once; the colours to one side, rolled up): the colours are a list that rolls out
// over the left of the picture from a tab there (which shows the colour chosen); a tap on one paints with it and rolls
// the list up, a hold selects it to 🔗 group (the list stays out while colours are selected)
const SUB_TAB = { '#2': 'colour2', '#f': 'fade', '#2f': 'fade2' };
function openColours(o = true) {
  const d = $('cdrawer'); if (!d) return;
  if (!o && S.palSel?.set.size) { S.palSel.set.clear(); S.palUI?.view(); }
  d.classList.toggle('hidden', !o); updateColTab();
}
function updateColTab() {
  const t = $('btn-cols'); if (!t) return;
  const show = S.mode === 'paint' && !!S.mini && $('cdrawer').classList.contains('hidden');
  t.classList.toggle('hidden', !show); $('stage').classList.toggle('hastab', show); if (!show) return;
  const n = $('chips').querySelectorAll('.chip.pal').length, r = S.edRole && S.edMini === S.mini ? S.edRole : null, p = r && S.mini.paint[r];
  const sub = { colour2: ' ◆2', fade: ' fade', fade2: ' ◆2 fade' }[S.peTab] || '', o = !p ? null : sub === ' ◆2' ? p.pattern : sub === ' fade' ? p.fade : sub ? p.pattern?.fade : p;
  t.innerHTML = r ? `<span class="sw" style="background:${(o || p)?.hex || UNPAINTED_BG}"></span><b>${esc(r)}${sub}</b> <span class="dim">· ${n} ▸</span>` : `🎨 <b>Colours</b> <span class="dim">· ${n} ▸</span>`;
}
$('btn-cols').onclick = () => openColours(true);
$('cd-close').onclick = () => openColours(false);
$('cdrawer').addEventListener('click', (e) => { if (e.target === $('cdrawer')) openColours(false); }); // (a tap beside the list)
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('cdrawer').classList.contains('hidden')) { e.stopPropagation(); e.preventDefault(); openColours(false); } }, true);
// a hold (0.4 s, without moving) on el calls fn, and the tap that ends it is dropped
// (v11.3) In-app dropdown in place of the phone's own: the <select> stays (hidden) and keeps the value and change events;
// a button shows the choice and opens a list with the option groups as headings. Call sel.fsSync() after changing its options.
function fancySelect(sel) {
  if (sel.fsSync) return sel;
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'fsel ' + (sel.className || '').replace(/\bhidden\b/, '');
  btn.title = sel.title || ''; sel.classList.add('fsel-native'); sel.tabIndex = -1; sel.after(btn);
  const sync = () => { const o = sel.selectedOptions[0]; btn.textContent = o ? o.textContent : ''; btn.classList.toggle('hidden', sel.classList.contains('hidden')); };
  sel.fsSync = sync; sel.addEventListener('change', sync);
  btn.onclick = (e) => {
    e.stopPropagation(); document.querySelector('.fsel-pop')?.remove();
    const pop = document.createElement('div'); pop.className = 'fsel-pop';
    const add = (o) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = o.textContent; b.disabled = o.disabled;
      if (o.selected) b.className = 'on'; b.onclick = () => { pop.remove(); if (sel.value !== o.value) { sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); } sync(); }; pop.appendChild(b); };
    [...sel.children].forEach(c => { if (c.tagName === 'OPTGROUP') { const hd = document.createElement('div'); hd.className = 'fsel-h'; hd.textContent = c.label; pop.appendChild(hd); [...c.children].forEach(add); } else add(c); });
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect(), vh = innerHeight, below = vh - r.bottom - 8, above = r.top - 8;
    pop.style.minWidth = Math.max(r.width, 160) + 'px'; pop.style.left = Math.max(6, Math.min(r.left, innerWidth - pop.offsetWidth - 6)) + 'px';
    if (below >= Math.min(pop.scrollHeight, 260) || below >= above) { pop.style.top = (r.bottom + 4) + 'px'; pop.style.maxHeight = below + 'px'; }
    else { pop.style.maxHeight = above + 'px'; pop.style.top = Math.max(6, r.top - 4 - Math.min(pop.scrollHeight, above)) + 'px'; }
    pop.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    const off = (ev) => { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('pointerdown', off, true); } };
    setTimeout(() => document.addEventListener('pointerdown', off, true));
  };
  new MutationObserver(sync).observe(sel, { attributes: true, attributeFilter: ['class'] });
  sync(); return sel;
}

function holdSel(el, fn) {
  let t = null, x0 = 0, y0 = 0; const stop = () => { clearTimeout(t); t = null; };
  el.addEventListener('pointerdown', (e) => { if (e.button > 0) return; x0 = e.clientX; y0 = e.clientY; stop();
    t = setTimeout(() => { t = null; el.dataset.held = '1'; try { navigator.vibrate?.(15); } catch {} fn(); }, 400); });
  el.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) stop(); });
  el.addEventListener('pointerup', stop); el.addEventListener('pointercancel', stop);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('click', (e) => { if (el.dataset.held) { delete el.dataset.held; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
// 🏷 Paint parts by their names is offered only while a named part isn't all painted with its name's colour
function namesToPaint(m) {
  const P = m.parts, N = m.partNames; if (!P || !N || P.length !== m.labels.length) return false;
  const want = new Int16Array(256);
  for (const [id, n] of Object.entries(N)) want[id] = m.roles.findIndex(r => r.toLowerCase() === n.toLowerCase()) + 1 || -1;
  const L = m.labels; for (let i = 0; i < P.length; i++) { const w = want[P[i]]; if (w && L[i] !== w) return true; }
  return false;
}

// ---------- sheets ----------
function openSheet(title, build) {
  { const f = S.sheetOnClose; S.sheetOnClose = null; if (f) f(); } // (a sheet replaced by another: as if closed)
  $('sheet-title').textContent = title;
  const body = $('sheet-body'); body.innerHTML = '';
  build(body);
  $('sheet').classList.remove('hidden'); S.sheetAt = performance.now();
  S.sheetFromTap = performance.now() - (S.tapAt || 0) < 100; // (opened by a tap on the picture: see below)
}
function closeSheet() { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // (v8.5: else a phone's keyboard can stay up after typing a name)
  $('sheet').classList.add('hidden'); const f = S.sheetOnClose; S.sheetOnClose = null; if (f) f(); } // (v7.0: e.g. the leave question = stay; a scheme colour's edits go on the models)
$('sheet-close').onclick = closeSheet;
// A tap on the picture that opens a sheet (🏷 Name) is followed by the browser's click at the same spot, which then lands
// on the sheet: on its backdrop (closing it) or, v5.2, on a name that opened under the finger (naming the part with a
// random name). So clicks in the first moment after a sheet opens from a tap on the picture are dropped.
// v7.5: and the mousedown before that click, which would put the cursor in a name box that opened under the finger
// and bring up the phone's keyboard though nobody tapped it
for (const ev of ['mousedown', 'mouseup', 'click']) $('sheet').addEventListener(ev, (e) => { if (performance.now() - (S.sheetAt || 0) < 450 && S.sheetFromTap) { e.stopPropagation(); e.preventDefault(); } }, true);
$('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet' && performance.now() - (S.sheetAt || 0) > 500) closeSheet(); });
function h(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

// a picture that hasn't been moved or zoomed is fitted again once the panel has its new height
const refitSoon = () => requestAnimationFrame(() => { if (S.orig && S.view.fit) fitView(); });
// ---------- transfers (v3.4) ----------
// Single symbols on the model (mini.transfers: {shape, x, y (fractions of the photo), size (fraction of its long side),
// angle, curve, folds, hex, metal}). Tap a symbol, then the picture: it's placed there, inside the part under it, and
// bends with that part like a pattern. The chosen one (S.trSel) can be recoloured, resized, turned, moved or removed.
// v7.1: a transfer can belong to a scheme (t.scheme): it shows only while the model is on that scheme. New transfers
// belong to the model's scheme (if it has one); "With every scheme" frees one. One whose scheme was deleted shows always.
const trScheme = (t) => t.scheme ? S.schemes.find(sc => sc.id === t.scheme) || null : null;
const trShown = (m, t) => !trScheme(t) || t.scheme === m.schemeId;
// the model's colours saved as a new scheme: the transfers shown only with its old scheme are copied to the new one too
// (what's on the model stays as it looks; the old scheme keeps its own)
function trCarry(m, id) { const T = m.transfers || [];
  for (const t of T.filter(t => t.scheme && t.scheme === m.schemeId && trScheme(t))) T.push({ ...clone(t), scheme: id }); }
function renderTransfers() {
  const box = $('tr'), m = S.mini; if (!box) return; box.innerHTML = ''; S.trMini = m; if (!m) return; S.trScheme = m.schemeId;
  const T = m.transfers || [], nShown = T.filter(t => trShown(m, t)).length;
  if (S.trSel >= T.length || (T[S.trSel] && !trShown(m, T[S.trSel]))) S.trSel = -1;
  // v3.8: the placed transfers first (wrapping, so all of them show), then ＋ Add, which opens the symbols to choose from
  const adding = !nShown || S.trAdd;
  if (S.trPlace) { const v = SYMBOLS[S.trPlace];
    const r = h(`<div class="row tr-tip"><span class="grow">${v.edge ? `Tap the picture on (or just by) the edge of a part where the <b>${esc(v.name.toLowerCase())}</b> go` : `Tap the picture where the <b>${esc(v.name.toLowerCase())}</b> goes`}</span><button>Cancel</button></div>`);
    r.querySelector('button').onclick = () => { S.trPlace = null; renderTransfers(); }; box.appendChild(r);
  } else if (S.trMove) box.appendChild(h(`<div class="small tr-tip">Moving: tap where it goes, or drag anywhere on the picture to slide it.</div>`));
  const list = h('<div class="chips tr-list"></div>'); // the placed ones: tap one to change it
  T.forEach((t, i) => { if (!trShown(m, t)) return;
    const b = h(`<button class="chip${i === S.trSel ? ' on' : ''}" title="Transfer ${i + 1}"><span class="sw" style="background:${t.hex}"></span><img src="${symbolThumb(t.shape, t.text)}" width="20" height="20" alt=""><small>${i + 1}</small></button>`);
    b.onclick = () => { S.trSel = i === S.trSel ? -1 : i; S.trMove = false; S.trAdd = false; renderTransfers(); draw(); };
    list.appendChild(b);
  });
  if (T.length > nShown) { const others = [...new Set(T.filter(t => !trShown(m, t)).map(t => trScheme(t).name))];
    box.appendChild(h(`<div class="small dim tr-hidden">${T.length - nShown} more with ${others.length === 1 ? `the scheme “${esc(others[0])}”` : 'other schemes'} (they show when the model is on ${others.length === 1 ? 'it' : 'theirs'})</div>`)); }
  if (nShown) {
    const add = h(`<button class="chip tr-add${adding ? ' on' : ''}" title="Put a new transfer on the model">＋ Add</button>`);
    add.onclick = () => { S.trAdd = !S.trAdd; S.trPlace = null; S.trMove = false; renderTransfers(); };
    list.appendChild(add); box.appendChild(list);
  }
  if (adding && !S.trPlace) {
    const pick = h(`<div class="tr-pick"><div class="small">Choose a symbol, then tap the picture where it goes${T.length ? '' : '. Tap one on the picture later to change it'}.</div><div class="chips"></div></div>`);
    for (const [k, v] of Object.entries(SYMBOLS)) {
      const b = h(`<button class="chip tr-shape" data-k="${k}" title="${v.name}"><img src="${symbolThumb(k)}" alt="" width="22" height="22">${v.name}</button>`);
      b.onclick = () => { S.trPlace = k; S.trAdd = false; S.trMove = false; renderTransfers(); };
      pick.lastChild.appendChild(b);
    }
    box.appendChild(pick);
  }
  if (!nShown || adding) return;
  const t = T[S.trSel]; if (!t) { box.appendChild(infoTip('Tap a transfer above, or on the picture, to change its colour, size or angle.', 'tr')); return; }
  const acts = h(`<div class="row tr-acts"><button class="tr-copy" title="Make another one just like it">⧉ Copy</button><button class="tr-move${S.trMove ? ' primary' : ''}" title="Then tap the picture where it should go, or drag anywhere on it to slide it">${S.trMove ? '✓ Done' : '✥ Move'}</button><span class="grow"></span><button class="danger tr-del" title="Remove this transfer">🗑 Remove</button></div>`);
  box.appendChild(acts);
  { const cur = S.schemes.find(sc => sc.id === m.schemeId), own = trScheme(t);
    if (cur || own) { const r = h(`<div class="row small tr-schemerow"><span class="grow">${own ? `Shown only with the scheme “${esc(own.name)}”` : 'Shown with every scheme'}</span><button class="tr-scheme">${own ? 'With every scheme' : `Only with “${esc(cur.name)}”`}</button></div>`);
      r.querySelector('.tr-scheme').onclick = () => { pushUndo(); if (own) delete t.scheme; else t.scheme = cur.id; saveSoon(); renderTransfers(); };
      box.appendChild(r); } }
  // v4.0: the chosen transfer's 🎨 Colour (Base / Shade / Wash / Highlight, the paints and its finish, as a colour's
  // paint) and ✥ Place (shape, size, angle, opacity, following the surface) in two tabs
  const tt = h(`<div class="petabs trtabs"><button data-t="colour">🎨 Colour</button><button data-t="place">✥ Place</button></div>`);
  const pc = h('<div class="pepane tr-colour"></div>'), pp = h('<div class="pepane tr-place"></div>');
  const showT = (k) => { S.trTab = k; tt.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === k));
    pc.classList.toggle('hidden', k !== 'colour'); pp.classList.toggle('hidden', k !== 'place'); };
  tt.querySelectorAll('button').forEach(b => b.onclick = () => showT(b.dataset.t));
  box.append(tt, pc, pp);
  const cp = colourPane({ get: () => t, defs: () => TR_DEFS,
    base: (p) => { t.hex = p.hex; t.name = p.name || ''; t.metal = !!p.metal; },
    changed: () => { list.children[S.trSel].querySelector('.sw').style.background = t.hex; requestPaint(); saveSoon(); } });
  pc.appendChild(cp); cp.view();
  // (map: slider position <-> value, for a slider that isn't linear)
  const mk = (key, label, min, max, step, fmt, map) => {
    const row = h(`<div class="slider"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${map ? map.from(t[key]) : t[key]}"><output>${fmt(t[key])}</output></div>`);
    const inp = row.querySelector('input'); inp.oninput = () => { t[key] = map ? map.to(+inp.value) : +inp.value; row.querySelector('output').textContent = fmt(t[key]); requestPaint(); saveSoon(); };
    sl2.appendChild(row);
  };
  const sl2 = h('<div class="sl2"></div>');
  showT(S.trTab === 'place' ? 'place' : 'colour');
  if (SYMBOLS[t.shape]?.edge) { // v6.4: Edge flames: along the edge nearest where it was put (✥ Move puts it on another edge)
    pp.appendChild(infoTip('Flames grow in from the part’s edge nearest where you put them (✥ Move to put them on another edge).', 'flames'));
    pp.appendChild(sl2);
    t.gap ??= edgeGap(t); delete t.width; // (v6.4's spacing, a share of the height)
    for (const k of Object.keys(EDGE_DEFS)) t[k] ??= EDGE_DEFS[k];
    const logMap = (lo, hi) => ({ to: (p) => lo * Math.pow(hi / lo, p / 1000), from: (v) => Math.round(1000 * Math.log(Math.max(lo, v) / lo) / Math.log(hi / lo)) });
    const pc1 = (v) => (v < 0.1 ? Math.round(v * 1000) / 10 : Math.round(v * 100)) + '%';
    mk('size', 'Height', 0, 1000, 1, pc1, logMap(0.005, 0.25)); // (v6.5: only how far in; the spacing stays)
    mk('span', 'Along the edge', 0.05, 1, 0.01, v => v >= 0.999 ? 'All round' : Math.round(v * 100) + '%');
    mk('gap', 'Spacing', 0, 1000, 1, pc1, logMap(0.003, 0.12));
    mk('thick', 'Thickness', 0.3, 2, 0.05, v => Math.round(v * 100) + '%');
    mk('lean', 'Curl', -1, 1, 0.05, v => (v > 0 ? '↻ ' : v < 0 ? '↺ ' : '') + Math.round(Math.abs(v) * 100) + '%');
    mk('vary', 'Uneven', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    mk('join', 'Joined', 0, 1, 0.05, v => Math.round(v * 100) + '%');
    mk('skip', 'Skip small bits', 0, 0.04, 0.001, v => v ? pc1(v) : 'Off'); // (v6.5: spikes, rivets, bullet holes in the way)
    t.opacity ??= 1; mk('opacity', 'Opacity', 0.05, 1, 0.05, v => Math.round(v * 100) + '%');
  } else {
  if (SYMBOLS[t.shape]?.text && !SYMBOLS[t.shape].fixed) { // v8.3: a number transfer's own number (or up to 4 letters)
    const r = h(`<div class="row tr-text"><span>Number</span><input type="text" maxlength="4" autocomplete="off" value="${esc(t.text ?? '1')}" style="width:5em"></div>`);
    const inp = r.querySelector('input');
    inp.oninput = () => { t.text = inp.value.trim().slice(0, 4) || '1'; list.children[S.trSel].querySelector('img').src = symbolThumb(t.shape, t.text); requestPaint(); saveSoon(); };
    inp.onkeydown = (e) => { if (e.key === 'Enter') inp.blur(); };
    pp.appendChild(r);
  }
  pp.appendChild(shapeRow()); pp.appendChild(sl2);
  // v3.6: size from 0.8% to 50% of the photo, finer at the small end (each step of the slider is the same proportion)
  mk('size', 'Size', 0, 1000, 1, v => (v < 0.1 ? Math.round(v * 1000) / 10 : Math.round(v * 100)) + '%',
    { to: (p) => 0.008 * Math.pow(0.5 / 0.008, p / 1000), from: (v) => Math.round(1000 * Math.log(Math.max(0.008, v) / 0.008) / Math.log(0.5 / 0.008)) });
  t.angle = ((Math.round(t.angle || 0) % 360) + 360) % 360; // (−180…180 before v3.6)
  mk('angle', 'Angle', 0, 359, 1, v => Math.round(v) + '°');
  t.opacity ??= 1; // (v3.8)
  mk('opacity', 'Opacity', 0.05, 1, 0.05, v => Math.round(v * 100) + '%');
  mk('curve', 'Follow surface', 0, 1.5, 0.05, v => Math.round(v * 100) + '%');
  mk('folds', 'Follow folds', 0, 1.5, 0.05, v => Math.round(v * 100) + '%');
  }
  acts.querySelector('.tr-move').onclick = () => { S.trMove = !S.trMove; S.trPlace = null; renderTransfers(); if (S.trMove) status(MOVE_TIP, 3500); };
  // ⧉ Copy: the same transfer a little to the side, chosen and ready to move
  acts.querySelector('.tr-copy').onclick = () => { finishLast(); pushUndo();
    const W = S.orig.width, H = S.orig.height, M = Math.max(W, H), c = { ...t };
    c.x = t.x + t.size * M * 0.7 / W; if (c.x > 0.97) c.x = t.x - t.size * M * 0.7 / W; c.x = Math.max(0.01, Math.min(0.99, c.x));
    T.push(c); S.trSel = T.length - 1; S.trMove = true; S.trPlace = null;
    requestPaint(); saveSoon(); renderTransfers(); draw(); status('Copied. ' + MOVE_TIP, 3500); };
  acts.querySelector('.tr-del').onclick = () => { pushUndo(); T.splice(S.trSel, 1); S.trSel = -1; S.trMove = false; requestPaint(); saveSoon(); renderTransfers(); draw(); };
}
// ---------- fade handles (v4.9 for blends; v9.6: fades) ----------
// While the chosen colour's 🎨 Colour tab (or 🎨 Colour 2, for the pattern's second colour) is open and that colour fades
// (◐ Fades to, switched on), its From and To points (linear) or its centre and From / To rings (radial) are drawn on the
// picture and can be dragged. They sit on a reference box: the whole colour's (Whole
// colour), or that of the part in this colour most in view (Each part); the other parts take the same proportions.
const BLEND_HIT = 24; // (px on screen)
function blendCtx() {
  if (S.mode !== 'paint' || S.hold || !S.mini || !S.edRole || !S.blendBX || S.edMini !== S.mini) return null;
  const sp = S.mini.paint[S.edRole], on = (o) => !!(o && o.fade && !o.fade.off), own = !sp ? null : S.peTab === 'colour' || S.peTab === 'fade' ? sp : S.peTab === 'colour2' || S.peTab === 'fade2' ? sp.pattern : S.peTab === 'set' ? (on(sp) ? sp : sp.pattern) : null;
  const P = own && own.fade; if (!P || P.off || !P.hex) return null;
  const box = blendBox(P); return box ? { P, box, hex: own.hex } : null;
}
function blendBox(P) {
  const m = S.mini, ri = m.roles.indexOf(S.edRole) + 1, BX = S.blendBX; if (ri < 1) return null;
  if (P.across === 'colour') { const o = ri * 4, B = BX.l; return B[o + 2] >= B[o] ? [B[o], B[o + 1], B[o + 2], B[o + 3]] : null; }
  const v = S.view, key = [ri, v.x, v.y, v.s].join();
  if (S.blendRefKey !== key) { // the part of this colour with the most pixels on screen
    S.blendRefKey = key; S.blendRef = 0;
    const w = S.orig.width, h = S.orig.height, L = m.labels, R = S.warp && S.warp.reg; if (!R) return null;
    const x0 = Math.max(0, Math.floor(-v.x / v.s)), y0 = Math.max(0, Math.floor(-v.y / v.s));
    const x1 = Math.min(w, Math.ceil((cv.clientWidth - v.x) / v.s)), y1 = Math.min(h, Math.ceil((cv.clientHeight - v.y) / v.s));
    const st = Math.max(1, Math.round(Math.sqrt((x1 - x0) * (y1 - y0) / 60000))), cnt = new Map(); let best = 0;
    for (let y = y0; y < y1; y += st) for (let x = x0; x < x1; x += st) { const i = y * w + x; if (L[i] !== ri) continue;
      const r = R[i], c = (cnt.get(r) || 0) + 1; cnt.set(r, c); if (c > best) { best = c; S.blendRef = r; } }
  }
  const o = S.blendRef * 4, B = BX.r; if (!S.blendRef || !(B[o + 2] >= B[o])) return null;
  return [B[o], B[o + 1], B[o + 2], B[o + 3]];
}
// where the handles are, in picture pixels
function blendPts(P, b) {
  const [x0, y0, x1, y1] = b;
  if (P.type !== 'radial') {
    const an = (P.angle ?? 90) * Math.PI / 180, c = Math.cos(an), s = Math.sin(an);
    const a = (c >= 0 ? x0 : x1) * c + (s >= 0 ? y0 : y1) * s, e = (c >= 0 ? x1 : x0) * c + (s >= 0 ? y1 : y0) * s;
    // the handles' line runs through P.lx / P.ly (box fractions; the middle before v5.1). Only the angle, From and To
    // change the paint: where the line sits sideways is just where its handles are drawn, so they go where they're put.
    const mx = x0 + (P.lx ?? 0.5) * (x1 - x0), my = y0 + (P.ly ?? 0.5) * (y1 - y0), pm = mx * c + my * s;
    const at = (t) => { const q = a + t * (e - a) - pm; return [mx + c * q, my + s * q]; };
    const f = at(P.from ?? 0), t = at(P.to ?? 1);
    return { from: f, to: t, centre: [(f[0] + t[0]) / 2, (f[1] + t[1]) / 2], a, e, c, s };
  }
  const hw = Math.max(1, (x1 - x0) / 2), hh = Math.max(1, (y1 - y0) / 2), cx = x0 + (P.cx ?? 0.5) * (x1 - x0), cy = y0 + (P.cy ?? 0.5) * (y1 - y0);
  const an = (P.angle ?? 90) * Math.PI / 180, c = Math.cos(an), s = Math.sin(an);
  // (the From handle is kept a little out from the centre, so both can be grabbed)
  const minR = Math.min(1, BLEND_HIT * 1.1 / S.view.s / Math.hypot(c * hw, s * hh));
  const at = (r) => [cx + c * r * hw, cy + s * r * hh];
  return { centre: [cx, cy], from: at(Math.max(P.from ?? 0, minR)), to: at(P.to ?? 1), hw, hh };
}
function blendHit(sx, sy) {
  const bc = blendCtx(); if (!bc) return null;
  const pts = blendPts(bc.P, bc.box), v = S.view; let best = null, bd = BLEND_HIT;
  for (const k of ['to', 'from', 'centre']) { const q = pts[k]; if (!q) continue;
    const d = Math.hypot(v.x + q[0] * v.s - sx, v.y + q[1] * v.s - sy); if (d < bd) { bd = d; best = k; } }
  return best;
}
function dragBlend(k, X, Y) {
  const bc = blendCtx(); if (!bc) return; S.grpAt = performance.now(); // (a change in the editor, for its group)
  const P = bc.P, b = bc.box, [x0, y0, x1, y1] = b, pts = blendPts(P, b), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (P.type !== 'radial') {
    // v5.1: From and To each go where they're dragged (the other stays put); the middle handle slides the whole blend
    let F = pts.from, T = pts.to;
    if (k === 'from') F = [X, Y]; else if (k === 'to') T = [X, Y];
    else { const dx = X - pts.centre[0], dy = Y - pts.centre[1]; F = [F[0] + dx, F[1] + dy]; T = [T[0] + dx, T[1] + dy]; }
    if (Math.hypot(T[0] - F[0], T[1] - F[1]) < 2) return;
    if (k !== 'centre') P.angle = (Math.round(Math.atan2(T[1] - F[1], T[0] - F[0]) * 180 / Math.PI) + 360) % 360;
    const q = blendPts(P, b), t = (pt) => (pt[0] * q.c + pt[1] * q.s - q.a) / ((q.e - q.a) || 1);
    P.from = clamp(t(F), -1, 2); P.to = clamp(t(T), -1, 2);
    const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0); // the line through the middle of the two
    P.lx = clamp(((F[0] + T[0]) / 2 - x0) / bw, -1, 2); P.ly = clamp(((F[1] + T[1]) / 2 - y0) / bh, -1, 2);
  } else if (k === 'centre') { P.cx = clamp((X - x0) / Math.max(1, x1 - x0), -0.5, 1.5); P.cy = clamp((Y - y0) / Math.max(1, y1 - y0), -0.5, 1.5); }
  else { const dx = (X - pts.centre[0]) / pts.hw, dy = (Y - pts.centre[1]) / pts.hh;
    P[k] = clamp(Math.hypot(dx, dy), 0, 3); if (k === 'to' || P.from > 0.05) P.angle = (Math.round(Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360; }
  requestPaint(); if (S.fadeSync) S.fadeSync();
}
function drawBlendHandles(ctx, bc, v, dpr) {
  const P = bc.P, pts = blendPts(P, bc.box), S_ = (q) => [v.x + q[0] * v.s, v.y + q[1] * v.s];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const [bx0, by0] = S_([bc.box[0], bc.box[1]]), [bx1, by1] = S_([bc.box[2], bc.box[3]]);
  ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0); ctx.setLineDash([]);
  const line = (draw) => { for (const [col, lw] of [['rgba(0,0,0,.55)', 4], ['rgba(255,255,255,.95)', 2]]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); draw(); ctx.stroke(); } };
  if (P.type !== 'radial') { const a = S_(pts.from), b = S_(pts.to), c = S_(pts.centre); line(() => { ctx.moveTo(...a); ctx.lineTo(...b); });
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 3 * BLEND_HIT) { // the middle handle (slides the whole blend): a small square with arrows
      ctx.fillStyle = 'rgba(20,22,28,.85)'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.rect(c[0] - 7, c[1] - 7, 14, 14); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(c[0] - 4, c[1]); ctx.lineTo(c[0] + 4, c[1]); ctx.moveTo(c[0], c[1] - 4); ctx.lineTo(c[0], c[1] + 4); ctx.lineWidth = 1.5; ctx.stroke(); } }
  else { const c = S_(pts.centre);
    for (const r of [P.from ?? 0, P.to ?? 1]) if (r > 0.01) { ctx.setLineDash([6, 5]); line(() => ctx.ellipse(c[0], c[1], r * pts.hw * v.s, r * pts.hh * v.s, 0, 0, Math.PI * 2)); ctx.setLineDash([]); }
    line(() => { ctx.moveTo(...S_(pts.centre)); ctx.lineTo(...S_(pts.to)); });
    line(() => { ctx.moveTo(c[0] - 9, c[1]); ctx.lineTo(c[0] + 9, c[1]); ctx.moveTo(c[0], c[1] - 9); ctx.lineTo(c[0], c[1] + 9); }); }
  ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  for (const [k, col, label] of [['from', bc.hex, 'From'], ['to', P.hex, 'To']]) { const [x, y] = S_(pts[k]);
    ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(20,22,28,.8)'; const tw = ctx.measureText(label).width + 8; ctx.fillRect(x - tw / 2, y - 29, tw, 15);
    ctx.fillStyle = '#fff'; ctx.fillText(label, x, y - 15.5); }
}
// a transfer's finish where it has none of its own
const TR_DEFS = { shade: 1, wash: 0.5, highlight: 0.3, metal: false };
// A tap in Transfers mode (nothing being placed): choose the transfer under it (the nearest whose circle holds the tap)
const MOVE_TIP = 'Tap where it goes, or drag anywhere on the picture to slide it. ✓ Done when it\'s right.';
function pickTransfer(x, y) {
  const T = S.mini.transfers || [], W = S.orig.width, H = S.orig.height, M = Math.max(W, H);
  let best = -1, bd = Infinity;
  T.forEach((t, i) => { if (!trShown(S.mini, t)) return; const d = Math.hypot((t.x - x) * W, (t.y - y) * H); if (d < Math.max(t.size * M * 0.62, 24 / S.view.s) && d < bd) { bd = d; best = i; } });
  if (best < 0 && !T.length) { status('Tap a symbol below, then the picture where it goes', 2200); return; }
  S.trSel = best; S.trAdd = false; renderTransfers(); draw();
}
function placeTransfer(x, y) {
  const m = S.mini; m.transfers ||= [];
  finishLast(); pushUndo();
  if (S.trPlace) {
    const edge = SYMBOLS[S.trPlace]?.edge;
    m.transfers.push(edge ? { shape: S.trPlace, x, y, ...EDGE_DEFS, hex: '#17171a', metal: false }
      : { shape: S.trPlace, x, y, size: 0.08, angle: 0, curve: 1, folds: 0.5, hex: '#e8e2d0', metal: false, ...(SYMBOLS[S.trPlace]?.text && !SYMBOLS[S.trPlace].fixed ? { text: '1' } : {}) });
    if (S.schemes.some(sc => sc.id === m.schemeId)) m.transfers[m.transfers.length - 1].scheme = m.schemeId; // (v7.1: it goes with the model's scheme)
    S.trSel = m.transfers.length - 1; S.trPlace = null;
    status(edge ? 'Placed along the edge nearest the tap: ✥ Place sets how high, how far along and how they curl. ↶ undoes it.' : 'Placed: change its colour, size and angle below. ↶ undoes it.', 3500);
  } else { const t = m.transfers[S.trSel]; if (t) { t.x = x; t.y = y; } } // (Move stays on until ✓ Done: more taps or drags nudge it)
  requestPaint(); saveSoon(); renderTransfers(); draw();
}

// a new fade: top to bottom across each part, flat (it can follow the surface and folds like a pattern)
const FADE_START = { type: 'linear', across: 'part', angle: 90, from: 0, to: 1, cx: 0.5, cy: 0.5, curve: 0, folds: 0 };
// v9.6: the ◐ Blend pattern (v4.7) became the colour's fade (◐ Fades to): a blend's Colour 2 is what it fades to, with
// the blend's placement. Done to every saved colour on start (models, projects, schemes) and to the ⧉ Copy clipboard.
function blendToFade(sp) {
  const P = sp && sp.pattern; if (!P || P.kind !== 'blend') return false;
  const F = { hex: P.hex, name: P.name || '', metal: !!P.metal };
  for (const k of ['shade', 'wash', 'highlight', 'shadeHex', 'shadeName', 'washHex', 'washName', 'hiHex', 'hiName', 'snapK', 'type', 'across', 'cx', 'cy', 'lx', 'ly', 'opacity']) if (P[k] !== undefined) F[k] = P[k];
  Object.assign(F, { angle: P.angle ?? 90, from: P.from ?? 0, to: P.to ?? 1, curve: P.curve ?? 1, folds: P.folds ?? 0.5 });
  sp.fade = F; delete sp.pattern; return true;
}
const blendsToFades = (map) => { let ch = false; for (const sp of Object.values(map || {})) if (blendToFade(sp)) ch = true; return ch; };
async function upgradeBlends() {
  for (const sc of S.schemes) if (blendsToFades(sc.roles)) await DB.put('schemes', sc);
  for (const p of S.projects) if (blendsToFades(p.paint)) await DB.put('projects', p);
  for (const m of await DB.all('minis')) if (blendsToFades(m.paint)) { await DB.put('minis', m); if (S.mini && S.mini.id === m.id) blendsToFades(S.mini.paint); }
}
// The patterns (v3.3/3.4) with their starting size (fraction of the photo's long side), stretch and width
const PATTERNS = {
  diamond: { label: '◆ Diamonds', size: 0.035, stretch: 1.6, ratio: 0.5 },
  checks: { label: '▦ Checks', size: 0.03, stretch: 1, ratio: 0.5 },
  stripes: { label: '▥ Stripes', size: 0.03, stretch: 1, ratio: 0.5 },
  scales: { label: '⌓ Scales', size: 0.025, stretch: 1, ratio: 0.22 },
};
// HSL (degrees, %, %) <-> hex, for the colour mixer
function hslToHex(hh, ss, ll) {
  ss /= 100; ll /= 100; const a = ss * Math.min(ll, 1 - ll);
  const f = (n) => { const k = (n + hh / 30) % 12; return Math.round(255 * (ll - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('');
}
function hexToHsl(hx) {
  const n = parseInt(hx.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let hh = 0, ss = 0;
  if (d) { ss = d / (1 - Math.abs(2 * l - 1)); hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh = (hh * 60 + 360) % 360; }
  return [hh, ss * 100, l * 100];
}
// One colour's editor (v4.0): Base / Shade / Wash / Highlight, the paints (and Mix…), then its finish (shading, wash,
// edge highlight, metallic). Used for a colour's paint, its pattern's second colour (Colour 2) and each transfer.
// api: get() → the spec being edited ({hex, name, metal, shade, wash, highlight, shadeHex/Name, washHex/Name,
// hiHex/Name}) or null (unpainted); base(paint) sets its base colour; changed() after every change; defs() → the
// finish values to show where the spec has none of its own; photo() (optional) → 📷 Photo colour; ids: the main
// colour's pane keeps the element ids (#pe-name …) it had before.
// v7.8-v8.1: a colour onto a Speedpaint pp (its three colours and finish; marked with .tri, so leaving it puts its colours
// back on auto; v7.9: the finish it had is kept in .triFin and put back after, where unchanged), and off one again
function speedOn(q, pp) {
  const fin = contrastFin(pp);
  if (!q.tri) q.triFin = { prev: { shade: q.shade, wash: q.wash, highlight: q.highlight }, set: fin };
  else if (q.triFin) q.triFin.set = fin;
  delete q.snapK; delete q.washHex; delete q.washName;
  Object.assign(q, { name: pp.name, hex: pp.hex, metal: !!pp.metal, shadeHex: pp.shadeHex, shadeName: pp.name, hiHex: pp.hiHex, hiName: pp.name, tri: pp.name }, fin);
}
function speedOff(q) {
  if (q.shadeName === q.tri) { delete q.shadeHex; delete q.shadeName; } if (q.hiName === q.tri) { delete q.hiHex; delete q.hiName; }
  const F = q.triFin; if (F) for (const k in F.set) if (q[k] === F.set[k]) { if (F.prev[k] == null) delete q[k]; else q[k] = F.prev[k]; }
  delete q.tri; delete q.triFin;
}
// v8.0: with 🎯 Snap to paints on, shade, wash and highlight that would be on auto are the nearest real paints to their
// auto colours instead (the wash from the washes, if a range has them), kept in q.snapK so they follow the base when it
// changes; with Snap off they go back to auto. A slot chosen by hand is left alone. list: the paints to snap to.
const ordinaryPaints = () => S.paints.filter(p => !p.contrast), washPaints = () => ordinaryPaints().filter(x => /wash/i.test(x.range || ''));
function snapAutoSpec(q, on, list) {
  for (const k of q.snapK || []) { delete q[k + 'Hex']; delete q[k + 'Name']; }
  delete q.snapK;
  if (!on) return;
  const ac = autoColours(q.hex), washes = washPaints(), got = [];
  for (const k of ['shade', 'wash', 'hi']) { if (q[k + 'Hex']) continue;
    const n = nearestPaint(ac[k], k === 'wash' && washes.length ? washes : list);
    if (n) { q[k + 'Hex'] = n.p.hex; q[k + 'Name'] = n.p.name; got.push(k); } }
  if (got.length) q.snapK = got;
}
// v8.1: a whole colour (spec) onto real paints, for 🎯 Snap all on a scheme. kind 'speed': the nearest Speedpaint (one
// already on a Speedpaint stays). kind 'paint': list = the ordinary paints to use (metallic colours to metallic paints,
// if the list has any); its base, then (with slotsToo) a shade / wash / highlight chosen by hand that isn't a real
// paint, and the auto ones (as Snap does); a Speedpaint colour becomes the nearest ordinary paint. Returns a new spec.
const isPaint = (hex, name, list) => list.some(p => p.hex === hex && p.name === name);
function snapSpec(sp, kind, list, slotsToo = true) {
  const q = clone(sp);
  if (kind === 'speed') { if (q.tri && isPaint(q.hex, q.tri, list)) return q;
    const n = nearestPaint(q.hex, list); if (n) speedOn(q, n.p); return q; }
  if (q.tri) speedOff(q);
  const metals = list.filter(p => !!p.metal === !!q.metal), base = metals.length ? metals : list;
  if (!isPaint(q.hex, q.name, list)) { const n = nearestPaint(q.hex, base); if (n) Object.assign(q, { hex: n.p.hex, name: n.p.name, metal: !!n.p.metal }); }
  if (slotsToo) {
    const all = ordinaryPaints(), washes = washPaints();
    for (const k of ['shade', 'wash', 'hi']) if (q[k + 'Hex'] && !(q.snapK || []).includes(k) && !isPaint(q[k + 'Hex'], q[k + 'Name'] || '', all)) {
      const n = nearestPaint(q[k + 'Hex'], k === 'wash' && washes.length ? washes : list); if (n) { q[k + 'Hex'] = n.p.hex; q[k + 'Name'] = n.p.name; } }
    snapAutoSpec(q, true, list);
  }
  if (q.pattern && /^#[0-9a-f]{6}$/i.test(q.pattern.hex || '')) { const P = q.pattern, pm = list.filter(p => !!p.metal === !!P.metal);
    if (!isPaint(P.hex, P.name || '', list)) { const n = nearestPaint(P.hex, pm.length ? pm : list); if (n) { P.hex = n.p.hex; P.name = n.p.name; } } }
  return q;
}
// v10.5: a fold-away section (its summary says what's in it), open or shut as last left
function foldSec(key, sum, kids, open = false) {
  const d = h('<details class="fold"><summary></summary></details>'); d.append(...kids);
  const F = (S.folds ||= JSON.parse(localStorage.getItem('mp-folds') || '{}'));
  d.open = F[key] ?? open;
  d.ontoggle = () => { F[key] = d.open; localStorage.setItem('mp-folds', JSON.stringify(F)); };
  d.sync = () => { d.querySelector('summary').innerHTML = sum(); }; d.sync(); return d;
}
function colourPane(api) {
  const id = (k) => api.ids ? ` id="pe-${k}"` : '';
  const el = h(`<div class="cpane"></div>`);
  const SLOTS = [['base', 'Base'], ['shade', 'Shade'], ['wash', 'Wash'], ['hi', 'Highlight']];
  let slot = 'base', mixing = false;
  const colourOf = (k) => {
    const p = api.get(); if (!p) return null;
    if (k === 'base') return { hex: p.hex, name: p.name || '' };
    if (p[k + 'Hex']) return (p.snapK || []).includes(k) ? { hex: p[k + 'Hex'], name: p[k + 'Name'] || '', snapped: true } : { hex: p[k + 'Hex'], name: p[k + 'Name'] || '', custom: true };
    return { hex: autoColours(p.hex)[k], name: '', auto: true };
  };
  const done = () => { el.view(); api.changed(); };
  const setPaint = (pp) => {
    const p = api.get();
    if (slot !== 'base' && p) { p[slot + 'Hex'] = pp.hex; p[slot + 'Name'] = pp.name || ''; if (p.snapK) p.snapK = p.snapK.filter(k => k !== slot); } // (chosen by hand: no longer snapped)
    else {
      api.base(pp);
      // v7.8: a Speedpaint brings its own shade and highlight (marked with .tri, so the next base paint puts them back
      // on auto rather than keeping a Speedpaint's colours). v7.9: and the finish that made it look like the poster's
      // painted heads (CONTRAST_FIN; the finish it had before is kept in .triFin and put back after, where unchanged)
      const q = api.get();
      if (q && pp.contrast) speedOn(q, pp);
      else if (q && q.tri) speedOff(q);
      if (q && !q.tri) snapAuto(q);
    }
    done();
  };
  // v8.0: with 🎯 Snap to paints on, shade, wash and highlight that would be on auto are the nearest real paints to
  // their auto colours instead (the wash from the washes, if a range has them), kept in p.snapK so they follow the base
  // when it changes; with Snap off they go back to auto. A slot chosen by hand is left alone.
  const snapAuto = (q) => snapAutoSpec(q, S.paintSnap, shownPaints());
  // Base / Shade / Wash / Highlight: the last three start as "auto" (worked out from the base, as before v1.2)
  const slots = h(`<div class="slots"></div>`);
  for (const [k, label] of SLOTS) {
    const b = h(`<button class="slot" data-slot="${k}"><span class="sw"></span><span>${label}</span><small></small></button>`);
    b.onclick = () => { slot = k; el.view(); };
    slots.appendChild(b);
  }
  // v3.1: one tap puts shade / wash / highlight back on auto, so they follow the base colour again
  const autoAll = h(`<div class="row small hidden autoall"${id('autoall-row')}><span class="grow">Shade, wash or highlight has its own colour (it stays put when the base changes).</span>
    <button${id('autoall')} title="Shade, wash and highlight follow the base colour again">↺ Reset to auto</button></div>`);
  autoAll.querySelector('button').onclick = () => { const p = api.get(); if (!p) return;
    for (const k of ['shade', 'wash', 'hi']) { delete p[k + 'Hex']; delete p[k + 'Name']; }
    delete p.snapK; snapAuto(p); slot = 'base'; done(); status('Shade, wash and highlight follow the base colour again', 2000); };
  // the paints in one strip, two rows high, scrolling sideways; Mix… first. v7.8: a range chooser above it (All, Starter,
  // my paints, the Army Painter ranges) and 🎯 Snap: mixed and photo colours become the nearest paint of the range shown.
  // v8.0: 🎨 Paints / ⚡ Speedpaints, either or (the owner: not mixed up). A Speedpaint is its three colours (base, shade,
  // highlight) and a finish; while a colour is on one, Shade / Wash / Highlight can't be set on their own. In Speedpaints
  // mode, Mix…, 📷 Photo colour and 🎯 give the nearest Speedpaint.
  // v10.6: one row: the range, 🎨 / ⚡ (Paints or Speedpaints) and 🎯 Snap
  const prow = h(`<div class="prow"><div class="row small prow1"><select class="p-range grow" title="Which paints to show (⚡ Speedpaints: base, shade and highlight in one)"></select>
    <label class="chk p-snap" title="🎯 Snap to paints: mixed and photo colours become the nearest paint of the range shown, and so do shade, wash and highlight"><input type="checkbox"> 🎯</label></div></div>`);
  const rsel = prow.querySelector('.p-range'), snap = prow.querySelector('.p-snap input');
  let kind = api.get()?.tri ? 'speed' : 'paint'; let seenTri = api.get()?.tri || '';
  const paintsOf = (k) => k === 'speed' ? S.paints.filter(p => p.contrast) : ordinaryPaints();
  const rangeOf = () => rsel.value.replace(/^⚡/, ''); // (v11.3: Speedpaints are ranges in the one list, '⚡' + range)
  const shownPaints = () => { const list = paintsOf(kind), r = rangeOf(); return r === 'All paints' || r === '' ? list : list.filter(p => (p.range || 'My paints') === r); };
  const shown = shownPaints;
  const fillRanges = () => {
    const names = [...new Set(paintsOf('paint').map(p => p.range || 'My paints'))], sp = [...new Set(paintsOf('speed').map(p => p.range || 'My paints'))];
    const keep = rsel.value;
    rsel.innerHTML = `<optgroup label="🎨 Paints">${['All paints', ...names].map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('')}</optgroup>`
      + (sp.length ? `<optgroup label="⚡ Speedpaints">${(sp.length > 1 ? ['', ...sp] : ['']).map(r => `<option value="⚡${esc(r)}">⚡ ${r ? esc(r) : 'All Speedpaints'}</option>`).join('')}</optgroup>` : '');
    if (kind === 'speed') rsel.value = keep.startsWith('⚡') && sp.includes(keep.slice(1)) ? keep : '⚡';
    else rsel.value = names.includes(S.paintRange) ? S.paintRange : 'All paints';
    prow.querySelector('.p-snap').classList.toggle('hidden', kind === 'speed');
    rsel.fsSync?.();
  };
  snap.checked = S.paintSnap;
  snap.onchange = () => { S.paintSnap = snap.checked; localStorage.setItem('mp-snap', snap.checked ? '1' : '0');
    const q = api.get(); if (q && !q.tri) { snapAuto(q); api.changed(); } el.view(); };
  const grid = h(`<div class="swatches strip"></div>`);
  const mixBtn = h(`<button class="swatch mix" title="Mix any colour"><span>Mix…</span></button>`);
  const fillGrid = () => {
    grid.innerHTML = ''; grid.appendChild(mixBtn);
    shown().forEach(p => {
      const bg = p.contrast ? `background:linear-gradient(135deg,${p.hiHex} 0 30%,${p.hex} 30% 65%,${p.shadeHex} 65%)` // (Speedpaints: their three colours)
        : `background:${p.hex}${p.metal ? ';background-image:linear-gradient(135deg,rgba(255,255,255,.45),transparent 45%,rgba(0,0,0,.3))' : ''}`;
      const b = h(`<button class="swatch" title="${esc(p.name)}${p.range && p.range !== 'Starter' && p.range !== 'My paints' ? ' (' + esc(p.range) + ')' : ''}" data-hex="${p.hex}" data-name="${esc(p.name)}" style="${bg}"><span>${esc(p.name)}</span></button>`);
      b.onclick = () => { if (slot !== 'base' && (p.contrast || api.get()?.tri)) slot = 'base'; setPaint(p); }; grid.appendChild(b);
    });
  };
  const setKind = (k) => { kind = k; if (k === 'speed') slot = 'base'; fillRanges(); fillGrid(); grid.scrollLeft = 0; el.view(); };
  rsel.onchange = () => { const k = rsel.value.startsWith('⚡') ? 'speed' : 'paint';
    if (k === 'paint') { S.paintRange = rsel.value; localStorage.setItem('mp-range', rsel.value); }
    if (k !== kind) { const v = rsel.value; kind = k; slot = 'base'; fillRanges(); rsel.value = v; rsel.fsSync?.(); }
    fillGrid(); el.view(); grid.scrollLeft = 0; };
  fancySelect(rsel); fillRanges(); fillGrid();
  // 🎯: the nearest paint (CIE Lab distance) among those shown (in Speedpaints mode always)
  const snapped = (pp) => { if (!S.paintSnap && kind !== 'speed') return pp; const n = nearestPaint(pp.hex, shown()); return n ? n.p : pp; };
  // 🎛 Mix: Colour (hue), Strength and Light sliders, or a hex code; the picture follows as you drag (v3.0)
  const mix = h(`<div class="mixer${S.mixOpen ? '' : ' hidden'}">
    <div class="slider"><span>Colour</span><input type="range" min="0" max="359" step="1"><output></output></div>
    <div class="slider"><span>Strength</span><input type="range" min="0" max="100" step="1"><output></output></div>
    <div class="slider"><span>Light</span><input type="range" min="0" max="100" step="1"><output></output></div>
    <div class="row"><span class="sw mixsw"></span><input type="text" class="grow mixhex" maxlength="7" placeholder="#rrggbb" spellcheck="false" autocomplete="off">
      <button class="mixdone">✓ Done</button></div></div>`);
  const mixIn = [...mix.querySelectorAll('input[type=range]')], mixHex = mix.querySelector('.mixhex');
  let hsl = [0, 0, 50];
  const mixShow = () => {
    const [hh, ss, ll] = hsl;
    mixIn.forEach((inp, k) => { inp.value = Math.round(hsl[k]); inp.nextElementSibling.textContent = Math.round(hsl[k]) + (k ? '%' : '°'); });
    mixIn[0].style.background = 'linear-gradient(90deg,' + [0, 60, 120, 180, 240, 300, 360].map(x => `hsl(${x},${Math.max(ss, 35)}%,${Math.min(Math.max(ll, 30), 70)}%)`).join(',') + ')';
    mixIn[1].style.background = `linear-gradient(90deg,hsl(${hh},0%,${ll}%),hsl(${hh},100%,${ll}%))`;
    mixIn[2].style.background = `linear-gradient(90deg,#000,hsl(${hh},${ss}%,50%),#fff)`;
    const hx = hslToHex(hh, ss, ll); mix.querySelector('.mixsw').style.background = hx;
    if (document.activeElement !== mixHex) mixHex.value = hx;
  };
  const mixFrom = () => { const c = colourOf(slot); hsl = hexToHsl(c ? c.hex : '#808080'); mixShow(); };
  const metalOf = () => { const p = api.get(); return p ? p.metal ?? api.defs().metal : false; };
  mixIn.forEach((inp, k) => inp.oninput = () => { hsl[k] = +inp.value; mixShow(); mixing = true; setPaint(snapped({ name: '', hex: hslToHex(...hsl), metal: metalOf() })); mixing = false; });
  mixHex.oninput = () => { const m6 = /^#?([0-9a-f]{6})$/i.exec(mixHex.value.trim()); if (!m6) return;
    hsl = hexToHsl('#' + m6[1]); mixing = true; setPaint(snapped({ name: '', hex: '#' + m6[1].toLowerCase(), metal: metalOf() })); mixing = false; mixShow(); };
  mixBtn.onclick = () => { S.mixOpen = mix.classList.contains('hidden'); mix.classList.toggle('hidden', !S.mixOpen); mixBtn.classList.toggle('on', S.mixOpen); if (S.mixOpen) mixFrom(); };
  mix.querySelector('.mixdone').onclick = () => { S.mixOpen = false; mix.classList.add('hidden'); mixBtn.classList.remove('on'); };
  mixBtn.classList.toggle('on', !!S.mixOpen);
  // the chosen slot's colour, with ↺ Auto, 📷 Photo colour and any colour
  const top = h(`<div class="row"><span class="sw ce-sw"${id('sw')} style="width:44px;height:44px;border-radius:10px"></span>
    <div class="grow"><b class="ce-name"${id('name')}></b><div class="small ce-hex"${id('hex')}></div></div>
    <button class="ce-auto hidden"${id('auto')} title="Work this colour out from the base colour again">↺ Auto</button>
    <button class="ce-near hidden"${id('near')} title="Use the nearest paint of the range shown"></button>
    ${api.photo ? `<button class="ce-photo"${id('photo')} title="The colour of these parts in the photo">📷 Photo colour</button>` : ''}
    <button class="ce-color"${id('color')} title="Any colour: mix it with sliders" aria-label="Any colour"></button></div>`);
  // (v5.8: the app's own sliders, starting at this colour, in place of the phone's colour picker, which opened on a
  // grid of preset colours first and whose sliders didn't start at the current colour)
  top.querySelector('.ce-color').onclick = () => { if (mix.classList.contains('hidden')) mixBtn.click(); else mixFrom();
    mix.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  top.querySelector('.ce-auto').onclick = () => { const p = api.get(); if (p && slot !== 'base') { delete p[slot + 'Hex']; delete p[slot + 'Name']; snapAuto(p); done(); } };
  if (api.photo) top.querySelector('.ce-photo').onclick = () => { const pp = api.photo(); if (pp) { slot = 'base'; const sp = snapped(pp); setPaint(sp === pp ? pp : { ...sp }); status(sp === pp ? `Colour from the photo: ${pp.hex}` : `Colour from the photo: ${pp.hex}, nearest paint ${sp.name}`, 2500); } };
  top.querySelector('.ce-near').onclick = () => { const c = colourOf(slot); const n = c && nearestPaint(c.hex, shown()); if (n) { setPaint(n.p); status(`Nearest paint: ${n.p.name}`, 2000); } };
  // the finish (v4.0: back under the colours, in two columns)
  const fin = h(`<div class="sl2 finish"></div>`), sl = [];
  const mk = (key, label, max) => {
    const row = h(`<div class="slider"><span>${label}</span><input type="range" min="0" max="${max}" step="0.05"><output></output></div>`);
    const inp = row.querySelector('input'), out = row.querySelector('output');
    row.sync = () => { const p = api.get(), v = p ? p[key] ?? api.defs()[key] : 0; inp.disabled = !p; inp.value = v; out.textContent = p ? Math.round(v * 100) + '%' : ''; };
    inp.oninput = () => { api.get()[key] = +inp.value; out.textContent = Math.round(inp.value * 100) + '%'; api.changed(); finF.sync(); };
    fin.appendChild(row); sl.push(row);
  };
  mk('shade', 'Shading (area)', 1.5); mk('wash', 'Wash (recesses)', 1); mk('highlight', 'Edge highlight', 1);
  const metal = h(`<label class="chk"><input type="checkbox"> Metallic</label>`);
  metal.querySelector('input').onchange = (e) => { const p = api.get(); if (p) { p.metal = e.target.checked; done(); } };
  fin.appendChild(metal);
  // v10.5: the finish folds away (its values in the summary), so the paints fit on a phone without scrolling
  const finV = (k) => { const p = api.get(); return p ? Math.round((p[k] ?? api.defs()[k]) * 100) + '%' : ''; };
  const finF = foldSec('finish', () => api.get() ? `Finish <span class="dim">· shading ${finV('shade')} · wash ${finV('wash')} · edge ${finV('highlight')}${metalOf() ? ' · metallic' : ''}</span>` : 'Finish', [fin]);
  // v10.6: Base / Shade / Wash / Highlight fold away (mostly on auto); shut, the paints go on the base
  const swhF = foldSec('sw', () => { const p = api.get(); if (!p) return 'Shade, wash &amp; highlight';
    const own = [['shade', 'shade'], ['wash', 'wash'], ['hi', 'highlight']].filter(([k]) => !colourOf(k)?.auto).map(([k, l]) => `${l} ${esc(colourOf(k).name || colourOf(k).hex)}`);
    return `Shade, wash &amp; highlight <span class="dim">· ${p.tri ? 'from the Speedpaint' : own.length ? own.join(' · ') : 'all auto'}</span>`; }, [slots, autoAll]);
  swhF.addEventListener('toggle', () => { if (!swhF.open && slot !== 'base') { slot = 'base'; el.view(); } });
  el.append(prow, mix, grid, top, swhF, finF);
  el.view = () => {
    const p = api.get();
    if (p && p.tri && slot !== 'base') slot = 'base';
    // (the colour put on or taken off a Speedpaint from elsewhere: paste, scheme, undo, the group: the mode follows)
    const tr = p?.tri || ''; if (tr !== seenTri) { const k = tr ? 'speed' : seenTri ? 'paint' : kind; seenTri = tr; if (k !== kind) { kind = k; fillRanges(); fillGrid(); } }
    const c = colourOf(slot), label = SLOTS.find(x => x[0] === slot)[1];
    top.querySelector('.ce-sw').style.background = c ? c.hex : 'repeating-conic-gradient(#555 0 25%,#333 0 50%) 0/10px 10px';
    top.querySelector('.ce-name').textContent = !c ? 'Unpainted' : slot === 'base' ? (c.name || 'Custom colour') : `${label}: ${c.auto ? 'auto' : c.snapped ? '🎯 ' + c.name : p.tri ? c.name + ' (from the Speedpaint)' : (c.name || 'custom colour')}`;
    top.querySelector('.ce-hex').textContent = !c ? 'shows the bare photo' : c.auto ? 'worked out from the base colour' : c.hex;
    top.querySelector('.ce-auto').classList.toggle('hidden', !(c && c.custom));
    // 🎯 the nearest paint, offered when the colour isn't one of the paints shown
    const near = top.querySelector('.ce-near'), n = c && !c.auto && !shown().some(q => q.hex === c.hex && q.name === c.name) && nearestPaint(c.hex, shown());
    near.classList.toggle('hidden', !n); if (n) near.innerHTML = `🎯 <span class="sw" style="background:${n.p.hex}"></span> ${esc(n.p.name)}`;
    slots.querySelectorAll('.slot').forEach(b => {
      const k = b.dataset.slot, cc = colourOf(k);
      b.classList.toggle('on', k === slot); b.disabled = (!p || !!p.tri) && k !== 'base';
      b.querySelector('.sw').style.background = cc ? cc.hex : 'repeating-conic-gradient(#555 0 25%,#333 0 50%) 0/8px 8px';
      b.querySelector('small').textContent = !cc ? '' : cc.auto ? 'auto' : cc.snapped ? '🎯 ' + cc.name : (cc.name || cc.hex);
    });
    sl.forEach(s => s.sync()); finF.sync(); swhF.sync();
    metal.querySelector('input').checked = !!metalOf(); metal.querySelector('input').disabled = !p;
    autoAll.classList.toggle('hidden', !(p && !p.tri && ['shade', 'wash', 'hi'].some(k => p[k + 'Hex'] && !(p.snapK || []).includes(k))));
    grid.querySelectorAll('.swatch:not(.mix)').forEach(s => s.classList.toggle('on', !!c && !c.auto && s.dataset.hex === c.hex && s.dataset.name === c.name));
    if (!mixing && !mix.classList.contains('hidden')) mixFrom();
  };
  el.setSlot = (k) => { slot = k; el.view(); };
  return el;
}
// The paint editor of the chosen colour (#pe, under the colours in Paint mode; v2.9: always shown, no separate sheet):
// the picture stays in view and repaints as paints are tapped. Tabs (v4.0): 🎨 Colour (with its finish), 🎨 Colour 2
// (the pattern's second colour, once there's a pattern), ◆ Pattern, ⋯ More.
function openPaintEditor(role) {
  const m = S.mini, sameRole = S.edRole === role && S.edMini === m;
  S.edRole = role; S.edMini = m; S.grpSnap = { m, role, json: JSON.stringify(m.paint[role] || null) };
  const body = $('pe'); body.innerHTML = '';
  const cur = () => m.paint[role];
  // v10.5 (UI review): the colour's look, Solid / ◐ Fade / ◆ Pattern (and ⋯ More), and under it a button for each paint
  // that look uses: the colour, what it fades to; or the pattern, Colour 1, Colour 2 (and what each fades to, if it does).
  // The button chosen shows its pane below. (Before: tabs 🎨 Colour / 🎨 Colour 2 / ◆ Pattern / ⋯ More, and in 🎨 Colour
  // another switch, 🎨 Colour / ◐ Fades to.)
  // v10.6 (the owner: still too much at once): two levels. A fade or a pattern opens on its overview ('home': the look,
  // a card for each paint, the fade's settings folded); tapping a card opens just that paint, with ‹ Back.
  // v11.3 (the owner): straight under Parts / Paint / Transfers, the look (Solid / ◐ Fade / ◆ Pattern ▾: the pattern's
  // kind and which of its colours fade), then a tab for each paint the look uses (1 to 4: Colour; From, To; Colour 1,
  // 1 fades to, Colour 2, 2 fades to) with that paint's choices beneath, and ⚙ (the fade's and the pattern's settings,
  // and the colour's other actions). The part's own line (Copy / Paste, its colour, markings) is in the colours list.
  const PANES = ['colour', 'fade', 'colour2', 'fade2', 'set'];
  const tabs = h(`<div class="petabs"><div class="seg look pelook"><button data-look="solid" title="One colour">Solid</button><button data-look="fade" title="This colour fades into another">◐ Fade</button><button data-look="pattern" title="Diamonds, checks, stripes or scales in a second colour">◆ Pattern ▾</button></div>
    <div class="ctabs"><button data-t="colour"><span class="sw"></span><b class="ct-l"></b><small class="ct-n"></small></button><button data-t="fade"><span class="sw"></span><b class="ct-l"></b><small class="ct-n"></small></button><button data-t="colour2"><span class="sw"></span><b class="ct-l">Colour 2</b><small class="ct-n"></small></button><button data-t="fade2"><span class="sw"></span><b class="ct-l">2 fades to</b><small class="ct-n"></small></button><button data-t="set" class="ct-set" title="Settings: the fade's and the pattern's, and more for this colour (save, rename, delete, outlines, primer)">⚙</button></div></div>`);
  const pane = {}; for (const k of PANES) pane[k] = h(`<div class="pepane" data-t="${k}"></div>`);
  const stash = (S.lookStash ||= {}); // (a pattern taken off by Solid or ◐ Fade comes back with ◆ Pattern, while the app is open)
  const fadeOn = (o) => !!(o && o.fade && !o.fade.off);
  const lookOf = () => { const p = cur(); return !p ? 'solid' : p.pattern || S.pendPat === role ? 'pattern' : fadeOn(p) ? 'fade' : 'solid'; };
  const canTab = (t) => { const p = cur();
    return t === 'colour' || t === 'set' || (t === 'fade' && fadeOn(p)) || (t === 'colour2' && !!p?.pattern) || (t === 'fade2' && fadeOn(p?.pattern)); };
  const homeOf = () => 'colour';
  const showTab = (t) => { if (!canTab(t)) t = 'colour'; S.peTab = t; requestAnimationFrame(draw); // (the fade's points)
    tabs.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    for (const k in pane) pane[k].classList.toggle('hidden', k !== t); updateColTab(); };
  tabs.querySelectorAll('[data-t]').forEach(b => b.onclick = () => showTab(b.dataset.t === 'set' && S.peTab === 'set' ? 'colour' : b.dataset.t));
  const newFade = (o) => { const [hh, ss, ll] = hexToHsl(o.hex); return { hex: hslToHex(hh, ss, ll > 45 ? ll - 25 : ll + 25), name: '', ...FADE_START }; };
  const patPop = (o) => { const pp = body.querySelector('.patpop'); if (!pp) return; pp.classList.toggle('hidden', !o);
    if (o) setTimeout(() => document.addEventListener('pointerdown', function off(e) { if (!pp.contains(e.target) && !e.target.closest('[data-look="pattern"]')) { pp.classList.add('hidden'); if (S.pendPat === role && !cur()?.pattern) { S.pendPat = null; view(); } document.removeEventListener('pointerdown', off, true); } }, true), 0); };
  const setLook = (L) => { const p = cur(); if (!p) return;
    if (L === lookOf()) { if (L === 'pattern') patPop(body.querySelector('.patpop').classList.contains('hidden')); else showTab('colour'); return; }
    finishLast(); pushUndo(); S.pendPat = null; patPop(false);
    if (L !== 'pattern' && p.pattern) { stash[role] = p.pattern; delete p.pattern; }
    if (L === 'fade') { if (!p.fade) { p.fade = newFade(p); status('Fade added: drag its From and To points on the picture', 3000); } delete p.fade.off; }
    else if (p.fade) p.fade.off = true; // (Solid, ◆ Pattern: the fade is kept, switched off)
    if (L === 'pattern') { if (stash[role]) { p.pattern = stash[role]; delete stash[role]; } else S.pendPat = role; }
    changed(); view(); showTab(L === 'fade' ? 'fade' : 'colour'); if (L === 'pattern') patPop(true); draw(); };
  tabs.querySelectorAll('[data-look]').forEach(b => b.onclick = () => setLook(b.dataset.look));
  $('cd-part').replaceChildren(peHead(role));
  body.appendChild(tabs); for (const k in pane) body.appendChild(pane[k]);
  const sync = () => { view(); renderPalette(); };
  const changed = () => { renderPalette(); requestPaint(); saveSoon(); };
  // 🎨 Colour: the paint itself
  const main = colourPane({ ids: true, get: cur, changed, defs: () => specFromPaint({}),
    base: (pp) => { const old = cur(); m.paint[role] = old ? { ...old, name: pp.name, hex: pp.hex, metal: !!pp.metal } : specFromPaint(pp); },
    photo: () => { const pp = photoPaint(role);
      if (!pp) status(colourPhoto() ? 'Nothing to measure: name parts after this colour, or paint with it first.' : 'The photo looks grey, so there is no colour to take from it.', 3000);
      return pp; } });
  // v8.6 (issue #3): each colour can fade into another (v9.6: any colour, not just a pattern's; this replaced ◐ Blend): a
  // switch at the top of its tab between the colour and what it fades to (made the first time it's chosen: a darker or
  // lighter version of it), an On tick box to try it with and without, and Linear / Radial, Each part / Whole colour, the
  // From / To / Angle (or Centre) sliders and how it bends; its points can be dragged on the picture while the tab is open
  const fadeSec = (owner, label) => {
    const fp = colourPane({ get: () => owner()?.fade || null, changed: () => { changed(); patView(); },
      defs: () => owner() || specFromPaint({}),
      base: (pp) => { const F = owner()?.fade; if (F) { F.hex = pp.hex; F.name = pp.name || ''; F.metal = !!pp.metal; } } });
    // v11.1 (the owner): where the fade sits is set by dragging its points on the picture, so no From / To / Angle /
    // Centre sliders; the kind and the reach in two small switches, the rest folded
    const kind = h(`<div class="blendrow fade-kind"><span class="small dim fk-l">◐ ${label === 'Colour 2' ? 'Colour 2 fade' : 'Fade'}</span><div class="seg look"><button class="chip" data-type="linear">⇢ Linear</button><button class="chip" data-type="radial">◎ Radial</button></div><div class="seg look"><button class="chip" data-across="part" title="Each part fades from end to end">Each part</button><button class="chip" data-across="colour" title="One fade across everything in this colour">Whole colour</button></div></div>`);
    kind.querySelectorAll('.chip').forEach(b => b.onclick = () => { const F = owner()?.fade; if (!F) return;
      if (b.dataset.type) F.type = b.dataset.type; else F.across = b.dataset.across; syncSl(); requestPaint(); saveSoon(); draw(); });
    const sl = h('<div class="sl2"></div>'), rows = [], pc = v => Math.round(v * 100) + '%', radial = (F) => F.type === 'radial';
    for (const [key, lab2, min, max, st, fmt, only, def] of [['opacity', 'Opacity', 0.05, 1, 0.05, pc, null, 1], ['curve', 'Follow surface', 0, 1.5, 0.05, pc, null, 0], ['folds', 'Follow folds', 0, 1.5, 0.05, pc, null, 0]]) {
      const row = h(`<div class="slider"><span>${lab2}</span><input type="range" min="${min}" max="${max}" step="${st}"><output></output></div>`), inp = row.querySelector('input'), out = row.querySelector('output');
      row.sync = () => { const F = owner()?.fade; if (!F) return; row.classList.toggle('hidden', !!only && !only(F));
        let v = F[key] ?? def; if (key === 'angle') v = ((Math.round(v) % 360) + 360) % 360; inp.value = v; out.textContent = fmt(v); };
      inp.oninput = () => { const F = owner()?.fade; if (!F) return; F[key] = +inp.value; out.textContent = fmt(F[key]); S.grpAt = performance.now(); requestPaint(); saveSoon(); draw(); fold.sync(); };
      sl.appendChild(row); rows.push(row); }
    const syncSl = () => { const F = owner()?.fade; if (!F) return; rows.forEach(r => r.sync()); fold.sync();
      kind.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b.dataset.type ? (F.type || 'linear') === b.dataset.type : (F.across || 'part') === b.dataset.across)); };
    const tip = infoTip(`Drag the fade's From and To points on the picture to place it (the small square between them slides the whole fade; Radial: the centre and its rings). Follow surface bends it round each part; Follow folds ripples it over the folds in the photo.`, 'fade');
    const rm = h('<div class="row"><span class="grow"></span><button class="fade-rm">✕ Remove the fade</button></div>');
    const fold = foldSec('fadeset', () => { const F = owner()?.fade; return `More for the ${label === 'Colour 2' ? 'Colour 2 ' : ''}fade${F ? ` <span class="dim">· opacity ${pc(F.opacity ?? 1)} · surface ${pc(F.curve ?? 0)} · folds ${pc(F.folds ?? 0)}</span>` : ''}`; }, [sl, tip, rm]);
    const wrap = h('<div class="fade-box"></div>'); wrap.append(kind, fold);
    rm.querySelector('button').onclick = () => { const o = owner(); if (!o) return; finishLast(); pushUndo(); delete o.fade; changed(); view(); showTab('colour'); draw(); };
    return { box: wrap, fp, syncSl, sync: () => { wrap.classList.toggle('hidden', !fadeOn(owner())); if (owner()?.fade) { fp.view(); syncSl(); } } };
  };
  const fade1 = fadeSec(cur, 'The colour');
  pane.colour.append(main); pane.fade.append(fade1.fp); pane.set.append(fade1.box);
  // 🎨 Colour 2: the pattern's second colour, with its own shade / wash / highlight and finish (where it has none of
  // its own, the finish is the main colour's)
  const col2 = colourPane({ get: () => cur()?.pattern || null, changed: () => { patView(); changed(); },
    defs: () => cur() || specFromPaint({}),
    base: (pp) => { const P = cur()?.pattern; if (P) { P.hex = pp.hex; P.name = pp.name || ''; P.metal = !!pp.metal; } } });
  const fade2 = fadeSec(() => cur()?.pattern || null, 'Colour 2');
  pane.colour2.append(col2); pane.fade2.append(fade2.fp); pane.set.append(fade2.box);
  // ◆ Pattern (v3.3/3.4): the kind, with its size, angle, stretch or width, opacity, shift, and how it bends round the part
  const pat = h(`<div class="patsec">
    <div class="patpop hidden"><div class="pp-h">◆ Pattern</div><div class="chips pp-kinds">${Object.entries(PATTERNS).map(([k, v]) => `<button class="chip" data-k="${k}">${v.label}</button>`).join('')}</div><div class="pp-h">Fades in the pattern</div></div>
    <div class="patopts sl2"><div class="pp-h2 small dim">◆ Pattern</div><div class="row pat2"><label class="chk small" title="Colour 1 fades into another colour"><input type="checkbox" data-pf="1"> ◐ Colour 1 fades</label><label class="chk small" title="Colour 2 fades into another colour"><input type="checkbox" data-pf="2"> ◐ Colour 2 fades</label></div></div></div>`);
  const patOpts = pat.querySelector('.patopts'), patRows = [], kinds = pat.querySelector('.pp-kinds');
  pat.querySelectorAll('.pat2 input').forEach(inp => inp.onchange = () => { const p = cur(), o = inp.dataset.pf === '1' ? p : p?.pattern; if (!o) return;
    if (inp.checked) { if (!o.fade) o.fade = newFade(o); delete o.fade.off; } else if (o.fade) o.fade.off = true;
    changed(); view(); draw(); });
  const pop = pat.querySelector('.patpop'); pat.querySelector('.pat2').after(shapeRow()); pop.appendChild(pat.querySelector('.pat2'));
  const PAT_ONLY = ['diamond', 'checks', 'stripes', 'scales'];
  const mkP = (key, label, min, max, step, fmt, only) => {
    const row = h(`<div class="slider"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}"><output></output></div>`);
    const inp = row.querySelector('input'), out = row.querySelector('output');
    row.sync = () => { const P = cur()?.pattern; if (!P) return;
      row.classList.toggle('hidden', !!only && !(typeof only === 'function' ? only(P) : only.includes(P.kind)));
      let v = P[key] ?? (key === 'ratio' ? PATTERNS[P.kind].ratio : key === 'opacity' || key === 'to' ? 1 : key === 'folds' ? 0.5 : key === 'cx' || key === 'cy' ? 0.5 : 0);
      if (key === 'angle') v = P.angle = ((Math.round(v) % 360) + 360) % 360; // (−90…90 before v3.6)
      inp.value = v; out.textContent = fmt(v); };
    inp.oninput = () => { const P = cur()?.pattern; if (!P) return; P[key] = +inp.value; out.textContent = fmt(P[key]); requestPaint(); saveSoon(); };
    patOpts.appendChild(row); patRows.push(row);
  };
  const pc = v => Math.round(v * 100) + '%';
  mkP('size', 'Size', 0.008, 0.12, 0.001, v => Math.round(v * 1000) / 10 + '%', PAT_ONLY);
  mkP('angle', 'Angle', 0, 359, 1, v => Math.round(v) + '°');
  mkP('stretch', 'Stretch', 1, 3, 0.05, v => '×' + (+v).toFixed(1), ['diamond', 'checks', 'scales']);
  mkP('ratio', 'Width', 0.05, 0.95, 0.01, v => Math.round(v * 100) + '%', ['stripes', 'scales']);
  mkP('opacity', 'Opacity', 0.05, 1, 0.05, v => Math.round(v * 100) + '%');
  mkP('curve', 'Follow surface', 0, 1.5, 0.05, v => Math.round(v * 100) + '%');
  mkP('folds', 'Follow folds', 0, 1.5, 0.05, v => Math.round(v * 100) + '%');
  mkP('sx', 'Shift ↔', 0, 1, 0.01, v => Math.round(v * 100) + '%', PAT_ONLY);
  mkP('sy', 'Shift ↕', 0, 1, 0.01, v => Math.round(v * 100) + '%', PAT_ONLY);
  patOpts.appendChild(infoTip('Follow surface bends the pattern round each part as if rounded like a sleeve; Follow folds ripples it over the folds in the photo. Colour 1 and Colour 2 (the tabs above) are its two paints, and either can fade into another colour (◆ Pattern ▾). Every part with this colour gets the pattern: for one part only, tap it and choose This part: ＋ A colour of its own.', 'pattern'));
  const patView = () => { const p = cur(), P = p?.pattern;
    kinds.querySelectorAll('.chip').forEach(b => { b.classList.toggle('on', (P ? P.kind : '') === b.dataset.k); b.disabled = !p; });
    patOpts.classList.toggle('hidden', !P); pop.querySelector('.pat2').classList.toggle('hidden', !P);
    if (P) { patRows.forEach(r => r.sync()); const [a, b] = pop.querySelectorAll('.pat2 input'); a.checked = fadeOn(p); b.checked = fadeOn(P); } };
  kinds.querySelectorAll('.chip').forEach(b => b.onclick = () => { const p = cur(); if (!p) return;
    const k = b.dataset.k, D = PATTERNS[k], wasNone = !p.pattern;
    S.pendPat = null; delete stash[role];
    if (!k) delete p.pattern;
    else if (!p.pattern) { const [hh, ss, ll] = hexToHsl(p.hex); // Colour 2 starts as the opposite colour
      p.pattern = { kind: k, hex: hslToHex((hh + 180) % 360, Math.max(ss, 40), ll < 50 ? Math.max(ll, 45) : Math.min(ll, 40)), name: '', size: D.size, angle: 0, stretch: D.stretch, ratio: D.ratio, curve: 1, folds: 0.5, sx: 0, sy: 0 };
      status('Pattern added: tap Colour 2 to choose its colour', 2500); }
    else if (p.pattern.kind !== k) Object.assign(p.pattern, { kind: k, size: D.size, stretch: D.stretch, ratio: D.ratio }); // (keeps its colour and the rest)
    sync(); patPop(false); showTab('colour'); requestPaint(); saveSoon(); });
  body.appendChild(pop); pane.set.appendChild(pat); // (the pop-up: under the look, over the rest)
  // ⋯ More
  pane.set.appendChild(h(`<div class="pp-h2 small dim">This colour</div>`));
  const acts = h(`<div class="peacts">
    <button id="pe-save">💾 Save to my paints</button><button id="pe-none">○ Make unpainted</button>
    <button id="pe-ren">✎ Rename colour</button><button id="pe-del" class="danger">🗑 Delete colour</button></div>`);
  pane.set.appendChild(acts);
  const outl = h(`<label class="chk" title="Draw a line where colours meet"><input type="checkbox"> Outlines where colours meet</label>`);
  outl.querySelector('input').checked = !!S.outlines;
  outl.querySelector('input').onchange = (e) => { $('outlines').checked = e.target.checked; $('outlines').dispatchEvent(new Event('change')); };
  pane.set.appendChild(outl);
  const prm = h(`<div class="row small pe-primer"><span class="grow" title="What the paint goes over: a darker primer makes it a little darker and less vivid">Primer under the paint</span><div class="chips"><button class="chip" data-p="white">White</button><button class="chip" data-p="grey">Grey</button><button class="chip" data-p="black">Black</button></div></div>`);
  const prSync = () => prm.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b.dataset.p === primerOf(m)));
  prm.querySelectorAll('.chip').forEach(b => b.onclick = () => { m.primer = b.dataset.p; prSync(); requestPaint(); saveSoon(); });
  prSync(); pane.set.appendChild(prm);
  // (v10.5: no Schemes… button here any more: Schemes at the top is the one way in; just which scheme it's on)
  if (m.schemeName) pane.set.appendChild(h(`<div class="small dim">Scheme: <b>${esc(m.schemeName)}</b> (Schemes at the top)</div>`));
  acts.querySelector('#pe-save').onclick = async () => {
    const p = cur(); if (!p) return;
    const name = (prompt('Paint name:', p.name || '') || '').trim(); if (!name) return;
    const np = { id: DB.uid(), name, hex: p.hex, metal: !!p.metal, range: 'My paints' };
    await DB.put('paints', np); S.paints.push(np); p.name = name; openPaintEditor(role);
  };
  acts.querySelector('#pe-none').onclick = () => { delete m.paint[role]; sync(); requestPaint(); saveSoon(); };
  acts.querySelector('#pe-ren').onclick = () => renameSheet(projById(m.projectId), role, 'paint');
  acts.querySelector('#pe-del').onclick = () => {
    const k = m.roles.indexOf(role) + 1, used = m.labels.includes(k);
    if (used && !confirm(`Delete "${role}"? Where it's painted goes back to unpainted.`)) return;
    finishLast(); pushUndo();
    m.roles = m.roles.filter(r => r !== role); delete m.paint[role];
    const L = m.labels;
    for (let i = 0; i < L.length; i++) { const v = L[i]; if (v === k) L[i] = 0; else if (v > k) L[i] = v - 1; }
    S.taps = [];
    partsChanged();
  };
  const view = () => {
    const p = cur(), P = p?.pattern, L = lookOf(), Q = (sel) => tabs.querySelector(sel);
    if (S.pendPat === role && P) S.pendPat = null;
    tabs.querySelectorAll('[data-look]').forEach(b => { b.classList.toggle('on', b.dataset.look === L); b.disabled = !p; });
    const vis = { colour: true, fade: fadeOn(p), colour2: !!P, fade2: fadeOn(P) };
    const lab = { colour: L === 'pattern' ? 'Colour 1' : L === 'fade' ? 'From' : 'Colour', fade: L === 'pattern' ? '1 fades to' : 'To', colour2: 'Colour 2', fade2: '2 fades to' };
    const obj = { colour: p, fade: p?.fade, colour2: P, fade2: P?.fade };
    for (const t in vis) { const b = Q(`.ctabs [data-t="${t}"]`), o = obj[t]; b.classList.toggle('hidden', !vis[t]); b.querySelector('.ct-l').textContent = lab[t];
      b.querySelector('.sw').style.background = o?.hex || 'repeating-conic-gradient(#555 0 25%,#333 0 50%) 0/8px 8px'; b.querySelector('.ct-n').textContent = o ? (o.name || o.hex) : 'unpainted'; }
    if (!canTab(S.peTab)) showTab('colour');
    main.view(); col2.view(); patView(); fade1.sync(); fade2.sync();
  };
  S.edView = view; S.patView = patView; S.fadeSync = () => { fade1.syncSl(); fade2.syncSl(); };
  S.peTab = S.peWant || (sameRole && S.peTab && PANES.includes(S.peTab) ? S.peTab : 'colour'); S.peWant = null;
  S.edShow = showTab; sync(); showTab(S.peTab);
}

// v5.0: the top of the paint editor: the part tapped (and which colour it's in, which it can move to: another colour or
// one of its own), and ⧉ Copy / 📋 Paste, which copies a colour's whole set-up (paint, shade, wash, highlight, finish,
// pattern or blend) onto another colour: all its parts, or just the part tapped.
function peHead(role) {
  const m = S.mini, k = m.roles.indexOf(role) + 1, parts = m.parts && m.parts.length === m.labels.length ? partsIn(k) : [];
  const tp = S.byParts && S.tapPart && parts.includes(S.tapPart) ? S.tapPart : 0, nm = tp ? partName(tp) : '';
  const others = parts.length - (tp ? 1 : 0);
  const line = tp ? `${nm ? '“' + esc(nm) + '”' : 'This part'}${nm.toLowerCase() === role.toLowerCase() ? '' : ` · in <b>${esc(role)}</b>`}${others ? ` <span class="dim">(+ ${others} other part${others > 1 ? 's' : ''})</span>` : ''}`
    : `<b>${esc(role)}</b>${parts.length ? ` <span class="dim">· ${parts.length} part${parts.length > 1 ? 's' : ''}</span>` : ''}`;
  const grp = groupOf(projById(m.projectId), role), mates = grp ? grp.filter(n => n !== lc(role)).map(n => (m.roles.find(r => lc(r) === n) || n)) : [];
  const gline = mates.length ? `<div class="small pe-grp" title="Changes to this colour are made to the others in its group too (group or ungroup on the project screen)">🔗 Grouped with ${mates.map(n => `<b>${esc(n)}</b>`).join(', ')}</div>` : '';
  // v10.6 (the owner: too much at once): one line, with 🔗 and the number grouped; the group's names, This part and
  // Remove markings fold away behind ⋯ (open or shut as last left)
  const el = h(`<div class="pehead"><div class="row"><span class="grow small pe-what">${line}${mates.length ? ` <span class="pe-gn" title="Grouped with ${esc(mates.join(', '))}">🔗 ${mates.length}</span>` : ''}</span>
    <button class="pe-copy" title="Copy this colour's set-up">⧉</button><button class="pe-paste" title="Paste a copied colour set-up here">📋</button><button class="pe-x" title="More for this part: its colour, markings, the group">⋯</button></div>
    <div class="pe-extra hidden">${gline}
    <div class="row small pe-part hidden"><span>This part:</span><select class="grow"></select></div>
    <label class="chk small pe-clean hidden" title="Smooths out decals, freehand symbols or old paint lines on this part, so they don't show through the new paint"><input type="checkbox"> Remove markings on this part <span class="dim">(decals, symbols)</span></label></div>
    <div class="row small pe-pastewhere hidden"><span class="grow">Paste <b class="pe-clipname"></b> onto:</span><button data-w="all"></button><button data-w="one"></button><button data-w="x" title="Cancel">✕</button></div></div>`);
  { const F = (S.folds ||= JSON.parse(localStorage.getItem('mp-folds') || '{}')), x = el.querySelector('.pe-x'), ex = el.querySelector('.pe-extra');
    const set = (o) => { ex.classList.toggle('hidden', !o); x.classList.toggle('on', o); };
    set(true); x.classList.add('hidden'); x.onclick = () => { F.part = ex.classList.contains('hidden'); localStorage.setItem('mp-folds', JSON.stringify(F)); set(F.part); };
  } // (nothing behind it: no ⋯)
  const clip = getClip(), pb = el.querySelector('.pe-paste');
  pb.disabled = !clip; if (clip) pb.title = `Paste “${clip.from}” here`;
  el.querySelector('.pe-copy').onclick = () => { const p = m.paint[role];
    if (!p) { status('Nothing to copy: this colour is unpainted.', 2000); return; }
    setClip({ from: role, spec: clone(p) }); pb.disabled = false; pb.title = `Paste “${role}” here`;
    status(`Copied “${role}”. Tap a part, then 📋 Paste.`, 2500); };
  const done = (msg, r) => { S.edRole = null; if (r != null) S.active = r; partsChanged(); status(msg, 2500); };
  const paste = (one) => { const c = getClip(); if (!c) return;
    finishLast(); pushUndo();
    let r = role;
    if (one) r = ownColour(tp);
    if (!r) return;
    m.paint[r] = clone(c.spec);
    done(`Pasted “${c.from}” onto ${one ? (nm ? '“' + nm + '”' : 'this part') : r === role && parts.length > 1 ? `all ${parts.length} parts in “${r}”` : `“${r}”`}. ↶ undoes it.`, m.roles.indexOf(r)); };
  const where = el.querySelector('.pe-pastewhere');
  pb.onclick = () => { const c = getClip(); if (!c) return;
    if (!tp || !others) { paste(false); return; }
    el.querySelector('.pe-clipname').textContent = `“${c.from}”`;
    where.querySelector('[data-w="all"]').textContent = `All ${parts.length} parts`;
    where.querySelector('[data-w="one"]').textContent = 'Just this part';
    where.classList.toggle('hidden'); };
  where.querySelectorAll('button').forEach(b => b.onclick = () => { where.classList.add('hidden'); if (b.dataset.w !== 'x') paste(b.dataset.w === 'one'); });
  // This part: [colour ▾]: move the part tapped to another colour, or give it its own (a copy of this one to change)
  if (tp) {
    const cl = el.querySelector('.pe-clean'), cb = cl.querySelector('input'); cl.classList.remove('hidden'); cb.checked = !!(m.clean && m.clean[tp]);
    cb.onchange = () => { pushUndo(); m.clean ||= {}; if (cb.checked) m.clean[tp] = 1; else delete m.clean[tp];
      S.refsDirty = true; requestPaint(); saveSoon();
      status(cb.checked ? 'Markings smoothed out of this part. Untick to bring them back.' : 'Markings back as in the photo.', 2200); };
    const row = el.querySelector('.pe-part'), sel = row.querySelector('select'); row.classList.remove('hidden');
    const used = new Uint8Array(256); for (const v of m.labels) used[v] = 1; const shown = shownRoles(m, used);
    sel.innerHTML = [...m.roles.keys()].filter(i => shown[i] || i === k - 1).sort((x, y) => abc(m.roles[x], m.roles[y])).map(i => `<option value="${i}"${i === k - 1 ? ' selected' : ''}>${esc(m.roles[i])}</option>`).join('')
      + (others ? '<option value="own">＋ A colour of its own (a copy of this one)</option>' : '');
    fancySelect(sel); sel.fsSync();
    sel.onchange = () => { finishLast(); pushUndo();
      const old = m.roles[k - 1];
      if (sel.value === 'own') { const r = ownColour(tp); if (r) { done(`${nm ? '“' + nm + '”' : 'This part'} has its own colour now: “${r}”.`, m.roles.indexOf(r)); dropUnusedColours([old]); } return; }
      const i = +sel.value, to = m.roles[i]; relabelPart(tp, i + 1); nameAfterColour(tp, to);
      const gone = dropUnusedColours([old]);
      done(`${nm ? '“' + nm + '”' : 'This part'} is ${to} now${gone ? ` (“${old}” was used nowhere else, so it's gone)` : ''}. ↶ undoes it.`, m.roles.indexOf(to)); };
  }
  return el;
}
// Gives part id a colour of its own, a copy of its colour now (named after the part, or after the colour, made unique);
// the part is relabelled (and, if named, renamed to it). Returns the new colour's name (null when there's no room).
function ownColour(id) {
  const m = S.mini, k = partRole(id), old = m.roles[k - 1]; if (m.roles.length >= 250) { status('That is the most colours a miniature can have.', 2500); return null; }
  const n = uniqueRole(partName(id) || old || 'Colour');
  m.roles.push(n); if (old && m.paint[old]) m.paint[n] = clone(m.paint[old]);
  relabelPart(id, m.roles.length); nameAfterColour(id, n); S.keepRole = n;
  return n;
}

// ---------- ✨ Name from project (v5.4) ----------
// The project's other models with named parts guide the names of this model's parts (js/namer.js does the matching).
// Each model keeps its parts' fingerprints (mini.feat: colour, place on the figure, size, shape and the AI's image
// embedding), stored while it's open; a model without them is measured from its photo (without the embedding).
function partsKey(m) { const P = m.parts; if (!P) return ''; let h = 2166136261; for (let i = 0; i < P.length; i += 7) h = Math.imul(h ^ P[i], 16777619); return `${FEAT_V}:${P.length}:${h >>> 0}`; }
function partEmb() { // the open photo's parts' embeddings, or null (the AI select model not ready)
  if (!S.sam.embedded || !S.mini?.parts || S.embReq) return Promise.resolve(null);
  return new Promise((done) => { const id = ++S.sam.reqId; S.embReq = { id, done };
    const parts = S.mini.parts.slice(); samWorker().postMessage({ type: 'partEmb', id, token: S.sam.token, parts: parts.buffer, w: S.orig.width, h: S.orig.height }, [parts.buffer]);
    setTimeout(() => { if (S.embReq?.id === id) { S.embReq = null; done(null); } }, 20000); });
}
async function storeFeat() {
  const m = S.mini, key = partsKey(m); if (!key || !m.partNames || !Object.keys(m.partNames).length || S.featBusy) return;
  if (m.feat && m.feat.key === key && (m.feat.emb || !S.sam.embedded)) return;
  S.featBusy = true;
  try { const emb = await partEmb(); if (S.mini !== m || partsKey(m) !== key) return;
    m.feat = { key, emb: !!emb, ...partFeatures(S.orig, m.parts, emb) }; await DB.put('minis', m); }
  finally { S.featBusy = false; }
}
async function refMinis(m) { // the project's other models with named parts
  if (!m || !m.projectId) return [];
  return (await DB.all('minis')).filter(o => o.id !== m.id && o.projectId === m.projectId && o.parts && o.partNames && Object.keys(o.partNames).length);
}
// (on from v5.5, as a beta; localStorage mp-namer = 0 hides it)
const NAMER_ON = localStorage.getItem('mp-namer') !== '0';
async function updateNameBtn() { const m = S.mini; S.refN = 0; updatePartsCount(); if (!NAMER_ON) return; const r = await refMinis(m); if (S.mini === m) { S.refN = r.length; updatePartsCount(); } }
async function featOf(o) { // a reference model's features: stored, or measured from its photo
  if (o.feat && o.feat.key === partsKey(o)) return o.feat;
  const bmp = await createImageBitmap(o.photo), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  if (c.width * c.height !== o.parts.length) return null;
  return partFeatures(g.getImageData(0, 0, c.width, c.height), o.parts, null);
}
$('btn-namefrom').onclick = () => nameFromProject();
async function nameFromProject() {
  const m = S.mini; if (!m?.parts || S.naming) return;
  S.naming = true; updatePartsCount(); status('Comparing with the project’s other models…');
  try {
    const refs = [];
    for (const o of await refMinis(m)) { const f = await featOf(o); if (f) refs.push({ feat: f, names: o.partNames, name: o.name }); }
    if (S.mini !== m) return;
    if (!refs.length) { status('No other model in this project has named parts yet: 🏷 Name the parts on one first.', 3500); return; }
    const emb = await partEmb(), feat = partFeatures(S.orig, m.parts, emb);
    S.nameSug = { m, feat, refs, sug: suggest(feat, refs), key: partsKey(m) };
    status(''); nameSheet();
  } finally { S.naming = false; updatePartsCount(); }
}
function partBoxes(P, w, h) { const B = new Map();
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const id = P[i]; if (!id) continue; let b = B.get(id); if (!b) B.set(id, b = [x, y, x, y]);
    if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
  return B; }
function partThumb(id, b, sz = 52) { // the part, cut out of the photo, the rest dimmed
  const w = S.orig.width, P = S.mini.parts, pad = 0.25 * Math.max(b[2] - b[0], b[3] - b[1]) + 4;
  const x0 = Math.max(0, Math.floor(b[0] - pad)), y0 = Math.max(0, Math.floor(b[1] - pad)), x1 = Math.min(w - 1, Math.ceil(b[2] + pad)), y1 = Math.min(S.orig.height - 1, Math.ceil(b[3] + pad));
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, img = new ImageData(cw, ch), D = S.orig.data;
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const i = (y0 + y) * w + x0 + x, p = (y * cw + x) * 4, k = P[i] === id ? 1 : 0.28;
    img.data[p] = D[i * 4] * k; img.data[p + 1] = D[i * 4 + 1] * k; img.data[p + 2] = D[i * 4 + 2] * k; img.data[p + 3] = 255; }
  const t = document.createElement('canvas'); t.width = cw; t.height = ch; t.getContext('2d').putImageData(img, 0, 0);
  const c = document.createElement('canvas'), dpr = Math.min(2, devicePixelRatio || 1), k = sz / Math.max(cw, ch); c.width = c.height = sz * dpr; c.className = 'nthumb';
  const g = c.getContext('2d'); g.scale(dpr, dpr); g.fillStyle = '#000'; g.fillRect(0, 0, sz, sz); g.drawImage(t, (sz - cw * k) / 2, (sz - ch * k) / 2, cw * k, ch * k); return c;
}
function nameSheet() {
  const NS = S.nameSug, m = NS.m, B = partBoxes(m.parts, S.orig.width, S.orig.height);
  const all = [...new Set(NS.refs.flatMap(r => Object.values(r.names)).map(n => n.trim()).filter(Boolean))].sort(abc);
  const ids = Object.keys(NS.feat.parts).map(Number).filter(id => B.has(id)).sort((a, b) => NS.feat.parts[a].cy - NS.feat.parts[b].cy);
  openSheet('✨ Name from project (beta)', (body) => {
    const sure = ids.filter(id => NS.sug[id] && NS.sug[id].conf >= 0.25).length;
    body.appendChild(h(`<p class="small">Names from ${NS.refs.length} model${NS.refs.length > 1 ? 's' : ''} in <b>${esc(S.project?.name || 'this project')}</b>${NS.feat.parts && Object.values(NS.feat.parts).some(p => p.emb) ? '' : ' (the AI hadn’t finished looking at the photo, so this is from colours and places only)'}: ${sure} of ${ids.length} parts look clear. Ticked ones are named when you press ✓ Use these; change or untick any that are wrong. Tap a picture to see the part.</p>`));
    const list = h('<div class="nlist"></div>'), rows = [];
    for (const id of ids) { const sg = NS.sug[id], cur = partName(id), pct = sg ? Math.round(sg.conf * 100) : 0;
      const row = h(`<div class="nrow"><label class="chk"><input type="checkbox"></label><span class="nth"></span><div class="grow"><select></select><div class="small dim"></div></div></div>`);
      row.querySelector('.nth').appendChild(partThumb(id, B.get(id)));
      const sel = row.querySelector('select'), cb = row.querySelector('input'), note = row.querySelector('.dim');
      const first = sg ? [sg.name, ...sg.alts.map(a => a.name)] : [];
      sel.innerHTML = first.map((n, i) => `<option${i === 0 ? ' selected' : ''}>${esc(n)}</option>`).join('') + (first.length ? '<option disabled>──────</option>' : '') + all.filter(n => !first.includes(n)).map(n => `<option>${esc(n)}</option>`).join('');
      cb.checked = !!sg && !cur && sg.conf >= 0.25;
      note.textContent = cur ? `Now “${cur}”${sg && lc(sg.name) !== lc(cur) ? '' : ' (the same)'}` : sg ? (pct >= 60 ? 'Clear match' : pct >= 25 ? 'Likely' : 'Unsure: check it') : '';
      sel.onchange = () => { cb.checked = true; };
      row.querySelector('.nth').onclick = () => { S.selPart = id; updateOverlay(); draw(); };
      rows.push({ id, cb, sel }); list.appendChild(row); }
    body.appendChild(list);
    const opt = h(`<div class="nopts"><label class="chk small"><input type="checkbox" class="n-join" checked> Join neighbouring parts given the same name (if they look alike)</label>
      <label class="chk small"><input type="checkbox" class="n-tiny" checked> Merge tiny specks into the part next to them</label></div>`);
    body.appendChild(opt);
    const go = h('<div class="row"><button class="primary grow">✓ Use these</button></div>'); body.appendChild(go);
    go.querySelector('button').onclick = () => {
      if (S.mini !== m || partsKey(m) !== NS.key) { closeSheet(); status('The parts changed meanwhile: press ✨ Name from project again.', 3000); return; }
      const names = {}; for (const r of rows) if (r.cb.checked) names[r.id] = r.sel.value;
      applyNames(names, opt.querySelector('.n-join').checked, opt.querySelector('.n-tiny').checked); closeSheet(); };
  });
}
function applyNames(names, join, tiny) {
  const m = S.mini, NS = S.nameSug, w = S.orig.width, hh = S.orig.height;
  finishLast(); pushUndo();
  const N = m.partNames || (m.partNames = {}), all = { ...N, ...names };
  const plan = tidyPlan(NS.feat, adjacency(m.parts, w, hh), all, tiny ? 0.0015 : 0).filter(([a, b]) => join || (NS.feat.parts[a].area < 0.0015 && tiny));
  const into = new Map(plan), root = (a) => { while (into.has(a)) a = into.get(a); return a; };
  const P = m.parts; let merged = 0;
  if (plan.length) { const map = new Uint8Array(256); for (let k = 0; k < 256; k++) map[k] = root(k); for (let i = 0; i < P.length; i++) P[i] = map[P[i]]; merged = new Set(plan.map(p => p[0])).size; }
  let named = 0;
  for (const [id, n] of Object.entries(names)) { const r = root(+id); if (!n || (N[r] && r !== +id)) continue;
    N[r] = n; rememberName(n); addProjName(S.project, n); named++; }
  if (S.project) saveProject(S.project);
  // naming paints a part in its name's colour (as 🏷 Name does)
  const roleOf = new Int16Array(256); for (const [id, n] of Object.entries(N)) { const k = ensureRole(n) + 1; if (k > 0) roleOf[id] = k; }
  const L = m.labels; for (let i = 0; i < P.length; i++) if (roleOf[P[i]]) L[i] = roleOf[P[i]];
  S.selPart = 0; S.joinSel = 0; partsChanged();
  status(`Named ${named} part${named === 1 ? '' : 's'}${merged ? `, joined ${merged} into their neighbours` : ''}. ↶ undoes it.`, 3500);
}

// ---------- schemes ----------
const schemeDots = (roles, all = false) => all // (all: every colour, wrapping, each named on hover / long press; v6.1)
  ? `<span class="dots all">${Object.entries(roles).map(([n, p]) => `<i style="background:${p.hex}" title="${esc(n)}"></i>`).join('')}</span>`
  : `<span class="dots">${Object.values(roles).slice(0, 10).map(p => `<i style="background:${p.hex}"></i>`).join('')}</span>`;
// v7.6: a model as it looks when opened (the project's colours on it; the open model as it is), for the project screen's
// colour dots and painted picture. lookDots: the colours it really uses, in the project's order.
function modelLook(mm, p) { if (S.mini && S.mini.id === mm.id) return S.mini;
  const t = { ...mm, roles: [...mm.roles], paint: clone(mm.paint) }; applyLook(t, p); return t; }
function lookDots(t, p) { const up = usedPaint(t), o = {}; Object.keys(up).sort((a, b) => byOrder(p, a, b)).forEach(k => { o[k] = up[k]; }); return schemeDots(o); }
// what its picture depends on: the colours it uses, the transfers shown, its scheme (a short hash, kept with the picture)
function lookKey(t) { const str = JSON.stringify([usedPaint(t), (t.transfers || []).filter(tr => trShown(t, tr)), t.schemeId || null, t.labels ? t.labels.length : 0, t.primer || null]);
  let x = 2166136261; for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36) + str.length; }
const mThumb = (mm) => mm.pthumb || mm.thumb; // (painted, else the photo)
// the painted pictures that are out of date (the project's colours or a scheme changed since), painted again one by one
// in the background; each <img data-mid> showing one is updated
async function freshenThumbs(ms, p, box, tok) {
  for (const mm of ms) { if (tok !== S.homeTok) return;
    const live = S.mini && S.mini.id === mm.id, t = modelLook(mm, p), key = lookKey(t);
    if ((live ? S.mini.pthumbKey : mm.pthumbKey) === key) continue;
    let url;
    if (live) { if (S.outFor !== S.mini.id) continue; url = S.mini.pthumb = thumbOf(S.outCv); S.mini.pthumbKey = key; }
    else { await new Promise(r => setTimeout(r, 30)); if (tok !== S.homeTok) return;
      const [, b] = await paintedOf(mm, p); url = thumbOf(b);
      if (S.mini && S.mini.id === mm.id) { S.mini.pthumb = url; S.mini.pthumbKey = key; }
      else { const f = await DB.get('minis', mm.id); if (f) { f.pthumb = url; f.pthumbKey = key; await DB.put('minis', f); } } }
    mm.pthumb = url; mm.pthumbKey = key;
    box.querySelectorAll(`img[data-mid="${mm.id}"]`).forEach(im => { im.src = url; });
  }
}
// a scheme on every model of a project, and as the project's colours (v4.6; v6.1 also from the project screen)
async function applySchemeToProject(sc, P) {
  for (const [k, sp] of Object.entries(sc.roles)) { const pk = projKey(P, k); if (pk && pk !== k) delete P.paint[pk]; P.paint[k] = clone(sp); }
  await saveProject(P);
  const m = S.mini && S.mini.projectId === P.id ? S.mini : null;
  for (const mm of await DB.all('minis')) if (mm.projectId === P.id && (!m || mm.id !== m.id)) { applyScheme(mm, sc); mm.updated = Date.now(); await DB.put('minis', mm); }
  if (m) { pushUndo(); applyScheme(m, sc); partsChanged(); await saveNow(); }
}
// v5.9: a scheme's colours replace the model's colours of the same names (case aside; a pattern's placement stays the
// model's own); the model's other colours stay as they are. (It used to replace all of them, so a colour only some
// models have, say Gems, was wiped off a model when a scheme saved from another model was applied.)
function applyScheme(mini, sc) {
  for (const [k, sp] of Object.entries(sc.roles)) { let r = mini.roles.find(x => lc(x) === lc(k));
    if (!r) { if (mini.roles.length >= 250) continue; mini.roles.push(r = k); }
    mini.paint[r] = withPlace(sp, mini.paint[r]); }
  mini.schemeId = sc.id; mini.schemeName = sc.name;
}
// the colours a model really uses: painted somewhere on it, or the colour of a named part (not the starter colours
// it was given and never used)
function usedPaint(m) {
  const used = new Uint8Array(256); for (let i = 0; i < m.labels.length; i++) used[m.labels[i]] = 1;
  const named = new Set(Object.values(m.partNames || {}).map(lc)), out = {};
  m.roles.forEach((r, i) => { if (m.paint[r] && (used[i + 1] || named.has(lc(r)))) out[r] = clone(m.paint[r]); });
  return out;
}
// Update "scheme" from a model: its colours (the ones it uses) go into the scheme; the scheme's other colours stay
function updateScheme(sc, m) {
  for (const [r, sp] of Object.entries(usedPaint(m))) { const k = Object.keys(sc.roles).find(x => lc(x) === lc(r)); if (k && k !== r) delete sc.roles[k]; sc.roles[r] = sp; }
  sc.updated = Date.now();
}
// v6.9: leaving a model after changing its colours asks whether to save them in the scheme and/or put them on the
// project's other models (the owner: they could be lost if you forget to). The model itself keeps its colours either
// way (it's saved as you go, and the project's colours follow it). S.leaveSnap: each colour name's paint when the model
// was opened or last asked (the project's, then the model's own), so a part named after a project colour isn't a change.
const specKey = (v) => { const c = clone(v), fp = (F) => { if (F) for (const key of FADE_PLACE) delete F[key]; };
  if (c.pattern) { for (const key of PLACE_KEYS) delete c.pattern[key]; fp(c.pattern.fade); } fp(c.fade); return JSON.stringify(c); };
function markLeaveSnap() { S.scTouched = new Set(); const m = S.mini; if (!m) { S.leaveSnap = null; return; }
  const P = projById(m.projectId), b = {};
  for (const [k, v] of Object.entries(P ? P.paint : {})) b[lc(k)] = specKey(v);
  for (const [k, v] of Object.entries(m.paint)) if (v) b[lc(k)] = specKey(v);
  S.leaveSnap = b; }
function leaveBase(r) { if (S.leaveSnap && S.mini && S.mini.paint[r]) S.leaveSnap[lc(r)] = specKey(S.mini.paint[r]); }
const leaveChanged = (used) => Object.entries(used).some(([r, sp]) => S.leaveSnap[lc(r)] !== specKey(sp));
// true = go on (leave the model), false = stay
// v10.3: two choices (the owner): keep the changes in the model's scheme (they're already in it: saved as you go) or save
// them as a new scheme (the old one goes back as it was). A model on no scheme: save as a new scheme, or don't.
// v10.8: also before Apply puts another scheme on the model (to: that scheme; "Cancel" then keeps the model as it is)
async function leaveCheck(to = null) {
  const m = S.mini; if (!m || !S.orig || !S.leaveSnap || window.MP_NOLEAVE) return true; // (MP_NOLEAVE: older tests)
  const used = usedPaint(m); if (!leaveChanged(used)) return true;
  const P = projById(m.projectId), mine = schemesOf(P), sc = schemeOfMini(m, P);
  await saveNow();
  return new Promise(res => {
    let done = false; const fin = (v) => { if (done) return; done = true; S.sheetOnClose = null; closeSheet(); res(v); };
    openSheet('Keep your colour changes?', (body) => {
      body.appendChild(h(`<p class="small">You changed colours on “${esc(m.name)}”.${sc ? ` They’re in its scheme “${esc(sc.name)}”, so the project’s other models on it show them too.` : ''}${to ? ` Then “${esc(to.name)}” goes on the model.` : ''}</p>`));
      const box = h('<div class="leave-opts"></div>'); body.appendChild(box);
      let nm = sc ? sc.name + ' 2' : P ? P.name : m.name;
      if (mine.some(x => lc(x.name) === lc(nm))) { const b0 = sc ? sc.name : nm; let k = 2; while (mine.some(x => lc(x.name) === lc(b0 + ' ' + k))) k++; nm = b0 + ' ' + k; }
      const nameIn = h(`<input type="text" class="lv-name" maxlength="60">`); nameIn.value = nm;
      let keep = null, mk;
      if (sc) { keep = h(`<label class="chk"><input type="radio" name="lv" class="lv-update" checked> Keep them in “${esc(sc.name)}”</label>`); box.appendChild(keep);
        mk = h(`<label class="chk"><input type="radio" name="lv" class="lv-new"> Save them as a new scheme instead (“${esc(sc.name)}” goes back as it was)</label>`); }
      else mk = h(`<label class="chk"><input type="checkbox" class="lv-new" checked> Save them as a new scheme</label>`);
      box.appendChild(mk); box.appendChild(nameIn);
      const isNew = () => mk.querySelector('input').checked, upd = () => { nameIn.disabled = !isNew(); }; upd();
      box.querySelectorAll('input[type=radio], input[type=checkbox]').forEach(i => i.onchange = upd);
      const row = h(`<div class="row" style="margin-top:12px"><button class="primary lv-save">Save</button>${sc ? '' : '<button class="lv-skip">Don’t save</button>'}<button class="lv-stay">${to ? 'Cancel' : 'Stay here'}</button></div>`);
      body.appendChild(row);
      row.querySelector('.lv-stay').onclick = () => fin(false);
      row.querySelector('.lv-skip')?.addEventListener('click', () => { markLeaveSnap(); S.scBefore = {}; fin(true); });
      row.querySelector('.lv-save').onclick = async () => {
        let msg = '';
        if (isNew()) { const name = (nameIn.value || '').trim().slice(0, 60) || 'My scheme'; await forkScheme(m, name, P); msg = `Colours saved as the scheme “${name}”`; }
        else if (sc) msg = `Colours kept in “${sc.name}”`;
        await saveNow(); markLeaveSnap(); S.scBefore = {}; renderPalette();
        if (msg) status(msg, 2500);
        fin(true);
      };
    });
    S.sheetOnClose = () => fin(false);
  });
}
function openSchemes() {
  const P = S.mini ? projById(S.mini.projectId) : projectFor(), mine = schemesOf(P);
  openSheet(P ? `Colour schemes in “${P.name}”` : 'Colour schemes', async (body) => {
    const m = S.mini;
    if (m) {
      const row = h(`<div class="row"><button id="sc-new" class="primary">Save current as new scheme</button></div>`);
      if (schemeOfMini(m, P)) row.appendChild(h(`<span class="small dim grow">Changes go into “${esc(m.schemeName)}” as you make them</span>`)); // (v10.3: no Update button)
      body.appendChild(row);
      row.querySelector('#sc-new').onclick = async () => {
        const name = (prompt('Scheme name:', m.schemeName ? m.schemeName + ' 2' : 'My scheme') || '').trim(); if (!name) return;
        await forkScheme(m, name, P); markLeaveSnap(); saveSoon(); renderPalette(); openSchemes(); // (v5.9: the colours it uses)
      };
    }
    body.appendChild(h(`<div class="sec">Saved schemes</div>`));
    const list = h(`<div class="list"></div>`);
    if (!mine.length) list.appendChild(h(`<div class="small">None in this project yet. Paint a model, then save its colours here to reuse them on the project’s others (⋯ on a scheme copies it to another project).</div>`));
    [...mine].sort((a, b) => b.updated - a.updated).forEach(sc => {
      const it = h(`<div class="item sc-item${m && m.schemeId === sc.id ? ' cur' : ''}"><div class="grow"><b>${esc(sc.name)}</b>${schemeDots(sc.roles, true)}</div></div>`);
      const btns = h(`<div class="row sc-btns"></div>`);
      const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; btns.appendChild(b); };
      // v10.8: changed colours first get the leave question (keep them in the current scheme or save as new), as on leaving
      const ask = async () => { if (!m || m !== S.mini || m.schemeId === sc.id) return true; closeSheet(); return leaveCheck(sc); };
      const done = () => { if (m && m === S.mini) { markLeaveSnap(); S.scBefore = {}; } }; // (putting the scheme on isn't a change to ask about)
      if (m) add('Apply', async () => { if (!await ask()) return; pushUndo(); applyScheme(m, sc); partsChanged(); done(); closeSheet(); status(`Applied "${sc.name}"`, 1500); }, 'primary');
      if (P) add('Apply to the whole project', async () => {
        if (!confirm(`Apply "${sc.name}" to every model in “${P.name}”?`)) return; if (!await ask()) return;
        await applySchemeToProject(sc, P); done(); status(`Applied to every model in “${P.name}”`, 2000); closeSheet();
      });
      add('⋯', () => schemeMenu(sc));
      it.querySelector('.grow').appendChild(btns); list.appendChild(it);
    });
    body.appendChild(list);
    const io = h(`<div class="row" style="margin-top:12px"><button id="sc-import">Import scheme file</button></div>`);
    io.querySelector('#sc-import').onclick = () => $('file-json').click();
    body.appendChild(io);
  });
}
function schemeMenu(sc, back = openSchemes) {
  openSheet(sc.name, (body) => {
    const menu = h(`<div class="menu"></div>`);
    const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; menu.appendChild(b); };
    add('Rename', async () => { const n = (prompt('Scheme name:', sc.name) || '').trim(); if (!n) return; sc.name = n; await DB.put('schemes', sc); back(); });
    add('Duplicate', async () => { const c = { ...clone(sc), id: DB.uid(), name: sc.name + ' (copy)', updated: Date.now() }; await DB.put('schemes', c); S.schemes.push(c); back(); });
    add('🎯 Snap all colours to paints…', () => snapSchemeSheet(sc, back));
    if (S.projects.length > 1) add('⇄ Copy to another project…', () => openSheet(`Copy “${sc.name}” to`, (b2) => {
      b2.appendChild(h('<p class="small">The copy is the other project’s own: changing or deleting either doesn’t touch the other.</p>'));
      const l = h('<div class="menu"></div>');
      S.projects.filter(q => q.id !== sc.projectId).forEach(q => { const b = h(`<button>${esc(q.name)}${q.category ? ` <span class="small">${esc(q.category)}</span>` : ''}</button>`);
        b.onclick = async () => { const c = { ...clone(sc), id: DB.uid(), projectId: q.id, updated: Date.now() }; await DB.put('schemes', c); S.schemes.push(c);
          status(`Copied “${sc.name}” to “${q.name}”`, 2500); back(); };
        l.appendChild(b); });
      b2.appendChild(l); b2.appendChild(h('<p></p>')).appendChild(Object.assign(h('<button>← Back</button>'), { onclick: () => schemeMenu(sc, back) }));
    }));
    add('Share link (copies to clipboard)', async () => {
      const url = location.origin + location.pathname + '#scheme=' + b64url(JSON.stringify({ name: sc.name, roles: sc.roles }));
      try { await navigator.clipboard.writeText(url); status('Link copied', 1800); } catch (e) { prompt('Copy this link:', url); }
    });
    add('Export file', () => download(sc.name.replace(/[^\w -]+/g, '') + '.scheme.json', new Blob([JSON.stringify({ type: 'mini-painter-scheme', name: sc.name, roles: sc.roles }, null, 1)], { type: 'application/json' })));
    add('Delete', async () => { if (!confirm(`Delete scheme "${sc.name}"${projById(sc.projectId) ? ` from “${projById(sc.projectId).name}”` : ''}?`)) return; await DB.del('schemes', sc.id); S.schemes = S.schemes.filter(s => s.id !== sc.id); back(); }, 'danger');
    add('← Back', back);
    body.appendChild(menu);
  });
}
// v8.1: 🎯 Snap all: every colour of a scheme onto real paints in one go (the owner asked), with a preview first: to the
// ordinary paints of a range (and shade, wash and highlight too, if ticked) or to the nearest Speedpaints. Optionally
// put on the models using the scheme (and the project's colours), as the scheme's colour sheet does.
function snapSchemeSheet(sc, back = openSchemes) {
  const p = projById(sc.projectId);
  openSheet(`🎯 Snap “${sc.name}” to paints`, async (body) => {
    body.appendChild(h(`<p class="small">Each colour becomes the nearest real paint. Check the list, then snap them all.</p>`));
    const ctl = h(`<div class="prow"><div class="seg p-kind"><button data-k="paint" class="on">🎨 Paints</button><button data-k="speed">⚡ Speedpaints</button></div>
      <div class="row small"><select class="p-range grow"></select><label class="chk ss-slots"><input type="checkbox" checked> Shade, wash and highlight too</label></div></div>`);
    body.appendChild(ctl);
    const rsel = ctl.querySelector('.p-range'), slotsIn = ctl.querySelector('.ss-slots input');
    const ranges = [...new Set(ordinaryPaints().map(q => q.range || 'My paints'))];
    rsel.innerHTML = ['All paints', ...ranges].map(r => `<option>${esc(r)}</option>`).join('');
    rsel.value = ranges.includes(S.paintRange) ? S.paintRange : 'All paints'; fancySelect(rsel);
    let kind = 'paint';
    const list = () => kind === 'speed' ? S.paints.filter(q => q.contrast) : rsel.value === 'All paints' ? ordinaryPaints() : ordinaryPaints().filter(q => (q.range || 'My paints') === rsel.value);
    const names = Object.keys(sc.roles).sort((a, b) => p ? byOrder(p, a, b) : a.localeCompare(b));
    const box = h('<div class="list ss-list"></div>'); body.appendChild(box);
    let plan = {};
    const sw = (sp) => sp.tri ? `<span class="sw" style="background:linear-gradient(135deg,${sp.hiHex} 0 30%,${sp.hex} 30% 65%,${sp.shadeHex} 65%)"></span>`
      : `<span class="sw" style="background:${sp.hex}"></span>`;
    const slotTxt = (sp) => sp.tri ? 'Speedpaint' : ['shade', 'wash', 'hi'].map(k => sp[k + 'Hex'] ? `<span class="sw mini" style="background:${sp[k + 'Hex']}" title="${esc(k === 'hi' ? 'Highlight' : k[0].toUpperCase() + k.slice(1))}: ${esc(sp[k + 'Name'] || sp[k + 'Hex'])}"></span>` : '').join('');
    const go = h(`<div class="row" style="margin-top:10px"><button class="primary ss-go"></button><button class="ss-back">← Back</button></div>`);
    const view = () => {
      const L = list(); plan = {}; box.innerHTML = '';
      for (const n of names) { const a = sc.roles[n]; if (!a || !/^#[0-9a-f]{6}$/i.test(a.hex || '')) continue;
        const b = snapSpec(a, kind, L, slotsIn.checked), same = specKey(a) === specKey(b); if (!same) plan[n] = b;
        box.appendChild(h(`<div class="item ss-row${same ? ' same' : ''}" data-n="${esc(n)}"><b class="ss-n">${esc(n)}</b>
          <span class="ss-from">${sw(a)}<span class="small">${esc(a.name || a.hex)}</span></span><span class="dim">→</span>
          <span class="ss-to">${same ? '<span class="small dim">already paints</span>' : `${sw(b)}<span class="small"><b>${esc(b.name)}</b></span><span class="ss-slots">${slotTxt(b)}</span>`}</span></div>`)); }
      const k = Object.keys(plan).length;
      go.querySelector('.ss-go').textContent = k ? `🎯 Snap ${k} colour${k === 1 ? '' : 's'}` : 'Nothing to change'; go.querySelector('.ss-go').disabled = !k;
      ctl.querySelectorAll('.p-kind button').forEach(b => b.classList.toggle('on', b.dataset.k === kind));
      rsel.classList.toggle('hidden', kind === 'speed'); ctl.querySelector('.ss-slots').classList.toggle('hidden', kind === 'speed');
    };
    ctl.querySelectorAll('.p-kind button').forEach(b => b.onclick = () => { kind = b.dataset.k; view(); });
    rsel.onchange = view; slotsIn.onchange = view;
    const ms = p ? (await DB.all('minis')).filter(m => m.projectId === p.id && m.schemeId === sc.id) : [];
    const foot = h(`<label class="chk"><input type="checkbox" class="ss-models"${ms.length ? ' checked' : ' disabled'}> ${ms.length ? `Also change it on the ${ms.length} model${ms.length === 1 ? '' : 's'} using this scheme` : 'No model uses this scheme yet'}</label>`);
    body.appendChild(foot); body.appendChild(go);
    go.querySelector('.ss-back').onclick = () => schemeMenu(sc, back);
    go.querySelector('.ss-go').onclick = async () => {
      const changed = Object.keys(plan); if (!changed.length) return;
      for (const n of changed) sc.roles[n] = plan[n];
      sc.updated = Date.now(); await DB.put('schemes', sc);
      if (foot.querySelector('input').checked && ms.length) {
        if (p) { for (const n of changed) { const pk = projKey(p, n); if (pk && pk !== n) delete p.paint[pk]; p.paint[pk || n] = clone(sc.roles[n]); } await saveProject(p); }
        for (const m0 of ms) { const m = S.mini && S.mini.id === m0.id ? S.mini : m0;
          if (m === S.mini) pushUndo();
          for (const n of changed) { const r = m.roles.find(x => lc(x) === lc(n)); if (r) m.paint[r] = withPlace(sc.roles[n], m.paint[r]); }
          m.updated = Date.now(); await DB.put('minis', m); if (m === S.mini) { partsChanged(); markLeaveSnap(); if (S.edRole) openPaintEditor(S.edRole); } }
      }
      status(`Snapped ${changed.length} colour${changed.length === 1 ? '' : 's'} of “${sc.name}” to paints${foot.querySelector('input').checked && ms.length ? `, on ${ms.length} model${ms.length === 1 ? '' : 's'}` : ''}`, 2500);
      back();
      if (p && !$('home').classList.contains('hidden') && S.homeView === p.id) openHome(p.id);
    };
    view();
  });
}
async function importScheme(obj, P = S.mini ? projById(S.mini.projectId) : projectFor()) {
  if (!obj || typeof obj.roles !== 'object') throw new Error('not a scheme');
  const roles = {};
  for (const [k, v] of Object.entries(obj.roles)) {
    if (!v || !/^#[0-9a-f]{6}$/i.test(v.hex)) continue;
    const spec = { name: String(v.name || '').slice(0, 40), hex: v.hex, metal: !!v.metal,
      wash: +v.wash || 0, highlight: +v.highlight || 0, shade: v.shade == null ? 1 : +v.shade };
    for (const k of ['shade', 'wash', 'hi']) if (/^#[0-9a-f]{6}$/i.test(v[k + 'Hex'] || '')) { spec[k + 'Hex'] = v[k + 'Hex']; spec[k + 'Name'] = String(v[k + 'Name'] || '').slice(0, 40); }
    if (v.tri) spec.tri = String(v.tri).slice(0, 40);
    if (Array.isArray(v.snapK)) { const k = v.snapK.filter(x => ['shade', 'wash', 'hi'].includes(x) && spec[x + 'Hex']); if (k.length) spec.snapK = k; }
    if (v.triFin && v.triFin.prev && v.triFin.set) { const num = (o) => Object.fromEntries(['shade', 'wash', 'highlight'].filter(k => typeof o[k] === 'number').map(k => [k, o[k]])); spec.triFin = { prev: num(v.triFin.prev), set: num(v.triFin.set) }; }
    roles[String(k).slice(0, 40)] = spec;
  }
  const sc = { id: DB.uid(), name: String(obj.name || 'Imported scheme').slice(0, 60), roles, updated: Date.now(), projectId: P?.id }; // (into the open project, v6.2)
  await DB.put('schemes', sc); S.schemes.push(sc);
  return sc;
}
$('btn-schemes').onclick = openSchemes;

// ---------- projects (v4.6) ----------
// A project groups models (mini.projectId) under a name and a category (the game, army or team it's for). It keeps the
// part names used on its models (project.names: offered first when naming a part) and one paint per name
// (project.paint, the project's scheme): a colour changed on one model becomes the project's colour, and the other
// models in the project take it when they're opened; a new model starts with the project's colours, and naming a part
// after one of the project's names paints it in that colour. The title screen (#home) lists the projects by category.
const lc = (s) => String(s || '').toLowerCase();
const projById = (id) => S.projects.find(p => p.id === id) || null;
const projKey = (p, n) => p ? Object.keys(p.paint).find(k => lc(k) === lc(n)) : undefined; // (names match whatever the case)
// v7.0: the project's colour order (p.order: names, case aside), set by holding and dragging a colour on the project
// screen; used there and by the colours under a model's picture. Names not in it come after, A to Z.
function byOrder(p, a, b) { const o = p && p.order ? p.order : [], i = o.indexOf(lc(a)), j = o.indexOf(lc(b));
  return (i < 0 ? 1e9 : i) - (j < 0 ? 1e9 : j) || abc(a, b); }
// v7.1: grouped colours (p.groups: lists of names, case aside), grouped on the project screen. A change to one colour
// in a group (its paint, shade, wash, highlight, finish, pattern…) is made to the others too: just that change, so
// what differs between them stays. Breaking a group up leaves the colours as they are.
const GROUP_COLS = ['#4ea1ff', '#f5a623', '#7ed321', '#d36cf0', '#50e3c2', '#ff7b7b', '#f8e71c', '#b0b8ff'];
function groupOf(p, n) { return p && p.groups ? p.groups.find(g => g.includes(lc(n))) || null : null; }
const oVal = (v) => v && typeof v === 'object' ? clone(v) : v;
// the keys that differ between b (before) and a (after), made the same on t; a pattern of another kind comes whole
function diffCopy(b, a, t, top = true) {
  for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (top && key === 'pattern') { const P0 = b.pattern, P1 = a.pattern;
      if (JSON.stringify(P0) === JSON.stringify(P1)) continue;
      if (!P1) delete t.pattern; else if (!P0 || !t.pattern || P0.kind !== P1.kind) t.pattern = withPlace({ pattern: P1 }, t).pattern; else diffCopy(P0, P1, t.pattern, false);
      continue; }
    if (JSON.stringify(b[key]) === JSON.stringify(a[key])) continue;
    if (key in a) t[key] = oVal(a[key]); else delete t[key];
  }
}
// map[name] changed from `before`: the same change to the other colours of its group in map (keys: the names it may
// change). Returns the names changed.
function groupSync(p, map, keys, name, before) {
  const after = map[name]; if (!after || JSON.stringify(after) === JSON.stringify(before)) return [];
  // v8.12/9.3 (issue #9): a pattern's second colour can be in a group of its own, as "name#2": then a change to it goes to
  // that group (other colours, or other colours' Colour 2), and the main colour's group no longer copies it.
  // v10.2: the same for what a colour fades to ("name#f") and what its Colour 2 fades to ("name#2f")
  const own = (s) => groupOf(p, name + s), out = new Set();
  const colDiff = (b, a, ks) => ks.filter(k => JSON.stringify(b?.[k]) !== JSON.stringify(a?.[k]));
  const put = (t, a, ks) => { for (const k of ks) { if (a && k in a) t[k] = oVal(a[k]); else delete t[k]; } };
  const key = (base) => keys.find(x => lc(x) === base);
  // the keys a (sub)colour's group copies: its own paint, less its fade when that is grouped on its own
  const ownKs = (s) => subKeys(s).filter(k => !(k === 'fade' && ((s === '' && own('#f')) || (s === '#2' && own('#2f')))));
  const toMember = (mem, src, ks) => { const s = subOf(mem), k = key(baseOf(mem)); if (!k || !map[k]) return;
    const t = subAt(map[k], s); if (!t) return; const kk = ks.filter(x => subKeys(s).includes(x)); if (!kk.length) return; put(t, src, kk); out.add(k); };
  const g1 = own('');
  if (g1) {
    let b = before, a = after;
    const masked = SUBS.filter(s => own(s)); // (grouped on their own: not copied with the main colour)
    if (b && masked.length) { a = clone(a); for (const s of masked) { const ta = subAt(a, s), tb = subAt(b, s); if (ta && tb) put(ta, tb, subKeys(s)); } }
    for (const mem of g1) { if (mem === lc(name)) continue;
      if (subOf(mem)) { toMember(mem, after, colDiff(before, after, ownKs(''))); continue; }
      const k = key(mem); if (!k) continue;
      if (!map[k] || !b) map[k] = withPlace(a, map[k]); else diffCopy(b, a, map[k]);
      out.add(k); }
  }
  for (const s of SUBS) { const gs = own(s), src = subAt(after, s); if (!gs || !src) continue;
    const ks = colDiff(subAt(before, s), src, ownKs(s));
    for (const mem of gs) if (mem !== lc(name) + s) toMember(mem, src, ks); }
  return [...out];
}
// v10.2: the parts of a colour that can be grouped on their own: its pattern's Colour 2, what it fades to, what Colour 2 fades to
const SUBS = ['#2', '#f', '#2f'];
const SUB_LABEL = { '#2': ' ◆2', '#f': ' fade', '#2f': ' ◆2 fade' };
const SUB_WORDS = { '#2': ' (Colour 2)', '#f': ' (fades to)', '#2f': ' (Colour 2 fades to)' };
const subOf = (n) => (/#(2f|2|f)$/.exec(n) || [''])[0];
const baseOf = (n) => n.slice(0, n.length - subOf(n).length);
const subAt = (o, s) => !o ? null : s === '' ? o : s === '#2' ? (o.pattern && o.pattern.kind !== 'blend' ? o.pattern : null) : s === '#f' ? o.fade || null : o.pattern?.fade || null;
const subKeys = (s) => s.endsWith('f') ? COL_KEYS.filter(k => k !== 'fade') : COL_KEYS;
const inGroup = (p, n) => ['', ...SUBS].some(s => groupOf(p, n + s));
// the chips for a colour's grouped-on-their-own parts (that it has), after its own chip
// v10.5 (UI review): shown joined on to the colour's own chip, without its name again: ◆2 with Colour 2's paint, and
// "fade" with a swatch going from the colour into what it fades to
function subChips(n, spec, cls) {
  return SUBS.map(s => { const c = subAt(spec, s); if (!c || !c.hex || c.off) return null; // (a fade switched off: no chip)
    const from = s === '#2f' ? spec.pattern.hex : spec.hex, bg = s === '#2' ? c.hex : `linear-gradient(90deg,${from},${c.hex})`;
    return h(`<button class="chip c2 ${cls}" data-n="${esc(n)}${s}" aria-label="${esc(n)}${SUB_WORDS[s]}"><span class="sw" style="background:${bg}"></span>${SUB_LABEL[s].trim()}</button>`); }).filter(Boolean);
}
// a colour's chip with its ◆2 / fade chips joined on (one piece, so they stay together in the strip and when dragged)
function chipUnit(b, subs) {
  if (!subs.length) return b;
  const u = h('<span class="chipgrp"></span>'); u.append(b, ...subs); return u;
}
// a colour's own paint (what a group member of Colour 2 takes), not its pattern or where things sit
const COL_KEYS = ['hex', 'name', 'metal', 'shade', 'wash', 'highlight', 'shadeHex', 'shadeName', 'washHex', 'washName', 'hiHex', 'hiName', 'tri', 'triFin', 'snapK', 'fade'];
// the open model's paint editor: its colour as last seen, so a change to it (from anywhere: sliders, swatches, the
// blend's handles on the picture, 📋 Paste) is spotted when it repaints and made to the rest of its group
function groupTick() {
  const m = S.mini, r = S.edRole, g = S.grpSnap; if (!m || !r || S.edMini !== m) return;
  const now = JSON.stringify(m.paint[r] || null);
  if (!g || g.m !== m || g.role !== r) { S.grpSnap = { m, role: r, json: now }; return; }
  if (g.json === now) return;
  const before = JSON.parse(g.json); g.json = now;
  if (performance.now() - (S.grpAt || 0) > 800) return; // (only changes made in the editor: not a scheme put on, ↶ etc.)
  const p = projById(m.projectId); if (!inGroup(p, r)) return;
  const done = groupSync(p, m.paint, m.roles, r, before);
  // members of the group on none of this model's colours: the project's colour (the other models take it when opened)
  const pk = Object.keys(p.paint).filter(k => !m.roles.some(x => lc(x) === lc(k)));
  if (groupSync(p, p.paint, pk, r, before).length) saveProject(p);
  if (done.length) { S.grpSnap.json = JSON.stringify(m.paint[r] || null); setTimeout(renderPalette, 0); }
}
async function setGroups(p, groups) { p.groups = groups.filter(g => g.length > 1); await saveProject(p);
  if (S.mini && S.mini.projectId === p.id) { S.edRole = null; renderPalette(); } } // (the paint editor's 🔗 line)
// v7.3 (from v7.1's project screen): selecting colours to group, in the project screen's names and the colours under a
// model's picture. box: its items have data-n (the name); sel: a Set of lower-case names (kept by the caller across
// re-renders); tip(n): an item's title; after(): once grouped or broken up. Returns the bar, view() and toggle(name).
// v9.5: remove(names): given (project screen only), a 🗑 button takes the selected colours out of the project.
function groupUI(p, sel, box, tip, after, remove) {
  const bar = h('<div class="row grp-bar hidden"><span class="grow small grp-n"></span><button class="grp-make">🔗 Group</button><button class="grp-out" title="Take the selected colours out of their group (the rest stay grouped)">Take out</button><button class="grp-break" title="Break up the group (the colours stay as they are)">Break up</button><button class="grp-rm danger hidden" title="Take the selected colours out of the project (models keep theirs)">🗑 Remove</button><button class="grp-x" title="Clear the selection">✕</button></div>');
  const shown = (n) => (box.querySelector(`[data-n="${CSS.escape(n)}"]`)?.dataset.n || [...box.querySelectorAll('[data-n]')].find(e => lc(e.dataset.n) === n)?.dataset.n || n).replace(/#(2f|2|f)$/, (x) => SUB_WORDS[x]);
  const view = () => {
    box.querySelectorAll('[data-n]').forEach(b => { const n = lc(b.dataset.n), g = groupOf(p, n);
      b.classList.toggle('sel', sel.has(n)); b.classList.toggle('grp', !!g);
      b.style.setProperty('--g', g ? GROUP_COLS[p.groups.indexOf(g) % GROUP_COLS.length] : '');
      b.title = (g ? `Grouped with ${g.filter(x => x !== n).map(shown).join(', ')}. ` : '') + (subOf(n) ? 'Tap to select it, to group it on its own' : tip(n)); });
    const S2 = [...sel], gs = [...new Set(S2.map(n => groupOf(p, n)).filter(Boolean))];
    const same = gs.length === 1 && S2.every(n => gs[0].includes(n));
    bar.classList.toggle('hidden', !sel.size);
    bar.querySelector('.grp-n').textContent = `${sel.size} selected${sel.size < 2 && !gs.length ? ': hold another' : ''}`;
    bar.querySelector('.grp-make').classList.toggle('hidden', sel.size < 2 || same);
    bar.querySelector('.grp-break').classList.toggle('hidden', !gs.length);
    bar.querySelector('.grp-out').classList.toggle('hidden', !gs.length); // (v10.2: one colour out, the rest stay grouped)
    bar.querySelector('.grp-rm').classList.toggle('hidden', !remove || !S2.some(n => !subOf(n))); };
  const toggle = (n) => { n = lc(n); sel.has(n) ? sel.delete(n) : sel.add(n); view(); try { navigator.vibrate?.(10); } catch {} };
  bar.querySelector('.grp-x').onclick = () => { sel.clear(); view(); };
  bar.querySelector('.grp-make').onclick = async () => { const gs = (p.groups || []).filter(g => g.some(n => sel.has(n)));
    const nu = [...new Set([...sel, ...gs.flat()])]; sel.clear(); await setGroups(p, [...(p.groups || []).filter(g => !gs.includes(g)), nu]);
    status(`Grouped ${nu.length} colours: a change to one is made to all of them`, 3000); after(); };
  bar.querySelector('.grp-break').onclick = async () => { const keep = (p.groups || []).filter(g => !g.some(n => sel.has(n))); sel.clear(); await setGroups(p, keep);
    status('Group broken up: the colours stay as they are', 2500); after(); };
  bar.querySelector('.grp-out').onclick = async () => { const out = [...sel].filter(n => groupOf(p, n)); sel.clear();
    await setGroups(p, (p.groups || []).map(g => g.filter(n => !out.includes(n))));
    status(`Took ${out.length > 1 ? `${out.length} colours` : shown(out[0])} out of ${out.length > 1 ? 'their groups' : 'its group'}: ${out.length > 1 ? 'they stay' : 'it stays'} as ${out.length > 1 ? 'they are' : 'it is'}`, 2500); after(); };
  if (remove) bar.querySelector('.grp-rm').onclick = async () => { const ns = [...sel].filter(n => !subOf(n)).map(n => shown(n)); if (!ns.length) return;
    if (!confirm(`Take ${ns.length > 1 ? `these ${ns.length} colours` : `“${ns[0]}”`} out of this project's names and colours? (Models keep theirs.)\n\n${ns.join(', ')}`)) return;
    sel.clear(); await remove(ns); status(`Took ${ns.length} colour${ns.length > 1 ? 's' : ''} out of the project`, 2500); after(); };
  return { bar, view, toggle };
}
async function saveProject(p) { p.updated = Date.now(); await DB.put('projects', p); }
async function newProject(name, category, from = null, what = { names: true, paint: true }) {
  const p = { id: DB.uid(), name: name.trim().slice(0, 60) || 'Project', category: (category || '').trim().slice(0, 60),
    names: from && what.names ? [...from.names] : [], paint: from && what.paint ? clone(from.paint) : {}, created: Date.now() };
  if (from && what.paint && from.groups) p.groups = clone(from.groups); // (v7.1)
  S.projects.push(p); await saveProject(p); return p;
}
function addProjName(p, n) { if (p && n && !p.names.some(x => lc(x) === lc(n))) { p.names.push(n); return true; } return false; }
// the model's part names and the colours it uses (or that name a part) go into its project; true if anything changed
function syncProjectFrom(m, p) {
  if (!m || !p) return false;
  const before = JSON.stringify([p.names, p.paint]);
  Object.values(m.partNames || {}).forEach(n => addProjName(p, n));
  const used = new Uint8Array(256); for (let i = 0; i < m.labels.length; i++) used[m.labels[i]] = 1;
  m.roles.forEach((r, i) => { const sp = m.paint[r]; if (!sp || !(used[i + 1] || p.names.some(x => lc(x) === lc(r)))) return;
    const k = projKey(p, r); if (k && k !== r) delete p.paint[k]; p.paint[r] = clone(sp); });
  return JSON.stringify([p.names, p.paint]) !== before;
}
// the project's colours replace the model's colours of the same names (a model opened after another was changed).
// v4.8: a pattern's or blend's placement stays the model's own (where it sits on this model's pose); the project
// shares the colours, which kind it is (and linear / radial). A model without it yet starts with the latest placement.
const PLACE_KEYS = ['angle', 'from', 'to', 'cx', 'cy', 'across', 'size', 'stretch', 'ratio', 'sx', 'sy', 'opacity', 'curve', 'folds'];
// v9.6: a fade's placement (each colour's, and Colour 2's) stays the model's own too, as a blend's did
const FADE_PLACE = ['angle', 'from', 'to', 'cx', 'cy', 'lx', 'ly', 'across', 'opacity', 'curve', 'folds'];
function keepPlace(src, mine) { // src: a copy of the project's / scheme's colour; mine: the model's colour
  const a = mine?.pattern, fp = (s, o) => { if (s && o) for (const key of FADE_PLACE) if (key in o) s[key] = o[key]; };
  if (src.pattern && a && a.kind === src.pattern.kind) for (const key of PLACE_KEYS) if (key in a) src.pattern[key] = a[key];
  fp(src.fade, mine?.fade); if (src.pattern && a) fp(src.pattern.fade, a.fade);
  return src;
}
function applyProjectTo(m, p) {
  if (!m || !p) return;
  for (const r of m.roles) { const k = projKey(p, r); if (!k) continue;
    m.paint[r] = keepPlace(clone(p.paint[k]), m.paint[r]); }
}
// v10.3: the scheme is everything: a model on one of the project's schemes looks as its scheme says. The project's colours
// (whatever was last changed on any model, maybe in another scheme) go only on the names its scheme doesn't set. (Before,
// a model opened in another scheme's colours still said it was on its own, and saving its changes overwrote that scheme.)
const schemeOfMini = (m, p = projById(m && m.projectId)) => m && m.schemeId ? schemesOf(p).find(sc => sc.id === m.schemeId) || null : null;
function applyLook(m, p) {
  if (!m) return; applyProjectTo(m, p); const sc = schemeOfMini(m, p); if (!sc) return;
  for (const r of m.roles) { const k = Object.keys(sc.roles).find(x => lc(x) === lc(r)); if (k && sc.roles[k]) m.paint[r] = withPlace(sc.roles[k], m.paint[r]); }
}
// ---------- 🖼 Side by side (v5.7): the project's models, photos along the top and painted beneath, as one image ----------
// v7.4: which pictures: the original photo, each model's colours as they are, and any of the project's saved schemes;
// the models across with one row each (one model: them side by side), ⇄ swaps rows and columns.
async function sideBySideSheet(p, ms) {
  const added = (m) => parseInt(m.id.slice(0, -5), 36) || 0; // (ids start with the time they were made: in the order added)
  let order = ms.slice().sort((a, b) => added(a) - added(b)).map(m => m.id), on = new Set(order), names = true, swap = false, same = localStorage.getItem('mp-sbs-same') !== '0', tok = 0;
  const scs = schemesOf(p), KINDS = [['orig', 'Original photo'], ['cur', 'Current colours'], ...scs.map(sc => [sc.id, sc.name])];
  const label = (k) => (KINDS.find(x => x[0] === k) || [k, ''])[1], pick = new Set(['orig', 'cur']);
  const byId = new Map(ms.map(m => [m.id, m])), done = new Map(); // ('id|kind' → canvas, painted once)
  openSheet('🖼 Side by side', (body) => {
    body.appendChild(infoTip('The models and their colour schemes as one image. Untick models to leave them out; ↑ moves one left. Each picked row below is a row of the image (with one model, they go side by side).', 'sbs'));
    const list = h('<div class="sbs-list"></div>'), prev = h('<div class="sbs-prev small dim">Painting the models…</div>');
    const kinds = h(`<div class="sbs-kinds"><div class="small">Show</div><div class="chips" style="flex-wrap:wrap">${KINDS.map(([k, l]) => `<button class="chip" data-k="${esc(k)}">${k === 'orig' ? '📷 ' : k === 'cur' ? '🎨 ' : ''}${esc(l)}</button>`).join('')}</div>${scs.length ? '' : '<div class="small dim">(Save colour schemes in the project to show them here too.)</div>'}</div>`);
    const opts = h('<div class="row small"><label class="chk"><input type="checkbox" class="sbs-names" checked> Names on the picture</label><label class="chk"><input type="checkbox" class="sbs-swap"> ⇄ Swap rows and columns</label><label class="chk" title="Every picture in a box of the same size"><input type="checkbox" class="sbs-same"> ▢ All the same size</label></div>');
    const save = h('<p><button class="primary sbs-save" disabled>⬇ Save image</button></p>');
    body.append(list, kinds, opts, prev, save);
    let img = null;
    const rows = () => { list.innerHTML = '';
      order.forEach((id, i) => { const m = byId.get(id), r = h(`<div class="sbs-row"><label class="chk"><input type="checkbox"${on.has(id) ? ' checked' : ''}></label><img src="${m.thumb}" alt=""><span class="grow">${esc(m.name)}</span><button class="sbs-up" title="Move left"${i ? '' : ' disabled'}>↑</button></div>`);
        r.querySelector('input').onchange = (e) => { e.target.checked ? on.add(id) : on.delete(id); build(); };
        r.querySelector('.sbs-up').onclick = () => { order.splice(i - 1, 0, order.splice(i, 1)[0]); rows(); build(); };
        list.appendChild(r); }); };
    const kview = () => kinds.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', pick.has(b.dataset.k)));
    kinds.querySelectorAll('.chip').forEach(b => b.onclick = () => { const k = b.dataset.k; pick.has(k) ? pick.delete(k) : pick.add(k); kview(); build(); });
    const pic = async (id, k, t) => { const key = id + '|' + k; if (done.has(key)) return done.get(key);
      prev.textContent = `Painting ${byId.get(id).name}${k === 'orig' || k === 'cur' ? '' : ` in “${label(k)}”`}…`; await new Promise(r => setTimeout(r, 20));
      const m = id === S.mini?.id ? S.mini : await DB.get('minis', id), sc = k === 'orig' || k === 'cur' ? null : scs.find(x => x.id === k);
      const [a, b] = await paintedOf(m, p, sc); done.set(id + '|orig', a); if (k !== 'orig') done.set(key, b); return t === tok ? done.get(key) : null; };
    const build = async () => { const t = ++tok, ids = order.filter(id => on.has(id)), ks = KINDS.map(x => x[0]).filter(k => pick.has(k)); save.firstChild.disabled = true;
      if (!ids.length || !ks.length) { prev.textContent = !ids.length ? 'Tick at least one model.' : 'Pick at least one thing to show.'; img = null; prev.innerHTML = prev.textContent; return; }
      const across = (ids.length === 1) !== swap; // (true: the schemes across, a row per model)
      const grid = [];
      for (const [r, a] of (across ? ids : ks).entries()) { grid.push([]);
        for (const b of (across ? ks : ids)) { const cv = await pic(across ? a : b, across ? b : a, t); if (t !== tok) return; grid[r].push(cv); } }
      const mName = (id) => byId.get(id).name;
      img = across ? sideBySide(grid, ks.map(label), ids.map(mName), names, same) : sideBySide(grid, ids.map(mName), ks.map(label), names, same);
      prev.innerHTML = ''; const pv = newCv(1, 1), k = Math.min(1, 1600 / img.width); pv.width = Math.round(img.width * k); pv.height = Math.round(img.height * k);
      pv.getContext('2d').drawImage(img, 0, 0, pv.width, pv.height); prev.appendChild(pv);
      prev.appendChild(h(`<div class="small dim">${img.width} × ${img.height} pixels</div>`)); save.firstChild.disabled = false; };
    opts.querySelector('.sbs-names').onchange = (e) => { names = e.target.checked; build(); };
    opts.querySelector('.sbs-swap').onchange = (e) => { swap = e.target.checked; build(); };
    opts.querySelector('.sbs-same').checked = same;
    opts.querySelector('.sbs-same').onchange = (e) => { same = e.target.checked; localStorage.setItem('mp-sbs-same', same ? '1' : '0'); build(); };
    save.firstChild.onclick = () => { if (img) img.toBlob(b => download(`${(p.name || 'project').replace(/[^\w -]+/g, '')}-side-by-side.jpg`, b), 'image/jpeg', 0.92); };
    rows(); kview(); build();
  });
}
// ---------- 👀 Compare (v9.4, issue #14): chosen models side by side, live, while a scheme's colours are changed ----------
// Each model is painted off-screen at ≤ CMP_SIDE px (its labels and parts shrunk to match, nearest pixel), so a change
// repaints them all in a moment. The colours edited are the scheme's (or the project's own), saved as they change; on
// closing they go on the models using that scheme, as the project screen's scheme colour sheet does (pushColours).
const CMP_SIDE = 560;
const nearestMap = (A, w0, h0, w, hh, B = new Uint8Array(w * hh), W = w, ox = 0, oy = 0) => { // A (w0×h0) scaled to w×hh, into B (W wide) at ox, oy
  const xs = new Int32Array(w); for (let x = 0; x < w; x++) xs[x] = Math.min(w0 - 1, Math.floor((x + 0.5) * w0 / w));
  for (let y = 0; y < hh; y++) { const row = Math.min(h0 - 1, Math.floor((y + 0.5) * h0 / hh)) * w0, o = (y + oy) * W + ox; for (let x = 0; x < w; x++) B[o + x] = A[row + xs[x]]; }
  return B; };
async function cmpEntry(m0) {
  const live = !!(S.mini && S.orig && m0.id === S.mini.id), m = live ? S.mini : m0;
  if (!live) migrate(m);
  const src = live ? S.origCv : await createImageBitmap(m.photo), W0 = src.width, H0 = src.height;
  if (!m.labels || m.labels.length !== W0 * H0) return null;
  const k = Math.min(1, CMP_SIDE / Math.max(W0, H0)), w = Math.max(1, Math.round(W0 * k)), hh = Math.max(1, Math.round(H0 * k));
  const cv = newCv(w, hh), g = cv.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, w, hh);
  const orig = g.getImageData(0, 0, w, hh);
  return { id: m.id, base: m, labels: nearestMap(m.labels, W0, H0, w, hh), parts: m.parts && m.parts.length === W0 * H0 ? nearestMap(m.parts, W0, H0, w, hh) : null,
    orig, prep: prepare(orig), w, hh, cv: newCv(w, hh) };
}
function cmpPaint(e, p, sc) { // (a copy of the model in the project's colours, then the scheme: the model itself isn't changed)
  const m = { ...e.base, labels: e.labels, parts: e.parts, roles: [...e.base.roles], paint: clone(e.base.paint) };
  applyProjectTo(m, p); if (sc) applyScheme(m, sc);
  const keep = {}; for (const k of SWAP) keep[k] = S[k];
  try { Object.assign(S, { mini: m, orig: e.orig, prep: e.prep, refs: null, refsDirty: true, band: null, bandKey: null, warp: null, out: new ImageData(e.w, e.hh), outCv: e.cv,
      cleanPrep: null, cleanFor: null, cleanKey: null, partsVer: -1, stroke: null }); paintNow(true); }
  finally { Object.assign(S, keep); }
  e.m = m;
}
async function compareSheet(p, ms) {
  const added = (m) => parseInt(m.id.slice(0, -5), 36) || 0, order = ms.slice().sort((a, b) => added(a) - added(b)), byId = new Map(order.map(m => [m.id, m]));
  const on = new Set(order.slice(0, 4).map(m => m.id)), ents = new Map(), figs = new Map(), changed = new Map(); // (changed: scheme id, '' for the project's colours → names)
  const scs = schemesOf(p); let sc = (S.mini && S.mini.projectId === p.id && scs.find(x => x.id === S.mini.schemeId)) || null, sel = null, ptok = 0, rT = null, saveT2 = null;
  const mapOf = () => sc ? sc.roles : p.paint;
  const store = async (x) => { if (x) { x.updated = Date.now(); await DB.put('schemes', x); } else await saveProject(p); };
  const getEnt = (id) => { if (!ents.has(id)) ents.set(id, new Promise(r => setTimeout(r, 20)).then(() => cmpEntry(byId.get(id))).catch(() => null)); return ents.get(id); };
  openSheet('👀 Compare', (body) => {
    $('sheet').classList.add('wide');
    { const t = infoTip('The models side by side in one scheme. Tap a colour, or a part of a picture, and change it: every model shows it at once. Changes are saved to the scheme and go on its models when you close this.', 'compare'); t.classList.add('cmp-help'); body.appendChild(t); }
    const mods = h(`<div class="chips cmp-models">${order.map(m => `<button class="chip" data-id="${esc(m.id)}"><img src="${m.thumb}" alt="">${esc(m.name)}</button>`).join('')}</div>`);
    const schs = h(`<div class="chips cmp-schemes"><button class="chip" data-s="">🎨 Project colours</button>${scs.map(x => `<button class="chip" data-s="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`);
    const pics = h('<div class="cmp-pics"></div>'), cols = h('<div class="chips cmp-cols"></div>'), ed = h('<div class="cmp-ed"></div>');
    const size = sameSizePanel(p, ms, async () => { ents.clear(); figs.clear(); for (const m of order) { const nu = S.mini && S.mini.id === m.id ? S.mini : await DB.get('minis', m.id); if (nu) byId.set(m.id, nu); } layout(); });
    body.append(mods, schs, pics, h('<div class="small sec">Colours</div>'), cols, ed, size);
    const mview = () => mods.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', on.has(b.dataset.id)));
    const sview = () => schs.querySelectorAll('.chip').forEach(b => b.classList.toggle('on', b.dataset.s === (sc ? sc.id : '')));
    const names = () => Object.keys(mapOf()).filter(n => mapOf()[n]).sort((a, b) => byOrder(p, a, b));
    const cview = () => { const map = mapOf(); cols.innerHTML = '';
      for (const n of names()) { const b = h(`<button class="chip${n === sel ? ' on' : ''}"><span class="sw"></span>${esc(n)}</button>`); b.querySelector('.sw').style.background = map[n].hex || '#888'; b.onclick = () => pickCol(n); cols.appendChild(b); }
      if (!cols.children.length) cols.appendChild(h(`<span class="small dim">${sc ? 'This scheme has no colours yet.' : 'The project has no colours yet.'}</span>`)); };
    const paintAll = async () => { const t = ++ptok;
      for (const m of order) { if (!on.has(m.id)) continue; const e = await getEnt(m.id); if (t !== ptok) return; if (!e) continue;
        cmpPaint(e, p, sc); await new Promise(r => setTimeout(r, 0)); if (t !== ptok) return; } };
    const repaint = () => { clearTimeout(rT); rT = setTimeout(paintAll, 50); };
    const layout = async () => { const ids = order.filter(m => on.has(m.id)).map(m => m.id); pics.innerHTML = '';
      if (!ids.length) { pics.appendChild(h('<div class="small dim">Tap a model above to show it.</div>')); return; }
      for (const id of ids) { let f = figs.get(id);
        if (!f) { f = h(`<figure><div class="cmp-wait small dim">Painting…</div><figcaption>${esc(byId.get(id).name)}</figcaption></figure>`); figs.set(id, f);
          getEnt(id).then(e => { if (figs.get(id) !== f) return; f.querySelector('.cmp-wait')?.replaceWith(e ? e.cv : h('<div class="small dim">Couldn’t load this photo</div>')); if (e) e.cv.onclick = (ev) => tapPic(e, ev); }); }
        pics.appendChild(f); }
      paintAll(); };
    const tapPic = (e, ev) => { if (!e.m) return; const r = e.cv.getBoundingClientRect(), x = Math.min(e.w - 1, Math.max(0, Math.floor((ev.clientX - r.left) / r.width * e.w))), y = Math.min(e.hh - 1, Math.max(0, Math.floor((ev.clientY - r.top) / r.height * e.hh)));
      const v = e.labels[y * e.w + x], role = v ? e.m.roles[v - 1] : null; if (!role) { status('Nothing painted there', 1500); return; }
      const n = names().find(x => lc(x) === lc(role)); if (!n) { status(`“${role}” isn’t one of ${sc ? 'this scheme’s' : 'the project’s'} colours`, 2200); return; }
      pickCol(n); ed.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
    const pickCol = (n) => { sel = n; cview(); ed.innerHTML = ''; const map = mapOf(); if (!n || !map[n]) { sel = null; return; }
      const x = sc, key = x ? x.id : ''; let before = clone(map[n]);
      const mates = (groupOf(p, n) || []).filter(y => y !== lc(n));
      ed.appendChild(h(`<div class="row cmp-edhead"><span class="sw"></span><b class="grow">${esc(n)}</b><span class="small dim">${esc(x ? x.name : 'Project colours')}</span></div>`));
      if (mates.length) ed.appendChild(h(`<div class="small pe-grp">🔗 Grouped with ${mates.map(y => `<b>${esc(y)}</b>`).join(', ')}: changes go to them too</div>`));
      const head = () => { ed.querySelector('.cmp-edhead .sw').style.background = map[n].hex || '#888'; }; head();
      const pane = colourPane({ get: () => map[n], defs: () => specFromPaint({}),
        changed: () => { const ch = changed.get(key) || new Set(); changed.set(key, ch); ch.add(n);
          for (const y of groupSync(p, map, Object.keys(map), n, before)) ch.add(y);
          before = clone(map[n]); clearTimeout(saveT2); saveT2 = setTimeout(() => store(x), 400);
          head(); cols.querySelectorAll('.chip').forEach(b => { const nm = b.textContent; if (map[nm]) b.querySelector('.sw').style.background = map[nm].hex || '#888'; }); repaint(); },
        base: (pp) => { const old = map[n]; map[n] = old ? { ...old, name: pp.name, hex: pp.hex, metal: !!pp.metal } : specFromPaint(pp); } });
      ed.appendChild(pane); pane.view(); };
    mods.querySelectorAll('.chip').forEach(b => b.onclick = () => { const id = b.dataset.id; on.has(id) ? on.delete(id) : on.add(id); mview(); layout(); });
    schs.querySelectorAll('.chip').forEach(b => b.onclick = () => { const nu = scs.find(x => x.id === b.dataset.s) || null; if (nu === sc) return;
      clearTimeout(saveT2); store(sc); sc = nu; sview(); const keepSel = sel && names().find(x => lc(x) === lc(sel)); pickCol(keepSel || null); repaint(); });
    S.sheetOnClose = async () => { $('sheet').classList.remove('wide'); clearTimeout(saveT2); ptok++;
      if (changed.size) { const all = (await DB.all('minis')).filter(m => m.projectId === p.id);
        for (const [key, ch] of changed) { const x = key ? scs.find(y => y.id === key) : null; await store(x); await pushColours(p, x, ch, all.filter(m => !x || m.schemeId === x.id)); } }
      else await store(sc);
      if (!$('home').classList.contains('hidden') && S.homeView === p.id) openHome(p.id); };
    mview(); sview(); cview(); layout();
  });
}
// ---------- ▢ Same size photos (v9.4, issue #14) ----------
// Every photo of a project at one width and height. scale: each is first scaled to one height (the tallest, with the box
// no more than MAX_SIDE across), so the models come out a similar size; else each keeps its pixels and is only padded.
// The gap round a photo is filled from its own edge pixels. Labels and parts are moved (scaled to the nearest pixel), and
// so are what's placed in photo fractions (the model's outline, transfers); a pattern is set to land on the same spots.
function sameSizeTarget(dims, scale) {
  if (!scale) return { W: Math.max(...dims.map(d => d[0])), H: Math.max(...dims.map(d => d[1])), k: () => 1 };
  const A = Math.max(...dims.map(d => d[0] / d[1])), H = Math.min(Math.max(...dims.map(d => d[1])), Math.floor(MAX_SIDE / Math.max(1, A)));
  return { W: Math.max(...dims.map(d => Math.min(MAX_SIDE, Math.round(d[0] * H / d[1])))), H, k: (d) => H / d[1] };
}
const photoDims = async (m) => { if (S.mini && S.orig && S.mini.id === m.id) return [S.orig.width, S.orig.height];
  if (m.w && m.h && m.labels && m.labels.length === m.w * m.h) return [m.w, m.h]; const b = await createImageBitmap(m.photo); return [b.width, b.height]; };
async function resizeModel(m, p, W, H, k) {
  const live = !!(S.mini && S.mini === m && S.orig), src = live ? S.origCv : await createImageBitmap(m.photo), w0 = src.width, h0 = src.height;
  const w = Math.min(W, Math.max(1, Math.round(w0 * k))), hh = Math.min(H, Math.max(1, Math.round(h0 * k))), ox = (W - w) >> 1, oy = (H - hh) >> 1;
  if (W === w0 && H === h0 && w === w0 && hh === h0) return false;
  const sc = newCv(w, hh), sg = sc.getContext('2d'); sg.imageSmoothingQuality = 'high'; sg.drawImage(src, 0, 0, w, hh);
  const out = newCv(W, H), g = out.getContext('2d'); g.drawImage(sc, ox, oy);
  const R = W - ox - w, B = H - oy - hh;
  if (ox || R || oy || B) { // (the border: the photo's edge pixels stretched outwards, from a blurred copy so specks don't make streaks)
    const r = Math.max(3, Math.round(Math.min(w, hh) / 80)), i = Math.min(r * 2, (Math.min(w, hh) >> 1) - 1), bl = newCv(w, hh), bg = bl.getContext('2d');
    bg.drawImage(sc, 0, 0); bg.filter = `blur(${r}px)`; bg.drawImage(sc, 0, 0); bg.filter = 'none';
    const tmp = newCv(W, H), tg = tmp.getContext('2d'); tg.drawImage(bl, ox, oy);
    if (ox) tg.drawImage(bl, i, 0, 1, hh, 0, oy, ox, hh); if (R) tg.drawImage(bl, w - 1 - i, 0, 1, hh, ox + w, oy, R, hh);
    if (oy) tg.drawImage(tmp, 0, oy + i, W, 1, 0, 0, W, oy); if (B) tg.drawImage(tmp, 0, oy + hh - 1 - i, W, 1, 0, oy + hh, W, B);
    if (ox) g.drawImage(tmp, 0, 0, ox, H, 0, 0, ox, H); if (R) g.drawImage(tmp, ox + w, 0, R, H, ox + w, 0, R, H);
    if (oy) g.drawImage(tmp, ox, 0, w, oy, ox, 0, w, oy); if (B) g.drawImage(tmp, ox, oy + hh, w, B, ox, oy + hh, w, B); }
  const move = (A) => nearestMap(A, w0, h0, w, hh, new Uint8Array(W * H), W, ox, oy);
  m.labels = m.labels && m.labels.length === w0 * h0 ? move(m.labels) : new Uint8Array(W * H);
  if (m.parts) m.parts = m.parts.length === w0 * h0 ? move(m.parts) : null;
  const fx = (x) => (x * w + ox) / W, fy = (y) => (y * hh + oy) / H, ks = (w / w0 + hh / h0) / 2, L0 = Math.max(w0, h0), L1 = Math.max(W, H);
  if (m.keep) m.keep = m.keep.map(([px, py]) => [fx(px), fy(py)]);
  for (const t of m.transfers || []) { t.x = fx(t.x); t.y = fy(t.y); if (typeof t.size === 'number') t.size = t.size * L0 * ks / L1; }
  if (p) applyLook(m, p); // (what the model shows: its patterns' placement is then written on the model itself)
  for (const sp of Object.values(m.paint || {})) { const P = sp && sp.pattern; if (!P || !PATTERNS[P.kind] || P.kind === 'blend' || typeof P.size !== 'number') continue;
    const sz = Math.max(2, P.size * L0) * ks, an = (P.angle || 0) * Math.PI / 180, c = Math.cos(an), s = Math.sin(an), asp = P.stretch || 1;
    P.sx = (P.sx || 0) - (ox * c + oy * s) / sz; P.sy = (P.sy || 0) - (-ox * s + oy * c) / (sz * asp); P.size = sz / L1; } // (the lattice is worked out at pixel positions)
  m.w = W; m.h = H; delete m.depth; delete m.feat; // (the AI depth map and the parts' features are worked out again)
  m.photo = await new Promise(r => out.toBlob(r, 'image/jpeg', 0.92)); m.thumb = thumbOf(out); m.updated = Date.now();
  if (live) { S.sam.embedded = false; S.sam.token++;
    resetUndo(); S.last = null; S.taps = []; S.tapQueue = []; S.decoding = false;
    setImage(out); fitView(); partsChanged(); embedCurrent();
    if (S.depthWant && S.depthWant.mini === m) S.depthWant = null; if (m.shape === 'ai') wantDepth(); markLeaveSnap(); }
  await DB.put('minis', m);
  return true;
}
async function sameSizeModels(p, scale) {
  if (S.mini && S.mini.projectId === p.id) await saveNow();
  const ms = (await DB.all('minis')).filter(m => m.projectId === p.id).map(m => S.mini && S.mini.id === m.id ? S.mini : m);
  if (!ms.length) return { n: 0 };
  const dims = []; for (const m of ms) dims.push(await photoDims(m));
  const T = sameSizeTarget(dims, scale); let n = 0;
  for (const [i, m] of ms.entries()) { status(`Resizing ${m.name} (${i + 1} of ${ms.length})…`); await new Promise(r => setTimeout(r, 20));
    if (await resizeModel(m, p, T.W, T.H, T.k(dims[i]))) n++; }
  status(n ? `${n} photo${n === 1 ? '' : 's'} now ${T.W} × ${T.H}` : `The photos are all ${T.W} × ${T.H} already`, 3000);
  return { n, W: T.W, H: T.H };
}
function sameSizePanel(p, ms, after) {
  const el = h(`<details class="cmp-size"><summary>▢ Make every photo in the project the same size…</summary>
    <p class="small">Gives all ${ms.length === 1 ? 'the project’s photo' : `the project’s ${ms.length} photos`} one width and height, with a border round the smaller ones (filled from the photo’s own edges). Parts, names, colours, outlines and transfers move with the photo. ↶ can’t undo this: ⋮ → Back up everything first if you’re unsure.</p>
    <label class="chk"><input type="radio" name="cmp-sz" value="scale" checked> Scale them to the same height first (the models come out a similar size)</label>
    <label class="chk"><input type="radio" name="cmp-sz" value="pad"> Only add borders (each photo keeps its own size)</label>
    <p class="row"><button class="cmp-size-go">▢ Make them the same size</button><span class="small dim cmp-size-info"></span></p></details>`);
  const info = el.querySelector('.cmp-size-info'), scale = () => el.querySelector('input[value="scale"]').checked;
  let dims = null; const show = async () => { if (!el.open) return; dims ||= await Promise.all(ms.map(m => photoDims(S.mini && S.mini.id === m.id ? S.mini : m)).map(x => x.catch(() => [1, 1])));
    const T = sameSizeTarget(dims, scale()); info.textContent = `→ ${T.W} × ${T.H} pixels`; };
  el.addEventListener('toggle', show); el.querySelectorAll('input').forEach(i => i.onchange = show);
  el.querySelector('.cmp-size-go').onclick = async (e) => { const b = e.target; if (!confirm('Change every photo in this project to the same size? ↶ can’t undo it.')) return;
    b.disabled = true; try { const r = await sameSizeModels(p, scale()); dims = null; await show(); if (r.n && after) await after(r); } finally { b.disabled = false; } };
  return el;
}
// ---------- renaming a name (v5.6) ----------
// Names are colours, so renaming one (✎ Rename colour in the paint editor, or tapping it on the project screen) renames
// the colour and the parts named after it. By default on all the project's models and in the project's names and
// colours, keeping the colour; "Face" → "Skin" tidies the project's words, it doesn't change the models. A new name
// that's already used joins the two into one colour (the user picks which colour stays).
const usesName = (m, n) => m.roles.some(r => lc(r) === lc(n)) || Object.values(m.partNames || {}).some(x => lc(x) === lc(n));
const withPlace = (src, mine) => keepPlace(clone(src), mine); // (a pattern's / fade's placement stays the model's own)
// one model: its parts named old and its colour old become nu. keep: 'old' / 'new', whose colour stays when nu is
// already a colour of the model; pspec: the project's colour for nu (the model takes it), or null
function renameIn(m, old, nu, keep = 'old', pspec = null) {
  const N = m.partNames || {}; for (const id of Object.keys(N)) if (lc(N[id]) === lc(old)) N[id] = nu;
  const io = m.roles.findIndex(r => lc(r) === lc(old));
  if (io >= 0) { const or = m.roles[io], inn = m.roles.findIndex((r, i) => i !== io && lc(r) === lc(nu)), so = m.paint[or];
    let sp = so;
    if (inn >= 0) { // two colours become one: what's painted in old is painted in nu
      const nr = m.roles[inn], sn = m.paint[nr], L = m.labels, a = io + 1, b = inn + 1;
      for (let i = 0; i < L.length; i++) { let v = L[i]; if (v === a) v = b; if (v > a) v--; L[i] = v; }
      m.roles.splice(io, 1); m.roles[m.roles.indexOf(nr)] = nu; delete m.paint[nr];
      sp = keep === 'new' ? (sn || so) : (so || sn);
    } else m.roles[io] = nu;
    delete m.paint[or]; if (sp) m.paint[nu] = sp;
    if (m.photoPaint && m.photoPaint[or]) { delete m.photoPaint[or]; m.photoPaint[nu] = 1; } }
  if (pspec && m.roles.includes(nu)) m.paint[nu] = withPlace(pspec, m.paint[nu]);
}
// the project: old's name and colour become nu's (joined with nu's, if it had one); returns the colour nu now has
function renameInProject(p, old, nu, keep = 'old') {
  const ko = projKey(p, old), kn = lc(nu) === lc(old) ? undefined : projKey(p, nu), so = ko && p.paint[ko], sn = kn && p.paint[kn];
  const sp = keep === 'new' ? (sn || so) : (so || sn);
  if (ko) delete p.paint[ko]; if (kn) delete p.paint[kn]; if (sp) p.paint[nu] = sp;
  const at = p.names.findIndex(x => lc(x) === lc(old)); p.names = p.names.filter(x => lc(x) !== lc(old) && lc(x) !== lc(nu));
  p.names.splice(at < 0 ? p.names.length : Math.min(at, p.names.length), 0, nu);
  return sp || null;
}
// rename old → nu: on the open model (if it's in the project, or `all` is off) and, with `all`, on the project's other
// models and in the project. Returns how many models changed. (↶ undoes it on the open model only.)
async function renameName(p, old, nu, { all = true, keep = 'old' } = {}) {
  nu = nu.trim().slice(0, 40); if (!nu || nu === old) return 0;
  const m = S.mini && (!all || (p && S.mini.projectId === p.id)) && usesName(S.mini, old) ? S.mini : null;
  if (S.mini) await saveNow(); // (the project has the open model's latest colours first)
  const pspec = all && p ? renameInProject(p, old, nu, keep) : null;
  if (all && p && p.groups) p.groups = p.groups.map(g => [...new Set(g.map(n => baseOf(n) === lc(old) ? lc(nu) + subOf(n) : n))]).filter(g => g.length > 1); // (v7.1; v9.3: and its Colour 2; v10.2: and fades)
  let n = 0;
  if (m) { finishLast(); pushUndo(); renameIn(m, old, nu, keep, pspec); n++; }
  if (all && p) { for (const o of await DB.all('minis')) { if (o.projectId !== p.id || (S.mini && o.id === S.mini.id) || !usesName(o, old)) continue;
      migrate(o); renameIn(o, old, nu, keep, pspec); o.updated = Date.now(); await DB.put('minis', o); n++; }
    await saveProject(p); }
  rememberName(nu);
  if (m) { S.edRole = null; S.active = Math.max(0, Math.min(S.active, m.roles.length - 1)); partsChanged(); await saveNow(); }
  return n;
}
// take names out of a project's names and colours, and out of its groups (with their Colour 2); models keep theirs
async function removeProjNames(p, names) {
  for (const old of names) { const k = projKey(p, old); p.names = p.names.filter(x => lc(x) !== lc(old)); if (k) delete p.paint[k];
    if (p.groups) p.groups = p.groups.map(g => g.filter(n => baseOf(n) !== lc(old))).filter(g => g.length > 1); }
  await saveProject(p);
}
// the sheet: from 'paint' (the open model's colour) or 'project' (a name on the project screen)
async function renameSheet(p, old, from = 'paint') {
  const m = S.mini && (from === 'paint' || (p && S.mini.projectId === p.id)) ? S.mini : null;
  const others = p ? (await DB.all('minis')).filter(o => o.projectId === p.id && (!m || o.id !== m.id) && usesName(o, old)).length : 0;
  const colOf = (n, all) => { const k = all && p && projKey(p, n), r = m && m.roles.find(x => lc(x) === lc(n)); return (k && p.paint[k]) || (r && m.paint[r]) || null; };
  const named = (all) => [...(m ? [...m.roles, ...Object.values(m.partNames || {})] : []), ...(all && p ? [...p.names, ...Object.keys(p.paint)] : [])];
  openSheet(`Rename “${old}”`, (body) => {
    const row = h('<div class="row"><input type="text" class="grow" maxlength="40"><button class="primary">✓ Rename</button></div>'); body.appendChild(row);
    const inp = row.querySelector('input'); inp.value = old;
    const total = others + (m && usesName(m, old) ? 1 : 0);
    const scope = from === 'paint' && others ? h(`<label class="chk small rn-all"><input type="checkbox" checked> Also on the other ${others} model${others > 1 ? 's' : ''} in “${esc(p.name)}”</label>`) : null;
    body.appendChild(scope || h(`<p class="small dim">${p ? `Renames it ${total > 1 ? `on all ${total} models` : total ? 'on the model' : ''} in “${esc(p.name)}”${total ? ' and' : ''} in the project’s names` : 'Renames it on this model'}. The colour stays the same.</p>`));
    const note = h('<div class="rn-join small"></div>'); body.appendChild(note);
    let keep = 'old';
    const all = () => !scope || scope.querySelector('input').checked;
    const view = () => { const n = inp.value.trim(), a = all();
      const hit = n && lc(n) !== lc(old) ? named(a).find(x => lc(x) === lc(n)) : null; note.innerHTML = '';
      if (!hit) return;
      const co = colOf(old, a), cn = colOf(hit, a);
      note.appendChild(h(`<p>“${esc(hit)}” is already a name: the two become one.${co && cn && co.hex !== cn.hex ? ' Keep the colour of:' : ''}</p>`));
      if (co && cn && co.hex !== cn.hex) { const ch = h(`<div class="chips"><button class="chip" data-k="old"><span class="sw" style="background:${co.hex}"></span>${esc(old)}</button><button class="chip" data-k="new"><span class="sw" style="background:${cn.hex}"></span>${esc(hit)}</button></div>`);
        ch.querySelectorAll('.chip').forEach(b => { b.classList.toggle('on', b.dataset.k === keep); b.onclick = () => { keep = b.dataset.k; view(); }; }); note.appendChild(ch); } };
    inp.addEventListener('input', view); if (scope) scope.querySelector('input').onchange = view;
    const go = async () => { const n = inp.value.trim(); if (!n || n === old) { closeSheet(); return; }
      const hit = lc(n) !== lc(old) ? named(all()).find(x => lc(x) === lc(n)) : null, nu = hit || n; // (joins keep the existing spelling)
      closeSheet(); const k = await renameName(p, old, nu, { all: all(), keep });
      status(`Renamed “${old}” to “${nu}”${k > 1 ? ` on ${k} models` : ''}`, 2500);
      if (from === 'project') openHome(p.id); else if (S.mini && S.mini.roles.includes(nu)) openPaintEditor(nu); };
    row.querySelector('button').onclick = go; inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    if (from === 'project') { const rm = h('<p><button class="danger">Take it out of the project</button></p>'); body.appendChild(rm);
      rm.querySelector('button').onclick = async () => { if (!confirm(`Take “${old}” out of this project's names and colours? (Models keep theirs.)`)) return;
        await removeProjNames(p, [old]); closeSheet(); openHome(p.id); }; }
    view();
  });
}
// v6.2: each scheme belongs to one project (scheme.projectId): the Schemes sheet and the project screen show that
// project's only, and editing or deleting one changes no other project's. Schemes from before were shared by all:
// each goes to every project whose models use it (a copy each), else to the project its name has, else (used by none)
// to every project, so none goes missing; the owner deletes the ones not wanted.
const schemesOf = (p) => p ? S.schemes.filter(sc => sc.projectId === p.id) : [];
async function adoptSchemes() {
  const loose = S.schemes.filter(sc => !projById(sc.projectId)); if (!loose.length || !S.projects.length) return;
  const minis = await DB.all('minis');
  for (const sc of loose) {
    let to = [...new Set(minis.filter(m => m.schemeId === sc.id && projById(m.projectId)).map(m => m.projectId))];
    if (!to.length) { // else the project it's named after ("Nobles black and purple" → Nobles), else all of them
      const w = ` ${lc(sc.name).replace(/[^a-z0-9]+/g, ' ')} `, named = (p) => { const n = lc(p.name).replace(/[^a-z0-9]+/g, ' ').trim(); return n && w.includes(` ${n} `) || w.includes(` ${n.replace(/s$/, '')} `); };
      const q = S.projects.find(p => lc(p.name) === lc(sc.name)) || S.projects.filter(named).sort((a, b) => b.name.length - a.name.length)[0];
      to = q ? [q.id] : S.projects.map(p => p.id); }
    for (const [k, pid] of to.entries()) {
      if (k === 0) { sc.projectId = pid; await DB.put('schemes', sc); continue; }
      const c = { ...clone(sc), id: DB.uid() + k, projectId: pid }; await DB.put('schemes', c); S.schemes.push(c);
      for (const m of minis) if (m.schemeId === sc.id && m.projectId === pid) { m.schemeId = c.id; (m.transfers || []).forEach(t => { if (t.scheme === sc.id) t.scheme = c.id; }); await DB.put('minis', m); }
      if (S.mini && S.mini.schemeId === sc.id && S.mini.projectId === pid) S.mini.schemeId = c.id;
    }
  }
}
// models from before v4.6 go into a project "My models"
async function adoptOrphans() {
  const minis = await DB.all('minis'), orphans = minis.filter(m => !projById(m.projectId)); if (!orphans.length) return;
  const p = S.projects.find(q => q.name === 'My models' && !q.category) || await newProject('My models', '');
  for (const m of orphans.sort((a, b) => a.updated - b.updated)) { m.projectId = p.id; migrate(m); syncProjectFrom(m, p); await DB.put('minis', m); }
  await saveProject(p);
}
function projectFor() { return S.project || S.projects.slice().sort((a, b) => b.updated - a.updated)[0] || null; }
// (the open model's project: S.project is set when a model is opened)
// the title screen: the projects (by category), or one project's models, part names and colours
function closeHome() { $('home').classList.add('hidden'); }
async function openHome(view = 'projects') {
  const box = $('home'), tok = S.homeTok = (S.homeTok || 0) + 1;
  // v7.7: the same screen drawn again (after a colour sheet, a rename…) stays scrolled where it was
  const keep = S.homeView === view && !box.classList.contains('hidden') ? box.scrollTop : 0; S.homeView = view;
  box.classList.remove('hidden');
  const minis = (await DB.all('minis')).sort((a, b) => b.updated - a.updated);
  if (tok !== S.homeTok) return; // (opened again meanwhile)
  box.innerHTML = ''; // (cleared only now, with the new screen ready to draw: no blank flash)
  queueMicrotask(() => { if (tok === S.homeTok) box.scrollTop = keep; }); // (once it's drawn, below)
  const p = view === 'projects' ? null : projById(view);
  const inner = h('<div class="home-in"></div>'); box.appendChild(inner);
  const head = h(`<div class="home-head">${p ? '<button class="hb-back">← Projects</button>' : '<button class="hb-title" title="The title screen">⌂</button><h2>Mini Painter</h2>'}<span class="grow"></span>${S.mini ? '<button class="hb-close" title="Back to the model">✕</button>' : ''}</div>`);
  inner.appendChild(head);
  if (S.mini) head.querySelector('.hb-close').onclick = closeHome;
  if (!p) head.querySelector('.hb-title').onclick = () => openTitle();
  if (!p) {
    const acts = h(`<div class="row home-acts"><button class="primary hp-new">＋ New project</button><button class="hp-tr" title="A new project that starts with another project's part names and colours">⧉ Copy a project…</button><button class="hp-restore" title="Load a back-up file made with Back up everything">⤒ Restore</button></div>`);
    acts.querySelector('.hp-restore').onclick = () => $('file-json').click();
    acts.querySelector('.hp-new').onclick = () => newProjectSheet();
    acts.querySelector('.hp-tr').onclick = () => transferSheet();
    inner.appendChild(acts);
    if (!S.projects.length) inner.appendChild(h('<p class="small">No projects yet. A project holds the photos of the models for one army, team or game, with their part names and colours, so every model in it is painted the same way.</p>'));
    const cats = [...new Set(S.projects.map(q => q.category))].sort((a, b) => !a - !b || a.localeCompare(b));
    for (const c of cats) {
      inner.appendChild(h(`<div class="sec">${c ? esc(c) : 'No category'}</div>`));
      const list = h('<div class="list"></div>');
      S.projects.filter(q => q.category === c).sort((a, b) => b.updated - a.updated).forEach(q => {
        const ms = minis.filter(m => m.projectId === q.id);
        const it = h(`<button class="item proj${S.project && S.project.id === q.id ? ' cur' : ''}" data-id="${q.id}">${ms[0] ? `<img src="${mThumb(S.mini && S.mini.id === ms[0].id ? S.mini : ms[0])}" alt="">` : '<span class="noimg">🗂</span>'}<div class="grow"><b>${esc(q.name)}</b>${schemeDots(q.paint)}
          <div class="small">${ms.length} model${ms.length === 1 ? '' : 's'}${q.names.length ? ' · ' + q.names.length + ' part name' + (q.names.length === 1 ? '' : 's') : ''}</div></div><span class="small">›</span></button>`);
        it.onclick = () => openHome(q.id); list.appendChild(it);
      });
      inner.appendChild(list);
    }
    inner.appendChild(h(`<p class="small home-foot">Version ${VERSION}. Works offline once loaded; photos and colours stay on this device (⋮ → Back up everything to move them).</p>`));
    return;
  }
  head.querySelector('.hb-back').onclick = () => openHome('projects');
  const ms = minis.filter(m => m.projectId === p.id);
  const title = h(`<div class="row proj-title"><div class="grow"><h2>${esc(p.name)}</h2><div class="small">${p.category ? esc(p.category) : 'No category'}</div></div><button class="hp-menu" title="Rename, category, delete">⋯</button></div>`);
  title.querySelector('.hp-menu').onclick = () => projectMenu(p, ms);
  inner.appendChild(title);
  const imp = h(`<div class="row"><button class="primary hp-import">＋ Add a model (photo)</button>${ms.length ? '<button class="hp-sbs" title="All the models, photos along the top and painted beneath, as one image">🖼 Side by side</button><button class="hp-cmp" title="Models side by side while you change a scheme’s colours">👀 Compare</button>' : ''}</div>`);
  imp.querySelector('.hp-import').onclick = () => { S.importTo = p; $('file-photo').click(); };
  if (ms.length) imp.querySelector('.hp-sbs').onclick = () => sideBySideSheet(p, ms);
  if (ms.length) imp.querySelector('.hp-cmp').onclick = () => compareSheet(p, ms);
  inner.appendChild(imp);
  // v8.10 (issue #10): the models in order of last edited, newest or oldest added, or A–Z (remembered)
  const SORTS = [['edited', 'Last edited'], ['new', 'Newest'], ['old', 'Oldest'], ['az', 'A–Z']], sk = localStorage.getItem('mp-msort') || 'edited';
  const added = (m) => parseInt(m.id.slice(0, -5), 36) || 0; // (ids start with the time they were made)
  const cmp = { edited: (a, b) => (b.edited || b.updated || 0) - (a.edited || a.updated || 0), new: (a, b) => added(b) - added(a), old: (a, b) => added(a) - added(b), az: (a, b) => abc(a.name || '', b.name || '') }[sk] || ((a, b) => 0);
  const live = (m) => S.mini && S.mini.id === m.id ? S.mini : m;
  ms.sort((a, b) => cmp(live(a), live(b)));
  const sec = h(`<div class="sec row ms-sorthead"><span class="grow">Models</span>${ms.length > 1 ? `<span class="chips ms-sort">${SORTS.map(([k, l]) => `<button class="chip${k === sk ? ' on' : ''}" data-s="${k}">${l}</button>`).join('')}</span>` : ''}</div>`);
  sec.querySelectorAll('.ms-sort .chip').forEach(b => b.onclick = () => { localStorage.setItem('mp-msort', b.dataset.s); openHome(p.id); });
  inner.appendChild(sec);
  const list = h('<div class="list"></div>');
  if (!ms.length) list.appendChild(h('<div class="small">No models yet: add a photo of one.</div>'));
  ms.forEach(mm => {
    const look = modelLook(mm, p), live = S.mini && S.mini.id === mm.id, fresh = (live ? S.mini : mm).pthumbKey === lookKey(look);
    const it = h(`<div class="item${live ? ' cur' : ''}"><img data-mid="${mm.id}" src="${fresh ? mThumb(live ? S.mini : mm) : mm.thumb}" alt=""><div class="grow"><b>${esc(mm.name)}</b>${lookDots(look, p)}</div></div>`);
    const btns = h('<div class="row"></div>');
    const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; btns.appendChild(b); };
    add('Open', async () => { if (S.mini && S.mini.id !== mm.id && !await leaveCheck()) return; await saveNow(); await openMini(mm.id); }, 'primary');
    add('⋯', () => modelMenu(mm, p));
    it.appendChild(btns); list.appendChild(it);
  });
  inner.appendChild(list); freshenThumbs(ms, p, list, tok); // (v7.6: painted pictures, as the models look now)
  inner.appendChild(h(`<div class="sec">Part names and colours</div>`));
  const chips = h('<div class="chips proj-names"></div>');
  const all = [...p.names]; Object.keys(p.paint).forEach(k => { if (!all.some(x => lc(x) === lc(k))) all.push(k); }); all.sort((a, b) => byOrder(p, a, b));
  const inUse = usedNames(ms); // (v7.0: colours painted on none of the models get a red outline)
  if (!all.length) chips.appendChild(h('<div class="small">None yet. Names given to parts (🧩 Parts → 🏷 Name) and the colours painted on the models collect here.</div>'));
  // v7.1: hold a name (or shift-click it) to select it; with two or more selected, 🔗 Group ties their colours together
  if (!S.nameSel || S.nameSel.pid !== p.id) S.nameSel = { pid: p.id, set: new Set() };
  const sel = S.nameSel.set; for (const n of [...sel]) if (!all.some(x => lc(x) === baseOf(n))) sel.delete(n);
  const { bar: gbar, view: selView, toggle } = groupUI(p, sel, chips, (n) => sel.size ? 'Tap to select or deselect' : `${projKey(p, n) ? 'Change its colour, rename it' : 'Rename it'}, or take it out of the project${inUse.has(n) ? '' : ' (not painted on any model)'}`, () => openHome(p.id), (ns) => removeProjNames(p, ns));
  all.forEach(n => { const k = projKey(p, n);
    const b = h(`<button class="chip${inUse.has(lc(n)) ? '' : ' unused'}" data-n="${esc(n)}">${k ? `<span class="sw" style="background:${p.paint[k].hex}"></span>` : ''}${esc(n)}</button>`);
    b.onclick = (e) => { if (dragSort.justDropped()) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey || sel.size) toggle(n); else if (projKey(p, n)) schemeColourSheet(null, p, projKey(p, n)); else renameSheet(p, n, 'project'); }; // (v7.2: its colour, to change)
    // v9.3 (issue #9): a pattern's second colour, to group on its own (tap to select it); v10.2: and what each fades to
    const subs = k ? subChips(n, p.paint[k], '') : [];
    for (const c2 of subs) { c2.onclick = (e) => { if (e.shiftKey || e.ctrlKey || e.metaKey || sel.size) toggle(c2.dataset.n); else schemeColourSheet(null, p, k); }; // (v11.1: a hold selects it)
      holdSel(c2, () => toggle(c2.dataset.n)); }
    chips.appendChild(chipUnit(b, subs)); });
  inner.appendChild(chips); inner.appendChild(gbar); dragSort(chips, '.chip[data-n]:not(.c2)', (names) => setOrder(p, names), toggle); selView();
  if (all.length) inner.appendChild(infoTip('Tap a name to change its colour on all the models (or rename it). Hold one and drag to change the colours’ order; hold it and let go to select it, then hold (or shift-click) others to 🔗 group them: a change to one colour in a group is made to the rest. A pattern’s second colour (◆2) and what a colour fades to (fade) can be grouped on their own: tap one to select it. To take one colour out of its group, select it and tap Take out of group. With colours selected, 🗑 Remove from project takes them all out at once. A red outline: not painted on any model.', 'projnames'));
  const more = h('<div class="row" style="margin-top:8px"><button class="hp-addname">＋ Add a name</button></div>');
  more.querySelector('.hp-addname').onclick = async () => { const n = (prompt('Part name (e.g. Cloak, Skin, Gems):') || '').trim().slice(0, 40); if (!n) return; addProjName(p, n); await saveProject(p); openHome(p.id); };
  inner.appendChild(more);
  // v6.1: the saved schemes (the ones on this project's models first), each can go on all the models
  inner.appendChild(h(`<div class="sec">Colour schemes</div>`));
  const used = new Map(); ms.forEach(mm => { if (mm.schemeId) used.set(mm.schemeId, (used.get(mm.schemeId) || 0) + 1); });
  const sl = h('<div class="list hp-schemes"></div>');
  const mine = schemesOf(p);
  if (!mine.length) sl.appendChild(h('<div class="small">No schemes in this project yet: save its colours as one below, or a model’s colours from Schemes at the top.</div>'));
  [...mine].sort((a, b) => (used.get(b.id) || 0) - (used.get(a.id) || 0) || b.updated - a.updated).forEach(sc => { const u = used.get(sc.id) || 0;
    const it = h(`<div class="item sc-item${u ? ' cur' : ''}"><div class="grow"><b>${esc(sc.name)}</b>${u ? ` <span class="small dim">On ${u} model${u > 1 ? 's' : ''} here</span>` : ''}${schemeSwatches(sc, p, inUse)}
      <div class="row sc-btns"><button class="hp-apply"${ms.length ? '' : ' disabled'}>Apply to all models</button><button class="hp-scmenu" title="Rename, copy to another project, delete…">⋯</button></div></div></div>`);
    it.querySelector('.hp-scmenu').onclick = () => schemeMenu(sc, () => { closeSheet(); openHome(p.id); });
    const sw = it.querySelector('.scols'); dragSort(sw, '.scol', (names) => setOrder(p, names));
    sw.querySelectorAll('.scol').forEach(b => b.onclick = () => { if (!dragSort.justDropped()) schemeColourSheet(sc, p, b.dataset.n); });
    it.querySelector('.hp-apply').onclick = async () => { if (!confirm(`Apply "${sc.name}" to every model in “${p.name}”? (Their other colours stay.)`)) return;
      await applySchemeToProject(sc, p); status(`Applied “${sc.name}” to every model in “${p.name}”`, 2500); openHome(p.id); };
    sl.appendChild(it); });
  inner.appendChild(sl);
  if (mine.length) sl.after(h('<div class="small dim">Tap a colour to change it in the scheme; hold and drag to change the order.</div>'));
  const sv = h('<div class="row" style="margin-top:8px"><button class="hp-scheme" title="Keep the project’s colours as a saved scheme">💾 Save the project’s colours as a scheme</button></div>');
  sv.querySelector('.hp-scheme').onclick = async () => { if (!Object.keys(p.paint).length) { status('No colours yet', 1500); return; }
    const sc = { id: DB.uid(), name: p.name, roles: clone(p.paint), updated: Date.now(), projectId: p.id }; await DB.put('schemes', sc); S.schemes.push(sc); status(`Saved as the scheme “${p.name}”`, 2000); openHome(p.id); };
  inner.appendChild(sv);
}
// v7.0: the colour names painted on any of these models (case aside)
function usedNames(ms) { const out = new Set();
  for (const mm of ms) { const m = S.mini && S.mini.id === mm.id ? S.mini : mm, L = m.labels; if (!L) continue;
    const used = new Uint8Array(256); for (let i = 0; i < L.length; i++) used[L[i]] = 1;
    m.roles.forEach((r, i) => { if (used[i + 1]) out.add(lc(r)); }); }
  return out; }
// a scheme's colours as swatches to tap (edit) or hold and drag (order), red-outlined where no model uses them
function schemeSwatches(sc, p, inUse) {
  return `<span class="scols">${Object.keys(sc.roles).sort((a, b) => byOrder(p, a, b)).map(n =>
    `<button class="scol${inUse.has(lc(n)) ? '' : ' unused'}" data-n="${esc(n)}" style="background:${sc.roles[n].hex}" title="${esc(n)}${inUse.has(lc(n)) ? '' : ' (not painted on any model)'}"></button>`).join('')}</span>`; }
// names: some of the project's colours in their new order (v7.3: they keep the places they had among the others, so
// reordering a model's colours or a scheme's doesn't push the rest to the back)
async function setOrder(p, names) {
  const ln = names.map(lc), full = [...new Set([...(p.order || []), ...p.names.map(lc), ...Object.keys(p.paint).map(lc), ...ln])].sort((a, b) => byOrder(p, a, b));
  const at = full.map((n, i) => ln.includes(n) ? i : -1).filter(i => i >= 0); at.forEach((i, k) => { full[i] = ln[k]; }); p.order = full;
  await saveProject(p); if (S.mini && S.mini.projectId === p.id) renderPalette();
  if (!$('home').classList.contains('hidden') && S.homeView === p.id) openHome(p.id); }
// Hold an item (~0.4 s) to lift it, then drag it along the list; onDrop(names in their new order). A tap is still a tap.
// v7.1: onHold(name): held and let go without moving it (selects it, for grouping).
function dragSort(box, sel, onDrop, onHold = null) {
  let t = null, it = null, lifted = false, moved = false, x0 = 0, y0 = 0;
  const end = (drop) => { clearTimeout(t); t = null;
    if (lifted && it) { it.classList.remove('lift'); box.classList.remove('sorting'); dragSort.dropAt = performance.now();
      // the click that follows the lift isn't a tap (only that one: v7.1, a quick tap on another straight after counts)
      const eat = (e) => { e.stopPropagation(); e.preventDefault(); }; box.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => box.removeEventListener('click', eat, { capture: true }), 300);
      if (drop && moved) onDrop([...box.querySelectorAll(sel)].map(e => e.dataset.n));
      else if (drop && onHold) onHold(it.dataset.n); }
    lifted = false; moved = false; it = null; S.dragLift = false; };
  box.addEventListener('pointerdown', (e) => { const el = e.target.closest(sel); if (!el || !box.contains(el)) return;
    if (e.button > 0 || e.shiftKey || e.ctrlKey || e.metaKey) return; // (shift-click: selects, no lifting)
    it = el; x0 = e.clientX; y0 = e.clientY; lifted = false; moved = false;
    t = setTimeout(() => { lifted = true; S.dragLift = true; it.classList.add('lift'); box.classList.add('sorting'); try { navigator.vibrate?.(15); } catch {} }, 400); });
  box.addEventListener('pointermove', (e) => { if (!it) return;
    if (!lifted) { if (Math.hypot(e.clientX - x0, e.clientY - y0) > 8) { clearTimeout(t); t = null; it = null; } return; }
    e.preventDefault();
    const unit = (x) => x.closest('.chipgrp') || x; // (v10.5: a colour with its ◆2 / fade chips moves as one)
    const o0 = document.elementFromPoint(e.clientX, e.clientY)?.closest(sel); if (!o0 || o0 === it || !box.contains(o0)) return;
    const o = unit(o0), u = unit(it); if (o === u) return;
    const r = o.getBoundingClientRect(), after = box.classList.contains('vlist') ? e.clientY > r.top + r.height / 2 : e.clientY > r.bottom || (e.clientY >= r.top && e.clientX > r.left + r.width / 2);
    if (after) { if (o.nextElementSibling !== u) { o.after(u); moved = true; } } else if (o.previousElementSibling !== u) { o.before(u); moved = true; } });
  box.addEventListener('pointerup', () => end(true)); box.addEventListener('pointercancel', () => end(false));
  box.addEventListener('touchmove', (e) => { if (lifted) e.preventDefault(); }, { passive: false }); // (no scrolling while one is lifted)
  box.addEventListener('contextmenu', (e) => { if (it || lifted || e.target.closest(sel)) e.preventDefault(); }); // (v10.9: no phone menu on a held colour)
  box.addEventListener('selectstart', (e) => { if (e.target.closest?.(sel) || e.target.parentElement?.closest(sel)) e.preventDefault(); });
}
dragSort.justDropped = () => false; // (v7.1: the click after a lift is stopped in dragSort itself)
// v7.0: change a scheme's colours from the project screen, stepping through them with ‹ ›. The models on the scheme
// (and the project's colours) take the changes when the sheet is closed, if that's ticked.
// v7.2: sc null: the project's own colours (a name tapped under Part names and colours), going on all its models.
function schemeColourSheet(sc, p, name) {
  const map = sc ? sc.roles : p.paint;
  const names = Object.keys(map).sort((a, b) => byOrder(p, a, b)); let k = Math.max(0, names.indexOf(name));
  const changed = new Set(); let onModels = null, saveT2 = null;
  const store = async () => { if (sc) { sc.updated = Date.now(); await DB.put('schemes', sc); } else await saveProject(p); };
  const save = () => { clearTimeout(saveT2); saveT2 = setTimeout(store, 400); };
  openSheet(sc ? `${sc.name}: colours` : `${p.name}: colours`, async (body) => {
    const nav = h(`<div class="row scnav"><button class="scn-prev" title="Previous colour">‹</button><span class="sw scn-sw"></span><b class="grow scn-name"></b><span class="small dim scn-pos"></span><button class="scn-next" title="Next colour">›</button></div>`);
    body.appendChild(nav); const holder = h('<div></div>'); body.appendChild(holder);
    let before = null;
    const show = () => { const n = names[k]; holder.innerHTML = ''; before = clone(map[n] || null);
      const mates = (groupOf(p, n) || []).filter(x => x !== lc(n)).map(x => names.find(y => lc(y) === x) || x);
      if (mates.length) holder.appendChild(h(`<div class="small pe-grp">🔗 Grouped with ${mates.map(x => `<b>${esc(x)}</b>`).join(', ')}: changes go to them too</div>`));
      nav.querySelector('.scn-name').textContent = n; nav.querySelector('.scn-pos').textContent = `${k + 1} of ${names.length}`;
      nav.querySelector('.scn-sw').style.background = map[n].hex;
      const pane = colourPane({ get: () => map[n], defs: () => specFromPaint({}),
        changed: () => { changed.add(n); nav.querySelector('.scn-sw').style.background = map[n].hex;
          for (const x of groupSync(p, map, Object.keys(map), n, before)) changed.add(x); // (v7.1: and the rest of its group)
          before = clone(map[n]); save(); },
        base: (pp) => { const old = map[n]; map[n] = old ? { ...old, name: pp.name, hex: pp.hex, metal: !!pp.metal } : specFromPaint(pp); } });
      holder.appendChild(pane); pane.view();
      if (!sc) { const rn = h('<p><button class="scn-rename">✎ Rename or take out of the project…</button></p>'); holder.appendChild(rn);
        rn.querySelector('button').onclick = () => renameSheet(p, n, 'project'); }
      else { // v8.6 (issue #6): a colour can be taken out of a scheme (models keep it; the scheme no longer sets it)
        const rm = h('<p><button class="danger scn-del">🗑 Take this colour out of the scheme</button></p>'); holder.appendChild(rm);
        rm.querySelector('button').onclick = async () => { if (!confirm(`Take “${n}” out of the scheme “${sc.name}”? Models keep the colour; the scheme just stops setting it.`)) return;
          delete map[n]; changed.delete(n); names.splice(k, 1); clearTimeout(saveT2); await store();
          status(`“${n}” taken out of “${sc.name}”`, 2000);
          if (!names.length) { closeSheet(); return; } k = Math.min(k, names.length - 1); show(); }; } };
    nav.querySelector('.scn-prev').onclick = () => { k = (k + names.length - 1) % names.length; show(); };
    nav.querySelector('.scn-next').onclick = () => { k = (k + 1) % names.length; show(); };
    show();
    const ms = (await DB.all('minis')).filter(m => m.projectId === p.id && (!sc || m.schemeId === sc.id));
    const what = sc ? `Also change it on the ${ms.length} model${ms.length === 1 ? '' : 's'} using this scheme` : `Also change it on the project’s ${ms.length === 1 ? 'model' : ms.length + ' models'} now`;
    const foot = h(`<div class="row" style="margin-top:10px"><label class="chk grow"><input type="checkbox" class="scn-models"${ms.length ? ' checked' : ' disabled'}> ${ms.length ? what : sc ? 'No model uses this scheme yet (Apply to all models puts it on them)' : 'No models in the project yet'}</label><button class="primary scn-done">Done</button></div>`);
    body.appendChild(foot); onModels = foot.querySelector('.scn-models');
    foot.querySelector('.scn-done').onclick = () => closeSheet();
    S.sheetOnClose = async () => { clearTimeout(saveT2); await store();
      if (changed.size && onModels && onModels.checked && ms.length) await pushColours(p, sc, changed, ms);
      if (!$('home').classList.contains('hidden') && S.homeView === p.id) openHome(p.id); };
  });
}
// a scheme's (or, sc null, the project's) changed colours go on its models (ms: those on the scheme / in the project)
async function pushColours(p, sc, changed, ms) {
  const map = sc ? sc.roles : p.paint;
  if (sc) { for (const n of changed) { if (!map[n]) continue; const pk = projKey(p, n); if (pk && pk !== n) delete p.paint[pk]; p.paint[pk || n] = clone(map[n]); }
    await saveProject(p); }
  for (const m0 of ms) { const m = S.mini && S.mini.id === m0.id ? S.mini : m0;
    for (const n of changed) { const r = m.roles.find(x => lc(x) === lc(n)); if (r && map[n]) m.paint[r] = withPlace(map[n], m.paint[r]); }
    m.updated = Date.now(); await DB.put('minis', m); if (m === S.mini) { partsChanged(); markLeaveSnap(); } }
  if (ms.length) status(`Changed on ${ms.length} model${ms.length === 1 ? '' : 's'}`, 2000);
}
const catChips = (inp) => { const cats = [...new Set(S.projects.map(q => q.category).filter(Boolean))].sort();
  const c = h('<div class="chips" style="flex-wrap:wrap"></div>');
  cats.forEach(k => { const b = h(`<button class="chip">${esc(k)}</button>`); b.onclick = () => { inp.value = k; }; c.appendChild(b); });
  return cats.length ? c : h('<span></span>'); };
function projForm(body, { name = '', category = '' } = {}) {
  const f = h(`<div class="pform"><label class="small">Name</label><input type="text" class="pf-name" maxlength="60" placeholder="e.g. My orc team, Blue army">
    <label class="small">Category <span>(the game, army or team it's for)</span></label><input type="text" class="pf-cat" maxlength="60" placeholder="e.g. a game or an army"></div>`);
  const ni = f.querySelector('.pf-name'), ci = f.querySelector('.pf-cat'); ni.value = name; ci.value = category;
  f.appendChild(catChips(ci)); body.appendChild(f); return { ni, ci };
}
function newProjectSheet() {
  openSheet('New project', (body) => {
    const { ni, ci } = projForm(body);
    const go = h('<div class="row" style="margin-top:10px"><button class="primary pf-ok">Create project</button></div>'); body.appendChild(go);
    go.querySelector('button').onclick = async () => { if (!ni.value.trim()) { ni.focus(); return; }
      const p = await newProject(ni.value, ci.value); closeSheet(); openHome(p.id); };
  });
}
// ⇄ Transfer: a new project starting with another project's part names and colours (its models stay where they are)
function transferSheet(from = null) {
  if (!S.projects.length) { status('No projects to copy from yet', 2000); return; }
  openSheet('Copy into a new project', (body) => {
    body.appendChild(h('<label class="small">Copy from</label>'));
    const sel = h(`<select class="tr-from">${S.projects.map(q => `<option value="${q.id}">${esc(q.name)}${q.category ? ' (' + esc(q.category) + ')' : ''}</option>`).join('')}</select>`);
    sel.value = (from || projectFor()).id; body.appendChild(sel); fancySelect(sel);
    const what = h('<div class="row" style="margin:8px 0"><label class="chk"><input type="checkbox" class="tw-names" checked> Part names</label><label class="chk"><input type="checkbox" class="tw-paint" checked> Colours (paint scheme)</label><label class="chk"><input type="checkbox" class="tw-schemes" checked> Saved schemes</label></div>');
    body.appendChild(what);
    const src = () => projById(sel.value);
    const { ni, ci } = projForm(body, { category: src()?.category || '' });
    sel.onchange = () => { if (!ci.value || S.projects.some(q => q.category === ci.value)) ci.value = src()?.category || ''; };
    const go = h('<div class="row" style="margin-top:10px"><button class="primary pf-ok">Create project</button></div>'); body.appendChild(go);
    go.querySelector('button').onclick = async () => { if (!ni.value.trim()) { ni.focus(); return; }
      const p = await newProject(ni.value, ci.value, src(), { names: what.querySelector('.tw-names').checked, paint: what.querySelector('.tw-paint').checked });
      if (what.querySelector('.tw-schemes').checked) for (const sc of schemesOf(src())) { const c = { ...clone(sc), id: DB.uid(), projectId: p.id, updated: Date.now() }; await DB.put('schemes', c); S.schemes.push(c); } // (copies, v6.2)
      closeSheet(); openHome(p.id); status(`“${p.name}” starts with ${p.names.length} part names and ${Object.keys(p.paint).length} colours`, 3000); };
  });
}
function projectMenu(p, ms) {
  openSheet(p.name, (body) => {
    const menu = h('<div class="menu"></div>');
    const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; menu.appendChild(b); };
    add('✎ Rename or change category', () => openSheet('Edit project', (b2) => {
      const { ni, ci } = projForm(b2, p);
      const go = h('<div class="row" style="margin-top:10px"><button class="primary">Save</button></div>'); b2.appendChild(go);
      go.querySelector('button').onclick = async () => { if (!ni.value.trim()) return; p.name = ni.value.trim().slice(0, 60); p.category = ci.value.trim().slice(0, 60); await saveProject(p); closeSheet(); openHome(p.id); };
    }));
    add('⧉ Copy names and colours to a new project…', () => transferSheet(p));
    add(`🗑 Delete project${ms.length ? ` and its ${ms.length} model${ms.length === 1 ? '' : 's'}` : ''}`, async () => {
      if (!confirm(`Delete “${p.name}”${ms.length ? ` and its ${ms.length} model${ms.length === 1 ? '' : 's'}` : ''}? This can't be undone.`)) return;
      for (const m of ms) await DB.del('minis', m.id);
      for (const sc of schemesOf(p)) await DB.del('schemes', sc.id); S.schemes = S.schemes.filter(sc => sc.projectId !== p.id); // (its schemes go with it, v6.2)
      await DB.del('projects', p.id); S.projects = S.projects.filter(q => q !== p);
      if (S.mini && S.mini.projectId === p.id) { S.mini = null; S.orig = null; S.project = null; localStorage.removeItem('mp-last'); showEmpty(true); }
      if (S.project === p) S.project = null;
      closeSheet(); openHome('projects');
    }, 'danger');
    body.appendChild(menu);
  });
}
function modelMenu(mm, p) {
  openSheet(mm.name, (body) => {
    const menu = h('<div class="menu"></div>');
    const add = (label, fn, cls) => { const b = h(`<button${cls ? ` class="${cls}"` : ''}>${label}</button>`); b.onclick = fn; menu.appendChild(b); };
    const cur = () => S.mini && S.mini.id === mm.id ? S.mini : mm;
    add('✎ Rename', async () => { const n = (prompt('Name:', mm.name) || '').trim(); if (!n) return; const m = cur(); m.name = mm.name = n; if (m === S.mini) $('mini-name').textContent = n; await DB.put('minis', m); closeSheet(); openHome(p.id); });
    if (S.projects.length > 1) add('➜ Move to another project…', () => openSheet(`Move “${mm.name}” to`, (b2) => {
      const l = h('<div class="menu"></div>');
      S.projects.filter(q => q !== p).forEach(q => { const b = h(`<button>${esc(q.name)}${q.category ? ` <span class="small">${esc(q.category)}</span>` : ''}</button>`);
        b.onclick = async () => { const m = cur(); m.projectId = q.id; if (m.schemeId && !schemesOf(q).some(sc => sc.id === m.schemeId)) delete m.schemeId; applyProjectTo(m, q); syncProjectFrom(m, q); await DB.put('minis', m); await saveProject(q);
          if (m === S.mini) { S.project = q; partsChanged(); } closeSheet(); openHome(q.id); status(`Moved to “${q.name}” (it takes that project's colours)`, 2500); };
        l.appendChild(b); });
      b2.appendChild(l);
    }));
    add('🗑 Delete model', async () => { if (!confirm(`Delete “${mm.name}”?`)) return; await DB.del('minis', mm.id);
      if (S.mini && S.mini.id === mm.id) { S.mini = null; S.orig = null; localStorage.removeItem('mp-last'); showEmpty(true); }
      closeSheet(); openHome(p.id); }, 'danger');
    body.appendChild(menu);
  });
}
function openLibrary() { openHome(S.project ? S.project.id : 'projects'); }
$('btn-library').onclick = async () => { if (await leaveCheck()) openLibrary(); };
// v9.1 (issue #12): ▾ beside the model's name: the project's other models, to go straight to one
$('btn-models').onclick = async () => {
  const m = S.mini; if (!m) return; const p = projById(m.projectId);
  const ms = (await DB.all('minis')).filter(x => x.projectId === m.projectId);
  const added = (x) => parseInt(x.id.slice(0, -5), 36) || 0, sk = localStorage.getItem('mp-msort') || 'edited', live = (x) => x.id === m.id ? m : x;
  const cmp = { edited: (a, b) => (b.edited || b.updated || 0) - (a.edited || a.updated || 0), new: (a, b) => added(b) - added(a), old: (a, b) => added(a) - added(b), az: (a, b) => abc(a.name || '', b.name || '') }[sk];
  if (cmp) ms.sort((a, b) => cmp(live(a), live(b)));
  openSheet(p ? p.name : 'Models', (body) => {
    const list = h('<div class="list mswitch"></div>');
    for (const x of ms) { const cur = x.id === m.id;
      const it = h(`<button class="item${cur ? ' cur' : ''}" data-id="${x.id}"><img src="${mThumb(live(x))}" alt=""><div class="grow"><b>${esc(live(x).name)}</b>${cur ? '<div class="small">Open now</div>' : ''}</div></button>`);
      it.onclick = async () => { if (cur) { closeSheet(); return; } closeSheet(); if (!await leaveCheck()) return; await saveNow(); await openMini(x.id); };
      list.appendChild(it); }
    body.appendChild(list);
    const all = h('<p><button class="ms-proj">☰ The project’s screen</button></p>'); all.querySelector('button').onclick = async () => { closeSheet(); if (await leaveCheck()) openLibrary(); };
    body.appendChild(all);
  });
};

// ---------- menu ----------
// v10.5 (UI review): in groups (this model; save a picture; paints and back-up; help), and the AI engine went to ⚙ Settings
$('btn-menu').onclick = () => openSheet('More', (body) => {
  let menu = null;
  const sec = (t) => { body.appendChild(h(`<div class="sec">${t}</div>`)); menu = h(`<div class="menu"></div>`); body.appendChild(menu); };
  const add = (label, fn) => { const b = h(`<button>${label}</button>`); b.onclick = () => { fn(); }; menu.appendChild(b); };
  sec(S.mini ? 'This model' : 'Models');
  add('＋ Import photo', () => { closeSheet(); $('file-photo').click(); });
  const savePics = () => { sec('Save a picture');
  if (S.mini) add('Save painted image (PNG)', () => { S.outCv.toBlob(b => download((S.mini.name || 'mini') + '.png', b)); closeSheet(); });
  if (S.mini) add('Save before / after (PNG)', () => { beforeAfter().toBlob(b => download((S.mini.name || 'mini') + '-before-after.png', b)); closeSheet(); }); };
  if (S.mini) add('✎ Rename this model', () => openSheet('Rename model', (b2) => { // v8.5 (issue #5)
    const f = h(`<div class="pform"><input type="text" class="nm-ren" maxlength="60" enterkeyhint="done"></div>`), inp = f.querySelector('input'); inp.value = S.mini.name || '';
    const go = h('<div class="row" style="margin-top:10px"><button class="primary">OK</button></div>');
    const ok = async () => { const n = inp.value.trim().slice(0, 60); closeSheet(); if (!n) return; S.mini.name = n; $('mini-name').textContent = n; await saveNow(); };
    go.querySelector('button').onclick = ok; inp.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
    b2.append(f, go); setTimeout(() => { inp.focus(); inp.select(); }, 60); }));
  if (S.mini) add('Crop photo', () => { closeSheet(); setTool('crop'); status('Drag the corners or sides of the box round the miniature. One finger moves the picture, two zoom.', 3500); });
  if (S.mini) add('⭘ Outline the model (the rest is background)', () => { closeSheet(); setTool('lasso'); status('Draw round the miniature with one finger', 2500); });
  if (S.mini) add('Fit to screen', () => { fitView(); closeSheet(); });
  if (S.mini) savePics();
  sec('Paints, back-up, settings');
  add('🎨 My paints', openPaints);
  add('Back up everything (file)', backup);
  add('Restore from back-up file', () => { closeSheet(); $('file-json').click(); });
  add('⚙ Settings', openSettings);
  sec('Help');
  add('How to use', () => openSheet('How to use', (b) => b.appendChild(h(`<div class="small" style="font-size:14px;color:var(--text)">
    <p><b>0. Projects</b> (☰, the title screen): a project holds the models of one army, team or game, grouped by its category. It keeps their part names and colours: a new model starts with them, naming a part offers them (with their colours), and a colour changed on one model is used on the others. ⧉ Copy a project starts a new project with another's part names and colours. On a project's screen, hold a colour's name and drag to change the order; hold it and let go (or shift-click) to select it, select others the same way, then <b>🔗 Group</b>: a change to one colour in a group is made to the others too (Break up group leaves them as they are; Take out of group takes just the selected ones out). A pattern’s Colour 2 (◆2) and what a colour fades to (fade) get chips of their own, to group separately.</p>
    <p><b>1. Import</b> a photo (＋ Add a model, in a project). Plain grey or white undercoated minis on a dark background work best. Trim it with ⋮ → Crop photo.</p>
    <p><b>2. Pick a colour</b> (Armour, Cloth, Skin…) at the bottom (hold one and drag to change their order; hold it and let go, or shift-click, to select colours to 🔗 group, as on the project screen). Its paint is underneath. First its look: <b>Solid</b> (one colour), <b>◐ Fade</b> (it fades into another colour, linear or radial, across each part or the whole colour: drag its From and To points on the picture, or open ◐ Fade settings) or <b>◆ Pattern</b> (diamonds, checks, stripes or scales in a second colour). Under the look, a button for each of its paints: From and To for a fade; the pattern, Colour 1 and Colour 2 for a pattern (tick ◐ Colour 1 fades or ◐ Colour 2 fades in the pattern for a fade in it too). Each paint has Base, Shade, Wash and Highlight (shade, wash and highlight start on auto, worked out from the base: tap one to choose your own), the paints (or Mix… for any colour) and, folded under <b>Finish</b>, shading, wash, edge highlight and metallic. <b>⋯</b> has save to my paints, unpainted, rename, delete, outlines and the primer. A tip with ⓘ beside it folds away when you tap ⓘ (⚙ Settings shows them all again).</p>
    <p><b>3. ✦ Tap fill</b>: tap a part and the AI paints it. Too much or too little? Press − Smaller / + Larger (the size shows as e.g. 3/7; more sizes appear a moment after the tap, and − Smaller at the smallest asks the AI for a smaller piece still). Tapping a part that already has a colour repaints it.</p>
    <p><b>⭐ Transfers</b> puts symbols (heart, skull, flames…) on the model: tap one, then the picture; <b>Edge flames</b> grow in from the edge of the part nearest your tap (✥ Place: how high, how far along the edge, spacing, thickness, curl, uneven, joined into a band, and skipping small bits in the way such as spikes or bullet holes); tap a transfer on the picture to choose it: 🎨 Colour has the same options as a colour's paint, ✥ Place its size, angle and the rest. ⧉ Copy makes another; with ✥ Move on, tap where it goes or drag anywhere to slide it. A transfer added while the model is on a saved scheme shows only with that scheme (its row has <b>With every scheme</b> to show it on all of them).</p>
    <p><b>🧩 Parts / 🎨 Paint</b> at the top switch between those modes. In <b>Parts</b> (optional) you mark out the parts first: <b>✨ Find parts</b> lets the AI find them all (the base gets painted straight away), <b>✦ Pick</b> makes the thing you tap (or scribble along) a part, <b>✨ Tidy edges</b> pulls all the outlines onto the edges in the photo, <b>✂ Split</b> breaks a part into smaller ones (tap it to choose it, then draw a line across it to cut it there, or <b>✨ Find subparts</b> lets the AI break it up; with no tool chosen a tap also just chooses a part, and ✕ beside it unchooses it), <b>🔗 Join</b> joins the parts you tap to the first, <b>🖌 Brush</b> and <b>⌫ Eraser</b> edit the chosen part (tap a part to choose it; it's highlighted): the Brush adds to it (a stroke takes over the part it starts on, or, started inside the chosen part, the first part it goes into, and areas in no part, never more, so you can carve a new part out of an old one), the Eraser rubs out of it only (with <b>Give to the part next to it</b>, the neighbouring part takes over what you rub out). <b>＋ New part</b> starts a new one, <b>🗑</b> (or a double tap on it with the Eraser) removes the chosen part. Back in <b>Paint</b>, a tap on a part paints all of it; unpainted parts stay lightly tinted.</p>
    <p><b>4. 🖌 Brush</b> to touch up edges, <b>⌫ Eraser</b> to remove: tap a painted bit to remove that piece, or drag to rub out. Pinch to zoom in for detail.</p>
    <p>Tap the chosen tool again to choose <b>nothing</b>: then one finger moves the picture.</p>
    <p><b>Snap to edges</b> keeps taps and Brush strokes inside the sculpt's lines (crevices, rims). <b>Keep other colours</b> stops taps and Brush strokes spreading over colours already there (only the colour you start on is replaced). Untick either for free painting. The Eraser always rubs out exactly what's under it.</p>
    <p><b>⛶</b> at the top goes full screen (once on, it comes back with your first tap after opening; 🗗 leaves it).</p>
    <p><b>Outlines</b> (⋯ in the paint) draws a line where colours meet. Hold ◐ Original to compare with the photo (hold it a moment and it stays on, so you can move and zoom, until you tap it again or anything below). ↶ undoes.</p>
    <p><b>Schemes</b> save the colours so you can apply them to other miniatures, or all of them at once, and share them as a link or file.</p>
    <p class="small">Version ${VERSION}. The AI select model (~14 MB) downloads the first time; after that the app works offline.</p></div>`))));
  add('⌨ Keyboard shortcuts', shortcutsSheet);
  add('About, licence & credits', openAbout);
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
      <li>Depth Anything V2 Small model (onnx-community/depth-anything-v2-small), for the optional AI 3D shape – Apache License 2.0</li>
    </ul>
    <p class="small">Full notices: <a href="THIRD_PARTY_NOTICES.md" target="_blank" style="color:var(--acc)">THIRD_PARTY_NOTICES.md</a>.
    Paint names in the starter list are generic descriptions, not product names. The Army Painter, Warpaints Fanatic and Speedpaint are trademarks of their owner; the colours of those paints here are approximations sampled from the company's published colour charts.</p></div>`)));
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
    S.paints.filter(p => !p.builtin && p.range !== 'Starter').forEach(p => {
      const it = h(`<div class="item"><span class="sw" style="width:30px;height:30px;border-radius:6px;background:${p.hex}"></span><div class="grow"><b>${esc(p.name)}</b><div class="small">${esc(p.range)} · ${p.hex}${p.metal ? ' · metal' : ''}</div></div><button class="danger">Delete</button></div>`);
      it.querySelector('button').onclick = async () => { await DB.del('paints', p.id); S.paints = S.paints.filter(x => x !== p); openPaints(); };
      list.appendChild(it);
    });
    body.appendChild(list);
    body.appendChild(h(`<div class="small" style="margin-top:8px">Plus ${STARTER_PAINTS.length} starter paints and ${BRAND_PAINTS.length} built-in paints from The Army Painter (${[...new Set(BRAND_PAINTS.map(p => p.range))].join(', ')}).</div>`));
  });
}

async function backup() {
  const minis = await DB.all('minis');
  const toUrl = (b) => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
  const out = { type: 'mini-painter-backup', version: 2, projects: S.projects, schemes: S.schemes, paints: S.paints.filter(p => !p.builtin && p.range !== 'Starter'), minis: [] };
  for (const m of minis) out.minis.push({ ...m, depth: undefined, photo: await toUrl(m.photo), labels: await toUrl(new Blob([m.labels])), parts: m.parts ? await toUrl(new Blob([m.parts])) : null });
  download('mini-painter-backup.json', new Blob([JSON.stringify(out)], { type: 'application/json' }));
}
async function restore(obj) {
  for (const p of obj.projects || []) { await DB.put('projects', p); }
  for (const sc of obj.schemes || []) { await DB.put('schemes', sc); }
  for (const p of obj.paints || []) { await DB.put('paints', p); }
  for (const m of obj.minis || []) {
    const photo = await (await fetch(m.photo)).blob();
    const labels = new Uint8Array(await (await fetch(m.labels)).arrayBuffer());
    const parts = typeof m.parts === 'string' ? new Uint8Array(await (await fetch(m.parts)).arrayBuffer()) : null;
    await DB.put('minis', { ...m, photo, labels, parts });
  }
  await loadLibraries();
}

$('file-json').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (obj.type === 'mini-painter-backup') { status('Restoring…'); await restore(obj); closeTitle(); status(`Back-up restored: ${(obj.projects || []).length} projects, ${(obj.minis || []).length} models`, 2500); openLibrary(); }
    else { const sc = await importScheme(obj); status(`Imported "${sc.name}"`, 2000); openSchemes(); }
  } catch (err) { alert('Could not read that file: ' + err.message); }
};

// ---------- importing & opening minis ----------
$('btn-import-empty').onclick = () => $('file-photo').click();
$('file-photo').onchange = async (e) => {
  const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return;
  closeSheet();
  if (!await leaveCheck()) return;
  // v8.5 (issue #5): several photos at once all go into the same project; the first one opens; then a name is asked for
  const to = S.importTo, ids = [];
  for (let k = 0; k < fs.length; k++) { const f = fs[k];
    try { S.importTo = to; ids.push(await importPhoto(f, f.name.replace(/\.[^.]+$/, ''), k > 0)); } catch (err) { alert(`Could not open ${f.name}: ${err.message}`); } }
  if (ids.length && !(window.MP_NOTITLE && !window.MP_ASKNAME)) nameNewSheet(ids.filter(Boolean));
};
// asks for the new model's name (several: one name, numbered), the photo already showing behind
function nameNewSheet(ids) {
  const many = ids.length > 1, first = S.mini && S.mini.id === ids[0] ? S.mini : null;
  openSheet(many ? `Name the ${ids.length} new models` : 'Name the new model', (body) => {
    const f = h(`<div class="pform"><input type="text" class="nm-new" maxlength="60" enterkeyhint="done" placeholder="${many ? 'e.g. Orc boy (they become Orc boy 1, 2…)' : 'e.g. Orc boss'}"></div>`);
    const inp = f.querySelector('input'); inp.value = many ? '' : first ? first.name : ''; body.appendChild(f);
    if (many) body.appendChild(h('<div class="small dim">Leave it empty to keep the photos’ file names.</div>'));
    const go = h('<div class="row" style="margin-top:10px"><button class="primary nm-ok">OK</button><button class="nm-skip">Skip</button></div>'); body.appendChild(go);
    const ok = async () => { const n = inp.value.trim().slice(0, 60); closeSheet(); if (!n) return;
      for (let k = 0; k < ids.length; k++) { const nm = many ? `${n} ${k + 1}` : n;
        const m = S.mini && S.mini.id === ids[k] ? S.mini : await DB.get('minis', ids[k]); if (!m) continue;
        m.name = nm; if (m === S.mini) { $('mini-name').textContent = nm; await saveNow(); } else await DB.put('minis', m); } };
    go.querySelector('.nm-ok').onclick = ok; go.querySelector('.nm-skip').onclick = closeSheet;
    inp.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
  });
}
export async function importPhoto(blob, name, noOpen = false) {
  await saveNow();
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), hh = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  c.getContext('2d').drawImage(bmp, 0, 0, w, hh);
  const photo = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92));
  const paint = {};
  // v4.6: it goes into the project being looked at (or the last one used); it starts with the project's colours,
  // then the default ones
  const proj = projById(S.importTo?.id) || projectFor() || await newProject('My models', ''); S.importTo = null;
  for (const r of DEFAULT_ROLES) { const p = paintByName(DEFAULT_PAINT[r]); if (p) paint[r] = specFromPaint(p); }
  const roles = Object.keys(proj.paint); DEFAULT_ROLES.forEach(r => { if (!roles.some(x => lc(x) === lc(r))) roles.push(r); });
  Object.assign(paint, clone(proj.paint));
  const same = S.mini && S.mini.projectId === proj.id;
  const mini = {
    id: DB.uid(), name: name || 'Miniature', w, h: hh, photo, labels: new Uint8Array(w * hh), projectId: proj.id,
    roles, paint, schemeId: same ? S.mini.schemeId || null : null, schemeName: same ? S.mini.schemeName || null : null, thumb: '', updated: Date.now(), edited: Date.now(),
  };
  mini.thumb = thumbOf(c);
  await DB.put('minis', mini);
  if (noOpen) return mini.id;
  await openMini(mini.id);
  if (S.orig) status('Tip: ⋮ → Crop photo to trim it. ✨ Find parts lets the AI find the parts; 🏷 Name them, then 🎨 Paint.', 5000);
  return mini.id;
}
function thumbOf(c) {
  const t = document.createElement('canvas'), k = 112 / Math.max(c.width, c.height);
  t.width = Math.round(c.width * k); t.height = Math.round(c.height * k);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL('image/jpeg', 0.8);
}
// Before v0.8 pixels held part ids, each part with a role ({areas: [null, {role}, ...]}). Now they hold role index + 1.
function migrate(m) {
  if (!m.areas) return;
  const map = new Uint8Array(256);
  m.areas.forEach((a, i) => { if (a && i < 256) { let k = m.roles.indexOf(a.role); if (k < 0) { m.roles.push(a.role); k = m.roles.length - 1; } map[i] = Math.min(255, k + 1); } });
  for (let i = 0; i < m.labels.length; i++) m.labels[i] = map[m.labels[i]];
  delete m.areas;
}
async function openMini(id) {
  const m = await DB.get('minis', id); if (!m) return;
  migrate(m);
  S.project = projById(m.projectId); applyLook(m, S.project); closeHome();
  S.mini = m; resetUndo(); S.scBefore = {}; S.scTouched = new Set();
  S.last = null; S.taps = []; S.tapQueue = []; S.decoding = false; S.prefShift = 0; S.active = 0;
  S.joinSel = 0; S.selPart = 0; S.tapPart = 0; S.noSel = false; S.edRole = null; S.trSel = -1; S.trPlace = null; S.trMove = false; S.trAdd = false; S.warp = null;
  localStorage.setItem('mp-last', id); S.openedAt = performance.now(); $('btn-models').classList.remove('hidden');
  $('mini-name').textContent = m.name;
  const bmp = await createImageBitmap(m.photo);
  setImage(bmp);
  showEmpty(false);
  setTool('fill'); setMode(m.parts && m.parts.some(v => v) ? 'paint' : 'parts'); // a new photo opens in 🧩 Parts (v2.5), one with parts found in 🎨 Paint (v6.3)
  partsChanged(); fitView(); markLeaveSnap();
  embedCurrent(); updateNameBtn();
  if (m.shape === 'ai' && !m.depth) wantDepth(); // (e.g. restored from a back-up, which leaves the depth map out)
}
function setImage(src) {
  const w = src.width, hh = src.height;
  for (const c of [S.origCv, S.outCv, S.ovCv]) { c.width = w; c.height = hh; }
  const ctx = S.origCv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  S.orig = ctx.getImageData(0, 0, w, hh);
  S.out = new ImageData(w, hh);
  S.prep = prepare(S.orig);
  S.edges = computeEdges(S.prep);
  S.refsDirty = true;
}
function showEmpty(on) { $('empty').classList.toggle('hidden', !on); if (on) { $('btn-models').classList.add('hidden'); $('mini-name').textContent = 'Mini Painter'; renderPalette(); draw(); openHome(S.project ? S.project.id : 'projects'); } }

// crop
const endCrop = () => setTool(S.mode === 'parts' ? 'none' : 'fill'); // back to the mode the crop started in
$('crop-cancel').onclick = () => { S.refindAfterCrop = false; endCrop(); };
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
  if (m.keep) m.keep = m.keep.map(([px, py]) => [(px * S.orig.width - x) / w, (py * S.orig.height - y) / hh]); // (v8.5: the model's outline moves with the crop)
  m.labels = labels; m.w = w; m.h = hh; delete m.depth; // (the AI depth map was of the whole photo: worked out again)
  if (m.parts) { const P = new Uint8Array(w * hh); for (let yy = 0; yy < hh; yy++) P.set(m.parts.subarray((y + yy) * S.orig.width + x, (y + yy) * S.orig.width + x + w), yy * w); m.parts = P; }
  m.photo = await new Promise(r => cc.toBlob(r, 'image/jpeg', 0.92));
  m.thumb = thumbOf(cc);
  S.crop = null; resetUndo(); S.last = null; S.taps = []; S.tapQueue = []; S.decoding = false;
  setImage(cc); endCrop(); fitView(); partsChanged(); embedCurrent();
  if (S.depthWant && S.depthWant.mini === m) S.depthWant = null; // (a depth map of the uncropped photo is dropped)
  if (m.shape === 'ai') wantDepth();
  if (S.refindAfterCrop) { S.refindAfterCrop = false; guessParts(); } // (v10.0: cropped to the model: find its parts again)
};

// ---------- saving ----------
let saveT = null;
// (v8.10: edited = last changed, not just opened: not the set-up saves while a model opens)
function saveSoon() { if (!S.restoring) dropRedo(); if (S.mini && performance.now() - (S.openedAt || 0) > 2000) S.mini.edited = Date.now(); clearTimeout(saveT); saveT = setTimeout(saveNow, 700); }
async function saveNow() {
  clearTimeout(saveT);
  if (!S.mini) return;
  S.mini.updated = Date.now();
  if (S.outFor === S.mini.id && S.outCv) { S.mini.pthumb = thumbOf(S.outCv); S.mini.pthumbKey = lookKey(S.mini); } // (v7.6: as it looks now)
  await DB.put('minis', S.mini);
  storeFeat(); // (v5.4: the parts' fingerprints, for naming other models in the project)
  const p = projById(S.mini.projectId); if (p && syncProjectFrom(S.mini, p)) await saveProject(p);
  await syncScheme(S.mini, p);
}
// v10.3: a colour changed on a model on a scheme is changed in the scheme as you go (the project's other models on it show
// it when opened). Only the colours changed since the model was opened (S.leaveSnap), and ones changed then put back (↶:
// S.scTouched, so the scheme goes back too); each scheme as it was when the model was opened is kept (S.scBefore) so
// "Save as a new scheme" can put it back exactly.
async function syncScheme(m, p) {
  const sc = schemeOfMini(m, p); if (!sc || !S.leaveSnap) return; const T = S.scTouched || (S.scTouched = new Set());
  const ch = Object.entries(usedPaint(m)).filter(([r, sp]) => T.has(lc(r)) || S.leaveSnap[lc(r)] !== specKey(sp)); if (!ch.length) return;
  for (const [r] of ch) T.add(lc(r));
  const before = JSON.stringify(sc.roles);
  for (const [r, sp] of ch) { const k = Object.keys(sc.roles).find(x => lc(x) === lc(r)); if (k && k !== r) delete sc.roles[k]; sc.roles[r] = sp; }
  if (JSON.stringify(sc.roles) === before) return;
  S.scBefore = S.scBefore || {}; if (!S.scBefore[sc.id]) S.scBefore[sc.id] = JSON.parse(before);
  sc.updated = Date.now(); await DB.put('schemes', sc);
}
// the model's colours as a new scheme, and the model on it; the scheme it was on goes back to how it was before this
// visit's changes (they were going into it as they were made)
async function forkScheme(m, name, P = projById(m.projectId)) {
  const up = usedPaint(m);
  for (const [id, roles] of Object.entries(S.scBefore || {})) { const old = S.schemes.find(x => x.id === id); if (!old) continue; // (every scheme this visit changed)
    old.roles = roles; old.updated = Date.now(); await DB.put('schemes', old); }
  S.scBefore = {};
  const sc = { id: DB.uid(), name, roles: Object.keys(up).length ? up : clone(m.paint), updated: Date.now(), projectId: P?.id };
  await DB.put('schemes', sc); S.schemes.push(sc);
  trCarry(m, sc.id); m.schemeId = sc.id; m.schemeName = name; return sc;
}
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

// ---------- start ----------
async function loadLibraries() {
  const mine = await DB.all('paints');
  S.paints = [...STARTER_PAINTS, ...mine, ...BRAND_PAINTS];
  S.schemes = await DB.all('schemes');
  S.projects = await DB.all('projects');
  await upgradeBlends(); // (v9.6: blends are fades now)
  await adoptOrphans();
  await adoptSchemes();
}
window.addEventListener('resize', () => { if (S.orig) fitView(); else draw(); });
async function importFromHash() {
  if (!location.hash.startsWith('#scheme=')) return;
  try { const sc = await importScheme(JSON.parse(unb64url(location.hash.slice(8)))); status(`Added scheme "${sc.name}". Open Schemes to apply it.`, 4000); }
  catch (e) { status('That scheme link could not be read', 3000); }
  history.replaceState(null, '', location.pathname);
}
// v7.5: the title screen: ▶ Open last project (the model last open, already loaded behind it; else the last project's
// screen), 📁 Projects, ⚙ Settings (nothing in it yet). ⌂ on the projects list comes back to it.
function openTitle() {
  if (window.MP_NOTITLE) return; // (tests that don't use it)
  $('tt-projects').disabled = false;
  const p = S.mini ? projById(S.mini.projectId) : projectFor();
  $('tt-ver').textContent = `Version ${VERSION}`;
  $('tt-last').disabled = !p;
  $('tt-last-what').textContent = !p ? 'No projects yet' : S.mini ? `${p.name} · ${S.mini.name}` : p.name;
  $('title').classList.remove('hidden');
}
const closeTitle = () => $('title').classList.add('hidden');
// v7.7: the title screen is in the page from the start (index.html), so nothing else shows first; its buttons wake up
// once the projects are loaded (openTitle)
if (window.MP_NOTITLE) closeTitle(); else $('tt-ver').textContent = `Version ${VERSION}`;
$('tt-last').onclick = () => { const p = S.mini ? projById(S.mini.projectId) : projectFor(); if (!p) return;
  closeTitle(); if (S.mini) closeHome(); else openHome(p.id); };
$('tt-projects').onclick = () => { closeTitle(); openHome('projects'); };
$('tt-restore').onclick = () => $('file-json').click(); // v8.11 (issue #11): before, only ⋮ (with a model open) had it
// v10.5: ⚙ Settings (title screen, and ⋮): the AI engine (was in ⋮), and the tips hidden with ⓘ shown again
function openSettings() {
  openSheet('⚙ Settings', (b) => {
    const menu = h('<div class="menu"></div>'); b.appendChild(menu);
    const eng = h(`<button>AI select engine: <b>${aiEngine() === 'gpu' ? 'Graphics chip (experimental)' : 'CPU (reliable)'}</b> – change</button>`);
    eng.onclick = () => { localStorage.setItem('mp-engine', aiEngine() === 'gpu' ? 'cpu' : 'gpu'); closeSheet();
      status(`Switched to ${aiEngine() === 'gpu' ? 'graphics chip (experimental)' : 'CPU'}`, 2000); if (S.mini) { finishLast(); if (S.orig) embedCurrent(); } };
    const tips = h(`<button${tipsHidden.size ? '' : ' disabled'}>ⓘ Show all the tips again${tipsHidden.size ? ` (${tipsHidden.size} hidden)` : ''}</button>`);
    tips.onclick = () => { tipsHidden.clear(); saveTips(); updateHint(); if (S.edRole && S.mini) openPaintEditor(S.edRole); closeSheet(); status('The tips show again (tap ⓘ beside one to hide it)', 2500); };
    menu.append(eng, tips);
  });
}
$('tt-settings').onclick = openSettings;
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
  if (!S.mini) setTool('fill');
  openTitle();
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
window.MP = { S, openColours, requestPaint, leaveCheck, pushUndo, doRedo, dropUndo, saveSoon, saveScheme: (sc) => DB.put("schemes", sc), updateScheme, placeTransfer, renderTransfers, newProject, schemesOf, loadLibraries, schemeMenu, sideBySideSheet, compareSheet, sameSizeModels, sameSizeTarget, renameName, renameSheet, partsChanged, guessParts, cleanParts, localise, setEdges: (f, m) => { S.edges = computeEdges(S.prep, f, m); }, updateOverlay, draw, startStroke, dab, endStroke, importPhoto, setTool, setActive, onTap, stepLast, finishLast, doUndo, openPaintEditor, requestPaint, applyScheme, importScheme, saveNow, openHome, openMini,
  nameFromProject, cutPartsAlong, sideBySide, groupSync, applyNames, closeHome, closeSheet, setPartName,
  blendHandles: () => { const bc = blendCtx(); if (!bc) return null; const q = blendPts(bc.P, bc.box), v = S.view, r = cv.getBoundingClientRect(), o = {}; for (const k of ["from", "to", "centre"]) if (q[k]) o[k] = [r.left + v.x + q[k][0] * v.s, r.top + v.y + q[k][1] * v.s]; return o; } };
