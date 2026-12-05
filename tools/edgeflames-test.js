// v6.5: they skip small bits in the way (spikes along the edge) and a longer flame isn't a wider one.
// v6.4: Edge flames: a transfer along a part's edge. Makes its own test picture (a pad and a round plate), so no photo
// or AI is needed.   Needs the folder served on :8765:   node tools/edgeflames-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  // the picture: grey shapes on black
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
    g.fillStyle = '#141418'; g.fillRect(0, 0, 800, 600); const gr = g.createLinearGradient(0, 100, 0, 460); gr.addColorStop(0, '#b4b4b4'); gr.addColorStop(1, '#787878'); g.fillStyle = gr;
    g.beginPath(); g.roundRect(80, 120, 280, 300, 60); g.fill(); g.beginPath(); g.ellipse(590, 300, 150, 160, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9090f0'; for (const x of [170, 250]) { g.beginPath(); g.moveTo(x - 8, 120); g.lineTo(x + 8, 120); g.lineTo(x, 142); g.fill(); } // (two spikes into the pad's top edge: a part of their own)
    return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'shapes.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, D = S.orig.data, P = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (D[i * 4] > 60) P[i] = D[i * 4 + 2] > D[i * 4] + 40 ? 3 : i % w < w / 2 ? 1 : 2;
    S.mini.parts = P; MP.partsChanged(); MP.setPartName(1, 'Armour'); MP.setPartName(2, 'Armour');
    S.mini.paint.Armour = { ...S.mini.paint.Armour, hex: '#e8b020', shade: 0 }; /* (no shade: dark pixels are the flames) */ MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="transfers"]'); await page.waitForTimeout(200);
  ok(await page.$('.tr-shape[data-k="edgeflames"]') !== null, 'Edge flames is one of the symbols to choose');
  // dark pixels in a band (rows y0…y1, columns x0…x1) of the painted picture
  const dark = (x0, y0, x1, y1) => page.evaluate(([x0, y0, x1, y1]) => { const o = MP.S.out, w = o.width; let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = (y * w + x) * 4; if (o.data[p] < 90) n++; } return n; }, [x0, y0, x1, y1]);
  const topBefore = await dark(140, 122, 300, 150), plateBefore = await dark(450, 140, 740, 460);
  const bottomBefore = await dark(140, 390, 300, 418), midBefore = await dark(140, 220, 300, 320);
  // tapped just above the pad's top edge (off the part): it snaps to that edge
  await page.click('.tr-shape[data-k="edgeflames"]');
  const ms = await page.evaluate(async () => { const t0 = performance.now(); MP.placeTransfer(220 / 800, 112 / 600); await new Promise(r => setTimeout(r, 30)); return performance.now() - t0; });
  await page.waitForTimeout(400);
  const top = await dark(140, 122, 300, 150), bottom = await dark(140, 390, 300, 418), mid = await dark(140, 220, 300, 320);
  ok(top > topBefore + 300 && bottom === bottomBefore && mid === midBefore, `tapped by the pad's top edge: flames along it (${topBefore} → ${top} dark px), none at the bottom (${bottomBefore} → ${bottom}) or the middle (${midBefore} → ${mid}); ${Math.round(ms)} ms`);
  const t = await page.evaluate(() => MP.S.mini.transfers[0]);
  ok(t.shape === 'edgeflames' && t.span > 0 && t.size > 0, `stored as a transfer (${JSON.stringify(t).slice(0, 120)})`);
  ok(await page.evaluate(() => ['Height', 'Along the edge', 'Spacing', 'Curl', 'Uneven', 'Joined'].every(l => [...document.querySelectorAll('#tr .tr-place .slider span')].some(s => s.textContent === l))), 'its ✥ Place tab has Height, Along the edge, Spacing, Curl, Uneven and Joined');
  // all round
  await page.evaluate(async () => { MP.S.mini.transfers[0].span = 1; MP.partsChanged(); await new Promise(r => setTimeout(r, 50)); }); await page.waitForTimeout(300);
  const bottom2 = await dark(140, 390, 300, 418), mid2 = await dark(140, 220, 300, 320);
  ok(bottom2 > bottomBefore + 300 && mid2 === midBefore, `Along the edge 100% (All round): the bottom edge too (${bottomBefore} → ${bottom2} dark px), the middle still clear (${mid2})`);
  // joined: more of the edge covered
  const j0 = await dark(140, 120, 300, 128);
  await page.evaluate(async () => { MP.S.mini.transfers[0].join = 1; MP.partsChanged(); await new Promise(r => setTimeout(r, 50)); }); await page.waitForTimeout(300);
  const j1 = await dark(140, 120, 300, 128);
  ok(j1 > j0 * 1.4, `Joined 100%: a solid band along the edge (${j0} → ${j1} dark px in the rows next to it)`);
  // only on its own part: the round plate is untouched
  const plate = await dark(450, 140, 740, 460); ok(plate === plateBefore, `the other part (the round plate) has none (${plateBefore} → ${plate} dark px)`);
  // undo removes it
  // v6.5: just below a spike's tip, with Skip small bits off the flames start again from the spike (a dark blob there);
  // on, they carry on past it as along the rest of the edge
  const set = (o) => page.evaluate(async (o) => { Object.assign(MP.S.mini.transfers[0], o); MP.partsChanged(); await new Promise(r => setTimeout(r, 50)); }, o);
  await set({ join: 0, span: 0.4, size: 0.06 }); await page.waitForTimeout(200);
  // how far in from the edge the flames take the pixel just under a spike's tip (22 px below the pad's top edge) to be
  const depth = (skip) => page.evaluate(async (skip) => { const { edgeField } = await import('/js/edgefx.js'), S = MP.S, w = S.orig.width, h = S.orig.height, reg = S.warp.reg;
    const f = edgeField(reg, w, h, reg[200 * w + 220], 220, 118, Infinity, 60, skip), at = 144 * w + 170; const k = [...f.idx].indexOf(at); return k < 0 ? null : f.d[k]; }, skip);
  const off = await depth(0), on = await depth(0.012 * 800);
  ok(off !== null && on !== null && off < 5 && on > 18, `Skip small bits: just under a spike's tip the flames carry on as if it weren't there (${on?.toFixed(1)} px in from the edge; off: ${off?.toFixed(1)}, as if the spike's sides were the edge)`);
  // v6.5: twice the height, the same spacing and width (the tongues cut across a row near the edge the same)
  const runs = () => page.evaluate(() => { const o = MP.S.out, w = o.width, y = 127; let n = 0, len = 0, prev = false;
    for (let x = 120; x < 320; x++) { const d = o.data[(y * w + x) * 4] < 90; if (d) len++; if (d && !prev) n++; prev = d; } return { n, len }; });
  await set({ size: 0.03 }); await page.waitForTimeout(200); const r1 = await runs();
  await set({ size: 0.06 }); await page.waitForTimeout(200); const r2 = await runs();
  ok(Math.abs(r2.n - r1.n) <= 2 && r2.len < r1.len * 1.5, `twice as high, no wider: ${r1.n} → ${r2.n} tongues across a row, ${r1.len} → ${r2.len} dark px`);
  ok(await page.evaluate(() => ['Thickness', 'Skip small bits'].every(l => [...document.querySelectorAll('#tr .tr-place .slider span')].some(s => s.textContent === l))), 'its ✥ Place tab has Thickness and Skip small bits too');
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !(MP.S.mini.transfers || []).length) && await dark(140, 122, 300, 150) === topBefore, '↶ takes it off again');
  // the field: a pixel's place along the edge changes smoothly (no jagged steps)
  const jump = await page.evaluate(async () => { const { edgeField } = await import('/js/edgefx.js'); const w = 300, h = 200, reg = new Int32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x - 150) ** 2 / 120 ** 2 + (y - 100) ** 2 / 80 ** 2 < 1) reg[y * w + x] = 5;
    const f = edgeField(reg, w, h, 5, 150, 15, Infinity, 30), S = new Map(); f.idx.forEach((i, k) => S.set(i, f.s[k])); let worst = 0;
    let n = 0, big = 0; for (const [i, s] of S) for (const j of [i + 1, i + w]) { const r = S.get(j); if (r === undefined || Math.abs(r - s) > 100) continue; n++; if (Math.abs(r - s) > 2) big++; worst = Math.max(worst, Math.abs(r - s)); }
    return { worst, share: big / n }; });
  ok(jump.worst < 5 && jump.share < 0.03, `along the edge, neighbouring pixels' places change smoothly (most ${jump.worst.toFixed(2)} px apart; ${(jump.share * 100).toFixed(1)}% over 2 px)`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
