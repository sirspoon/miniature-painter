// v9.1 (issue #12): ▾ beside the model's name lists the project's models; tapping one opens it. No AI.
//   Needs :8765 served:   node tools/model-switch-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  ok(await page.isHidden('#btn-models'), 'no ▾ with no model open');
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 200, 200); return c.toDataURL('image/png'); });
  for (const n of ['First orc with a long name', 'Second orc']) {
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.setInputFiles('#file-photo', { name: n + '.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
    await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(200); }
  ok(await page.isVisible('#btn-models'), '▾ shows beside the model’s name');
  const top = await page.evaluate(() => { const r = document.getElementById('btn-menu').getBoundingClientRect(); return r.right <= innerWidth + 0.5 && r.top < 60; });
  ok(top, 'the top bar still fits a phone’s width');
  await page.click('#btn-models'); await page.waitForSelector('#sheet:not(.hidden) .mswitch');
  const items = await page.evaluate(() => [...document.querySelectorAll('#sheet .mswitch .item b')].map(e => e.textContent));
  ok(items.length === 2 && items.includes('First orc with a long name'), `it lists the project's models (${items})`);
  await page.locator('#sheet .mswitch .item', { hasText: 'First orc' }).click(); await page.waitForTimeout(800);
  ok(await page.evaluate(() => MP.S.mini.name) === 'First orc with a long name' && await page.isHidden('#sheet'), 'tapping one opens it');
  await b.close(); process.exit(fails ? 1 : 0);
})();
