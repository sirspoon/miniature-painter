// Segment Anything (SlimSAM, ~14 MB quantized) running in the browser with transformers.js.
// Model files are fetched once from Hugging Face and kept in the browser's cache, so it works offline afterwards.
import { env, SamModel, AutoProcessor, RawImage, Tensor } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';

const MODEL = 'Xenova/slimsam-77-uniform';
env.allowLocalModels = false;
env.useBrowserCache = true;

let model = null, processor = null, loading = null;
let embed = null, inputs = null; // for the current image

async function load() {
  if (model) return;
  if (!loading) loading = (async () => {
    const progress_callback = (p) => {
      if (p.status === 'progress' && p.total) postMessage({ type: 'progress', file: p.file, loaded: p.loaded, total: p.total });
    };
    let device = 'wasm';
    try { if (self.navigator?.gpu && await navigator.gpu.requestAdapter()) device = 'webgpu'; } catch (e) {}
    try {
      model = await SamModel.from_pretrained(MODEL, { dtype: device === 'webgpu' ? 'fp16' : 'q8', device, progress_callback });
    } catch (e) {
      // WebGPU can fail on some phones: fall back to plain WASM.
      device = 'wasm';
      model = await SamModel.from_pretrained(MODEL, { dtype: 'q8', device, progress_callback });
    }
    processor = await AutoProcessor.from_pretrained(MODEL, { progress_callback });
    postMessage({ type: 'ready', device });
  })();
  await loading;
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'load') { await load(); }
    else if (m.type === 'embed') {
      await load();
      embed = null;
      const img = new RawImage(new Uint8ClampedArray(m.data), m.w, m.h, 4).rgb();
      inputs = await processor(img);
      embed = await model.get_image_embeddings(inputs);
      postMessage({ type: 'embedded', token: m.token });
    } else if (m.type === 'decode') {
      if (!embed) throw new Error('no image');
      const rs = inputs.reshaped_input_sizes[0]; // [h, w]
      const pts = m.points.map(p => [p.x * rs[1], p.y * rs[0]]);
      const input_points = new Tensor('float32', pts.flat(), [1, 1, pts.length, 2]);
      const input_labels = new Tensor('int64', m.points.map(p => BigInt(p.label)), [1, 1, pts.length]);
      const out = await model({ ...embed, input_points, input_labels });
      const masks = await processor.post_process_masks(out.pred_masks, inputs.original_sizes, inputs.reshaped_input_sizes);
      const t = masks[0]; // [1, 3, H, W] bool
      const data = new Uint8Array(t.data.length);
      data.set(t.data);
      postMessage({ type: 'mask', id: m.id, token: m.token, data, scores: Array.from(out.iou_scores.data), n: t.dims[1] }, [data.buffer]);
    }
  } catch (e) {
    postMessage({ type: 'error', id: m.id, message: String(e && e.message || e) });
  }
};
