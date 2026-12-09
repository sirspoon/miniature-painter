import { flameCover } from './edgefx.js';
// Colour maths and the "paint" renderer.
// The photo's own lightness is used as the shading: a part keeps its shadows and highlights while taking the paint's colour.

const Xn = 0.95047, Zn = 1.08883;
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const LIN = new Float32Array(256).map((_, i) => toLin(i / 255));
const OUT = new Uint8ClampedArray(4096);
for (let i = 0; i < 4096; i++) { const c = i / 4095; OUT[i] = Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)); }
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function hexToRgb(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToLab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / Xn);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / Zn);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const hexToLab = (h) => rgbToLab(...hexToRgb(h));

// Lab -> sRGB, written into out[o..o+2]
function labTo(out, o, L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const fx3 = fx * fx * fx, fy3 = fy * fy * fy, fz3 = fz * fz * fz;
  const X = Xn * (fx3 > 0.008856 ? fx3 : (fx - 16 / 116) / 7.787);
  const Y = (fy3 > 0.008856 ? fy3 : (fy - 16 / 116) / 7.787);
  const Z = Zn * (fz3 > 0.008856 ? fz3 : (fz - 16 / 116) / 7.787);
  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  let g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  let bb = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
  r = r < 0 ? 0 : r > 1 ? 1 : r; g = g < 0 ? 0 : g > 1 ? 1 : g; bb = bb < 0 ? 0 : bb > 1 ? 1 : bb;
  out[o] = OUT[(r * 4095) | 0]; out[o + 1] = OUT[(g * 4095) | 0]; out[o + 2] = OUT[(bb * 4095) | 0];
}

// Lab <-> linear RGB (0..1), for the wash, which works like a coloured filter (v6.7)
function labLin(o, L, a, b) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const fx3 = fx * fx * fx, fy3 = fy * fy * fy, fz3 = fz * fz * fz;
  const X = Xn * (fx3 > 0.008856 ? fx3 : (fx - 16 / 116) / 7.787);
  const Y = (fy3 > 0.008856 ? fy3 : (fy - 16 / 116) / 7.787);
  const Z = Zn * (fz3 > 0.008856 ? fz3 : (fz - 16 / 116) / 7.787);
  const r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z, g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z, bb = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
  o[0] = r < 0 ? 0 : r > 1 ? 1 : r; o[1] = g < 0 ? 0 : g > 1 ? 1 : g; o[2] = bb < 0 ? 0 : bb > 1 ? 1 : bb;
}
function linLab(o, R, G, B) {
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / Xn), y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / Zn);
  o[0] = 116 * y - 16; o[1] = 500 * (x - y); o[2] = 200 * (y - z);
}

// Separable box blur
function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0; const row = y * w;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / (2 * r + 1);
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return dst;
}

// Per-photo data used by every render: lightness and local detail (recesses < 0 < raised edges).
export function prepare(img) {
  const { width: w, height: h, data } = img;
  const L = new Float32Array(w * h);
  for (let i = 0, p = 0; i < L.length; i++, p += 4) {
    const Y = 0.2126 * LIN[data[p]] + 0.7152 * LIN[data[p + 1]] + 0.0722 * LIN[data[p + 2]];
    L[i] = 116 * f(Y) - 16;
  }
  return prepFromL(L, w, h);
}
// D: local detail at a fine scale (raised edges > 0, creases < 0); W (v5.3): where a wash pools, the creases plus the
// broader dips round them (a coarser scale at 60%), always ≤ 0
function prepFromL(L, w, h) {
  const r = Math.max(2, Math.round(Math.max(w, h) / 160));
  const B = boxBlur(L, w, h, r), B3 = boxBlur(L, w, h, r * 3);
  const D = new Float32Array(w * h), W = new Float32Array(w * h);
  for (let i = 0; i < D.length; i++) { D[i] = L[i] - B[i]; W[i] = Math.min(0, Math.min(0, D[i]) + 0.6 * Math.min(0, L[i] - B3[i]) + 2); } // (+2: photo grain isn't a crease)
  // v6.7: a wash pools with soft edges, not in speckles: half of it follows the creases, half a blurred copy of them
  const Wb = boxBlur(W, w, h, r);
  for (let i = 0; i < W.length; i++) W[i] = 0.5 * W[i] + 0.5 * Wb[i];
  return { w, h, L, D, W, B };
}

// Reference lightness for each role: the paint's colour lands on this tone; darker = shade, lighter = highlight.
export function roleRefs(prep, labels, areaRole, nRoles) {
  const hist = Array.from({ length: nRoles }, () => new Uint32Array(101));
  const { L } = prep;
  for (let i = 0; i < labels.length; i++) {
    const a = labels[i]; if (!a) continue;
    const r = areaRole[a]; if (r < 0) continue;
    hist[r][Math.max(0, Math.min(100, L[i] | 0))]++;
  }
  const pct = (hh, f, dflt) => { let n = 0; for (const v of hh) n += v; if (!n) return dflt;
    let c = 0; for (let k = 0; k < hh.length; k++) { c += hh[k]; if (c >= n * f) return k; } return dflt; };
  const refs = hist.map(hh => Math.max(15, pct(hh, 0.6, 60)));
  // v6.7: each colour's darker tones (its 10% darkest pixels: how much shadow the photo gives it) and how deep its
  // recesses are (its 10% deepest wash pooling), so Shading and Wash act on every part, not only on contrasty photos
  const wh = Array.from({ length: nRoles }, () => new Uint32Array(81)), W = prep.W;
  for (let i = 0; i < labels.length; i++) {
    const a = labels[i]; if (!a) continue;
    const r = areaRole[a]; if (r < 0) continue;
    wh[r][Math.min(80, (-W[i]) | 0)]++;
  }
  refs.lo = hist.map((hh, r) => pct(hh, 0.1, refs[r] * 0.6));
  // v6.8: each colour's lightness ranking (cdf[k] = the share of its pixels darker than k), so Shading can cover a
  // chosen share of the part, darkest first
  refs.cdf = hist.map(hh => { let n = 0; for (const v of hh) n += v; if (!n) return null;
    const c = new Float32Array(102); for (let k = 0; k <= 100; k++) c[k + 1] = c[k] + hh[k] / n; return c; });
  refs.wk = wh.map(hh => pct(hh, 0.9, 12));
  return refs;
}

