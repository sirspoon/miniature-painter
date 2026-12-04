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
  const r = Math.max(2, Math.round(Math.max(w, h) / 160));
  const B = boxBlur(L, w, h, r);
  const D = new Float32Array(w * h);
  for (let i = 0; i < D.length; i++) D[i] = L[i] - B[i];
  return { w, h, L, D };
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
  return hist.map(hh => {
    let n = 0; for (const v of hh) n += v;
    if (!n) return 60;
    let c = 0; for (let k = 0; k <= 100; k++) { c += hh[k]; if (c >= n * 0.6) return Math.max(15, k); }
    return 60;
  });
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
export function render(out, orig, prep, labels, areaRole, paints, refs) {
  const { L: L0, D, w } = prep;
  const src = orig.data, dst = out.data, n = labels.length;
  dst.set(src);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = labels[i]; if (!a) continue;
    const r = areaRole[a]; if (r < 0) continue;
    const pt = paints[r]; if (!pt) continue;
    // A pixel on the edge of the paint (next to unpainted photo) is often half background, so lighter than the part:
    // it gets no highlight (it would show as a pale rim) and no edge detail.
    const rim = (i % w && !labels[i - 1]) || ((i + 1) % w && !labels[i + 1]) || (i >= w && !labels[i - w]) || (i + w < n && !labels[i + w]);
    const Lt = pt.lab[0], ref = refs[r], l0 = rim ? Math.min(L0[i], ref) : L0[i], d = rim ? Math.min(0, D[i]) * 0.3 : D[i];
    const s = pt.shade * (pt.metal ? 1.45 : 1), SL = pt.shadeLab, WL = pt.washLab, HL = pt.hiLab;
    let L, A = pt.lab[1], B = pt.lab[2];
    if (l0 < ref) {
      const t = s * (1 - l0 / ref);
      if (SL) { // towards the shade colour; past it (deep shadow) a little darker still
        const k = Math.min(1, t * 1.3);
        L = Lt + (SL[0] - Lt) * k; A += (SL[1] - A) * k; B += (SL[2] - B) * k;
        if (t * 1.3 > 1) L *= Math.max(0, 1 - (t * 1.3 - 1) * 0.6);
      } else L = Lt * Math.max(0, 1 - t);
    } else {
      const t = ((l0 - ref) / (100.5 - ref)) * s * (pt.metal ? 1.1 : 0.75);
      if (HL) { const k = Math.min(1, t * 1.3); L = Lt + (HL[0] - Lt) * k; A += (HL[1] - A) * k; B += (HL[2] - B) * k; }
      else L = Lt + (100 - Lt) * t;
    }
    if (d < 0) {
      if (WL) { const k = Math.min(1, -d * pt.wash * 0.09); L += (WL[0] - L) * k; A += (WL[1] - A) * k; B += (WL[2] - B) * k; }
      else L += d * pt.wash * 2.2;
    } else {
      if (HL) { const k = Math.min(1, d * pt.highlight * 0.09); L += (HL[0] - L) * k; A += (HL[1] - A) * k; B += (HL[2] - B) * k; }
      else L += d * pt.highlight * 2.2;
    }
    if (pt.metal) L += d * 0.8;
    L = L < 0 ? 0 : L > 100 ? 100 : L;
    // Auto highlights: paler towards white (strongly for metal). A chosen highlight colour sets its own chroma.
    let cf = 1;
    if (!HL && L > Lt) cf = 1 - ((L - Lt) / (100.5 - Lt)) * (pt.metal ? 0.85 : 0.55);
    labTo(dst, p, L, A * cf, B * cf);
  }
}
