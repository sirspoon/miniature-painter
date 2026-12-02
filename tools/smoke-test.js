// Browser check: import a photo, let the AI select parts at given points, assign roles, paint, save a scheme.
// Usage: node tools/smoke-test.js <photo> [url]   (serve the folder first, e.g. python3 -m http.server 8765)
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2];
const url = process.argv[3] || 'http://localhost:8765/';
// [x, y] as fractions of the photo, role
const TAPS = JSON.parse(process.env.TAPS || '[]');
(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const browser = await chromium.launch({ proxy });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.sam.embedded, null, { timeout: 180000 });
  console.log('PASS model loaded and photo analysed');
  if (process.env.CROP) {
    const [a, b, c, d] = JSON.parse(process.env.CROP);
    await page.evaluate(([a, b, c, d]) => { const S = MP.S; MP.setTool('crop'); S.crop = { x0: a * S.orig.width, y0: b * S.orig.height, x1: c * S.orig.width, y1: d * S.orig.height }; }, [a, b, c, d]);
    const h0 = await page.evaluate(() => MP.S.orig.height);
    await page.click('#crop-apply');
    await page.waitForFunction((h0) => MP.S.orig.height !== h0 && MP.S.sam.embedded, h0, { timeout: 60000 });
    console.log('PASS cropped to ' + (await page.evaluate(() => MP.S.orig.width + 'x' + MP.S.orig.height)));
  }
  for (const [fx, fy, role] of TAPS) {
    await page.evaluate(([fx, fy]) => {
      const S = MP.S; MP.clearSel(); MP.setTool('select');
      MP.onTap(Math.floor(fx * S.orig.width), Math.floor(fy * S.orig.height));
    }, [fx, fy]);
    await page.waitForFunction(() => MP.S.sel, null, { timeout: 30000 });
    const n = await page.evaluate((role) => { const c = MP.S.selCount; MP.assignSel(role); return c; }, role);
    console.log(`${n > 50 ? 'PASS' : 'FAIL'} ${role}: ${n} px`);
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(__dirname, 'out', 'app.png') });
  const ok = (c, msg) => console.log((c ? 'PASS ' : 'FAIL ') + msg);
  if (TAPS.length) {
    // Owner's scenario: tap, Smaller, erase part of it, tap again (inside the erased bit): the new piece is added.
    const [fx, fy] = TAPS[0];
    const at = (dx, dy) => page.evaluate(([x, y]) => { const S = MP.S; return [Math.floor(x * S.orig.width), Math.floor(y * S.orig.height)]; }, [fx + dx, fy + dy]);
    const tap = async (p, neg) => { const n0 = await page.evaluate(() => MP.S.reqDoneCount = (MP.S.sam.reqId)); await page.evaluate(([p, neg]) => { document.getElementById('neg-point').checked = !!neg; MP.setTool('select'); MP.onTap(p[0], p[1]); }, [p, neg]); await page.waitForFunction((n0) => MP.S.sam.reqId > n0 && !MP.S.decoding && !MP.S.tapQueue.length, n0, { timeout: 30000 }); };
    const cnt = () => page.evaluate(() => MP.S.selCount || 0);
    const has = (p) => page.evaluate((p) => !!(MP.S.sel && MP.S.sel[p[1] * MP.S.orig.width + p[0]]), p);
    await page.evaluate(() => MP.clearSel());
    const p1 = await at(0, 0);
    await tap(p1); const c1 = await cnt();
    await page.click('#sel-smaller'); const c2 = await cnt();
    ok(c2 < c1 && c2 > 0, `Smaller shrinks the piece (${c1} -> ${c2})`);
    // erase around the tap point via the brush code path
    await page.evaluate((p) => { MP.setTool('erase'); document.getElementById('brush-size').value = 80; MP.startStroke(); MP.brushAt(p[0], p[1], true); MP.rebuildSel(); }, p1);
    ok(!(await has(p1)), 'erase removes pixels at the tap point');
    await tap(p1);
    ok(await has(p1), 'tapping inside an erased area adds it back');
    ok((await cnt()) <= c2 + 50, `the new tap keeps the Smaller size (${await cnt()} vs ${c2})`);
    const c3 = await cnt();
    const p2 = await at(0.03, 0.02); await tap(p2); const c4 = await cnt();
    ok(c4 >= c3 && await has(p2), `second tap adds its piece (${c3} -> ${c4})`);
    await page.evaluate(() => MP.undoSel()); ok((await cnt()) === c3, 'undo removes the second piece');
    // Exclude: crest tap (takes crest + face), then exclude-tap the face: crest stays, face goes.
    if (process.env.EXCLUDE) {
      const [ix, iy, ex, ey] = JSON.parse(process.env.EXCLUDE);
      await page.evaluate(() => MP.clearSel());
      const pi = await at(ix - fx, iy - fy), pe = await at(ex - fx, ey - fy);
      await tap(pi); const ca = await cnt();
      ok(await has(pe), `include tap covers the spot to exclude (${ca} px)`);
      await tap(pe, true); const cb = await cnt();
      ok(await has(pi) && !(await has(pe)) && cb < ca && cb > ca * 0.2, `exclude tap removes that bit and keeps the rest (${ca} -> ${cb})`);
      await page.screenshot({ path: path.join(__dirname, 'out', 'exclude.png') });
      const btn = await page.textContent('#sel-larger');
      ok(/Cut more/.test(btn), 'buttons read Cut less / Cut more for an exclude');
      await page.evaluate(() => MP.undoSel()); ok((await cnt()) === ca, 'undo brings the excluded bit back');
      await page.evaluate(() => { const S = MP.S; MP.updateOverlay(); MP.draw(); });
    }
    await page.evaluate(() => { document.getElementById('neg-point').checked = false; MP.clearSel(); });
  }
  if (TAPS.length) {
    // paint editor: choose a swatch for the first role
    const role = TAPS[0][2];
    await page.evaluate((r) => MP.openPaintEditor(r), role);
    await page.click('.swatch[title="Emerald"]');
    ok(await page.evaluate((r) => MP.S.mini.paint[r].name === 'Emerald', role), 'paint editor sets a colour');
    await page.click('#sheet-close');
    // save a scheme (prompt asks for the name)
    page.once('dialog', d => d.accept('Test scheme'));
    await page.click('#btn-schemes');
    await page.click('#sc-new');
    await page.waitForFunction(() => MP.S.schemes.length === 1);
    ok(true, 'scheme saved');
    await page.click('#sheet-close');
    // pick a part and remove it, then undo
    const before = await page.evaluate(() => MP.S.mini.labels.reduce((a, v) => a + (v ? 1 : 0), 0));
    await page.evaluate(([fx, fy]) => { const S = MP.S; MP.setTool('pick'); MP.onTap(Math.floor(fx * S.orig.width), Math.floor(fy * S.orig.height)); }, TAPS[TAPS.length - 1]);
    ok(await page.evaluate(() => MP.S.pickedArea > 0), 'pick selects a part');
    await page.click('text=Remove part');
    const after = await page.evaluate(() => MP.S.mini.labels.reduce((a, v) => a + (v ? 1 : 0), 0));
    await page.click('#btn-undo');
    const undone = await page.evaluate(() => MP.S.mini.labels.reduce((a, v) => a + (v ? 1 : 0), 0));
    ok(after < before && undone === before, `remove part + undo (${before} -> ${after} -> ${undone})`);
    // brush: add a stroke to the selection
    await page.evaluate(() => MP.setTool('add'));
    const box = await page.locator('#view').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + 40); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + 60, { steps: 5 }); await page.mouse.up();
    ok(await page.evaluate(() => MP.S.selCount > 50), 'brush adds to the selection');
    await page.evaluate(() => MP.setTool('select'));
    await page.click('#sel-clear');
    // second miniature gets the scheme
    await page.setInputFiles('#file-photo', photo);
    await page.waitForFunction(() => MP.S.sam.embedded && MP.S.mini && !MP.S.mini.areas[1], null, { timeout: 60000 });
    await page.evaluate((r) => { MP.S.mini.paint[r] = { name: 'x', hex: '#000000', wash: 0, highlight: 0, shade: 1 }; }, role);
    await page.click('#btn-schemes');
    await page.click('.item >> text=Apply');
    ok(await page.evaluate((r) => MP.S.mini.paint[r].name === 'Emerald' && MP.S.mini.schemeName === 'Test scheme', role), 'scheme applies to another miniature');
    // share link round trip
    const link = await page.evaluate(() => { const sc = MP.S.schemes[0]; return location.pathname + '#scheme=' + btoa(unescape(encodeURIComponent(JSON.stringify({ name: 'Linked', roles: sc.roles })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); });
    await page.goto('http://localhost:8765' + link);
    await page.waitForFunction(() => window.MP && MP.S.schemes.some(s => s.name === 'Linked'), null, { timeout: 30000 });
    ok(true, 'share link imports the scheme');
    ok(await page.evaluate(() => MP.S.mini && MP.S.mini.paint), 'last miniature reopens after reload');
  }
  const png = await page.evaluate(() => MP.S.outCv.toDataURL('image/png'));
  require('fs').writeFileSync(path.join(__dirname, 'out', 'painted.png'), Buffer.from(png.split(',')[1], 'base64'));
  // phone layout
  await page.setViewportSize({ width: 400, height: 860 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(__dirname, 'out', 'phone.png') });
  console.log(errors.length ? 'FAIL errors:\n' + errors.join('\n') : 'PASS no page errors');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
