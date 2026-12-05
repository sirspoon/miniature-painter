// v6.9: leaving a model after changing its colours asks whether to save them in the scheme and/or put them on the
// project's other models. No AI needed. Needs the folder served on :8765:   node tools/leave-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOTITLE = true; }); // (v7.5: no title screen here; tools/title-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const asked = () => page.evaluate(() => !document.getElementById('sheet').classList.contains('hidden') && /Keep your colour changes/.test(document.getElementById('sheet-title').textContent));
  const homeOpen = () => page.evaluate(() => !document.getElementById('home').classList.contains('hidden'));
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForTimeout(600);
    if (await asked()) return 'asked';
    await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  const setup = (names) => page.evaluate(async (names) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), n = names.length;
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(n - 1, Math.floor(i / (w * h) * n));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => MP.setPartName(k + 1, nm)); MP.partsChanged(); await MP.saveNow(); }, names);
  const recolour = (hex) => page.evaluate(async (hex) => { MP.S.mini.paint.Armour = { ...MP.S.mini.paint.Armour, hex }; MP.partsChanged(); await MP.saveNow(); }, hex);
  const dbAll = (store) => page.evaluate((store) => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction(store).objectStore(store).getAll(); t.onsuccess = () => r(t.result.map(x => ({ id: x.id, name: x.name, schemeId: x.schemeId, armour: (x.paint || x.roles || {}).Armour?.hex }))); }; }), store);
  const openFromHome = async (id) => { await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(400);
    await page.locator('#home .item', { hasText: id }).locator('button.primary').click(); await page.waitForTimeout(800); };

  // A, then B in the same project; naming parts (they take existing colours) isn't a change, so no question
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Skin']);
  const A = await page.evaluate(() => { MP.S.mini.name = 'Model A'; return MP.S.mini.id; }); await page.evaluate(() => MP.saveNow());
  const r1 = await add(); ok(r1 !== 'asked', 'naming parts after the project’s colours isn’t a change: adding another photo doesn’t ask');
  await page.click('[data-mode="parts"]'); await setup(['Armour']); const B = await page.evaluate(() => { MP.S.mini.name = 'Model B'; return MP.S.mini.id; }); await page.evaluate(() => MP.saveNow());
  await openFromHome('Model A'); ok(!(await asked()) && await page.evaluate((A) => MP.S.mini.id === A, A), 'unchanged B → opening A doesn’t ask');

  // A's Armour changed: ☰ (to the projects) asks
  await recolour('#123456');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  ok(await asked() && !(await homeOpen()), 'after changing a colour, going to the project screen asks first');
  ok(await page.isVisible('#sheet .lv-new') && await page.isVisible('#sheet .lv-name') && await page.isVisible('#sheet .lv-apply') && !(await page.isChecked('#sheet .lv-apply')),
    '...offering to save a new scheme (named) and to put the colours on the other model (not ticked)');
  await page.click('#sheet .lv-stay'); await page.waitForTimeout(300);
  ok(!(await asked()) && !(await homeOpen()), 'Stay here: back on the model');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  await page.click('#sheet-close'); await page.waitForTimeout(300);
  ok(!(await homeOpen()), '✕ on the question is Stay here too');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  await page.fill('#sheet .lv-name', 'Blue team'); await page.check('#sheet .lv-apply'); await page.click('#sheet .lv-save'); await page.waitForTimeout(900);
  const scs = await dbAll('schemes'), sc = scs.find(s => s.name === 'Blue team'), minis = await dbAll('minis');
  ok(await homeOpen(), 'Save: then it goes on to the project screen');
  ok(sc && sc.armour === '#123456', `...the new scheme has the changed colour (${sc && sc.armour})`);
  const mB = minis.find(m => m.id === B), mA = minis.find(m => m.id === A);
  ok(mB.armour === '#123456' && mB.schemeId === sc.id && mA.schemeId === sc.id, `...model B has it too (${mB.armour}), both on the scheme`);
  await page.evaluate(() => MP.closeHome()); await page.click('#btn-library'); await page.waitForTimeout(500);
  ok(!(await asked()) && await homeOpen(), 'nothing changed since: no question');

  // changed again: opening B asks to update the scheme; Don't save leaves the scheme as it was and opens B
  await page.evaluate(() => MP.closeHome()); await recolour('#654321');
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(400);
  await page.locator('#home .item', { hasText: 'Model B' }).locator('button.primary').click(); await page.waitForTimeout(600);
  ok(await asked() && await page.isVisible('#sheet .lv-update') && /Blue team/.test(await page.textContent('#sheet .leave-opts')), 'opening another model asks to update the model’s scheme');
  await page.click('#sheet .lv-skip'); await page.waitForTimeout(900);
  const sc2 = (await dbAll('schemes')).find(s => s.name === 'Blue team'), cur = await page.evaluate(() => MP.S.mini.id);
  ok(sc2.armour === '#123456' && cur === B, `Don’t save: the scheme is unchanged (${sc2.armour}) and B opens`);
  const mA2 = (await dbAll('minis')).find(m => m.id === A);
  ok(mA2.armour === '#654321', `...and model A kept its new colour (${mA2.armour})`);

  // B (now on the scheme) changed: a new photo asks before it's added; Update the scheme
  await recolour('#aa3300'); const r2 = await add();
  ok(r2 === 'asked', 'adding a new photo after a change asks first');
  await page.click('#sheet .lv-save'); await page.waitForFunction((B) => MP.S.mini && MP.S.mini.id !== B, B, { timeout: 60000 }); await page.waitForTimeout(500);
  const sc3 = (await dbAll('schemes')).find(s => s.name === 'Blue team');
  ok(sc3.armour === '#aa3300', `...Save updates the scheme (${sc3.armour}), then the new photo opens`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
