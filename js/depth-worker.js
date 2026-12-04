// AI depth (v3.9, experimental): Depth Anything V2 small (8-bit, ~27 MB, Apache-2.0) guesses how near each pixel of the
// photo is, from the photo alone. Used for "Surface shape: AI 3D" (patterns and transfers follow the sculpt's real
// shape rather than one guessed from each part's outline). Downloaded once, then kept in the browser's cache.
import { env, pipeline, RawImage } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';

const MODEL = 'onnx-community/depth-anything-v2-small';
env.allowLocalModels = false;
env.useBrowserCache = true;
// v4.1: is the model already on this device? (transformers.js reports progress while reading it from the cache too,
// so without this the app said "Downloading" every time it opened)
const cachedP = caches.open('transformers-cache').then(c => c.keys()).then(ks => ks.map(k => k.url).filter(u => u.includes(MODEL))).catch(() => []);
const isCached = (urls, file) => urls.some(u => u.endsWith('/' + file));
const SIDE = 672; // the photo is shrunk to this long side first (a multiple of the model's 14 px patches): ~3x faster
let pipe = null;

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    const urls = pipe ? [] : await cachedP;
    if (!pipe) pipe = await pipeline('depth-estimation', MODEL, { dtype: 'q8', device: 'wasm',
      progress_callback: (p) => { if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total, cached: isCached(urls, p.file) }); } });
    postMessage({ type: 'working' });
    const t0 = performance.now();
    let img = new RawImage(new Uint8ClampedArray(m.data), m.w, m.h, 4).rgb();
    const k = Math.min(1, SIDE / Math.max(m.w, m.h));
    if (k < 1) img = await img.resize(Math.round(m.w * k), Math.round(m.h * k));
    const r = await pipe(img);
    const pd = r.predicted_depth, [dh, dw] = pd.dims.slice(-2), src = pd.data;
    let lo = Infinity, hi = -Infinity; for (const v of src) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const out = new Uint16Array(dw * dh); // 0 = farthest, 65535 = nearest
    for (let i = 0; i < out.length; i++) out[i] = Math.round((src[i] - lo) / (hi - lo || 1) * 65535);
    postMessage({ type: 'depth', token: m.token, w: dw, h: dh, data: out.buffer, ms: performance.now() - t0 }, [out.buffer]);
  } catch (e) {
    postMessage({ type: 'error', token: m.token, message: String(e && e.message || e) });
  }
};
