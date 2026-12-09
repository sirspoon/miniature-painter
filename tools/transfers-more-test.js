// v8.3 (issue #4): the new transfers (diamond, teardrop, orc skull, elf leaf / rune / star, numbers in three styles).
// Each draws a mask that covers a fair share of its box; a number's mask follows its text; ✥ Place has a Number box
// that changes it on the picture. Makes its own test picture, no AI.   Needs :8765 served:  node tools/transfers-more-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const cov = await page.evaluate(async () => { const M = await import('/js/symbols.js'), o = {};
    for (const k of ['diamond', 'tear', 'orcskull', 'leaf', 'elfrune', 'elfstar', 'omega', 'numblock', 'numserif', 'numstencil']) { const { mask } = M.symbolMask(k, '27'); let s = 0; for (const v of mask) s += v; o[k] = s / mask.length; }
    const a = M.symbolMask('numblock', '1').mask, c = M.symbolMask('numblock', '8').mask; let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - c[i]); o.diff = d / a.length; return o; });
  for (const [k, v] of Object.entries(cov)) if (k !== 'diff') ok(v > 0.08 && v < 0.8, `${k} draws a shape (${Math.round(v * 100)}% of its box)`);
  ok(cov.diff > 0.05, `a number's mask follows its text ("1" v "8": ${Math.round(cov.diff * 100)}% differ)`);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 800, 600); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'grey.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  await page.evaluate(async () => { const S = MP.S; S.mini.parts = new Uint8Array(S.orig.width * S.orig.height).fill(1); MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="transfers"]'); await page.waitForTimeout(200);
  ok(await page.$('.tr-shape[data-k="orcskull"]') && await page.$('.tr-shape[data-k="numstencil"]'), 'the new symbols are offered');
  await page.click('.tr-shape[data-k="numblock"]'); await page.evaluate(() => MP.placeTransfer(0.5, 0.5)); await page.waitForTimeout(400);
  const look = () => page.evaluate(() => Array.from(MP.S.out.data.filter((v, i) => i % 4 === 0)));
  ok(await page.evaluate(() => MP.S.mini.transfers[0].text) === '1', 'a new number transfer starts as 1');
  await page.click('.trtabs [data-t="place"]'); const before = await look();
  await page.fill('.tr-text input', '88'); await page.waitForTimeout(500);
  ok(await page.evaluate(() => MP.S.mini.transfers[0].text) === '88' && (await look()).filter((v, i) => Math.abs(v - before[i]) > 3).length > 200, 'typing in Number changes it on the picture');
  await b.close(); process.exit(fails ? 1 : 0);
})();
