# Mini Painter

Try paint schemes on a photo of a miniature, straight from your phone. No SVG prep: pick a colour (Armour,
Cloth, Skin…), tap a part, and an AI model (Segment Anything) finds it and paints it, keeping the photo's own
shading. Every area with the same colour takes the same paint.

**Prototype.** A plain web app: no build step, no server, no account.

## Using it
0. **Projects** (the title screen; ☰ opens it): a project holds the photos of one army, team or game's models, grouped
   by its **category** (set when creating it). It collects the part names and colours used on its models: a new model
   starts with the project's colours, 🏷 Name offers the project's names first (with their colour), and a colour
   changed on one model is used on the project's other models (when they're opened). A pattern or fade is shared
   too (its colours, kind, linear/radial), but where it sits (angle, From/To, centre, size, shift…) is each model's own. **▾** beside the open model's name lists the project's models, to go straight to another. **⇄ Transfer** starts a new
   project with another project's part names and/or colours. ⋯ on a project renames it, changes its category or
   deletes it; ⋯ on a model renames, moves or deletes it; the models can be sorted by Last edited, Newest, Oldest or A–Z. Models from before v4.6 are in "My models".
1. **Import** a photo (＋ Add a model, in a project; several at once all go into that project), then name it (⋮ → ✎ Rename this model renames it later). Grey or white undercoated minis on a plain, darker background work best. **⋮ → Crop photo**
   trims it (drag its corners, or the box). **⋮ → ⭘ Outline the model**: draw round the miniature and everything outside is
   background (no parts or paint there).
2. **Pick a colour** in the palette at the bottom. Tap the chosen colour again (or **🎨 Paint…**) to set its paint:
   colour (starter paints, your own paints, or any colour), shading depth, wash (darkens recesses), edge highlight,
   metallic finish. **🎨 Paints / ⚡ Speedpaints** chooses which kind (one or the other). Paints come in ranges (starter, your own, and
   The Army Painter's Warpaints Fanatic, its metallics, washes and effects), chosen above the strip. A Speedpaint (a
   contrast paint) is its own three colours (base, shade, highlight) and a finish to match (checked against the maker's
   photos of a model painted with each one); while a colour is on one, its shade, wash and highlight aren't set
   separately. **🎯 Snap to paints** turns mixed and photo colours into the nearest paint of the range shown, and shade,
   wash and highlight into the nearest real paints too (following the base); a 🎯 button beside a colour offers the
   nearest paint. A scheme's ⋯ menu has **🎯 Snap all colours to paints…**, which does every colour of the scheme at once
   (to a range of paints, or to Speedpaints), after showing what each becomes. **Base / Shade / Wash / Highlight** at the top choose which colour the paints below set: shade,
   wash and highlight start on *auto* (worked out from the base colour) and can each be set to any paint (↺ Auto
   puts one back). **+ Colour** adds one. Hold **◐ Original** to compare (held 0.8 s it stays on, and the picture can still be moved and zoomed, until you tap it again or anything below). **⛶** (top bar) goes full screen; once on, it comes back with the first tap after opening.
