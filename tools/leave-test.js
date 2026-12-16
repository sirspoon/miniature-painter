// v6.9: leaving a model after changing its colours asks about its scheme. v10.3: a model opens in its own scheme's
// colours; changes go into the scheme as you go; leaving offers Keep them in it or Save as a new scheme. No AI needed. Needs the folder served on :8765:   node tools/leave-test.js [photo]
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
  ok(await page.isVisible('#sheet .lv-new') && await page.isVisible('#sheet .lv-name') && await page.isVisible('#sheet .lv-skip') && !(await page.isVisible('#sheet .lv-apply')),
    '...a model on no scheme: save as a new scheme (named) or don’t (v10.3: no “put on the other models”)');
  await page.click('#sheet .lv-stay'); await page.waitForTimeout(300);
  ok(!(await asked()) && !(await homeOpen()), 'Stay here: back on the model');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  await page.click('#sheet-close'); await page.waitForTimeout(300);
  ok(!(await homeOpen()), '✕ on the question is Stay here too');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  await page.fill('#sheet .lv-name', 'Blue team'); await page.click('#sheet .lv-save'); await page.waitForTimeout(900);
  let scs = await dbAll('schemes'); const blue = scs.find(s => s.name === 'Blue team');
  ok(await homeOpen(), 'Save: then it goes on to the project screen');
  ok(blue && blue.armour === '#123456' && (await dbAll('minis')).find(m => m.id === A).schemeId === blue.id, `...the new scheme has the changed colour (${blue && blue.armour}) and A is on it`);
  await page.evaluate(() => MP.closeHome()); await page.click('#btn-library'); await page.waitForTimeout(500);
  ok(!(await asked()) && await homeOpen(), 'nothing changed since: no question');

  // B gets its own scheme, Red team
  await openFromHome('Model B'); await recolour('#ff0000');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  await page.fill('#sheet .lv-name', 'Red team'); await page.click('#sheet .lv-save'); await page.waitForTimeout(900);
  const red = (await dbAll('schemes')).find(s => s.name === 'Red team');
  ok(red && red.armour === '#ff0000', `B saved as Red team (${red && red.armour})`);

  // the bug (v10.3): A opened after B shows Blue team's colours, not B's (the project's latest)
  await openFromHome('Model A');
  ok(await page.evaluate(() => MP.S.mini.paint.Armour.hex) === '#123456', `A opens in its own scheme’s colours (${await page.evaluate(() => MP.S.mini.paint.Armour.hex)}, not Red team’s)`);
  await page.click('#btn-library'); await page.waitForTimeout(500);
  ok(!(await asked()), '...so leaving it unchanged doesn’t ask');
  await page.evaluate(() => MP.closeHome());

  // A changed: the change goes into Blue team as it's saved; leaving offers Keep (ticked) or Save as new
  await recolour('#0000aa');
  ok((await dbAll('schemes')).find(s => s.name === 'Blue team').armour === '#0000aa', 'a change on a model goes into its scheme as it’s saved');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  ok(await asked() && await page.isChecked('#sheet .lv-update') && !(await page.isChecked('#sheet .lv-new')) && !(await page.isVisible('#sheet .lv-skip')),
    'leaving asks: Keep them in the scheme (ticked) or Save as a new scheme, nothing else');
  await page.check('#sheet .lv-new'); await page.fill('#sheet .lv-name', 'Navy'); await page.click('#sheet .lv-save'); await page.waitForTimeout(900);
  scs = await dbAll('schemes'); const s2 = (n) => scs.find(s => s.name === n);
  ok(s2('Navy')?.armour === '#0000aa' && s2('Blue team').armour === '#123456' && s2('Red team').armour === '#ff0000',
    `Save as new: Navy has the change, Blue team goes back as it was, Red team untouched (${s2('Navy')?.armour}, ${s2('Blue team').armour}, ${s2('Red team').armour})`);
  ok((await dbAll('minis')).find(m => m.id === A).schemeId === s2('Navy').id, '...and A is on Navy');

  // v10.4: ↶ while editing: the scheme follows the model back; Save as new puts the old scheme back exactly
  const navy = () => page.evaluate(() => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('schemes').objectStore('schemes').getAll(); t.onsuccess = () => r(JSON.stringify(t.result.find(s => s.name === 'Navy').roles)); }; }));
  await page.evaluate(() => MP.closeHome()); await openFromHome('Model A'); const navy0 = await navy();
  const step = (hex) => page.evaluate(async (hex) => { MP.pushUndo(); MP.S.mini.paint.Armour = { ...MP.S.mini.paint.Armour, hex }; MP.partsChanged(); await MP.saveNow(); }, hex);
  const undo = () => page.evaluate(async () => { MP.doUndo(); await MP.saveNow(); });
  await step('#111111'); await step('#222222'); await undo();
  ok(JSON.parse(await navy()).Armour.hex === '#111111', '↶ once: the scheme follows the model back');
  await undo();
  ok(await navy() === navy0, '↶ back to how it was opened: the scheme is exactly as it was');
  await page.click('#btn-library'); await page.waitForTimeout(500);
  ok(!(await asked()), '...and leaving doesn’t ask'); await page.evaluate(() => MP.closeHome());
  await step('#333333'); await undo(); await step('#444444'); await step('#555555'); await undo();
  await page.click('#btn-library'); await page.waitForTimeout(500);
  await page.check('#sheet .lv-new'); await page.fill('#sheet .lv-name', 'Grey'); await page.click('#sheet .lv-save'); await page.waitForTimeout(900);
  const grey = (await dbAll('schemes')).find(s => s.name === 'Grey');
  ok(await navy() === navy0 && grey && grey.armour === '#444444', `edits and ↶s, then Save as new: Navy exactly as before, Grey has the change (${grey && grey.armour})`);

  // v10.8: Apply another scheme after changing colours asks the same question first
  const applyFromSheet = async (name) => { await page.click('#btn-schemes'); await page.waitForSelector('#sheet:not(.hidden) .list');
    await page.click(`#sheet .list .item:has-text("${name}") button.primary`); await page.waitForTimeout(600); };
  const hexNow = () => page.evaluate(() => MP.S.mini.paint.Armour.hex), onScheme = () => page.evaluate(() => MP.S.mini.schemeName);
  await page.evaluate(() => MP.closeHome()); await recolour('#666666');
  await applyFromSheet('Red team');
  ok(await asked() && await page.isChecked('#sheet .lv-update') && await page.isVisible('#sheet .lv-new') && /Cancel/.test(await page.textContent('#sheet .lv-stay')), 'Apply after a change asks first: Keep / Save as new, with Cancel');
  await page.click('#sheet .lv-stay'); await page.waitForTimeout(400);
  ok(await hexNow() === '#666666' && await onScheme() === 'Grey', 'Cancel: the model stays as it was, on its scheme');
  await applyFromSheet('Red team'); await page.click('#sheet .lv-save'); await page.waitForTimeout(900);
  let sx = await dbAll('schemes'); const by = (n) => sx.find(s => s.name === n);
  ok(by('Grey').armour === '#666666' && await onScheme() === 'Red team' && await hexNow() === '#ff0000', `Keep: Grey has the change (${by('Grey').armour}), then Red team goes on (${await hexNow()})`);
  await page.click('#btn-library'); await page.waitForTimeout(500);
  ok(!(await asked()), '...and putting the scheme on isn’t a change to ask about on leaving'); await page.evaluate(() => MP.closeHome());
  await recolour('#777777'); await applyFromSheet('Navy');
  await page.check('#sheet .lv-new'); await page.fill('#sheet .lv-name', 'Plum'); await page.click('#sheet .lv-save'); await page.waitForTimeout(900);
  sx = await dbAll('schemes');
  ok(by('Plum')?.armour === '#777777' && by('Red team').armour === '#ff0000' && await onScheme() === 'Navy', `Save as new: Plum has the change, Red team back as it was (${by('Red team').armour}), then Navy goes on`);
  await page.click('#btn-schemes'); await page.waitForSelector('#sheet:not(.hidden) .list');
  await page.click('#sheet .list .item:has-text("Grey") button.primary'); await page.waitForTimeout(600);
  ok(!(await asked()) && await onScheme() === 'Grey', 'no change: Apply just puts the scheme on');

  // B (on Red team) changed: a new photo asks before it's added; Save keeps them in Red team
  await page.evaluate(() => MP.closeHome()); await openFromHome('Model B');
  ok(await page.evaluate(() => MP.S.mini.paint.Armour.hex) === '#ff0000', 'B still opens in Red team');
  await recolour('#aa3300'); const r2 = await add();
  ok(r2 === 'asked', 'adding a new photo after a change asks first');
  await page.click('#sheet .lv-save'); await page.waitForFunction((B) => MP.S.mini && MP.S.mini.id !== B, B, { timeout: 60000 }); await page.waitForTimeout(500);
  const sc3 = (await dbAll('schemes')).find(s => s.name === 'Red team');
  ok(sc3.armour === '#aa3300', `...Save keeps it in the scheme (${sc3.armour}), then the new photo opens`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
