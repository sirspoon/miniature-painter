// v6.4: transfers that run along a part's edge (Edge flames): tongues of flame grow in from the edge, following its
// curve, like the flames freehanded on the edge of a shoulder pad. Pure functions (no DOM), so they can be tested.
//
// edgeField: for the pixels of one area (reg === region) within maxD of the stretch of its edge that's used, how far
// each is from that edge (d, pixels) and where along the edge its nearest edge point is (s, pixels from the edge point
// nearest the anchor, signed: one way round the edge is +, the other −). The stretch is |s| ≤ span / 2 (Infinity: all
// the way round). The anchor (ax, ay) may be just outside the area: it snaps to the nearest pixel of it.
// v6.5: skip (pixels) > 0 works the flames out as if small bits weren't there: notches in the edge narrower than about
// 2 × skip (where a spike or rivet stands in the way) are bridged and holes up to about 4 × skip across (a bullet hole)
// filled, so the flames carry on past them; only the area's own pixels are returned (so they don't paint the bits).
export function edgeField(reg, w, h, region, ax, ay, span, maxD, skip = 0) {
  const n = w * h, inR0 = (i) => reg[i] === region, M = skip > 0 ? closedMask(reg, w, h, region, skip) : null, inR = M ? (i) => M[i] === 1 : inR0;
  // the edge: pixels of the area with a 4-neighbour outside it (or at the photo's border)
  const edge = (i) => { const x = i % w; return x === 0 || x === w - 1 || i < w || i >= n - w || !inR(i - 1) || !inR(i + 1) || !inR(i - w) || !inR(i + w); };
  // the edge pixel nearest the anchor (searching outwards in rings)
  const X = Math.round(ax), Y = Math.round(ay); let b0 = -1;
  for (let r = 0, R = Math.max(w, h); r < R && b0 < 0; r++) { let bd = Infinity;
    ring(X, Y, r, w, h, (x, y) => { const i = y * w + x; if (!inR(i) || !edge(i)) return; const d = (x - ax) ** 2 + (y - ay) ** 2; if (d < bd) { bd = d; b0 = i; } }); }
  if (b0 < 0) return null;
  // along the edge (8-connected edge pixels), shortest distance from b0; its sign from the first step's direction
  // across the edge's normal at b0 (the normal: towards the area's pixels round it)
  const bx = b0 % w, by = (b0 - bx) / w; let nx = 0, ny = 0;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const x = bx + dx, y = by + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue; if (inR(y * w + x)) { nx += dx; ny += dy; } }
  const tx = -ny, ty = nx; // (the tangent)
  const S = new Map([[b0, 0]]), sign = new Map([[b0, 1]]), hp = new Heap();
  hp.push(0, b0);
  while (hp.size) { const [d0, i] = hp.pop(); if (d0 > Math.abs(S.get(i)) + 1e-9) continue; if (d0 > span / 2 + 1) continue;
    const x = i % w, y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx; if (!inR(j) || !edge(j)) continue;
      const nd = d0 + (dx && dy ? Math.SQRT2 : 1), cur = S.get(j);
      if (cur === undefined || nd < Math.abs(cur) - 1e-9) { const sg = i === b0 ? (dx * tx + dy * ty >= 0 ? 1 : -1) : sign.get(i); sign.set(j, sg); S.set(j, nd * sg); hp.push(nd, j); } } }
  // inwards from the edge pixels used: each pixel takes its nearest one (true distance to it, spread like a flood)
  const src = new Int32Array(n).fill(-1), D = new Float64Array(n).fill(Infinity), q = new Heap(), out = []; // (64-bit: a 32-bit store can round up and re-queue a pixel for ever)
  for (const [i, s] of S) if (Math.abs(s) <= span / 2) { src[i] = i; D[i] = 0; q.push(0, i); }
  const done = new Uint8Array(n);
  while (q.size) { const [d0, i] = q.pop(); if (d0 > D[i] + 1e-9) continue; if (!done[i]) { done[i] = 1; if (inR0(i)) out.push(i); }
    const x = i % w, y = (i - x) / w, si = src[i], sx = si % w, sy = (si - sx) / w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = yy * w + xx; if (!inR(j)) continue;
      const nd = Math.hypot(xx - sx, yy - sy); if (nd > maxD || nd >= D[j] - 1e-9) continue; D[j] = nd; src[j] = si; q.push(nd, j); } }
  // the edge's direction at each edge pixel used (from the edge pixels round it: which way s grows), so a pixel's place
  // along the edge is its nearest edge pixel's plus how far it's along that direction (without it, s steps a whole
  // pixel at a time, which shows as jagged steps in the flames)
  const tan = new Map(), dirOf = (e) => { let v = tan.get(e); if (v) return v; const ex = e % w, ey = (e - ex) / w, se = S.get(e); let tx = 0, ty = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const x = ex + dx, y = ey + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue; const sj = S.get(y * w + x);
      if (sj === undefined || Math.abs(sj - se) > 6) continue; tx += dx * (sj - se); ty += dy * (sj - se); }
    const L = Math.hypot(tx, ty) || 1; tan.set(e, v = [tx / L, ty / L]); return v; };
  const idx = new Int32Array(out.length), d = new Float32Array(out.length), s = new Float32Array(out.length);
  out.forEach((i, k) => { const e = src[i], [ux, uy] = dirOf(e), ex = e % w, ey = (e - ex) / w, x = i % w, y = (i - x) / w;
    idx[k] = i; d[k] = D[i]; s[k] = S.get(e) + (x - ex) * ux + (y - ey) * uy; });
  // smoothed a little (a box blur over the area's pixels, twice each way; not across the seam where the two ways round
  // meet), since even so the nearest edge pixel can hop along the edge's pixel steps a little way in
  if (idx.length) { let x0 = w, y0 = h, x1 = 0, y1 = 0; for (const i of idx) { const x = i % w, y = (i - x) / w; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, G = new Float64Array(bw * bh).fill(NaN), T = new Float64Array(bw * bh), R = 3, at = (i) => (Math.floor(i / w) - y0) * bw + (i % w - x0);
    idx.forEach((i, k) => { G[at(i)] = s[k]; });
    for (let pass = 0; pass < 4; pass++) { const hz = pass % 2 === 0, A = hz ? G : T, B = hz ? T : G;
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const o = y * bw + x, v = A[o]; if (Number.isNaN(v)) { B[o] = NaN; continue; } let sum = 0, n = 0;
        for (let k = -R; k <= R; k++) { const xx = hz ? x + k : x, yy = hz ? y : y + k; if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue; const u = A[yy * bw + xx];
          if (Number.isNaN(u) || Math.abs(u - v) > 3 * R + 6) continue; sum += u; n++; }
        B[o] = sum / n; } }
    idx.forEach((i, k) => { s[k] = G[at(i)]; }); }
  let total = 0; for (const v of S.values()) total = Math.max(total, Math.abs(v));
  return { idx, d, s, b0, edgeLen: total * 2 };
}

