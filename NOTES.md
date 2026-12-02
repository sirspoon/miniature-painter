# Notes between sessions

## Done
- v0.1 (2026-12-02): tap-to-select (SlimSAM via transformers.js, default = middle of SAM's 3 masks, despeckled),
  Add/Erase brushes, crop, roles, paint editor (shading/wash/highlight/metallic), Pick/remove/undo, schemes
  (save, apply, apply to all, duplicate, share link, file), paints library, PNG export, backup/restore, offline service worker.

- v0.2 (2026-12-02): proprietary LICENSE (all rights reserved, public to view), THIRD_PARTY_NOTICES.md,
  About screen (⋮ → About, licence & credits); version shown at start (toast, corner tag, start screen).

## Ideas / to do (owner's wishes)
- **Select similar** (tap one boot → other suggested) and auto-grouping by material.
- **Painted-photo mode**: start from an already painted mini. "Select same colour" grouping, a "flatten"
  slider to smooth painted highlights/freehand, maybe AI inpainting later.
- **Patterns / advanced mode**: harlequin diamonds (2 colours + optional outline), stripes, checks, hazard,
  flames, logos/decals, freehand; clipped to a part with a warp grid; later auto-wrap from depth/normals.
- Side-by-side scheme compare; anti-aliased part edges; gloss/glaze finish.
- Later: Play Store via PWABuilder/Bubblewrap; iOS via Capacitor. The owner's PC (Remote Control) could run
  heavier models (inpainting) and do real-phone testing over USB.

## Decisions
- SAM's top-scored mask is often the whole figure; a single tap takes the middle mask instead.
- New parts paint over existing ones (big areas first, details after).
