// v5.9: schemes don't wipe colours a model has and the scheme lacks: Apply / Apply to the whole project change only the
// scheme's colours; Update keeps the scheme's other colours, and takes only the colours the model uses. No AI needed.
// Needs the folder served on :8765:   node tools/scheme-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; }); page.on('dialog', d => d.type() === 'prompt' ? d.accept('Team') : d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  // parts in bands; names → colours (set to known hexes)
  const setup = (names, hex) => page.evaluate(async ([names, hex]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), n = names.length;
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(n - 1, Math.floor(i / (w * h) * n));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => MP.setPartName(k + 1, nm));
    for (const [r, hx] of Object.entries(hex)) S.mini.paint[r] = { ...S.mini.paint[r], hex: hx }; MP.partsChanged(); await MP.saveNow(); }, [names, hex]);
  const info = (m) => { const role = (id) => m.roles[m.labels[m.parts.indexOf(id)] - 1]; return { hex: Object.fromEntries(Object.entries(m.paint).map(([k, v]) => [k, v.hex])), roles: m.roles }; };
  const dbMini = (id) => page.evaluate(async (id) => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('minis').objectStore('minis').get(id); t.onsuccess = () => { const m = t.result; r({ hex: Object.fromEntries(Object.entries(m.paint).map(([k, v]) => [k, v.hex])), gemsShown: m.labels[m.parts.indexOf(2)] > 0 && m.roles[m.labels[m.parts.indexOf(2)] - 1] }); }; }; }), id);
  const scheme = () => page.evaluate(() => { const sc = MP.S.schemes.find(s => s.name === 'Team'); return sc && Object.fromEntries(Object.entries(sc.roles).map(([k, v]) => [k, v.hex])); });
  const openSchemes = async () => { await page.click('#btn-schemes'); await page.waitForSelector('#sheet:not(.hidden) .list'); };
  // A: Armour, Gems (only A has Gems), Skin. Saved as the scheme "Team"
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Gems', 'Skin'], { Armour: '#2040a0', Gems: '#e01010', Skin: '#00c000' });
  const A = await page.evaluate(() => MP.S.mini.id);
  await openSchemes(); await page.click('#sc-new'); await page.waitForTimeout(500);
  let sc = await scheme(); ok(sc && sc.Gems === '#e01010' && sc.Skin === '#00c000', `a new scheme has the model’s colours (${JSON.stringify(sc)})`);
  // B: Armour only (its Skin is a starter colour it never uses); Team applied, Armour changed, Team updated
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour'], {});
  await page.evaluate(() => MP.closeSheet());
  await openSchemes(); await page.click('#sheet .list .item:has-text("Team") button.primary'); await page.waitForTimeout(300);
  await page.evaluate(async () => { const P = MP.S.mini.paint; P.Armour.hex = '#a0a020'; P.Skin.hex = '#777777'; MP.partsChanged(); await MP.saveNow(); });
  await openSchemes(); await page.click('#sheet button:has-text("Update")'); await page.waitForTimeout(500);
  sc = await scheme();
  ok(sc.Armour === '#a0a020', `Update takes the model’s changed colour (Armour ${sc.Armour})`);
  ok(sc.Gems === '#e01010', `...and keeps the scheme’s colours this model doesn’t have (Gems ${sc.Gems})`);
  ok(sc.Skin === '#00c000', `...and not a colour this model never uses (Skin ${sc.Skin}, not B’s #777777)`);
  // Apply to the whole project from B: A keeps Gems
  await page.evaluate(() => MP.closeSheet()); await openSchemes(); await page.click('#sheet .list .item:has-text("Team") button:has-text("whole project")'); await page.waitForTimeout(800);
  let a = await dbMini(A);
  ok(a.hex.Armour === '#a0a020' && a.hex.Gems === '#e01010' && a.gemsShown === 'Gems', `Apply to the whole project: the other model gets the new Armour and keeps its Gems (${JSON.stringify(a.hex).slice(0, 80)})`);
  // a scheme without Gems applied to A: Gems stays
  await page.evaluate(async () => { const sc = { id: 'x' + Date.now(), name: 'Plain', roles: { Armour: { hex: '#101010', name: '', metal: false, wash: 0.5, highlight: 0.35, shade: 1 } }, updated: Date.now() };
    MP.S.schemes.push(sc); });
  await page.evaluate((id) => MP.openMini(id), A); await page.waitForTimeout(500);
  await openSchemes(); await page.click('#sheet .list .item:has-text("Plain") button.primary'); await page.waitForTimeout(300);
  const o = await page.evaluate(() => ({ hex: Object.fromEntries(Object.entries(MP.S.mini.paint).map(([k, v]) => [k, v.hex])) }));
  ok(o.hex.Armour === '#101010' && o.hex.Gems === '#e01010' && o.hex.Skin === '#00c000', `Apply changes only the scheme’s colours; the others stay (${o.hex.Armour}, Gems ${o.hex.Gems}, Skin ${o.hex.Skin})`);
  await page.evaluate(() => MP.doUndo()); ok(await page.evaluate(() => MP.S.mini.paint.Armour.hex === '#a0a020'), '↶ undoes it');
  // v6.1: the schemes list shows the colours, not their names; the project screen lists the schemes
  await page.evaluate(() => MP.closeSheet()); await openSchemes();
  const li = await page.evaluate(() => { const it = [...document.querySelectorAll('#sheet .sc-item')].find(e => e.textContent.includes('Team'));
    return { dots: it.querySelectorAll('.dots.all i').length, titles: [...it.querySelectorAll('.dots.all i')].map(i => i.title), text: it.querySelector('.grow').textContent, h: it.getBoundingClientRect().height }; });
  const tn = Object.keys(await scheme()).length;
  ok(li.dots === tn && li.titles.includes('Gems') && !/Gems/.test(li.text), `a scheme shows its ${tn} colours (named on hover), not a list of names (${Math.round(li.h)} px tall)`);
  await page.screenshot({ path: 'tools/out/schemes-sheet.png' });
  await page.evaluate(() => MP.closeSheet()); await page.evaluate(() => MP.openHome(MP.S.mini.projectId)); await page.waitForSelector('#home .hp-schemes .sc-item');
  const hp = await page.evaluate(() => [...document.querySelectorAll('#home .hp-schemes .sc-item')].map(e => e.querySelector('b').textContent + '|' + e.textContent.includes('On 2 models')));
  ok(hp[0] === 'Team|true' && hp.length === 2, `the project screen lists the schemes, the one on its models first (${hp})`);
  await page.evaluate(() => document.querySelector('#home .hp-schemes').scrollIntoView()); await page.screenshot({ path: 'tools/out/schemes-project.png' });
  await page.click('#home .hp-schemes .sc-item:has-text("Plain") .hp-apply'); await page.waitForTimeout(1000);
  a = await dbMini(A); const bId = await page.evaluate(() => MP.S.mini.id);
  ok(a.hex.Armour === '#101010' && a.hex.Gems === '#e01010' && await page.evaluate(() => MP.S.mini.paint.Armour.hex === '#101010'), `“Apply to all models” there puts it on every model, keeping their other colours (${a.hex.Armour}, Gems ${a.hex.Gems})`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
