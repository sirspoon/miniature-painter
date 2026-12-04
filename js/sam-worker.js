// Segment Anything (SlimSAM, ~14 MB quantized) running in the browser with transformers.js.
// Model files are fetched once from Hugging Face and kept in the browser's cache, so it works offline afterwards.
import { env, SamModel, AutoProcessor, RawImage, Tensor } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';

const MODEL = 'Xenova/slimsam-77-uniform';
env.allowLocalModels = false;
env.useBrowserCache = true;
// v4.1: is the model already on this device? (transformers.js reports progress while reading it from the cache too,
// so without this the app said "Downloading" every time it opened)
const cachedP = caches.open('transformers-cache').then(c => c.keys()).then(ks => ks.map(k => k.url).filter(u => u.includes(MODEL))).catch(() => []);
const isCached = (urls, file) => urls.some(u => u.endsWith('/' + file));

let model = null, processor = null, loading = null, engine = null, used = 'cpu';
let embed = null, inputs = null; // for the current image
let G = null; // guide image for edge snapping: lightness, its local mean and variance

// Box filter (mean over a (2r+1)² window, clipped at the borders).
function box(src, w, h, r) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w; let acc = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) acc += src[row + x];
    for (let x = 0; x < w; x++) {
      const lo = x - r, hi = x + r;
      tmp[row + x] = acc / (Math.min(w - 1, hi) - Math.max(0, lo) + 1);
      if (hi + 1 < w) acc += src[row + hi + 1];
      if (lo >= 0) acc -= src[row + lo];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) acc += tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const lo = y - r, hi = y + r;
      dst[y * w + x] = acc / (Math.min(h - 1, hi) - Math.max(0, lo) + 1);
      if (hi + 1 < h) acc += tmp[(hi + 1) * w + x];
      if (lo >= 0) acc -= tmp[lo * w + x];
    }
  }
  return dst;
}
function makeGuide(rgba, w, h) {
  const I = new Float32Array(w * h);
  for (let i = 0, p = 0; i < I.length; i++, p += 4) I[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
  const r = Math.max(3, Math.round(Math.max(w, h) / 130));
  const mI = box(I, w, h, r), II = new Float32Array(I.length);
  for (let i = 0; i < I.length; i++) II[i] = I[i] * I[i];
  const vI = box(II, w, h, r);
  for (let i = 0; i < I.length; i++) vI[i] -= mI[i] * mI[i];
  return { I, mI, vI, w, h, r };
}
// Snap a mask to the photo's edges: a guided filter of SAM's probabilities, using the photo's lightness as the
// guide, pulls the 50% line onto nearby light/dark boundaries (crevices, rims) and drops fuzzy specks.
function snapProb(logits, off) {
  const { I, mI, vI, w, h, r } = G, n = w * h, eps = 1e-3;
  const p = new Float32Array(n), Ip = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, logits[off + i])))); p[i] = v; Ip[i] = v * I[i]; }
  const mp = box(p, w, h, r), mIp = box(Ip, w, h, r);
  const a = p, b = Ip; // reuse buffers
  for (let i = 0; i < n; i++) { const ai = (mIp[i] - mI[i] * mp[i]) / (vI[i] + eps); a[i] = ai; b[i] = mp[i] - ai * mI[i]; }
  const ma = box(a, w, h, r), mb = box(b, w, h, r);
  const q = mp; // reuse
  for (let i = 0; i < n; i++) q[i] = ma[i] * I[i] + mb[i];
  return q;
}
function sigmoid(logits, off, n) {
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, logits[off + i]))));
  return q;
}
// Extra thresholded versions of SAM's masks (tighter cores) were tried for more sizes but gave splodges, not parts;
// the app asks again with a ring of "not here" points instead. Kept as a hook: [[levels for the smallest], ...].
const EXTRA = [];

