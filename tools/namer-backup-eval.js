// v5.4: ✨ Name from project on real projects: restores a back-up (⋮ → Back up), then names each model's parts from the
// other models in its project and scores the suggestions against the names the owner gave (only parts whose name the
// other models use too can be got right). Several weightings of the cues are compared. Uses the real AI (the image
// embeddings), so it takes a few minutes. Needs the folder served on :8765.
//   node tools/namer-backup-eval.js tools/out/backup/backup5.json   (ONLY=<regexp>: just the models whose name matches;
//   REFS=<regexp>: name them from the matching models only)
const { chromium } = require('playwright');
const file = process.argv[2] || 'tools/out/backup/backup5.json';
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 900, height: 1000 } });
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto('http://localhost:8765/?namer'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  await page.waitForFunction(() => window.MP, null, { timeout: 30000 });
  await page.setInputFiles('#file-json', file);
  await page.waitForFunction(() => MP.S.projects && MP.S.projects.length && document.getElementById('status').textContent.includes('restored'), null, { timeout: 60000 });
  const minis = await page.evaluate(async () => (await new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('minis').objectStore('minis').getAll(); t.onsuccess = () => r(t.result); }; }))
    .map(m => ({ id: m.id, name: m.name, projectId: m.projectId, n: Object.keys(m.partNames || {}).length })));
  const open = async (id) => { await page.evaluate((id) => MP.openMini(id), id); await page.waitForFunction(() => MP.S.sam.embedded, null, { timeout: 300000 }); };
  for (const m of minis) { await open(m.id); await page.evaluate(() => MP.saveNow());
    await page.waitForFunction(() => MP.S.mini.feat && MP.S.mini.feat.emb, null, { timeout: 60000 }).catch(() => console.log('no embedding for', m.name)); }
  const VARIANTS = { all: null, 'v5.4 first': { align: 0, group: 0, colour: 1, emb: 1.5 }, 'colour 1': { colour: 1 }, 'no align': { align: 0 }, 'no group': { group: 0 }, 'no emb': { emb: 0 }, 'colour only': { pos: 0, size: 0, shape: 0, emb: 0, group: 0, align: 0 } };
  for (const m of minis) {
    if (!minis.some(o => o.id !== m.id && o.projectId === m.projectId && o.n)) continue;
    if (process.env.ONLY && !m.name.match(process.env.ONLY)) continue;
    await open(m.id);
    await page.evaluate(() => MP.nameFromProject()); await page.waitForFunction(() => MP.S.nameSug && MP.S.nameSug.m === MP.S.mini, null, { timeout: 60000 });
    const r = await page.evaluate(async ([V, DBG, RF]) => { const N = await import('./js/namer.js'), NS = MP.S.nameSug, lc = (s) => s.toLowerCase(); if (RF) NS.refs = NS.refs.filter(r => new RegExp(RF).test(r.name));
      const truth = NS.m.partNames, out = {};
      const known = new Set(NS.refs.flatMap(r => Object.values(r.names).map(lc)));
      const ids = Object.keys(truth).filter(id => NS.feat.parts[id] && known.has(lc(truth[id])));
      for (const [k, v] of Object.entries(V)) { const sug = N.suggest(NS.feat, NS.refs, v ? { ...N.WEIGHTS, ...v } : N.WEIGHTS);
        let ok = 0, tot = 0, okN = 0, sure = 0, sureOk = 0, sureBad = 0;
        for (const id of ids) { const a = NS.feat.parts[id].n, s = sug[id], good = s && lc(s.name) === lc(truth[id]); tot += a; if (good) { ok += a; okN++; } if (s && s.conf >= 0.25) { sure++; good ? sureOk++ : sureBad++; } }
        out[k] = `${String(Math.round(100 * ok / (tot || 1))).padStart(3)}% of the area, ${okN}/${ids.length} parts right; ticked ${sureOk} right, ${sureBad} wrong`; }
      N.suggest.fits = []; N.suggest(NS.feat, NS.refs, N.WEIGHTS); const fits = JSON.stringify(N.suggest.fits.map(f => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, +v.toFixed(2)]))));
      const detail = fits + ' ' + ids.map(id => `${truth[id]} → ${NS.sug[id]?.name}${NS.sug[id]?.conf >= 0.25 ? '' : '?'}`).join(', ');
      const f = (o) => o ? `c(${o.cx.toFixed(2)},${o.cy.toFixed(2)}) a${(o.area * 100).toFixed(1)} L${o.L.toFixed(0)} ab(${o.a.toFixed(0)},${o.b.toFixed(0)})` : '-';
      const R = NS.refs[0], rid = (n) => Object.keys(R.names).find(k => lc(R.names[k]) === lc(n));
      const dbg = DBG ? ids.map(id => `    ${truth[id].padEnd(14)} ${f(NS.feat.parts[id])}  | true ref ${f(R.feat.parts[rid(truth[id])])} | got ${NS.sug[id]?.name}: ${f(R.feat.parts[rid(NS.sug[id]?.name || '')])}`).join('\n') + `\n    fig ${NS.feat.fig} / ref fig ${R.feat.fig}` : '';
      return { dbg, out, detail, refs: NS.refs.map(r => r.name), named: Object.keys(truth).length, can: ids.length }; }, [VARIANTS, !!process.env.DEBUG, process.env.REFS || '']);
    console.log(`\n${m.name} named from ${r.refs.join(', ')} (${r.can} of its ${r.named} named parts have a name the other uses)`);
    for (const [k, v] of Object.entries(r.out)) console.log(`  ${k.padEnd(15)} ${v}`);
    console.log('  ' + r.detail); if (r.dbg) console.log(r.dbg);
  }
  await b.close();
})();
