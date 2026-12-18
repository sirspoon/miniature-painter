# Version history (details)

The full notes for each version, oldest first (moved out of NOTES.md on 2026-12-09 so sessions start with less to
read). Don't read it all: search it (`grep -n "keyword" HISTORY.md`) when a job touches something with a history.
New entries go at the bottom.

- v0.1 (2026-12-02): tap-to-select (SlimSAM via transformers.js, default = middle of SAM's 3 masks, despeckled),
  Add/Erase brushes, crop, roles, paint editor (shading/wash/highlight/metallic), Pick/remove/undo, schemes
  (save, apply, apply to all, duplicate, share link, file), paints library, PNG export, backup/restore, offline service worker.

- v0.2 (2026-12-02): proprietary LICENSE (all rights reserved, public to view), THIRD_PARTY_NOTICES.md,
  About screen (⋮ → About, licence & credits); version shown at start (toast, corner tag, start screen).
- v0.3 (2026-12-02): fixed garbage selections on phones. WebGPU ran SlimSAM in fp16, which produced random blobs.
  Default is now CPU (WASM, 8-bit), with ⋮ → "AI select engine" to try the graphics chip at fp32 (experimental).
  The status shows how long the analysis took and which engine was used.
- v0.4 (2026-12-02): updates now arrive on the next open. The old service worker could keep serving stale files
  (GitHub Pages lets browsers reuse files for 10 minutes and the cache stored those copies). Now network-first,
  skipping the HTTP cache, with an automatic one-time reload when a new version takes over.
- v0.5 (2026-12-02): selection reworked after the owner struggled with the hair. Each tap is its own AI query and
  adds a piece (Exclude taps: cuts one out, starting with the smallest piece); Smaller/Larger change the latest piece
  and later taps keep that size; brushes edit the result, and taps can add back erased areas; ↶ steps back through
  the selection. (Before: erased pixels were blocked for good, and a second tap re-ran SAM with all points and
  replaced the selection.)
- v0.6 (2026-12-02): exclude taps fixed. An exclude tap re-asks SAM with the include taps whose piece covers the
  spot (as "yes") plus the spot (as "no"), which on the owner's mini turns "crest + face" into just the crest; the plain
  "remove the piece here" cut-outs are kept as alternatives. Cut less / Cut more step through them, and the cut-out
  shows striped red until the next tap. Tapping outside the selection with Exclude on just says so.
- v0.7 (2026-12-02): editing finished parts made clear. "☝ Pick" is now "✎ Edit": the bar says "Editing part: X"
  with ✓ Save / Cancel / Remove part, other roles under "Or move it to:"; new selections say "Save it as:".
  Erase with nothing selected opens the part under the finger. Saving joins touching parts of the same role into one
  part (the owner's chest plate had become 3 parts) and drops stray specks (islands < 5% of the part and < 0.03% of the
  photo; the main island always stays). "Cover other parts" tick box (default on) controls painting over existing parts.
  Test: tools/edit-test.js.
- v0.8 (2026-12-03): redesign after the owner found parts/selections confusing (areas they couldn't remove, unclear
  whether something was selected, unexplained colours). No more selections or parts: you **paint directly** with
  the chosen colour. Palette of colours at the bottom (tap the chosen one again to edit its paint). Tools: ✦ Tap fill
  (AI piece painted at once; − Smaller / + Larger / ↶ / ✓ bar for the latest tap), 🖌 Brush, ⌫ Eraser (tap = remove the
  AI piece, using the yes/no-points trick against earlier fills of that colour; drag = rub out). "Keep other colours"
  (default on): taps/strokes change only unpainted pixels and the colour you start on. "Snap to edges" (default on):
  guided filter on SAM's scores (worker), and a brush that floods inside its circle without crossing a crevice map and
  never restarts on the far side mid-stroke. Outlines toggle replaces "Show parts". Crop moved to ⋮.
  Data: `mini.labels` = colour index + 1 (old minis converted on open; `mini.areas` dropped). tools/smoke-test.js
  rewritten (phone, touch); edit-test.js removed.
- v0.9 (2026-12-03): the owner found the Eraser did nothing with Snap on. Measured at phone zoom: snapped erase strokes
  removed 0-10% of what free ones did (crest 0 vs 1950 px). Eraser drags no longer snap. The crevice map was far too
  dense (15% of pixels after thickening; a 1.5 floor overrode the percentile): now the darkest 3% of the figure, fragments
  under ~30 px dropped. Brush snapped/free on in-part strokes: collar 97%, boot 99%, cloth 94% (was 6-21%); across real
  borders still held: into the disc 44%, base onto leg 14%, arm onto background 29%. Across crest strands: 28%
  (strands are real lines; use Tap fill). Tuning script: tools/out (not committed); the measure is in the smoke test.
  Also found: with Keep other colours on, an Eraser drag removed only the colour it started on, so a stroke begun on a
  speck of another colour did nothing visible. Eraser drags now ignore both tick boxes (rub out whatever is under them).
- v1.0 (2026-12-03): tapping the chosen tool again chooses nothing (tool 'none'): one finger pans, taps just say so.
  The owner asked for it as an alternative to two-finger moving.
- v1.1 (2026-12-03): the owner, zoomed in on the face mask, tapped a few times and later found an arm and some sash
  painted. Taps now stay local: (1) `localise` keeps only the piece at the tap plus pieces within ~1.2% of the photo's
  size of it (dropping far-off separate bits of SAM's mask, and of what's left after Keep other colours skips colours);
  (2) zoomed in, a tap steps down to a smaller piece while the chosen one is over a third off-screen (a sticky
  + Larger made zoomed taps take the whole figure, and with Keep other colours that painted the leftover unpainted
  bits anywhere); (3) the message warns when anything painted is off-screen.
- v1.2 (2026-12-03): the owner said the smallest tap size was often far too big and wanted finer steps, and separate
  shade / wash / highlight colours. Sizes: after a tap, background decodes with a ring of 8 negative points at radii
  below SAM's smallest piece (and one between its smallest and middle) add extra sizes (kept if not within 15% of an
  existing one, trimmed to the next bigger SAM piece so sizes nest), plus the crevice patch inside SAM's smallest
  piece. Typically 5-10 sizes. − Smaller at the smallest queues another ring decode at half that size (retrying
  tighter), else says to use the Brush/Eraser. `S.prefShift` (steps from SAM's middle piece) replaced `prefIdx`.
  Colours: a paint may have `shadeHex`/`washHex`/`hiHex` (+ names); unset = auto (the old formulas, `autoColours`
  in render.js). Paint editor: Base / Shade / Wash / Highlight chips choose what the swatches set; ↺ Auto resets.
- v1.3 (2026-12-03): **✨ Parts** (the owner asked for an optional guess of the initial sections; agreed plan: level 1
  = find the parts + recognise the base; level 2 = naming parts with a recognition model, still to try). Worker
  `guessParts`: a grid of points (24 across the longer side, skipping the dark background) decoded one at a time
  (batching points gave no speed-up: the decoder costs ~0.23 s per point either way in a cloud session); SAM's three
  pieces per point kept if score ≥ 0.7, stability ≥ 0.7 (area at logit > 1 vs > −1, on the 256 low-res output), not
  > 30% of the photo, not touching 3 sides, not big and touching 2 sides (background: its area is then skipped);
  points inside a point's smallest sure piece (if ≤ 4% of the photo) are skipped; near-copies (IoU > 0.75) merged;
  pieces painted biggest first at full size (bilinear from int8 logits). App `cleanParts`: each connected area is a
  part (leftovers of big pieces, like the whole figure, become parts such as "the rest of the torso"), scraps < 0.1%
  join a neighbour. `findBase`: parts entirely in the lowest 30% of the figure, ≥ 30% of its width, reaching its
  bottom → painted Base. Saved as `mini.parts` (cropped with the photo, in backups). A tap on a part puts the part
  among the sizes as the default (replacing a SAM size within 15%); part taps don't change `prefShift`. On the owner's
  test photo: 22 parts, 45 decodes, ~9 s. Scratch tools: tools/out/parts.js (renders the map), parts2.js.
- v1.4 (2026-12-03): the owner asked to break a part down further and to join parts. A "Parts: ✂ Split / 🔗 Join"
  row shows while parts are shown; a mode sets the tool to 'none' (one finger pans) and taps act on parts
  (`partTap`), tapping the mode again returns to the earlier tool. Split = the worker's guess with ~40 points inside
  the part and looser limits (score/stability ≥ 0.6, cover ≤ 1%), cut to the part, then `cleanParts` with a minimum
  of 3% of the part; pixels in no piece form their own areas; "no smaller parts" if only one area. Join: the first
  part tapped (striped orange) absorbs the others. Undo snapshots now include `parts`. On the test mini: chest -> 6,
  trousers -> 4, greave -> 5 in 2-6 s each.
- v1.5 (2026-12-03): the owner asked for two modes to switch between, one for parts and one for painting, to
  simplify the UI. A 🧩 Parts / 🎨 Paint switch tops the panel (`setMode`; S.mode). Parts mode: tools ✦ Pick (a SAM
  tap whose result goes into `mini.parts` as a new part: `layer: 'parts'` on the queue item and S.last, applyLast
  writes to the parts map, no Keep other colours), ✂ Split, 🔗 Join, ⌫ Remove (`S.ptool`, tapping it again = none),
  plus ✨ Find parts / Clear all and a part count; S.tool is 'none' there (one finger pans); tints show on painted
  areas too. Paint mode: as before, with the palette; tints only on unpainted parts and taps use parts whenever
  there are any (the Show parts tick box and the Split/Join row of v1.4 are gone). Choosing a paint tool from Parts
  mode (e.g. after cropping) switches to Paint. Gotcha: parts buttons share the `.tool` class, so paint-tool code
  selects `[data-tool]`.
- v1.6 (2026-12-03): the owner missed a brush to add a region to a part or erase from one. Parts mode tools are now
  ✦ Pick, 🖌 Brush, ⌫ Eraser, ✂ Split, 🔗 Join (⌫ Remove became the Eraser's tap). Strokes take a `layer`
  ('labels' or 'parts', from S.mode); a parts Brush stroke extends the part it starts on, or makes a new part
  (`newPartId`) when it starts on none; "Keep other colours" reads "Keep other parts" there (only unassigned pixels
  and the stroke's own part change). `brushTool()` gives the brush-like tool in either mode (gestures, cursor);
  `updateToolOpts` shows size / Snap / Keep per tool. During a parts stroke only the overlay is redrawn (`strokeShow`).
- v1.7 (2026-12-03): the owner asked that erasing next to a neighbouring part hand the area to that neighbour, as an
  option. Parts Eraser option "Give to the part next to it" (#give, on by default, shown only for the parts Eraser):
  at the end of a drag, `giveToNeighbours` spreads neighbouring parts (never the part a pixel came from) breadth
  first through what was rubbed out; bits touching no other part stay in none. Taps (remove a whole part) ignore it.
- v1.8 (2026-12-03): the owner found the parts Eraser easily made a lacy mess (a stroke cut into both parts and the
  give-away handed bits back and forth) and asked for a clear "part being edited". Parts Brush / Eraser now act on
  `S.selPart` (tap a part to choose it; highlighted with a dashed orange edge, other parts dimmed; a row shows it with
  ＋ New part and 🗑). Brush: only fills pixels in no part (Keep other parts option removed; changed in v1.9). Eraser: only rubs out
  the chosen part (`st.only`); drag-taps no longer remove whole parts. If nothing is chosen, a stroke picks the part
  under the finger (Brush off any part: a new one). After every parts stroke `tidyParts` merges secondary pieces of a
  part under ~0.02% of the photo into their surroundings and fills small holes enclosed by one part.
- v1.9 (2026-12-03): the owner couldn't brush a new part (the sash) over an existing part (the leg). The parts Brush
  now works like Keep other colours: a stroke takes over areas in no part and the part it starts on, never a third
  part (`start` = the part under the finger at the stroke's start, not the chosen part).
- v2.0 (2026-12-03): the owner couldn't choose a part with the Brush: a tap started a stroke at once. In Parts mode
  the Brush now waits like the Eraser (gesture mode 'wait': a drag past 6 px starts the stroke, a tap goes to
  `partTap` and chooses the part). In Paint mode the Brush still paints from the first touch.
- v2.1 (2026-12-03): the owner wants part setup to be quick (painting should take the time) and asked for AI help
  correcting parts. Two of the three ideas discussed were built:
  - **✨ Tidy edges** (Parts mode, also runs automatically after ✨ Find parts in the same undo step): worker `tidyEdges`
    runs a guided filter per part (guide = photo lightness, the same `makeGuide` as Snap, eps 1e-3, on each part's box
    plus a margin) and gives each pixel to the part with the highest smoothed score (≥0.5, else none), then `tidyParts`.
    On the test mini: outline edge strength 68 → 87.6, ~5,300 px moved, ~70 ms. Guarded by `S.partsVer` (parts edited
    meanwhile → result dropped) and `S.tidyId`.
  - **Scribble to pick** (✦ Pick): drag along something and up to 10 points of the path go to SAM as positive points;
    `keepTouched` keeps the mask pieces the path hits, `scribbleSize` takes the smallest of SAM's 3 masks covering
    ≥85% of the path. Tap still picks. In Pick mode one finger scribbles instead of panning (two fingers move/zoom).
    A scribble along the sash on the test mini gave exactly the sash.
  - Not built: level 2 (AI checks/flags doubtful parts).
  - Gotcha: `$('btn-tidy').onclick = tidyEdgesNow` passed the click event as its `found` argument; wrap in an arrow.

- v2.2 (2026-12-03): the owner's painted mini (on a blurry mat) got background pieces among its parts and some parts
  missed. Find parts now also asks SAM for the **whole figure** (`findFigure`: one decode with positive points at the
  middles of the 10 biggest pieces clear of the photo's edges; the biggest of SAM's 3 masks with score ≥ 0.75, not
  touching 3 sides, holding ≥ 60% of the points). Pieces < 50% inside it are dropped, except base pieces (clear of the
  edges, touching the figure, top in its lowest quarter). The whole base: a decode with points on the base pieces plus
  one just under the biggest (gets the rim), at most 3x their size; with no base piece (tight crop), a point just under
  the lowest foot, mask ≤ the figure and starting in its lowest quarter. **Pass 2**: figure areas no piece covers get a
  finer grid (steps 8 then 4 low-res px), score/stability ≥ 0.6, pieces ≥ 60% inside the figure, max 40 decodes.
  App: `addMissed` makes what's still uncovered into parts (≥ 0.1% of the photo) and spreads smaller leftovers from
  neighbours; the figure mask (`S.figMask`, this photo only via `S.figTok`) goes to Tidy edges, which then leaves no
  gaps inside it. Owner's photo: 12 background pieces dropped, base rim found, 46 → 47 parts, ~12 → ~21 s on desktop.
  Greyscale was considered and rejected: colour is SAM's strongest cue on a painted mini.

- v2.3 (2026-12-03): the owner asked to name parts once they're done. **🏷 Name** (6th Parts tool; the tools are now a
  3x2 grid): a tap opens a sheet with a text box and suggestions (names on this model, its colours, the last 40 names
  used on any model in localStorage `mp-part-names`, DEFAULT_ROLES, a few extras). `mini.partNames` = {part id: name},
  saved with the mini and in undo snapshots; `pruneNames` (in partsChanged) drops names of ids that no longer exist,
  as new parts reuse ids. Join keeps the first part's name (or takes the joined one's); Split keeps it on the biggest
  piece; Find parts and Clear reset them. Names are drawn on the picture in Parts mode at each part's pixel furthest
  from its edge (`nameSpots`, 2-pass distance map). Paint: **🏷 Paint parts by their names** paints each named part
  with the colour of the same name (case-insensitive), adding missing colours. Same name on several parts = a group.
  Bug fixed: a touch tap that opens a sheet was followed by a click on the sheet's backdrop, closing it at once
  (backdrop clicks ignored for 500 ms after opening; this would have hit any sheet opened from the picture).
  Discussed, not built: suggesting names on a new, similar model from a named one (per-part average of SAM's image
  embedding, matched by cosine similarity; colour too for models painted alike). Needs a second photo to test.

- v2.4 (2026-12-03): the owner zoomed in and scribbled along the trim round some chainmail; even the smallest size
  was far bigger than the scribble. Scribbles now (1) ask SAM twice: plainly, then with up to 16 "not here" points just
  beyond the scribble's reach (`t.fence`, at R + 12 screen px from the line; R = 14 screen px in photo pixels); (2) add
  smaller sizes: each piece cut to the reach (`clip`), and a colour wand (`colourWand`: pixels within 2R of the line
  about the colour under it, threshold 1.8x the 80th-percentile spread, 20–60). Default (`scribbleSize`): the smallest
  AI piece covering 85% of the line and at most 3x the reach area, else the smallest cut piece covering 85% (status
  says "kept to your scribble, + Larger for the AI's whole piece"). On the owner's elf, zoomed 5x on the 5 px gold rim
  of the chest emblem: AI pieces 8,174 px and up, default now a 564 px strip on the rim. Sash test unchanged (6,028 px).
  Gotcha: queue items share fields: the Eraser already used `t.plain`, so the scribble's first answer is `t.scribPlain`.

- v2.5 (2026-12-03): the owner asked for Parts as the starting mode and for the Paint palette to stop listing colours
  the model doesn't use (their palette had all the defaults plus their part names). Models open in 🧩 Parts (openMini;
  a crop returns to the mode it started in, `endCrop`). Palette (`shownRoles`): once parts have names, only the colours
  named after parts, then "Other colours:" (painted but no part of that name, or just added with + Colour,
  `S.keepRole`); unused unnamed colours are hidden, not deleted (labels index roles). Naming a part adds a colour of that
  name (`ensureRole`, also run for names given before v2.5). Without names, all colours as before. Switching mode now
  re-fits a picture that hasn't been moved/zoomed (`S.view.fit`), as the two panels differ in height (a ResizeObserver
  was tried: the picture then jumped whenever the "Just painted" bar appeared).

- v2.6 (2026-12-03): the owner asked for each part's starting colour to reflect the photo, in a colour photo. When a
  part name creates a colour (`ensureRole`), `photoPaint` takes the median a/b of that name's parts' pixels within ±5
  of their 60th-percentile lightness (where roleRefs anchors the paint), so a part painted with it renders close to
  the photo; named "≈ <nearest starter paint>" if ΔE < 8, else "Photo colour"; metallic if the name sounds metal
  (METAL_WORDS). A default colour nothing is painted with (no scheme set) takes it too. Grey photos (`colourPhoto`:
  under 10% of the parts' pixels with chroma > 18) keep defaults. Paint sheet: **📷 Photo colour** re-takes it (parts of
  that name, else what's painted with it). `mini.photoPaint` marks colours set this way.

- v2.7 (2026-12-03): the owner asked to adjust colours with the model visible instead of a full-screen sheet. The
  paint editor (`openPaintEditor`) now builds into `#dock` inside `#panel` (`openDock` / `closeDock`; `#panel.docked`
  hides the panel's other children), so the picture stays in view and re-renders as paints are tapped; taps on the
  picture still paint. It starts with a sideways-scrolling row of the palette's shown colours (tap one to edit it
  instead, it also becomes the active colour); the paints are one strip two rows high scrolling sideways (no range
  headings). ✓ Done closes it; switching mode or opening a model closes it too. Opening/closing refits a picture that
  hasn't been moved (`refitSoon`). Other sheets (name, schemes, menu) are still the modal `#sheet`.

- v2.8 (2026-12-04): the owner found Paint mode cluttered with things that belong to Parts. Once the model has parts
  (`hasParts`), Paint mode (`S.byParts`, set by `updateByParts`, run from renderPalette and setMode) hides Tap fill /
  Brush / Eraser and the Snap / Keep other colours row; a tap paints the whole tapped part with the chosen colour at
  once (`paintPartAt`: no AI, no sizes bar, ↶ undoes; outside any part it says to make one in Parts). Without parts,
  Paint mode keeps its tools as before. **🏷 Paint parts by their names** shows only while a named part isn't all
  painted in its name's colour (`namesToPaint`). Note: labels (paint) and parts are still separate layers, so reshaping
  a part in Parts after painting doesn't move its paint; tapping the part again repaints it. (Fixed in v2.9.)

- v2.9 (2026-12-04), three asks from the owner:
  - The paint editor is always shown in Paint mode, under the colours (`#pe`; `openPaintEditor` builds it, renderPalette
    rebuilds it when the chosen colour changes (`S.edRole`/`S.edMini`) or refreshes it (`S.edView`)). The 🎨 Paint… button,
    the active-colour line and the v2.7 dock are gone. Colours are a strip two rows high scrolling sideways (`#chips`).
  - A pixel is only ever in one part (parts is one id per pixel), but paint was a separate layer, so a piece split
    off a red part stayed red after being named. Now paint follows the parts (`paintFollowsParts`, in partsChanged):
    each part is all the colour most of it has, and naming a part paints it in that name's colour (setPartName).
  - White lines around parts in Paint mode were the overlay's part-boundary lines drawn on unpainted pixels (the
    background next to a part). Paint mode now draws only a tint on unpainted parts, no lines. render.js: a painted
    pixel next to unpainted photo ("rim", often half background) gets no highlight or edge detail, so no pale fringe.
    Growing the parts by a pixel wasn't needed.

- v3.0 (2026-12-04), two asks from the owner:
  - **🎛 Mix…** (first swatch of the paints strip) opens a mixer: Colour (hue), Strength and Light sliders with gradient
    tracks plus a hex box; it sets whichever of Base / Shade / Wash / Highlight is chosen, live (`hslToHex`/`hexToHsl`,
    `S.mixOpen` keeps it open across colours). The native colour input is still in the row under the strip.
  - Halos of the old colour around parts (e.g. a light-blue rim outside a wing painted black; Tidy edges didn't fix it):
    `edgeBand` in render.js takes the unpainted pixels up to D px (max side / 280, at least 3) outside the paint
    (BFS from the paint's edge, 8-neighbours). Each gets alpha from how unlike the local background it is (Lab ΔE to
    the average of two photo pixels D+3 and D+6 px further out, from the nearest painted pixel; 6..20 → 0..1), capped
    by the pixel it was reached from (no specks out in the background); a notch (≥ 2 painted 4-neighbours) or a gap
    between two painted parts gets 1. render() then shows alpha × paint (lightness from a pixel 2 px inside the part,
    no highlight) + (1 − alpha) × that background colour. Cached with the refs in paintNow (recomputed when labels or
    which colours are painted change; skipped during strokes). `window.MP_NOBAND = 1` turns it off for comparisons.
    Tested on the owner's elf (blue wing edge against the grey background): the rim goes, no paint spills.

- v3.1 (2026-12-04): **↺ Reset to auto** under Base / Shade / Wash / Highlight, shown while any of the last three has
  its own colour: clears shadeHex/washHex/hiHex (and names) so they follow the base colour again until one is set
  again. The sliders (amounts) are left as they are. The per-slot ↺ Auto in the colour row still resets just one.

- v3.2 (2026-12-04): soft joins between painted parts (the owner saw a pixel staircase and a pale line where yellow met
  charcoal, zoomed in on the grey elf). render(): a painted pixel with a differently painted 8-neighbour gets no
  highlight (l0 capped at the paint's ref, only negative detail, i.e. recess shading, kept) and its colour is the
  3×3 Gaussian-weighted blend of each neighbouring paint rendered with this pixel's own shading (so detail isn't
  blurred). `window.MP_NOSOFT = 1` turns it off for comparisons. Also told the owner: photos are cut to 1400 px on
  import, so crop/zoom on the phone before importing gives the model more pixels (the in-app Crop doesn't).

- v3.3 (2026-12-04): patterns, starting with **◆ Diamonds** (harlequin). `paint.pattern = {kind:'diamond', hex, name,
  size (fraction of the photo's long side), angle, stretch, curve, sx, sy}` on a colour; editor: Pattern section
  (None / ◆ Diamonds + sliders) and a 5th slot **Pattern** that sets the second colour (swatches, Mix…). The second
  colour gets the same shading with auto shade/wash/highlight. render.js `shadeAt`: diamond lattice (checkerboard in
  a = u + v, b = u − v), 1 px blend at diamond edges. **Follow surface**: `surfaceWarp` inflates each area (parts if
  any, else the colour's area) from its outline: distance to the edge D and to the middle line Dr give a local radius
  R = D + Dr; with a circular cross-section the lattice is looked up at p + outward·R·(asin m − m), m = Dr/R, so the
  pattern bunches up towards the edges like on a cylinder; smoothed with a masked box blur (radius = long side/200).
  Computed only when a pattern needs it, cached with the refs. Per part areas, so the leg and base don't merge, but a
  pattern can kink where two parts of the same colour meet (seen on the grey elf's base). Pattern applies to a whole
  colour: for one part, give it its own colour/name.

- v3.4 (2026-12-04): the owner asked for the warp to use everything it can, checks/stripes/scales, and transfers.
  - **Follow folds** (patterns and transfers): `surfaceWarp` also returns fx/fy = the photo's blurred lightness minus
    the area's average, over its spread (±2.5), × long side/250 px, along (0.6, 0.8): the classic displacement-map
    trick, so patterns ripple over the folds in the photo. Same areas as the outline warp (parts, else colours). The
    warp is now computed whenever a pattern or transfer exists (it also gives each pixel's area, `warp.reg`).
  - `PATTERNS` (app.js): diamond, checks, stripes (Width = the second colour's share), scales (rows of circles, lower
    rows on top; Width = the rim in the second colour). Sliders show per kind. Switching kind keeps the colour.
  - **Transfers**: `mini.transfers` [{shape, x, y, size, angle, curve, folds, hex, metal}], in undo snapshots (`tr`).
    js/symbols.js: our own simple SVG paths (heart, lightning, skull, flames, star, crescent) rasterised to masks.
    Paint mode, under the editor: tap a symbol then the picture (`S.trPlace` → `placeTransfer`); the placed ones are
    chips; the chosen one (`S.trSel`) has colour swatches/any colour, Size, Angle, Follow surface, Follow folds,
    ✥ Move (next tap moves it), 🗑 Remove. render.js `drawTransfers`: only on the area under its centre, the symbol
    looked up at the warped position relative to the warped centre, shaded like paint, blended by its alpha.

- v3.5 (2026-12-04): paint panel tidied (the owner found the scrolling annoying). ⭐ Transfers is a third mode tab
  (#tr outside #palette; S.mode 'transfers': no drawing tools, a tap places/moves or picks the transfer under it,
  `pickTransfer`; a dashed ring marks the chosen one in draw()). The paint editor (#pe) has sub-tabs `.petabs`
  Colour | Finish | Pattern | More (S.peTab, kept across rebuilds); Pattern has "Second colour … Change…", which picks
  the Pattern slot and goes to Colour. More: save/unpainted/rename/delete, an Outlines tick box (drives the hidden
  #outlines), Schemes…. Colour chips are one row until they overflow (`#chips.two` = the old two rows). Pattern and
  transfer sliders sit in two columns (`.sl2`). At 400×840 the Colour, Finish, More and Transfers tabs fit without
  scrolling; Pattern still scrolls a little (8 sliders). Smoke test: 91 PASS (tab clicks added).

- v3.6 (2026-12-04): transfers: size slider from 0.8% (was 2%) to 50%, non-linear (same proportion per step, so
  small sizes are easy to set); angle 0–359° (it was already −180…180, but read as half a turn; pattern angle was
  −90…90 and is now 0–359 too, which matters for scales; old values are wrapped). ⧉ Copy duplicates the chosen one
  beside it and turns Move on. With ✥ Move on (button reads ✓ Done), a tap puts the transfer there and a one-finger
  drag anywhere slides it by the finger's movement (gest.mode 'trmove'; one undo step per drag; a second finger
  cancels the slide); Move stays on until ✓ Done. Smoke test: 95 PASS.

- v3.7 (2026-12-04): small parts no longer vanish (the owner drew armour spikes as one part with the Parts Brush; all
  but the biggest spike disappeared on lifting the finger, and erasing a spike small made it go). Cause: tidyParts
  after each stroke gave every island under ~0.02% of the photo (other than the part's biggest) to its neighbours;
  on a phone photo that's thousands of px, bigger than a spike. Now kept: islands of the part just drawn / rubbed out
  (≥ 4 px), any island ≥ ¼ of its part's biggest, and holes the Eraser just made (no longer filled back in).
  Test: tools/spikes-test.js (fails on v3.6, passes now). Smoke test 95 PASS.

- v3.8 (2026-12-04): ⛶ full screen (header button, also on the start screen; hidden where the browser has no
  Fullscreen API, e.g. iPhone Safari). Browsers need a tap to go full screen, so once switched on (localStorage
  `mp-full`) it comes back with the first tap after opening, until switched off with the button. The manifest asks for
  fullscreen when installed (`display_override`). The panel is a fixed 46dvh high in portrait (was max-height, so it
  changed size between tabs; landscape sidebar unchanged). Transfers tab: placed transfers first, wrapping (all
  visible), then ＋ Add, which opens the symbol picker (S.trAdd; shown straight away when there are none); the chosen
  one's Copy / Move / Remove sit under the list. Opacity for transfers (`t.opacity`, alpha × op in drawTransfers) and
  patterns (`pattern.opacity`; shadeAt mixes in that much of the second colour). Fixed the Crescent symbol: its path's
  two arcs were the same half-circle, so it never drew anything. Smoke test 99 PASS; spikes-test now zooms to 1:1 first.

- v3.9 (2026-12-04): experimental **🧠 AI 3D** surface shape ("Shape from: Outline | AI 3D" in the Pattern tab and
  in Transfers; `mini.shape`). js/depth-worker.js runs Depth Anything V2 Small (onnx-community/depth-anything-v2-small,
  q8, ~27 MB, Apache-2.0; Base/Large are non-commercial, don't use them) on the photo shrunk to 672 px: ~7 s on desktop
  CPU. The depth map is kept in `mini.depth` ({w, h, Uint16 data}; dropped on crop and left out of back-ups, then
  worked out again). render.js `depthOffsets`: depth upsampled and smoothed inside the painted areas, slopes scaled so
  the 85th percentile is ~68° (`MP_DSLOPE` 2.5; 0.84 was barely visible, 4 swirled), extra surface length summed out
  from flat / nearest points by a direction-aware chamfer, pattern pushed along it (outline's maths, real shape).
  Tested on the grey render: smoother and seam-free compared with Outline (which bunches at every part edge); mean
  offset 3.6 px v Outline's 4.7. Folds still come from the photo's shading. Bug found on the way: the Pattern tab
  grabbed every .chip in .patsec (now only the kinds row). Not yet tried on the owner's phone (speed there unknown).

- v4.0 (2026-12-04): one colour editor for everything (`colourPane(api)` in app.js: Base / Shade / Wash / Highlight
  slots, ↺ Reset to auto, Mix…, the paints, the chosen colour's row, then the finish sliders Shading / Wash / Edge
  highlight / Metallic in two columns). The ✨ Finish tab is gone (its sliders sit under the colours in 🎨 Colour, as
  the owner asked) and so is the Pattern slot: a pattern's second colour has its own **🎨 Colour 2** tab (shown only
  while there's a pattern; Pattern tab → Change… opens it) with its own shade / wash / highlight colours and finish,
  stored on the pattern (`shadeHex`, `shade`, `metal`…; where unset the finish falls back to the main colour's, shade
  colours to auto). Transfers likewise (`t.shadeHex`, `t.shade`… with TR_DEFS 1 / 0.5 / 0.3): the chosen transfer has
  🎨 Colour and ✥ Place sub-tabs (S.trTab; Place = shape, size, angle, opacity, follow surface/folds).
- v4.1 (2026-12-04): "it downloads the AI models every time I open it". Two causes: (1) transformers.js sends
  progress events while reading a model from its browser cache too, so the app showed "Downloading AI select model
  x%" on every open (it wasn't downloading). The workers now check 'transformers-cache' first and the app says
  "Loading the AI select model (already on this device)…". (2) sw.js kept the jsDelivr files (transformers.js and the
  ~20 MB ONNX runtime .wasm) in the versioned app cache, so every version bump deleted them and they really did
  download again. They now live in 'mini-painter-cdn', which updates keep. Also asks navigator.storage.persist()
  after a first download so Android doesn't evict the models when short of space. A packaged app would bundle all
  of this anyway (see the Play Store idea below).
- v4.2 (2026-12-04): Parts → ⌫ Eraser: a double tap (within 450 ms) on the *chosen* part removes all of it, like 🗑
  (`removePart`; ↶ undoes). A double tap on a part that isn't chosen only chooses it, so choosing can't delete by
  mistake; a single tap on the chosen part shows the hint. Checked in tools/spikes-test.js.
- v4.3 (2026-12-04): ◐ Original held for 1.5 s locks on ("🔒 Original", accent border; a bar fills along the button's
  bottom while holding). Tapping it again, any other pointerdown anywhere (capture listener on document, so the tap
  still does its job) or a key unlocks it. Short holds work as before.
- v4.4 (2026-12-04): the lock now takes 0.8 s (1.5 s was too long), and while locked the picture can be panned and
  pinch/wheel-zoomed (canvas pointerdowns don't unlock; taps and strokes on it do nothing). Anything else (the panel,
  header, the button again, a key) unlocks it.
- v4.5 (2026-12-04): ⋮ → **Save before / after (PNG)** (`beforeAfter()`): the photo and the painted picture side by
  side (one above the other when the photo is more than 1.3× wider than tall), a dark 2% gap, "Before" / "After"
  labels top-left. Full resolution, like Save painted image (no outlines overlay).
- v4.6 (2026-12-04): **projects**. IndexedDB v2 adds a `projects` store: {id, name, category, names[], paint{name →
  spec}, created, updated}; `mini.projectId`. The title screen `#home` (full-screen overlay, z-index under sheets):
  projects grouped by category (＋ New project, ⇄ Transfer…), and a project's view (＋ Add a model, models with
  Open / ⋯ rename-move-delete, the part names with colour dots, ＋ Add a name, 💾 Save colours as a scheme, ⋯ rename /
  category / transfer / delete). ☰ opens it (the old Miniatures sheet is gone); it shows on start when no model is open.
  Sync rules: `saveNow` → `syncProjectFrom` (the model's part names, and the paint of every colour it uses or that
  names a part, go into the project: last edit wins); `openMini` → `applyProjectTo` (the project's colours replace the
  model's colours of the same name, case aside); `importPhoto` starts from the project's colours (+ defaults);
  `ensureRole` prefers the project's colour over the photo's / default; the 🏷 Name sheet lists the project's names
  first with colour dots. S.project = the open model's project; S.importTo = the project ＋ Add a model was pressed
  in. Schemes: "Apply to all minis" became "Apply to the whole project". Back-ups include projects. Models without
  a project go into "My models" on start (`adoptOrphans`). Test: tools/projects-test.js (10 checks).
  Possible next steps: a per-model "keep my own colour" for a name; showing the project in the header.
- v4.7 (2026-12-04): **◐ Blend** (transition), a pattern kind (`pattern.kind 'blend'`, PATTERNS.blend; Colour 2 is
  the colour it blends into, with its own shade etc.). Keys: type 'linear'|'radial', across 'part'|'colour', angle
  (90 = top→bottom), from/to (0…1; to < from reverses), cx/cy (radial centre, fraction of the box), opacity, curve /
  folds (start at 0). render.js `blendAt`: t along the angle between the box's extreme corners, or the elliptical
  distance from the centre (1 at the box edge); smoothstep between from and to. Boxes: `valueBoxes` of warp.reg (each
  part / colour area) and of labels (each colour), worked out in paintNow when a blend is shown. Pattern-only sliders
  (size, stretch, width, shift) hide for blends; From / To / Centre show only for blends.
  Bugs fixed on the way: (1) since v4.6, `ensureRole` put a named colour back to the project's copy on every
  partsChanged, undoing changes not yet saved (now the project's colour is only used for a colour new to the model, or
  once for an unused default colour); (2) the unused-default-colour photo refresh dropped a pattern added meanwhile.
  Test: tools/blend-test.js (6 checks); projects-test has the revert check.
- v4.8 (2026-12-04): a pattern's / blend's **placement is per model**; the project shares its colours, which kind it
  is and linear/radial. `applyProjectTo` keeps the model's PLACE_KEYS (angle, from, to, cx, cy, across, size,
  stretch, ratio, sx, sy, opacity, curve, folds) when the model already has the same kind; otherwise (new model, or
  first time with that kind) it starts with the project's latest placement (the last saved model's). None on one
  model takes it off the project. projects-test: 15 checks.
- v4.9 (2026-12-04): **blend handles on the picture**. With the chosen colour's ◆ Pattern tab open and a blend on
  it, `drawBlendHandles` draws From (main colour) and To (Colour 2) points joined by a line (linear), or the centre
  cross, dashed From / To rings and handles (radial), plus a faint dashed reference box. The box: the whole colour's
  (Whole colour) or that of the part in this colour with the most pixels on screen (Each part; `blendBox`, cached
  per view). Dragging (`blendHit` / `dragBlend`, gest 'blendh', 24 px hit radius) sets angle + from/to (linear: the
  other point stays put), cx/cy (radial centre) or from/to + angle (radial rings; angle is the handles' direction,
  unused by the render for radial). The radial From handle is drawn at least ~26 px out from the centre so both can be
  grabbed. Values may go past 0…1 (−1…2; radial 0…3). Sliders follow (S.patView). blend-test: 11 checks.
- v5.0 (2026-12-04): **a tap in Paint opens the part's colour; copy / paste colours**. Paint mode on a model with parts no
  longer paints the tapped part with the chosen colour (owner's wish): `openPartAt` selects the colour the part is in
  (`partRole`, the majority label) and outlines the part (dashed amber in `updateOverlay`, `S.tapPart`). An unpainted
  part gets a new colour of its own ("Colour N", the photo's colour; or its name's colour if named). The editor's new top
  (`peHead`): the part and its colour (+ how many other parts share it); **This part:** a select to move the part to
  another colour (relabels it; a named part takes that colour's name, as names are colours) or "＋ A colour of its own"
  (`ownColour`: a copy, named after the part, made unique); **⧉ Copy** (the colour's whole spec, blend/pattern and
  Colour 2 included, in `S.clip` + localStorage 'mp-clip', so it works across models) and **📋 Paste** (onto the
  colour; when the part tapped shares it with others: "All N parts" or "Just this part", which goes through
  ownColour). ✎ Rename colour now renames the parts named after it too (before, the old name came back as a colour).
  Paint mode without parts (Tap fill etc.) is unchanged. Test: tools/paint-tap-test.js (11 checks); smoke updated.
- v5.1 (2026-12-04): **linear blend points go where they're dragged; names listed A–Z**. Before, dragging a linear
  blend's From or To turned the line round the box's middle, so the other point swung round too (owner). Only angle,
  from and to affect the paint (t is a projection), so the line's sideways place is now stored just for the handles:
  `P.lx` / `P.ly` (box fractions, default 0.5, set to the midpoint of From and To after a drag). Dragging one point
  leaves the other where it is; a new middle handle (small square, shown when the points are far enough apart) slides
  the whole blend without turning it. Lists of part names are sorted A–Z (`abc`: case aside, numbers in order): the
  Paint colour chips (each group), the name sheet's sections, the project screen's "Part names and colours", and This
  part:. blend-test: 13 checks.
- v5.2 (2026-12-04): **fix: 🏷 Name sometimes renamed the part to a random name instead of showing the list** (owner).
  The browser's click after a tap on the picture landed on the name sheet that had just opened under the finger: on a
  name chip it named the part (only the backdrop was guarded before). Now a capture listener on #sheet drops every click
  in the first 450 ms after a sheet opens from a tap on the picture (`S.tapAt` set in endPtr, `S.sheetFromTap` in
  openSheet). Shows most in landscape or with many names, where the sheet covers the picture. Test:
  tools/name-tap-test.js (landscape phone, 20 taps across a part: 6 renamed before, 0 after).
- v5.3 (2026-12-04): **Remove markings on a part; a wash that shows**. (1) Owner: old decals / freehand (the sun on
  the elf's chest plate) showed through new paint, as paint is shaded with the photo's lightness. Paint → tap a part →
  ☐ **Remove markings on this part** (`mini.clean` {partId: 1}, kept with the model, in undo, pruned with part names).
  `cleanMarkings` (render.js): per part, the commonest lightness (not the median: a marking can be ~half the part), then
  pixels near the part's smooth shading (masked box blur, R ≈ √area / 5; 3 rounds, threshold max(4…7, 2.5 × the
  residual's median)) are "the part"; the rest, grown ~3 px, are filled with the shading round them. D / W are then
  recomputed (`prepFromL`), so no halo. `paintPrep()` gives render / roleRefs / surfaceWarp the cleaned data (cached by
  ticked ids + partsVer). Elf plate: variation inside 50.8 → 10.8. Sharp real detail on a ticked part goes too (it's
  per part, and off by default). (2) Owner: the wash was hardly noticeable. It only touched fine creases (D < 0), which
  the shading had mostly darkened already: wash 0 → 1 changed the paint by 6.8 on average v 32 for shading 1 → 0. Now
  prep.W = the creases + 60% of a 3× coarser dip, minus 2 (photo grain), always ≤ 0; paintPx darkens by
  a = 1 − exp(W · wash · 0.17): auto L = L(1 − 0.8a) − 0.3a · paint L; with a wash colour, towards it by 1.4a. Set per
  pixel through `WV` (module variable) so paintPx's callers didn't change. Wash 1 now changes it 10.8 on average, the
  creases a lot. Existing models look a little darker in the recesses (default wash 0.5). Test: tools/markings-test.js.
- v5.4 (2026-12-04): **✨ Name from project, built but hidden while it's tuned** (shown with `?namer` in the address
  or localStorage `mp-namer` = 1). Parts mode button: names a model's parts from the named parts of the project's other
  models. js/namer.js: `partFeatures` (photo colour, centroid relative to the figure box, area share, box shape, and
  the part's mean SAM image embedding from the worker's new 'partEmb' request), `partDist`, `suggest` (nearest
  reference part per name; conf from the gap to the next name), `tidyPlan` (tiny specks into the neighbour with most
  border; neighbours given the same name that look alike joined). app.js: `storeFeat` keeps a named model's features
  in `mini.feat` (keyed by `partsKey`) on save, so references have embeddings; `featOf` measures a model without them
  from its photo; `nameSheet` (a row per part: picture, name select, tick) and `applyNames` (one undo step). Tests:
  tools/namefrom-test.js (UI, no AI); tools/namer-eval.js (owner's feathered noble: grey one named from the app-painted
  copy, scored on the real painted copy) and tools/namer-backup-eval.js (a back-up's projects, each model named from
  the others). **Not good enough yet**: same kit grey → painted 43% of the area right, ticked ones right < half; the
  owner's Nobles 3/7 and 2/7, elves mostly wrong (different sculpts; names mean different things on each, e.g. "Helm
  Crest" a crest on one and the whole winged helm on the other; "Face" v "Skin"). The owner's back-up is in
  tools/out/backup (git-ignored) and tools/out/team4.jpg is four of their painted team (the main test from now on).
  Next: name a painted model's parts by colour groups (parts in the same paint get one name); line the figures up
  (scale / shift fit on confident matches) before the position cue; stop many parts landing on one reference part.
- v5.5 (2026-12-04): **✨ Name from project tuned and switched on (beta)** (localStorage `mp-namer` = 0 hides it; the
  sheet's title says "(beta)"). Main test now tools/namer-team-eval.js: the owner's four painted team models (cut from
  team4.jpg into tools/out/team-t1…t4.jpg, Find parts saved in tools/out/namer-team.json, `--reuse`), parts named by
  paint colour, each model named from the other three. v5.4: 83% of the area right, ticked 70 right / 12 wrong; v5.5:
  90%, ticked 82 right / 5 wrong. Changes in js/namer.js `suggest`: (1) **colour weight 3** (from 1) in colour photos
  (colour alone scores 89%/96-1 here, but the truth is colour-based, so the other cues are kept for same-colour parts);
  (2) **align**: per reference figure, a scale + shift per axis fitted (2 rounds of weighted least squares) on each
  target part's best match, dropped on an axis whose scale is outside 0.8–1.25 or shift over 0.2 (a reference with a big
  crest squashed a noble to 0.7 and named everything "Feathers"), and kept only if it lowers the area-weighted match
  cost; (3) **group**: in colour photos each part's distances are mixed 50% with the average over the target's parts of
  about its colour (Lab distance < 12). Owner's back-up (different sculpts, mixed naming, 4–7 shared names per model):
  too small to rank settings, but confident wrong ticks fell from 7 to 3. Not done: stopping many parts landing on one
  reference part (no clear need in the team test).

- v5.6 (2026-12-04): **Rename a name across the project.** Owner asked whether renaming should reach the other models
  and keep the colour. Agreed split: giving one part another name (🏷 Name) stays this model only and takes the new
  name's colour (unchanged); renaming the name itself ("Face" → "Skin") is tidying the project's words, so ✎ Rename
  colour (paint editor ⋯ More) now opens a sheet (`renameSheet`) with "Also on the other N models in <project>" (ticked)
  and tapping a name on the project screen opens the same sheet (all models; "Take it out of the project" moved in there,
  it used to be what a tap did). `renameName(p, old, nu, {all, keep})`: saves the open model first, renames in the
  project (`renameInProject`: names list keeps the position, paint key moves), the open model (one ↶ step) and every
  other model of the project in the DB (`renameIn`: part names, the colour / role, photoPaint flags). The colour stays;
  a new name already in use joins the two (labels of old → nu's role, roles shifted), and when both have different
  colours the sheet asks whose colour stays (chips); a join keeps the existing name's spelling. Other models aren't
  undoable (↶ is the open model only). Test: tools/rename-test.js (13 checks).
- v5.7 (2026-12-04): **🖼 Side by side** (project screen, next to ＋ Add a model): one image with the project's models'
  photos along the top and their painted pictures beneath, each pair lined up, all scaled to one height (≤ 1200 px;
  shrunk to stay under 12,000 px wide and 40 M pixels for phones). Sheet `sideBySideSheet`: tick models, ↑ moves one
  left (starts in the order added: ids begin with the time), "Names on the photos", a preview, ⬇ Save image (JPEG 0.92,
  `<project>-side-by-side.jpg`). Other models' painted pictures aren't stored, so `paintedOf(m, p)` paints each
  off-screen: it swaps the model's data into S (`SWAP` keys) for `paintNow(true)` (no draw) and puts it back; that
  part is synchronous, so nothing else sees it. Painted in the project's colours (`applyProjectTo`, as on opening),
  not saved. The open model is copied as it is. Test: tools/sidebyside-test.js (7 checks).
- v5.8 (2026-12-04): **Any colour → the app's sliders.** Owner: the custom colour opened an in-between window and its
  sliders weren't at the current colour. That was the phone's own picker (`<input type=color>` in colourPane's top row:
  Android opens a preset grid first, and its "More" sliders don't start at the value). Now that round rainbow button
  (`.ce-color`, a button) opens the 🎛 Mix sliders (same as the Mix… swatch), which start at the current slot's colour
  (`mixFrom`) and follow paints / slots / colours picked while open. The hex box got `type="text"` (it was unstyled
  white). The paint-library "＋ Add a paint" sheet (`#np-hex`) still uses the phone's picker. Test: tools/mixer-test.js.
- v5.9 (2026-12-04): **Schemes no longer wipe colours.** Owner: parts on one model and not another lost their colour
  after changing and saving schemes on another model. Causes: `applyScheme` set `mini.paint = clone(sc.roles)` (every
  colour the scheme lacked was deleted: those parts showed the bare photo), and Update set `sc.roles = clone(m.paint)`
  (the scheme lost other models' colours, and took this model's unused starter colours, which then overwrote real
  ones elsewhere). Now: applyScheme replaces only the scheme's colours (case aside; pattern placement stays the model's,
  `withPlace`); `updateScheme` merges the model's `usedPaint` (painted somewhere or naming a part) into the scheme;
  Save as new scheme saves `usedPaint` too (all colours if it uses none). A model that lost a colour gets it back from
  the project's colours when opened, if the project has it (applyProjectTo). Test: tools/scheme-test.js.
- 2026-12-04 (no app change): **Name from project on the owner's painted Nobles: what limits it.** Owner reported poor
  suggestions for a new painted Noble (1000083245) and sent tools/out/backup/backup5.json (git-ignored). Nobles project:
  two unpainted models of other sculpts (1000083207, 226; warm lamp light, so their photos aren't "grey" by chroma)
  and two painted ones (1000083246, 245). tools/namer-backup-eval.js (now `ONLY=` / `REFS=` regexps): 245 from the
  other three 6–7/13 parts right (66% of the area), 246 8–9/14; with only the painted model as reference about the same.
  Tried and dropped (no gain, every variant within one part): comparing a painted model with an unpainted reference's
  app colours (the owner's app colours differ from the real paint, e.g. Feathers / Feathers 2 swapped between photo
  and app) or counting its colour as unknown. Spotting unpainted references does work: parts painted unlike colours in
  the app look alike in an unpainted photo (Lab a/b gap 3.9 and 10.1 v 19 and 21 for painted) if ever needed.
  The remaining mistakes are between names of one paint colour whose meaning differs between models (on 246 one
  orange shoulder pad is "Shoulder Pads", the other "Symbol"; yellow "Armour" v "Ribbon"; "Feathers" the yellow one on
  245 and a small orange one on 246) and parts Find parts merged: on the owner's photo of 245 one part held the helmet,
  face, chest and left glove. Next idea if wanted: on a painted photo, split a found part where it holds clearly
  different paint colours (care: shading / highlights within one paint).
- v6.0 (2026-12-04): **Find parts splits parts by paint colour on painted photos** (js/colsplit.js, called in
  `onParts` after `addMissed`, before Tidy edges). Owner: on their painted Noble one found part held the helmet, face,
  chest and left glove. `splitByColour(img, parts, n)`: gate `paintSpread` (area-weighted spread of the parts' mean
  Lab a/b about the median) ≥ 12: owner's unpainted 3.9 / 5.5 / 11.2 (on a coloured mat), painted 12.7–23. Then each
  part ≥ 2 × max(300 px, 0.4% of the figure): k-means (k = 2) on [L/2, a, b] of a 3×3-smoothed Lab; split only if the
  centres are ≥ 16 apart, under 30% of pixels sit in between (a gradient = shading), `unlikePaints` (other hues ≥ 30°
  with both chroma ≥ 12, or a dark neutral ≤ 0.45 × the other's chroma and darker beside a colour ≥ 14: a highlight
  keeps its hue and is lighter), and each colour has a connected area ≥ 10% of the part; small areas join the area
  they touch; up to 3 levels. Tried first without `unlikePaints`: copper pads' metallic highlights split off. Results
  (tools/colsplit-eval.js on saved parts): noble-new face and glove off the helmet part; owner's 245 braid off the
  ribbons; team models 0–3 splits each; unpainted models none. ~0.2 s. Doesn't split one paint's black helmet from
  black chest (same paint), nor the grass from the black rim (textured grass). Test: tools/colsplit-test.js.
- v6.1 (2026-12-04): **Schemes on the project screen; schemes shown as colours.** Owner asked for the schemes in the
  project screen and for the schemes lists to stop listing every part name. Project screen: a "Colour schemes" section
  (the ones on this project's models first, "On N models here"), each with "Apply to all models"
  (`applySchemeToProject`, shared with the Schemes sheet's "Apply to the whole project"; project colours now replaced
  case-aside), and "💾 Save the project's colours as a scheme" moved there. Schemes sheet and project screen show a
  scheme as all its colours (`schemeDots(roles, true)`: wrapping swatches, each named in its title) with the buttons
  in one row underneath. Test: tools/scheme-test.js (10 checks).
- v6.2 (2026-12-04): **Each project has its own schemes.** Owner wasn't sure whether editing or deleting a scheme on
  one project changed another (it did: schemes were global). Now a scheme has `projectId`; `schemesOf(p)`. The Schemes
  sheet (titled with the project) and the project screen list only that project's; new, saved-from-project and
  imported (file, #scheme= link) schemes go into the open project. Scheme ⋯ menu (also on the project screen now):
  "⇄ Copy to another project…" makes an independent copy (new id). Deleting a project deletes its schemes; moving a
  model to another project drops its `schemeId` if that scheme isn't there; Transfer to a new project copies the
  schemes (tick box). Old shared schemes (`adoptSchemes`, in `loadLibraries`, so also after restoring an old backup):
  a copy in each project whose models use it (those models remapped to their copy), else the project its name holds
  ("nobles black and purple" → Nobles; a trailing s ignored), else unused → every project. On backup5: the dragons
  scheme → My models, the three nobles schemes → Nobles. Test: tools/scheme-test.js (15 checks).
- v6.3 (2026-12-05): **Mode tabs stand out; models with parts open in Paint.** The chosen tab (Parts / Paint /
  Transfers) is filled in the accent colour with dark bold text, the others dimmed (was a thin underline). `openMini`
  opens a model in 🎨 Paint when it already has parts (`m.parts` not all 0), a fresh photo still in 🧩 Parts.
- v6.4 (2026-12-05): **Edge flames** transfer (owner: flames like the black licks freehanded on an Ork's yellow shoulder
  pads, along the edges of parts). js/edgefx.js (pure): `edgeField(reg, w, h, region, ax, ay, span, maxD)`: the edge
  pixel of the area nearest the anchor (the anchor can be just off the part; app.js snaps to the nearest painted pixel
  first), distance along the edge from it (Dijkstra over 8-connected edge pixels, signed by the first step across the
  normal), then inwards (each pixel takes its nearest used edge pixel, true distance; Float64: a Float32 store rounded up
  and re-queued pixels for ever), s = that edge pixel's s + the offset along its tangent, then box-blurred (not across
  the seam) — without these two the flames had jagged steps. `flameCover(d, s, H, P, lean, vary, half, join)`: tongue k
  every P along the edge, length H × uneven factor (tapering at the stretch's ends), half-width 0.23 (1−r)^0.9 spacings
  (separate licks; first tries with tongues as wide as the gaps read as yellow flames on black), centre line curls with
  lean and wavers; join adds a flare into a solid band. A transfer {shape:'edgeflames', x, y, size (height), span
  (share of the area's whole edge; ≥ 1 all round), width (spacing / height), lean, vary, join, opacity, colour like
  other transfers}; render.js draws it over the field's pixels, shaded like paint (no surface warp: the edge carries it).
  `edgeTransfer` (app.js) caches fields per warp (WeakMap; key area, anchor, stretch, height; ≤ 24 kept). ✥ Place tab for
  it: Height, Along the edge, Spacing, Curl, Uneven, Joined, Opacity. Speed: 2000 px photo, all round a big part, 5%
  high: field 0.34 s once, then 0.1 s a slider change (Height / Along the edge recompute the field).
  Test: tools/edgeflames-test.js (9 checks; makes its own picture).
- v6.5 (2026-12-05): **Edge flames skip small bits; longer isn't wider.** Owner: flames should ignore small features in
  their way (spikes, bullet holes), and lengthening them shouldn't widen them. (1) `edgeField(…, skip)`: the field is
  worked out on `closedMask` (the area closed by skip px: grown then shrunk with chamfer distances, then enclosed holes
  up to (4·skip)² filled), so notches up to ~2·skip wide are bridged and the flames run on behind spikes / rivets /
  holes; only the area's own pixels are returned, so the bits aren't painted. Slider **Skip small bits** (`t.skip`,
  share of the photo's long side, default 1%, 0 = Off). (2) Spacing is now `t.gap` (share of the photo's long side,
  log slider 0.3–12%) instead of v6.4's `width` (× height; converted when the transfer is opened: gap = width × size),
  so Height only changes how far in. New **Thickness** (`t.thick`, 0.3–2: the tongues' half-width × it, capped at
  touching). Speed: 2000 px, all round a big part, skip 1%: 0.45 s for the field. Test: tools/edgeflames-test.js (12).
- v6.6 (2026-12-05): **Shading is only the shadows.** Owner: the Shading slider also exaggerated the highlights. paintPx
  used `pt.shade` for both sides of the reference lightness. Now the lit side scales with Edge highlight:
  (highlight / 0.35)^0.7 (× 1.45 for metal, as Shading had), so at the default 35% it's exactly as before (checked
  against v6.5: same averages); Shading 30–150% leaves the lit side alone; Edge highlight 0% = no brightening (lit side
  ≈ the flat paint), 100% near white on the brightest parts. Edge detail (d) still also follows Edge highlight.
  Test: tools/finish-test.js (4 checks).
- v6.7 (2026-12-05): **Wash and Shading reworked to act like real paint.** Owner: shade and wash had almost no effect
  on some pictures (tested on a smooth-skinned painted orc photo). Measured on the owner's 6 models: the wash changed
  smooth areas (50-80% of each part) by exactly 0, and only darkened creases, by how dark they were in the photo (strong
  black lines on contrasty photos, nothing on softly lit ones); Shading 30% vs 150% often moved a part by only 2-5 of
  255 because it's relative to the photo's own shadows. Real painting: a wash (GW "Shade" paints) is a thin see-through
  coat over everything: it darkens and tints the whole area a little and pools in the recesses, can't lighten, and
  barely shows on a dark paint. Now (render.js paintPx): thickness = wash × (0.3 + 2 × pool), pool = (1 − e^(WV/wk))^1.6,
  wk = the colour's own 90th-percentile recess depth (`roleRefs` returns refs.lo / refs.wk, computed with the refs);
  the colour is multiplied in linear RGB by the wash's filter^th (a chosen wash colour: √ of its linear RGB, so the
  deepest pools at 100% reach it over white; auto: wash ÷ base, so it darkens every paint by the same share), then
  20%×(1−e^−th) of the wash colour mixed in Lab (pigment). Checked on the owner's models: the white feathers (dark grey
  wash at 100%) go light grey with dark recesses; at full filter strength they went mid grey (too much).
  W is half creases, half a blurred copy (soft pools, not speckles). Edge highlight is applied after the wash (as a
  painter re-highlights). Shading: s = 1 + (shade − 1) × sg, sg = clamp(0.45 / (1 − lo/ref), 1, 3), lo = the colour's
  10th-percentile lightness, so 100% is unchanged and the slider has room on parts with shallow shadows.
  Effect: the default 50% wash now darkens smooth areas ~10%, so models look a little darker and richer than before;
  pale washes on dark paints no longer turn the recesses that colour (only ~20% of its pigment). Speed unchanged
  (~40 ms for a 0.9 MP render). Test: tools/finish-test.js (8 checks).
- v6.8 (2026-12-05): **Shading = how much of the part turns the shade colour.** Owner (after v6.7's wash): "It should be
  the colour it goes and the amount should control how much area is coloured that colour". paintPx: c = 0.5 × Shading
  (× 1.2 for metal, max 0.95) is the share of the part shaded; each pixel's rank q in its colour's lightness (`refs.cdf`,
  from roleRefs' histogram, interpolated) of 0.35 × its lightness + 0.65 × the lightly blurred lightness (prep.B, set per
  pixel as QV like WV; −1 in the edge band = use l0), so it follows the forms, not grain; weight = smoothstep((c − q) /
  0.75c): the darkest quarter of the share is the shade colour (auto: the paint at 30% lightness, 20% for metal), fading to
  the paint at q = c. Pixels darker than the colour's 10% darkest (lo) also × (1 − 0.5(1 − l0/lo)) (deep shadows). The lit
  side (above ref) is computed first, the shade mixed over it, so 150% (75%) can reach past the usual tone. Removed v6.7's
  `sg` slider scaling (ranking is per part anyway). Label "Shading (area)". At 100% the shadows are a bit darker than
  v6.7 (finish test: 45 → 37 on the darkest quarter); on the owner's models the look barely changed except the white
  feathers (Shading 150% with a black shade colour: now three quarters black). Transfers get their area's cdf / lo.
  Tests: finish-test (9; new: the share near a chosen shade colour 0 / 9 / 19 / 30% at 0 / 50 / 100 / 150%);
  edgeflames-test now paints the pad with Shading 0 (its gradient's lower half was shade-dark, hiding the flames).
- v6.9 (2026-12-05): **Leaving a model after changing colours asks about the scheme.** Owner: changes could be lost if
  you forget to save / apply the scheme. (The model's own colours were never lost: saved as you go, and the project's
  colours follow it, so other models take them when opened; what wasn't kept was the saved scheme.) `leaveCheck()`
  runs before ☰ (to the project screen), the project screen's Open (another model) and adding a photo. It asks only if
  a colour the model uses differs from `S.leaveSnap` (each name's paint when the model was opened or last asked: the
  project's, then the model's; pattern placement ignored). Colours given automatically (naming a part: the project's,
  the photo's or a default colour, in ensureRole / openPartAt) are re-baselined (`leaveBase`), so setting up a new model
  doesn't ask. Sheet "Keep your colour changes?": tick boxes Update the scheme “X” (if the model has a scheme and differs
  from it) or Save them as a new scheme (+ name, default the project's name), and Put them on the other N models in the
  project now (unticked; the model's used colours by name, pattern placement kept, models put on the saved scheme);
  Save / Don't save / Stay here (✕ = stay). Nothing to offer (on its scheme already and no other models) = no question.
  Older tests set `window.MP_NOLEAVE` (addInitScript) to skip it. Test: tools/leave-test.js (15).
- v7.0 (2026-12-05): **Project screen colours; colour order; unused colours; ❔ Unnamed.** Owner asked for four things.
  (1) Each scheme on the project screen shows its colours as 30 px swatches (`schemeSwatches`); a tap opens
  `schemeColourSheet` (the usual `colourPane` on `sc.roles[name]`, ‹ › step through the scheme's colours, saved to the
  scheme as you go). Tick box (on when models use the scheme) "Also change it on the N models using this scheme": on
  closing (Done, ✕ or another sheet: new `S.sheetOnClose` hook in closeSheet / openSheet, which the v6.9 leave question
  now uses too) the changed colours go into the project's colours and those models (open model re-rendered, leave
  snapshot re-baselined). (2) Hold a colour ~0.4 s (scheme swatches or the "Part names and colours" chips) to lift it,
  then drag (`dragSort`: pointer events; a non-passive touchmove stops scrolling once lifted; a swipe before that
  still scrolls; the click after a drop is ignored). The order is the project's: `p.order` (names, lower case),
  `byOrder(p, a, b)` (then A to Z), used by the project screen's lists and the palette under a model (was A to Z).
  (3) `usedNames(ms)`: colour names painted on any of the project's models; scheme swatches and name chips of others get
  a red outline (.unused). (4) 🧩 Parts → ❔ Unnamed (`S.unnamedOnly`, #btn-unnamed in the parts options): parts
  without a name striped pink, named ones darkened; the parts count adds "N unnamed". Test: tools/project-colours-test.js (14).
- v7.1 (2026-12-05): **Brush from inside a part; transfers per scheme; grouped colours.** (1) 🧩 Parts → Brush: a
  stroke started inside the chosen part used to do nothing with "Keep other parts" on once ✨ Find parts had covered
  everything (it could only take the part it started on, i.e. its own, plus areas in no part). `strokeMay` now lets such
  a stroke take over the first other part it goes into (`st.next`), and no third one. (2) A transfer can belong to a
  scheme (`t.scheme` = scheme id): shown (paintNow, list, taps) only while the model is on that scheme; deleted scheme =
  shown always. New transfers go with the model's scheme (if any); each transfer's row has "Only with “X”" /
  "With every scheme". Saving the colours as a new scheme (Schemes → new, or the leave question) copies the transfers
  shown only with the old scheme to the new one (`trCarry`), so nothing vanishes. Patterns already followed schemes (part
  of a colour's spec). (3) Groups: `p.groups` (lists of lower-case names). On the project screen's names: hold and let go
  (`dragSort`'s new onHold: held, not moved) or shift-click selects; with any selected a tap selects too; a bar shows
  "N selected", 🔗 Group (2+ selected, not already one group; merges groups they're in) and Break up group (any selected
  in a group; colours stay), ✕ clears. Grouped chips get an underline in the group's colour. A change in the paint editor
  is copied to the group (`groupTick` in requestPaint diffs the colour against `S.grpSnap`, only within 800 ms of an
  input in #pe or a blend handle drag, so schemes put on, ↶ etc. aren't copied): only the keys that changed
  (`diffCopy`; a pattern of a new kind comes whole, placement stays theirs), on the model's colours and the project's
  colours not on this model (others take them when opened). The scheme colour sheet does the same in `sc.roles`. Editor
  headers say "🔗 Grouped with …". Renames / taking a name out update the groups; ⇄ Transfer copies them. Also: the click
  after a hold is now eaten in dragSort itself (a quick tap on another chip straight after counts).
  Tests: tools/brush-transfers-test.js (11), tools/groups-test.js (21).
- v7.2 (2026-12-05): **Tap a name on the project screen = change its colour.** The owner expected a tap on a name under
  Part names and colours to show its colour (it opened Rename; the editable scheme swatches are further down).
  `schemeColourSheet(null, p, name)` now edits the project's own colours (`p.paint`, saved with saveProject), ‹ › through
  them, "Also change it on the project's N models now" (ticked) applies on close; ✎ Rename or take out of the
  project… is in the sheet; a name without a colour still opens Rename. Test: tools/project-names-test.js (8, phone touch).
- v7.3 (2026-12-05): **Reorder and group in the Paint tab too.** The owner kept v7.2 (tap a name = its colour) and
  asked for the project screen's hold-and-drag order and grouping on the colours under a model's picture. The
  selection bar is now `groupUI(p, sel, box, tip, after)`, used by both (project screen: `S.nameSel`; palette:
  `S.palSel` per model, bar `#pal-grp` after #chips, rebuilt with renderPalette; with any selected a tap selects instead
  of choosing). `dragSort` is attached to #chips once (module level; callbacks use the current model). `setOrder` now
  keeps the reordered names in the places they had among the project's other colours (a model's or a scheme's colours
  no longer jump to the front) and re-renders the project screen only if it's showing. Test:
  tools/palette-groups-test.js (13, phone touch).
- v7.4 (2026-12-05): **🖼 Side by side: schemes as rows.** The sheet has "Show" chips: 📷 Original photo, 🎨 Current
  colours (as before: each model's own, in the project's colours) and each of the project's saved schemes; models across,
  one row per pick (`sideBySide(grid, cols, rows, names)` now draws any grid: column labels top left of the first row,
  row labels bottom left of each row's first picture; rows can differ in width). One model ticked: the picks go side by
  side (a row per model); ⇄ Swap rows and columns flips either way. `paintedOf(m, p, sc)` paints a copy in a scheme
  (`applyScheme` on a copy of roles/paint, so its transfers for that scheme show; the open model reuses S.orig/S.prep and
  isn't changed). Pictures cached per model and row. Test: tools/sidebyside-test.js (13).
- v7.5 (2026-12-05): **Title screen; no keyboard popping up when naming.** (1) `#title` (index.html, over #home, under
  sheets): Mini Painter, "By SirSpoon" (small caps style like BludBowl), ▶ Open last project (the last model, still
  loaded behind it as before, so it's instant; else the last project's screen; greyed out with no projects; its second
  line says which), 📁 Projects, ⚙ Settings (a sheet, "Nothing here yet"), version. Shown at every start (`openTitle`);
  ⌂ on the projects list comes back to it. Tests set `window.MP_NOTITLE` (with MP_NOLEAVE) to skip it. (2) Keyboard: on a
  phone held sideways the 🏷 Name sheet's name box opens over the picture, right under the finger that tapped the part,
  and the browser's mousedown that follows a touch focused it (keyboard up when you wanted to tap an existing name). The
  v5.2 guard against the tap landing on a newly opened sheet now also stops mousedown / mouseup, not just click
  (confirmed: focused without it, not with it). New project no longer focuses its name box. Test: tools/title-test.js
  (11, phone touch incl. landscape). name-tap-test and scheme-test can fail once when run alongside the AI smoke test
  (timing); they pass alone.
- v7.6 (2026-12-05): **Model cards show the model as it looks.** The project screen's colour dots were the first 10
  of all a model's colours (starter colours it never used included) from its saved copy, which only takes the
  project's colours when opened: so every Ork showed the same row. Now `modelLook(mm, p)` (a copy with `applyProjectTo`;
  the open model as it is) → `lookDots`: the colours it uses (`usedPaint`), in the project's order. The picture is a
  painted thumbnail (`m.pthumb`, with `m.pthumbKey` = `lookKey`: a hash of the used colours, transfers shown, scheme):
  saveNow makes it for the open model from S.outCv (`S.outFor` says which model S.outCv shows; in SWAP); the project
  screen shows it when its key matches, else the photo while `freshenThumbs` paints it again in the background
  (`paintedOf`, one by one; saved on the DB copy, only those two fields). The projects list uses it too. Also fixed:
  ↶ after putting a scheme on now puts the model back on its old scheme (pushUndo keeps schemeId/Name); that was why
  scheme-test failed now and then. Test: tools/model-cards-test.js (6).
- v7.7 (2026-12-05): **Project screen keeps its scroll; title screen first.** (1) openHome drawing the same view again
  (after a colour sheet, rename, group…) keeps `#home`'s scrollTop (restored in a microtask once drawn), and the old
  screen is only cleared once the new one is ready (no blank flash); another view starts at the top. (2) The title
  screen showed only after the libraries and the last model had loaded (the empty stage / projects list showed first).
  `#title` is now visible in index.html from the start; its Open last project / Projects buttons are disabled until
  `openTitle` runs; `MP_NOTITLE` hides it at module start. Tests: project-names-test (+2: scroll), title-test (+1: the
  title is showing at DOMContentLoaded).
- v7.8 (2026-12-05): **The Army Painter paints; Speedpaints with 3 colours; snap to paints.** The owner asked for the
  colours from The Army Painter's downloadable posters ("not going to sell this for now, so let's get these in").
  `js/paints-tap.js` (`BRAND_PAINTS`, `builtin: true`, after the starter and my paints in `S.paints`): Warpaints
  Fanatic 162, Fanatic Metallics 18 (metal), Fanatic Washes 17, Fanatic Effects 13, Speedpaint 2.0 89 (`contrast: true`
  with `shadeHex` / `hiHex`: the three faces of each paint's swatch cube on the poster). How they were sampled:
  tools/posters/README.md. Paint editor (`colourPane`, so also Colour 2, transfers and the project screen's colour
  sheet): a range chooser above the strip (All paints / each range; `mp-range`), "Speedpaint: 3 colours" (`mp-tri`,
  default on; shown when the range has Speedpaints): a Speedpaint as base also sets shade and highlight, marked with
  `p.tri` so the next ordinary base paint puts them back on auto (a shade chosen by hand stays); "🎯 Snap to paints"
  (`mp-snap`, default off): Mix… and 📷 Photo colour give the nearest paint of the range shown (`nearestPaint`, CIE Lab
  distance); and a 🎯 button beside the colour offering the nearest paint whenever the colour isn't one of the paints
  shown. Colours a new model gets automatically still come from the starter paints. Built-in paints aren't in backups
  or the Paints screen's list. Test: tools/brand-paints-test.js (14); palette-groups-test now scrolls a chip into view
  before touching it (the taller editor pushed the chips off-screen).
- v7.9 (2026-12-05): **Speedpaints checked against the poster's painted heads.** The owner asked whether applying a
  Speedpaint would look like the poster's example, and whether the metallic ones look metallic. Test: the app paints
  the poster's own sculpt (its photo painted with Blinding Light, near white, as the photo) with each Speedpaint, and
  compares with the poster's photo of it (tools/posters/README.md, "Checking the look"). v7.8's cube colours were far
  off (mean ΔE 13.6; light paints like Runic Grey look much paler on the model than on the cube, metallics came out dull
  olive/brown). Now the three colours are measured on the painted heads (lightness bands 5-20 / 50-70 / 90-98%), and
  choosing a Speedpaint (with "3 colours") also sets the finish: shading 80%, wash 25%, highlight 70% (metallic 30%)
  (`CONTRAST_FIN` / `contrastFin`): ΔE 2.9. The finish it had is kept in `p.triFin` and put back by the next ordinary
  paint (sliders moved by hand meanwhile stay). Metallic ones: the metallic finish gives the poster's sharp glints (local
  contrast 44.6 v the poster's 42.6). Tuned on one studio photo of a near-white model; the owner's photos may differ.
  Comparison sheets: tools/out/speedpaint-check-*.jpg (not committed: they hold the poster's photos). Test:
  brand-paints-test (17).
- v8.0 (2026-12-05): **🎨 Paints / ⚡ Speedpaints, either or; Snap covers shade, wash and highlight.** The owner: with Snap
  on, do the other colours change to real paints when the base changes (they didn't: they stayed auto), and "the normal
  paints and the Speedpaints need to be either or and not mixed up" (a Speedpaint could be picked for a normal paint's
  shade, and "All paints" mixed both). `colourPane`: a Paints / Speedpaints switch (`kind`, from the colour: `p.tri` →
  Speedpaints; it follows the colour when that's changed from elsewhere, `seenTri`). Paints mode lists ordinary ranges
  only; Speedpaints mode only Speedpaints (no range chooser or Snap: Mix…, 📷 and 🎯 always give the nearest Speedpaint).
  A Speedpaint always brings its 3 colours + finish (the "Speedpaint: 3 colours" tick box and `mp-tri` are gone); while a
  colour is on one, Shade / Wash / Highlight are disabled. Switching to Paints changes nothing until a paint is chosen.
  Snap (`snapAuto`): shade, wash and highlight that would be auto become the nearest paints to their auto colours
  (`autoColours`; the wash from ranges named *Wash*, so the Fanatic washes), listed in `p.snapK` so they follow every
  base change; shown as "🎯 name" (not as chosen by hand: no ↺ Reset row); Snap off puts them back on auto at once; one
  chosen by hand leaves `snapK` and stays. Test: brand-paints-test (23).
- v8.1 (2026-12-05): **🎯 Snap all colours of a scheme to paints.** The owner asked for it "so they could be done in one go".
  A scheme's ⋯ menu (Schemes sheet and project screen) → `snapSchemeSheet`: 🎨 Paints (a range, and "Shade, wash and
  highlight too", default on) or ⚡ Speedpaints; a preview list (each colour: now → the paint it becomes, with its shade /
  wash / highlight; "already paints" when nothing changes), then "🎯 Snap N colours"; "Also change it on the N models
  using this scheme" (default on; and the project's colours; ↶ undoes it on the open model). `snapSpec(spec, kind, list,
  slotsToo)`: Paints: base → nearest paint of the range (metallic to metallic, if the range has any), a hand-picked
  shade / wash / highlight that isn't a real paint → the nearest one (wash from the washes), the auto ones snapped
  (`snapAutoSpec`, as Snap does), a pattern's second colour too; a Speedpaint colour → the nearest ordinary paint (its
  finish back). Speedpaints: each colour → the nearest Speedpaint (`speedOn`). The Speedpaint / snap code moved out of
  `colourPane` into `speedOn`, `speedOff`, `snapAutoSpec`, `ordinaryPaints`, `washPaints` for this. Test:
  tools/snap-scheme-test.js (13).
- v8.2 (2026-12-09): **✂ Split along a drawn line** (GitHub issue #1). In ✂ Split, a tap still asks the AI; a drag now
  draws a line and cuts the parts it crosses there (`cutPartsAlong(P, w, h, path)`, `cutParts`). Each end of the line
  carries on straight (direction from ~6 px back) until it leaves the part it ends in, so the line needn't reach the
  edges. The line is rasterised 4-connected; for each connected piece of a crossed part, the bits either side become
  parts (the biggest keeps the id and name, the others get free ids, unnamed); slivers under 0.5% of the piece and the
  line's own pixels go to the neighbouring side. A line that separates nothing changes nothing (no undo step). Test:
  tools/cut-test.js (8).
- v8.3 (2026-12-09): **More transfers** (GitHub issue #4): ◆ Diamond, Teardrop, Orc skull (tusks, angry eye slits), Elf leaf,
  Elf rune (a stroked path: symbols can now have `sw`, a stroke width, instead of a filled `d`), Elf star (16 points), and
  numbers in three styles (Number, serif, stencil: `text` = a CSS font; the transfer's own `t.text`, up to 4 characters,
  typed in ✥ Place → Number; masks cached per text; the stencil has a bridge cut across its middle). "Ultra" from the issue
  was left out: the stylised omega is a Games Workshop chapter badge (CLAUDE.md: no GW logos). Test:
  tools/transfers-more-test.js (14).
- v8.4 (2026-12-09): **Primer under the paint** (GitHub issue #2: colours on grey photos "a bit too garish… maybe simulate a
  darker primer coat first"). `m.primer` ('white' | 'grey' | 'black'; unset = grey on a grey photo, white on a colour
  photo, `primerOf`), shown in the paint editor's ⋯ More as three chips. In `paintPx` (`pt.primer` 0 / 0.5 / 1, also on
  Colour 2 and transfers): highlights climb 40%·pr less far, L × (1 − 0.1·pr), chroma × (1 − 0.3·pr) and a further
  (1 − 0.5·pr·darkness below the paint's L), so shadows go duller. On a lit grey sphere, red #c02020: chroma 61 → 51
  (grey) → 41 (black), mean L 38 → 35 → 32. In `lookKey` so thumbnails follow it. Test: tools/primer-test.js (4).
  (finish-test and markings-test fail the same 3 checks before and after on a made-up photo: they need the owner's elf.)
- v8.5 (2026-12-09): **Importing photos** (GitHub issue #5) and an **Ω Omega** transfer (#4 follow-up: the owner pointed out a
  Greek letter is fine; it's the plain letter in a serif font, `fixed: 'Ω'`, not a chapter badge). (1) After an import a
  sheet asks for the name (`nameNewSheet`; tests skip it unless `MP_ASKNAME`, as they set MP_NOTITLE). (2) `#file-photo`
  takes several files: all into the same project (`importPhoto(…, noOpen)` for all but the first), named together
  ("Orc" → Orc 1, Orc 2…; empty keeps file names). (3) ⋮ → ✎ Rename this model. (4) `closeSheet` blurs the focused element
  (the phone keyboard stayed up after typing a name). (5) ⋮ → ⭘ Outline the model (tool 'lasso', `#lasso-bar`): a loop
  drawn round the model is `mini.keep` (0..1 points, ≤ ~400); `clipToOutline` (start of `partsChanged`) clears parts and
  paint outside it after every change; shown darkened while the tool is on; in undo; moved by Crop. (6) Crop: in Parts
  mode with ✦ Pick on, a crop drag became a scribble (the pick check came first): crop and lasso are now handled first in
  pointerdown. Crop starts with a box at 5% in; its corners (28 px) drag, inside moves the box, outside draws a new one,
  a tap puts the default box back. Test: tools/import-test.js (12).
- v8.6 (2026-12-09): **Each pattern colour fades into another** (GitHub issue #3: "each of the two colours in a pattern could
  have their own transition… careful the UI is still easy"). `p.fade` (Colour 1) and `p.pattern.fade` (Colour 2):
  `{ hex, name, metal, angle (90), from, to, shade/wash/highlight… }`, only for pattern kinds other than blend. UI: a
  two-chip switch at the top of 🎨 Colour / 🎨 Colour 2 (`fadeSec`): the colour itself, or ◐ Fades to (made on first
  choice as a ±25%-lightness version), which shows Angle / From / To, ✕ No fade, and a normal colour pane for the fade's
  paint and finish. Render: `fadePx` (pattern branch of `shadeAt`, unwarped pixel position) uses `blendK` (factored out of
  `blendAt`) across each part's box; the boxes are made when any fade exists. Test: tools/fade-test.js (8).
- v8.7 (2026-12-09): **Take a colour out of a scheme** (GitHub issue #6, "can't delete colours from scheme"). The project
  screen's scheme colour sheet (`schemeColourSheet`, opened by tapping a scheme's colour) has 🗑 Take this colour out of the
  scheme (confirm; deleted from `sc.roles` and saved at once; the sheet moves to the next colour, or closes on the last).
  Models keep the colour: applying or updating a scheme already keeps colours a model has that the scheme lacks. Test:
  project-colours-test (+2).
- v8.8 (2026-12-09): **🖼 Side by side: ▢ All the same size** (GitHub issue #7). `sideBySide(…, same)`: every cell gets the
  widest picture's shape (so nothing is cropped), the picture centred in it on a darker box. A tick box in the sheet, on by
  default, remembered (`mp-sbs-same`). Scaling the models themselves to match (padding photos to one size) is issue #14.
  Test: sidebyside-test (+3; its "unticking leaves a model out" check fails before and after on a made-up photo).
- v8.9 (2026-12-09): **🔗 Join with two named parts** (GitHub issue #8, "combining parts where both have names gets confused").
  The joined part kept the first part's name but `paintFollowsParts` gave it the colour most of its pixels had, so when
  the second part was bigger, a part named Armour was painted Cloth. Now the joined part is repainted in its name's colour
  (`ensureRole`); an unnamed first part takes the other's name; the status says "Joined into “Armour” (that part was
  “Cloth”)". Test: tools/join-test.js (5; the old code failed 2).
- v8.10 (2026-12-09): **Sort the project's models** (GitHub issue #10). Chips beside "Models" on the project screen: Last
  edited (default), Newest, Oldest, A–Z (`mp-msort`). "Last edited" uses a new `mini.edited`, set at import and by
  `saveSoon` (changes), except in the first 2 s after `openMini` (its set-up saves); `updated` changed on every save, even
  just opening and leaving. Older models without `edited` fall back to `updated`. Test: tools/model-sort-test.js (5).
- v9.0 (2026-12-09): **⤒ Restore from back-up on the title screen and the projects screen** (GitHub issue #11: it was only in
  ⋮, shown with a model open). Restoring closes the title screen and says how many projects and models came back. (The
  version before this was numbered 8.10 by mistake; it should have been 9.0, by the +0.1 rule.) Test: tools/restore-test.js (3).
- v9.1 (2026-12-09): **▾ Switch model** (GitHub issue #12). A ▾ button (#btn-models) beside the model's name in the top bar
  (shown once a model is open) opens a sheet of the project's models (thumbnail and name, in the project screen's sort
  order, the open one marked); tapping one opens it (with the leave check), plus "☰ The project's screen". Test:
  tools/model-switch-test.js (5).
- v9.2 (2026-12-09): **Keyboard shortcuts** (GitHub issue #13). O original on/off (locked, as a long hold; the "any key
  unlocks" listener skips O), Tab / Shift+Tab modes, Ctrl/Cmd+Z undo, [ ] colours, − + Smaller/Larger, Enter ✓, Esc (close
  sheet → cancel crop/outline → no tool), 0 fit, T B E (Paint tools), P S J N B E (Parts tools), ? the list (`SHORTCUTS`,
  `shortcutsSheet`, also ⋮ → ⌨ Keyboard shortcuts). Ignored while typing in a box, with a sheet open (except Esc / ?), and
  on the title or projects screens. Test: tools/keys-test.js (12).
- v9.3 (2026-12-09): **A pattern's Colour 2 in a group of its own** (GitHub issue #9; the owner chose "its own group"). Group
  members can be `name#2` (lower case): a ◆2 chip after each project-screen name whose colour has a pattern (not a blend);
  tap it to select it (not draggable). `groupSync`: a change to the main colour goes to its group (a `x#2` member takes
  the paint keys, `COL_KEYS`, into x.pattern); when `name#2` is grouped, the main group no longer copies the pattern's
  colour keys, and a change to Colour 2 goes to `name#2`'s group (plain members take it as their colour). Renames and
  taking a name out follow `#2` too. Test: tools/group-c2-test.js (5).
- v9.4 (2026-12-09): **👀 Compare** and **▢ Same size photos** (GitHub issue #14). Project screen → 👀 Compare (`compareSheet`,
  wide sheet on desktop): model chips (first 4 on), scheme chips (🎨 Project colours = `p.paint`, or a saved scheme; starts on
  the open model's scheme), the pictures in one row (sticky), the scheme's colours as chips, and a `colourPane` for the
  picked one (tap a chip or a part of a picture). Each model is painted off-screen at ≤ 560 px (`cmpEntry`: photo, labels
  and parts shrunk nearest-pixel, prep cached; `cmpPaint`: a copy in the project's colours then the scheme, swapped into S
  like `paintedOf`), so a change repaints all of them at once (50 ms debounce). Edits go to the scheme (saved after 400 ms,
  `groupSync` for groups) and on closing onto its models (`pushColours`, split out of `schemeColourSheet`'s close).
  ▢ Make every photo in the project the same size (a fold-out at the bottom of Compare; confirm; not undoable):
  `sameSizeTarget` (scale: each to one height, the tallest but the box ≤ MAX_SIDE across, width = the widest; pad: the
  biggest width and height), `resizeModel`: photo centred, the gap filled by stretching edge pixels of a blurred copy;
  labels/parts moved (nearest pixel), `keep` outline and transfers (x, y, size) remapped, patterns' size and sx/sy shifted
  so the lattice lands on the same spots (written on the model after `applyProjectTo`), depth map and `feat` dropped
  (worked out again). The open model is reloaded in place (undo cleared, AI re-embeds). Test: tools/compare-test.js (16,
  made-up photos cmpA.jpg 600×900 and cmpB.jpg 900×600 in tools/out). sidebyside-test fails 3 sampling checks on those
  made-up photos before and after (it expects the owner's elf/full photos).

## Smoke test on the owner's elf (2026-12-09, test only, app still v9.4)
- `tools/smoke-test.js` with no photo uses `tools/out/elf.jpg` (from the owner's back-up, 634×961) and, unless FILLS is
  set, taps Armour (0.76,0.64), Base (0.50,0.87), Metal trim (0.49,0.37) and ZOOM (0.41,0.48). Without taps nothing was
  painted and the pattern/shade checks failed. The Colour 2 'Shading' slider locator matched two sliders since fades
  (v8.6) and stopped the test: now `.first()`. 99/99 pass. finish 9/9, markings 6/6, projects 15/15, sidebyside 16/16
  (sidebyside needs a second photo in tools/out/full.jpg; the cave troll from the back-up was used).
- The back-up and elf.jpg are kept outside git in the project's shared files (test-data); copy them into tools/out/.

## v9.5: remove several colours from a project at once
- Project screen: with colours selected (hold / shift-click), the selection bar has 🗑 Remove from project beside 🔗 Group.
  It asks once, listing them, then takes them out of the project's names, colours and groups (models keep theirs), like
  the single Take it out of the project in a name's sheet (now both use removeProjNames). ◆2 items in the selection are
  ignored (they're a colour's second colour, not a name); not offered under a model's picture (groupUI's `remove` arg).
- Test: tools/remove-many-test.js.
- v9.6 (2026-12-09): **◐ Fades to for every fade; ◐ Blend is gone** (owner: the Fades to interface is better; use it for all
  fades, with an on/off toggle and on-picture control). ◐ Fades to sits at the top of 🎨 Colour for every colour (and of 🎨
  Colour 2 for a pattern's second colour), whatever the pattern. The fade (`p.fade` / `p.pattern.fade`) took over the
  blend's keys: type linear|radial, across part|colour, angle, from, to, cx, cy, lx, ly, opacity, curve, folds (new fades
  start from FADE_START, flat), plus `off` (the **On** tick box in the switch row: off = not drawn, no handles, kept).
  Fade pane: Linear/Radial and Each part/Whole colour chips, From/To/Angle (or Centre)/Opacity/Follow surface/folds.
  Handles (`blendCtx`): the fade of the open tab's colour (🎨 Colour → p.fade, 🎨 Colour 2 → pattern.fade), when on;
  dragging syncs the sliders (`S.fadeSync`). Render: `fadePx` handles plain colours too and bends X/Y by F.curve/F.folds
  (`blendAt` and the blend pattern kind removed). Old data: `blendToFade` turns a blend pattern into a fade with the same
  colour, finish and placement (curve/folds defaults 1/0.5 as before) in `upgradeBlends` on every start (schemes,
  projects, minis; restore calls loadLibraries) and in getClip. Checked on the owner's backup: 47 blends, 4 models
  rendered pixel-identical before/after. Fade placement (FADE_PLACE, incl. lx/ly) stays per model like a pattern's
  (`keepPlace`, used by applyProjectTo / withPlace; specKey ignores it). Tests: blend-test (18, now on fades), fade-test,
  paint-tap-test, projects-test updated.
- v9.7 (2026-12-09): **a tap off the parts chooses nothing** (owner: a small part's fade points got in the way of the
  picture with no way to put them away). In Paint (tap-a-part), `openPartAt` on no part sets `S.noSel`: renderPalette marks
  no chip and shows "Nothing chosen…" instead of the paint editor (S.edRole null, so no fade handles); a part tap,
  setActive (a chip, ] [ keys) or opening a model clears it. Test: tools/deselect-test.js (5).
- v9.8 (2026-12-11): **choose a part, then ✂ Split** (owner: a tap meant to choose the part to cut started the AI split).
  In Parts, with no tool or ✂ Split a tap only sets `S.selPart` (highlighted; a tap off the parts clears it); sel-row now shows
  for none/split too. ✂ Split's line cuts only the chosen part (`cutPartsAlong(..., only)`; nothing chosen: every part crossed,
  as before); the AI split moved to a **✨ AI split** button in sel-row (`#sel-ai`). Also the palette's "Other colours:" label
  is gone (owner took those for spare parts; they're colours painted on the model that no part is named after, still shown
  after the named ones). Tests: cut-test (14), smoke-test split step updated (100 pass on elf.jpg).
- v9.9 (2026-12-11): **unused old colours go** (owner: the colours filled up with ones left from finding parts). When a part
  moves to another colour (This part ▾, ＋ own colour, naming it, 🔗 Join), `dropUnusedColours(old)` removes the old colour from
  the model if it's painted nowhere, no part is named after it, it isn't in the model's scheme and isn't S.keepRole (labels
  shifted down, S.active kept on the same colour, S.taps cleared; ↶ brings it back). The project's colour list is untouched.
  **✂ Split a part in separate bits**: with a part chosen, a line that cuts none of its bits in two splits the bits by which
  side of the line (ends carried on straight) each bit's centre is on (`piecesBySide`; the bigger side keeps the id).
  Owner's case: Squig Gums = gums + eyes. Tests: tools/drop-colour-test.js (7), cut-test (16), smoke 100.
  (join-test's "says what the other part was called" is flaky, ~1 in 4, before this change too.)
- v10.0 (2026-12-11): **Find parts on a small model** (owner: a phone screenshot of a painted squig, with a logo, browser bar
  and other models round it, gave poor parts). Nothing had regressed: SAM sees the whole photo at one size (and photos are
  stored ≤1400 px), so a model filling little of it gets few, coarse parts. After Find parts, `offerFigCrop` boxes the AI's
  figure outline (+ parts touching it and not the photo's edges, as the outline can miss a piece) with an 8% margin; if
  that's under 40% of the photo, a sheet offers ✂ Crop to the model and find again / Adjust the box first / Keep these
  parts (once per model and photo; `MP_NOFIGCROP` turns it off for tests). On the owner's screenshot: box 36%, the crop held
  the whole model. **Crop gestures**: a corner (32 px) or side (16 px) moves by as much as the finger does (no jump to the
  finger); anywhere else one finger moves the picture and two zoom (v8.5's new box from outside / move from inside are
  gone; they made pan and zoom impossible). Tests: import-test (14).
- v10.1 (2026-12-11): **Find parts / Find subparts** (owner: Find parts seemed to look only inside a tiny part he'd just picked).
  The chosen part (S.selPart; ✦ Pick sets it to the new part) now shows in Parts with every tool but Join, in the sel-row
  with a **✕** (`#sel-x`) that chooses nothing. While one is chosen, `#btn-parts` reads **✨ Find subparts** and runs the
  AI split of that part (`findSubparts`, was v9.8's ✨ AI split button, now gone); with nothing chosen it's ✨ Find parts on
  the whole model. A whole Find parts clears the choice. Tests: cut-test (18), smoke split step uses #btn-parts.
- v10.2 (2026-12-16): **Group fades on their own; take one colour out of a group** (owner: couldn't find ◆2 grouping, wanted
  fade colours too). Group members can now be `name#2` (pattern Colour 2), `name#f` (what the colour fades to) or `name#2f`
  (what Colour 2 fades to): helpers `SUBS`, `subOf`, `baseOf`, `subAt`, `subKeys` (fades take COL_KEYS less `fade`),
  `subChips`. `groupSync` generalised: the main group doesn't copy a sub that's grouped on its own (nor a colour's `fade`
  key when its `#f` is grouped), each sub's group gets its paint keys. Chips (dashed, smaller: `.chip.c2`) after each colour
  on the project screen and now also under the picture (Paint tab, `.pal-sub`, tap to select; not draggable). groupUI:
  **Take out of group** (`.grp-out`) takes the selected out, the rest stay grouped. Renames/removal follow every suffix.
  Test: tools/group-c2-test.js (13).

## v10.3: the scheme is everything (scheme overwritten by another)
- Bug the owner hit: opening a model applied the project's colours (whatever was last changed on any model, maybe in another
  scheme) but the model still said it was on its own scheme; one tweak + leaving had "Update the scheme" ticked, which copied
  the other scheme's colours into it. His backup showed it waiting to happen (Nobles: two "bone and purple" models would open
  with 15 colours from another scheme).
- Now `applyLook` (openMini, model cards, side by side, same size): project colours, then the model's scheme over them.
- `syncScheme` in saveNow: colours changed since the model was opened (S.leaveSnap) go into its scheme; the scheme as it was
  is kept in S.scBefore. `forkScheme` (leave question's "Save as a new scheme", Schemes sheet's "Save current as new") puts
  the old scheme back. The Schemes sheet's Update button is gone; the leave question's "put on the other models" too.
- Tests: leave-test rewritten (incl. the overwrite case), scheme-test and snap-scheme-test updated (↶ now reverts the scheme too).
  compare-test's "B: Armour still the left half" and sidebyside-test's "unticking" fail before this change too.

## v10.4: scheme restore is exact, ↶ included
- v10.3's syncScheme only wrote colours that differed from when the model was opened, so a colour changed then ↶'d back stayed
  changed in the scheme. Now S.scTouched (names written this visit; reset by markLeaveSnap) are written back too.
- S.scBefore (each scheme as it was before this visit's first write) is now reset only on openMini and after the leave
  question, not by markLeaveSnap (Compare / Snap all mid-visit used to drop it); forkScheme restores every scheme in it.
- leave-test: ↶ once / back to opened state / edits + ↶s then Save as new (old scheme byte-identical). MP.pushUndo exported.

## v10.5: UI clean-up from the owner's review (2026-12-16)
The owner asked for an assessment of the whole UI, then for all nine suggestions:
1. Paint editor: the tabs 🎨 Colour / 🎨 Colour 2 / ◆ Pattern / ⋯ More (and inside 🎨 Colour the 🎨 Colour / ◐ Fades to switch
   with its On box) became a look, **Solid / ◐ Fade / ◆ Pattern**, plus **⋯**, and under it a button per paint the look uses:
   From → To for a fade; the pattern (◆ Checks…), Colour 1, Colour 2 (→ fades to, when on) for a pattern. ◆ Pattern has
   tick boxes ◐ Colour 1 fades / ◐ Colour 2 fades. Solid switches the fade off (kept) and takes the pattern off (kept in
   S.lookStash for the visit, so ◆ Pattern brings it back); ◐ Fade takes the pattern off too; each look change is undoable.
   The pattern pane lost None (Solid) and its Colour 2 / Change… row (it has its own button). Panes: colour, fade,
   pattern, colour2, fade2, more (S.peTab); the fade's points show on colour/fade (Colour 1) or colour2/fade2.
2. A colour's ◆2 / fade chips are joined on to its chip (span.chipgrp; no repeated name; the fade's swatch is a
   gradient from the colour), dragged as one; a fade switched off has no chip.
3. Long help text (the tool hints, fade, pattern, transfers, flames, project names, side by side, compare) shows with ⓘ
   beside it; tapping ⓘ folds it away for good (mp-tips); for the tool hints, ⓘ at the top left of the picture shows it
   again; ⚙ Settings → Show all the tips again. How to use's paragraph 2 rewritten (it still described ◐ Blend).
4. Finish (Shading, Wash, Edge highlight, Metallic) folds away with its values in the summary (shut by default); ◐ Fade
   settings fold too (open by default). Fold state remembered (mp-folds).
5. ⋮ menu in groups: This model / Save a picture / Paints, back-up, settings / Help; the AI engine moved to ⚙ Settings
   (which was empty; also on the title screen).
6. Parts: part names that would overlap one already drawn are skipped (the chosen part's first). Clear → Parts ⋯ →
   Remove all the parts (same confirm).
7. ⇄ Transfer… (projects screen) → ⧉ Copy a project… (it clashed with ⭐ Transfers, the decals).
8. Desktop/wide: panel clamp(340px, 30vw, 460px); at ≥1000×640 the colours wrap (scrolling down, max 190 px).
9. Paint names in swatches wrap onto two lines; a timed message goes when the mode changes; ⋯ More no longer has a
   Schemes… button (Schemes at the top is the way in).
Tests updated for the new controls (blend, fade, paint-tap, smoke; tests touching Shading open the Finish fold via mp-folds).

## v10.6: the paint editor in two levels (2026-12-16)
The owner, on v10.5 with a fade chosen: still information overload (selection bar, grouped with, This part, markings,
look, From/To, fade settings with a long tip, Base/Shade/Wash/Highlight, paints, Finish all at once). Mocked up, then built:
- A fade or a pattern opens on its overview (S.peTab 'home'): the look, a card per paint (◆ pattern settings on its own
  row, then Colour 1 / Colour 2, each → its fade when on; From → To for a fade) showing the paint's name and ›, and the
  fade's settings (◐ Fade settings, ◐ Colour 2 fade settings) as folds, shut to start. The fade's points show on the
  overview. A card opens just that paint (or the pattern's settings, or ⋯) with ‹ Back and its name; Solid is one level.
  Another colour opens on its overview; the same colour keeps its place.
- Part header: one line (name, 🔗 and the number grouped, ⧉, 📋, ⋯); the group's names, This part and Remove markings
  are behind ⋯ (fold key 'part').
- In a paint: the range, 🎨 / ⚡ and 🎯 on one row; Base / Shade / Wash / Highlight fold away (key 'sw', summary says
  which aren't auto; shut, the paints go on the base) under the chosen paint; Finish as before.
- Group bar: one row (Take out, Break up, 🗑 Remove, smaller buttons).
- Help paragraphs (infoTip) start folded, just ⓘ (mp-tips-open); tool hints still show until their ⓘ hides them.
Tests: their init opens the folds (mp-folds finish/sw/part/fadeset); blend, fade and smoke tests go ‹ Back between levels.

## v10.7: ↷ Redo
- ↷ in the top bar beside ↶ (disabled when there's nothing to redo); Ctrl+Y or Ctrl+Shift+Z (in the ⌨ list).
- ↶ pushes a snapshot of the state it leaves on S.redo (max 15); ↷ pops it and pushes the current state on S.undo. Both go
  through restoreStep (what doUndo did before); snapshot() is what pushUndo stored.
- A new change empties S.redo: pushUndo, and saveSoon (so edits without an undo step, e.g. a paint colour picked in the
  editor, also clear it; restoreStep sets S.restoring so its own save doesn't). pushUndo keeps the old redo steps in
  S.redoKept and dropUndo (was `S.undo.pop(); updateUndo()`, for a step taken back unused) gives them back.
- resetUndo() on opening a model / crop. Test: tools/redo-test.js.

## v10.8: Apply asks about changed colours first
- Schemes sheet's Apply / Apply to the whole project, with the open model's colours changed (and another scheme chosen): the
  leave question first (leaveCheck(to): "Then X goes on the model", Cancel instead of Stay here). Afterwards markLeaveSnap
  + S.scBefore reset, so putting the scheme on isn't asked about on leaving. leave-test covers Cancel / Keep / Save as new.

## v10.9: no text selection when holding a colour (2026-12-16)
The owner (Android): holding a colour chip to group it often selected its text (blue handles) instead. Buttons, chips,
swatches and the group bar get user-select: none and -webkit-touch-callout: none; dragSort's boxes also stop
contextmenu and selectstart on their items.

## v11.0: no blue tap highlight (2026-12-16)
The owner, after v10.9: a blue rectangle still flashed where a held chip's text had been (Chrome's tap highlight).
-webkit-tap-highlight-color: transparent on the page, buttons, chips, swatches and slots; no focus outline after a tap
(:focus:not(:focus-visible)), so keyboard focus still shows.

## v11.1: colours in a roll-out list, lighter fade, fade / ◆2 tags open their paint (2026-12-16)
The owner, still overwhelmed: not everything at once; the colours to one side of the photo, rolled up until wanted;
fade position options not needed (the points do it); a tap on a fade colour shouldn't group (hold should), it should
show that colour's paint. Mocked up (rework2-*.png in project files), approved, built:
- #chips moved into #cdrawer over the left of the picture (a vertical list, class vlist; dragSort sorts by y there),
  opened from #btn-cols at the top left (shows the colour chosen, or its ◆2 / fade, and how many colours). A tap paints
  with a colour and rolls the list up; a hold (or shift-click) selects, and the list stays out while colours are
  selected (rolling it up clears the selection). Tap beside the list, ◂ or Esc rolls it up; leaving Paint does too.
  Status messages and the tip ⓘ move down while the tab shows.
- Fade: no From / To / Angle / Centre sliders; Linear/Radial and Each part/Whole colour as two small switches on the
  overview; opacity, follow surface / folds, the tip and Remove the fade folded under ⋯ More for the fade.
- A fade / ◆2 tag: a tap opens that paint (S.peWant → its pane), ‹ <colour name> goes back; a hold selects it to group
  (holdSel). On the project screen a tap opens the colour, a hold (or shift-click) selects.

## v11.2: swipe up to close on Android (2026-12-17)
The owner: installed on the home screen it opened full screen and the swipe up from the bottom scrolled the panel
instead of closing the app. manifest: display_override [fullscreen] removed (standalone); installed (display-mode
standalone) the app no longer re-enters full screen on the first tap (⛶ still does it when tapped). #panel bottom
padding ≥14 px. Drawer: a colour's fade / ◆2 tags wrap under it.

## v11.3: look row, colour tabs, in-app dropdowns (2026-12-18)
The owner (on v11.1/11.2): too much space between the mode tabs and Solid/Fade/Pattern; wanted the colours as tabs
straight beneath (1 solid, 2 fade or pattern, 3 a pattern with one fade, 4 with two), Speedpaints rolled into the paint
range choice, and nicer dropdowns than Android's. Approved from mock-ups rework3b (ui-mockups/). Paint editor: the
look row (.seg.look; ◆ Pattern ▾ opens a pop-up .patpop with the pattern kinds and the "Colour 1/2 fades" ticks), then
.ctabs: Colour / From,To / Colour 1, 1 fades to, Colour 2, 2 fades to, each with swatch and paint name, plus ⚙ (pane
'set': fade settings, pattern options (shape, opacity…), the colour's actions, outlines, primer). The ‹ Back level is
gone. The part's line (peHead: name, ⧉ 📋, This part:, markings, group) is now #cd-part at the top of the colours
drawer, extras always shown. fancySelect(sel): button + pop-up list (option groups as headings), the real <select>
kept 1px/opacity 0 so tests' selectOption works; call sel.fsSync() after changing options; used for the paint range,
This part:, the snap sheet's range and Copy from. Speedpaints: no 🎨/⚡ switch in the editor; the range list has a
"⚡ Speedpaints" group (values '⚡' + range, '⚡' = all); choosing one switches kind. (The snap sheet keeps its switch.)
Fixed on the way: the pattern pop-up's outside-tap listener was removed by the first tap inside it.
