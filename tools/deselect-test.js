// v9.7 (owner): in Paint, a tap off the parts chooses nothing: no colour chosen, no paint editor, and a fade's points
// leave the picture; a tap on a part (or a colour chip) brings them back. Quick (no AI).  Needs :8765:  node tools/deselect-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(800);
  await page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), L = S.mini.labels;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (Math.hypot(x - w * 0.5, y - h * 0.45) < w * 0.2) { P[i] = 1; L[i] = 1; } else L[i] = 0; }
    S.mini.parts = P; S.mini.partNames = { 1: 'Armour' }; S.mini.paint.Armour = { name: 'Red', hex: '#b01818', shade: 1, wash: 0.5, highlight: 0.35,
      fade: { hex: '#f2c81d', name: '', type: 'linear', across: 'part', angle: 90, from: 0, to: 1, cx: 0.5, cy: 0.5, curve: 0, folds: 0 } }; MP.partsChanged(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-mode="paint"]'); await page.waitForTimeout(400);
  const scr = (fx, fy) => page.evaluate(([fx, fy]) => { const v = MP.S.view, r = document.querySelector('#cv, canvas').getBoundingClientRect();
    return [r.left + v.x + fx * MP.S.orig.width * v.s, r.top + v.y + fy * MP.S.orig.height * v.s]; }, [fx, fy]);
  const tap = async (fx, fy) => { const [x, y] = await scr(fx, fy); await page.touchscreen.tap(x, y); await page.waitForTimeout(500); };
  await tap(0.5, 0.45);
  ok(await page.evaluate(() => MP.S.edRole === 'Armour') && !!(await page.evaluate(() => MP.blendHandles())), 'a tap on the part opens its colour, with the fade\'s points on the picture');
  await tap(0.5, 0.92);
  ok(!(await page.evaluate(() => MP.blendHandles())), 'a tap off the parts: the fade\'s points go');
  await page.evaluate(() => MP.openColours()); ok(await page.isVisible('#pe .pe-none') && !(await page.isVisible('#chips .chip.pal.on')) && await page.evaluate(() => !MP.S.edRole && !MP.S.tapPart), '...no colour is chosen and the paint editor says so'); await page.evaluate(() => MP.openColours(false));
  if (process.env.SHOT) await page.screenshot({ path: 'tools/out/deselect.png' });
  await tap(0.5, 0.45);
  await page.evaluate(() => MP.openColours()); ok(!!(await page.evaluate(() => MP.blendHandles())) && await page.isVisible('#chips .chip.pal.on'), 'tapping the part again brings it all back'); await page.evaluate(() => MP.openColours(false));
  await page.evaluate(() => MP.openColours()); await tap(0.5, 0.92); await page.click('#chips .chip.pal[data-n="Armour"]'); await page.waitForTimeout(300);
  await page.evaluate(() => MP.openColours()); ok(await page.evaluate(() => MP.S.edRole === 'Armour') && await page.isVisible('#chips .chip.pal.on'), 'tapping its colour chip chooses it again'); await page.evaluate(() => MP.openColours(false));
  await b.close(); process.exit(fails ? 1 : 0);
})();
