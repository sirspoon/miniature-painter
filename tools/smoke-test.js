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
  for (const [fx, fy, role, extra] of TAPS) {
    await page.evaluate(([fx, fy, extra]) => {
      MP.S.points = []; MP.S.samMasks = null;
      const S = MP.S; S.reqDone = false;
      MP.setTool('select');
      MP.onTap(Math.floor(fx * S.orig.width), Math.floor(fy * S.orig.height));
      for (const [ex, ey, lab] of (extra || [])) S.points.push({ x: ex, y: ey, label: lab ?? 1 });
    }, [fx, fy, extra]);
    if (extra && extra.length) await page.evaluate(() => { MP.S.sam.reqId++; MP.S.sam.worker.postMessage({ type: 'decode', id: MP.S.sam.reqId, points: MP.S.points }); });
    await page.waitForFunction(() => MP.S.sel, null, { timeout: 30000 });
    const n = await page.evaluate((role) => { const c = MP.S.selCount; MP.assignSel(role); return c; }, role);
    console.log(`${n > 50 ? 'PASS' : 'FAIL'} ${role}: ${n} px`);
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(__dirname, 'out', 'app.png') });
  const ok = (c, msg) => console.log((c ? 'PASS ' : 'FAIL ') + msg);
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