// the area with small notches bridged and small holes filled (a morphological closing by r, then holes up to (4r)²
// filled): 1 in it, 0 not (a whole-photo array; only the area's box, a little bigger, is worked on)
export function closedMask(reg, w, h, region, r) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (reg[i] === region) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const M = new Uint8Array(w * h); if (x1 < 0) return M;
  const pad = Math.ceil(r) + 2; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, A = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) A[y * bw + x] = reg[(y + y0) * w + x + x0] === region ? 1 : 0;
  // grown by r (pixels within r of it), then shrunk by r (pixels more than r from outside the grown area)
  const D1 = distTo(A, 1, bw, bh), G = new Uint8Array(bw * bh); for (let i = 0; i < G.length; i++) G[i] = D1[i] <= r ? 1 : 0;
  const D2 = distTo(G, 0, bw, bh);
  for (let i = 0; i < A.length; i++) if (A[i] || D2[i] > r) A[i] = 1;
  // holes: areas not in it that don't reach the box's border, if small
  const seen = new Uint8Array(bw * bh), lim = (4 * r) ** 2;
  for (let s = 0; s < A.length; s++) { if (A[s] || seen[s]) continue; const list = [s]; seen[s] = 1; let open = false;
    for (let q = 0; q < list.length; q++) { const i = list[q], x = i % bw, y = (i - x) / bw; if (x === 0 || y === 0 || x === bw - 1 || y === bh - 1) open = true;
      for (const j of [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, y > 0 ? i - bw : -1, y < bh - 1 ? i + bw : -1]) if (j >= 0 && !A[j] && !seen[j]) { seen[j] = 1; list.push(j); } }
    if (!open && list.length <= lim) for (const i of list) A[i] = 1; }
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (A[y * bw + x]) M[(y + y0) * w + x + x0] = 1;
  return M;
}
// each pixel's distance (two-pass chamfer, 1 / √2) to the nearest pixel whose value is v (0 there)
function distTo(A, v, w, h) {
  const D = new Float32Array(w * h), S2 = Math.SQRT2;
  for (let i = 0; i < D.length; i++) D[i] = A[i] === v ? 0 : 1e9;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let d = D[i]; if (!d) continue;
    if (x > 0) d = Math.min(d, D[i - 1] + 1); if (y > 0) d = Math.min(d, D[i - w] + 1);
    if (x > 0 && y > 0) d = Math.min(d, D[i - w - 1] + S2); if (x < w - 1 && y > 0) d = Math.min(d, D[i - w + 1] + S2); D[i] = d; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; let d = D[i]; if (!d) continue;
    if (x < w - 1) d = Math.min(d, D[i + 1] + 1); if (y < h - 1) d = Math.min(d, D[i + w] + 1);
    if (x < w - 1 && y < h - 1) d = Math.min(d, D[i + w + 1] + S2); if (x > 0 && y < h - 1) d = Math.min(d, D[i + w - 1] + S2); D[i] = d; }
  return D;
}
// calls f(x, y) for each pixel of the square ring at distance r round (X, Y) that's in the photo
export function ring(X, Y, r, w, h, f) {
  if (!r) { if (X >= 0 && Y >= 0 && X < w && Y < h) f(X, Y); return; }
  for (let x = X - r; x <= X + r; x++) { if (x < 0 || x >= w) continue; if (Y - r >= 0) f(x, Y - r); if (Y + r < h) f(x, Y + r); }
  for (let y = Y - r + 1; y <= Y + r - 1; y++) { if (y < 0 || y >= h) continue; if (X - r >= 0) f(X - r, y); if (X + r < w) f(X + r, y); }
}
// a tongue's length (0…1) from its number k: some longer, some shorter (vary 0: all the same)
const rnd = (k) => { const x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
// How much of a pixel (0…1) the flames cover: d, s from edgeField; H the flames' height and P the space between
// tongues (pixels); lean −1…1 (the tongues curl one way or the other towards their tips); vary 0…1; half the stretch
// (Infinity: all round), so the tongues get shorter towards its ends; join 0…1: separate licks … joined in a solid band
// along the edge; thick: the tongues' width (1: a little narrower than the gaps between them).
export function flameCover(d, s, H, P, lean, vary, half, join = 0, thick = 1) {
  if (d > H) return 0;
  const f = s / P, k0 = Math.round(f); let best = -1e9;
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    let L = H * (1 - vary * 0.75 * rnd(k)) * (k % 2 ? 1 - 0.3 * vary : 1); // (every other one a little shorter)
    if (half < Infinity) L *= Math.max(0, Math.min(1, (half - Math.abs(k * P)) / (P * 1.5) + 0.35));
    if (d >= L) continue;
    const r = d / L, c = k + lean * 0.7 * Math.pow(r, 1.5) + 0.09 * Math.sin(r * 8 + k * 1.7) * Math.min(1, r * 3); // (its centre line curls and wavers)
    // licks widest at the edge and pointed at the tip (the gaps between them a little wider than they are), or flaring
    // into each other in a band along the edge
    const hw = Math.min(0.5, (0.23 * thick + 0.1 * join) * Math.pow(1 - r, 0.9) + join * 0.3 * Math.exp(-r / 0.09));
    best = Math.max(best, (hw - Math.abs(f - c)) * P);
  }
  return Math.max(0, Math.min(1, best + 0.5));
}

class Heap { // (a min-heap of [key, value])
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) { const K = this.k, V = this.v; let i = K.length; K.push(key); V.push(val);
    while (i) { const p = (i - 1) >> 1; if (K[p] <= key) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = key; V[i] = val; }
  pop() { const K = this.k, V = this.v, top = [K[0], V[0]], lk = K.pop(), lv = V.pop(), n = K.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= lk) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = lk; V[i] = lv; }
    return top; }
}