// Engines: 'cpu' = WASM with 8-bit weights (reliable, the tested default).
// 'gpu' = WebGPU at full precision (faster on most phones; experimental).
// Never fp16 on WebGPU: on phones it produced garbage masks.
async function load(want) {
  want = want === 'gpu' ? 'gpu' : 'cpu';
  if (model && engine === want) return;
  if (loading && engine === want) return loading;
  engine = want; model = null; embed = null;
  loading = (async () => {
    const urls = await cachedP;
    const progress_callback = (p) => {
      if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total, cached: isCached(urls, p.file) });
    };
    used = 'cpu';
    if (want === 'gpu') {
      try {
        if (!self.navigator?.gpu || !(await navigator.gpu.requestAdapter())) throw new Error('no WebGPU');
        model = await SamModel.from_pretrained(MODEL, { dtype: 'fp32', device: 'webgpu', progress_callback });
        used = 'gpu';
      } catch (e) { postMessage({ type: 'note', message: 'Graphics-chip mode is not available here, using CPU' }); }
    }
    if (!model) model = await SamModel.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback });
    processor ||= await AutoProcessor.from_pretrained(MODEL, { progress_callback });
    postMessage({ type: 'ready', engine: used });
  })();
  try { await loading; } finally { loading = null; }
}

// ---------- Tidy edges ----------
// Pulls every part's outline onto the photo's edges: each part's mask is run through a guided filter (the photo's
// lightness as the guide, in the part's box plus a margin), and each pixel goes to the part with the highest result,
// or to no part where none reaches 0.5. Inside a part nothing changes; only pixels within a few px of an outline move.
function tidyEdges(m) {
  const t0 = performance.now(), W = G.w, H = G.h, P = new Uint8Array(m.parts), n = W * H, r = G.r, eps = 1e-3;
  if (P.length !== n) throw new Error('size');
  const bx = new Int32Array(256 * 4).fill(-1);
  for (let i = 0; i < n; i++) { const id = P[i]; if (!id) continue; const x = i % W, y = (i / W) | 0, o = id * 4;
    if (bx[o] < 0) { bx[o] = x; bx[o + 1] = y; bx[o + 2] = x; bx[o + 3] = y; continue; }
    if (x < bx[o]) bx[o] = x; if (y < bx[o + 1]) bx[o + 1] = y; if (x > bx[o + 2]) bx[o + 2] = x; if (y > bx[o + 3]) bx[o + 3] = y; }
  const bestP = new Float32Array(n), best = new Uint8Array(n), mg = 2 * r + 3;
  for (let id = 1; id < 256; id++) {
    const o = id * 4; if (bx[o] < 0) continue;
    const x0 = Math.max(0, bx[o] - mg), y0 = Math.max(0, bx[o + 1] - mg), x1 = Math.min(W - 1, bx[o + 2] + mg), y1 = Math.min(H - 1, bx[o + 3] + mg);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, k = bw * bh;
    const I = new Float32Array(k), p = new Float32Array(k), Ip = new Float32Array(k), II = new Float32Array(k);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const j = y * bw + x, i = (y0 + y) * W + x0 + x, v = G.I[i];
      I[j] = v; II[j] = v * v; if (P[i] === id) { p[j] = 1; Ip[j] = v; } }
    const mI = box(I, bw, bh, r), vI = box(II, bw, bh, r), mp = box(p, bw, bh, r), mIp = box(Ip, bw, bh, r);
    for (let j = 0; j < k; j++) { const vi = vI[j] - mI[j] * mI[j], a = (mIp[j] - mI[j] * mp[j]) / (vi + eps); p[j] = a; Ip[j] = mp[j] - a * mI[j]; }
    const ma = box(p, bw, bh, r), mb = box(Ip, bw, bh, r);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const j = y * bw + x, i = (y0 + y) * W + x0 + x, q = ma[j] * I[j] + mb[j];
      if (q > bestP[i]) { bestP[i] = q; best[i] = id; } }
  }
  let moved = 0;
  // inside the AI's outline of the whole model (if sent), no gaps: each pixel goes to its likeliest part
  const F = m.fig && m.fig.length === n ? m.fig : null;
  for (let i = 0; i < n; i++) { const v = bestP[i] >= 0.5 || (F && F[i] && bestP[i] > 0.02) ? best[i] : 0; if (v !== P[i]) { P[i] = v; moved++; } }
  postMessage({ type: 'tidied', token: m.token, id: m.id, parts: P, moved, ms: performance.now() - t0 }, [P.buffer]);
}

