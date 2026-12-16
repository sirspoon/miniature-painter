// v9.5: on the project screen, with colours selected, 🗑 Remove from project takes them all out at once (models keep
// theirs; their groups lose them). Not offered under a model's picture. No AI needed.
// Needs the folder served on :8765:   node tools/remove-many-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: false });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  let dlg = ''; page.on('dialog', d => { dlg = d.message(); d.type() === 'prompt' ? d.accept('Team') : d.accept(); });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  await page.setInputFiles('#file-photo', photo); await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(500);
  await page.click('[data-mode="parts"]');
  const names = ['Armour', 'Cloak', 'Gems', 'Skin'], cols = ['#a02020', '#2040a0', '#20a040', '#e0b090'];
  await page.evaluate(async ([names, cols]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), n = names.length;
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(n - 1, Math.floor(i / (w * h) * n));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => MP.setPartName(k + 1, nm));
    names.forEach((nm, k) => { const r = S.mini.roles.findIndex(x => x === nm) + 1; for (let i = 0; i < w * h; i++) if (P[i] === k + 1) S.mini.labels[i] = r;
      S.mini.paint[nm] = { ...(S.mini.paint[nm] || {}), hex: cols[k], name: '', shade: 0.5, wash: 0.3, highlight: 0.2 }; });
    MP.partsChanged(); await MP.saveNow(); }, [names, cols]);
  // under the picture: selecting a colour shows no 🗑 Remove
  await page.click('[data-mode="paint"]'); await page.waitForTimeout(200);
  await page.evaluate(() => MP.openColours()); await page.locator('#chips .chip.pal').first().click({ modifiers: ['Shift'] }); await page.waitForTimeout(200);
  ok(!(await page.locator('.grp-rm:visible').count()), 'under the picture, a selection offers no Remove from project');
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(700);
  const chip = (n) => page.locator(`#home .proj-names .chip[data-n="${n}"]`);
  ok((await page.evaluate(() => MP.S.project.names.length)) >= 4, 'the project has the 4 names');
  await chip('Armour').click({ modifiers: ['Shift'] }); await chip('Cloak').click(); await chip('Skin').click(); await page.waitForTimeout(150);
  await page.click('#home .grp-make'); await page.waitForTimeout(600); // group Armour, Cloak, Skin
  await chip('Armour').click({ modifiers: ['Shift'] }); await page.waitForTimeout(150);
  ok(await page.isVisible('#home .grp-rm'), '🗑 Remove from project shows with one selected');
  await chip('Gems').click(); await page.waitForTimeout(150);
  const bx = await page.locator('#home .grp-bar').boundingBox();
  ok(bx && bx.x >= 0 && bx.x + bx.width <= 400, `the bar fits a 400px phone (${bx && Math.round(bx.width)}px)`);
  await page.click('#home .grp-rm'); await page.waitForTimeout(700);
  ok(/these 2 colours/.test(dlg) && /Armour, Gems/.test(dlg), `it asks first ("${dlg.replace(/\n/g, ' ')}")`);
  const p = await page.evaluate(() => MP.S.project);
  const ln = p.names.map(x => x.toLowerCase());
  ok(!ln.includes('armour') && !ln.includes('gems') && ln.includes('cloak') && ln.includes('skin'), `Armour and Gems are out of the names (${p.names})`);
  ok(!p.paint.Armour && !p.paint.Gems && p.paint.Cloak && p.paint.Skin, `...and the colours (${Object.keys(p.paint)})`);
  ok(JSON.stringify(p.groups) === '[["cloak","skin"]]', `the group keeps the rest (${JSON.stringify(p.groups)})`);
  ok(!(await chip('Armour').count()) && !(await chip('Gems').count()) && await chip('Cloak').count(), 'the screen shows it');
  ok(!(await page.isVisible('#home .grp-bar')), 'the selection is cleared');
  ok(await page.evaluate(() => !!MP.S.mini.paint.Armour && MP.S.mini.roles.includes('Gems')), 'the model keeps its colours');
  await b.close(); console.log(fails ? `${fails} FAILED` : 'ALL PASS'); process.exit(fails ? 1 : 0);
})();