3. **✦ Tap fill**: tap a part and it's painted. **− Smaller / + Larger** change that tap: SAM offers roughly
   sub-part / part / whole figure, and a moment later more sizes in between and smaller are added (the AI asked again
   with a ring of "not here" points around the tap, plus the patch between the sculpt's lines). The bar shows e.g.
   *size 3/9*; − Smaller at the smallest asks the AI for a smaller piece still. Later taps keep that size, except that zoomed in a tap takes the piece on screen.
   A tap paints only the piece you tapped (separate bits of the AI's outline elsewhere are dropped), and warns if
   any of it is off-screen. Tapping something that already has a colour repaints it.
   Paint mode always shows the chosen colour's paint editor under the colours, so the picture changes as you tap
   paints; choose another colour to edit that one. The editor has tabs: 🎨 Colour (Base / Shade / Wash /
   Highlight, the paints, then the finish: shading, wash, edge highlight, metallic), 🎨 Colour 2 (the pattern's
   second colour, with the same options, once there's a pattern), ◆ Pattern and ⋯ More (save, unpainted, rename,
   delete, outlines, the primer under the paint, schemes). 🎛 Mix… (first in the paints) mixes any colour with Colour,
   Strength and Light sliders. The paint reaches the parts' edges: a thin rim of the old colour just outside a
   part (where its outline stops short) is painted over, blending into the background.
   **Pattern** (its own tab): ◆ Diamonds, ▦ Checks, ▥ Stripes or ⌓ Scales in a second colour (set in 🎨 Colour 2, or Colour 2 → Change… in the Pattern tab), with Size, Angle, Stretch or Width, Opacity, Shift, Follow surface (bends it round each
   part as if rounded, from its outline; or with Shape from 🧠 AI 3D, from a depth map an AI works out from the photo,
   ~27 MB once) and Follow folds (ripples it over the light and dark folds in the photo).
   **◐ Fades to** (v8.6; v9.6: for every colour, replacing v4.7's ◐ Blend pattern), at the top of 🎨 Colour (and 🎨 Colour 2
   for a pattern's second colour): that colour fades into another, **Linear** (along the Angle; 90° = top to bottom) or
   **Radial** (out from the Centre), across **Each part** or the **Whole colour**; **From / To** (To below From reverses
   it), Opacity, Follow surface / folds; its own paint and finish; an **On** tick box (off: just the colour, the fade
   kept); ✕ No fade. While that tab is open, its **From / To points** (and Radial's centre) show on the picture: drag
   them (each goes where it's put; the small square between linear's points slides the whole fade). Old blends are
   turned into fades on start (models, projects, schemes, the ⧉ Copy clipboard; restored back-ups too).
   **⭐ Transfers** (a mode of its own): the placed ones are listed first; ＋ Add shows the symbols (heart, lightning,
   skull, flames, star, crescent, diamond, teardrop, orc skull, elf leaf / rune / star, omega, and numbers in three styles, whose
   number is typed in ✥ Place): tap one, then the picture; it
   stays inside the part it's on and bends with it; tap a transfer on the picture (or in the list) to choose it:
   🎨 Colour (Base / Shade / Wash / Highlight and finish, as for a colour's paint), ✥ Place (Size, Angle, Opacity, Follow surface/folds), ⧉ Copy, ✥ Move (tap where it goes, or drag anywhere to slide it;
   ✓ Done ends it), 🗑 Remove. **Edge flames** (js/edgefx.js) grow in from the edge of the part nearest the tap: ✥ Place has
   Height, Along the edge (up to All round), Spacing, Thickness, Curl, Uneven, Joined (separate licks … a solid band),
   Skip small bits (spikes, rivets, bullet holes: the flames run on behind them).
   **🧩 Parts / 🎨 Paint / ⭐ Transfers** at the top of the panel switch between the modes (a new photo opens in Parts, a model with parts in Paint). Once the model
   has parts, Paint mode is just the colours: a tap on a part opens its colour below (outlining the part; an unpainted
   part gets a colour of its own), and the drawing tools are left to Parts. Above the colour's tabs: **This part:** moves
   the part to another colour or gives it one of its own; **⧉ Copy** / **📋 Paste** copy a colour's whole set-up (paint,
   shade, wash, highlight, pattern or fade) onto another colour, all its parts or just the part tapped.
   **Remove markings on this part** (a tick box there) smooths decals, freehand symbols or old paint lines out of the
   photo's light and shade on that part, so they don't show through the new paint.
   Paint follows the parts: each part is one colour, what's added to a part takes its colour, and naming a part
   paints it in that name's colour. Once parts
   have names, the Paint palette shows just their colours (in a colour photo each starts as the part's colour in the
   photo; 📷 Photo colour in a colour's paint editor takes it again) (and, under "Other colours", any others in use). **Parts** (optional) is for marking out
   the parts first: **✨ Find parts** lets the AI find them all (it outlines the whole model first, so the background is left out and
   areas it missed get a second look; it paints the base), **✨ Tidy edges** pulls the parts' outlines
   onto the photo's edges (it also runs after Find parts), **✦ Pick** makes what you tap a part (− Smaller / + Larger),
   or scribble roughly along something and the AI outlines it as a part (zoomed in on something thin, like a trim,
   the part is kept to what you scribbled over; + Larger gives the AI's whole piece), **✂ Split** asks the AI to break a part into smaller ones (tap it), or cuts it along a line you draw across it (its ends carry on to the part's edge), **🔗 Join** joins the parts
   you tap to the first one (the joined part takes the first one's name and colour, or the other's if the first has none), **🏷 Name** names the part you tap (type a name or tap a suggestion; the names show on
   the picture, and in Paint, **🏷 Paint parts by their names** paints each named part with the colour of that name), **🖌 Brush** and **⌫ Eraser** edit the
   *chosen* part (tap a part to choose it: it's highlighted and the others dim): the Brush adds to it (a stroke takes over
   the part it starts on and areas in no part, never a third part, so a new part can be carved out of an old one), the Eraser rubs out of it only (with **Give to the part next to it**, on by default, the neighbouring
   part takes over what you rub out); **＋ New part** starts a new one and **🗑** (or, with the Eraser, a double tap on the chosen part) removes it. Stray specks
   and small holes are tidied after each stroke. **Clear** removes them all (↶ undoes any of these). In
   **Paint**, a tap on a part paints exactly that part, and unpainted parts stay lightly tinted.
4. **🖌 Brush** paints with the chosen colour; **⌫ Eraser**: tap a painted bit to remove that piece (− Less / + More),
   or drag to rub out. Pinch to zoom for detail; **↶** undoes, **↷** redoes. Tap the chosen tool again to choose nothing: then
   one finger moves the picture.
5. **Snap to edges** (on by default) keeps taps and strokes inside the sculpt's lines: tap outlines are pulled onto
   nearby light/dark edges, and a Brush stroke stays on the patch it started on, stopping at strong crevices.
   **Keep other colours** (on) stops taps and strokes spreading over other colours: only unpainted areas and the
   colour you start on change. Neither applies to Eraser strokes: they always rub out exactly what's under them.
   **Outlines** draws a line where colours meet.
6. **Schemes** save the colours (on the project screen, tap a scheme's colour to change it, or 🗑 take it out of the scheme): apply one to another miniature or to *all* of them, duplicate it to try
   variations, share it as a link or file.
7. **Keyboard** (v9.2): O original on/off, Tab / Shift+Tab modes, Ctrl+Z undo, Ctrl+Y (or Ctrl+Shift+Z) redo, [ ] colours, − + smaller/larger, Enter done,
   Esc close/cancel, 0 fit, T B E (Paint) and P S J N B E (Parts) tools; **?** (or ⋮ → ⌨ Keyboard shortcuts) lists them.
8. **⋮ More**: save the painted image as a PNG (or before / after side by side), manage your paints, back up / restore everything as one file (⤒ Restore is also on the title screen and the projects screen).

## Offline and storage
- Everything runs on the device. The first time, the AI model (SlimSAM, ~14 MB) and the
  ONNX runtime download from Hugging Face / jsDelivr; the browser caches them, and a service worker
  caches the app, so after that it works with no connection. App updates keep the downloaded AI files (the
  runtime is in its own cache, `mini-painter-cdn`; the models in transformers.js's `transformers-cache`). Install it to the home screen from the
  browser menu ("Add to Home screen").
- Photos, painted areas, schemes and paints are stored in the browser (IndexedDB) on that device only. Use
  **Back up everything** to move them to another device.

## Running / hosting
Any static file server works, e.g. `python3 -m http.server 8765`, then open http://localhost:8765/.
For the phone it must be served over HTTPS (for offline support), e.g. GitHub Pages: Settings → Pages →
deploy from `main`, root. (Pages on a private repo needs a paid GitHub plan; a public repo is free.)

## How it works
- `js/sam-worker.js`: Segment Anything in a Web Worker via transformers.js (WebGPU when available, else WASM).
  Each photo is analysed once (a few seconds); each tap then takes a fraction of a second.
  Masks are cleaned of specks and small holes. With snapping on, SAM's raw scores go through a guided filter
  (the photo's lightness as the guide) before thresholding, which moves the outline onto nearby edges.
- `js/render.js`: painting. Each pixel keeps the photo's lightness relative to its role's typical tone,
  recoloured in Lab space. Local detail (lightness minus a blurred copy) drives the edge highlight; the wash (v6.7)
  is a see-through coat over the whole colour that pools in the recesses (the creases plus the dips round them,
  measured against the colour's own deepest recesses) and multiplies like a coloured filter; metallic raises contrast
  and fades highlights to white. Shading (v6.8) is how much of the part turns the shade colour: its darker share,
  ranked by the photo's broad light and shade (100% = half, 150% = three quarters), solid in the darkest quarter of
  that share and fading out at its edge.
- `js/app.js`: UI, tools, the paint map (`mini.labels`: per pixel 0 = unpainted or the colour's index + 1, into
  `mini.roles`), schemes, storage (`js/store.js`). The snapping brush uses a crevice map (the darkest ~3% of the figure
  relative to its surroundings, short fragments dropped, thickened a pixel) and floods inside the brush circle without crossing it.
- A **scheme** is just `colour name → paint settings`, so it carries over to any miniature using the same names. Each scheme belongs to one project (`projectId`, v6.2); ⋯ → Copy to another project makes a separate copy.

## Tests
`node tools/smoke-test.js <photo>` with the folder being served on port 8765 (needs Playwright). On a phone-sized
screen with touch it imports the photo, crops, tap-fills parts, checks Smaller / Larger, Keep other colours, tap
erase (and cutting a bit out of an earlier fill), brush and eraser strokes, edge snapping, undo, the paint editor,
schemes, share links, and converting a mini saved by v0.7 or earlier. Example (the owner's test photo):
```
CROP='[0,0.27,1,0.84]' FILLS='[[0.60,0.30,"Armour"],[0.473,0.80,"Base"],[0.517,0.263,"Metal trim"]]' \
CUT='[0.54,0.088,0.574,0.188]' EDGE='[0.60,0.25,-0.13,0.0]' INPART='[0.42,0.40,0.08,0.05]' ZOOM='[0.574,0.188]' node tools/smoke-test.js photo.jpg
```
With no photo it uses `tools/out/elf.jpg` (the owner's elf, from his back-up) with taps set for it. Screenshots go to `tools/out/`.

`node tools/projects-test.js [photo]` (quick, no AI): the title screen, a new project, part names and colours carried
between its models, ⇄ Transfer, and older models going into "My models".

`node tools/blend-test.js [photo]` (quick, no AI): ◐ Fades to linear / radial / reversed / whole colour, dragging its points, On / off.
`node tools/colsplit-test.js` (quick, no AI): Find parts' split by paint colour on made-up painted / unpainted pictures; `node tools/colsplit-eval.js` on the owner's saved parts (tools/out).
`node tools/scheme-test.js [photo]` (quick, no AI): applying / updating schemes keeps colours a model has and the scheme lacks, and each project keeps its own schemes.
`node tools/edgeflames-test.js` (quick, no AI): Edge flames along a part's edge (makes its own test picture).
`node tools/project-colours-test.js [photo]` (quick, no AI): project screen: change a scheme's colours there, hold and drag
to order the colours (the palette follows), red outline on colours no model uses; 🧩 Parts → ❔ Unnamed.
`node tools/project-names-test.js [photo]` (quick, no AI, phone touch): tapping a name on the project screen opens its colour to
change, Done puts it on the project's models, ✎ Rename is in that sheet.
`node tools/model-cards-test.js [photo]` (quick, no AI): the project screen's model cards show the colours each model uses and a
painted picture, both following the project's colours.
`node tools/title-test.js [photo]` (quick, no AI, phone touch): the title screen's buttons, and the 🏷 Name sheet's name box not
being focused (no keyboard) by the tap that opened it. Other tests skip the title screen with `window.MP_NOTITLE`.
`node tools/palette-groups-test.js [photo]` (quick, no AI, phone touch): hold-and-drag order and 🔗 grouping on the colours under
the picture (Paint tab).
`node tools/groups-test.js [photo]` (quick, no AI): select names on the project screen (hold, shift-click), 🔗 Group them, a change
to one colour goes to the group (paint editor and a scheme's colour sheet), Break up group keeps the colours.
`node tools/brush-transfers-test.js` (quick, no AI): a Parts Brush stroke from inside the chosen part takes over the part it
goes into; transfers shown only with their scheme (makes its own test picture).
`node tools/leave-test.js [photo]` (quick, no AI): leaving a model after changing colours asks to save / update its scheme
and to put the colours on the project's other models (and doesn't ask when nothing changed).
`node tools/finish-test.js [photo]` (quick, no AI): Shading changes only the shadows and spreads the shade colour, Edge highlight the lit side; the wash
coats smooth areas a little and recesses much more, shows less on dark paints and can't lighten much.
`node tools/mixer-test.js [photo]` (quick, no AI): the any-colour button opens the Mix sliders at the current colour.
`node tools/sidebyside-test.js` (quick, no AI): 🖼 Side by side on the project screen (photos on top, painted beneath; v7.4: saved schemes as rows, one model side by side, ⇄ swap; v8.8: ▢ All the same size).
`node tools/rename-test.js [photo]` (quick, no AI): renaming a name on all the project's models, this model only, joining two names.
`node tools/namefrom-test.js [photo]` (quick, no AI): ✨ Name from project's sheet and applying it.
`node tools/namer-team-eval.js [--reuse]` (the main test: four painted models of one team), `node tools/namer-eval.js`, `node tools/namer-backup-eval.js <back-up.json>` (real AI, minutes): how well it names parts.
`node tools/markings-test.js [photo]` (quick, no AI): Remove markings smooths the elf's chest symbol out; the wash shows.
`node tools/name-tap-test.js [photo]` (quick, no AI): a tap with 🏷 Name opens the list and never picks a name by itself.
`node tools/paint-tap-test.js [photo]` (quick, no AI): a tap in Paint opens the part's colour; This part:; ⧉ Copy / 📋 Paste.

`node tools/cut-test.js` (quick, no AI): ✂ Split along a drawn line.
`node tools/transfers-more-test.js` (quick, no AI): the v8.3 transfers and number transfers.
`node tools/import-test.js` (quick, no AI): importing several photos and naming them, Rename, crop corners, ⭘ Outline the model.
`node tools/fade-test.js` (quick, no AI): each pattern colour's own fade.
`node tools/join-test.js` (quick, no AI): 🔗 Join with named parts.
`node tools/model-sort-test.js` (quick, no AI): sorting the project's models.
`node tools/restore-test.js` (quick, no AI): restoring a back-up from the title screen.
`node tools/model-switch-test.js` (quick, no AI): ▾ switching models.
`node tools/keys-test.js` (quick, no AI): keyboard shortcuts.
`node tools/group-c2-test.js` (quick, no AI): grouping a pattern's Colour 2 on its own.
`node tools/primer-test.js` (quick, no AI): the primer under the paint (grey photos start on Grey).

`node tools/spikes-test.js <photo>` (quick, no AI): a part drawn as several small pieces with the Parts Brush keeps
them all, and rubbing across one with the Eraser leaves both halves; a double tap with the Eraser removes the chosen part.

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
