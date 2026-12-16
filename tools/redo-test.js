// v10.7: ↷ redo: takes back an ↶; Ctrl+Y / Ctrl+Shift+Z; a new change (undo step or a paint edit) empties it; a step
// dropped unused (dropUndo) keeps it.   No AI.   Needs :8765 served:   node tools/redo-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 800 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 300, 300); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'k.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  const dis = () => page.evaluate(() => [document.getElementById('btn-undo').disabled, document.getElementById('btn-redo').disabled]);
  ok((await dis()).join() === 'true,true', '↶ and ↷ start disabled');
  const part0 = () => page.evaluate(() => MP.S.mini.parts ? MP.S.mini.parts[0] : 0);
  const change = (v) => page.evaluate((v) => { const S = MP.S; MP.pushUndo(); S.mini.parts = new Uint8Array(S.orig.width * S.orig.height).fill(v); MP.partsChanged(); }, v);
  await change(1); await change(2);
  ok(await part0() === 2 && (await dis()).join() === 'false,true', 'two changes: ↶ on, ↷ off');
  await page.click('#btn-undo'); ok(await part0() === 1 && (await dis()).join() === 'false,false', '↶ takes one back, ↷ comes on');
  await page.click('#btn-undo'); ok(await part0() === 0, '↶ again');
  await page.click('#btn-redo'); ok(await part0() === 1, '↷ puts the first back');
  await page.click('#btn-redo'); ok(await part0() === 2 && (await dis()).join() === 'false,true', '↷ puts the second back, then ↷ is off');
  await page.mouse.click(200, 400);
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y'); ok(await part0() === 2, 'Ctrl+Z then Ctrl+Y');
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+Shift+Z'); ok(await part0() === 2, 'Ctrl+Z then Ctrl+Shift+Z');
  await page.click('#btn-undo'); await change(5); ok((await dis())[1] === true, 'a new change empties ↷');
  await page.click('#btn-undo'); await page.waitForTimeout(900);
  ok((await dis())[1] === false, '↷ survives the save after ↶');
  await page.evaluate(() => { const S = MP.S; S.redo = [S.undo[S.undo.length - 1]]; MP.pushUndo(); });
  ok((await dis())[1] === true, 'pushUndo empties ↷');
  await page.evaluate(() => MP.dropUndo()); ok((await dis())[1] === false, 'dropUndo gives ↷ back');
  await page.evaluate(() => { const r = MP.S.mini.roles[0]; MP.S.mini.paint[r] = { ...(MP.S.mini.paint[r] || {}), hex: '#123456' }; MP.saveSoon(); });
  ok((await dis())[1] === true, 'a paint edit (saveSoon) empties ↷');
  const hdr = await page.evaluate(() => { const t = document.getElementById('top'); return [t.scrollWidth, t.clientWidth, t.getBoundingClientRect().height]; });
  ok(hdr[0] <= hdr[1] && hdr[2] < 60, `header fits at 400px (${hdr})`);
  await page.screenshot({ path: 'tools/out/redo-header.png', clip: { x: 0, y: 0, width: 400, height: 80 } });
  await b.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