export function labToHex(L, a, b) {
  const o = [0, 0, 0]; labTo(o, 0, L, a, b);
  return '#' + o.map(v => v.toString(16).padStart(2, '0')).join('');
}
// The colours used when a paint has no shade / wash / highlight colour of its own ("auto"), for showing in the editor.
// (Rendering in auto mode uses the formulas below directly.)
export function autoColours(hex) {
  const [L, a, b] = hexToLab(hex);
  return { shade: labToHex(L * 0.3, a, b), wash: labToHex(L * 0.55, a, b), hi: labToHex(L + (100 - L) * 0.6, a * 0.55, b * 0.55) };
}

// paints[r] = { lab:[L,a,b], wash 0..1, highlight 0..1, metal bool, shade 0..1.5,
//               shadeLab / washLab / hiLab: optional [L,a,b] colours for shadows, recesses and highlights } or null
// Without those colours, shadows darken the base colour, the wash darkens recesses and highlights pale it towards white.
// With them, shadows blend towards the shade colour, recesses towards the wash colour and highlights (and raised
// edges) towards the highlight colour, by the same amounts.
// Edge band (v3.0): the unpainted pixels just outside the paint (up to D px). The photo there often still shows a thin
// line of the part's old colour (the part's outline stops a pixel or two short, and edge pixels are a mix of part and
// background). For each such pixel: the nearest painted pixel s, the part's photo colour F a little inside s, and the
// background colour B a little further out; alpha = how far the pixel is from B towards F. render() then shows
// alpha × paint + (1 − alpha) × B, so the paint reaches the edge and the old colour is gone. Where "further out" is
// another painted part (a gap between parts), the gap is filled with the nearer part's paint.
export function edgeBand(orig, labels, isPainted, w, h, D) {
  const n = labels.length, dist = new Uint8Array(n).fill(255), src = new Int32Array(n), par = new Int32Array(n), al = new Float32Array(n);
  const painted = (i) => isPainted[labels[i]];
  let q = [];
  for (let i = 0; i < n; i++) {
    if (!painted(i)) continue;
    const x = i % w;
    if ((x > 0 && !painted(i - 1)) || (x < w - 1 && !painted(i + 1)) || (i >= w && !painted(i - w)) || (i + w < n && !painted(i + w))) { dist[i] = 0; src[i] = i; q.push(i); }
  }
  const band = [];
  for (let d = 1; d <= D && q.length; d++) {
    const nq = [];
    for (const i of q) {
      const x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx; if (dist[j] !== 255 || painted(j)) continue;
        dist[j] = d; src[j] = src[i]; par[j] = i; nq.push(j); band.push(j);
      }
    }
    q = nq;
  }
  const o = orig.data, m = band.length;
  const idx = new Int32Array(m), from = new Int32Array(m), inner = new Int32Array(m), alpha = new Float32Array(m), bg = new Uint8ClampedArray(m * 3);
  for (let k = 0; k < m; k++) {
    const j = band[k], s = src[j], sx = s % w, sy = (s / w) | 0, jx = j % w, jy = (j / w) | 0;
    let ux = jx - sx, uy = jy - sy; const len = Math.hypot(ux, uy) || 1; ux /= len; uy /= len;
    idx[k] = j; from[k] = s;
    const fx = Math.round(sx - ux * 2), fy = Math.round(sy - uy * 2);
    const f = fx >= 0 && fy >= 0 && fx < w && fy < h && labels[fy * w + fx] === labels[s] ? fy * w + fx : s; inner[k] = f;
    // the background: the average of two pixels a little further out than the band
    let nb = 0, B = [0, 0, 0], gap = false;
    for (const t of [D + 3, D + 6]) {
      const bx = Math.round(sx + ux * t), by = Math.round(sy + uy * t);
      if (bx < 0 || by < 0 || bx >= w || by >= h) continue;
      const b = by * w + bx; if (painted(b)) { gap = true; break; }
      B[0] += o[b * 4]; B[1] += o[b * 4 + 1]; B[2] += o[b * 4 + 2]; nb++;
    }
    let a, np = 0;
    if (jx > 0 && painted(j - 1)) np++; if (jx < w - 1 && painted(j + 1)) np++; if (j >= w && painted(j - w)) np++; if (j + w < n && painted(j + w)) np++;
    if (gap || np >= 2) a = 1; // a gap between two painted parts, or a notch in the paint's edge
    else if (!nb) a = 0;
    else {
      B = B.map(v => v / nb);
      bg[k * 3] = B[0]; bg[k * 3 + 1] = B[1]; bg[k * 3 + 2] = B[2];
      // how unlike the background the pixel is (Lab distance): not background = part of the model (its edge, or a
      // rim of light along it), so it takes the paint; fading in between
      const Pl = rgbToLab(o[j * 4], o[j * 4 + 1], o[j * 4 + 2]), Bl = rgbToLab(B[0] | 0, B[1] | 0, B[2] | 0);
      const dE = Math.hypot(Pl[0] - Bl[0], Pl[1] - Bl[1], Pl[2] - Bl[2]);
      a = Math.max(0, Math.min(1, (dE - 6) / 14));
    }
    // never more than the pixel it was reached from (so no specks of paint out in the background)
    const pa = dist[par[j]] === 0 ? 1 : al[par[j]];
    al[j] = alpha[k] = Math.min(a, pa);
  }
  return { idx, from, inner, alpha, bg, n: m };
}

