// ✨ Name from project (v5.4): suggests names for a model's parts from the named parts of the project's other models.
// Each part is described by its colour in the photo, where it sits on the figure, its size and shape, and (where the AI
// select model has analysed the photo) its average SAM image embedding, a fingerprint of what it looks like. A part gets
// the name whose reference parts it's closest to, with a confidence from how far ahead that name is of the next.
// Pure functions (no DOM), so they can be tested and tuned outside the app.
import { rgbToLab } from './render.js';

export const FEAT_V = 1;

// features of every part: { v, w, h, grey, fig: [x0, y0, x1, y1], parts: { id: { n, L, a, b, sd, cx, cy, bw, bh, area, emb? } } }
// img: { data, width, height } (RGBA); parts: Uint8Array of part ids; emb: { id: Float32Array (unit length) } or null
export function partFeatures(img, parts, emb = null) {
  const { data: D, width: w, height: h } = img, S = new Map();
  let x0 = w, y0 = h, x1 = -1, y1 = -1, tot = 0;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const id = parts[i]; if (!id) continue;
    let s = S.get(id); if (!s) S.set(id, s = { n: 0, sx: 0, sy: 0, L: 0, a: 0, b: 0, LL: 0, x0: w, y0: h, x1: -1, y1: -1 });
    s.n++; s.sx += x; s.sy += y; tot++;
    if (x < s.x0) s.x0 = x; if (y < s.y0) s.y0 = y; if (x > s.x1) s.x1 = x; if (y > s.y1) s.y1 = y;
    if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y;
    if ((x + y) & 1) continue; // (colour from every other pixel)
    const p = i * 4, [L, a, b] = rgbToLab(D[p], D[p + 1], D[p + 2]); s.L += L; s.a += a; s.b += b; s.LL += L * L;
  }
  const fw = Math.max(1, x1 - x0), fh = Math.max(1, y1 - y0), out = {};
  let chroma = 0, cn = 0;
  for (const [id, s] of S) { const k = Math.max(1, Math.round(s.n / 2)), L = s.L / k, a = s.a / k, b = s.b / k;
    out[id] = { n: s.n, L, a, b, sd: Math.sqrt(Math.max(0, s.LL / k - L * L)), cx: (s.sx / s.n - x0) / fw, cy: (s.sy / s.n - y0) / fh,
      bw: (s.x1 - s.x0 + 1) / fw, bh: (s.y1 - s.y0 + 1) / fh, area: s.n / Math.max(1, tot) };
    if (emb && emb[id]) out[id].emb = Array.from(emb[id], v => Math.round(v * 1e4) / 1e4);
    chroma += Math.hypot(a, b) * s.n; cn += s.n; }
  return { v: FEAT_V, w, h, grey: cn ? chroma / cn < 8 : true, fig: [x0, y0, x1, y1], parts: out };
}

// which parts touch which: Map "a,b" (a < b) → length of the border between them (pixels)
export function adjacency(parts, w, h) {
  const A = new Map(), add = (a, b) => { if (!a || !b || a === b) return; const k = a < b ? a + ',' + b : b + ',' + a; A.set(k, (A.get(k) || 0) + 1); };
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const a = parts[i]; if (x < w - 1) add(a, parts[i + 1]); if (y < h - 1) add(a, parts[i + w]); }
  return A;
}

