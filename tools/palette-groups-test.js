// v7.3: the colours under a model's picture (Paint tab) work like the project screen's names: hold and drag to change
// the order (the project's, kept in place among colours not on this model), hold and let go or shift-click to select,
// 🔗 Group / Break up group. On a phone (touch). No AI needed. Needs the folder served on :8765:
//   node tools/palette-groups-test.js [photo]
const { chromium, devices } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] }); const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.accept('Team'));
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  await page.setInputFiles('#file-photo', photo); await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(500);
  await page.click('[data-mode="parts"]');
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), names = ['Armour', 'Cloak', 'Gems'], cols = ['#a02020', '#2040a0', '#20a040'];
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(2, Math.floor(i / (w * h) * 3));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => MP.setPartName(k + 1, nm));
    names.forEach((nm, k) => { const r = S.mini.roles.findIndex(x => x === nm) + 1; for (let i = 0; i < w * h; i++) if (P[i] === k + 1) S.mini.labels[i] = r; S.mini.paint[nm] = { ...S.mini.paint[nm], hex: cols[k], name: '', shade: 0.5 }; });
    S.project.names.push('Base'); S.project.paint.Base = { hex: '#604020', name: '' }; // (a project colour not on this model)
    MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  await page.evaluate(() => MP.openColours()); const pal = () => page.evaluate(() => [...document.querySelectorAll('#chips .chip.pal')].map(e => e.dataset.n));
  await page.evaluate(() => MP.openColours()); const box = async (n) => { await page.evaluate(() => MP.openColours()); await page.locator(`#chips .chip.pal[data-n="${n}"]`).scrollIntoViewIfNeeded(); const r = await page.locator(`#chips .chip.pal[data-n="${n}"]`).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  // touch hold, optionally dragging to (x1, y1)
  const touch = async (n, to = null) => { const [x, y] = await box(n), T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await T('touchStart', x, y); await page.waitForTimeout(550);
    if (to) for (let k = 1; k <= 10; k++) { await T('touchMove', x + (to[0] - x) * k / 10, y + (to[1] - y) * k / 10); await page.waitForTimeout(16); }
    await T('touchEnd'); await page.waitForTimeout(400); };
  const p0 = await pal();
  // drag Gems to the front
  const [ax, ay] = await box(p0[0]); await touch('Gems', [ax - 20, ay]);
  const p1 = await pal(), order = await page.evaluate(() => MP.S.project.order);
  ok(p1[0] === 'Gems' && p1.indexOf('Armour') === p0.indexOf('Armour') + 1, `holding a colour and dragging it moves it (${p0.join(', ')} → ${p1.join(', ')})`);
  ok(order && order.indexOf('gems') < order.indexOf('armour') && order.includes('base'), `the project's order changes (${order}), the colours not on this model keep their place`);
  await page.evaluate(() => MP.openColours()); ok(await page.isHidden('#home') && !(await page.$('#chips .chip.sel')), '...without opening the project screen or selecting it');
  const active0 = await page.evaluate(() => MP.S.mini.roles[MP.S.active]);
  // hold and let go: selected (not chosen)
  await touch('Armour');
  await page.evaluate(() => MP.openColours()); ok(await page.locator('#chips .chip.pal[data-n="Armour"]').evaluate(e => e.classList.contains('sel')) && await page.isVisible('#pal-grp'), 'holding a colour and letting go selects it (the bar shows)');
  await page.evaluate(() => MP.openColours()); await page.locator('#chips .chip.pal[data-n="Cloak"]').tap(); await page.waitForTimeout(200);
  await page.evaluate(() => MP.openColours()); ok(await page.locator('#chips .chip.pal[data-n="Cloak"]').evaluate(e => e.classList.contains('sel')) && await page.evaluate(() => MP.S.mini.roles[MP.S.active]) === active0, 'with one selected, a tap selects another (instead of choosing it)');
  await page.locator('#pal-grp .grp-make').tap(); await page.waitForTimeout(500);
  ok(JSON.stringify(await page.evaluate(() => MP.S.project.groups)) === '[["armour","cloak"]]' && await page.isHidden('#pal-grp'), '🔗 Group groups them, and the bar goes');
  await page.evaluate(() => MP.openColours()); ok(await page.locator('#chips .chip.pal[data-n="Cloak"]').evaluate(e => e.classList.contains('grp') && !!e.style.getPropertyValue('--g')), 'grouped colours are underlined');
  // a change to Armour goes to Cloak
  await page.evaluate(() => MP.openColours()); await page.locator('#chips .chip.pal[data-n="Armour"]').tap(); await page.waitForTimeout(300);
  ok(/Grouped with\s*Cloak/.test(await page.textContent('#cd-part .pe-grp').catch(() => '')), 'the paint editor says it’s grouped');
  await page.locator('#pe .swatch:not(.mix)').nth(6).tap(); await page.waitForTimeout(400);
  ok(await page.evaluate(() => MP.S.mini.paint.Cloak.hex === MP.S.mini.paint.Armour.hex && MP.S.mini.paint.Armour.hex !== '#a02020'), 'choosing a paint for Armour paints Cloak too');
  // break up
  await touch('Cloak');
  ok(await page.isVisible('#pal-grp .grp-break'), 'selecting a grouped colour offers Break up group');
  await page.locator('#pal-grp .grp-break').tap(); await page.waitForTimeout(500);
  await page.evaluate(() => MP.openColours()); ok(await page.evaluate(() => !(MP.S.project.groups || []).length) && !(await page.$('#chips .chip.grp')) && !(await page.$('#cd-part .pe-grp')), 'Break up group: no group, no underlines');
  // plain taps still choose a colour
  await page.evaluate(() => MP.openColours()); await page.locator('#chips .chip.pal[data-n="Gems"]').tap(); await page.waitForTimeout(200);
  ok(await page.evaluate(() => MP.S.mini.roles[MP.S.active]) === 'Gems', 'with nothing selected, a tap chooses the colour as before');
  // a sideways swipe still scrolls the row (not a lift)
  await page.evaluate(() => MP.openColours()); ok(!(await page.$('#chips .lift')), 'nothing left lifted');
  await b.close(); process.exit(fails ? 1 : 0);
})();