// Surface warp for patterns (v3.3): a guess at how each painted area curves away from the viewer, from its outline
// alone ("inflation"). Each pixel's distance D to the area's edge and distance Dr to its middle line (ridge) give a
// local radius R = D + Dr; treating the cross-section as a circle of that radius, the surface there is tilted by
// sin θ = Dr / R, and the distance along the surface from the middle line is R·asin(sin θ) instead of the R·sin θ seen
// in the photo. A pattern drawn at (x, y) + outward × R·(asin − sin) therefore bunches up towards the edges, as it would
// on a sleeve or a leg. Returns that offset per pixel (dx, dy). The areas are the parts where there are parts (a
// leg and the base it stands on are separate shapes even in one colour), otherwise the colours' areas.
// Folds (v3.4): the photo's light and dark as well. Within each area, lighter than its average usually means raised
// (a fold catching the light) and darker means sunk, so the pattern is also shifted by that difference (fx, fy), as a
// pattern is "displaced" onto a photo of cloth: it ripples across the folds. Scaled by the area's own contrast.
// AI 3D (v3.9, depth = {w, h, data: Uint16Array, 65535 = nearest} from depth-worker.js): instead of the outline,
// the depth map's slopes say how steeply the surface turns away. Moving one pixel in direction d across the photo
// covers sqrt(1 + (g·d)²) pixels of surface (g = depth slope); the extra length, summed outwards from the parts that
// face the viewer (slope near 0, or each area's nearest pixel), is how far the pattern is pushed (the same as the
// outline's R·(asin − sin) on a round sleeve, but following the real shape: flat plates stay flat, tilted ones are
// foreshortened). Slopes are scaled so the figure's steeper ones (85th percentile) are about 68° (the model softens
// the steep sides of limbs; at 40° the effect was barely visible, at 76° it swirled).
function depthOffsets(labels, w, h, depth, dx, dy) {
  const n = w * h, { w: dw, h: dh, data: D16 } = depth, z = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // depth at photo size (bilinear)
    const fx = (x + 0.5) * dw / w - 0.5, fy = (y + 0.5) * dh / h - 0.5;
    const x0 = Math.max(0, Math.min(dw - 2, Math.floor(fx))), y0 = Math.max(0, Math.min(dh - 2, Math.floor(fy)));
    const ax = Math.min(1, Math.max(0, fx - x0)), ay = Math.min(1, Math.max(0, fy - y0)), i = y0 * dw + x0;
    z[y * w + x] = ((D16[i] * (1 - ax) + D16[i + 1] * ax) * (1 - ay) + (D16[i + dw] * (1 - ax) + D16[i + dw + 1] * ax) * ay) / 65535; }
  // smoothed within the painted areas (the model's output has a fine speckle; the background mustn't bleed in)
  const rz = Math.max(2, Math.round(Math.max(w, h) / 220)), mk = new Float32Array(n), zm = new Float32Array(n);
  for (let i = 0; i < n; i++) if (labels[i]) { mk[i] = 1; zm[i] = z[i]; }
  const bz = boxBlur(zm, w, h, rz), bk = boxBlur(mk, w, h, rz);
  for (let i = 0; i < n; i++) z[i] = bk[i] > 0.01 ? bz[i] / bk[i] : 0;
  // slopes, within one area only (one-sided at its edges)
  const gx = new Float32Array(n), gy = new Float32Array(n), mags = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, a = labels[i]; if (!a) continue;
    const l = x > 0 && labels[i - 1] === a, r = x < w - 1 && labels[i + 1] === a, u = y > 0 && labels[i - w] === a, d = y < h - 1 && labels[i + w] === a;
    gx[i] = l && r ? (z[i + 1] - z[i - 1]) / 2 : r ? z[i + 1] - z[i] : l ? z[i] - z[i - 1] : 0;
    gy[i] = u && d ? (z[i + w] - z[i - w]) / 2 : d ? z[i + w] - z[i] : u ? z[i] - z[i - w] : 0;
    if (l && r && u && d && (i & 7) === 0) mags.push(Math.hypot(gx[i], gy[i])); }
  if (mags.length < 50) return false;
  mags.sort((p, q) => p - q);
  const sc = (globalThis.MP_DSLOPE || 2.5) / Math.max(1e-6, mags[Math.floor(mags.length * 0.85)]); // (MP_DSLOPE: for tests)
  for (let i = 0; i < n; i++) { let a = gx[i] * sc, b = gy[i] * sc; const m = Math.hypot(a, b); if (m > 3) { a *= 3 / m; b *= 3 / m; } gx[i] = a; gy[i] = b; }
  // the extra surface length E from the seeds: a weighted chamfer distance (8 directions, a few sweeps)
  const E = new Float32Array(n).fill(1e9), nearest = new Map();
  for (let i = 0; i < n; i++) { const a = labels[i]; if (!a) { E[i] = 0; continue; }
    if (Math.hypot(gx[i], gy[i]) < 0.2) E[i] = 0;
    const b = nearest.get(a); if (b == null || z[i] > z[b]) nearest.set(a, i); }
  for (const i of nearest.values()) E[i] = 0;
  const S2 = Math.SQRT1_2;
  const step = (i, j, ux, uy, len) => { // from j to i, direction (ux, uy) (unit), length len
    if (labels[j] !== labels[i]) return;
    const sl = ((gx[i] + gx[j]) * ux + (gy[i] + gy[j]) * uy) / 2, c = E[j] + len * (Math.sqrt(1 + sl * sl) - 1);
    if (c < E[i]) E[i] = c; };
  for (let it = 0; it < 3; it++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!labels[i]) continue;
      if (x > 0) step(i, i - 1, 1, 0, 1); if (y > 0) step(i, i - w, 0, 1, 1);
      if (x > 0 && y > 0) step(i, i - w - 1, S2, S2, Math.SQRT2); if (x < w - 1 && y > 0) step(i, i - w + 1, -S2, S2, Math.SQRT2); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!labels[i]) continue;
      if (x < w - 1) step(i, i + 1, -1, 0, 1); if (y < h - 1) step(i, i + w, 0, -1, 1);
      if (x < w - 1 && y < h - 1) step(i, i + w + 1, -S2, -S2, Math.SQRT2); if (x > 0 && y < h - 1) step(i, i + w - 1, S2, -S2, Math.SQRT2); }
  }
  // pushed by E, away from the seeds (along E's own slope)
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, a = labels[i]; if (!a || E[i] >= 1e8) continue;
    const ex = (labels[i + 1] === a ? E[i + 1] : E[i]) - (labels[i - 1] === a ? E[i - 1] : E[i]), ey = (labels[i + w] === a ? E[i + w] : E[i]) - (labels[i - w] === a ? E[i - w] : E[i]);
    const m = Math.hypot(ex, ey); if (m < 1e-6) continue;
    dx[i] = ex / m * E[i]; dy[i] = ey / m * E[i]; }
  return true;
}
export function surfaceWarp(labels, parts, w, h, L, depth = null) {
  const n = labels.length, INF = 1e9, S2 = Math.SQRT2;
  const chamfer = (Dm, same) => { // two-pass distance (within each colour's area)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (Dm[i] === 0) continue; let d = Dm[i];
      if (x > 0 && same(i, i - 1)) d = Math.min(d, Dm[i - 1] + 1); if (y > 0 && same(i, i - w)) d = Math.min(d, Dm[i - w] + 1);
      if (x > 0 && y > 0 && same(i, i - w - 1)) d = Math.min(d, Dm[i - w - 1] + S2); if (x < w - 1 && y > 0 && same(i, i - w + 1)) d = Math.min(d, Dm[i - w + 1] + S2);
      Dm[i] = d; }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (Dm[i] === 0) continue; let d = Dm[i];
      if (x < w - 1 && same(i, i + 1)) d = Math.min(d, Dm[i + 1] + 1); if (y < h - 1 && same(i, i + w)) d = Math.min(d, Dm[i + w] + 1);
      if (x < w - 1 && y < h - 1 && same(i, i + w + 1)) d = Math.min(d, Dm[i + w + 1] + S2); if (x > 0 && y < h - 1 && same(i, i + w - 1)) d = Math.min(d, Dm[i + w - 1] + S2);
      Dm[i] = d; }
  };
  const reg = new Int32Array(n);
  for (let i = 0; i < n; i++) reg[i] = !labels[i] ? 0 : parts && parts[i] ? parts[i] : 1000 + labels[i];
  labels = reg;
  const dx = new Float32Array(n), dy = new Float32Array(n);
  if (!depth || !depthOffsets(labels, w, h, depth, dx, dy)) { // (the outline's guess, if there's no depth map)
  const same = (i, j) => labels[i] === labels[j];
  // distance to the edge of the area (0 on pixels next to another colour, and outside every area)
  const D = new Float32Array(n).fill(INF);
  for (let i = 0; i < n; i++) { const a = labels[i], x = i % w;
    if (!a || (x > 0 && labels[i - 1] !== a) || (x < w - 1 && labels[i + 1] !== a) || (i >= w && labels[i - w] !== a) || (i + w < n && labels[i + w] !== a)) D[i] = a ? 0.5 : 0; }
  chamfer(D, same);
  const Db = boxBlur(D, w, h, 2);
  // the middle line: pixels at least as far from the edge as their neighbours
  const Dr = new Float32Array(n).fill(INF);
  for (let i = 0; i < n; i++) { const a = labels[i], x = i % w; if (!a) { Dr[i] = 0; continue; }
    const v = Db[i]; let top = D[i] > 1.5;
    if (top) for (const j of [i - 1, i + 1, i - w, i + w]) { if (j < 0 || j >= n || (j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue; if (labels[j] === a && Db[j] > v + 0.01) { top = false; break; } }
    if (top) Dr[i] = 0; }
  chamfer(Dr, same);
  for (let i = 0; i < n; i++) {
    if (!labels[i] || Dr[i] >= INF / 2) continue;
    const x = i % w, y = (i - x) / w;
    const gx = (Db[x < w - 1 ? i + 1 : i] - Db[x > 0 ? i - 1 : i]) / 2, gy = (Db[y < h - 1 ? i + w : i] - Db[y > 0 ? i - w : i]) / 2, g = Math.hypot(gx, gy);
    if (g < 1e-3) continue;
    const R = D[i] + Dr[i], m = Math.min(0.999, Dr[i] / R), k = R * (Math.asin(m) - m) / g; // outward = −∇D
    dx[i] = -gx * k; dy[i] = -gy * k;
  }
  }
  // smoothed within the painted areas (the middle lines are ragged, which would make the pattern jump)
  const r = Math.max(2, Math.round(Math.max(w, h) / 200)), mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = labels[i] ? 1 : 0;
  const bm = boxBlur(mask, w, h, r), bx = boxBlur(dx, w, h, r), by = boxBlur(dy, w, h, r);
  for (let i = 0; i < n; i++) { const k = bm[i] > 0.01 ? 1 / bm[i] : 0; bx[i] *= k; by[i] *= k; }
  const fx = new Float32Array(n), fy = new Float32Array(n);
  if (L) {
    const Lb = boxBlur(L, w, h, Math.max(2, Math.round(Math.max(w, h) / 160)));
    const sum = new Map(); // per area: count, sum, sum of squares
    for (let i = 0; i < n; i++) { const a = labels[i]; if (!a) continue; let t = sum.get(a); if (!t) sum.set(a, t = [0, 0, 0]); t[0]++; t[1] += Lb[i]; t[2] += Lb[i] * Lb[i]; }
    const A = Math.max(w, h) / 250;
    for (let i = 0; i < n; i++) { const a = labels[i]; if (!a) continue; const t = sum.get(a), mu = t[1] / t[0], sd = Math.sqrt(Math.max(1, t[2] / t[0] - mu * mu));
      const f = Math.max(-2.5, Math.min(2.5, (Lb[i] - mu) / sd)) * A; fx[i] = f * 0.6; fy[i] = f * 0.8; }
  }
  return { dx: bx, dy: by, fx, fy, reg: labels };
}

// A pixel's colour for a paint that may have a pattern: the diamond lattice is worked out at the pixel's position
// shifted by the surface warp (looked up at pixel wi), and where two diamonds meet the two colours blend over a pixel.
const T1 = [0, 0, 0], T2 = [0, 0, 0];
function shadeAt(out, p, pt, ref, l0, d, i, wi, w, warp) {
  const P = pt.pat;
  if (!P) { paintPx(out, p, pt, ref, l0, d); return; }
  let X = i % w, Y = (i - X) / w;
  if (warp) { X += warp.dx[wi] * P.curve + warp.fx[wi] * P.folds; Y += warp.dy[wi] * P.curve + warp.fy[wi] * P.folds; }
  if (P.kind === 'blend') { blendAt(out, p, pt, ref, l0, d, P, X, Y, wi, warp); return; }
  const u = (X * P.c + Y * P.s) / P.size + P.ox, v = (-X * P.s + Y * P.c) / (P.size * P.asp) + P.oy;
  // which colour (0 = the paint, 1 = the second colour) and how many pixels to the nearest edge between them
  let par, e;
  if (P.kind === 'diamond') { // a checkerboard turned 45°
    const a = u + v, b = u - v, fa = Math.floor(a), fb = Math.floor(b), ea = a - fa, eb = b - fb;
    par = (fa + fb) & 1; e = Math.min(ea, 1 - ea, eb, 1 - eb) / P.g;
  } else if (P.kind === 'checks') {
    const fu = Math.floor(u), fv = Math.floor(v), eu = u - fu, ev = v - fv;
    par = (fu + fv) & 1; e = Math.min(Math.min(eu, 1 - eu) * P.size, Math.min(ev, 1 - ev) * P.size * P.asp);
  } else if (P.kind === 'stripes') { // the second colour takes `ratio` of each stripe pair
    const eu = u - Math.floor(u);
    par = eu < P.ratio ? 1 : 0; e = Math.min(eu, Math.abs(eu - P.ratio), 1 - eu) * P.size;
  } else { // scales: rows of circles, each row half a circle lower and half a step along, the lower rows on top;
    // the second colour is a rim round each scale's lower edge (`ratio` = its width)
    const rv = v * 2, r0 = Math.floor(rv); let best = null;
    for (let r = r0 + 1; r >= r0 - 1; r--) {
      const cx = Math.floor(u - (r & 1) * 0.5) + 0.5 + (r & 1) * 0.5, cy = r * 0.5, dd = Math.hypot(u - cx, (v - cy));
      if (dd < 0.5 && v >= cy - 0.5) { best = 0.5 - dd; break; }
    }
    if (best === null) best = 0;
    const rim = P.ratio * 0.5;
    par = best < rim ? 1 : 0; e = Math.abs(best - rim) * P.size;
  }
  // how much of the second colour (soft across the edge; v3.8: times its opacity, P.op, so the paint shows through)
  const t = Math.min(1, 0.5 + e), k = (par ? t : 1 - t) * P.op;
  const X0 = i % w, Y0 = (i - X0) / w; // (v8.6: each of the two colours may fade into another; measured on the photo, unwarped)
  if (k <= 0) { fadePx(out, p, pt, ref, l0, d, X0, Y0, wi, warp); return; }
  if (k >= 1) { fadePx(out, p, P.pt2, ref, l0, d, X0, Y0, wi, warp); return; }
  fadePx(T1, 0, pt, ref, l0, d, X0, Y0, wi, warp); fadePx(T2, 0, P.pt2, ref, l0, d, X0, Y0, wi, warp);
  out[p] = T1[0] + (T2[0] - T1[0]) * k; out[p + 1] = T1[1] + (T2[1] - T1[1]) * k; out[p + 2] = T1[2] + (T2[2] - T1[2]) * k;
}
// v8.6 (issue #3): a pattern's colour that fades into another colour (pt.fade: { pt2, c, s, from, to, bx, ... } as a
// linear blend across each part)
const T3 = [0, 0, 0], T4 = [0, 0, 0];
function fadePx(out, p, pt, ref, l0, d, X, Y, wi, warp) {
  const F = pt.fade; if (!F) { paintPx(out, p, pt, ref, l0, d); return; }
  const k = blendK(F, X, Y, wi, warp);
  if (k <= 0) { paintPx(out, p, pt, ref, l0, d); return; }
  if (k >= 1) { paintPx(out, p, F.pt2, ref, l0, d); return; }
  paintPx(T3, 0, pt, ref, l0, d); paintPx(T4, 0, F.pt2, ref, l0, d);
  out[p] = T3[0] + (T4[0] - T3[0]) * k; out[p + 1] = T3[1] + (T4[1] - T3[1]) * k; out[p + 2] = T3[2] + (T4[2] - T3[2]) * k;
}

// A transition (v4.7): the paint blends into the second colour across each part (or across all of the colour, P.whole),
// linear (along the angle, from the box's first corner to its last) or radial (out from the centre, P.cx/P.cy of the
// box, reaching the box's edge at 1). P.from / P.to: where on that 0…1 scale the blend starts and ends (to < from
// reverses it); smoothed at both ends.
function blendK(P, X, Y, wi, warp) { // how far into the second colour (0…1), or −1 where there's no box
  const B = P.whole ? P.bx.l : P.bx.r; if (!B) return -1; const o = (P.whole ? P.ri : warp ? warp.reg[wi] : 0) * 4;
  const x0 = B[o], y0 = B[o + 1], x1 = B[o + 2], y1 = B[o + 3];
  if (!(x1 >= x0)) return -1;
  let t;
  if (P.lin) { const ax = P.c >= 0 ? x0 : x1, bx = P.c >= 0 ? x1 : x0, ay = P.s >= 0 ? y0 : y1, by = P.s >= 0 ? y1 : y0;
    const a = ax * P.c + ay * P.s, b = bx * P.c + by * P.s; t = (X * P.c + Y * P.s - a) / (b - a || 1); }
  else { const hw = Math.max(1, (x1 - x0) / 2), hh = Math.max(1, (y1 - y0) / 2);
    t = Math.hypot((X - (x0 + P.cx * (x1 - x0))) / hw, (Y - (y0 + P.cy * (y1 - y0))) / hh); }
  let k = (t - P.from) / ((P.to - P.from) || 1e-3); k = k < 0 ? 0 : k > 1 ? 1 : k; return k * k * (3 - 2 * k) * P.op;
}
function blendAt(out, p, pt, ref, l0, d, P, X, Y, wi, warp) {
  const k = blendK(P, X, Y, wi, warp);
  if (k < 0) { paintPx(out, p, pt, ref, l0, d); return; }
  if (k <= 0) { paintPx(out, p, pt, ref, l0, d); return; }
  if (k >= 1) { paintPx(out, p, P.pt2, ref, l0, d); return; }
  paintPx(T1, 0, pt, ref, l0, d); paintPx(T2, 0, P.pt2, ref, l0, d);
  out[p] = T1[0] + (T2[0] - T1[0]) * k; out[p + 1] = T1[1] + (T2[1] - T1[1]) * k; out[p + 2] = T1[2] + (T2[2] - T1[2]) * k;
}
// the box round each value of A (x0, y0, x1, y1 at value × 4; x0 > x1 where there's none), for transitions
export function valueBoxes(A, w, h, nv) {
  const B = new Float32Array(nv * 4); for (let k = 0; k < nv; k++) { B[k * 4] = B[k * 4 + 1] = 1e9; B[k * 4 + 2] = B[k * 4 + 3] = -1e9; }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const o = A[i] * 4; if (!o || o >= B.length) continue;
    if (x < B[o]) B[o] = x; if (y < B[o + 1]) B[o + 1] = y; if (x > B[o + 2]) B[o + 2] = x; if (y > B[o + 3]) B[o + 3] = y; }
  return B;
}

