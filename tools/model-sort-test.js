// v8.10 (issue #10): the project screen's models sorted by Last edited (a change, not just opening), Newest, Oldest or
// A–Z; the choice is remembered. No AI.   Needs :8765 served:   node tools/model-sort-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => { indexedDB.deleteDatabase('mini-painter'); localStorage.removeItem('mp-msort'); }); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 200, 200); return c.toDataURL('image/png'); });
  for (const n of ['Bravo', 'Alpha', 'Charlie']) { // added in this order
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.setInputFiles('#file-photo', { name: n + '.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
    await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(150); }
  // edit Alpha (a change), then open Bravo without changing it
  const open = async (n) => { await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(300);
    await page.locator('#home .item', { hasText: n }).locator('button', { hasText: 'Open' }).click(); await page.waitForTimeout(400); };
  await open('Alpha'); await page.waitForTimeout(2100); await page.evaluate(async () => { MP.S.mini.paint[MP.S.mini.roles[0]].hex = '#123456'; MP.partsChanged(); await new Promise(r => setTimeout(r, 900)); await MP.saveNow(); });
  await open('Bravo'); await page.evaluate(() => MP.saveNow());
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(400);
  const names = () => page.evaluate(() => [...document.querySelectorAll('#home .list .item b')].map(e => e.textContent));
  ok((await names())[0] === 'Alpha', `Last edited (the default): the one changed last is first, not the one just opened (${await names()})`);
  await page.click('#home .ms-sort [data-s="new"]'); await page.waitForTimeout(300);
  ok((await names()).join() === 'Charlie,Alpha,Bravo', `Newest: newest added first (${await names()})`);
  await page.click('#home .ms-sort [data-s="old"]'); await page.waitForTimeout(300);
  ok((await names()).join() === 'Bravo,Alpha,Charlie', `Oldest (${await names()})`);
  await page.click('#home .ms-sort [data-s="az"]'); await page.waitForTimeout(300);
  ok((await names()).join() === 'Alpha,Bravo,Charlie', `A–Z (${await names()})`);
  await page.reload(); await page.waitForTimeout(800); await page.evaluate(() => MP.openHome(MP.S.projects[0].id)); await page.waitForTimeout(400);
  ok((await names()).join() === 'Alpha,Bravo,Charlie' && await page.isVisible('#home .ms-sort [data-s="az"].on'), 'the choice is remembered');
  await b.close(); process.exit(fails ? 1 : 0);
})();
