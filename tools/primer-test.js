// v8.4 (issue #2): the primer under the paint. On a grey photo it starts as Grey (paint a little darker and less vivid
// than over White, as before); ⋯ More's White / Grey / Black change it; a colour photo starts on White. No AI.
//   Needs :8765 served:   node tools/primer-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const load = async (colour) => { const png = await page.evaluate((colour) => { const c = document.createElement('canvas'); c.width = 400; c.height = 400; const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 400, 400); gr.addColorStop(0, colour ? '#e09060' : '#e0e0e0'); gr.addColorStop(1, colour ? '#603020' : '#404040'); g.fillStyle = gr; g.fillRect(0, 0, 400, 400); return c.toDataURL('image/png'); }, colour);
    await page.setInputFiles('#file-photo', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
    await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
    await page.evaluate(async () => { const S = MP.S, n = S.orig.width * S.orig.height; S.mini.parts = new Uint8Array(n).fill(1); MP.setPartName(1, 'Cloth');
      S.mini.paint.Cloth = { ...(S.mini.paint.Cloth || {}), hex: '#c02020', shade: 1, wash: 0.5, highlight: 0.35, metal: false }; MP.partsChanged(); await MP.saveNow(); });
    await page.click('[data-mode="paint"]').catch(() => {}); await page.waitForTimeout(400); };
  const chroma = () => page.evaluate(async () => { const R = await import('/js/render.js'); MP.requestPaint(); await new Promise(r => setTimeout(r, 200));
    const o = MP.S.out.data; let s = 0, n = 0; for (let i = 0; i < o.length; i += 4 * 13) { const q = R.rgbToLab(o[i], o[i + 1], o[i + 2]); s += Math.hypot(q[1], q[2]); n++; } return s / n; });
  await load(false);
  await page.evaluate(() => MP.openPaintEditor('Cloth')); await page.waitForTimeout(200);
  await page.click('.petabs [data-t="more"]').catch(() => {}); await page.waitForTimeout(100);
  ok(await page.evaluate(() => document.querySelector('.pe-primer .chip.on')?.dataset.p) === 'grey', 'a grey photo starts on a Grey primer');
  const grey = await chroma();
  await page.click('.pe-primer [data-p="white"]'); await page.waitForTimeout(300); const white = await chroma();
  await page.click('.pe-primer [data-p="black"]'); await page.waitForTimeout(300); const black = await chroma();
  ok(white > grey * 1.1 && grey > black * 1.1, `the darker the primer, the less vivid the paint (chroma white ${white.toFixed(1)}, grey ${grey.toFixed(1)}, black ${black.toFixed(1)})`);
  ok(await page.evaluate(() => MP.S.mini.primer) === 'black', 'the choice is kept with the model');
  await page.evaluate(() => MP.closeSheet && MP.closeSheet());
  await page.evaluate(async () => { await MP.saveNow(); MP.openHome(); }); await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('#home-new, [data-act="new"]')?.click()).catch(() => {});
  await load(true);
  await page.evaluate(() => MP.openPaintEditor('Cloth')); await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.querySelector('.pe-primer .chip.on')?.dataset.p) === 'white', 'a colour photo starts on White (as before)');
  await b.close(); process.exit(fails ? 1 : 0);
})();
