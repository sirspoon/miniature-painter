// v4.6: projects. A fresh start shows the title screen; a new project (name + category) gets models; part names and
// colours collect in the project and carry over to its other models (naming a part offers the project's names, and a
// colour changed on one model reaches the others); ⇄ Transfer starts a new project with them; models from before
// projects go into "My models". Quick (no AI). Needs the folder served on :8765:  node tools/projects-test.js [photo]
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2] || 'tools/out/elf.jpg';
const out = path.join(__dirname, 'out');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 400, height: 840 }, hasTouch: true });
  const page = await ctx.newPage();
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/');
  await page.waitForSelector('#home:not(.hidden) .hp-new');
  ok(await page.isVisible('#home >> text=No projects yet'), 'a fresh start shows the title screen');
  await page.click('.hp-new'); await page.fill('.pf-name', 'Orcs'); await page.fill('.pf-cat', 'Team game'); await page.click('.pf-ok');
  await page.waitForSelector('#home .proj-title >> text=Orcs');
  ok(await page.isVisible('#home .proj-title >> text=Team game'), 'New project (name and category) opens the project');
  const addModel = async (name) => {
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('.hp-import')]);
    await fc.setFiles(photo);
    await page.waitForFunction(() => window.MP && MP.S.mini && MP.S.orig && document.getElementById('home').classList.contains('hidden'), null, { timeout: 30000 });
    await page.waitForTimeout(300);
    return page.evaluate(() => MP.S.mini.id);
  };
  // two parts (a circle and the rest) so names can be given
  const mkParts = () => page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) P[y * w + x] = Math.hypot(x - w / 2, y - h * 0.45) < w * 0.2 ? 1 : 2;
    S.mini.parts = P; S.mini.partNames = {}; MP.partsChanged(); });
  const nameAt = async (fy, n, chip) => {
    await page.click('[data-mode="parts"]'); await page.click('[data-ptool="name"]');
    const p = await page.evaluate((fy) => { const S = MP.S, r = document.getElementById('view').getBoundingClientRect();
      return [r.left + S.view.x + 0.5 * S.orig.width * S.view.s, r.top + S.view.y + fy * S.orig.height * S.view.s]; }, fy);
    await page.touchscreen.tap(p[0], p[1]); await page.waitForSelector('#sheet:not(.hidden) #pname-in'); await page.waitForTimeout(500); // (v5.2: clicks just after it opens are dropped)
    if (chip) await page.click(`#sheet .name-chips .chip:has-text("${chip}")`); else { await page.fill('#pname-in', n); await page.click('#pname-ok'); }
    await page.waitForTimeout(200);
  };
  const m1 = await addModel(); await mkParts();
  ok(await page.evaluate(() => { const S = MP.S; return S.mini.projectId === S.project.id && S.project.name === 'Orcs'; }), 'a model added in the project belongs to it');
  await nameAt(0.45, 'Cloak');
  await page.evaluate(() => { MP.S.mini.paint.Cloak = { name: 'Test green', hex: '#12a050', shade: 1, wash: 0.5, highlight: 0.35 }; });
  await page.evaluate(() => MP.saveNow());
  const pj = await page.evaluate(() => MP.S.project);
  ok(pj.names.includes('Cloak') && pj.paint.Cloak && pj.paint.Cloak.hex === '#12a050', `part names and colours collect in the project (${pj.names.join(', ')}; Cloak ${pj.paint.Cloak && pj.paint.Cloak.hex})`);
  // second model: starts with the project's colours; naming offers the project's names
  await page.click('#btn-library'); await page.waitForSelector('#home .proj-title >> text=Orcs');
  ok(await page.isVisible('#home .item >> text=Open'), '☰ opens the project with its models');
  await page.screenshot({ path: path.join(out, 'v46-project.png') });
  const m2 = await addModel(); await mkParts();
  ok(m2 !== m1 && await page.evaluate(() => MP.S.mini.paint.Cloak && MP.S.mini.paint.Cloak.hex === '#12a050'), 'a new model in the project starts with its colours');
  await page.click('[data-mode="parts"]'); await page.click('[data-ptool="name"]');
  await nameAt(0.45, null, 'Cloak');
  const nm = await page.evaluate(() => { const S = MP.S, m = S.mini, w = S.orig.width, i = Math.round(S.orig.height * 0.45) * w + (w >> 1); return [m.partNames[1], m.roles[m.labels[i] - 1]]; });
  ok(nm[0] === 'Cloak' && nm[1] === 'Cloak', `naming a part offers the project's names (with their colours) and paints it (${nm.join(', ')})`);
  // a colour changed here reaches the first model
  await page.evaluate(() => { MP.S.mini.paint.Cloak.hex = '#a01020'; }); await page.evaluate(() => MP.saveNow());
  await page.evaluate((id) => MP.openMini(id), m1); await page.waitForTimeout(300);
  ok(await page.evaluate(() => MP.S.mini.paint.Cloak.hex === '#a01020'), 'a colour changed on one model reaches the project\'s other models');
  // v4.7: a colour changed on a named part isn't put back to the project's when the parts change before it's saved
  await page.evaluate(() => { MP.S.mini.paint.Cloak = { ...MP.S.mini.paint.Cloak, hex: '#2040c0' }; MP.partsChanged(); });
  ok(await page.evaluate(() => MP.S.mini.paint.Cloak.hex === '#2040c0'), 'a colour changed on a named part stays when the parts change (before saving)');
  // v4.8: a blend's kind and colours are the project's, its placement each model's own
  const setP = (o) => page.evaluate((o) => { const c = MP.S.mini.paint.Cloak; c.pattern = o === null ? undefined : { ...(c.pattern || {}), ...o }; if (o === null) delete c.pattern; return MP.saveNow(); }, o);
  await setP({ kind: 'blend', hex: '#f2c81d', name: '', type: 'linear', across: 'part', angle: 90, from: 0, to: 1, cx: 0.5, cy: 0.5, curve: 0, folds: 0, size: 0.03, stretch: 1, ratio: 0.5 }); // on model 1
  await page.evaluate((id) => MP.openMini(id), m2); await page.waitForTimeout(200);
  const b2 = await page.evaluate(() => MP.S.mini.paint.Cloak.pattern);
  ok(b2 && b2.kind === 'blend' && b2.angle === 90, 'a blend added on one model reaches the others (starting with its placement)');
  await setP({ angle: 30, from: 0.2, hex: '#3d8fd1' }); // model 2: its own angle and range, a new Colour 2
  await page.evaluate((id) => MP.openMini(id), m1); await page.waitForTimeout(200);
  const b1 = await page.evaluate(() => MP.S.mini.paint.Cloak.pattern);
  ok(b1.angle === 90 && b1.from === 0 && b1.hex === '#3d8fd1', `...each model keeps its own placement while the colours are shared (model 1: ${b1.angle}°, from ${b1.from}, ${b1.hex})`);
  await setP({ type: 'radial' });
  await page.evaluate((id) => MP.openMini(id), m2); await page.waitForTimeout(200);
  const b3 = await page.evaluate(() => MP.S.mini.paint.Cloak.pattern);
  ok(b3.type === 'radial' && b3.angle === 30 && b3.from === 0.2, 'linear / radial is shared (model 2 keeps its angle and range)');
  await setP(null);
  await page.evaluate((id) => MP.openMini(id), m1); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !MP.S.mini.paint.Cloak.pattern), 'taking the blend off one model takes it off the project');
  // transfer
  await page.click('#btn-library'); await page.click('.hb-back'); await page.waitForSelector('.hp-tr');
  await page.screenshot({ path: path.join(out, 'v46-home.png') });
  await page.click('.hp-tr'); await page.fill('#sheet .pf-name', 'Orcs (league)'); await page.click('#sheet .pf-ok');
  await page.waitForSelector('#home .proj-title >> text=Orcs (league)');
  const [tp, sp] = await page.evaluate(() => [MP.S.projects.find(p => p.name === 'Orcs (league)'), MP.S.projects.find(p => p.name === 'Orcs')]);
  ok(tp && tp.category === 'Team game' && tp.names.includes('Cloak') && tp.paint.Cloak.hex === sp.paint.Cloak.hex && !(await page.isVisible('#home .item >> text=Open')), '⇄ Transfer makes a new project with the part names and colours (same category, no models)');
  await page.screenshot({ path: path.join(out, 'v46-transfer.png') });
  // a model from before projects goes into "My models" on the next start
  await page.evaluate(async () => { const m = { ...MP.S.mini, id: 'old-' + Date.now(), name: 'Old one' }; delete m.projectId;
    const db = await new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => r(q.result); });
    await new Promise(r => { const tx = db.transaction('minis', 'readwrite'); tx.objectStore('minis').put(m); tx.oncomplete = r; }); });
  await page.reload(); await page.waitForFunction(() => window.MP && MP.S.mini, null, { timeout: 30000 });
  const mm = await page.evaluate(() => MP.S.projects.find(p => p.name === 'My models'));
  ok(!!mm, 'models from before projects go into "My models"');
  await b.close(); process.exit(fails ? 1 : 0);
})();
