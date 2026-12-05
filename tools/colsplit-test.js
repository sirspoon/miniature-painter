// v6.0: Find parts' split by paint colour (js/colsplit.js) on made-up pictures, no AI: a painted figure (a part half
// black, half skin splits; a smoothly highlighted orange part and a flat one don't) and the same figure unpainted
// (nothing splits). Needs the folder served on :8765:   node tools/colsplit-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage(); await page.goto('http://localhost:8765/sw.js');
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  const run = (painted) => page.evaluate(async (painted) => { const C = await import('/js/colsplit.js');
    const w = 300, h = 400, D = new Uint8ClampedArray(w * h * 4), P = new Uint8Array(w * h);
    let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const put = (i, r, g, bb) => { const n = (rnd() - 0.5) * 10; D[i * 4] = r + n; D[i * 4 + 1] = g + n; D[i * 4 + 2] = bb + n; D[i * 4 + 3] = 255; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let id = 0, c = [235, 230, 225];
      const sh = 0.55 + 0.45 * (x % 100) / 100; // (light across each part: shading)
      if (y < 120 && x >= 50 && x < 250) { id = 1; c = painted ? (x < 150 ? [25, 25, 28] : [201, 138, 99]) : [200 * sh, 185 * sh, 160 * sh]; }
      else if (y < 240 && x >= 50 && x < 250) { id = 2; c = painted ? [230 * sh, 105 * sh, 30 * sh] : [200 * sh, 185 * sh, 160 * sh]; }
      else if (y < 320 && x >= 50 && x < 250) { id = 3; c = painted ? [230, 190, 40] : [190, 176, 152]; }
      else if (y >= 320 && x >= 30 && x < 270) { id = 4; c = painted ? [80, 140, 50] : [180, 168, 146]; }
      P[i] = id; put(i, ...c); }
    const res = C.splitByColour({ data: D, width: w, height: h }, P, 4);
    const ids = (y0, y1, x0, x1) => { const s = new Set(); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s.add(P[y * w + x]); return [...s]; };
    return { n: res.n, split: res.split, spread: +res.spread.toFixed(1), left: ids(10, 110, 60, 140), right: ids(10, 110, 160, 240), orange: ids(130, 230, 55, 245) }; }, painted);
  let r = await run(true);
  ok(r.spread >= 12, `a painted photo counts as painted (spread ${r.spread})`);
  ok(r.left.length === 1 && r.right.length === 1 && r.left[0] !== r.right[0], `a part half black, half skin is split in two (${r.left} / ${r.right})`);
  ok(r.orange.length === 1 && !r.split.some(([id]) => id === 2) && !r.split.some(([id]) => id === 3), `a highlighted orange part and a flat yellow one stay whole (${JSON.stringify(r.split)})`);
  ok(r.n === 5, `one new part in all (${r.n})`);
  r = await run(false);
  ok(r.spread < 12 && r.n === 4 && !r.split.length, `the same figure unpainted: nothing is split (spread ${r.spread}, ${r.n} parts)`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
