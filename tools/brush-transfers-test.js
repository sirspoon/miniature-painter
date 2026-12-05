// v7.1: (1) the Parts Brush: a stroke started inside the chosen part takes over the first other part it goes into
// (before, only areas in no part), but no third part. (2) Transfers belong to a scheme: shown only while the model is
// on it (or on every scheme, if set so), and new ones go with the model's scheme. Makes its own test picture, so no
// photo or AI is needed.   Needs the folder served on :8765:   node tools/brush-transfers-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  let answer = 'Red'; page.on('dialog', d => d.type() === 'prompt' ? d.accept(answer) : d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
    g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 800, 600); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'grey.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  // three parts: 1 top left, 2 top right, 3 the bottom
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P[y * w + x] = y >= h / 2 ? 3 : x < w / 2 ? 1 : 2;
    S.mini.parts = P; MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="parts"]'); await page.waitForTimeout(200);
  const at = (x, y) => page.evaluate(([x, y]) => { const S = MP.S, w = S.orig.width; return S.mini.parts[Math.round(y * S.orig.height) * w + Math.round(x * w)]; }, [x, y]);
  // a stroke from inside part 1, across into part 2, then down into part 3
  await page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height; S.ptool = 'brush'; S.selPart = 1;
    document.getElementById('snap').checked = false; document.getElementById('protect').checked = true; document.getElementById('brush-size').value = 30;
    const pts = []; for (let k = 0; k <= 40; k++) pts.push([0.3 + 0.35 * k / 40, 0.25]); for (let k = 1; k <= 40; k++) pts.push([0.65, 0.25 + 0.5 * k / 40]);
    MP.startStroke(pts[0][0] * w, pts[0][1] * h, false); for (const [x, y] of pts) MP.dab(x * w, y * h); MP.endStroke(); });
  await page.waitForTimeout(300);
  const a = await at(0.6, 0.25), c = await at(0.65, 0.7), d = await at(0.9, 0.25);
  ok(a === 1, `a stroke started inside the chosen part takes over the part it goes into (part ${a} where it crossed part 2)`);
  ok(c === 3, `...but not a third part after that (part ${c} where it went on into part 3)`);
  ok(d === 2, `...and only where the brush went (part ${d} further along)`);

  // transfers: save the colours as the scheme "Red", put a transfer on
  await page.click('[data-mode="paint"]'); await page.waitForTimeout(200);
  await page.evaluate(async () => { const S = MP.S; MP.setPartName(1, 'Armour'); MP.setPartName(2, 'Armour'); MP.setPartName(3, 'Base');
    S.mini.paint.Armour = { ...S.mini.paint.Armour, hex: '#c02020', shade: 0, wash: 0, highlight: 0 }; MP.partsChanged(); await MP.saveNow(); });
  await page.click('#btn-schemes'); await page.waitForSelector('#sheet:not(.hidden) #sc-new'); await page.click('#sc-new'); await page.waitForTimeout(400);
  await page.evaluate(() => MP.closeSheet());
  const red = await page.evaluate(() => MP.S.mini.schemeId);
  await page.click('[data-mode="transfers"]'); await page.waitForTimeout(200);
  await page.click('.tr-shape >> nth=0'); await page.evaluate(() => MP.placeTransfer(0.25, 0.25)); await page.waitForTimeout(400);
  const t = await page.evaluate(() => MP.S.mini.transfers[0]);
  ok(t && t.scheme === red, `a new transfer goes with the model's scheme (${t && t.scheme} = ${red})`);
  ok(/Shown only with the scheme “Red”/.test(await page.textContent('#tr .tr-schemerow')) && /With every scheme/.test(await page.textContent('#tr .tr-scheme')), 'its row says so, with a button to show it with every scheme');
  // the picture where the transfer sits
  const look = () => page.evaluate(() => { const o = MP.S.out, w = o.width, h = o.height; let s = 0; for (let y = Math.floor(h * 0.15); y < h * 0.35; y++) for (let x = Math.floor(w * 0.15); x < w * 0.35; x++) { const p = (y * w + x) * 4; s += o.data[p] + o.data[p + 1] + o.data[p + 2]; } return s; });
  const withT = await look();
  // saved as a new scheme ("Blue"): the transfer is copied to it, so the model looks the same
  answer = 'Blue'; await page.click('#btn-schemes'); await page.waitForSelector('#sheet:not(.hidden) #sc-new'); await page.click('#sc-new'); await page.waitForTimeout(400); await page.evaluate(() => MP.closeSheet());
  const blue = await page.evaluate(() => MP.S.mini.schemeId), tags = await page.evaluate(() => MP.S.mini.transfers.map(t => t.scheme));
  await page.waitForTimeout(300);
  ok(blue !== red && tags.length === 2 && tags[0] === red && tags[1] === blue && Math.abs(await look() - withT) < withT * 0.001, `saving the colours as a new scheme copies the transfer to it (${tags.length} transfers: one with each scheme), so nothing vanishes`);
  // a scheme without it: hidden, with a note saying where it is
  await page.evaluate(async () => { const sc = { id: 'plain1', name: 'Plain', roles: JSON.parse(JSON.stringify(MP.S.mini.paint)), updated: Date.now(), projectId: MP.S.mini.projectId };
    await MP.saveScheme(sc); MP.S.schemes.push(sc); MP.applyScheme(MP.S.mini, sc); MP.partsChanged(); });
  await page.waitForTimeout(400);
  const plain = await look(), note = await page.textContent('#tr').catch(() => '');
  ok(Math.abs(plain - withT) > withT * 0.01, `on another scheme the transfers aren't shown (picture there ${withT} → ${plain})`);
  ok(/2 more with other schemes/.test(note) && !(await page.$('#tr .tr-schemerow')), `...and the transfers list says so ("${(note.match(/\d+ more[^)]*\)/) || [''])[0]}")`);
  // back on Red: shown again; then "With every scheme": shown on Plain too
  await page.evaluate(() => { const sc = MP.S.schemes.find(s => s.name === 'Red'); MP.applyScheme(MP.S.mini, sc); MP.partsChanged(); }); await page.waitForTimeout(400);
  ok(Math.abs(await look() - withT) < withT * 0.001, 'back on its scheme, the transfer is shown again');
  await page.evaluate(() => { MP.S.trSel = 0; MP.renderTransfers(); }); await page.waitForTimeout(100);
  await page.click('#tr .tr-scheme'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !MP.S.mini.transfers[0].scheme) && /Shown with every scheme/.test(await page.textContent('#tr .tr-schemerow')), '"With every scheme" unties it from the scheme');
  await page.evaluate(() => { const sc = MP.S.schemes.find(s => s.name === 'Plain'); MP.applyScheme(MP.S.mini, sc); MP.partsChanged(); }); await page.waitForTimeout(400);
  ok(Math.abs(await look() - withT) < withT * 0.001 && /1 more with the scheme “Blue”/.test(await page.textContent('#tr')), 'then it shows on another scheme too (and Blue’s copy stays Blue’s)');
  await b.close(); process.exit(fails ? 1 : 0);
})();
