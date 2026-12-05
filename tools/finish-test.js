// v6.6: Shading changes only the shadows (it used to brighten the lit side too); Edge highlight brightens the lit side.
// No AI needed. Needs the folder served on :8765:   node tools/finish-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 } });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  await page.setInputFiles('#file-photo', photo); await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(500);
  await page.evaluate(async () => { const S = MP.S, P = new Uint8Array(S.orig.width * S.orig.height).fill(1); S.mini.parts = P; MP.partsChanged(); MP.setPartName(1, 'Armour');
    S.mini.paint.Armour = { ...S.mini.paint.Armour, hex: '#3060c0', shade: 1, highlight: 0.35, wash: 0, metal: false }; MP.partsChanged(); await MP.saveNow(); });
  // the painted picture's average lightness over the photo's darker and lighter pixels
  const meas = (o) => page.evaluate(async (o) => { const S = MP.S; Object.assign(S.mini.paint.Armour, o); MP.partsChanged(); await new Promise(r => setTimeout(r, 300));
    const D = S.orig.data, O = S.out.data, n = S.orig.width * S.orig.height, lum = (A, i) => 0.3 * A[i] + 0.59 * A[i + 1] + 0.11 * A[i + 2];
    const ls = []; for (let i = 0; i < n; i += 7) ls.push(lum(D, i * 4)); ls.sort((a, b) => a - b); const lo = ls[Math.floor(ls.length * 0.25)], hi = ls[Math.floor(ls.length * 0.85)];
    let a = 0, na = 0, c = 0, nc = 0; for (let i = 0; i < n; i += 3) { const l = lum(D, i * 4); if (l < lo) { a += lum(O, i * 4); na++; } else if (l > hi) { c += lum(O, i * 4); nc++; } }
    return { dark: a / na, light: c / nc }; }, o);
  const base = await meas({}), sh = await meas({ shade: 1.5 }), sh0 = await meas({ shade: 0.3 });
  ok(sh.dark < base.dark - 3 && sh0.dark > base.dark + 3, `Shading darkens the shadows (${sh0.dark.toFixed(1)} at 30%, ${base.dark.toFixed(1)} at 100%, ${sh.dark.toFixed(1)} at 150%)`);
  ok(Math.abs(sh.light - base.light) < 1.5 && Math.abs(sh0.light - base.light) < 1.5, `...and leaves the lit side alone (${sh0.light.toFixed(1)}, ${base.light.toFixed(1)}, ${sh.light.toFixed(1)})`);
  const hi1 = await meas({ shade: 1, highlight: 1 }), hi0 = await meas({ highlight: 0 });
  ok(hi1.light > base.light + 3 && hi0.light < base.light - 3, `Edge highlight brightens the lit side (${hi0.light.toFixed(1)} at 0%, ${base.light.toFixed(1)} at 35%, ${hi1.light.toFixed(1)} at 100%)`);
  ok(Math.abs(hi1.dark - base.dark) < 2, `...and leaves the shadows much as they were (${base.dark.toFixed(1)} → ${hi1.dark.toFixed(1)})`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
