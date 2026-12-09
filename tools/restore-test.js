// v8.11 (issue #11): a back-up can be restored from the title screen (and the projects screen), with no model open.
// No AI.   Needs :8765 served:   node tools/restore-test.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 400, height: 840 }, hasTouch: true, acceptDownloads: true }); const page = await ctx.newPage();
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!sessionStorage.getItem('title')) window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 200, 200); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'Restored one.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300); await page.evaluate(() => MP.saveNow());
  await page.click('#btn-menu'); const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#sheet .menu button:has-text("Back up everything")')]);
  const f = path.join(__dirname, 'out', 'restore-test-backup.json'); await dl.saveAs(f);
  // a fresh start: nothing stored, title screen showing
  await page.evaluate(() => { indexedDB.deleteDatabase('mini-painter'); localStorage.removeItem('mp-last'); sessionStorage.setItem('title', '1'); }); await page.reload(); await page.waitForTimeout(1200);
  ok(await page.isVisible('#tt-restore'), 'the title screen has ⤒ Restore from back-up');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#tt-restore')]); await fc.setFiles(f);
  await page.waitForSelector('#home:not(.hidden) .item', { timeout: 20000 }); await page.waitForTimeout(400);
  ok(await page.isHidden('#title') && /My models|Restored|1 model/.test(await page.textContent('#home')), 'restoring from there opens the projects with what was in the back-up');
  await page.evaluate(() => MP.openHome('projects')); await page.waitForTimeout(300);
  ok(await page.isVisible('#home .hp-restore'), 'the projects screen has ⤒ Restore too');
  fs.unlinkSync(f); await b.close(); process.exit(fails ? 1 : 0);
})();
