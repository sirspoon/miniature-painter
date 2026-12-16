// v8.6 (issue #3): in a pattern, each of its two colours can fade into another colour across each part (◐ Fades to… at
// the top of 🎨 Colour and 🎨 Colour 2). Makes its own test picture, no AI.   Needs :8765:  node tools/fade-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#b0b0b0'; g.fillRect(0, 0, 400, 400); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'g.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  await page.evaluate(async () => { const S = MP.S; S.mini.parts = new Uint8Array(S.orig.width * S.orig.height).fill(1); MP.setPartName(1, 'Cloth');
    S.mini.paint.Cloth = { hex: '#c02020', name: '', shade: 0, wash: 0, highlight: 0, metal: false,
      pattern: { kind: 'stripes', hex: '#2040c0', name: '', size: 0.05, angle: 0, stretch: 1, ratio: 0.5, curve: 0, folds: 0, sx: 0, sy: 0 } }; MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="paint"]').catch(() => {}); await page.evaluate(() => MP.openPaintEditor('Cloth')); await page.waitForTimeout(300);
  // the average colour of the paint's own stripes (red-ish) and of Colour 2's (blue-ish), at the top and at the bottom
  const look = () => page.evaluate(async () => { MP.requestPaint(); await new Promise(r => setTimeout(r, 250));
    const o = MP.S.out, w = o.width, h = o.height, res = {};
    for (const [nm, y0] of [['top', 0.05], ['bot', 0.9]]) { const a = [0, 0, 0, 0], c = [0, 0, 0, 0];
      for (let y = Math.floor(y0 * h); y < (y0 + 0.05) * h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4, R = o.data[p], B = o.data[p + 2], t = R > B ? a : c; t[0] += R; t[1] += o.data[p + 1]; t[2] += B; t[3]++; }
      res[nm] = [a, c].map(t => t.slice(0, 3).map(v => Math.round(v / Math.max(1, t[3])))); }
    return res; });
  const before = await look();
  ok(await page.isVisible('.peslots [data-t="pattern"]'), 'v10.5: a pattern\'s Colour 1 can fade (◐ Colour 1 fades, in ◆ Pattern)');
  await page.click('.peslots [data-t="pattern"]'); await page.click('.pat2 input[data-pf="1"]'); await page.waitForTimeout(200);
  if (process.env.SHOT) await page.screenshot({ path: 'tools/out/fade.png' });
  ok(await page.evaluate(() => !!MP.S.mini.paint.Cloth.fade), 'choosing it starts a fade (a darker or lighter version of the colour)');
  // pick a yellow for what Colour 1 fades to, through the data (the colour pane is the usual one)
  await page.evaluate(() => { MP.S.mini.paint.Cloth.fade.hex = '#e0d020'; });
  const f1 = await look();
  ok(JSON.stringify(f1.top[0]) === JSON.stringify(before.top[0]) || Math.abs(f1.top[0][1] - before.top[0][1]) < 20, `the paint's stripes start as before at the top (${before.top[0]} → ${f1.top[0]})`);
  ok(f1.bot[0][1] > before.bot[0][1] + 60, `...and turn yellow towards the bottom (green ${before.bot[0][1]} → ${f1.bot[0][1]})`);
  ok(Math.abs(f1.bot[1][2] - before.bot[1][2]) < 10, `Colour 2's stripes don't change (${before.bot[1]} → ${f1.bot[1]})`);
  // Colour 2 fades too
  await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('.peslots [data-t="pattern"]'); await page.click('.pat2 input[data-pf="2"]'); await page.waitForTimeout(200);
  await page.evaluate(() => { MP.S.mini.paint.Cloth.pattern.fade.hex = '#20c040'; MP.S.mini.paint.Cloth.pattern.fade.angle = 90; });
  const f2 = await look();
  ok(f2.bot[1][1] > f1.bot[1][1] + 60, `Colour 2 has its own fade (green at the bottom ${f1.bot[1][1]} → ${f2.bot[1][1]})`);
  await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('.pepane[data-t="home"] .fade-rm >> nth=1'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !MP.S.mini.paint.Cloth.pattern.fade), '✕ No fade takes it off');
  // v9.6: the switch is there without a pattern too (it replaced ◐ Blend), and the fade's points show on the picture
  await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('.seg.look [data-look="fade"]'); await page.waitForTimeout(200);
  ok(await page.isVisible('.peslots [data-t="fade"]') && await page.evaluate(() => !!MP.S.mini.paint.Cloth.fade && !MP.S.mini.paint.Cloth.pattern), 'v10.5: ◐ Fade takes the pattern off and keeps the colour\'s fade');
  const f3 = await look();
  ok(f3.bot[0][1] > before.bot[0][1] + 60, `...which still shows (green at the bottom ${f3.bot[0][1]})`);
  ok(!!(await page.evaluate(() => MP.blendHandles())), "...with its points on the picture");
  await b.close(); process.exit(fails ? 1 : 0);
})();
