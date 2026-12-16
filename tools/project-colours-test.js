// v7.0: on the project screen, a scheme's colours can be changed (tap one; ‹ › step through them; Done puts the changes
// on the models using the scheme), held and dragged to change the colours' order (also used under a model's picture),
// and colours on no model have a red outline. 🧩 Parts → ❔ Unnamed stripes the parts without a name.
// No AI needed. Needs the folder served on :8765:   node tools/project-colours-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 } });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.type() === 'prompt' ? d.accept('Team') : d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  const setup = (names, nameIt) => page.evaluate(async ([names, nameIt]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), n = names.length;
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(n - 1, Math.floor(i / (w * h) * n));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => { if (nameIt[k]) MP.setPartName(k + 1, nm); });
    names.forEach((nm, k) => { if (nameIt[k]) { const r = S.mini.roles.findIndex(x => x === nm) + 1; for (let i = 0; i < w * h; i++) if (P[i] === k + 1) S.mini.labels[i] = r; } });
    MP.partsChanged(); await MP.saveNow(); }, [names, nameIt]);
  const dbMinis = () => page.evaluate(() => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('minis').objectStore('minis').getAll(); t.onsuccess = () => r(t.result.map(m => ({ id: m.id, armour: m.paint.Armour?.hex, schemeId: m.schemeId }))); }; }));
  // A: Armour, Skin, Gems; B: Armour, Skin. A's colours saved as the scheme "Team", with an extra colour no model uses
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Skin', 'Gems'], [1, 1, 1]);
  await page.click('#btn-schemes'); await page.waitForSelector('#sheet:not(.hidden) #sc-new'); await page.click('#sc-new'); await page.waitForTimeout(400);
  await page.evaluate(async () => { const sc = MP.S.schemes.find(s => s.name === 'Team'); sc.roles.Cloak = { ...sc.roles.Armour, hex: '#808000' }; await MP.saveScheme(sc); MP.closeSheet(); });
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Skin', 'Extra'], [1, 1, 0]);
  await page.evaluate(async () => { const sc = MP.S.schemes.find(s => s.name === 'Team'); MP.applyScheme(MP.S.mini, sc); MP.partsChanged(); await MP.saveNow(); });

  // ❔ Unnamed (on B: its third part has no name)
  const ovAt = (fy) => page.evaluate((fy) => { const c = MP.S.ovCv, x = Math.floor(c.width / 2), y = Math.floor(c.height * fy); const d = c.getContext('2d').getImageData(x - 2, y, 5, 1).data; let r = 0, g = 0, bl = 0, a = 0; for (let i = 0; i < 20; i += 4) { r += d[i]; g += d[i + 1]; bl += d[i + 2]; a += d[i + 3]; } return [r / 5, g / 5, bl / 5, a / 5].map(Math.round); }, fy);
  await page.click('#btn-unnamed'); await page.waitForTimeout(300);
  const un = await ovAt(0.85), nm = await ovAt(0.15), cnt = await page.textContent('#parts-count');
  ok(un[0] > 200 && un[2] > 150 && un[3] > 100 && nm[0] < 20 && nm[3] > 60 && /1 unnamed/.test(cnt), `❔ Unnamed: the unnamed part is striped pink (${un}), named ones darkened (${nm}); "${cnt}"`);
  await page.click('#btn-unnamed'); await page.waitForTimeout(200);
  ok(!/unnamed/.test(await page.textContent('#parts-count')) && (await ovAt(0.85))[0] < 250, 'tapping it again goes back to the usual parts view');

  // project screen: red outlines
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(600);
  const outl = await page.evaluate(() => [...document.querySelectorAll('#home .scol')].map(e => [e.dataset.n, e.classList.contains('unused')]));
  ok(outl.find(x => x[0] === 'Cloak')?.[1] && !outl.find(x => x[0] === 'Armour')?.[1] && !outl.find(x => x[0] === 'Gems')?.[1], `red outline only on the colour no model uses (${JSON.stringify(outl)})`);
  ok(await page.evaluate(() => document.querySelector('#home .proj-names .chip[data-n="Armour"]') && !document.querySelector('#home .proj-names .chip[data-n="Armour"]').classList.contains('unused')), '...and the names list marks them the same way');

  // tap Armour → editor; › steps on; choose a paint → the scheme changes; Done → the models on it change
  await page.click('#home .scol[data-n="Armour"]'); await page.waitForSelector('#sheet:not(.hidden) .scnav');
  const n1 = await page.textContent('#sheet .scn-name'); await page.click('#sheet .scn-next'); const n2 = await page.textContent('#sheet .scn-name'); await page.click('#sheet .scn-prev');
  ok(n1 === 'Armour' && n2 !== 'Armour' && await page.textContent('#sheet .scn-name') === 'Armour', `tapping a scheme colour opens it to change, › and ‹ step through the colours (${n1} → ${n2} → back)`);
  const before = await page.evaluate(() => MP.S.schemes.find(s => s.name === 'Team').roles.Armour.hex);
  const sw = page.locator('#sheet .swatch').filter({ hasNot: page.locator('.on') }).nth(3); await sw.click(); await page.waitForTimeout(700);
  const after = await page.evaluate(() => MP.S.schemes.find(s => s.name === 'Team').roles.Armour.hex);
  ok(after !== before, `choosing a paint changes the scheme's colour (${before} → ${after})`);
  ok(await page.isChecked('#sheet .scn-models'), '...with "Also change it on the models using this scheme" ticked');
  await page.click('#sheet .scn-done'); await page.waitForTimeout(900);
  const ms = await dbMinis();
  ok(ms.length === 2 && ms.every(m => m.armour === after), `Done: both models have the new colour (${ms.map(m => m.armour)})`);
  ok(await page.evaluate((a) => MP.S.mini.paint.Armour.hex === a && MP.S.project.paint.Armour.hex === a, after), '...the open model and the project’s colours too');

  // hold and drag Skin to the front
  await page.waitForSelector('#home .scol[data-n="Skin"]');
  const pos = async (n) => { const bx = await page.locator(`#home .sc-item .scol[data-n="${n}"]`).first().boundingBox(); return [bx.x + bx.width / 2, bx.y + bx.height / 2]; };
  const [sx, sy] = await pos('Skin'), [ax, ay] = await pos('Armour'), first = await page.evaluate(() => document.querySelector('#home .sc-item .scol').dataset.n);
  await page.mouse.move(sx, sy); await page.mouse.down(); await page.waitForTimeout(550);
  const lifted = await page.evaluate(() => !!document.querySelector('#home .scol.lift'));
  for (let k = 1; k <= 8; k++) await page.mouse.move(sx + (ax - 12 - sx) * k / 8, sy + (ay - sy) * k / 8);
  await page.mouse.up(); await page.waitForTimeout(700);
  const order = await page.evaluate(() => [...document.querySelector('#home .sc-item .scols').children].map(e => e.dataset.n));
  ok(lifted, 'holding a colour lifts it');
  ok(order[0] === 'Skin' && first !== 'Skin', `dragging it to the front changes the order (${order.join(', ')})`);
  ok(!(await page.isVisible('#sheet:not(.hidden) .scnav')), '...and the drop isn’t taken as a tap');
  const names = await page.evaluate(() => [...document.querySelectorAll('#home .proj-names .chip[data-n]')].map(e => e.dataset.n));
  ok(names[0] === 'Skin', `the names list follows the order (${names.join(', ')})`);
  await page.evaluate(() => MP.closeHome()); await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  await page.evaluate(() => MP.openColours()); const pal = await page.evaluate(() => [...document.querySelectorAll('#chips .chip.pal')].map(e => e.textContent.trim())); await page.evaluate(() => MP.openColours(false));
  ok(pal[0] === 'Skin' && pal.indexOf('Armour') === 1, `and so do the colours under the model (${pal.join(', ')})`);
  // v8.6 (issue #6): take a colour out of the scheme
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(600);
  await page.click('#home .scol[data-n="Cloak"]'); await page.waitForSelector('#sheet:not(.hidden) .scn-del');
  await page.click('#sheet .scn-del'); await page.waitForTimeout(600);
  const left = await page.evaluate(() => Object.keys(MP.S.schemes.find(s => s.name === 'Team').roles));
  const inDb = await page.evaluate(() => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('schemes').objectStore('schemes').getAll(); t.onsuccess = () => r(Object.keys(t.result.find(s => s.name === 'Team').roles)); }; }));
  ok(!left.includes('Cloak') && !inDb.includes('Cloak') && left.includes('Armour'), `🗑 takes a colour out of the scheme, saved (${inDb.join(', ')})`);
  ok(await page.textContent('#sheet .scn-name') !== 'Cloak', '...and the sheet moves on to another colour');
  await b.close(); process.exit(fails ? 1 : 0);
})();