// how unlike two parts are (0 = the same); the cues each count where both have them. W: the weights
export const WEIGHTS = { colour: 3, pos: 1, size: 0.5, shape: 0.3, emb: 1.5, align: 1, group: 0.5 };
export function partDist(p, q, ctx, W = WEIGHTS) {
  let s = 0, ws = 0;
  if (W.colour && !ctx.grey) { // lightness counts for less (lighting differs between photos)
    s += W.colour * Math.min(3, Math.hypot((p.L - q.L) * 0.4, p.a - q.a, p.b - q.b) / 18); ws += W.colour; }
  if (W.pos) { s += W.pos * Math.min(3, Math.hypot((p.cx - q.cx) * 0.7, p.cy - q.cy) / 0.18); ws += W.pos; } // (left / right swap with the pose)
  if (W.size) { s += W.size * Math.min(3, Math.abs(Math.log((p.area + 1e-4) / (q.area + 1e-4))) / 1.2); ws += W.size; }
  if (W.shape) { const r = (o) => Math.log((o.bw + 0.01) / (o.bh + 0.01)); s += W.shape * Math.min(3, Math.abs(r(p) - r(q)) / 1); ws += W.shape; }
  if (W.emb && p.emb && q.emb) { let d = 0; for (let k = 0; k < p.emb.length; k++) d += p.emb[k] * q.emb[k];
    s += W.emb * Math.min(3, (1 - d) / 0.25); ws += W.emb; }
  return ws ? s / ws : 9;
}

// suggestions for the target's parts. refs: [{ feat, names: { id: name } }]. Returns { id: { name, d, conf, alts: [{ name, d }] } }
// conf: 0…1, how far the best name is ahead of the next (and how close it is at all).
// W.align: each reference figure is first lined up with the target (a scale and shift on each axis, fitted on the
// parts that match best without the place cue), so a base or a raised arm doesn't throw the places off.
// W.group: in a colour photo, parts in the same paint lean towards the same name (their distances are mixed with the
// average over all the target's parts of about that colour).
export function suggest(target, refs, W = WEIGHTS) {
  const tp = Object.entries(target.parts), out = {};
  const names = new Map(); // lower-case name → name
  for (const r of refs) for (const nm of Object.values(r.names || {})) if (nm) { const k = nm.toLowerCase(); if (!names.has(k)) names.set(k, nm); }
  if (!names.size || !tp.length) return out;
  const NM = [...names.keys()], D = tp.map(() => new Float64Array(NM.length).fill(9));
  for (const r of refs) {
    const rp = Object.entries(r.names || {}).filter(([id, nm]) => nm && r.feat.parts[id]).map(([id, nm]) => ({ f: r.feat.parts[id], k: NM.indexOf(nm.toLowerCase()) }));
    if (!rp.length) continue;
    const ctx = { grey: target.grey || r.feat.grey };
    let fit = { sx: 1, ox: 0, sy: 1, oy: 0 };
    if (W.align && W.pos) for (let it = 0; it < 2; it++) { // pairs: each target part and its best reference part (place included after the first round)
      const pr = [];
      for (const [, p] of tp) { const pa = it ? place(p, fit) : p; let best = null, bd = 9;
        for (const q of rp) { const d = partDist(pa, q.f, ctx, it ? W : { ...W, pos: 0 }); if (d < bd) { bd = d; best = q.f; } }
        if (best && bd < 1.2) pr.push([p, best, p.area * (1.2 - bd)]); }
      if (pr.length >= 3) fit = { ...lsq(pr, 'cx'), ...lsq(pr, 'cy') };
    }
    if (fit.sx !== 1 || fit.ox || fit.sy !== 1 || fit.oy) { // keep the fit only if the parts match better with it
      const cost = (f) => tp.reduce((s, [, p]) => { const pa = place(p, f); let bd = 9; for (const q of rp) bd = Math.min(bd, partDist(pa, q.f, ctx, W)); return s + p.area * bd; }, 0);
      if (cost(fit) >= cost({ sx: 1, ox: 0, sy: 1, oy: 0 })) fit = { sx: 1, ox: 0, sy: 1, oy: 0 };
    }
    if (suggest.fits) suggest.fits.push(fit); // (for tools/namer-backup-eval.js)
    tp.forEach(([, p], i) => { const pa = place(p, fit);
      for (const q of rp) { const d = partDist(pa, q.f, ctx, W); if (d < D[i][q.k]) D[i][q.k] = d; } });
  }
  let DD = D;
  if (W.group && !target.grey) { // colour groups
    DD = tp.map(([, p], i) => { const acc = new Float64Array(NM.length); let wt = 0;
      tp.forEach(([, q], j) => { const c = Math.hypot((p.L - q.L) * 0.4, p.a - q.a, p.b - q.b); if (c > 12) return; const w = q.area * (1 - c / 12); wt += w; for (let k = 0; k < NM.length; k++) acc[k] += D[j][k] * w; });
      return D[i].map((d, k) => wt ? d * (1 - W.group) + (acc[k] / wt) * W.group : d); });
  }
  tp.forEach(([id], i) => {
    const sc = NM.map((k, n) => ({ name: names.get(k), d: DD[i][n] })).sort((a, b) => a.d - b.d);
    const d0 = sc[0].d, d1 = sc[1] ? sc[1].d : d0 + 1;
    const conf = Math.max(0, Math.min(1, (d1 - d0) / 0.35)) * Math.max(0, Math.min(1, (1.6 - d0) / 0.8));
    out[id] = { name: sc[0].name, d: d0, conf, alts: sc.slice(1, 4) };
  });
  return out;
}
const place = (p, f) => ({ ...p, cx: p.cx * f.sx + f.ox, cy: p.cy * f.sy + f.oy });
function lsq(pr, k) { // weighted least squares ref = s × target + o; a scale outside 0.8…1.25 (or a shift over 0.2) means the
  // pairs don't really line up (say one figure has a big crest the other lacks), so that axis is left as it is
  let w = 0, x = 0, y = 0, xx = 0, xy = 0; for (const [p, q, wt] of pr) { w += wt; x += wt * p[k]; y += wt * q[k]; xx += wt * p[k] * p[k]; xy += wt * p[k] * q[k]; }
  const mx = x / w, my = y / w, vx = xx / w - mx * mx; let sc = vx > 1e-4 ? (xy / w - mx * my) / vx : 1, o = my - sc * mx;
  if (sc < 0.8 || sc > 1.25 || Math.abs(o + (sc - 1) * 0.5) > 0.2) { sc = 1; o = 0; } // (shift measured at the figure's middle)
  return k === 'cx' ? { sx: sc, ox: o } : { sy: sc, oy: o };
}

