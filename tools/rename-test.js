// v5.6: renaming a name (✎ Rename colour, or a name on the project screen) on all the project's models, keeping the
// colour; "this model only"; joining two names (picking whose colour stays); ↶. No AI needed. Needs the folder
// served on :8765:   node tools/rename-test.js [photo]
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  const setParts = (ids, names) => page.evaluate(async ([ids, names]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P[y * w + x] = y < h * 0.3 ? ids[0] : y < h * 0.6 ? ids[1] : ids[2];
    S.mini.parts = P; MP.partsChanged(); for (const [id, n] of Object.entries(names)) MP.setPartName(+id, n); await MP.saveNow(); }, [ids, names]);
  const db = () => page.evaluate(async () => { const all = (st) => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction(st).objectStore(st).getAll(); t.onsuccess = () => r(t.result); }; });
    const minis = await all('minis'), projects = await all('projects');
    const role = (m, id) => { const i = m.parts.indexOf(id); return m.roles[m.labels[i] - 1]; };
    return { minis: minis.map(m => ({ id: m.id, names: m.partNames, roles: m.roles, hex: Object.fromEntries(Object.entries(m.paint).map(([k, v]) => [k, v.hex])), r1: role(m, m.parts[0]), r2: role(m, m.parts[Math.floor(m.parts.length / 2)]) })), p: projects[0] }; });
  const open = () => page.evaluate(() => { const m = MP.S.mini, role = (id) => m.roles[m.labels[m.parts.indexOf(id)] - 1];
    return { names: m.partNames, roles: m.roles, hex: Object.fromEntries(Object.entries(m.paint).map(([k, v]) => [k, v.hex])), role }; });
  await add(); await page.click('[data-mode="parts"]'); await setParts([1, 2, 3], { 1: 'Face', 2: 'Armour', 3: 'Base' });
  const A = await page.evaluate(() => MP.S.mini.id);
  await add(); await page.click('[data-mode="parts"]'); await setParts([5, 6, 7], { 5: 'Face', 6: 'Armour' });
  const face = (await open()).hex.Face, armour = (await open()).hex.Armour;
  ok(face && armour && face !== armour, `two models in one project share Face (${face}) and Armour (${armour})`);
  await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  // 1. ✎ Rename colour, on all the models
  await page.evaluate(() => MP.openPaintEditor('Face')); await page.click('#pe [data-t="more"] >> visible=true'); await page.click('#pe-ren');
  await page.waitForSelector('#sheet:not(.hidden) .rn-all');
  ok(/other 1 model/.test(await page.textContent('#sheet .rn-all')), 'Rename offers to rename it on the project’s other model too');
  await page.screenshot({ path: path.join(__dirname, 'out', 'rename-sheet.png') });
  await page.fill('#sheet-body input.grow', 'Skin'); await page.click('#sheet-body button.primary'); await page.waitForTimeout(800);
  let o = await open(), d = await db(), a = d.minis.find(m => m.id === A);
  ok(o.names[5] === 'Skin' && o.roles.includes('Skin') && !o.roles.includes('Face') && o.hex.Skin === face, `...the open model: part and colour renamed, colour kept (${o.hex.Skin})`);
  ok(a.names[1] === 'Skin' && a.roles.includes('Skin') && !a.roles.includes('Face') && a.hex.Skin === face, `...the other model too (${JSON.stringify(a.names)})`);
  ok(d.p.names.includes('Skin') && !d.p.names.some(n => n === 'Face') && d.p.paint.Skin?.hex === face && !d.p.paint.Face, `...and the project’s names and colours (${d.p.names})`);
  // 2. this model only
  await page.evaluate(() => MP.openPaintEditor('Armour')); await page.click('#pe [data-t="more"] >> visible=true'); await page.click('#pe-ren');
  await page.waitForSelector('#sheet:not(.hidden) .rn-all'); await page.click('#sheet .rn-all input');
  await page.fill('#sheet-body input.grow', 'Plate'); await page.click('#sheet-body button.primary'); await page.waitForTimeout(800);
  o = await open(); d = await db(); a = d.minis.find(m => m.id === A);
  ok(o.names[6] === 'Plate' && a.names[2] === 'Armour' && d.p.names.includes('Armour') && d.p.names.includes('Plate'), `unticked, it renames it on the open model only (${o.names[6]} / ${a.names[2]})`);
  // 3. from the project screen, joining Skin into Armour, keeping Armour's colour
  await page.evaluate((id) => MP.openHome(id), d.p.id); await page.waitForSelector('.proj-names .chip');
  ok(/rename/i.test(await page.textContent('#home')), 'the project screen says a name can be tapped to rename it');
  await page.click('.proj-names .chip:has-text("Skin")'); await page.waitForSelector('#sheet:not(.hidden)');
  if (await page.$('#sheet .scn-rename')) { await page.click('#sheet .scn-rename'); await page.waitForSelector('#sheet:not(.hidden) input.grow'); } // (v7.2: a name with a colour opens the colour; ✎ Rename is there)
  await page.fill('#sheet-body input.grow', 'armour'); await page.waitForSelector('#sheet .rn-join .chip');
  await page.screenshot({ path: path.join(__dirname, 'out', 'rename-join.png') });
  ok(/already a name/.test(await page.textContent('#sheet .rn-join')), 'a name that’s already used: it says the two become one, and asks whose colour stays');
  await page.click('#sheet .rn-join .chip[data-k="new"]'); await page.click('#sheet-body button.primary'); await page.waitForTimeout(1000);
  d = await db(); a = d.minis.find(m => m.id === A); o = await open();
  ok(a.names[1] === 'Armour' && !a.roles.includes('Skin') && a.r1 === 'Armour' && a.hex.Armour === armour, `...the other model: Skin parts now Armour, one colour, Armour’s (${a.r1}, ${a.hex.Armour})`);
  ok(o.names[5] === 'Armour' && !o.roles.includes('Skin') && o.hex.Armour === armour, `...the open model: Skin → Armour in Armour’s colour (${o.hex.Armour}); its Plate stays (${o.names[6]})`);
  ok(!d.p.names.includes('Skin') && !d.p.paint.Skin && d.p.paint.Armour?.hex === armour, `...the project: no Skin, Armour keeps its colour (${d.p.names})`);
  await page.waitForSelector('#home:not(.hidden) .proj-names'); ok(!(await page.textContent('.proj-names')).includes('Skin'), '...and the project screen shows it');
  // 4. ↶ (the open model)
  await page.evaluate(() => { MP.closeHome(); MP.doUndo(); }); o = await open();
  ok(o.names[5] === 'Skin' && o.roles.includes('Skin'), '↶ undoes it on the open model');
  await page.screenshot({ path: path.join(__dirname, 'out', 'rename.png') });
  await b.close(); process.exit(fails ? 1 : 0);
})();
