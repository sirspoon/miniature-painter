// v4.7: ◐ Blend (Pattern tab): a colour blends into Colour 2, linear or radial, across each part or the whole colour,
// with From / To / Angle / Centre; it changes the picture each way and survives the parts changing. Quick (no AI).
// Needs the folder served on :8765:  node tools/blend-test.js [photo]
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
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
  await page.click('#pe .petabs [data-t="pattern"]'); await page.click('#pe .patsec .chip[data-k="blend"]');
  await page.click('#pe .petabs [data-t="colour2"]'); await page.click('#pe .pepane[data-t="colour2"] .swatch[title="Sunshine Yellow"]'); await page.click('#pe .petabs [data-t="pattern"]');
  await settle(); const s1 = await sum();
  const P = await page.evaluate(() => MP.S.mini.paint.Armour.pattern);
  ok(P && P.kind === 'blend' && P.hex === '#f2c81d' && s1 !== s0 && await page.isVisible('#pe .blendrow'), `◐ Blend adds a blend into Colour 2 (${P && P.hex}) and the picture changes`);
  // top to bottom: the top of a part is red, the bottom yellow
  const ends = () => page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, d = S.outCv.getContext('2d').getImageData(0, 0, w, h).data;
    const at = (fx, fy) => { const i = (Math.round(fy * h) * w + Math.round(fx * w)) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    const r = w * 0.17 / h; return [at(0.3, 0.4 - r * 0.85), at(0.3, 0.4 + r * 0.85)]; });
  const [top, bot] = await ends();
  ok(top[0] > top[1] * 1.6 && bot[1] > bot[0] * 0.6, `linear, 90°: red at the top of the part, yellow at the bottom (${top} / ${bot})`);
  const sl = (t, v) => page.locator('#pe .patsec .slider', { hasText: t }).locator('input').evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, v);
  await page.click('#pe .blendrow .chip[data-type="radial"]'); await settle(); const s2 = await sum();
  ok(s2 !== s1 && await page.isVisible('#pe .patsec .slider >> text=Centre ↔') && !(await page.isVisible('#pe .patsec .slider >> text=Angle')), '◎ Radial draws differently (with Centre sliders instead of Angle)');
  await sl('From', 1); await sl('To', 0); await settle(); const s3 = await sum();
  ok(s3 !== s2, 'From / To reverse it');
  await page.click('#pe .blendrow .chip[data-type="linear"]'); await sl('From', 0); await sl('To', 1); await settle(); const s4 = await sum();
  await page.click('#pe .blendrow .chip[data-across="colour"]'); await sl('Angle', 0); await settle(); const s5 = await sum();
  await page.click('#pe .blendrow .chip[data-across="part"]'); await settle(); const s6 = await sum();
  ok(s5 !== s6 && s4 !== s6, 'Whole colour blends across both parts at once, Each part across each');
  await page.evaluate(() => MP.partsChanged()); await settle();
  ok(await page.evaluate(() => MP.S.mini.paint.Armour.pattern && MP.S.mini.paint.Armour.pattern.kind === 'blend'), 'the blend stays when the parts change');
  await page.screenshot({ path: path.join(__dirname, 'out', 'blend.png') });
  await b.close(); process.exit(fails ? 1 : 0);
})();
