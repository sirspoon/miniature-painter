// v6.0: Find parts on a painted photo: a found part that holds clearly different paint colours (a black helmet, the
// face and a brown glove found as one) is split along the colours. Only where two colours meet at a sharp edge: the
// highlights and shading within one paint change gradually, so they don't split. A photo of an unpainted model (its
// parts all much the same colour, whatever the light's cast) is left as it is.
// Pure functions (no DOM), so they can be tested on their own.
import { rgbToLab } from './render.js';

// how much the parts’ colours differ (Lab a/b, area-weighted spread about the median): the owner’s unpainted models
// 3.9, 5.5 and 11.2 (on a coloured mat), painted 12.9–23
export function paintSpread(lab, parts) {
  const S = new Map();
  for (let i = 0; i < parts.length; i += 2) { const id = parts[i]; if (!id) continue; let s = S.get(id); if (!s) S.set(id, s = [0, 0, 0]); s[0]++; s[1] += lab[i * 3 + 1]; s[2] += lab[i * 3 + 2]; }
  const ps = [...S.values()].map(([n, a, b]) => [n, a / n, b / n]), tot = ps.reduce((s, p) => s + p[0], 0); if (!tot) return 0;
  const med = (k) => { const v = ps.map(p => [p[k], p[0]]).sort((x, y) => x[0] - y[0]); let c = 0; for (const [x, n] of v) { c += n; if (c >= tot / 2) return x; } return 0; };
  const ma = med(1), mb = med(2);
  return Math.sqrt(ps.reduce((s, [n, a, b]) => s + n * ((a - ma) ** 2 + (b - mb) ** 2), 0) / tot);
}
// Lab of each pixel (3 per pixel), smoothed a little (3×3) so photo grain doesn't count
export function labOf(img) {
  const { data: D, width: w, height: h } = img, raw = new Float32Array(w * h * 3), out = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) { const [L, a, b] = rgbToLab(D[i * 4], D[i * 4 + 1], D[i * 4 + 2]); raw[i * 3] = L; raw[i * 3 + 1] = a; raw[i * 3 + 2] = b; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let L = 0, a = 0, b = 0, n = 0;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) { const j = (yy * w + xx) * 3; L += raw[j]; a += raw[j + 1]; b += raw[j + 2]; n++; }
    const i = (y * w + x) * 3; out[i] = L / n; out[i + 1] = a / n; out[i + 2] = b / n; }
  return out;
}
// two colours (features [L/2, a, b]) that are different paints, not one paint lit differently: other hues (both
// clearly coloured), or a dark neutral (black, dark grey) beside a colour. A highlight keeps its paint's hue and is
// lighter, so neither fits it; nor does the shading of an unpainted model (one hue, its light's cast).
export function unlikePaints(c0, c1, o = T) {
  const ch = (c) => Math.hypot(c[1], c[2]), hue = (c) => Math.atan2(c[2], c[1]) * 180 / Math.PI;
  const [p, q] = ch(c0) <= ch(c1) ? [c0, c1] : [c1, c0], cp = ch(p), cq = ch(q); // p: the less coloured
  let dh = Math.abs(hue(p) - hue(q)) % 360; if (dh > 180) dh = 360 - dh;
  if (cp >= o.chroma && dh >= o.hue) return true;
  return cq >= o.chroma + 2 && cp <= o.neutral * cq && (q[0] - p[0]) * 2 >= o.darker;
}
const T = { spread: 12, chroma: 12, hue: 30, neutral: 0.45, darker: 8, minFig: 0.004, gap: 16, between: 0.3, betweenMax: 0.3, piece: 0.1, depth: 3 };
// parts (Uint8Array of ids 1…n, changed in place); returns { n, split: [[id, pieces], …], spread }
export function splitByColour(img, parts, n, opt = {}) {
  const o = { ...T, ...opt }, { width: w, height: h } = img, lab = opt.lab || labOf(img);
  const spread = paintSpread(lab, parts), res = { n, split: [], spread };
  if (spread < o.spread && !o.force) return res;
  let fig = 0; const byId = new Map();
  for (let i = 0; i < parts.length; i++) { const id = parts[i]; if (!id) continue; fig++; let a = byId.get(id); if (!a) byId.set(id, a = []); a.push(i); }
  const minPx = Math.max(300, Math.round(fig * o.minFig));
  const f = (i) => [lab[i * 3] * 0.5, lab[i * 3 + 1], lab[i * 3 + 2]]; // (lightness counts half: shading)
  // one region (pixel indices) → the regions it splits into (or [itself])
  const split2 = (idx, depth) => {
    if (depth <= 0 || idx.length < 2 * minPx) return [idx];
    // two colours: k-means (k = 2) on a sample, started from the two most unlike pixels
    const st = Math.max(1, Math.floor(idx.length / 4000)), smp = []; for (let k = 0; k < idx.length; k += st) smp.push(f(idx[k]));
    const mean = [0, 1, 2].map(k => smp.reduce((s, v) => s + v[k], 0) / smp.length), d2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
    let c0 = smp.reduce((b, v) => d2(v, mean) > d2(b, mean) ? v : b, smp[0]), c1 = smp.reduce((b, v) => d2(v, c0) > d2(b, c0) ? v : b, smp[0]);
    for (let it = 0; it < 10; it++) { const s0 = [0, 0, 0, 0], s1 = [0, 0, 0, 0];
      for (const v of smp) { const s = d2(v, c0) <= d2(v, c1) ? s0 : s1; s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; s[3]++; }
      if (!s0[3] || !s1[3]) return [idx]; c0 = [s0[0] / s0[3], s0[1] / s0[3], s0[2] / s0[3]]; c1 = [s1[0] / s1[3], s1[1] / s1[3], s1[2] / s1[3]]; }
    const gap = Math.sqrt(d2(c0, c1)); if (gap < o.gap) return [idx];
    if (!unlikePaints(c0, c1, o)) return [idx];
    // a gradient (shading) has many pixels in between the two colours; two paints have few
    let mid = 0; for (const v of smp) { const a = Math.sqrt(d2(v, c0)), b = Math.sqrt(d2(v, c1)); if (Math.abs(a - b) < o.between * gap) mid++; }
    if (mid / smp.length > o.betweenMax) return [idx];
    // the connected areas of each colour; big ones become regions, small ones join the region next to them
    const cls = new Uint8Array(idx.length), pos = new Map(); idx.forEach((i, k) => { pos.set(i, k); const v = f(i); cls[k] = d2(v, c0) <= d2(v, c1) ? 0 : 1; });
    const comp = new Int32Array(idx.length).fill(-1), comps = [];
    for (let s = 0; s < idx.length; s++) { if (comp[s] >= 0) continue; const c = comps.length, list = [s]; comp[s] = c;
      for (let q = 0; q < list.length; q++) { const i = idx[list[q]], x = i % w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) { const k = j >= 0 ? pos.get(j) : undefined; if (k !== undefined && comp[k] < 0 && cls[k] === cls[s]) { comp[k] = c; list.push(k); } } }
      comps.push(list); }
    const big = comps.map((l, c) => l.length >= Math.max(minPx, idx.length * o.piece) ? c : -1).filter(c => c >= 0);
    if (big.length < 2 || new Set(big.map(c => cls[comps[c][0]])).size < 2) return [idx];
    const owner = new Int32Array(idx.length).fill(-1), qu = []; big.forEach((c, r) => { for (const k of comps[c]) { owner[k] = r; qu.push(k); } });
    for (let q = 0; q < qu.length; q++) { const k = qu[q], i = idx[k], x = i % w; // (small areas: to the big one they touch, breadth first)
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) { const kk = j >= 0 ? pos.get(j) : undefined; if (kk !== undefined && owner[kk] < 0) { owner[kk] = owner[k]; qu.push(kk); } } }
    const out = big.map(() => []); idx.forEach((i, k) => out[Math.max(0, owner[k])].push(i));
    return out.flatMap(r => split2(r, depth - 1));
  };
  for (const [id, idx] of byId) {
    if (idx.length < 2 * minPx) continue;
    const regs = split2(idx, o.depth); if (regs.length < 2) continue;
    regs.sort((a, b) => b.length - a.length); // (the biggest keeps the id)
    let k = 0; for (const r of regs.slice(1)) { if (res.n >= 254) break; res.n++; k++; for (const i of r) parts[i] = res.n; }
    if (k) res.split.push([id, k + 1]);
  }
  return res;
}