// Transfers (v3.4): single symbols on a part. Each: { mask (alpha, S×S), cx, cy (pixels), size (pixels), c, s, curve,
// folds, wcIdx (the centre pixel), region (the area it sits on: only those pixels get it), paint, ref }. A pixel's place on the
// symbol is its position shifted by the same surface warp as patterns (relative to the symbol's centre), so the
// symbol bends round the part; it's shaded with the photo like paint.
function drawTransfers(dst, prep, transfers, warp, w, h) {
  const { L: L0, D } = prep;
  for (const t of transfers) {
    if (t.paint) prepPaint(t.paint, t.ref, t.lo, null, t.cdf);
    if (t.edge) { // v6.4: along an edge (edgefx.js): the pixels near it, each covered as much as the flames cover it
      const F = t.field; if (!F) continue;
      for (let k = 0; k < F.idx.length; k++) {
        const al = flameCover(F.d[k], F.s[k], t.H, t.P, t.lean, t.vary, t.half, t.join, t.thick) * t.op; if (al < 0.01) continue;
        const i = F.idx[k]; WV = prep.W[i]; QV = prep.B[i]; paintPx(T1, 0, t.paint, t.ref, Math.min(L0[i], t.ref + 10), D[i]);
        const p = i * 4; dst[p] += (T1[0] - dst[p]) * al; dst[p + 1] += (T1[1] - dst[p + 1]) * al; dst[p + 2] += (T1[2] - dst[p + 2]) * al;
      }
      continue;
    }
    const m = t.mask, S = t.S, wc = t.wcIdx;
    const w0x = warp.dx[wc] * t.curve + warp.fx[wc] * t.folds, w0y = warp.dy[wc] * t.curve + warp.fy[wc] * t.folds;
    const R = t.size * (0.75 + 0.5 * t.curve) + 6 + Math.max(w, h) / 100 * t.folds;
    const x0 = Math.max(0, Math.floor(t.cx - R)), x1 = Math.min(w - 1, Math.ceil(t.cx + R)), y0 = Math.max(0, Math.floor(t.cy - R)), y1 = Math.min(h - 1, Math.ceil(t.cy + R));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * w + x; if (warp.reg[i] !== t.region) continue;
      let X = x - t.cx, Y = y - t.cy;
      X += warp.dx[i] * t.curve + warp.fx[i] * t.folds - w0x; Y += warp.dy[i] * t.curve + warp.fy[i] * t.folds - w0y;
      const u = (X * t.c + Y * t.s) / t.size + 0.5, v = (-X * t.s + Y * t.c) / t.size + 0.5; // 0..1 across the symbol
      if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
      const fx = u * S - 0.5, fy = v * S - 0.5, ix = Math.max(0, Math.min(S - 2, Math.floor(fx))), iy = Math.max(0, Math.min(S - 2, Math.floor(fy))), ax = fx - ix, ay = fy - iy, k = iy * S + ix;
      const al = ((m[k] * (1 - ax) + m[k + 1] * ax) * (1 - ay) + (m[k + S] * (1 - ax) + m[k + S + 1] * ax) * ay) * t.op;
      if (al < 0.01) continue;
      WV = prep.W[i]; QV = prep.B[i]; paintPx(T1, 0, t.paint, t.ref, Math.min(L0[i], t.ref + 10), D[i]);
      const p = i * 4;
      dst[p] += (T1[0] - dst[p]) * al; dst[p + 1] += (T1[1] - dst[p + 1]) * al; dst[p + 2] += (T1[2] - dst[p + 2]) * al;
    }
  }
}

