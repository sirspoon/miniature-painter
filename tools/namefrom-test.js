// v5.4: ✨ Name from project (the button, the sheet, applying it), without waiting for the AI: two models of the same
// photo in one project, the first with named parts; the second's parts (other ids, plus a tiny speck) get suggestions,
// and ✓ Use these names them, merges the speck and paints them. Needs the folder served on :8765:
//   node tools/namefrom-test.js [photo]
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/?namer'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  // parts: two round ones (Armour), the bottom (Base), a speck beside the first; ids from `ids`
  const setParts = (ids, names) => page.evaluate(async ([ids, names]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x;
      P[i] = Math.hypot(x - w * 0.3, y - h * 0.35) < w * 0.12 ? ids[0] : Math.hypot(x - w * 0.7, y - h * 0.35) < w * 0.12 ? ids[1] : y > h * 0.8 ? ids[2] : Math.hypot(x - w * 0.3, y - (h * 0.35 + w * 0.125)) < w * 0.012 ? ids[3] : 0; }
    S.mini.parts = P; S.mini.partNames = names; MP.partsChanged(); await MP.saveNow(); }, [ids, names]);
  await add(); await page.click('[data-mode="parts"]');
  await setParts([1, 2, 3, 4], { 1: 'Armour', 2: 'Armour', 3: 'Base' });
  await page.waitForFunction(() => MP.S.mini.feat, null, { timeout: 30000 }).catch(() => {});
  ok(await page.evaluate(() => !!MP.S.mini.feat && Object.keys(MP.S.mini.feat.parts).length === 4), 'a model with named parts keeps its parts’ fingerprints');
  await add(); await page.click('[data-mode="parts"]');
  await setParts([5, 6, 7, 8], {});
  await page.waitForFunction(() => !document.getElementById('btn-namefrom').classList.contains('hidden'), null, { timeout: 10000 }).catch(() => {});
  ok(await page.isVisible('#btn-namefrom'), 'a new model in the project offers ✨ Name from project');
  await page.click('#btn-namefrom'); await page.waitForSelector('#sheet:not(.hidden) .nrow', { timeout: 30000 });
  const rows = await page.evaluate(() => [...document.querySelectorAll('#sheet .nrow')].map(r => [r.querySelector('select').value, r.querySelector('input').checked]));
  ok(rows.length === 4, `the sheet lists each part with a picture of it (${rows.length})`);
  const sug = await page.evaluate(() => Object.fromEntries(Object.entries(MP.S.nameSug.sug).map(([id, s]) => [id, s.name])));
  ok(sug[5] === 'Armour' && sug[6] === 'Armour' && sug[7] === 'Base', `it suggests the names of the matching parts (${JSON.stringify(sug)})`);
  await page.screenshot({ path: path.join(__dirname, 'out', 'namefrom-sheet.png') });
  await page.waitForTimeout(500); await page.click('#sheet button.primary'); await page.waitForTimeout(400);
  const r = await page.evaluate(() => { const m = MP.S.mini, ids = new Set(m.parts); ids.delete(0); const role = (id) => { const i = m.parts.indexOf(id); return m.roles[m.labels[i] - 1]; };
    return { names: m.partNames, ids: [...ids].sort(), roles: [role(5), role(6), role(7)] }; });
  ok(r.names[5] === 'Armour' && r.names[6] === 'Armour' && r.names[7] === 'Base', `✓ Use these names the parts (${JSON.stringify(r.names)})`);
  ok(!r.ids.includes(8) && r.ids.length === 3, `...merges the tiny speck into the part next to it (parts ${r.ids})`);
  ok(r.roles.join() === 'Armour,Armour,Base', `...and paints them in their names’ colours (${r.roles})`);
  await page.click('#btn-undo'); await page.waitForTimeout(300);
  ok(await page.evaluate(() => !Object.keys(MP.S.mini.partNames || {}).length && new Set(MP.S.mini.parts).has(8)), '↶ undoes it');
  await b.close(); process.exit(fails ? 1 : 0);
})();
