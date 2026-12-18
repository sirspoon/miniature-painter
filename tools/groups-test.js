// v7.1: grouped colours. On the project screen, hold a name (or shift-click it) to select it; with two or more
// selected, 🔗 Group ties them: a change to one colour in the paint editor (or a scheme's colour sheet) is made to the
// others too, just that change; Break up group leaves the colours as they are.
// No AI needed. Needs the folder served on :8765:   node tools/groups-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 } });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.type() === 'prompt' ? d.accept('Team') : d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  const setup = (names, cols) => page.evaluate(async ([names, cols]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), n = names.length;
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(n - 1, Math.floor(i / (w * h) * n));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => MP.setPartName(k + 1, nm));
    names.forEach((nm, k) => { const r = S.mini.roles.findIndex(x => x === nm) + 1; for (let i = 0; i < w * h; i++) if (P[i] === k + 1) S.mini.labels[i] = r;
      S.mini.paint[nm] = { ...(S.mini.paint[nm] || {}), hex: cols[k], name: '', shade: 0.5, wash: 0.3, highlight: 0.2 }; });
    MP.partsChanged(); await MP.saveNow(); }, [names, cols]);
  // A: Armour, Cloak, Gems; B: Armour, Cloak (both in the same project)
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Cloak', 'Gems'], ['#a02020', '#2040a0', '#20a040']);
  const idA = await page.evaluate(() => MP.S.mini.id);
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Cloak'], ['#a02020', '#2040a0']);
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(700);
  const chip = (n) => page.locator(`#home .proj-names .chip[data-n="${n}"]`);
  const hold = async (n) => { const bx = await chip(n).boundingBox(); await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.mouse.down(); await page.waitForTimeout(550); await page.mouse.up(); await page.waitForTimeout(200); };
  // hold Armour: selected, the bar shows; shift-click Cloak and Gems: 🔗 Group
  await hold('Armour');
  ok(await chip('Armour').evaluate(e => e.classList.contains('sel')) && await page.isVisible('#home .grp-bar') && !(await page.isVisible('#home .grp-make')), 'holding a name and letting go selects it (the bar shows; no 🔗 Group with one)');
  ok(!(await page.isVisible('#sheet:not(.hidden)')), '...without opening the rename sheet');
  await chip('Cloak').click({ modifiers: ['Shift'] }); await page.waitForTimeout(150);
  ok(await chip('Cloak').evaluate(e => e.classList.contains('sel')) && await page.isVisible('#home .grp-make'), 'shift-clicking another selects it too: 🔗 Group shows');
  await chip('Gems').click(); await page.waitForTimeout(150); // (a tap while some are selected selects)
  ok(await chip('Gems').evaluate(e => e.classList.contains('sel')) && /3 selected/.test(await page.textContent('#home .grp-n')), 'with names selected, a tap selects another (3 selected)');
  await page.click('#home .grp-make'); await page.waitForTimeout(700);
  const groups = await page.evaluate(() => MP.S.project.groups);
  ok(JSON.stringify(groups) === '[["armour","cloak","gems"]]', `🔗 Group groups them (${JSON.stringify(groups)})`);
  const marks = await page.evaluate(() => [...document.querySelectorAll('#home .proj-names .chip[data-n]')].map(e => [e.dataset.n, e.classList.contains('grp'), e.style.getPropertyValue('--g')]));
  ok(marks.every(m => m[1] && m[2] === marks[0][2] && m[2]), `the grouped names are underlined in the group's colour (${JSON.stringify(marks)})`);
  const colsB = () => page.evaluate(() => Object.fromEntries(Object.entries(MP.S.mini.paint).map(([k, v]) => [k, [v.hex, v.shade, v.wash]])));
  const before = await colsB();
  // on B: change Armour's shading in the paint editor → Cloak's shading too, its colour stays
  await page.evaluate(() => MP.closeHome()); await page.click('[data-mode="paint"]'); await page.waitForTimeout(200);
  await page.evaluate(() => MP.setActive(MP.S.mini.roles.indexOf('Armour'))); await page.waitForTimeout(200);
  ok(/Grouped with\s*Cloak, Gems/.test(await page.textContent('#cd-part .pe-grp').catch(() => '')), `the paint editor says so ("${await page.textContent('#cd-part .pe-grp').catch(() => '')}")`);
  await page.evaluate(() => { const r = [...document.querySelectorAll('#pe .slider')].find(s => /Shading/.test(s.textContent)).querySelector('input'); r.value = 1.2; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300);
  let c = await colsB();
  ok(c.Armour[1] === 1.2 && c.Cloak[1] === 1.2 && c.Cloak[0] === before.Cloak[0] && c.Cloak[2] === before.Cloak[2], `Armour's shading 0.5 → 1.2: Cloak's too (${before.Cloak[1]} → ${c.Cloak[1]}), its paint and wash stay (${c.Cloak[0]}, ${c.Cloak[2]})`);
  // a paint from the swatches
  await page.locator('#pe .swatch:not(.mix)').nth(5).click(); await page.waitForTimeout(400);
  c = await colsB();
  ok(c.Armour[0] !== before.Armour[0] && c.Cloak[0] === c.Armour[0] && c.Cloak[1] === 1.2, `choosing a paint for Armour (${c.Armour[0]}) paints Cloak with it too (${c.Cloak[0]})`);
  await page.evaluate(() => MP.openColours()); const pal = await page.evaluate(() => [...document.querySelectorAll('#chips .chip.pal')].find(e => /Cloak/.test(e.textContent)).querySelector('.sw').style.background); await page.evaluate(() => MP.openColours(false));
  ok(/rgb/.test(pal) && pal.replace(/\s/g, '') === await page.evaluate((hx) => { const d = document.createElement('div'); d.style.background = hx; return d.style.background.replace(/\s/g, ''); }, c.Cloak[0]), `the colours under the picture show it (${pal})`);
  // Gems isn't on B: the project's Gems changes, and A takes it when opened
  await page.evaluate(() => MP.saveNow()); await page.waitForTimeout(300);
  ok(await page.evaluate((hx) => MP.S.project.paint.Gems.hex === hx && MP.S.project.paint.Gems.shade === 1.2, c.Armour[0]), 'Gems (on the other model only) changes in the project’s colours');
  await page.evaluate((id) => MP.openMini(id), idA); await page.waitForTimeout(800);
  const a = await colsB();
  ok(a.Gems[0] === c.Armour[0] && a.Cloak[0] === c.Armour[0] && a.Gems[1] === 1.2, `...and the other model takes it when opened (Gems ${a.Gems[0]}, Cloak ${a.Cloak[0]})`);
  // a change not made in the editor (↶ Undo, a scheme put on) isn't copied round the group
  await page.evaluate(async () => { const S = MP.S; S.mini.paint.Armour.wash = 0.9; MP.requestPaint(); await new Promise(r => setTimeout(r, 900)); S.mini.paint.Armour.hex = '#ffffff'; MP.requestPaint(); });
  await page.waitForTimeout(200);
  c = await colsB();
  ok(c.Cloak[0] !== '#ffffff' && c.Cloak[2] !== 0.9, `changes from outside the editor (a scheme put on, ↶) aren't copied (Cloak stays ${c.Cloak[0]}, wash ${c.Cloak[2]})`);
  await page.evaluate(async () => { MP.S.mini.paint.Armour.hex = '#a02020'; MP.S.mini.paint.Armour.wash = 0.3; MP.partsChanged(); await MP.saveNow(); });
  // a scheme's colour sheet: changing Armour changes Cloak and Gems in the scheme
  await page.click('#btn-schemes'); await page.waitForSelector('#sheet:not(.hidden) #sc-new'); await page.click('#sc-new'); await page.waitForTimeout(400); await page.evaluate(() => MP.closeSheet());
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(700);
  await page.click('#home .sc-item .scol[data-n="Armour"]'); await page.waitForSelector('#sheet:not(.hidden) .scnav');
  ok(/Grouped with\s*Cloak, Gems/.test(await page.textContent('#sheet .pe-grp')), 'the scheme colour sheet says it’s grouped');
  await page.locator('#sheet .swatch:not(.mix)').nth(9).click(); await page.waitForTimeout(600);
  const sc = await page.evaluate(() => { const r = MP.S.schemes.find(s => s.name === 'Team').roles; return [r.Armour.hex, r.Cloak.hex, r.Gems.hex]; });
  ok(sc[0] === sc[1] && sc[1] === sc[2] && sc[0] !== '#a02020', `...and a paint chosen there goes on the whole group in the scheme (${sc})`);
  await page.click('#sheet .scn-done'); await page.waitForTimeout(900);
  ok(await page.evaluate((hx) => MP.S.mini.paint.Cloak.hex === hx && MP.S.mini.paint.Gems.hex === hx, sc[0]), '...and on the model using the scheme, when Done');
  // break the group up: colours stay, changes no longer copied
  await page.waitForSelector('#home .proj-names .chip[data-n="Cloak"]');
  await hold('Cloak');
  ok(await page.isVisible('#home .grp-break') && !(await page.isVisible('#home .grp-make')), 'selecting a grouped colour shows Break up group');
  const keep = await colsB();
  await page.click('#home .grp-break'); await page.waitForTimeout(700);
  ok(await page.evaluate(() => !(MP.S.project.groups || []).length) && JSON.stringify(await colsB()) === JSON.stringify(keep), 'Break up group: no group, and the colours stay as they were');
  ok(await page.evaluate(() => !document.querySelector('#home .proj-names .chip.grp')), '...the underlines go');
  await page.evaluate(() => MP.closeHome()); await page.click('[data-mode="paint"]');
  await page.evaluate(() => MP.setActive(MP.S.mini.roles.indexOf('Armour'))); await page.waitForTimeout(200);
  await page.evaluate(() => { const r = [...document.querySelectorAll('#pe .slider')].find(s => /Shading/.test(s.textContent)).querySelector('input'); r.value = 0.3; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300); c = await colsB();
  ok(c.Armour[1] === 0.3 && c.Cloak[1] === keep.Cloak[1] && !(await page.$('#cd-part .pe-grp')), `after that a change to Armour stays Armour’s (Cloak's shading stays ${c.Cloak[1]})`);
  // holding and dragging still reorders (not selects)
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(700);
  const p1 = await chip('Gems').boundingBox(), p0 = await page.locator('#home .proj-names .chip[data-n]').first().boundingBox();
  await page.mouse.move(p1.x + p1.width / 2, p1.y + p1.height / 2); await page.mouse.down(); await page.waitForTimeout(550);
  for (let k = 1; k <= 8; k++) await page.mouse.move(p1.x + p1.width / 2 + (p0.x + 4 - p1.x - p1.width / 2) * k / 8, p1.y + p1.height / 2 + (p0.y - p1.y) * k / 8);
  await page.mouse.up(); await page.waitForTimeout(700);
  const names = await page.evaluate(() => [...document.querySelectorAll('#home .proj-names .chip[data-n]')].map(e => e.dataset.n));
  ok(names[0] === 'Gems' && !(await page.$('#home .proj-names .chip.sel')), `holding and dragging still moves it (${names.join(', ')}), without selecting it`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