// One painted pixel's colour (photo lightness l0, local detail d; where a wash pools: WV) into out[p..p+2]
let WV = 0, QV = -1;
const LC = [0, 0, 0];
function paintPx(out, p, pt, ref, l0, d) {
  const Lt = pt.lab[0], HL = pt.hiLab;
  let L = Lt, A = pt.lab[1], B = pt.lab[2];
  if (l0 > ref) {
    // v6.6: the lit side follows Edge highlight (the owner: Shading brightened the highlights too); at the usual 35% it's as
    // bright as Shading 100% made it before, and Shading is only the shadows now
    const hl = Math.pow(Math.max(0, pt.highlight ?? 0.35) / 0.35, 0.7) * (pt.metal ? 1.45 : 1);
    const t = ((l0 - ref) / (100.5 - ref)) * hl * (pt.metal ? 1.1 : 0.75) * (1 - 0.4 * (pt.primer || 0));
    if (HL) { const k = Math.min(1, t * 1.3); L = Lt + (HL[0] - Lt) * k; A += (HL[1] - A) * k; B += (HL[2] - B) * k; }
    else L = Lt + (100 - Lt) * t;
  }
  // the shade (v6.8, the owner: "it should be the colour it goes and the amount should control how much area is coloured
  // that colour"): Shading sets how much of the part is shaded (100% = its darker half, 150% = 75%), darkest first, by
  // the photo's broad light and shade (QV: lightly blurred, so it follows the forms, not the grain); the darkest
  // quarter of that share is the shade colour, fading back to the paint at its edge. Before v6.8 every pixel
  // darker than usual was darkened by an amount, so on softly lit photos the slider hardly showed.
  const sh = pt.shade ?? 1;
  if (sh > 0) {
    const c = Math.min(0.95, 0.5 * sh * (pt.metal ? 1.2 : 1));
    const lq = Math.max(0, Math.min(100, QV >= 0 ? 0.35 * l0 + 0.65 * QV : l0));
    let q; const C = pt.cdf;
    if (C) { const k = lq | 0; q = C[k] + (lq - k) * (C[Math.min(101, k + 1)] - C[k]); } else q = 0.6 * lq / ref;
    let wv = (c - q) / (c * 0.75); // (the darkest quarter of the shaded share is all shade colour, then it fades out)
    if (wv > 0) { wv = wv > 1 ? 1 : wv; wv = wv * wv * (3 - 2 * wv); const S = pt.sL;
      L += (S[0] - L) * wv; A += (S[1] - A) * wv; B += (S[2] - B) * wv; }
    // the photo's deepest shadows (darker than this colour's 10% darkest) a little darker still, as light would leave them
    if (l0 < pt.lo) L *= 1 - 0.5 * (1 - l0 / pt.lo) * Math.min(1, sh);
  }
  // the wash (v6.7, like a real one): a thin see-through coat of the wash colour over the whole colour, which pools in
  // the recesses (WV, set per pixel by the caller; measured against this colour's own deepest recesses, pt.wk, so a
  // softly lit part gets pools too). It acts like a coloured filter (it multiplies, so it can't lighten, and shows
  // little on a dark paint, as on a real model), plus a little of the wash's own pigment. Before v6.7 only the
  // creases changed: smooth areas (most of a part) stayed exactly as they were.
  if (pt.wash > 0 && pt.wT) {
    const pool = WV < 0 ? Math.pow(1 - Math.exp(WV / pt.wk), 1.6) : 0, th = pt.wash * (0.3 + 2 * pool); // (^1.6: it collects in the deep recesses; shallow dips get little more than the flat coat)
    labLin(LC, L, A, B);
    const k = 0.2 * (1 - Math.exp(-th)), T = pt.wT, G = pt.wL;
    LC[0] *= Math.exp(T[0] * th); LC[1] *= Math.exp(T[1] * th); LC[2] *= Math.exp(T[2] * th);
    linLab(LC, LC[0], LC[1], LC[2]); // (the pigment's share is mixed by eye, in Lab: in linear light a pale wash would grey a dark paint far too much)
    L = LC[0] + (G[0] - LC[0]) * k; A = LC[1] + (G[1] - LC[1]) * k; B = LC[2] + (G[2] - LC[2]) * k;
  }
  if (d > 0) {
    if (HL) { const k = Math.min(1, d * pt.highlight * 0.09); L += (HL[0] - L) * k; A += (HL[1] - A) * k; B += (HL[2] - B) * k; }
    else L += d * pt.highlight * 2.2;
  }
  if (pt.metal) L += d * 0.8;
  L = L < 0 ? 0 : L > 100 ? 100 : L;
  // Auto highlights: paler towards white (strongly for metal). A chosen highlight colour sets its own chroma.
  let cf = 1;
  if (!HL && L > Lt) cf = 1 - ((L - Lt) / (100.5 - Lt)) * (pt.metal ? 0.85 : 0.55);
  // v8.4 (issue #2, the owner: "a bit too garish… simulate a darker primer coat"): over a grey (0.5) or black (1)
  // primer the paint comes out a little darker and less vivid, most of all in the shadows, and the highlights
  // (above) climb less far
  const pr = pt.primer || 0;
  if (pr) { const dk = Lt > 0 ? Math.max(0, Math.min(1, (Lt - L) / Lt)) : 0; L *= 1 - 0.1 * pr; cf *= (1 - 0.3 * pr) * (1 - 0.5 * pr * dk); }
  labTo(out, p, L, A * cf, B * cf);
}

