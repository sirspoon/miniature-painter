// v9.8 (owner): a part moved to another colour (This part ▾, naming it, joining it) takes its old colour away with it
// when nothing else uses that colour; a colour still on another part stays. No AI.   Needs :8765:  node tools/drop-colour-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 400, 400); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'g.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  // four unnamed parts in rows, each painted its own colour (as tapping them in Paint does)
  await page.evaluate(async () => { const S = MP.S, m = S.mini, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), L = m.labels;
    m.roles = ['Colour A', 'Colour B', 'Colour C', 'Colour D']; m.paint = {}; for (const r of m.roles) m.paint[r] = { hex: '#884422' };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const id = 1 + Math.min(3, Math.floor(y / h * 4)); P[y * w + x] = id; L[y * w + x] = id === 4 ? 1 : id; } // part 4 is in Colour A too
    m.parts = P; MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  const roles = () => page.evaluate(() => MP.S.mini.roles.join(','));
  const colAt = (y) => page.evaluate((y) => { const S = MP.S, i = Math.floor(y * S.orig.height) * S.orig.width + 5; return S.mini.roles[S.mini.labels[i] - 1]; }, y);
  const byParts = await page.evaluate(() => MP.S.byParts);
  ok(byParts, 'Paint taps choose parts');
  const tap = async (y) => { await page.evaluate((y) => MP.onTap(5, Math.floor(y * MP.S.orig.height)), y); await page.evaluate(() => MP.openColours()); await page.click('#chips .chip.on'); await page.evaluate(() => MP.openColours()); };
  // part 2 (Colour B) → Colour A: B goes
  await tap(0.3); await page.waitForTimeout(200);
  await page.selectOption('#cd-part .pe-part select', { label: 'Colour A' }); await page.waitForTimeout(200);
  ok(await colAt(0.3) === 'Colour A', 'the part is Colour A now');
  ok(await roles() === 'Colour A,Colour C,Colour D', `its old colour, used nowhere else, is gone (${await roles()})`);
  ok(await colAt(0.6) === 'Colour C' && await colAt(0.9) === 'Colour A', 'the other parts keep their colours');
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(200);
  ok(await roles() === 'Colour A,Colour B,Colour C,Colour D' && await colAt(0.3) === 'Colour B', `↶ brings it back (${await roles()})`);
  // part 4 (Colour A, shared with part 1) → Colour C: A stays
  await tap(0.9); await page.waitForTimeout(200);
  await page.selectOption('#cd-part .pe-part select', { label: 'Colour C' }); await page.waitForTimeout(200);
  ok(/Colour A/.test(await roles()) && await colAt(0.9) === 'Colour C', `a colour another part still uses stays (${await roles()})`);
  // naming part 3 (Colour C, shared with part 4 now) Armour: C stays; naming part 1 Gems: A goes
  await page.evaluate(() => { MP.setPartName(3, 'Armour'); MP.setPartName(1, 'Gems'); }); await page.waitForTimeout(200);
  const r = await roles();
  ok(!/Colour A/.test(r) && /Colour C/.test(r) && /Gems/.test(r) && /Armour/.test(r), `naming a part drops its old colour if unused (${r})`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
