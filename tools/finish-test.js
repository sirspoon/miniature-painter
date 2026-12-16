// v6.6: Shading changes only the shadows (it used to brighten the lit side too); Edge highlight brightens the lit side.
// v6.8: Shading = how much of the part turns the shade colour (darkest first).
// v6.7: the wash coats the whole colour (smooth areas a little, recesses much more), and shows less on a dark paint.
// No AI needed. Needs the folder served on :8765:   node tools/finish-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 } });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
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
  // the wash, over smooth areas and the deepest recesses (the photo's own wash-pooling map)
  const wm = (o) => page.evaluate(async (o) => { const S = MP.S; Object.assign(S.mini.paint.Armour, o); MP.partsChanged(); await new Promise(r => setTimeout(r, 300));
    const W = S.prep.W, O = S.out.data, n = W.length, lum = (i) => 0.3 * O[i] + 0.59 * O[i + 1] + 0.11 * O[i + 2];
    const ws = []; for (let i = 0; i < n; i += 5) ws.push(W[i]); ws.sort((a, b) => a - b); const deep = ws[Math.floor(ws.length * 0.05)];
    let a = 0, na = 0, c = 0, nc = 0; for (let i = 0; i < n; i += 2) { if (W[i] > -0.5) { a += lum(i * 4); na++; } else if (W[i] < deep) { c += lum(i * 4); nc++; } }
    return { flat: a / na, deep: c / nc }; }, o);
  const pale0 = await wm({ hex: '#e8d9c0', shade: 1, highlight: 0.35, wash: 0 }), pale1 = await wm({ wash: 1 });
  ok(pale0.flat - pale1.flat > 6, `A wash darkens smooth areas too (${pale0.flat.toFixed(1)} → ${pale1.flat.toFixed(1)})`);
  ok(pale0.deep - pale1.deep > 1.5 * (pale0.flat - pale1.flat), `...and the recesses much more (${pale0.deep.toFixed(1)} → ${pale1.deep.toFixed(1)})`);
  const dk0 = await wm({ hex: '#3a2416', wash: 0 }), dk1 = await wm({ wash: 1 });
  ok(dk0.flat - dk1.flat < (pale0.flat - pale1.flat) * 0.6, `...and shows less on a dark paint (smooth areas ${dk0.flat.toFixed(1)} → ${dk1.flat.toFixed(1)})`);
  const lw = await wm({ hex: '#33363a', wash: 1, washHex: '#f2f2ee' }), lw0 = await wm({ wash: 0 });
  ok(lw.flat < lw0.flat + 8, `A light wash on a dark paint can't lighten it much, as a see-through coat (${lw0.flat.toFixed(1)} → ${lw.flat.toFixed(1)})`);
  // the shade colour's area: the share of the part close to it grows with Shading, and the darkest areas reach it
  const area = (o) => page.evaluate(async (o) => { const S = MP.S; Object.assign(S.mini.paint.Armour, o); MP.partsChanged(); await new Promise(r => setTimeout(r, 300));
    const O = S.out.data, n = O.length / 4; let c = 0, m = 0; const t = [40, 120, 90];
    for (let i = 0; i < n; i += 3) { const dd = Math.hypot(O[i * 4] - t[0], O[i * 4 + 1] - t[1], O[i * 4 + 2] - t[2]); m++; if (dd < 45) c++; }
    return c / m; }, o);
  const a50 = await area({ hex: '#e0c060', wash: 0, highlight: 0.35, shade: 0.5, shadeHex: '#287858' }), a100 = await area({ shade: 1 }), a150 = await area({ shade: 1.5 }), a0 = await area({ shade: 0 });
  ok(a0 < 0.01 && a50 > 0.03 && a100 > a50 * 1.4 && a150 > a100 * 1.25, `Shading spreads the shade colour over more of the part (near it: ${(a0 * 100).toFixed(0)}% at 0, ${(a50 * 100).toFixed(0)}% at 50%, ${(a100 * 100).toFixed(0)}% at 100%, ${(a150 * 100).toFixed(0)}% at 150%)`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
