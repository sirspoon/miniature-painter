// v5.3: "Remove markings on this part" (Paint, part tapped): a symbol on a part (the sun on the elf's chest plate) stops
// showing through a new paint; unticking brings it back; other parts are unchanged. And the wash darkens creases clearly
// more than before. Quick (no AI). Needs the folder served on :8765:  node tools/markings-test.js [photo]
// (the default photo's plate is at about 300,398 in the app's 833 × 1400 copy of it)
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(800);
  // part 1: the white plate with the symbol; part 2: a patch of armour below it
  await page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, k = w / 833, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x;
      if (((x / k - 300) / 22) ** 2 + ((y / k - 398) / 29) ** 2 < 1) P[i] = 1; else if (Math.abs(x / k - 340) < 40 && Math.abs(y / k - 500) < 25) P[i] = 2; }
    S.mini.parts = P; S.mini.partNames = { 1: 'Plate', 2: 'Armour' }; MP.partsChanged();
    S.mini.paint.Plate = { name: 'Red', hex: '#b01818', shade: 1, wash: 0.5, highlight: 0.35 }; MP.partsChanged(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  // how much the painted plate varies (inside, away from its edge), and the armour patch's pixels
  const st = () => page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, k = w / 833, d = S.outCv.getContext('2d').getImageData(0, 0, w, h).data;
    const v = []; let arm = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, p = i * 4;
      if (((x / k - 300) / 18) ** 2 + ((y / k - 398) / 25) ** 2 < 1) v.push(d[p] * 0.3 + d[p + 1] * 0.59 + d[p + 2] * 0.11);
      if (S.mini.parts[i] === 2) arm += d[p] * 3 + d[p + 1] * 5 + d[p + 2] * 7; }
    const mu = v.reduce((a, b) => a + b, 0) / v.length; return { sd: Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / v.length), arm }; });
  const crop = (f) => page.evaluate(() => { const S = MP.S, k = S.orig.width / 833, c = document.createElement('canvas'); c.width = c.height = Math.round(120 * k);
    c.getContext('2d').drawImage(S.outCv, -(300 - 60) * k, -(398 - 60) * k); return c.toDataURL(); });
  const [px, py] = await page.evaluate(() => { const S = MP.S, k = S.orig.width / 833, r = document.getElementById('view').getBoundingClientRect(); return [r.left + S.view.x + 300 * k * S.view.s, r.top + S.view.y + 398 * k * S.view.s]; });
  await page.touchscreen.tap(px, py); await page.waitForTimeout(400); await page.evaluate(() => MP.openColours());
  ok(await page.isVisible('#cd-part .pe-clean'), 'tapping the plate offers “Remove markings on this part”');
  const s0 = await st(), c0 = await crop();
  await page.click('#cd-part .pe-clean input'); await page.waitForTimeout(600);
  const s1 = await st(), c1 = await crop();
  ok(s1.sd < s0.sd * 0.6, `ticked, the symbol is smoothed out of the paint (variation ${s0.sd.toFixed(1)} → ${s1.sd.toFixed(1)})`);
  ok(s1.arm === s0.arm, '...and the other part is unchanged');
  ok(await page.evaluate(() => MP.S.mini.clean && MP.S.mini.clean[1] === 1), '...and it is kept with the model');
  await page.click('#btn-undo'); await page.waitForTimeout(500);
  const s2 = await st();
  ok(Math.abs(s2.sd - s0.sd) < 0.5 && !(await page.evaluate(() => MP.S.mini.clean && MP.S.mini.clean[1])), `↶ undoes it (${s2.sd.toFixed(1)})`);
  // the wash: from none to full makes a clear difference in the creases (v5.3: it pools into them and the dips round them)
  const wd = await page.evaluate(async () => { const S = MP.S, m = S.mini, w = S.orig.width, h = S.orig.height;
    for (let i = 0; i < m.labels.length; i++) if (!m.labels[i] && m.parts[i] === 0) { const y = (i / w) | 0, x = i % w; if (x > w * 0.2 && x < w * 0.8 && y > h * 0.15 && y < h * 0.6) m.labels[i] = m.roles.indexOf('Plate') + 1; }
    S.refsDirty = true; const get = async (v) => { m.paint.Plate.wash = v; S.refsDirty = true; MP.requestPaint(); await new Promise(r => setTimeout(r, 400)); return S.outCv.getContext('2d').getImageData(0, 0, w, h).data; };
    const a = await get(0), b = await get(1); let s = 0, n = 0, big = 0;
    for (let i = 0; i < m.labels.length; i++) if (m.labels[i]) { const d = Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]); s += d / 3; n++; if (d / 3 > 25) big++; }
    return { mean: s / n, big: big / n }; });
  ok(wd.mean > 7 && wd.big > 0.06, `the wash shows: none → full changes the paint by ${wd.mean.toFixed(1)} on average, a lot (> 25) on ${(wd.big * 100).toFixed(0)}% of it (the creases)`);
  // the picture: before / after
  await page.setContent(`<body style="margin:0;background:#111"><img src="${c0}" width="300"><img src="${c1}" width="300"></body>`);
  await page.setViewportSize({ width: 600, height: 300 }); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(__dirname, 'out', 'markings.png') });
  await b.close(); process.exit(fails ? 1 : 0);
})();
