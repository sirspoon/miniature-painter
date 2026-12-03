// Segment Anything (SlimSAM, ~14 MB quantized) running in the browser with transformers.js.
// Model files are fetched once from Hugging Face and kept in the browser's cache, so it works offline afterwards.
import { env, SamModel, AutoProcessor, RawImage, Tensor } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';

const MODEL = 'Xenova/slimsam-77-uniform';
env.allowLocalModels = false;
env.useBrowserCache = true;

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
    const progress_callback = (p) => {
      if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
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

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'load') { await load(m.engine); }
    else if (m.type === 'embed') {
      await load(m.engine);
      const t0 = performance.now();
      embed = null;
      G = makeGuide(new Uint8ClampedArray(m.data), m.w, m.h);
      const img = new RawImage(new Uint8ClampedArray(m.data), m.w, m.h, 4).rgb();
      inputs = await processor(img);
      embed = await model.get_image_embeddings(inputs);
      postMessage({ type: 'embedded', token: m.token, ms: performance.now() - t0, engine: used });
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
    postMessage({ type: 'error', id: m.id, message: String(e && e.message || e) });
  }
};
