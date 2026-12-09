// v5.7: 🖼 Side by side on the project screen: the project's models, photos along the top and painted beneath, as one
// image (each model painted off-screen, the open one left as it was). v7.4: rows for the original photo, the current
// colours and saved schemes; one model: side by side; ⇄ swaps. No AI needed. Needs the folder served on :8765:
//   node tools/sidebyside-test.js
const { chromium } = require('playwright');
const path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true, acceptDownloads: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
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
  // v7.4: saved schemes as rows; one model: side by side; ⇄ swaps; the original photo can be left out
  await page.evaluate(() => MP.closeSheet());
  await page.evaluate(async () => { const pid = MP.S.mini.projectId, spec = (hex) => ({ Armour: { hex, name: '', shade: 0, wash: 0, highlight: 0, metal: false } });
    for (const [id, name, hex] of [['scg', 'Green', '#10c010'], ['scb', 'Blue', '#1020e0']]) { const sc = { id, name, roles: spec(hex), updated: Date.now(), projectId: pid }; await MP.saveScheme(sc); MP.S.schemes.push(sc); } });
  const paint0 = await page.evaluate(() => JSON.stringify([MP.S.mini.paint, MP.S.mini.schemeId]));
  await page.evaluate(() => MP.openHome(MP.S.mini.projectId)); await page.waitForSelector('#home .hp-sbs'); await page.click('#home .hp-sbs');
  await page.waitForSelector('#sheet .sbs-save:not([disabled])', { timeout: 60000 });
  const ks = await page.evaluate(() => [...document.querySelectorAll('#sheet .sbs-kinds .chip')].map(e => e.textContent.trim() + (e.classList.contains('on') ? '*' : '')));
  ok(ks.length === 4 && /Original photo\*/.test(ks[0]) && /Current colours\*/.test(ks[1]) && ks.slice(2).join() === 'Green,Blue', `Show: the original photo and current colours (on), and the project's schemes (${ks.join(' | ')})`);
  const ready = () => page.waitForSelector('#sheet .sbs-save:not([disabled])', { timeout: 60000 });
  const chip = (n) => page.click(`#sheet .sbs-kinds .chip:has-text("${n}")`);
  // colour shares in a box of the preview (fractions of it)
  const share = (fx, fy, fw, fh) => page.evaluate(([fx, fy, fw, fh]) => { const c = document.querySelector('#sheet .sbs-prev canvas'), W = c.width, H = c.height;
    const d = c.getContext('2d').getImageData(Math.round(W * fx), Math.round(H * fy), Math.max(1, Math.round(W * fw)), Math.max(1, Math.round(H * fh))).data; let r = 0, g = 0, b = 0, k = 0;
    for (let i = 0; i < d.length; i += 4) { k++; if (d[i] > 120 && d[i] > d[i + 1] * 1.8 && d[i] > d[i + 2] * 1.8) r++; if (d[i + 1] > 100 && d[i + 1] > d[i] * 1.6 && d[i + 1] > d[i + 2] * 1.4) g++; if (d[i + 2] > 120 && d[i + 2] > d[i] * 1.8) b++; }
    return { r: r / k, g: g / k, b: b / k, W, H }; }, [fx, fy, fw, fh]);
  // both models ticked (a fresh sheet; elf first), Green and Blue on, Current colours off: 3 rows (photo, Green, Blue)
  if ((await page.textContent('#sheet .sbs-row .grow')) !== 'elf') { await page.click('#sheet .sbs-row .sbs-up >> nth=1'); await ready(); }
  await chip('Green'); await ready(); await chip('Blue'); await ready(); await chip('Current colours'); await ready(); await page.waitForTimeout(300);
  const g1 = await share(0.04, 1 / 3 + 0.04, 0.1, 0.05), b1 = await share(0.04, 2 / 3 + 0.04, 0.1, 0.05), o1 = await share(0.04, 0.04, 0.1, 0.05);
  ok(o1.W < o1.H && g1.g > 0.3 && b1.b > 0.3 && o1.g < 0.05 && o1.b < 0.05, `two models across, a row each for the photo, Green and Blue (green ${g1.g.toFixed(2)} in row 2, blue ${b1.b.toFixed(2)} in row 3; ${o1.W}×${o1.H})`);
  // one model: the photo and its schemes side by side
  await page.click('#sheet .sbs-row input >> nth=1'); await ready(); await page.waitForTimeout(300);
  const s0 = await share(0.02, 0.06, 0.06, 0.1), s1 = await share(1 / 3 + 0.02, 0.06, 0.06, 0.1), s2 = await share(2 / 3 + 0.02, 0.06, 0.06, 0.1);
  ok(s0.W > s0.H * 1.5 && s1.g > 0.3 && s2.b > 0.3 && s0.g < 0.05 && s0.b < 0.05, `one model: the photo, Green and Blue side by side (green ${s1.g.toFixed(2)}, blue ${s2.b.toFixed(2)}; ${s0.W}×${s0.H})`);
  await page.check('#sheet .sbs-swap'); await ready(); await page.waitForTimeout(300);
  const sw = await share(0.04, 1 / 3 + 0.04, 0.1, 0.05);
  ok(sw.H > sw.W * 1.5 && sw.g > 0.3, `⇄ Swap rows and columns: one under another instead (${sw.W}×${sw.H})`);
  await page.uncheck('#sheet .sbs-swap'); await chip('Original photo'); await ready(); await page.waitForTimeout(300);
  const n0 = await share(0.02, 0.06, 0.06, 0.1);
  ok(n0.g > 0.3 && n0.W < s0.W, `the original photo can be left out (Green first, ${n0.W} wide)`);
  ok(await page.evaluate(() => JSON.stringify([MP.S.mini.paint, MP.S.mini.schemeId])) === paint0, 'the open model keeps its own colours and scheme');
  // v8.8 (issue #7): ▢ All the same size: every picture in a box of the same size, centred
  const sz = await page.evaluate(() => { const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); return c; };
    const grid = [[mk(100, 200), mk(300, 200)]], a = MP.sideBySide(grid, ['a', 'b'], [''], false, false), b = MP.sideBySide(grid, ['a', 'b'], [''], false, true);
    const g = b.getContext('2d'), H = 200, gap = Math.round(H * 0.03), mid = g.getImageData(gap + 5, gap + 100, 1, 1).data[0], cen = g.getImageData(gap + 150, gap + 100, 1, 1).data[0];
    return { a: a.width, b: b.width, mid, cen, gap }; });
  ok(sz.b === 600 + 3 * sz.gap && sz.a === 400 + 3 * sz.gap, `▢ All the same size gives each picture the widest one's box (${sz.a} → ${sz.b} wide)`);
  ok(sz.mid < 50 && sz.cen > 200, `...with the narrower one centred in its box (edge ${sz.mid}, middle ${sz.cen})`);
  ok(await page.isVisible('#sheet .sbs-same') && await page.isChecked('#sheet .sbs-same'), '...and it is on to start with');
  await b.close(); process.exit(fails ? 1 : 0);
})();
