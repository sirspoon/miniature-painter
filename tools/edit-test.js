// Usage: node tools/edit-test.js <photo> [screenshot.png]   (folder served on port 8765)
// Owner's case: chest disc saved in two goes (two halves), then edited: should be one part, editable, with clear UI.
const { chromium, devices } = require('playwright');
(async () => {
  const browser = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost' } });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  const ok = (c, m) => console.log((c ? 'PASS ' : 'FAIL ') + m);
  await page.goto('http://localhost:8765/');
  await page.setInputFiles('#file-photo', process.argv[2]);
  await page.waitForFunction(() => window.MP && MP.S.sam.embedded, null, { timeout: 180000 });
  const W = await page.evaluate(() => [MP.S.orig.width, MP.S.orig.height]);
  const scr = (fx, fy) => page.evaluate(([fx, fy]) => { const S = MP.S, r = document.getElementById('view').getBoundingClientRect(); return [r.left + S.view.x + fx * S.orig.width * S.view.s, r.top + S.view.y + fy * S.orig.height * S.view.s]; }, [fx, fy]);
  const parts = (role) => page.evaluate((r) => { const m = MP.S.mini, s = new Set(); m.labels.forEach(a => { if (a && m.areas[a].role === r) s.add(a); }); return s.size; }, role);
  const px = (role) => page.evaluate((r) => { const m = MP.S.mini; let c = 0; m.labels.forEach(a => { if (a && m.areas[a].role === r) c++; }); return c; }, role);
  // Make two touching halves with the Add brush (left half then right half) and save each as "Metal trim".
  const [cx, cy] = await scr(0.515, 0.42);
  const cdp = await ctx.newCDPSession(page);
  const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const stroke = async (x0, y0, x1, y1) => { await tp('touchStart', x0, y0); for (let k = 1; k <= 8; k++) await tp('touchMove', x0 + (x1 - x0) * k / 8, y0 + (y1 - y0) * k / 8); await tp('touchEnd'); await page.waitForTimeout(100); };
  await page.click('[data-tool="add"]');
  await page.evaluate(() => { document.getElementById('brush-size').value = 14; });
  await stroke(cx - 10, cy - 8, cx - 2, cy + 8);
  ok(await page.textContent('#assign-label') === 'Save it as:', 'new selection says "Save it as:"');
  await page.click('#assign-roles .chip:has-text("Metal trim")');
  await stroke(cx + 2, cy - 8, cx + 10, cy + 8);
  await page.click('#assign-roles .chip:has-text("Metal trim")');
  ok(await parts('Metal trim') === 1, `two touching saves become one part (${await parts('Metal trim')})`);
  // a stray speck inside a selection: a real piece plus a tiny dab elsewhere, saved together
  await page.evaluate(() => { document.getElementById('brush-size').value = 14; });
  const [bx, by] = await scr(0.5, 0.75);
  await page.evaluate(() => { document.getElementById('brush-size').value = 24; });
  await stroke(bx - 25, by, bx + 25, by);
  await page.evaluate(() => { document.getElementById('brush-size').value = 4; });
  const [sx, sy] = await scr(0.3, 0.6);
  await stroke(sx, sy, sx + 1, sy);
  await page.click('#assign-roles .chip:has-text("Leather")');
  const specK = await page.evaluate(([x, y]) => { const S = MP.S; return S.mini.labels[Math.floor(y * S.orig.height) * S.orig.width + Math.floor(x * S.orig.width)]; }, [0.3, 0.6]);
  ok(specK === 0 && await px('Leather') > 0, 'a tiny stray speck in a selection is dropped, the real piece kept');
  // Edit: tap the part, erase an edge with a drag, Save
  const before = await px('Metal trim');
  await page.click('[data-tool="pick"]');
  await page.touchscreen.tap(cx - 6, cy);
  ok(/Editing part/.test(await page.textContent('#sel-info')) && await page.isVisible('#edit-save'), 'Edit shows "Editing part" with ✓ Save');
  await page.click('[data-tool="erase"]');
  await page.evaluate(() => { document.getElementById('brush-size').value = 10; });
  await stroke(cx - 12, cy - 10, cx - 12, cy + 10);
  await page.click('#edit-save');
  const after = await px('Metal trim');
  ok(after < before && after > 0, `erase + Save shrinks the part (${before} -> ${after})`);
  // Erase with nothing selected starts editing the part under the finger
  await stroke(cx + 6, cy, cx + 6, cy + 6);
  ok(await page.evaluate(() => MP.S.pickedArea > 0) && await page.isVisible('#edit-cancel'), 'Erase on a painted part with nothing selected opens it for editing');
  await page.click('#edit-cancel');
  ok(await px('Metal trim') === after, 'Cancel leaves the part unchanged');
  // Cover other parts off: a new part doesn't overwrite
  await page.click('[data-tool="add"]');
  await page.evaluate(() => { document.getElementById('brush-size').value = 30; });
  await stroke(cx - 15, cy, cx + 15, cy);
  await page.uncheck('#cover-parts');
  await page.click('#assign-roles .chip:has-text("Armour")');
  ok(await px('Metal trim') === after, 'with "Cover other parts" off, existing parts are kept');
  if (process.argv[3]) await page.screenshot({ path: process.argv[3] });
  console.log(errs.length ? 'FAIL errors ' + errs : 'PASS no errors');
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