// the tidying: tiny parts (under minArea of the figure) go into the neighbour they share most border with; then
// neighbouring parts given the same name that look alike are joined. Returns [[from, into], …] in order.
export function tidyPlan(target, adj, names, minArea = 0.0015) {
  const P = target.parts, into = new Map(), root = (a) => { while (into.has(a)) a = into.get(a); return a; }, plan = [];
  const nb = (a) => { const m = new Map(); for (const [k, n] of adj) { const [x, y] = k.split(',').map(Number), rx = root(x), ry = root(y);
    if (rx === ry) continue; if (rx === a) m.set(ry, (m.get(ry) || 0) + n); else if (ry === a) m.set(rx, (m.get(rx) || 0) + n); } return m; };
  for (const id of Object.keys(P).map(Number).sort((a, b) => P[a].n - P[b].n)) {
    if (P[id].area >= minArea || into.has(id)) continue;
    let best = 0, bn = 0; for (const [o, n] of nb(id)) if (n > bn) { bn = n; best = o; }
    if (best) { into.set(id, best); plan.push([id, best]); }
  }
  const look = (a, b) => Math.hypot((P[a].L - P[b].L) * 0.4, P[a].a - P[b].a, P[a].b - P[b].b) < 14;
  for (const [k, n] of [...adj].sort((a, b) => b[1] - a[1])) { const [x, y] = k.split(',').map(Number), a = root(x), b = root(y);
    if (a === b || n < 3) continue; const na = names[a], nb2 = names[b];
    if (na && nb2 && na.toLowerCase() === nb2.toLowerCase() && look(a, b)) { const [s, l] = P[a].n < P[b].n ? [a, b] : [b, a]; into.set(s, l); plan.push([s, l]); } }
  return plan;
}
