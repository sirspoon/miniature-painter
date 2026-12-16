// Browser check of the whole app on a phone-sized screen (touch): import a photo, crop, tap-fill parts, Smaller /
// Larger, "Keep other colours", tap erase (including cutting a bit out of an earlier fill), brush and eraser strokes
// with edge snapping, undo, the paint editor, ✨ Parts, schemes, share link, and opening a mini saved by v0.7 or earlier.
// Usage: node tools/smoke-test.js [photo] [url]   (photo: tools/out/elf.jpg by default, with its own taps)   (serve the folder first: python3 -m http.server 8765)
// Env: CROP='[x0,y0,x1,y1]' (fractions), FILLS='[[x,y,"Role"],...]' (fractions of the cropped photo),
//      CUT='[x,y,x2,y2]': a fill tap at x,y whose piece covers x2,y2, which a tap erase should then remove,
//      EDGE='[x,y,dx,dy]': a brush stroke from x,y moving by dx,dy (fractions) that should stop at a crevice,
//      INPART='[x,y,dx,dy]': one inside a single part, which snapping should hardly limit,
//      ZOOM='[x,y]': a small part to zoom in on and tap (should not take the whole figure).
const { chromium, devices } = require('playwright');
const path = require('path');
const fs = require('fs');
const photo = process.argv[2] || 'tools/out/elf.jpg';
const url = process.argv[3] || 'http://localhost:8765/';
// The owner's elf (tools/out/elf.jpg, 634×961, from his back-up) has its own taps unless FILLS is given: without taps
// nothing gets painted and the pattern / shade checks fail.
if (!process.env.FILLS && path.basename(photo) === 'elf.jpg') {
  process.env.FILLS = '[[0.76,0.64,"Armour"],[0.50,0.87,"Base"],[0.49,0.37,"Metal trim"]]';
  if (!process.env.ZOOM) process.env.ZOOM = '[0.41,0.48]';
}
const FILLS = JSON.parse(process.env.FILLS || '[]');
const out = path.join(__dirname, 'out'); fs.mkdirSync(out, { recursive: true });
(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const browser = await chromium.launch({ proxy });
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const ok = (c, msg) => console.log((c ? 'PASS ' : 'FAIL ') + msg);
  await page.goto(url);
  await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.sam.embedded, null, { timeout: 180000 });
  ok(true, 'model loaded and photo analysed');
  if (process.env.CROP) {
    const c = JSON.parse(process.env.CROP);
    await page.evaluate((c) => { const S = MP.S; MP.setTool('crop'); S.crop = { x0: c[0] * S.orig.width, y0: c[1] * S.orig.height, x1: c[2] * S.orig.width, y1: c[3] * S.orig.height }; }, c);
    const h0 = await page.evaluate(() => MP.S.orig.height);
    await page.click('#crop-apply');
    await page.waitForFunction((h0) => MP.S.orig.height !== h0 && MP.S.sam.embedded, h0, { timeout: 60000 });
    ok(true, 'cropped to ' + (await page.evaluate(() => MP.S.orig.width + 'x' + MP.S.orig.height)));
  }
  ok(await page.evaluate(() => MP.S.mode === 'parts'), 'a model opens in 🧩 Parts');
  await page.click('[data-mode="paint"]');
  // helpers
  const px = (fx, fy) => page.evaluate(([fx, fy]) => { const S = MP.S; return [Math.floor(fx * S.orig.width), Math.floor(fy * S.orig.height)]; }, [fx, fy]);
  const scr = (fx, fy) => page.evaluate(([fx, fy]) => { const S = MP.S, r = document.getElementById('view').getBoundingClientRect(); return [r.left + S.view.x + fx * S.orig.width * S.view.s, r.top + S.view.y + fy * S.orig.height * S.view.s]; }, [fx, fy]);
  const labelAt = (fx, fy) => page.evaluate(([fx, fy]) => { const S = MP.S; return S.mini.labels[Math.floor(fy * S.orig.height) * S.orig.width + Math.floor(fx * S.orig.width)]; }, [fx, fy]);
  const count = (v) => page.evaluate((v) => MP.S.mini.labels.reduce((a, x) => a + (x === v ? 1 : 0), 0), v);
  const roleIdx = (r) => page.evaluate((r) => MP.S.mini.roles.indexOf(r), r);
  // choose a colour (clicking the chosen one again would open its paint sheet)
  const pick = async (r) => { if (await page.evaluate((r) => MP.S.mini.roles[MP.S.active] !== r, r)) { await page.evaluate(() => MP.openColours()); await page.click(`#chips .chip:has-text("${r}")`); } };
  const idle = () => page.waitForFunction(() => !MP.S.decoding && !MP.S.tapQueue.length, null, { timeout: 30000 });
  const tapAt = async (fx, fy) => { const [x, y] = await scr(fx, fy); await page.touchscreen.tap(x, y); await page.waitForTimeout(50); await idle(); };
  // choose a tool (tapping the chosen one again would choose nothing)
  const tool = async (t) => { if (await page.evaluate((t) => MP.S.tool !== t, t)) await page.click(`[data-tool="${t}"]`); };
  const cdp = await ctx.newCDPSession(page);
  const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const stroke = async (a, b) => { await tp('touchStart', a[0], a[1]); for (let k = 1; k <= 10; k++) await tp('touchMove', a[0] + (b[0] - a[0]) * k / 10, a[1] + (b[1] - a[1]) * k / 10); await tp('touchEnd'); await page.waitForTimeout(150); };

  // 1. Tap fill each part with its colour
  await tool('fill');
  for (const [fx, fy, role] of FILLS) {
    await pick(role);
    await tapAt(fx, fy);
    const v = (await roleIdx(role)) + 1;
    ok(await labelAt(fx, fy) === v, `${role}: tap paints it (${await count(v)} px)`);
    await page.click('#last-ok');
  }
  await page.screenshot({ path: path.join(out, 'phone-filled.png') });

  if (FILLS.length) {
    const [fx, fy, role] = FILLS[0], v = (await roleIdx(role)) + 1;
    // 2. Smaller / Larger change the latest fill; the bar shows; undo removes it
    const c0 = await count(v);
    await pick(role); await tapAt(fx, fy);
    ok(await page.isVisible('#last-bar') && /Painted/.test(await page.textContent('#last-info')), 'the bar shows "Just painted" after a tap');
    const n1 = await count(v);
    if (await page.isEnabled('#last-smaller')) {
      await page.click('#last-smaller'); const n2 = await count(v);
      ok(n2 <= n1, `Smaller paints less or the same (${n1} -> ${n2})`);
      await page.click('#last-larger'); ok(await count(v) === n1, 'Larger goes back');
    }
    // v1.2: more sizes than SAM's three (found after the tap), and − Smaller at the smallest asks for a smaller piece
    const sz = await page.evaluate(() => ({ n: MP.S.last.masks.length, sam: MP.S.last.masks.filter(x => x.level === 0.5).length, info: document.getElementById('last-info').textContent }));
    ok(sz.n > sz.sam && /size \d+\/\d+/.test(sz.info), `more sizes are offered (${sz.n}, SAM's own ${sz.sam}; "${sz.info}")`);
    while (await page.evaluate(() => MP.S.last.idx > 0)) await page.click('#last-smaller');
    const s0 = await page.evaluate(() => ({ c: MP.S.last.masks[0].c, n: MP.S.last.masks.length }));
    if (await page.isEnabled('#last-smaller')) { await page.click('#last-smaller'); await idle(); }
    const s1 = await page.evaluate(() => ({ c: MP.S.last.masks[0].c, n: MP.S.last.masks.length, idx: MP.S.last.idx, no: !!MP.S.last.noSmaller }));
    ok((s1.n > s0.n && s1.c < s0.c && s1.idx === 0) || s1.no, `− Smaller at the smallest finds a smaller piece or says there is none (${s0.c} -> ${s1.c} px, ${s0.n} -> ${s1.n} sizes)`);
    await page.evaluate(() => { MP.S.prefShift = 0; });
    await page.click('#last-undo');
    ok(await count(v) === c0, `↶ Undo in the bar removes the tap (${await count(v)} vs ${c0})`);

    // 3. Keep other colours: a big fill of another colour doesn't spread over this one
    if (FILLS.length > 1) {
      const [gx, gy, r2] = FILLS[1], v2 = (await roleIdx(r2)) + 1;
      const before = await count(v);
      await pick(r2); await tapAt(gx, gy);
      while (await page.isEnabled('#last-larger')) await page.click('#last-larger');
      ok(await count(v) === before, `with "Keep other colours", the largest ${r2} piece leaves ${role} alone`);
      await page.click('#last-undo');
      // tapping on a painted part with another colour repaints it
      await tapAt(fx, fy);
      ok(await labelAt(fx, fy) === v2, `tapping ${role} with ${r2} chosen repaints it`);
      await page.click('#last-undo');
      ok(await labelAt(fx, fy) === v, 'undo brings it back');
    }

    // 4. Tap erase removes the piece under the finger
    await tool('erase');
    await tapAt(fx, fy);
    ok(await labelAt(fx, fy) === 0 && /Removed/.test(await page.textContent('#last-info')), 'Eraser tap removes the painted piece');
    await page.click('#last-undo');
    ok(await labelAt(fx, fy) === v, 'undo puts it back');

    // 5. Eraser drag rubs out; Brush drag paints
    const [sx, sy] = await scr(fx, fy);
    const e0 = await count(v);
    await page.evaluate(() => { document.getElementById('brush-size').value = 16; });
    await stroke([sx - 8, sy], [sx + 8, sy]);
    ok(await count(v) < e0, `Eraser drag rubs out (${e0} -> ${await count(v)})`);
    await page.click('#btn-undo');
    ok(await count(v) === e0, 'undo the rub-out');
    // with Snap to edges on, the Eraser still removes everything under it (v0.9: snapped, it removed almost nothing),
    // and a stroke starting on another colour (the disc trim) still rubs out the armour
    const rub = async (snap) => { await page.evaluate((s) => { document.getElementById('snap').checked = s; }, snap); const c = await count(v); await stroke([sx - 25, sy - 6], [sx + 25, sy + 6]); const d = c - await count(v); if (d) await page.click('#btn-undo'); return d; };
    const rs = await rub(true), rf = await rub(false);
    await page.check('#snap');
    ok(rs > 0 && rs >= rf * 0.95, `Eraser drag removes the same with Snap on (${rs} vs ${rf} px)`);
    await tool('brush');
    await pick(role);
    const b0 = await count(v);
    const [bx, by] = await scr(0.5, 0.95);
    await page.uncheck('#snap');
    await stroke([bx - 20, by], [bx + 20, by]);
    ok(await count(v) > b0, 'Brush drag paints');
    await page.check('#snap');
    await page.click('#btn-undo');
  }

  // 6. Cut a bit out of an earlier fill (crest + face, then erase-tap the face)
  if (process.env.CUT) {
    const [ix, iy, ex, ey] = JSON.parse(process.env.CUT);
    await tool('fill');
    await pick('Hair');
    await page.evaluate(() => { MP.S.prefShift = 0; });
    await tapAt(ix, iy);
    const hv = (await roleIdx('Hair')) + 1;
    ok(await labelAt(ex, ey) === hv, 'fill covers the spot to cut out');
    const a = await count(hv);
    await tool('erase');
    await tapAt(ex, ey);
    const b = await count(hv);
    ok(await labelAt(ix, iy) === hv && await labelAt(ex, ey) === 0 && b > a * 0.2, `erase tap cuts that bit out and keeps the rest (${a} -> ${b})`);
    ok(/Less/.test(await page.textContent('#last-smaller')), 'buttons read − Less / + More for a removal');
    await page.screenshot({ path: path.join(out, 'phone-cut.png') });
    await page.click('#last-ok');
  }

  // 7. Snapping brush stops at a crevice (compare the same stroke with snapping on and off)
  if (process.env.EDGE) {
    const [x, y, dx, dy] = JSON.parse(process.env.EDGE);
    await tool('brush'); await pick('Eyes & gems');
    const gv = (await roleIdx('Eyes & gems')) + 1;
    await page.uncheck('#protect');
    await page.evaluate(() => { document.getElementById('brush-size').value = 16; });
    const a = await scr(x, y), b = await scr(x + dx, y + dy);
    await stroke(a, b); const snapped = await count(gv); await page.click('#btn-undo');
    await page.uncheck('#snap'); await stroke(a, b); const free = await count(gv); await page.click('#btn-undo');
    await page.check('#snap'); await page.check('#protect');
    ok(snapped > 0 && snapped < free * 0.9, `snapping keeps the brush inside the lines (${snapped} vs ${free} px unsnapped)`);
    // ...but a stroke inside one part paints most of what a free stroke does (INPART='[x,y,dx,dy]')
    if (process.env.INPART) {
      const [x, y, dx, dy] = JSON.parse(process.env.INPART);
      await page.uncheck('#protect');
      const a = await scr(x, y), b = await scr(x + dx, y + dy);
      await stroke(a, b); const sn = await count(gv); await page.click('#btn-undo');
      await page.uncheck('#snap'); await stroke(a, b); const fr = await count(gv); await page.click('#btn-undo');
      await page.check('#snap'); await page.check('#protect');
      ok(sn >= fr * 0.8, `a snapped stroke inside one part isn't boxed in (${sn} vs ${fr} px unsnapped)`);
    }
  }

  // 7b. Taps stay local: a far-off separate piece of the AI's outline is dropped, and zoomed in (even after
  //     + Larger) a tap takes the piece on screen rather than the whole figure. ZOOM='[x,y]': a small part to zoom on.
  ok(await page.evaluate(() => {
    const w = 200, h = 200, M = new Uint8Array(w * h), at = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) M[y * w + x] = 1; };
    at(10, 10, 50, 50); at(53, 10, 80, 50); at(150, 150, 190, 190); // tapped piece, a piece 3 px away (the gap here is 4), a far piece
    MP.localise(M, w, h, 30 * w + 30);
    return M[30 * w + 30] && M[30 * w + 60] && !M[170 * w + 170];
  }), 'a tap keeps its own piece and pieces next to it, and drops a far-off separate piece');
  if (process.env.ZOOM) {
    const [zx, zy] = JSON.parse(process.env.ZOOM);
    await tool('fill');
    const n = await page.evaluate(async ([zx, zy]) => {
      const S = MP.S, w = S.orig.width, h = S.orig.height, cv = document.getElementById('view');
      const s = S.view.s * 6; S.view = { s, x: cv.clientWidth / 2 - zx * w * s, y: cv.clientHeight / 2 - zy * h * s }; MP.draw();
      MP.finishLast(); S.prefShift = 10; // as if + Larger had been pressed (a lot) on an earlier tap
      const before = S.mini.labels.slice();
      MP.onTap(Math.floor(zx * w), Math.floor(zy * h));
      while (S.decoding || S.tapQueue.length) await new Promise(r => setTimeout(r, 30));
      let n = 0; S.mini.labels.forEach((v, i) => { if (v !== before[i]) n++; });
      return [n, w * h];
    }, [zx, zy]);
    ok(n[0] > 0 && n[0] < n[1] * 0.05, `zoomed in, a tap after + Larger paints the piece on screen, not the figure (${n[0]} px)`);
    await page.click('#last-undo');
    await page.evaluate(() => { MP.S.prefShift = 0; });
    await page.evaluate(() => document.querySelector('#btn-menu').click());
    await page.click('text=Fit to screen');
  }

  // 8. Tapping the chosen tool again chooses nothing: one finger then moves the picture, taps paint nothing
  await tool('fill');
  await page.click('[data-tool="fill"]');
  ok(await page.evaluate(() => MP.S.tool === 'none' && !document.querySelector('[data-tool].on')), 'tapping the chosen tool again chooses nothing');
  {
    const v0 = await page.evaluate(() => MP.S.view.x), p0 = await page.evaluate(() => MP.S.mini.labels.slice().join(''));
    const [cx, cy] = await scr(0.5, 0.5);
    await stroke([cx, cy], [cx + 60, cy + 20]);
    ok(Math.abs(await page.evaluate(() => MP.S.view.x) - v0 - 60) < 2, 'with nothing chosen, one finger moves the picture');
    await page.touchscreen.tap(cx, cy); await page.waitForTimeout(100);
    ok(await page.evaluate((p0) => MP.S.mini.labels.join('') === p0 && !MP.S.tapQueue.length, p0), '...and a tap paints nothing');
  }
  await page.click('[data-tool="fill"]');
  ok(await page.evaluate(() => MP.S.tool === 'fill'), 'tapping a tool chooses it again');

  // 9. Paint editor via the chosen chip, schemes, share link
  const role = FILLS.length ? FILLS[0][2] : 'Armour';
  await pick(role);
  ok(await page.isVisible('#pe') && await page.isVisible('#pe .swatch[title="Emerald"]') && !(await page.isVisible('#sheet')), 'v2.9: the chosen colour\'s paint editor is always shown in Paint mode');
  {
    const cv = await page.evaluate(() => { const r = document.getElementById('view').getBoundingClientRect(), d = document.getElementById('panel').getBoundingClientRect(); return [r.width, d.top - r.top, r.top, innerHeight]; });
    ok(cv[0] > 100 && cv[1] > 100 && cv[2] < cv[3], `the picture is visible with the paint editor (${cv.map(Math.round).join(',')})`);
  }
  await page.click('.swatch[title="Emerald"]');
  ok(await page.evaluate((r) => MP.S.mini.paint[r].name === 'Emerald', role), 'paint editor sets a colour');
  // v3.0: 🎛 Mix… opens Colour / Strength / Light sliders that set any colour (and the hex box)
  await page.click('#pe .swatch.mix');
  await page.locator('.mixer input[type=range]').first().evaluate(e => { e.value = 200; e.dispatchEvent(new Event('input')); });
  const mixed = await page.evaluate((r) => MP.S.mini.paint[r].hex, role);
  await page.fill('.mixer .mixhex', '#123456');
  ok(mixed !== '#2e8b57' && /^#[0-9a-f]{6}$/.test(mixed) && await page.evaluate((r) => MP.S.mini.paint[r].hex === '#123456', role), `the colour mixer sets any colour (${mixed}, then #123456 typed)`);
  await page.click('.mixer .mixdone');
  // v3.3: ◆ Diamonds adds a pattern in a second colour (the Pattern slot sets it), None removes it
  {
    const sum = () => page.evaluate(() => { const d = MP.S.outCv.getContext('2d').getImageData(0, 0, MP.S.outCv.width, MP.S.outCv.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7; return s; });
    await page.waitForTimeout(300); const s0 = await sum();
    await page.click('#pe .seg.look [data-look="pattern"]');
    ok(await page.isVisible('#pe .patsec') && !(await page.isVisible('#pe .pepane:not(.hidden) .swatches.strip')) && !(await page.isVisible('#pe .pepane:not(.hidden) .slider >> text=Shading')), 'v3.5: the editor\'s ◆ Pattern tab shows the patterns only');
    await page.click('#pe .patsec .chip[data-k="diamond"]'); await page.waitForTimeout(500);
    const pt = await page.evaluate((r) => MP.S.mini.paint[r].pattern, role), s1 = await sum();
    ok(pt && pt.kind === 'diamond' && await page.isVisible('#pe .peslots [data-t="colour2"]') && s1 !== s0, `◆ Diamonds adds a pattern in a second colour (${pt && pt.hex}) and the picture changes`);
    await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('#pe .peslots [data-t="colour2"]');
    const C2 = '#pe .pepane[data-t="colour2"]';
    ok(await page.isVisible(C2 + ' .swatch[title="Black"]') && await page.isVisible(C2 + ' .finish .slider >> text=Shading'), 'v10.5: the Colour 2 button shows its paint, with the same options as the main colour');
    await page.click(C2 + ' .swatch[title="Black"]');
    ok(await page.evaluate((r) => MP.S.mini.paint[r].pattern.name === 'Black' && MP.S.mini.paint[r].name !== 'Black', role), '...which sets the second colour (the main colour stays)');
    // v4.0: Colour 2 has its own shade / wash / highlight and finish
    await page.waitForTimeout(400); const c2a = await sum();
    await page.click(C2 + ' .slot[data-slot="shade"]'); await page.click(C2 + ' .swatch[title="Deep Crimson"]'); await page.waitForTimeout(400);
    const c2b = await sum(), P2 = await page.evaluate((r) => MP.S.mini.paint[r], role);
    ok(P2.pattern.shadeHex && !P2.shadeHex && c2b !== c2a, `v4.0: Colour 2's own shade colour (${P2.pattern.shadeHex}) changes the picture`);
    await page.locator(C2 + ' .finish .slider', { hasText: 'Shading' }).locator('input').first().evaluate(e => { e.value = 0.2; e.dispatchEvent(new Event('input')); });
    await page.waitForTimeout(400);
    ok(await page.evaluate((r) => MP.S.mini.paint[r].pattern.shade === 0.2 && MP.S.mini.paint[r].shade !== 0.2, role) && await sum() !== c2b, '...and its own Shading');
    await page.click(C2 + ' .autoall button');
    await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('#pe .peslots [data-t="pattern"]');
    // v3.4: checks, stripes and scales draw differently (each changes the picture)
    const sums = [s1];
    for (const k of ['checks', 'stripes', 'scales']) { await page.click(`#pe .patsec .chip[data-k="${k}"]`); await page.waitForTimeout(400); sums.push(await sum()); }
    ok(new Set(sums).size === 4 && await page.evaluate((r) => MP.S.mini.paint[r].pattern.kind === 'scales' && MP.S.mini.paint[r].pattern.name === 'Black', role), 'v3.4: ▦ Checks, ▥ Stripes and ⌓ Scales each draw differently (keeping the second colour)');
    // v3.9: Shape from 🧠 AI 3D: the depth model runs once and the pattern follows its shape instead
    await page.click('#pe .shape-row .chip[data-s="ai"]');
    await page.waitForFunction(() => MP.S.mini.depth, null, { timeout: 180000 }).catch(() => {});
    await page.waitForTimeout(800);
    const sai = await sum(), dep = await page.evaluate(() => MP.S.mini.depth && [MP.S.mini.depth.w, MP.S.mini.depth.h]);
    ok(dep && sai !== sums[3] && await page.evaluate(() => MP.S.mini.shape === 'ai'), `v3.9: 🧠 AI 3D works out a depth map (${dep && dep.join('×')}) and the pattern follows it`);
    await page.click('#pe .shape-row .chip[data-s="outline"]'); await page.waitForTimeout(600);
    ok(await sum() === sums[3], '...and Outline puts it back');
    const sc = await sum();
    await page.locator('#pe .patsec .slider', { hasText: 'Opacity' }).locator('input').evaluate(e => { e.value = 0.4; e.dispatchEvent(new Event('input')); });
    await page.waitForTimeout(400);
    ok(await page.evaluate((r) => MP.S.mini.paint[r].pattern.opacity === 0.4, role) && await sum() !== sc, 'v3.8: the pattern\'s Opacity lets the paint show through');
    await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('#pe .seg.look [data-look="solid"]'); await page.waitForTimeout(500);
    ok(!(await page.evaluate((r) => MP.S.mini.paint[r].pattern, role)) && await sum() === s0 && !(await page.isVisible('#pe .peslots [data-t="colour2"]')), '...and Solid takes it off again (and the Colour 2 button goes)');
  }
  // v4.0: the finish sliders are in the Colour tab, under the colours; ⋯ More has the colour's actions
  ok(await page.evaluate(() => { const p = document.querySelector('#pe .pepane[data-t="colour"]'), f = p.querySelector('.finish'), g = p.querySelector('.swatches.strip');
    return !p.classList.contains('hidden') && f && /Shading/.test(f.textContent) && /Metallic/.test(f.textContent) && (g.compareDocumentPosition(f) & 4); }) && !(await page.isVisible('#pe .petabs [data-t="finish"]')), 'v4.0: the finish (Shading … Metallic) is in 🎨 Colour, under the colours');
  await page.click('#pe .petabs [data-t="more"]');
  ok(await page.isVisible('#pe-del') && await page.isVisible('#pe-ren') && !(await page.isVisible('#pe .slider')), 'v3.5: ⋯ More shows rename / delete');
  await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('#pe .seg.look .on'); // (v10.5: the look chosen goes back to its paint)
  await page.click('.swatch[title="Emerald"]');
  // v1.2: its shade colour can be chosen separately (changes the render) and set back to auto
  {
    const px = () => page.evaluate(() => { const c = MP.S.outCv, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7; return s; });
    const settle = () => page.waitForTimeout(400);
    await settle(); const a = await px();
    await page.click('.slot[data-slot="shade"]');
    ok(/auto/.test(await page.textContent('#pe-name')), 'Shade starts on auto');
    await page.click('.swatch[title="Deep Crimson"]');
    await settle(); const b = await px();
    const sh = await page.evaluate((r) => MP.S.mini.paint[r], role);
    ok(sh.shadeHex && sh.name === 'Emerald' && b !== a, `a chosen shade colour changes the shadows only (${sh.shadeHex}, base still ${sh.name})`);
    ok(await page.isVisible('#pe-autoall'), 'v3.1: ↺ Reset to auto shows once shade has its own colour');
    await page.click('.slot[data-slot="wash"]'); await page.click('.swatch[title="Navy"]');
    await page.click('#pe-autoall'); await settle();
    const ra = await page.evaluate((r) => MP.S.mini.paint[r], role);
    ok(!ra.shadeHex && !ra.washHex && !ra.hiHex && ra.name === 'Emerald' && !(await page.isVisible('#pe-autoall')) && await px() === a, '...and puts shade, wash and highlight back on auto (the base stays)');
    await page.click('.slot[data-slot="shade"]'); await page.click('.swatch[title="Deep Crimson"]');
    await page.click('#pe-auto'); await settle();
    ok(!(await page.evaluate((r) => MP.S.mini.paint[r].shadeHex, role)) && await px() === a, 'Auto puts the shade back');
    await page.click('.slot[data-slot="base"]');
  }
  // v3.4: a transfer: tap a symbol, then the picture; it's drawn there; ↶ takes it away
  {
    const sum = () => page.evaluate(() => { const d = MP.S.outCv.getContext('2d').getImageData(0, 0, MP.S.outCv.width, MP.S.outCv.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7; return s; });
    await page.waitForTimeout(300); const s0 = await sum();
    await page.click('[data-mode="transfers"]');
    ok(await page.isVisible('#tr') && !(await page.isVisible('#palette')) && !(await page.isVisible('#tools')), 'v3.5: ⭐ Transfers is a mode of its own (the paint panel is hidden)');
    await page.click('.tr-shape[data-k="skull"]');
    const fx = FILLS.length ? FILLS[0] : [0.5, 0.5]; const [tx, ty] = await scr(fx[0], fx[1]);
    await page.touchscreen.tap(tx, ty); await page.waitForTimeout(600);
    const tr = await page.evaluate(() => MP.S.mini.transfers);
    ok(tr && tr.length === 1 && tr[0].shape === 'skull' && Math.abs(tr[0].x - fx[0]) < 0.02 && await sum() !== s0 && await page.isVisible('.tr-del'), `a transfer is placed where the picture is tapped and drawn (${tr && tr[0] && tr[0].x.toFixed(2)},${tr && tr[0] && tr[0].y.toFixed(2)})`);
    const [ex, ey] = await scr(fx[0] > 0.5 ? 0.05 : 0.95, 0.05);
    await page.touchscreen.tap(ex, ey); await page.waitForTimeout(300); const off = await page.evaluate(() => MP.S.trSel);
    await page.touchscreen.tap(tx, ty); await page.waitForTimeout(300); const on = await page.evaluate(() => MP.S.trSel);
    ok(off === -1 && on === 0 && await page.isVisible('.tr-del'), `v3.5: tapping a transfer on the picture chooses it, tapping elsewhere lets it go (${off}, ${on})`);
    // v3.6: ⧉ Copy makes a second one, ready to move; a drag that starts away from it slides it by the same amount; a tap puts it there
    await page.click('.tr-copy'); await page.waitForTimeout(300);
    const c0 = await page.evaluate(() => ({ n: MP.S.mini.transfers.length, sel: MP.S.trSel, mv: MP.S.trMove, x: MP.S.mini.transfers[1].x, y: MP.S.mini.transfers[1].y }));
    ok(c0.n === 2 && c0.sel === 1 && c0.mv && await page.textContent('.tr-move') === '✓ Done', '⧉ Copy makes another one, chosen and ready to move');
    const [dx0, dy0] = await scr(0.5, 0.15), [dx1, dy1] = await scr(0.6, 0.25);
    await page.mouse.move(dx0, dy0); await page.mouse.down(); await page.mouse.move((dx0 + dx1) / 2, (dy0 + dy1) / 2, { steps: 4 }); await page.mouse.move(dx1, dy1, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(400);
    const c1 = await page.evaluate(() => MP.S.mini.transfers[1]);
    ok(Math.abs(c1.x - c0.x - 0.1) < 0.01 && Math.abs(c1.y - c0.y - 0.1) < 0.01, `a drag anywhere slides it along with the finger (${(c1.x - c0.x).toFixed(3)}, ${(c1.y - c0.y).toFixed(3)})`);
    const [qx, qy] = await scr(0.3, 0.6); await page.touchscreen.tap(qx, qy); await page.waitForTimeout(300);
    const c2 = await page.evaluate(() => [MP.S.mini.transfers[1].x, MP.S.trMove]);
    ok(Math.abs(c2[0] - 0.3) < 0.01 && c2[1], '...a tap puts it there (Move stays on)');
    await page.click('.tr-move');
    // v4.0: the chosen transfer's 🎨 Colour tab: Base / Shade / Wash / Highlight and its finish, like a colour's paint
    await page.waitForTimeout(300); const tc0 = await sum();
    await page.click('#tr .tr-colour .slot[data-slot="shade"]'); await page.click('#tr .tr-colour .swatch[title="Deep Crimson"]'); await page.waitForTimeout(400);
    const tc1 = await sum();
    await page.locator('#tr .tr-colour .slider', { hasText: 'Edge highlight' }).locator('input').evaluate(e => { e.value = 0.9; e.dispatchEvent(new Event('input')); });
    await page.waitForTimeout(400);
    const tsp = await page.evaluate(() => MP.S.mini.transfers[1]);
    ok(tsp.shadeHex && tsp.highlight === 0.9 && tc1 !== tc0 && await sum() !== tc1, `v4.0: a transfer has its own shade colour (${tsp.shadeHex}) and finish`);
    await page.click('#tr .trtabs [data-t="place"]');
    ok(await page.isVisible('#tr .tr-place .slider >> text=Size') && !(await page.isVisible('#tr .tr-colour')), '...and ✥ Place has its size, angle and the rest');
    const lim = await page.evaluate(() => { const r = [...document.querySelectorAll('#tr .tr-place .slider input')]; return [r[0].min, r[0].max, r[1].max]; });
    await page.locator('#tr .tr-place .slider input').first().evaluate(e => { e.value = 0; e.dispatchEvent(new Event('input')); });
    const smin = await page.evaluate(() => MP.S.mini.transfers[1].size);
    ok(smin < 0.01 && lim[2] === '359', `v3.6: smallest size ${(smin * 100).toFixed(1)}%, angle to 359°`);
    // v3.8: Opacity lets the paint show through; ＋ Add opens the symbols (hidden otherwise)
    await page.locator('#tr .tr-place .slider input').first().evaluate(e => { e.value = 600; e.dispatchEvent(new Event('input')); });
    await page.waitForTimeout(400); const o1 = await sum();
    await page.locator('#tr .tr-place .slider input').nth(2).evaluate(e => { e.value = 0.3; e.dispatchEvent(new Event('input')); });
    await page.waitForTimeout(400); const o2 = await sum();
    ok(await page.evaluate(() => MP.S.mini.transfers[1].opacity === 0.3) && o2 !== o1, 'v3.8: a transfer\'s Opacity changes how it\'s drawn');
    const shapesHidden = !(await page.isVisible('.tr-shape'));
    await page.click('.tr-add');
    ok(shapesHidden && await page.isVisible('.tr-shape[data-k="heart"]') && !(await page.isVisible('#tr .slider')), 'v3.8: the symbols show only after ＋ Add');
    await page.click('.tr-add');
    for (let k = 0; k < 4; k++) { await page.click('#btn-undo'); await page.waitForTimeout(300); }
    const ph = [];
    for (const md of ['transfers', 'parts', 'paint']) { await page.click(`[data-mode="${md}"]`); await page.waitForTimeout(200); ph.push(Math.round((await page.locator('#panel').boundingBox()).height)); }
    await page.click('[data-mode="transfers"]');
    ok(new Set(ph).size === 1, `v3.8: the panel stays the same height in every tab (${ph.join(', ')} px)`);
    await page.waitForTimeout(300);
    ok(await page.evaluate(() => !(MP.S.mini.transfers || []).length) && await sum() === s0, '...and ↶ takes it away');
    await page.click('[data-mode="paint"]');
  }
  // choosing another colour shows its paint in the editor
  {
    await page.evaluate(() => MP.openColours()); const other = await page.evaluate((r) => MP.S.mini.roles.find(x => x !== r && [...document.querySelectorAll('#chips .chip')].some(b => b.textContent.trim() === x)), role); await page.evaluate(() => MP.openColours(false));
    if (other) {
      await page.evaluate(() => MP.openColours()); await page.locator('#chips .chip', { hasText: other }).first().click();
      ok(await page.evaluate((o) => MP.S.edRole === o && MP.S.mini.roles[MP.S.active] === o, other), `choosing ${other} shows its paint in the editor`);
      await pick(role);
    }
  }
  page.once('dialog', d => d.accept('Test scheme'));
  await page.click('#btn-schemes');
  await page.click('#sc-new');
  await page.waitForFunction(() => MP.S.schemes.length === 1);
  ok(true, 'scheme saved');
  await page.click('#sheet-close');
  await page.screenshot({ path: path.join(out, 'phone.png') });
  const png = await page.evaluate(() => MP.S.outCv.toDataURL('image/png'));
  fs.writeFileSync(path.join(out, 'painted.png'), Buffer.from(png.split(',')[1], 'base64'));

  // 9b. ✨ Parts: the AI guesses the parts and paints the base; tapping a part paints exactly that part
  {
    await page.click('[data-mode="parts"]');
    ok(await page.evaluate(() => MP.S.mode === 'parts' && MP.S.tool === 'none' && !document.getElementById('ptools').classList.contains('hidden') && document.getElementById('palette').classList.contains('hidden')), '🧩 Parts mode shows the parts tools instead of the paint tools');
    await page.click('#btn-parts');
    await page.waitForFunction(() => MP.S.mini.parts && !MP.S.tapQueue.length && !MP.S.decoding, null, { timeout: 180000 });
    const g = await page.evaluate(() => { const S = MP.S, b = S.mini.roles.indexOf('Base') + 1; return { n: S.mini.parts.reduce((a, b) => Math.max(a, b), 0), shown: true, base: b ? S.mini.labels.filter(v => v === b).length : -1 }; });
    ok(g.n >= 4 && g.shown, `✨ Parts finds parts and shows them (${g.n})`);
    ok(g.base > 0, `...and the base is painted (${g.base} px)`);
    await page.click('[data-mode="paint"]');
    ok(await page.evaluate(() => MP.S.mode === 'paint' && MP.S.tool === 'fill' && MP.S.byParts), '🎨 Paint mode brings the palette back');
    ok(await page.evaluate(() => ['tools', 'tool-opts'].every(id => document.getElementById(id).classList.contains('hidden'))), 'v2.8: with parts, Paint hides the drawing tools (Tap fill, Brush, Eraser, Snap, Keep other colours)');
    const r = await page.evaluate(async () => {
      const S = MP.S, w = S.orig.width, P = S.mini.parts, L = S.mini.labels, cnt = new Map();
      for (let i = 0; i < P.length; i++) if (P[i] && !L[i]) cnt.set(P[i], (cnt.get(P[i]) || 0) + 1);
      const [pid] = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]; // the biggest unpainted part
      let i0 = -1, best = -1; // a pixel deep inside it
      for (let i = w; i < P.length - w; i++) if (P[i] === pid && P[i - 1] === pid && P[i + 1] === pid && P[i - w] === pid && P[i + w] === pid && !L[i]) { i0 = i; if (Math.random() < 0.02) break; }
      MP.setActive(0); const nr = S.mini.roles.length;
      const before = L.slice();
      MP.onTap(i0 % w, Math.floor(i0 / w));
      while (S.decoding || S.tapQueue.length) await new Promise(r => setTimeout(r, 30));
      const v = S.active + 1, own = S.mini.roles.length === nr + 1 && v === nr + 1 && S.edRole === S.mini.roles[v - 1];
      let inPart = 0, outside = 0, partFree = 0;
      for (let i = 0; i < P.length; i++) { const ch = S.mini.labels[i] === v && before[i] !== v; if (P[i] === pid && !before[i]) partFree++; if (ch && P[i] === pid) inPart++; else if (ch) outside++; }
      return { own, inPart, outside, partFree, nPart: P.filter(x => x === pid).length, all: P.every((x, i) => x !== pid || S.mini.labels[i] === v) };
    });
    ok(r.own && r.all && r.outside === 0, `v5.0: tapping an unpainted part gives it a colour of its own and opens it: the whole part, nothing else (${r.inPart}/${r.partFree} unpainted px, ${r.nPart} in part, ${r.outside} outside)`);
    await page.click('#btn-undo');
    // ✂ Split breaks the biggest part up (or says it can't); 🔗 Join puts two parts together; ↶ undoes
    const nParts = () => page.evaluate(() => { const s = new Set(MP.S.mini.parts); s.delete(0); return s.size; });
    const big = () => page.evaluate(() => { const S = MP.S, P = S.mini.parts, w = S.orig.width, cnt = new Map(); for (const v of P) if (v) cnt.set(v, (cnt.get(v) || 0) + 1);
      const ids = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
      const inside = (id) => { for (let i = w; i < P.length - w; i++) if (P[i] === id && P[i - 1] === id && P[i + 1] === id && P[i - w] === id && P[i + w] === id) return [i % w, Math.floor(i / w)]; };
      return [inside(ids[0]), inside(ids[1])]; });
    const ptap = (p) => page.evaluate(async (p) => { const S = MP.S; MP.onTap(p[0], p[1]); await new Promise(r => setTimeout(r, 50)); while (S.decoding || S.tapQueue.length) await new Promise(r => setTimeout(r, 30)); }, p);
    await page.click('[data-mode="parts"]');
    await page.click('[data-ptool="split"]');
    ok(await page.evaluate(() => MP.S.ptool === 'split' && MP.S.tool === 'none'), '✂ Split chosen: taps act on parts');
    const n0 = await nParts(), [p1] = await big();
    await ptap(p1); // v9.8: a tap only chooses the part; ✨ AI split splits it
    ok(await nParts() === n0 && (await page.textContent('#btn-parts')).includes('Find subparts'), 'a tap in Split only chooses the part; ✨ Find parts reads Find subparts');
    await page.click('#btn-parts'); await page.evaluate(async () => { await new Promise(r => setTimeout(r, 50)); while (MP.S.decoding || MP.S.tapQueue.length) await new Promise(r => setTimeout(r, 30)); });
    const n1 = await nParts();
    ok(n1 > n0 || /no smaller parts/.test(await page.textContent('#status')), `splitting a part gives more parts, or says it can't (${n0} -> ${n1})`);
    await page.click('[data-ptool="join"]');
    const [q1, q2] = await big();
    await ptap(q1); await ptap(q2);
    const n2 = await nParts();
    ok(n2 === n1 - 1, `🔗 Join puts two parts together (${n1} -> ${n2})`);
    await page.click('#btn-undo');
    ok(await nParts() === n1, 'undo splits them again');
    // ✦ Pick makes a new part from a tap; ⌫ Remove removes a part
    await page.click('[data-ptool="pick"]');
    const pk = await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, ix = Math.floor(0.5 * w), iy = Math.floor(0.3 * h);
      const n0 = new Set(S.mini.parts).size; MP.onTap(ix, iy); await new Promise(r => setTimeout(r, 50)); while (S.decoding || S.tapQueue.length) await new Promise(r => setTimeout(r, 30));
      return { id: S.mini.parts[iy * w + ix], last: S.last && S.last.layer, info: document.getElementById('last-info').textContent, n0, n1: new Set(S.mini.parts).size, ix, iy }; });
    ok(pk.id > 0 && pk.last === 'parts' && /New part/.test(pk.info), `✦ Pick makes the tapped piece a part (${pk.n0 - 1} -> ${pk.n1 - 1} parts)`);
    await page.click('#last-ok');
    const wh = await page.evaluate(() => [MP.S.orig.width, MP.S.orig.height]);
    // ✦ Pick: a scribble along the sash makes it a part; ✨ Tidy edges runs and ↶ undoes it
    {
      const pts = [[195, 365], [230, 340], [265, 318], [295, 300]], sp = [];
      for (const [x, y] of pts) sp.push(await scr(x / wh[0], y / wh[1]));
      await tp('touchStart', ...sp[0]);
      for (let k = 1; k < sp.length; k++) for (let j = 1; j <= 6; j++) await tp('touchMove', sp[k - 1][0] + (sp[k][0] - sp[k - 1][0]) * j / 6, sp[k - 1][1] + (sp[k][1] - sp[k - 1][1]) * j / 6);
      await tp('touchEnd'); await page.waitForTimeout(100);
      await page.waitForFunction(() => !MP.S.decoding && !MP.S.tapQueue.length);
      const sc = await page.evaluate((pts) => { const S = MP.S, w = S.orig.width, t = S.last, id = S.selPart; let on = 0; for (const [x, y] of pts) on += S.mini.parts[y * w + x] === id;
        return { scribble: !!(t && t.scribble), on, c: t ? t.masks[t.idx].c : 0, id }; }, pts);
      ok(sc.scribble && sc.on >= 3 && sc.c > 1500 && sc.c < 25000, `✦ Pick: a scribble along the sash makes it a part (${sc.c} px, ${sc.on}/4 scribble points in it)`);
      await page.click('#last-ok');
      const p0 = await page.evaluate(() => MP.S.mini.parts.join(''));
      await page.click('#btn-tidy');
      await page.waitForFunction(() => !MP.S.tidying, null, { timeout: 30000 });
      ok(/Edges tidied/.test(await page.textContent('#status')), `✨ Tidy edges runs ("${await page.textContent('#status')}")`);
      await page.click('#btn-undo');
      ok(await page.evaluate((p0) => MP.S.mini.parts.join('') === p0, p0), '↶ undoes Tidy edges');
    }
    // 🖌 Brush / ⌫ Eraser edit the chosen part only (made-up part map: part 1 left of cx, part 2 right, a speck of 2 in 1)
    await page.click('[data-ptool="brush"]');
    ok(await page.isVisible('#brush-size') && await page.isVisible('#sel-row') && !(await page.isVisible('#protect-opt')), 'Parts 🖌 Brush shows the size and the chosen part');
    const ed = await page.evaluate(() => {
      const S = MP.S, w = S.orig.width, h = S.orig.height, keep = S.mini.parts.slice(), P = S.mini.parts, cx = w >> 1, cy = h >> 1, at = (x, y) => P[y * w + x];
      const reset = () => { P.fill(0); for (let y = cy - 30; y < cy + 30; y++) for (let x = cx - 60; x < cx + 60; x++) P[y * w + x] = x < cx ? 1 : 2;
        for (let y = cy + 20; y < cy + 23; y++) for (let x = cx - 50; x < cx - 47; x++) P[y * w + x] = 2; };
      const line = (erase, x0, y0, x1, y1) => { MP.startStroke(x0, y0, erase); for (let k = 1; k <= 20; k++) MP.dab(x0 + (x1 - x0) * k / 20, y0 + (y1 - y0) * k / 20); MP.endStroke(); };
      document.getElementById('snap').checked = false;
      document.getElementById('brush-size').value = 10 * S.view.s; // 10 image px across
      const r = {};
      reset(); S.selPart = 1;
      line(false, cx - 20, cy, cx - 20, cy - 45); line(false, cx - 20, cy - 10, cx + 30, cy - 10);
      r.brushOut = at(cx - 20, cy - 40); r.brushOther = at(cx + 20, cy - 10); r.speck = at(cx - 49, cy + 21);
      reset(); S.selPart = 3; // a new part, drawn starting on part 2 and crossing into part 1
      line(false, cx + 30, cy + 5, cx - 30, cy + 5);
      r.carve = at(cx + 20, cy + 5); r.carveOther = at(cx - 20, cy + 5);
      for (const on of [true, false]) {
        reset(); S.selPart = 1; document.getElementById('give').checked = on;
        line(true, cx + 15, cy, cx - 50, cy); // crosses into part 2, then rubs out a strip of part 1 next to it
        r[on ? 'on' : 'off'] = { near: at(cx - 3, cy), far: at(cx - 40, cy), other: at(cx + 8, cy) };
      }
      S.mini.parts = keep; S.selPart = 0; document.getElementById('give').checked = true; document.getElementById('snap').checked = true; MP.updateOverlay();
      return r;
    });
    ok(ed.brushOut === 1 && ed.brushOther === 1, `Parts 🖌 Brush adds to the chosen part where there's no part, and (v7.1) a stroke from inside it takes over the part it goes into (${ed.brushOut}, ${ed.brushOther})`);
    ok(ed.carve === 3 && ed.carveOther === 1, `a Brush stroke takes over the part it starts on (carving a new part: ${ed.carve}), but not a third part (${ed.carveOther})`);
    ok(ed.speck === 1, `a stray speck of another part inside it is tidied away (${ed.speck})`);
    ok(ed.on.other === 2 && ed.off.other === 2, `Parts ⌫ Eraser only rubs out the chosen part (${ed.on.other}, ${ed.off.other})`);
    ok(ed.on.near === 2 && ed.on.far === 2 && ed.off.near === 0 && ed.off.far === 0, `"Give to the part next to it": the neighbour takes over what's rubbed out (${ed.on.near}, ${ed.on.far}); off, no part (${ed.off.near}, ${ed.off.far})`);
    // a real tap with the Brush (and with the Eraser) chooses the part and changes nothing
    for (const pt of ['brush', 'erase']) {
      if (await page.evaluate((pt) => MP.S.ptool !== pt, pt)) await page.click(`[data-ptool="${pt}"]`);
      await page.evaluate(() => { MP.S.selPart = 0; });
      const before = await page.evaluate(() => MP.S.mini.parts.join(''));
      const [tx, ty] = await scr(pk.ix / wh[0], pk.iy / wh[1]);
      await page.touchscreen.tap(tx, ty); await page.waitForTimeout(150);
      ok(await page.evaluate(([p, b]) => MP.S.selPart === MP.S.mini.parts[p.iy * MP.S.orig.width + p.ix] && MP.S.selPart > 0 && MP.S.mini.parts.join('') === b, [pk, before]), `a tap with the Parts ${pt === 'brush' ? '🖌 Brush' : '⌫ Eraser'} chooses the part (and changes nothing)`);
    }
    await page.click('#sel-del');
    ok(await page.evaluate((p) => MP.S.mini.parts[p.iy * MP.S.orig.width + p.ix] === 0, pk), '🗑 removes the chosen part');
    await page.click('[data-mode="paint"]');
    ok(await page.evaluate(() => MP.S.mode === 'paint' && MP.S.tool === 'fill' && !MP.S.last), 'back in 🎨 Paint, the tool is as before');
    // 🏷 Name: a real tap on a part opens the name sheet; a suggestion names it; Paint by names paints it; ↶ undoes
    await page.click('[data-mode="parts"]'); await page.click('[data-ptool="name"]');
    const nk = await page.evaluate(() => { const P = MP.S.mini.parts, w = MP.S.orig.width, c = new Uint32Array(256); for (const v of P) c[v]++;
      let id = 1; for (let k = 1; k < 256; k++) if (c[k] > c[id]) id = k;
      let best = -1, bd = -1; for (let i = 0; i < P.length; i += 7) { if (P[i] !== id) continue; const x = i % w, y = (i / w) | 0; let d = 0;
        while (d < 60 && P[i + d] === id && P[i - d] === id && P[i + d * w] === id && P[i - d * w] === id) d++; if (d > bd) { bd = d; best = i; } }
      return { id, ix: best % w, iy: (best / w) | 0 }; });
    const [nx, ny] = await scr(nk.ix / wh[0], nk.iy / wh[1]);
    await page.touchscreen.tap(nx, ny); await page.waitForTimeout(600); // (clicks just after it opens are dropped, v5.2)
    const sheetOpen = await page.isVisible('#sheet');
    ok(sheetOpen, '🏷 Name: a tap on a part opens the name sheet (and stays open)');
    if (sheetOpen) await page.locator('#sheet-body .chip', { hasText: /^Spikes$/ }).first().click();
    ok(await page.evaluate((id) => MP.S.mini.partNames[id] === 'Spikes' && MP.S.nameSpots.some(t => t.id === id), nk.id), '...a suggestion names it, and the name shows on the picture');
    ok(await page.evaluate(() => !MP.S.mini.photoPaint), '...and in a grey photo its colour keeps its default paint (no photo colour)');
    await page.click('[data-mode="paint"]');
    const spk = (id) => page.evaluate((id) => { const P = MP.S.mini.parts, L = MP.S.mini.labels, r = MP.S.mini.roles.indexOf('Spikes') + 1; let n = 0, y = 0; for (let i = 0; i < P.length; i++) if (P[i] === id) { n++; if (L[i] === r) y++; } return [y, n]; }, id);
    let sp = await spk(nk.id);
    ok(sp[0] === sp[1] && sp[1] > 0 && !(await page.isVisible('#btn-byname')), `v2.9: naming a part paints it in that name's colour (${sp[0]}/${sp[1]} px)`);
    // painted another colour, 🏷 Paint parts by their names shows and paints it back
    await page.evaluate((id) => { const S = MP.S, w = S.orig.width, P = S.mini.parts; MP.setActive(S.mini.roles.findIndex(r => r !== 'Spikes'));
      const i = P.findIndex((v, i) => v === id && P[i + 1] === id && P[i - 1] === id && P[i + w] === id && P[i - w] === id); const L = S.mini.labels, k = S.active + 1; for (let j = 0; j < P.length; j++) if (P[j] === id) L[j] = k; MP.partsChanged(); }, nk.id); // (v5.0: a tap no longer paints, and This part: renames a named part to match, so painted directly here)
    ok((await spk(nk.id))[0] === 0 && await page.isVisible('#btn-byname'), '...painted another colour, 🏷 Paint parts by their names shows');
    await page.click('#btn-byname');
    sp = await spk(nk.id);
    ok(sp[0] === sp[1] && sp[1] > 0, `...and paints the named part with that colour again (${sp[0]}/${sp[1]} px)`);
    // paint follows the parts: a piece split off a painted part keeps its colour; pixels added to a part take its colour
    const fol = await page.evaluate((id) => { const S = MP.S, P = S.mini.parts, L = S.mini.labels, w = S.orig.width;
      let nid = 1; while (P.includes(nid)) nid++;
      const idx = []; for (let i = 0; i < P.length; i++) if (P[i] === id) idx.push(i);
      const half = idx.slice(0, idx.length >> 1); for (const i of half) P[i] = nid; MP.partsChanged();
      const keep = half.every(i => L[i] === L[idx[idx.length - 1]]);
      const out = P.findIndex((v, i) => v !== id && v !== nid && P[i + 1] === nid); // a pixel next to the new part
      const before = L[out]; P[out] = nid; MP.partsChanged();
      return { keep, took: L[out] === L[half[0]], before, after: L[out] };
    }, nk.id);
    ok(fol.keep && fol.took, `...paint follows the parts: a split-off piece keeps its colour, a pixel added to a part takes it (${fol.before} -> ${fol.after})`);
    await page.click('#btn-undo');
    page.once('dialog', d => d.accept());
    await page.click('[data-mode="parts"]'); await page.click('#btn-parts-more'); await page.click('#btn-parts-clear'); await page.click('[data-mode="paint"]');
    ok(await page.evaluate(() => !MP.S.mini.parts), 'Clear all removes the parts');
  }

  // 10. A mini saved by v0.7 (part ids + areas) opens with its colours in place
  const mig = await page.evaluate(async () => {
    const m = { ...MP.S.mini, id: 'old-' + Date.now(), name: 'Old', roles: ['Armour', 'Hair'], labels: MP.S.mini.labels.slice(), areas: [null, { role: 'Hair' }, { role: 'Armour' }, { role: 'Gone' }] };
    for (let i = 0; i < m.labels.length; i++) m.labels[i] = i % 4;
    const db = await new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => r(q.result); });
    await new Promise(r => { const tx = db.transaction('minis', 'readwrite'); tx.objectStore('minis').put(m); tx.oncomplete = r; });
    return m.id;
  });
  await page.click('#btn-library');
  await page.click(`.item:has-text("Old") >> text=Open`);
  await page.waitForFunction((id) => MP.S.mini && MP.S.mini.id === id, mig);
  ok(await page.evaluate(() => { const m = MP.S.mini, L = m.labels; return !m.areas && m.roles[L[1] - 1] === 'Hair' && m.roles[L[2] - 1] === 'Armour' && m.roles[L[3] - 1] === 'Gone' && L[0] === 0; }), 'a v0.7 mini is converted (part ids -> colours)');

  // 11. share link round trip and reopen
  const link = await page.evaluate(() => { const sc = MP.S.schemes[0]; return location.pathname + '#scheme=' + btoa(unescape(encodeURIComponent(JSON.stringify({ name: 'Linked', roles: sc.roles })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); });
  await page.goto(new URL(link, url).href);
  await page.waitForFunction(() => window.MP && MP.S.schemes.some(s => s.name === 'Linked'), null, { timeout: 30000 });
  ok(true, 'share link imports the scheme');
  ok(await page.evaluate(() => !!(MP.S.mini && MP.S.mini.paint)), 'last miniature reopens after reload');
  // landscape
  await page.setViewportSize({ width: 860, height: 400 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, 'phone-landscape.png') });
  console.log(errors.length ? 'FAIL errors:\n' + errors.join('\n') : 'PASS no page errors');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
