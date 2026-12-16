// v8.1: 🎯 Snap all colours to paints, from a scheme's ⋯ menu: a preview of each colour's nearest paint, then all at
// once (to the ordinary paints of a range, with shade / wash / highlight, or to Speedpaints), on the models using the
// scheme too. On a phone (touch). Makes its own test picture, so no photo or AI is needed.
// Needs the folder served on :8765:   node tools/snap-scheme-test.js
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] }); const page = await ctx.newPage();
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; if (!sessionStorage.cleared) { localStorage.clear(); sessionStorage.cleared = 1; } });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const g = c.getContext('2d');
    g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 600, 800); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'grey.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  // three colours painted on the model: a mixed red with a hand-picked shade, a Speedpaint, a real paint; saved as a scheme
  await page.evaluate(async () => { const S = MP.S, m = S.mini, w = S.orig.width, h = S.orig.height;
    m.roles = ['Armour', 'Cloth', 'Base']; for (let i = 0; i < w * h; i++) m.labels[i] = 1 + Math.min(2, Math.floor(i / (w * h) * 3));
    const mb = S.paints.find(p => p.contrast && p.name === 'Magic Blue');
    m.paint = { Armour: { name: '', hex: '#c81e2a', metal: false, shade: 1, wash: 0.5, highlight: 0.35, shadeHex: '#400000', shadeName: '' },
      Cloth: { name: mb.name, hex: mb.hex, metal: false, shade: 0.8, wash: 0.25, highlight: 0.7, shadeHex: mb.shadeHex, shadeName: mb.name, hiHex: mb.hiHex, hiName: mb.name, tri: mb.name, triFin: { prev: { shade: 1, wash: 0.5, highlight: 0.35 }, set: { shade: 0.8, wash: 0.25, highlight: 0.7 } } },
      Base: { name: 'Leather Brown', hex: '#5e3730', metal: false, shade: 1, wash: 0.5, highlight: 0.35 } };
    MP.partsChanged(); await MP.saveNow();
    const sc = { id: 'sc1', name: 'Reds', roles: JSON.parse(JSON.stringify(m.paint)), updated: Date.now(), projectId: m.projectId };
    await MP.saveScheme(sc); S.schemes.push(sc); m.schemeId = 'sc1'; m.schemeName = 'Reds'; await MP.saveNow(); });
  await page.evaluate(() => MP.schemeMenu(MP.S.schemes.find(s => s.id === 'sc1'))); await page.waitForTimeout(300);
  await page.click('#sheet button:has-text("Snap all colours to paints")'); await page.waitForTimeout(400);
  const rows = () => page.$$eval('#sheet .ss-row', r => r.map(x => ({ n: x.dataset.n, same: x.classList.contains('same'), to: x.querySelector('.ss-to').textContent.trim() })));
  let r = await rows();
  ok(r.length === 3 && r.every(x => !x.same), `the preview lists every colour with the paint it becomes (${r.map(x => x.n + ' → ' + x.to).join('; ')})`);
  ok(/Snap 3 colours/.test(await page.textContent('#sheet .ss-go')) && /1 model using this scheme/.test(await page.textContent('#sheet .ss-models + *, #sheet label:has(.ss-models)')), 'with a button to snap all 3, and the model using the scheme ticked');
  const wide = await page.evaluate(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('#sheet .ss-row, #sheet .ss-row *, #sheet .prow *')].filter(e => e.getBoundingClientRect().right > w + 1).length; });
  ok(wide === 0, `it fits a phone screen (${wide} things overflow)`);
  await page.screenshot({ path: 'tools/out/snap-scheme.png' });
  // only one range: the Fanatic paints
  await page.selectOption('#sheet .p-range', 'Warpaints Fanatic'); await page.waitForTimeout(200);
  await page.click('#sheet .ss-go'); await page.waitForTimeout(600);
  const sc = await page.evaluate(() => JSON.parse(JSON.stringify(MP.S.schemes.find(s => s.id === 'sc1').roles)));
  const fan = await page.evaluate(() => MP.S.paints.filter(p => p.range === 'Warpaints Fanatic').map(p => p.name + p.hex));
  const washes = await page.evaluate(() => MP.S.paints.filter(p => /wash/i.test(p.range || '')).map(p => p.name + p.hex));
  const real = (sp) => fan.includes(sp.name + sp.hex) && fan.includes(sp.shadeName + sp.shadeHex) && washes.includes(sp.washName + sp.washHex) && fan.includes(sp.hiName + sp.hiHex);
  ok(real(sc.Armour) && sc.Armour.shadeHex !== '#400000' && JSON.stringify(sc.Armour.snapK) === '["wash","hi"]', `a mixed colour: base, its hand-picked shade, and the auto wash / highlight are all Fanatic paints now (${sc.Armour.name}; ${sc.Armour.shadeName} / ${sc.Armour.washName} / ${sc.Armour.hiName})`);
  ok(real(sc.Cloth) && !sc.Cloth.tri && sc.Cloth.highlight === 0.35, `a Speedpaint colour becomes the nearest ordinary paint, its finish back (${sc.Cloth.name}, highlight ${sc.Cloth.highlight})`);
  ok(real(sc.Base) && sc.Base.name !== 'Leather Brown' || (sc.Base.name === 'Leather Brown' && real(sc.Base)), `a paint from another range moves into the chosen one, with real shade / wash / highlight (${sc.Base.name})`);
  const mp = await page.evaluate(() => JSON.parse(JSON.stringify(MP.S.mini.paint)));
  ok(mp.Armour.name === sc.Armour.name && mp.Cloth.name === sc.Cloth.name && mp.Base.hiName === sc.Base.hiName, 'the model using the scheme gets the snapped colours');
  ok(await page.evaluate(() => { const P = MP.S.projects.find(p => p.id === MP.S.mini.projectId); return P && P.paint.Armour && P.paint.Armour.name === MP.S.mini.paint.Armour.name; }), '...and so do the project’s colours');
  // ↶ undoes it on the model
  await page.evaluate(() => MP.closeSheet()); await page.waitForTimeout(200);
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(300);
  ok(await page.evaluate(() => MP.S.mini.paint.Armour.hex === '#c81e2a'), '↶ puts the model’s colours back');
  await page.evaluate(() => MP.saveNow());
  ok(await page.evaluate(() => MP.S.schemes.find(s => s.id === 'sc1').roles.Armour.hex === '#c81e2a'), '...and its scheme’s (v10.3: a model’s colours go into its scheme)');
  await page.evaluate(() => MP.schemeMenu(MP.S.schemes.find(s => s.id === 'sc1'))); await page.waitForTimeout(300); // (snapped once more, for the next check)
  await page.click('#sheet button:has-text("Snap all colours to paints")'); await page.waitForTimeout(300);
  await page.selectOption('#sheet .p-range', 'Warpaints Fanatic'); await page.waitForTimeout(200); await page.click('#sheet .ss-go'); await page.waitForTimeout(600);
  await page.evaluate(() => MP.closeSheet()); await page.waitForTimeout(200);
  // again: now everything is already a Fanatic paint
  await page.evaluate(() => MP.schemeMenu(MP.S.schemes.find(s => s.id === 'sc1'))); await page.waitForTimeout(300);
  await page.click('#sheet button:has-text("Snap all colours to paints")'); await page.waitForTimeout(300);
  await page.selectOption('#sheet .p-range', 'Warpaints Fanatic'); await page.waitForTimeout(200);
  r = await rows();
  ok(r.every(x => x.same) && await page.isDisabled('#sheet .ss-go'), `snapped again: every colour is "already paints", nothing to change (${r.map(x => x.to).join('; ')})`);
  // ⚡ Speedpaints
  await page.click('#sheet .p-kind button[data-k="speed"]'); await page.waitForTimeout(200);
  r = await rows();
  ok(r.every(x => !x.same) && await page.isHidden('#sheet .p-range'), `to Speedpaints: each becomes the nearest Speedpaint (${r.map(x => x.to).join('; ')})`);
  await page.click('#sheet .ss-models'); await page.click('#sheet .ss-go'); await page.waitForTimeout(500);
  const sc2 = await page.evaluate(() => JSON.parse(JSON.stringify(MP.S.schemes.find(s => s.id === 'sc1').roles)));
  const sps = await page.evaluate(() => MP.S.paints.filter(p => p.contrast).map(p => p.name));
  ok(Object.values(sc2).every(sp => sp.tri && sps.includes(sp.name) && sp.shadeHex && sp.hiHex && !sp.washHex && sp.shade === 0.8), 'the scheme’s colours are Speedpaints now (3 colours and the Speedpaint finish)');
  ok(await page.evaluate(() => !MP.S.mini.paint.Armour.tri), '...and with the box unticked, the model kept its colours');
  await b.close(); process.exit(fails ? 1 : 0);
})();
