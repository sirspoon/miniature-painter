// v8.9 (issue #8): 🔗 Join with two named parts: the joined part keeps the first part's name and is all that name's
// colour (before, it took the colour most of it had, often the other part's). An unnamed first part takes the other's
// name. No AI.   Needs :8765 served:   node tools/join-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 400, 400); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'g.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  // part 1 small (top fifth) "Armour", part 2 big "Cloth", part 3 unnamed, part 4 "Skin"
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P[y * w + x] = y < h * 0.2 ? 1 : y < h * 0.7 ? 2 : x < w / 2 ? 3 : 4;
    S.mini.parts = P; MP.partsChanged(); MP.setPartName(1, 'Armour'); MP.setPartName(2, 'Cloth'); MP.setPartName(4, 'Skin'); await MP.saveNow(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-ptool="join"]');
  const tap = (x, y) => page.evaluate(([x, y]) => MP.onTap(Math.floor(x * MP.S.orig.width), Math.floor(y * MP.S.orig.height)), [x, y]);
  const at = (x, y) => page.evaluate(([x, y]) => { const S = MP.S, w = S.orig.width, i = Math.floor(y * S.orig.height) * w + Math.floor(x * w), id = S.mini.parts[i]; return [id, (S.mini.partNames || {})[id] || '', S.mini.roles[S.mini.labels[i] - 1] || '']; }, [x, y]);
  await tap(0.5, 0.1); await tap(0.5, 0.5); await page.waitForTimeout(200);
  const a = await at(0.5, 0.1), c = await at(0.5, 0.5);
  ok(a[0] === c[0] && a[1] === 'Armour' && c[1] === 'Armour', `joining Cloth to Armour: one part named Armour (${a} / ${c})`);
  ok(a[2] === 'Armour' && c[2] === 'Armour', `...painted all in Armour's colour, though Cloth was the bigger part (${a[2]}, ${c[2]})`);
  ok(/that part was “Cloth”/.test(await page.textContent('body')), '...and it says what the other part was called');
  // an unnamed first part takes the other's name and colour
  await tap(0.5, 0.1); // (unchoose)
  await tap(0.25, 0.9); await tap(0.75, 0.9); await page.waitForTimeout(200);
  const d = await at(0.25, 0.9), e = await at(0.75, 0.9);
  ok(d[0] === e[0] && d[1] === 'Skin' && d[2] === 'Skin' && e[2] === 'Skin', `an unnamed part joined with Skin becomes Skin (${d} / ${e})`);
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(200);
  ok((await at(0.25, 0.9))[1] === '' && (await at(0.75, 0.9))[1] === 'Skin', '↶ undoes a join');
  await b.close(); process.exit(fails ? 1 : 0);
})();
