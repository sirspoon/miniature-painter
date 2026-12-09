// v9.4 (issue #14): 👀 Compare (project screen): chosen models side by side, painted live in a scheme while its colours
// change; and ▢ Make every photo in the project the same size (parts, outline, transfers moved with the photo).
// Uses two made-up photos (any two of different shapes): tools/out/cmpA.jpg (portrait) and tools/out/cmpB.jpg (landscape).
// No AI needed. Needs the folder served on :8765:   node tools/compare-test.js
const { chromium } = require('playwright');
const path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async (photo) => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  // A: its top half the part Armour (red), with a transfer and an outline; B: its left half Armour
  const setup = (half) => page.evaluate(async (half) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (half === 'top' ? y < h / 2 : x < w / 2) P[y * w + x] = 1;
    S.mini.parts = P; MP.partsChanged(); MP.setPartName(1, 'Armour'); S.mini.paint.Armour = { ...S.mini.paint.Armour, hex: '#e01010', pattern: undefined };
    if (half === 'top') { S.mini.transfers = [{ shape: 'star', x: 0.5, y: 0.25, size: 0.1, angle: 0, curve: 0, folds: 0, hex: '#ffffff' }]; S.mini.keep = [[0.1, 0.1], [0.9, 0.1], [0.5, 0.9]]; }
    MP.partsChanged(); await MP.saveNow(); }, half);
  await add('tools/out/cmpA.jpg'); await page.click('[data-mode="parts"]'); await setup('top'); const idA = await page.evaluate(() => MP.S.mini.id);
  await add('tools/out/cmpB.jpg'); await page.click('[data-mode="parts"]'); await setup('left');
  await page.evaluate(async (idA) => { const pid = MP.S.mini.projectId, sc = { id: 'scg', name: 'Green', projectId: pid, updated: Date.now(),
      roles: { Armour: { hex: '#10c010', name: '', shade: 0, wash: 0, highlight: 0, metal: false } } }; await MP.saveScheme(sc); MP.S.schemes.push(sc);
    const DBm = await new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => r(q.result); });
    await new Promise(r => { const t = DBm.transaction('minis', 'readwrite'), s = t.objectStore('minis'); const g = s.get(idA); g.onsuccess = () => { const m = g.result; m.schemeId = 'scg'; m.schemeName = 'Green'; s.put(m); }; t.oncomplete = r; }); }, idA);
  await page.evaluate(() => MP.openHome(MP.S.mini.projectId)); await page.waitForSelector('#home .hp-cmp');
  await page.click('#home .hp-cmp'); await page.waitForSelector('#sheet .cmp-pics canvas'); await page.waitForTimeout(1500);
  // colour shares of the pictures (fractions of each canvas)
  const share = (i, fx, fy, fw, fh) => page.evaluate(([i, fx, fy, fw, fh]) => { const c = document.querySelectorAll('#sheet .cmp-pics canvas')[i], W = c.width, H = c.height;
    const d = c.getContext('2d').getImageData(Math.round(W * fx), Math.round(H * fy), Math.max(1, Math.round(W * fw)), Math.max(1, Math.round(H * fh))).data; let r = 0, g = 0, b = 0, k = 0;
    for (let j = 0; j < d.length; j += 4) { k++; if (d[j] > 110 && d[j] > d[j + 1] * 1.6 && d[j] > d[j + 2] * 1.6) r++; if (d[j + 1] > 90 && d[j + 1] > d[j] * 1.4 && d[j + 1] > d[j + 2] * 1.3) g++; if (d[j + 2] > 100 && d[j + 2] > d[j] * 1.5 && d[j + 2] > d[j + 1] * 1.2) b++; }
    return { r: r / k, g: g / k, b: b / k }; }, [i, fx, fy, fw, fh]);
  const n = await page.$$eval('#sheet .cmp-pics canvas', a => a.length);
  ok(n === 2, `both models side by side (${n} pictures)`);
  // opened on the open model's scheme? B has none: Project colours, Armour red on both
  let a = await share(0, 0.35, 0.15, 0.3, 0.1), bb = await share(1, 0.25, 0.4, 0.1, 0.2);
  ok(a.r > 0.3 && bb.r > 0.3, `Project colours: Armour red on both (${a.r.toFixed(2)}, ${bb.r.toFixed(2)})`);
  await page.click('#sheet .cmp-schemes .chip:has-text("Green")'); await page.waitForTimeout(1200);
  a = await share(0, 0.35, 0.15, 0.3, 0.1); bb = await share(1, 0.25, 0.4, 0.1, 0.2); const a2 = await share(0, 0.35, 0.7, 0.3, 0.1);
  ok(a.g > 0.3 && bb.g > 0.3 && a2.g < 0.05, `the Green scheme: Armour green on both, the rest not (${a.g.toFixed(2)}, ${bb.g.toFixed(2)}, ${a2.g.toFixed(2)})`);
  // a tap on a picture picks its part's colour
  const box = await (await page.$$('#sheet .cmp-pics canvas'))[1].boundingBox();
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5); await page.waitForTimeout(300);
  const ed = await page.evaluate(() => document.querySelector('#sheet .cmp-edhead b')?.textContent);
  ok(ed === 'Armour', `tapping a part of a picture opens its colour (${ed})`);
  await page.screenshot({ path: path.join(__dirname, 'out', 'compare-sheet.png') });
  // change it to a blue paint: both pictures follow
  const hex = await page.evaluate(() => { const sw = [...document.querySelectorAll('#sheet .cmp-ed .swatch')].find(e => { if (!/^#[0-9a-f]{6}$/i.test(e.dataset.hex || '')) return false; const x = parseInt(e.dataset.hex.slice(1), 16), r = x >> 16, g = (x >> 8) & 255, bl = x & 255; return bl > 120 && bl > r * 2 && bl > g * 1.3; });
    if (!sw) return null; sw.click(); return sw.dataset.hex; });
  await page.waitForTimeout(1200);
  a = await share(0, 0.35, 0.15, 0.3, 0.1); bb = await share(1, 0.25, 0.4, 0.1, 0.2);
  ok(hex && a.b > 0.3 && bb.b > 0.3, `changing the colour repaints every picture at once (${hex}: blue ${a.b.toFixed(2)}, ${bb.b.toFixed(2)})`);
  await page.evaluate(() => MP.closeSheet()); await page.waitForTimeout(1500);
  const after = await page.evaluate(async (idA) => { const sc = MP.S.schemes.find(x => x.id === 'scg'), DBm = await new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => r(q.result); });
    const m = await new Promise(r => { const g = DBm.transaction('minis').objectStore('minis').get(idA); g.onsuccess = () => r(g.result); }); return { sc: sc.roles.Armour.hex, m: m.paint.Armour.hex }; }, idA);
  ok(after.sc === hex && after.m === hex, `the scheme is saved and its model takes the colour on closing (${after.sc}, ${after.m})`);
  ok(await page.evaluate(() => !document.getElementById('sheet').classList.contains('wide')), 'the sheet is back to its usual width');
  // ▢ Same size: scale to one height, then pad
  const before = await page.evaluate(() => [MP.S.orig.width, MP.S.orig.height]);
  const st = (pid) => page.evaluate(async (idA) => { const DBm = await new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => r(q.result); });
    const all = await new Promise(r => { const g = DBm.transaction('minis').objectStore('minis').getAll(); g.onsuccess = () => r(g.result); });
    return Promise.all(all.map(async m => { const bm = await createImageBitmap(m.photo), W = bm.width, H = bm.height, at = (fx, fy) => m.parts[Math.floor(fy * H) * W + Math.floor(fx * W)];
      return { a: m.id === idA, W, H, mw: m.w, mh: m.h, n: m.labels.length, np: m.parts.length, tr: m.transfers?.[0], keep: m.keep, at, parts: [...m.parts], arm: m.paint.Armour?.hex }; }))
      .then(a => a.map(x => ({ ...x, cnt: x.parts.reduce((s, v) => s + (v === 1), 0), parts: undefined, firstY: (() => { for (let y = 0; y < x.H; y++) { if (x.parts[y * x.W + Math.floor(x.W / 2)] === 1) return y; } return -1; })(),
        lastY: (() => { let l = -1; for (let y = 0; y < x.H; y++) if (x.parts[y * x.W + Math.floor(x.W / 2)] === 1) l = y; return l; })(), firstX: (() => { const y = Math.floor(x.H / 2); for (let xx = 0; xx < x.W; xx++) if (x.parts[y * x.W + xx] === 1) return xx; return -1; })(),
        lastX: (() => { const y = Math.floor(x.H / 2); let l = -1; for (let xx = 0; xx < x.W; xx++) if (x.parts[y * x.W + xx] === 1) l = xx; return l; })() }))); }, idA);
  const T = await page.evaluate(() => MP.sameSizeTarget([[600, 900], [900, 600]], true));
  ok(T.W <= 1400 && T.H === 900, `Scale to one height: the box fits 1400 px across (${T.W} × ${T.H})`);
  await page.evaluate(() => MP.openHome(MP.S.mini.projectId)); await page.waitForSelector('#home .hp-cmp'); await page.click('#home .hp-cmp'); await page.waitForSelector('#sheet .cmp-size');
  await page.click('#sheet .cmp-size summary'); await page.waitForTimeout(400);
  const info = await page.textContent('#sheet .cmp-size-info');
  await page.click('#sheet .cmp-size-go'); await page.waitForTimeout(300); await page.waitForFunction(() => !document.querySelector('#sheet .cmp-size-go').disabled, null, { timeout: 30000 });
  const s1 = await st(); const A = s1.find(x => x.a), B = s1.find(x => !x.a);
  ok(A.W === B.W && A.H === B.H && A.mw === A.W && A.mh === A.H && A.n === A.W * A.H && A.np === A.n && B.n === B.W * B.H, `both photos one size, labels and parts too (${A.W} × ${A.H}; the panel said “${info}”)`);
  ok(A.H === B.H && Math.abs(A.lastY - A.H / 2) < 4 && Math.abs(A.firstY - A.H * 0.1) < 4, `A (portrait, scaled to the height): Armour still its top half, below the outline's top (rows ${A.firstY}–${A.lastY} of ${A.H})`);
  const bw = Math.round(900 * A.H / 600), bx0 = (A.W - bw) >> 1;
  ok(Math.abs(B.firstX - bx0) <= 2 && Math.abs(B.lastX - (bx0 + bw / 2)) <= 3, `B: Armour still the left half of its photo, inside the border (cols ${B.firstX}–${B.lastX}, photo ${bx0}–${bx0 + bw})`);
  const aw = Math.round(600 * A.H / 900), ax0 = (A.W - aw) >> 1;
  ok(Math.abs(A.tr.x - (0.5 * aw + ax0) / A.W) < 0.01 && Math.abs(A.tr.y - 0.25) < 0.01 && Math.abs(A.tr.size - 0.1 * 900 * (A.H / 900) / Math.max(A.W, A.H)) < 0.005, `A's transfer stays on the same spot and size (x ${A.tr.x.toFixed(3)}, size ${A.tr.size.toFixed(3)})`);
  ok(Math.abs(A.keep[0][0] - (0.1 * aw + ax0) / A.W) < 0.01 && Math.abs(A.keep[2][1] - 0.9) < 0.01, 'A\'s model outline moves with the photo');
  const live = await page.evaluate(() => [MP.S.orig.width, MP.S.orig.height, MP.S.mini.labels.length]);
  ok(live[0] === A.W && live[1] === A.H && live[2] === A.W * A.H, `the open model shows the new photo (${before.join('×')} → ${live[0]}×${live[1]})`);
  await page.waitForTimeout(800);
  const n2 = await page.$$eval('#sheet .cmp-pics canvas', a => a.map(c => c.width + 'x' + c.height));
  ok(n2.length === 2 && n2[0] === n2[1], `the compare pictures are now one size (${n2.join(', ')})`);
  await page.screenshot({ path: path.join(__dirname, 'out', 'compare-same.png') });
  // only borders: a fresh pair of sizes
  const T2 = await page.evaluate(() => MP.sameSizeTarget([[600, 900], [900, 600]], false));
  ok(T2.W === 900 && T2.H === 900, `Only add borders: the biggest width and height (${T2.W} × ${T2.H})`);
  await b.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
