# Notes between sessions

Keep this file short: it's read at the start of every session. Details of each version go at the bottom of
HISTORY.md; here, one line per version in "Recently done" (keep the last ~10, drop older lines, they're in HISTORY.md).

## In progress
- (nothing)

## Recently done (details in HISTORY.md)
- v11.3: Solid / Fade / Pattern ▾ right under the mode tabs, then a tab per colour (1–4) and ⚙ for fade/pattern settings; the part's line moved into the colours list; in-app dropdowns; ⚡ Speedpaints are ranges in the paint list.
- v11.2: Home-screen app opens standalone (no forced full screen), so Android's swipe-up works; bit more room at the bottom; drawer tags wrap.
- v11.1: The colours roll out from a tab on the picture (tap paints and rolls up, hold selects to group); fade has no position sliders (drag its points); a fade / ◆2 tag tap opens that paint, hold groups it.
- v11.0: No blue tap highlight (or focus box after a tap) on buttons and chips.
- v10.9: Holding a colour on a phone no longer selects its text or opens the callout (user-select / touch-callout off on buttons and chips).
- v10.8: Apply another scheme (Schemes sheet) after changing colours asks first: Keep in the current scheme / Save as new / Cancel.
- v10.7: ↷ Redo beside ↶ (and Ctrl+Y / Ctrl+Shift+Z); any new change, paint edits too, empties it.
- v10.6: Paint editor in two levels: a fade/pattern opens on an overview (look, a card per paint, fade settings folded); a card opens that paint with ‹ Back. Part header one line + ⋯; Shade/wash/highlight fold; one-row range 🎨⚡🎯; tips start folded.
- v10.5: UI clean-up (owner's review): colour look Solid / ◐ Fade / ◆ Pattern + a button per paint; fade/◆2 chips joined to their colour; tips behind ⓘ; Finish and fade settings fold; ⋮ in groups, ⚙ Settings; part names don't overlap; Clear in Parts ⋯; ⧉ Copy a project; wider desktop panel.
- v9.4: 👀 Compare: models side by side, live, while a scheme's colours change; ▢ make the project's photos one size (#14).
- v9.5: Project screen: 🗑 Remove from project for the selected colours (several at once).
- v9.6: ◐ Fades to is how every colour fades (◐ Blend pattern gone, old blends converted), with an On tick box and points to drag on the picture.
- v9.7: Paint: a tap off the parts chooses nothing (no colour, no editor, no fade points in the way).
- v9.8: Parts: with no tool (or ✂ Split) a tap only chooses a part; ✂ Split's line cuts only the chosen part, ✨ AI split is a button. "Other colours:" label gone.
- v9.9: A part's old colour goes when the part moves to another and nothing else uses it. ✂ Split's line between a part's separate bits splits them.
- v10.0: Find parts offers to crop to the model when it's small in the photo, then finds again. Crop: corners/sides move with the finger, elsewhere pan/zoom.
- v10.1: ✨ Find parts reads ✨ Find subparts while a part is chosen (any tool but Join); ✕ beside the chosen part unchooses it.
- v10.4: ↶ while editing a model takes its scheme back too; Save as new scheme puts every scheme changed this visit back exactly.
- v10.3: The scheme is everything: a model opens in its own scheme's colours, changes go into the scheme as you go, leaving asks Keep in it / Save as new (fixes a scheme being overwritten by another).
- v10.2: Colour 2 (◆2) and what a colour fades to (fade, ◆2 fade) show as their own chips to group, under the picture too; Take out of group.

## Ideas / to do (owner's wishes)
- Patterns/transfers, next steps: drag/pinch on the picture to move, turn and size a pattern or transfer; per-part
  pattern placement; more symbols; a transfer across two parts.
- **AI checks the parts** (level 2 of the v2.1 discussion, not built yet): flag parts that look wrong
  (low SAM agreement, ragged edges) for a quick look.
- **Suggest names from a named model** (v2.3 discussion): match new parts to an earlier model's named parts by SAM
  embedding (+ colour); the user confirms. Outlines themselves can't be copied across poses.
- **Name the guessed parts** (level 2 of ✨ Parts): try an in-browser recognition model (CLIP-like, ~100-150 MB) on
  each part's crop (skin, hair, metal, cloth, leather…); cloud AI is better but costs per photo and sends photos away.
- **Select similar** (tap one boot → other suggested) and auto-grouping by material.
- **Painted-photo mode**: start from an already painted mini. "Select same colour" grouping, a "flatten"
  slider to smooth painted highlights/freehand, maybe AI inpainting later.
- **Patterns / advanced mode**: harlequin diamonds (2 colours + optional outline), stripes, checks, hazard,
  flames, logos/decals, freehand; clipped to a part with a warp grid; later auto-wrap from depth/normals.
- Anti-aliased part edges; gloss/glaze finish.
- **Fine detail (teeth, eyes, rivets): the owner's slowest job** (2026-12-06 tests, scripts not kept). (1) Re-analysing
  only the zoomed-in area (SlimSAM on a crop, as a "🔍 Detail" step when zoomed ≥2×) gave much tighter small pieces
  on the owner's painted orc (a rivet became a clean circle instead of a blob; tusk and tongue sharper): SAM's masks are
  256 cells across whatever it analyses, so on a 1400 px photo a cell is ~5 px and a 10 px eye is 2 cells. (2) But even
  then SAM keeps teeth with the dark mouth around them, at every size: teeth need something else, e.g. "split this
  piece by light/dark or colour" (works on painted minis and on grey ones where teeth are lighter than the mouth).
  (3) Outside the app, full SAM (ViT-H, Python) with a box + in/out points per part did a 16-part troll in ~20 s, much
  better than one-point taps; boxes are the big win. A box/lasso tap could bring that into the app, but note (Decisions) that the
  app's ONNX decoder ignores box prompts: it would need a workaround (e.g. points spread over the box, or a newer export).
- Later: Play Store via PWABuilder/Bubblewrap; iOS via Capacitor. The owner's PC (Remote Control) could run
  heavier models (inpainting) and do real-phone testing over USB.

## Decisions
- Colours list (v11.1, the owner): not under the picture but a drawer over its left side (#cdrawer, tab #btn-cols). Tests open it
  with MP.openColours() before touching #chips (it covers the picture, so close it again before taps on the picture).
- Paint editor (v10.5, the owner's UI review): a colour's look is Solid / ◐ Fade / ◆ Pattern, then one button per paint it uses
  (From/To; pattern, Colour 1, Colour 2, and their fades via ◐ Colour 1/2 fades). Solid/Fade keep a removed pattern for the visit.
  v10.6: two levels (overview 'home' for a fade/pattern; one paint per screen with ‹ Back). Tool hints show until ⓘ hides them
  (mp-tips); other help starts folded (mp-tips-open); folds remember open/shut (mp-folds; tests open them in their init).
- Schemes (v10.3, the owner): the scheme is everything. A model on a scheme shows the scheme's colours (the project's colours only
  for names it doesn't set); its changes go into the scheme as saved; leaving: Keep in the scheme or Save as new (old one restored).
- Brand paints (v7.8): The Army Painter ranges are in by the owner's choice while the app isn't for sale. They live only in
  `js/paints-tap.js` (+ its import in app.js and sw.js): take them out, or get permission, before any commercial release.
- v0.8: paint directly, no selection step; what you see is what's saved. Keep it that way (the owner found the
  select-then-assign flow confusing).
- Taps stay local (v1.1): never paint separate far-off pieces; zoomed in, prefer the piece on screen.
- Snapping brush: crevices = darkest 3% of the figure in prep.D (no fixed floor above 1), fragments < ~6e-5 of the
  photo dropped, thickened 1 px. The Eraser drag ignores Snap and Keep other colours (the owner needs it to always work; ↶ undoes slips). A stroke grows only from its
  own pixels (no restart mid-stroke, that leaked across lines); the first dab takes the patch under the centre if
  ≥15% of the circle, else the biggest patch; under 8% (fine texture) the stroke brushes normally.
- Smaller SAM pieces: a ring of negative points around the tap works. Box prompts are silently ignored by this ONNX
  decoder, and thresholding SAM's logits tighter gave splodgy pieces (EXTRA hook in sam-worker.js left empty).
- Exclude = SAM with positive+negative points (better than subtracting the negative tap's own piece).
- Version is shown bottom-left of the picture (`#ver-tag`), on the start screen and at the bottom of the ⋮ menu.
- Never run SAM in fp16 on WebGPU (garbage masks on the owner's Android phone).
- Model comparison (tools/model-compare.js, 2026-12-02, on the owner's grey mini): SlimSAM-77 q8, SAM ViT-B q8
  (~105 MB) and SAM 2.1 tiny (transformers.js 3.8.1+; its int8 build doesn't load in WASM, q4/fp16 do) gave similar
  masks. A bigger model is not the fix for grey minis: the parts have few visible edges. Kept SlimSAM-77 (~14 MB).
- SAM's top-scored mask is often the whole figure; a single tap takes the middle mask instead.
- New parts paint over existing ones (big areas first, details after).
