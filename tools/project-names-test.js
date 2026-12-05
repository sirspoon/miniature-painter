// v7.2: tapping a name under "Part names and colours" on the project screen opens its colour to change (‹ › through the
// project's colours); Done puts it on the project's models; ✎ Rename is in the sheet; a name without a colour opens Rename.
// Works on a phone (touch taps). No AI needed. Needs the folder served on :8765:   node tools/project-names-test.js [photo]
const { chromium, devices } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] }); const page = await ctx.newPage();
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.accept('Team'));
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  const setup = (names, cols) => page.evaluate(async ([names, cols]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), n = names.length;
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(n - 1, Math.floor(i / (w * h) * n));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => MP.setPartName(k + 1, nm));
    names.forEach((nm, k) => { const r = S.mini.roles.findIndex(x => x === nm) + 1; for (let i = 0; i < w * h; i++) if (P[i] === k + 1) S.mini.labels[i] = r;
      S.mini.paint[nm] = { ...(S.mini.paint[nm] || {}), hex: cols[k], name: '' }; });
    MP.partsChanged(); await MP.saveNow(); }, [names, cols]);
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Cloak'], ['#a02020', '#2040a0']);
  const idA = await page.evaluate(() => MP.S.mini.id);
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Cloak'], ['#a02020', '#2040a0']);
  await page.evaluate(async () => { MP.S.project.names.push('Gems'); await MP.saveNow(); MP.openHome(MP.S.project.id); }); await page.waitForTimeout(800);
  await page.locator('#home .proj-names .chip[data-n="Armour"]').tap(); await page.waitForTimeout(500);
  ok(await page.isVisible('#sheet:not(.hidden) .scnav') && await page.textContent('#sheet .scn-name') === 'Armour', `tapping a name opens its colour to change ("${await page.textContent('#sheet-title')}")`);
  await page.locator('#sheet .scn-next').tap(); const n2 = await page.textContent('#sheet .scn-name'); await page.locator('#sheet .scn-prev').tap();
  ok(n2 === 'Cloak' && await page.textContent('#sheet .scn-name') === 'Armour', '› and ‹ step through the project’s colours');
  ok(await page.isChecked('#sheet .scn-models') && /project’s 2 models/.test(await page.textContent('#sheet')), '"Also change it on the project’s 2 models now" is ticked');
  await page.locator('#sheet .swatch:not(.mix)').nth(4).tap(); await page.waitForTimeout(600);
  const hx = await page.evaluate(() => MP.S.project.paint.Armour.hex);
  ok(hx !== '#a02020', `choosing a paint changes the project’s colour (${hx})`);
  await page.locator('#sheet .scn-done').tap(); await page.waitForTimeout(900);
  const dbHex = await page.evaluate((id) => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('minis').objectStore('minis').get(id); t.onsuccess = () => r(t.result.paint.Armour.hex); }; }), idA);
  ok(dbHex === hx && await page.evaluate((hx) => MP.S.mini.paint.Armour.hex === hx, hx), `Done: both models have it (${dbHex})`);
  ok(await page.evaluate((hx) => document.querySelector('#home .proj-names .chip[data-n="Armour"] .sw').style.background !== '' , hx), 'the project screen shows the new colour');
  await page.locator('#home .proj-names .chip[data-n="Armour"]').tap(); await page.waitForTimeout(400);
  await page.locator('#sheet .scn-rename').tap(); await page.waitForTimeout(400);
  ok(/Rename “Armour”/.test(await page.textContent('#sheet-title')), '✎ Rename in the sheet opens Rename');
  await page.evaluate(() => MP.closeSheet()); await page.waitForTimeout(700);
  await page.locator('#home .proj-names .chip[data-n="Gems"]').tap(); await page.waitForTimeout(400);
  ok(/Rename “Gems”/.test(await page.textContent('#sheet-title')), 'a name with no colour yet opens Rename');
  // v7.7: the project screen stays scrolled where it was after a colour sheet
  await page.evaluate(() => MP.closeSheet()); await page.waitForTimeout(300);
  await page.evaluate(async () => { const p = MP.S.project; for (let i = 0; i < 40; i++) { p.names.push('Extra ' + i); p.paint['Extra ' + i] = { hex: '#808080', name: '' }; } await MP.saveNow(); await MP.openHome(p.id); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { const c = document.querySelector('#home .proj-names .chip[data-n="Extra 30"]'); c.scrollIntoView({ block: 'center' }); });
  await page.waitForTimeout(200);
  const st0 = await page.evaluate(() => document.getElementById('home').scrollTop);
  await page.locator('#home .proj-names .chip[data-n="Extra 30"]').tap(); await page.waitForSelector('#sheet:not(.hidden) .scnav');
  await page.locator('#sheet .swatch:not(.mix)').nth(2).tap(); await page.waitForTimeout(300);
  await page.locator('#sheet .scn-done').tap(); await page.waitForTimeout(900);
  const st1 = await page.evaluate(() => document.getElementById('home').scrollTop);
  ok(st0 > 300 && Math.abs(st1 - st0) < 5, `after changing a colour there, the project screen is still scrolled where it was (${st0} → ${st1} px)`);
  await page.evaluate(() => MP.openHome('projects')); await page.waitForTimeout(400);
  ok(await page.evaluate(() => document.getElementById('home').scrollTop) === 0, '...while going to another screen starts at its top');
  await b.close(); process.exit(fails ? 1 : 0);
})();
