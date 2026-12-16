// v4.7: ◐ Blend; v9.6: ◐ Fades to (top of 🎨 Colour) replaced it: a colour fades into another, linear or radial, across
// each part or the whole colour, with From / To / Angle / Centre; it changes the picture each way, its points can be
// dragged on the picture, it can be switched off, and it survives the parts changing. Old blends become fades. Quick (no AI).
// Needs the folder served on :8765:  node tools/blend-test.js [photo]
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(800);
  // two round parts named Armour (painted red), the bottom named Base
  await page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), L = S.mini.labels;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (Math.hypot(x - w * 0.3, y - h * 0.4) < w * 0.17) P[i] = 1; else if (Math.hypot(x - w * 0.7, y - h * 0.4) < w * 0.17) P[i] = 2; else if (y > h * 0.7) P[i] = 3;
      L[i] = P[i] === 1 || P[i] === 2 ? 1 : P[i] === 3 ? 9 : 0; }
    S.mini.parts = P; S.mini.partNames = { 1: 'Armour', 2: 'Armour', 3: 'Base' }; S.mini.paint.Armour = { name: 'Red', hex: '#b01818', shade: 1, wash: 0.5, highlight: 0.35 }; MP.partsChanged(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  const sum = () => page.evaluate(() => { const d = MP.S.outCv.getContext('2d').getImageData(0, 0, MP.S.outCv.width, MP.S.outCv.height).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7; return s; });
  const settle = () => page.waitForTimeout(450);
  await settle(); const s0 = await sum();
  ok(!(await page.isVisible('#pe .patsec .chip[data-k="blend"]').catch(() => false)), 'no ◐ Blend pattern any more');
  ok(await page.isVisible('#pe .seg.look [data-look="fade"]'), 'a plain colour (no pattern) has ◐ Fade');
  await page.click('#pe .seg.look [data-look="fade"]'); await page.click('#pe .peslots [data-t="fade"]');
  await page.click('#pe .pepane[data-t="fade"] .swatch[title="Sunshine Yellow"]'); await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); 
  await settle(); const s1 = await sum();
  const P = await page.evaluate(() => MP.S.mini.paint.Armour.fade);
  ok(P && P.hex === '#f2c81d' && true && s1 !== s0 && await page.isVisible('#pe .pepane[data-t="home"] .blendrow'), `◐ Fades to adds a fade (${P && P.hex}) and the picture changes`);
  // top to bottom: the top of a part is red, the bottom yellow
  const ends = () => page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, d = S.outCv.getContext('2d').getImageData(0, 0, w, h).data;
    const at = (fx, fy) => { const i = (Math.round(fy * h) * w + Math.round(fx * w)) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    const r = w * 0.17 / h; return [at(0.3, 0.4 - r * 0.85), at(0.3, 0.4 + r * 0.85)]; });
  const [top, bot] = await ends();
  ok(top[0] > top[1] * 1.6 && bot[1] > bot[0] * 0.6, `linear, 90°: red at the top of the part, yellow at the bottom (${top} / ${bot})`);
  const sl = (t, v) => page.locator('#pe .pepane[data-t="home"] details.fold:not(.hidden) .slider', { hasText: t }).locator('input').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, v);
  await page.click('#pe .blendrow .chip[data-type="radial"]'); await settle(); const s2 = await sum();
  ok(s2 !== s1 && await page.isVisible('#pe .pepane[data-t="home"] details.fold:not(.hidden) .slider >> text=Centre ↔') && !(await page.isVisible('#pe .pepane[data-t="home"] details.fold:not(.hidden) .slider >> text=Angle')), '◎ Radial draws differently (with Centre sliders instead of Angle)');
  await sl('From', 1); await sl('To', 0); await settle(); const s3 = await sum();
  ok(s3 !== s2, 'From / To reverse it');
  await page.click('#pe .blendrow .chip[data-type="linear"]'); await sl('From', 0); await sl('To', 1); await settle(); const s4 = await sum();
  await page.click('#pe .blendrow .chip[data-across="colour"]'); await sl('Angle', 0); await settle(); const s5 = await sum();
  await page.click('#pe .blendrow .chip[data-across="part"]'); await settle(); const s6 = await sum();
  ok(s5 !== s6 && s4 !== s6, 'Whole colour blends across both parts at once, Each part across each');
  // v4.9: the From / To points on the picture can be dragged (linear: direction and range; radial: the centre too)
  await page.click('#pe .blendrow .chip[data-across="part"]'); await settle();
  const drag = async (from, to) => { await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 }); await page.mouse.move(...to, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(450); };
  let hd = await page.evaluate(() => MP.blendHandles());
  ok(hd && hd.from && hd.to, `the blend's From and To points show on the picture (${hd && hd.from.map(Math.round)} → ${hd && hd.to.map(Math.round)})`);
  await page.screenshot({ path: path.join(__dirname, 'out', 'blend-handles.png') });
  const a0 = await page.evaluate(() => ({ ...MP.S.mini.paint.Armour.fade })), q0 = await sum();
  await drag(hd.to, [hd.to[0] + 60, hd.to[1] - 30]);
  const a1 = await page.evaluate(() => ({ ...MP.S.mini.paint.Armour.fade })), hd1 = await page.evaluate(() => MP.blendHandles());
  ok(a1.angle !== a0.angle && await sum() !== q0 && Math.hypot(hd1.from[0] - hd.from[0], hd1.from[1] - hd.from[1]) < 25, `dragging To turns and moves the blend (angle ${a0.angle}° → ${a1.angle}°, to ${(+a0.to).toFixed(2)} → ${a1.to.toFixed(2)}), From stays`);
  ok(await page.evaluate((v) => +document.querySelector('#pe .pepane[data-t="home"] details.fold:not(.hidden) .slider input[min="0"][max="359"]').value === v, a1.angle), '...and the Angle slider follows');
  // v5.1: linear From / To go where they're dragged, the other point stays; the middle handle slides both
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  hd = await page.evaluate(() => MP.blendHandles());
  await drag(hd.from, [hd.from[0] - 40, hd.from[1] + 20]); let hd2 = await page.evaluate(() => MP.blendHandles());
  ok(dist(hd2.to, hd.to) < 4 && dist(hd2.from, [hd.from[0] - 40, hd.from[1] + 20]) < 6, `linear: dragging From moves just From (to moved ${dist(hd2.to, hd.to).toFixed(1)} px, from lands ${dist(hd2.from, [hd.from[0] - 40, hd.from[1] + 20]).toFixed(1)} px off)`);
  const ang = await page.evaluate(() => MP.S.mini.paint.Armour.fade.angle), q1 = await sum();
  await drag(hd2.centre, [hd2.centre[0] + 30, hd2.centre[1] + 15]); const hd3 = await page.evaluate(() => MP.blendHandles());
  ok(dist(hd3.from, [hd2.from[0] + 30, hd2.from[1] + 15]) < 6 && dist(hd3.to, [hd2.to[0] + 30, hd2.to[1] + 15]) < 6 && await page.evaluate(() => MP.S.mini.paint.Armour.fade.angle) === ang && await sum() !== q1,
    'linear: the middle handle slides the whole blend (same angle, both points move)');
  await page.screenshot({ path: path.join(__dirname, 'out', 'blend-handles-free.png') });
  await page.click('#pe .blendrow .chip[data-type="radial"]'); await settle();
  hd = await page.evaluate(() => MP.blendHandles());
  const c0 = await page.evaluate(() => [MP.S.mini.paint.Armour.fade.cx, MP.S.mini.paint.Armour.fade.cy]);
  await drag(hd.centre, [hd.centre[0] + 25, hd.centre[1] + 25]);
  const c1 = await page.evaluate(() => [MP.S.mini.paint.Armour.fade.cx, MP.S.mini.paint.Armour.fade.cy]);
  hd = await page.evaluate(() => MP.blendHandles()); const t0 = await page.evaluate(() => MP.S.mini.paint.Armour.fade.to);
  await drag(hd.to, [hd.to[0], hd.to[1] + 30]);
  const t1 = await page.evaluate(() => MP.S.mini.paint.Armour.fade.to);
  ok(c1[0] > c0[0] && c1[1] > c0[1] && t1 !== t0, `radial: the centre and the To ring can be dragged (centre ${c0.map(v => v.toFixed(2))} → ${c1.map(v => v.toFixed(2))}, to ${t0.toFixed(2)} → ${t1.toFixed(2)})`);
  await page.screenshot({ path: path.join(__dirname, 'out', 'blend-handles-radial.png') });
  await page.click('#pe .petabs [data-t="more"]'); await page.waitForTimeout(200);
  ok(!(await page.evaluate(() => MP.blendHandles())), 'the points show only while the 🎨 Colour tab is open');
  await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('#pe .peslots [data-t="colour"]'); await page.waitForTimeout(200);
  ok(!!(await page.evaluate(() => MP.blendHandles())), '...also while looking at the colour itself');
  // the On tick box: off shows just the colour (the fade kept), on brings it back
  const onq = await sum(); await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('#pe .seg.look [data-look="solid"]'); await settle();
  ok(await page.evaluate(() => MP.S.mini.paint.Armour.fade.off === true) && await sum() === s0 && !(await page.evaluate(() => MP.blendHandles())), 'v10.5: Solid: the picture is just the colour again, no points, the fade kept');
  await page.evaluate(() => { const b = document.querySelector('#pe .pe-backb'); if (b && b.offsetParent) b.click(); }); await page.click('#pe .seg.look [data-look="fade"]'); await settle();
  ok(await sum() === onq && !('off' in await page.evaluate(() => MP.S.mini.paint.Armour.fade)), '◐ Fade again: the fade is back as it was');
  await page.evaluate(() => MP.partsChanged()); await settle();
  ok(await page.evaluate(() => !!MP.S.mini.paint.Armour.fade), 'the fade stays when the parts change');
  await page.screenshot({ path: path.join(__dirname, 'out', 'blend.png') });
  await b.close(); process.exit(fails ? 1 : 0);
})();
