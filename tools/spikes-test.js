// v3.7: a part made of several small pieces (armour spikes) keeps them all as they're drawn with the Parts Brush,
// and rubbing across one with the Eraser leaves both halves; v4.2: a double tap with the Eraser removes the chosen part. Needs the folder served on :8765 and a photo:
//   node tools/spikes-test.js <photo>
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto('http://localhost:8765/');
  await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.mini, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const info = await page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let i = 0; i < P.length; i++) P[i] = 1; // one big part everywhere
    S.mini.parts = P; MP.partsChanged(); return [w, h, Math.max(30, Math.round(w * h * 0.0002))]; });
  await page.click('[data-mode="parts"]'); await page.click('[data-ptool="brush"]');
  await page.click('#snap').catch(() => {}); // snap off
  await page.evaluate(() => { document.getElementById('snap').checked = false; document.getElementById('brush-size').value = 2; });
  const scr = (fx, fy) => page.evaluate(([fx, fy]) => { const S = MP.S, r = document.getElementById('view').getBoundingClientRect(); return [r.left + S.view.x + fx * S.orig.width * S.view.s, r.top + S.view.y + fy * S.orig.height * S.view.s]; }, [fx, fy]);
  // zoomed to 1:1 near the spikes, so the short strokes are real drags whatever the screen
  await page.evaluate(() => { const S = MP.S; S.view = { s: 1, x: 40 - 0.3 * S.orig.width, y: 60 - 0.3 * S.orig.height, fit: false }; MP.draw(); });
  await page.click('#sel-new');
  const size = () => page.evaluate(() => { const P = MP.S.mini.parts, id = MP.S.selPart; let c = 0; for (const v of P) if (v === id) c++; return [id, c]; });
  const sizes = [];
  for (const fx of [0.3, 0.4, 0.5, 0.6]) { // four short spikes, separate from each other
    const [x0, y0] = await scr(fx, 0.3), [x1, y1] = await scr(fx, 0.315);
    await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(200);
    sizes.push((await size())[1]);
  }
  ok(sizes.every((v, k) => !k || v > sizes[k - 1] * 1.3), `four small spikes drawn as one part all stay (${sizes.join(' → ')} px; tidy-up drops islands under ${info[2]} px)`);
  // erase most of the last spike
  await page.click('[data-ptool="erase"]'); await page.evaluate(() => { document.getElementById('brush-size').value = 5; });
  const [ex0, ey0] = await scr(0.585, 0.3075), [ex1, ey1] = await scr(0.615, 0.3075);
  await page.mouse.move(ex0, ey0); await page.mouse.down(); await page.mouse.move(ex1, ey1, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(200);
  const after = await size();
  ok(after[1] < sizes[3] && after[1] > sizes[3] - (sizes[3] - sizes[2]) * 0.8, `rubbing across a spike keeps both halves (${sizes[3]} → ${after[1]} px)`);
  // v4.2: with the Eraser, a double tap on the chosen part removes it; on a part that wasn't chosen it only chooses it
  const cnt = (id) => page.evaluate((id) => { let c = 0; for (const v of MP.S.mini.parts) if (v === id) c++; return c; }, id);
  const [bx, by] = await scr(0.45, 0.45); // the big part
  const tap2 = async () => { await page.touchscreen.tap(bx, by); await page.waitForTimeout(120); await page.touchscreen.tap(bx, by); await page.waitForTimeout(300); };
  await tap2();
  const chosen = await page.evaluate(() => MP.S.selPart), big0 = await cnt(1);
  ok(chosen === 1 && big0 > 0, `a quick double tap on a part that isn't chosen only chooses it (part ${chosen}, ${big0} px)`);
  await page.waitForTimeout(600); await tap2();
  const big1 = await cnt(1), sel1 = await page.evaluate(() => MP.S.selPart);
  await page.click('#btn-undo'); await page.waitForTimeout(300);
  ok(big1 === 0 && sel1 === 0 && await cnt(1) === big0, `...and a double tap on the chosen part removes it (${big0} → ${big1} px), ↶ brings it back`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
