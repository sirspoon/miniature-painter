# Mini Painter

A web app (PWA) for trying paint schemes on photos of miniatures: tap a part, an in-browser Segment Anything
model outlines it, parts get roles, roles get paints. Plain HTML/JS modules, no build step. See README.md for
how it works and where things live.

## Workflow
- Commit and push straight to `main`. The owner tests on an Android phone (portrait and landscape) and desktop:
  check phone widths (~400px) and touch.
- Every change to the app bumps `VERSION` in `js/app.js` by 0.1 while it's a prototype, and bump `CACHE` in `sw.js`.
  The version shows bottom-left of the picture area; the owner uses it to check the phone has the new build.
- **Read `NOTES.md` first** and update it before you finish a job.

## Testing
- Serve the folder (`python3 -m http.server 8765`) and run `node tools/smoke-test.js <photo>` (see README).
- The AI model downloads from Hugging Face and the runtime from jsDelivr; both are reachable from cloud sessions.

## Product constraints (the owner may sell it)
- No open-source licence. Don't ship Games Workshop / Citadel names, logos or paint-name lists, and don't bundle
  sample photos of other people's sculpts.
- Exception, by the owner's choice while it isn't for sale: The Army Painter's paint ranges in `js/paints-tap.js` (see NOTES.md,
  Decisions). Remove them, or get permission, before any commercial release.
- Keep third-party licence notices (transformers.js and SAM: Apache-2.0; ONNX Runtime: MIT).