// v6.7: per-render set-up of a paint: its wash colour (wL: Lab) and the filter it makes (wT: log of its linear RGB), how deep this
// colour's recesses are (wk); v6.8: its lightness ranking (cdf), its 10%-darkest tone (lo) and its shade colour (sL)
function prepPaint(pt, ref, lo, wk, cdf) {
  if (!pt) return;
  // a chosen wash colour filters like real paint, and is what a recess full of it looks like over white (half the
  // filter per unit of thickness: the deepest pools at 100% reach it, smooth areas get a light coat of it); a dark wash
  // on a dark paint goes nearly black. The auto wash (a darker version of the paint) darkens by the same share
  // whatever the paint, as it would if it matched it.
  const WL = pt.washLab || [pt.lab[0] * 0.55, pt.lab[1], pt.lab[2]], G = [0, 0, 0], B0 = [0, 0, 0];
  labLin(G, WL[0], WL[1], WL[2]); labLin(B0, pt.lab[0], pt.lab[1], pt.lab[2]);
  pt.wL = WL; pt.wT = G.map((v, c) => Math.min(0, pt.washLab ? Math.log(Math.max(0.004, v)) / 2 : Math.log(Math.max(0.004, v) / Math.max(0.004, B0[c]))));
  pt.wk = Math.max(4, Math.min(30, wk ?? 12));
  pt.cdf = cdf || null; pt.lo = lo ?? ref * 0.6;
  pt.sL = pt.shadeLab || [pt.lab[0] * (pt.metal ? 0.2 : 0.3), pt.lab[1], pt.lab[2]];
  if (pt.pat && pt.pat.pt2) prepPaint(pt.pat.pt2, ref, lo, wk, cdf);
  if (pt.fade && pt.fade.pt2) prepPaint(pt.fade.pt2, ref, lo, wk, cdf);
}