// ---------- Guess parts ----------
// The AI is asked about a grid of points over the figure (several points per decode), keeping its pieces that it is
// sure of and that are stable (about the same size at slightly different thresholds). Overlapping near-copies are
// merged, then the pieces are painted into one map, biggest first, so smaller pieces sit on top: each pixel ends
// up in the smallest sure piece covering it. Points already inside a found piece are skipped, which saves most decodes.
// Works on SAM's low-resolution output (256 x 256 for the padded image) and scales only the kept pieces up.
async function decodeBatch(batch, rs) {
  const P = batch.length;
  const input_points = new Tensor('float32', batch.flatMap(p => [p.x * rs[1], p.y * rs[0]]), [1, P, 1, 2]);
  const input_labels = new Tensor('int64', batch.map(() => 1n), [1, P, 1]);
  return model({ ...embed, input_points, input_labels });
}
// The whole figure: positive points on the (up to) 10 biggest pieces that don't touch the photo's edges, each at the
// piece's pixel nearest its middle. Of SAM's 3 masks, the biggest that is sure (score ≥ 0.75), doesn't touch 3 sides
// of the photo and holds at least 60% of the points (and, if given, is at most maxA). null if none is.
function midPoint(c, w4, n4) {
  let sx = 0, sy = 0; for (let k = 0; k < n4; k++) if (c.bin[k]) { sx += k % w4; sy += (k / w4) | 0; }
  const cx = sx / c.a, cy = sy / c.a; let best = 0, bd = 1e18;
  for (let k = 0; k < n4; k++) if (c.bin[k]) { const d = (k % w4 - cx) ** 2 + (((k / w4) | 0) - cy) ** 2; if (d < bd) { bd = d; best = k; } }
  return best;
}
async function decodeWhole(pts, w4, h4, n4, S4, maxA = Infinity) {
  const input_points = new Tensor('float32', pts.flatMap(k => [(k % w4 + 0.5) * 4, (((k / w4) | 0) + 0.5) * 4]), [1, 1, pts.length, 2]);
  const input_labels = new Tensor('int64', pts.map(() => 1n), [1, 1, pts.length]);
  const out = await model({ ...embed, input_points, input_labels });
  const Lg = out.pred_masks.data, sc = out.iou_scores.data;
  let pick = null;
  for (let j = 0; j < 3; j++) {
    const off = j * S4 * S4, bin = new Uint8Array(n4), L = new Float32Array(n4);
    let a = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) { const v = Lg[off + y * S4 + x], k = y * w4 + x; L[k] = v;
      if (v > 0) { bin[k] = 1; a++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    const sides = (x0 <= 2) + (y0 <= 2) + (x1 >= w4 - 3) + (y1 >= h4 - 3), hit = pts.filter(k => bin[k]).length;
    if (sc[j] >= 0.75 && sides < 3 && a <= maxA && hit >= 0.6 * pts.length && (!pick || a > pick.a)) pick = { bin, L, a, score: sc[j], np: pts.length };
  }
  return pick;
}
async function findFigure(kept, rs, w4, h4, n4, S4) {
  const src = kept.filter(c => c.sides === 0).sort((u, v) => v.a - u.a).slice(0, 10);
  if (src.length < 2) return null;
  return decodeWhole(src.map(c => midPoint(c, w4, n4)), w4, h4, n4, S4);
}
let partsCancel = 0;
async function guessParts(m) {
  const t0 = performance.now(), E0 = embed, G0 = G;
  const rs = inputs.reshaped_input_sizes[0], W = G0.w, H = G0.h;
  const h4 = Math.ceil(rs[0] / 4), w4 = Math.ceil(rs[1] / 4), n4 = h4 * w4, S4 = 256;
  const o = m.opts || {};
  const minScore = o.minScore ?? 0.7, minStab = o.minStab ?? 0.7, maxFrac = o.maxFrac ?? 0.3, nmsIoU = o.nmsIoU ?? 0.75;
  const coverMax = n4 * (o.coverFrac ?? 0.04), bgFrac = n4 * (o.bgFrac ?? 0.08), keepVis = o.keepVis ?? 0;
  const minA = Math.max(6, n4 * (o.minFrac ?? 0.0003)), maxA = n4 * maxFrac;
  let cover = new Uint8Array(n4); const kept = [];
  let tDec = 0, decodes = 0, B = o.batch || 1, lastPost = 0;
  // ask SAM about each point not yet covered; th: thresholds, and (pass 2) the figure, which a piece must be mostly in
  const scan = async (pts, th, maxDec = Infinity) => {
  let i = 0, dec0 = decodes;
  while (i < pts.length && decodes - dec0 < maxDec) {
    const batch = [];
    while (i < pts.length && batch.length < B) {
      const p = pts[i++], lx = Math.min(w4 - 1, (p.x * rs[1] / 4) | 0), ly = Math.min(h4 - 1, (p.y * rs[0] / 4) | 0);
      if (!cover[ly * w4 + lx]) { batch.push(p); cover[ly * w4 + lx] = 1; }
    }
    if (!batch.length) continue;
    const td = performance.now();
    const out = await decodeBatch(batch, rs); decodes++; tDec += performance.now() - td;
    if (embed !== E0 || partsCancel === m.id) return false; // a new photo, or cancelled: stop quietly
    const L = out.pred_masks.data, sc = out.iou_scores.data;
    for (let j = 0; j < batch.length; j++) {
      const cands = [];
      for (let k = 0; k < 3; k++) {
        const off = (j * 3 + k) * S4 * S4;
        const q = new Int8Array(n4), bin = new Uint8Array(n4);
        let a = 0, a1 = 0, am1 = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
        for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) {
          const v = L[off + y * S4 + x], idx = y * w4 + x;
          q[idx] = Math.max(-127, Math.min(127, Math.round(v * 8)));
          if (v > -1) am1++;
          if (v > 0) { a++; bin[idx] = 1; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          if (v > 1) a1++;
        }
        const sides = (x0 <= 2) + (y0 <= 2) + (x1 >= w4 - 3) + (y1 >= h4 - 3);
        const score = sc[j * 3 + k], stab = am1 ? a1 / am1 : 0;
        let ok = score >= th.minScore && stab >= th.minStab && a >= minA && a <= maxA && sides < 3 && !(sides >= 2 && a > bgFrac);
        if (ok && th.inside) { let inF = 0; for (let k2 = 0; k2 < n4; k2++) if (bin[k2] && th.inside[k2]) inF++; ok = inF >= 0.6 * a; }
        cands.push({ q, bin, a, score, stab, sides, box: [x0, y0, x1, y1], ok });
      }
      // background (big and touching two or more sides of the photo, like the floor): no more points there
      for (const c of cands) if (c.sides >= 2 && c.a > bgFrac && c.score >= th.minScore) for (let k = 0; k < n4; k++) if (c.bin[k]) cover[k] = 1;
      cands.sort((u, v) => u.a - v.a);
      cands.forEach((c, lv) => { c.level = lv; });
      const good = cands.filter(c => c.ok);
      // the point's smallest sure piece counts as covered (unless it's big: then finer pieces inside it are still wanted)
      if (good.length && good[0].a <= coverMax) { const g = good[0].bin; for (let k = 0; k < n4; k++) if (g[k]) cover[k] = 1; }
      for (const c of good) {
        let dup = -1;
        for (let r = 0; r < kept.length; r++) {
          const d = kept[r], bx = d.box, cb = c.box;
          if (bx[0] > cb[2] || cb[0] > bx[2] || bx[1] > cb[3] || cb[1] > bx[3]) continue;
          if (Math.min(d.a, c.a) < nmsIoU * Math.max(d.a, c.a)) continue;
          let inter = 0;
          for (let y = Math.max(bx[1], cb[1]); y <= Math.min(bx[3], cb[3]); y++)
            for (let x = Math.max(bx[0], cb[0]); x <= Math.min(bx[2], cb[2]); x++) { const k = y * w4 + x; if (d.bin[k] && c.bin[k]) inter++; }
          if (inter / (d.a + c.a - inter) > nmsIoU) { dup = r; break; }
        }
        if (dup < 0) kept.push(c);
        else if (c.score * c.stab > kept[dup].score * kept[dup].stab) kept[dup] = c;
      }
    }
    if (performance.now() - lastPost > 300) { lastPost = performance.now(); postMessage({ type: 'partsProgress', token: m.token, id: m.id, done: i, total: pts.length, pass: th.inside ? 2 : 1 }); }
  }
  return true;
  };
  if (!await scan(m.points, { minScore, minStab })) return;
  // the whole figure: one more decode with points on the biggest pieces clear of the photo's edges. Pieces mostly
  // outside it are background, except the base (under the figure, touching it, clear of the edges).
  let fig = null, figInfo = null;
  if (o.figure && kept.length) {
    const r = await findFigure(kept, rs, w4, h4, n4, S4);
    if (embed !== E0 || partsCancel === m.id) return;
    if (r) {
      fig = r; let fa = 0, fy0 = 1e9, fy1 = -1;
      for (let k = 0; k < n4; k++) if (fig.bin[k]) { const y = (k / w4) | 0; fa++; if (y < fy0) fy0 = y; if (y > fy1) fy1 = y; }
      const baseTop = fy1 - 0.25 * (fy1 - fy0);
      const near = new Uint8Array(n4); // the figure grown by 2 low-res pixels
      for (let k = 0; k < n4; k++) if (fig.bin[k]) { const x = k % w4, y = (k / w4) | 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w4 && Y < h4) near[Y * w4 + X] = 1; } }
      const before = kept.length, bases = [];
      for (let r2 = kept.length - 1; r2 >= 0; r2--) {
        const c = kept[r2]; let inF = 0, touch = 0;
        for (let k = 0; k < n4; k++) if (c.bin[k]) { if (fig.bin[k]) inF++; if (near[k]) touch = 1; }
        if (inF >= 0.5 * c.a) continue;
        if (c.sides === 0 && touch && c.box[1] >= baseTop) { bases.push(c); continue; }
        kept.splice(r2, 1);
      }
      // the whole base too (its rim is often missed): SAM asked with points on the base pieces, at most 3x their size
      let baseA = 0;
      if (bases.length) {
        const ba = bases.reduce((t, c) => t + c.a, 0);
        bases.sort((u, v) => v.a - u.a);
        const t = bases[0].box, rimY = Math.round(t[3] + 0.3 * (t[3] - t[1]) + 1), rimX = (t[0] + t[2]) >> 1;
        const pts = bases.slice(0, 3).map(c => midPoint(c, w4, n4));
        if (rimY < h4 - 1) pts.push(rimY * w4 + rimX);
        const b = await decodeWhole(pts, w4, h4, n4, S4, 3 * ba);
        if (embed !== E0 || partsCancel === m.id) return;
        if (b) { baseA = b.a; for (let k = 0; k < n4; k++) { if (b.bin[k]) fig.bin[k] = 1; if (b.L[k] > fig.L[k]) fig.L[k] = b.L[k]; } }
      } else if (fy1 + 4 < h4) {
        // no base piece (in a tight crop the base runs off the sides): ask about the spot just under the lowest foot,
        // keeping a mask no bigger than the figure that sits low (not the floor: that touches 3 sides)
        let fx = 0, cnt = 0; for (let x = 0; x < w4; x++) if (fig.bin[fy1 * w4 + x]) { fx += x; cnt++; }
        const b = await decodeWhole([(fy1 + 3) * w4 + Math.round(fx / cnt)], w4, h4, n4, S4, fa);
        if (embed !== E0 || partsCancel === m.id) return;
        if (b) { let by0 = 1e9; for (let k = 0; k < n4; k++) if (b.bin[k]) { by0 = Math.min(by0, (k / w4) | 0); }
          if (by0 >= baseTop) { baseA = b.a; for (let k = 0; k < n4; k++) { if (b.bin[k]) fig.bin[k] = 1; if (b.L[k] > fig.L[k]) fig.L[k] = b.L[k]; } } }
      }
      // pass 2: parts of the figure no piece covers get a finer grid of points and less strict pieces (mostly inside
      // the figure), coarse points first; at most 40 decodes. What's still left the app makes into parts.
      const free = new Uint8Array(n4); let nFree = 0;
      for (let k = 0; k < n4; k++) free[k] = fig.bin[k];
      for (const c of kept) for (let k = 0; k < n4; k++) if (c.bin[k]) free[k] = 0;
      cover = new Uint8Array(n4);
      for (let k = 0; k < n4; k++) { if (!free[k]) cover[k] = 1; else nFree++; }
      const d0 = decodes, k0 = kept.length, dropped = before - kept.length;
      if (nFree > n4 * 0.002) {
        const pts2 = [], seen = new Uint8Array(n4);
        for (const st of [8, 4]) for (let y = st >> 1; y < h4; y += st) for (let x = st >> 1; x < w4; x += st) {
          const k = y * w4 + x; if (free[k] && !seen[k]) { seen[k] = 1; pts2.push({ x: (x + 0.5) * 4 / rs[1], y: (y + 0.5) * 4 / rs[0], label: 1 }); } }
        if (!await scan(pts2, { minScore: 0.6, minStab: 0.6, inside: fig.bin }, 40)) return;
      }
      figInfo = { area: +(fa / n4).toFixed(3), score: +fig.score.toFixed(2), points: fig.np, dropped, base: bases.length, baseArea: +(baseA / n4).toFixed(3),
        free: +(nFree / n4).toFixed(3), pass2: { decodes: decodes - d0, pieces: kept.length - k0 } };
    }
  }
  // paint the pieces at full size, biggest first (bilinear from the low-res logits, optionally snapped to edges)
  kept.sort((u, v) => v.a - u.a);
  const tPaint = performance.now();
  const lab = new Uint16Array(W * H), sx = w4 / W, sy = h4 / H, buf = new Float32Array(W * H);
  const snap = m.snap && G === G0;
  const tot = new Uint32Array(kept.length + 1);
  kept.forEach((c, r) => {
    const id = r + 1, pad = 2;
    const X0 = Math.max(0, Math.floor((c.box[0] - pad) / sx)), X1 = Math.min(W - 1, Math.ceil((c.box[2] + 1 + pad) / sx));
    const Y0 = Math.max(0, Math.floor((c.box[1] - pad) / sy)), Y1 = Math.min(H - 1, Math.ceil((c.box[3] + 1 + pad) / sy));
    if (snap) buf.fill(-20);
    for (let y = Y0; y <= Y1; y++) {
      const fy = Math.max(0, Math.min(h4 - 1, (y + 0.5) * sy - 0.5)), yA = Math.floor(fy), yB = Math.min(h4 - 1, yA + 1), ty = fy - yA;
      for (let x = X0; x <= X1; x++) {
        const fx = Math.max(0, Math.min(w4 - 1, (x + 0.5) * sx - 0.5)), xA = Math.floor(fx), xB = Math.min(w4 - 1, xA + 1), tx = fx - xA;
        const v = ((c.q[yA * w4 + xA] * (1 - tx) + c.q[yA * w4 + xB] * tx) * (1 - ty) + (c.q[yB * w4 + xA] * (1 - tx) + c.q[yB * w4 + xB] * tx) * ty) / 8;
        if (snap) buf[y * W + x] = v; else if (v > 0) { lab[y * W + x] = id; tot[id]++; }
      }
    }
    if (snap) { const pr = snapProb(buf, 0); for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) if (pr[y * W + x] > 0.5) { lab[y * W + x] = id; tot[id]++; } }
  });
  // optionally drop what's left of a piece mostly covered by smaller ones (off: the app splits leftovers into parts)
  if (keepVis) {
  const vis = new Uint32Array(kept.length + 1);
  for (let k = 0; k < lab.length; k++) vis[lab[k]]++;
  for (let k = 0; k < lab.length; k++) if (lab[k] && vis[lab[k]] < keepVis * tot[lab[k]]) lab[k] = 0;
  }
  // the figure at full size (snapped to edges): the app makes parts of any of it that no piece covers
  let figFull = null;
  if (fig) {
    figFull = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) {
      const fy = Math.max(0, Math.min(h4 - 1, (y + 0.5) * sy - 0.5)), yA = Math.floor(fy), yB = Math.min(h4 - 1, yA + 1), ty = fy - yA;
      for (let x = 0; x < W; x++) {
        const fx = Math.max(0, Math.min(w4 - 1, (x + 0.5) * sx - 0.5)), xA = Math.floor(fx), xB = Math.min(w4 - 1, xA + 1), tx = fx - xA;
        buf[y * W + x] = (fig.L[yA * w4 + xA] * (1 - tx) + fig.L[yA * w4 + xB] * tx) * (1 - ty) + (fig.L[yB * w4 + xA] * (1 - tx) + fig.L[yB * w4 + xB] * tx) * ty;
      }
    }
    const pr = G === G0 ? snapProb(buf, 0) : null;
    for (let k = 0; k < W * H; k++) if (pr ? pr[k] > 0.5 : buf[k] > 0) figFull[k] = 1;
  }
  postMessage({ type: 'parts', token: m.token, id: m.id, labels: lab, fig: figFull, figInfo, n: kept.length, decodes, ms: performance.now() - t0, tDec, tPaint: performance.now() - tPaint,
    info: kept.map(c => ({ score: +c.score.toFixed(2), stab: +c.stab.toFixed(2), level: c.level, a: +(c.a / n4).toFixed(3), sides: c.sides, box: c.box })) }, figFull ? [lab.buffer, figFull.buffer] : [lab.buffer]);
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'load') { await load(m.engine); }
    else if (m.type === 'cancelParts') { partsCancel = m.id; }
    else if (m.type === 'embed') {
      await load(m.engine);
      const t0 = performance.now();
      embed = null;
      G = makeGuide(new Uint8ClampedArray(m.data), m.w, m.h);
      const img = new RawImage(new Uint8ClampedArray(m.data), m.w, m.h, 4).rgb();
      inputs = await processor(img);
      embed = await model.get_image_embeddings(inputs);
      postMessage({ type: 'embedded', token: m.token, ms: performance.now() - t0, engine: used });
    } else if (m.type === 'partEmb') { // v5.4: each part's average image embedding (a fingerprint of what it looks like)
      if (!embed) throw new Error('no image');
      const E = embed.image_embeddings, [, C, gh, gw] = E.dims, ed = E.data, rs = inputs.reshaped_input_sizes[0];
      const sx = rs[1] / m.w / 16, sy = rs[0] / m.h / 16, P = new Uint8Array(m.parts), cnt = new Map();
      const st = Math.max(1, Math.floor(Math.min(m.w, m.h) / 512)); // (every pixel, or every other on big photos)
      for (let y = 0; y < m.h; y += st) for (let x = 0; x < m.w; x += st) { const id = P[y * m.w + x]; if (!id) continue;
        const c = Math.min(gh - 1, Math.floor(y * sy)) * gw + Math.min(gw - 1, Math.floor(x * sx));
        let mm = cnt.get(id); if (!mm) cnt.set(id, mm = new Map()); mm.set(c, (mm.get(c) || 0) + 1); }
      const out = {};
      for (const [id, mm] of cnt) { const v = new Float32Array(C);
        for (const [c, n] of mm) for (let k = 0; k < C; k++) v[k] += ed[k * gh * gw + c] * n;
        let l = 0; for (let k = 0; k < C; k++) l += v[k] * v[k]; l = Math.sqrt(l) || 1; for (let k = 0; k < C; k++) v[k] /= l; out[id] = v; }
      postMessage({ type: 'partEmb', token: m.token, id: m.id, emb: out });
    } else if (m.type === 'tidy') {
      if (!G) throw new Error('no image');
      tidyEdges(m);
    } else if (m.type === 'parts') {
      if (!embed) throw new Error('no image');
      await guessParts(m);
    } else if (m.type === 'decode') {
      if (!embed) throw new Error('no image');
      const rs = inputs.reshaped_input_sizes[0]; // [h, w]
      const pts = m.points.map(p => [p.x * rs[1], p.y * rs[0]]);
      const input_points = new Tensor('float32', pts.flat(), [1, 1, pts.length, 2]);
      const input_labels = new Tensor('int64', m.points.map(p => BigInt(p.label)), [1, 1, pts.length]);
      // (box prompts are ignored by this model's decoder: tested, identical masks)
      const out = await model({ ...embed, input_points, input_labels });
      const masks = await processor.post_process_masks(out.pred_masks, inputs.original_sizes, inputs.reshaped_input_sizes, { binarize: false });
      const t = masks[0]; // [1, 3, H, W] logits
      const K = t.dims[1], n = t.dims[2] * t.dims[3];
      const snap = m.snap && G && G.w * G.h === n;
      const probs = [], sizes = [];
      for (let k = 0; k < K; k++) {
        const q = snap ? snapProb(t.data, k * n) : sigmoid(t.data, k * n, n);
        let c = 0; for (let i = 0; i < n; i++) if (q[i] > 0.5) c++;
        probs.push(q); sizes.push(c);
      }
      const order = [...Array(K).keys()].sort((a, b) => sizes[a] - sizes[b]);
      const list = []; // [prob map, level, SAM mask index]
      for (let k = 0; k < K; k++) list.push([probs[k], 0.5, k]);
      EXTRA.forEach((levels, r) => { if (r < K) for (const lv of levels) list.push([probs[order[r]], lv, order[r]]); });
      const data = new Uint8Array(list.length * n), scores = [], info = [];
      list.forEach(([q, lv, k], j) => {
        const o = j * n; for (let i = 0; i < n; i++) data[o + i] = q[i] > lv ? 1 : 0;
        scores.push(out.iou_scores.data[k]); info.push({ sam: k, level: lv });
      });
      postMessage({ type: 'mask', id: m.id, token: m.token, data, scores, info, n: list.length }, [data.buffer]);
    }
  } catch (e) {
    postMessage({ type: 'error', id: m.id, token: m.token, message: String(e && e.message || e) });
  }
};
