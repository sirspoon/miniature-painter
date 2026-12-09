# Mini Painter

A web app (PWA) for trying paint schemes on photos of miniatures: tap a part, an in-browser Segment Anything
model outlines it, parts get roles, roles get paints. Plain HTML/JS modules, no build step. See README.md for
how it works and where things live.

## Workflow
- Commit and push straight to `main`. The owner tests on an Android phone (portrait and landscape) and desktop:
  check phone widths (~400px) and touch.
- Every change to the app bumps `VERSION` in `js/app.js` by 0.1 while it's a prototype, and bump `CACHE` in `sw.js`.
  The version shows bottom-left of the picture area; the owner uses it to check the phone has the new build.
- **Read `NOTES.md` first** (short: in progress, recently done, ideas, decisions) and update it before you finish a job:
  a one-line entry under "Recently done", and the details at the bottom of `HISTORY.md`. Don't read HISTORY.md whole:
  `grep` it for the feature you're touching.

## Working style (control room + job sessions)
- The owner keeps one "control room" chat for planning and deciding what to build. It stays lean: it doesn't write
  code itself, it starts a separate cloud session for each job (create_session with this repo and a self-contained
  prompt: what to do, why, how to check it), keeps an eye on them, and reports back in a few lines.
- A job session sticks to its one job. Before committing: `git pull --rebase` (other sessions push to `main` too), then
  bump `VERSION`/`CACHE` from what's on `main` now, so two sessions don't both ship the same number. Push, wait until
  the live site shows the new version, and finish with a short report: what changed, the version, what to test on the phone.
- Keep token use down: read only the files the job needs (`grep -n` in the 4,000-line `js/app.js` rather than reading it
  whole), run the test scripts that cover the change plus the smoke test, and don't paste long outputs into replies.
- Owner's photos (and anything made from them) stay in `tools/out/`, which git ignores: never commit them.

## Testing
- Serve the folder (`python3 -m http.server 8765`) and run `node tools/smoke-test.js <photo>` (see README).
- The AI model downloads from Hugging Face and the runtime from jsDelivr; both are reachable from cloud sessions.

## Product constraints (the owner may sell it)
- No open-source licence. Don't ship Games Workshop / Citadel names, logos or paint-name lists, and don't bundle
  sample photos of other people's sculpts.
- Exception, by the owner's choice while it isn't for sale: The Army Painter's paint ranges in `js/paints-tap.js` (see NOTES.md,
  Decisions). Remove them, or get permission, before any commercial release.
- Keep third-party licence notices (transformers.js and SAM: Apache-2.0; ONNX Runtime: MIT).