export function render(out, orig, prep, labels, areaRole, paints, refs, band, warp, transfers) {
  const { L: L0, D, w } = prep, Wm = prep.W;
  for (let r = 0; r < paints.length; r++) prepPaint(paints[r], refs[r], refs.lo && refs.lo[r], refs.wk && refs.wk[r], refs.cdf && refs.cdf[r]);
  const src = orig.data, dst = out.data, n = labels.length, h = n / w;
  const paintOf = (a) => { const r = a ? areaRole[a] : -1; return r >= 0 ? paints[r] : null; };
  const soft = !globalThis.MP_NOSOFT, tmp = [0, 0, 0], acc = [0, 0, 0], seen = [], wt = [];
  dst.set(src);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = labels[i]; if (!a) continue;
    const r = areaRole[a]; if (r < 0) continue;
    const pt = paints[r]; if (!pt) continue;
    // A pixel on the edge of the paint (next to unpainted photo) is often half background, so lighter than the part:
    // it gets no highlight (it would show as a pale rim) and no edge detail.
    const x = i % w, y = (i - x) / w;
    const rim = (x && !labels[i - 1]) || (x < w - 1 && !labels[i + 1]) || (y && !labels[i - w]) || (y < h - 1 && !labels[i + w]);
    const ref = refs[r];
    // Where two painted parts meet (v3.2): the pixel is often a mix of both in the photo (and lighter), so it gets no
    // highlight either (only recess shading), and its colour is a blend of the paints around it (a 3×3 Gaussian of the
    // labels), so the join is a soft painted line instead of a staircase of pixels. Each blended colour keeps this
    // pixel's own shading, so detail isn't blurred.
    let other = false;
    if (soft) for (let dy = -1; dy <= 1 && !other; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const b = labels[yy * w + xx]; if (b !== a && paintOf(b)) { other = true; break; }
    }
    WV = rim ? Wm[i] * 0.3 : Wm[i]; QV = prep.B[i];
    if (!other) { shadeAt(dst, p, pt, ref, rim ? Math.min(L0[i], ref) : L0[i], rim ? Math.min(0, D[i]) * 0.3 : D[i], i, i, w, warp); continue; }
    seen.length = 0; wt.length = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const b = labels[yy * w + xx]; if (!paintOf(b)) continue;
      const g = (dx ? 1 : 2) * (dy ? 1 : 2), k = seen.indexOf(b);
      if (k < 0) { seen.push(b); wt.push(g); } else wt[k] += g;
    }
    let tw = 0; acc[0] = acc[1] = acc[2] = 0;
    const dd = Math.min(0, D[i]);
    for (let k = 0; k < seen.length; k++) {
      const rb = areaRole[seen[k]], rf = refs[rb];
      shadeAt(tmp, 0, paints[rb], rf, Math.min(L0[i], rf), rim ? dd * 0.3 : dd, i, i, w, warp);
      acc[0] += tmp[0] * wt[k]; acc[1] += tmp[1] * wt[k]; acc[2] += tmp[2] * wt[k]; tw += wt[k];
    }
    dst[p] = acc[0] / tw; dst[p + 1] = acc[1] / tw; dst[p + 2] = acc[2] / tw;
  }
  const { idx, from, inner, alpha, bg } = band || {};
  WV = 0; QV = -1;
  if (band) for (let k = 0; k < band.n; k++) {
    const al = alpha[k]; if (al <= 0.02) continue;
    const s = from[k], r = areaRole[labels[s]]; if (r < 0) continue;
    const pt = paints[r]; if (!pt) continue;
    const ref = refs[r];
    shadeAt(tmp, 0, pt, ref, Math.min(L0[inner[k]], ref), 0, idx[k], s, w, warp);
    const p = idx[k] * 4;
    if (al >= 0.98) { dst[p] = tmp[0]; dst[p + 1] = tmp[1]; dst[p + 2] = tmp[2]; continue; }
    dst[p] = tmp[0] * al + bg[k * 3] * (1 - al); dst[p + 1] = tmp[1] * al + bg[k * 3 + 1] * (1 - al); dst[p + 2] = tmp[2] * al + bg[k * 3 + 2] * (1 - al);
  }
  if (transfers && transfers.length && warp) drawTransfers(dst, prep, transfers, warp, w, h);
}

