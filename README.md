# Mini Painter

Try paint schemes on a photo of a miniature, straight from your phone. No SVG prep: tap a part and an
AI model (Segment Anything) outlines it, give it a role (Armour, Cloth, Skin…), and every part with that role
takes the same paint, keeping the photo's own shading.

**Prototype v0.1.** A plain web app: no build step, no server, no account.

## Using it
1. **Import** a photo. Grey or white undercoated minis on a plain, darker background work best. **⛶ Crop** away anything else.
2. **✦ Select**: tap a part. Each tap adds a piece; with *Exclude taps* ticked a tap cuts a piece out.
   **− Smaller / + Larger** change the latest piece (SAM offers roughly sub-part / part / whole figure), and later
   taps keep that size. Pinch to zoom and fix edges with the **🖌 Add / ⌫ Erase** brushes. **↶** steps back.
3. Tap a **role** to assign the selection. New parts paint over old ones, so do big areas first, then details.
4. Tap a role in the list to set its **paint**: colour (starter paints, your own paints, or any colour),
   shading depth, wash (darkens recesses), edge highlight, metallic finish. Hold **◐ Original** to compare.
5. **✎ Edit**: tap a finished part, reshape it (Select taps, Add / Erase), then **✓ Save**, or move it to another
   role. Erase with nothing selected edits the part under your finger. Untick *Cover other parts* to save a new
   part only where nothing is painted yet. **↶** undoes.
6. **Schemes** save the role colours: apply one to another miniature or to *all* of them, duplicate it to try
   variations, share it as a link or file.
7. **⋮ More**: save the painted image as a PNG, manage your paints, back up / restore everything as one file.

## Offline and storage
- Everything runs on the device. The first time you use Select, the AI model (SlimSAM, ~14 MB) and the
  ONNX runtime download from Hugging Face / jsDelivr; the browser caches them, and a service worker
  caches the app, so after that it works with no connection. Install it to the home screen from the
  browser menu ("Add to Home screen").
- Photos, parts, schemes and paints are stored in the browser (IndexedDB) on that device only. Use
  **Back up everything** to move them to another device.

## Running / hosting
Any static file server works, e.g. `python3 -m http.server 8765`, then open http://localhost:8765/.
For the phone it must be served over HTTPS (for offline support), e.g. GitHub Pages: Settings → Pages →
deploy from `main`, root. (Pages on a private repo needs a paid GitHub plan; a public repo is free.)

## How it works
- `js/sam-worker.js`: Segment Anything in a Web Worker via transformers.js (WebGPU when available, else WASM).
  Each photo is analysed once (a few seconds); each tap then takes a fraction of a second.
  Masks are cleaned of specks and small holes.
- `js/render.js`: painting. Each pixel keeps the photo's lightness relative to its role's typical tone,
  recoloured in Lab space. Local detail (lightness minus a blurred copy) drives the wash and edge highlight;
  metallic raises contrast and fades highlights to white.
- `js/app.js`: UI, tools, parts (a per-pixel part map + part → role), schemes, storage (`js/store.js`).
- A **scheme** is just `role name → paint settings`, so it carries over to any miniature using the same role names.

## Tests
`node tools/smoke-test.js <photo>` with the folder being served on port 8765 (needs Playwright). It imports the
photo, waits for the model, and can crop and tap parts given in env vars, then checks the paint editor,
schemes, pick/remove/undo, brush, applying a scheme to a second miniature, and share links. Example:
```
CROP='[0,0.27,1,0.84]' TAPS='[[0.54,0.088,"Hair"],[0.616,0.561,"Armour"]]' node tools/smoke-test.js photo.jpg
```
Screenshots go to `tools/out/`. `node tools/edit-test.js <photo>` checks editing finished parts with touch input.

`tools/model-compare.js` runs several segmentation models at the same tap points on one photo and saves a grid of
their masks (see the top of the file; set `CONFIGS` and `POINTS`).

## Ideas / next steps
- **Select similar**: tap one boot and get the other suggested (compare part features with DINOv2 / CLIP).
- **Auto-grouping**: label parts by material with a small CLIP model offline, or optionally ask a vision AI online.
- **Patterns** (advanced mode): harlequin diamonds, stripes, checks, hazard stripes, flames, logos/decals and
  freehand, clipped to a part, with a warp grid to follow the surface; later auto-wrap from a depth/normal estimate.
- Side-by-side compare of two schemes; smoother (anti-aliased) part edges; a "glaze"/gloss finish.

## Licence
Copyright © 2026 sirspoon. All rights reserved. The code is public to view, but it isn't open source; see
[LICENSE](LICENSE). Third-party components keep their own licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
