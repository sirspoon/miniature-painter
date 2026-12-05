// v5.7: 🖼 Side by side on the project screen: the project's models, photos along the top and painted beneath, as one
// image (each model painted off-screen, the open one left as it was). No AI needed. Needs the folder served on :8765:
//   node tools/sidebyside-test.js
const { chromium } = require('playwright');
const path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true, acceptDownloads: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async (photo) => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  // model A: its top half a part named Armour, painted bright red
  await add('tools/out/elf.jpg'); await page.click('[data-mode="parts"]');
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h); for (let i = 0; i < w * h / 2; i++) P[i] = 1;
    S.mini.parts = P; MP.partsChanged(); MP.setPartName(1, 'Armour'); S.mini.paint.Armour = { ...S.mini.paint.Armour, hex: '#e01010', pattern: undefined }; MP.partsChanged(); await MP.saveNow(); });
  await add('tools/out/full.jpg');
  const before = await page.evaluate(() => ({ id: MP.S.mini.id, w: MP.S.orig.width, out: MP.S.outCv.getContext('2d').getImageData(0, 0, 50, 50).data.join() }));
  await page.evaluate(() => MP.openHome(MP.S.mini.projectId)); await page.waitForSelector('#home .hp-sbs');
  await page.click('#home .hp-sbs'); await page.waitForSelector('#sheet .sbs-row');
  await page.waitForSelector('#sheet .sbs-save:not([disabled])', { timeout: 60000 });
  const r = await page.evaluate(() => { const c = document.querySelector('#sheet .sbs-prev canvas'), g = c.getContext('2d'), W = c.width, H = c.height;
    // the first model's column: its photo (top) and painted copy (bottom), sampled in the top half of the figure
    const red = (y0) => { const d = g.getImageData(Math.round(W * 0.04), Math.round(y0), Math.round(W * 0.1), Math.round(H * 0.1)).data; let n = 0, k = 0; for (let i = 0; i < d.length; i += 4) { k++; if (d[i] > 120 && d[i] > d[i + 1] * 1.8) n++; } return n / k; };
    return { W, H, rows: document.querySelectorAll('#sheet .sbs-row').length, topRed: red(H * 0.1), botRed: red(H * 0.6), size: document.querySelector('#sheet .sbs-prev .dim').textContent }; });
  ok(r.rows === 2, `the sheet lists the project’s models (${r.rows})`);
  ok(r.W > r.H * 0.5 && r.H > 1000, `one image, the models side by side (${r.size})`);
  ok(r.botRed > 0.3 && r.topRed < 0.1, `the photo above, the painted model beneath (red: top ${r.topRed.toFixed(2)}, bottom ${r.botRed.toFixed(2)})`);
  await page.screenshot({ path: path.join(__dirname, 'out', 'sidebyside-sheet.png') });
  const after = await page.evaluate(() => ({ id: MP.S.mini.id, w: MP.S.orig.width, out: MP.S.outCv.getContext('2d').getImageData(0, 0, 50, 50).data.join() }));
  ok(after.id === before.id && after.w === before.w && after.out === before.out, 'the open model is left as it was');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.click('#sheet .sbs-save')]);
  const f = path.join(__dirname, 'out', 'sidebyside.jpg'); await dl.saveAs(f);
  ok(/side-by-side\.jpg$/.test(dl.suggestedFilename()) && require('fs').statSync(f).size > 20000, `⬇ Save image downloads it (${dl.suggestedFilename()}, ${Math.round(require('fs').statSync(f).size / 1024)} KB)`);
  await page.click('#sheet .sbs-row .sbs-up >> nth=1'); await page.waitForSelector('#sheet .sbs-save:not([disabled])');
  const first = await page.textContent('#sheet .sbs-row .grow'); ok(first === 'full', `↑ moves a model left (${first} first)`);
  await page.click('#sheet .sbs-row input >> nth=1'); await page.waitForSelector('#sheet .sbs-save:not([disabled])'); await page.waitForTimeout(200);
  const W1 = await page.evaluate(() => document.querySelector('#sheet .sbs-prev canvas').width); ok(W1 < r.W, `unticking leaves a model out (${r.W} → ${W1} wide)`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