// Remove markings (v5.3): decals, freehand symbols or old paint lines on a part show through any new paint, as the paint
// is shaded with the photo's lightness. For each part in `ids`, pixels much lighter or darker than the part's smooth
// shading are taken as markings and filled with the shading around them, so only the part's broad light and shade
// (and its creases elsewhere) are left. Returns a prep like prepare()'s with those parts smoothed.
export function cleanMarkings(prep, parts, ids, strength = 1) {
  const { w, h } = prep, L = prep.L.slice(), want = new Uint8Array(256); for (const id of ids) want[id] = 1;
  const box = new Int32Array(256 * 4); for (let k = 0; k < 256; k++) { box[k * 4] = box[k * 4 + 1] = 1e9; box[k * 4 + 2] = box[k * 4 + 3] = -1; }
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const id = parts[i]; if (!want[id]) continue; const o = id * 4;
    if (x < box[o]) box[o] = x; if (y < box[o + 1]) box[o + 1] = y; if (x > box[o + 2]) box[o + 2] = x; if (y > box[o + 3]) box[o + 3] = y; }
  for (let id = 1; id < 256; id++) { if (!want[id] || box[id * 4 + 2] < 0) continue;
    const x0 = box[id * 4], y0 = box[id * 4 + 1], bw = box[id * 4 + 2] - x0 + 1, bh = box[id * 4 + 3] - y0 + 1, n = bw * bh;
    const M = new Float32Array(n), V = new Float32Array(n), vals = [];
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = (y0 + y) * w + x0 + x, j = y * bw + x; V[j] = L[i]; if (parts[i] === id) { M[j] = 1; vals.push(L[i]); } }
    if (vals.length < 30) continue;
    // the part's own lightness: the commonest (a marking can cover nearly half the part, so not the median)
    const hist = new Float32Array(101); for (const v of vals) hist[Math.max(0, Math.min(100, Math.round(v)))]++;
    let med = 50, hb = -1; for (let k = 0; k <= 100; k++) { let t = 0; for (let q = -3; q <= 3; q++) t += hist[Math.max(0, Math.min(100, k + q))] || 0; if (t > hb) { hb = t; med = k; } }
    const R = Math.max(3, Math.round(Math.sqrt(vals.length) / 5)); // (the smooth shading: wider than a marking's strokes)
    const mblur = (keep, r) => { const a = new Float32Array(n), b = new Float32Array(n);
      for (let j = 0; j < n; j++) { a[j] = V[j] * keep[j]; b[j] = keep[j]; }
      const A = boxBlur(a, bw, bh, r), B = boxBlur(b, bw, bh, r); return [A, B]; };
    // what's not a marking: near the part's usual lightness to start with, then near its smooth shading (twice)
    let keep = new Float32Array(n); for (let j = 0; j < n; j++) keep[j] = M[j] && Math.abs(V[j] - med) <= 14 ? 1 : 0;
    const thr = Math.max(4, 7 / strength);
    for (let it = 0; it < 3; it++) { const [A, B] = mblur(keep, R), res = [];
      for (let j = 0; j < n; j++) if (keep[j] && B[j] > 0.05) res.push(Math.abs(V[j] - A[j] / B[j]));
      res.sort((a, b) => a - b); const t = Math.max(thr, 2.5 * (res[res.length >> 1] || 1));
      const nk = new Float32Array(n); for (let j = 0; j < n; j++) nk[j] = M[j] && (B[j] < 0.05 || Math.abs(V[j] - A[j] / B[j]) <= t) ? 1 : 0; keep = nk; }
    // the markings, a pixel or two wider (their soft edges), and the shading filled in over them
    const mk = new Float32Array(n); for (let j = 0; j < n; j++) mk[j] = M[j] && !keep[j] ? 1 : 0;
    const grow = boxBlur(mk, bw, bh, Math.max(2, Math.round(Math.max(w, h) / 450)));
    const keep2 = new Float32Array(n); for (let j = 0; j < n; j++) keep2[j] = M[j] && grow[j] < 0.01 ? 1 : 0;
    let [A, B] = mblur(keep2, R); const [A2, B2] = mblur(keep2, R * 3);
    for (let j = 0; j < n; j++) { if (!M[j] || grow[j] < 0.01) continue;
      const f = B[j] > 0.02 ? A[j] / B[j] : B2[j] > 0.02 ? A2[j] / B2[j] : med, k = Math.min(1, grow[j] * 3);
      const i = (y0 + ((j / bw) | 0)) * w + x0 + j % bw; L[i] = L[i] + (f - L[i]) * k; }
  }
  return prepFromL(L, w, h);
}
