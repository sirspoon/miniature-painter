// v5.4: ✨ Name from project on four painted models of one team (the owner's photo, cut into tools/out/team-t1…t4.jpg;
// not in the repository). Each model: Find parts (the real AI), then its parts are named by their paint colour (a stand-
// in for the owner's names: Black armour, Copper armour, Yellow, Grey feathers, Leather, Grass). Then each model is
// named from the other three and scored against its own colour names, for several weightings of the cues; pictures of
// the suggestions go to tools/out/namer-team-*.png. Needs the folder served on :8765. Takes ~10 minutes.
//   node tools/namer-team-eval.js [--reuse]   (--reuse: keep the parts found last time, in tools/out/namer-team.json)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'out'), FILES = ['team-t1.jpg', 'team-t2.jpg', 'team-t3.jpg', 'team-t4.jpg'];
const CLASSIFY = `(L, a, b) => { const c = Math.hypot(a, b);
  if (a < -6 && b > 8) return 'Grass';
  if (b > 34 && a < 16 && L > 42) return 'Yellow';
  if (a > 16 && b > 12 && L < 70) return 'Copper armour';
  if (L > 48 && c < 12) return 'Grey feathers';
  if (L < 30 && c < 12) return 'Black armour';
  if (L < 48 && a > 3 && b > 6 && c < 26) return 'Leather';
  return ''; }`;
(async () => {
  const reuse = process.argv.includes('--reuse') && fs.existsSync(path.join(OUT, 'namer-team.json'));
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 900, height: 1000 } });
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto('http://localhost:8765/?namer'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  await page.waitForFunction(() => window.MP, null, { timeout: 30000 });
  const saved = reuse ? JSON.parse(fs.readFileSync(path.join(OUT, 'namer-team.json'))) : {};
  const ids = [];
  for (const f of FILES) {
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', path.join(OUT, f));
    await page.waitForFunction((n) => MP.S.mini && MP.S.orig && MP.S.mini.name === n, f.replace(/\.[^.]+$/, ''), { timeout: 60000 });
    await page.waitForFunction(() => MP.S.sam.embedded, null, { timeout: 300000 });
    await page.click('[data-mode="parts"]');
    if (saved[f]) await page.evaluate((p) => { MP.S.mini.parts = Uint8Array.from(atob(p), c => c.charCodeAt(0)); MP.partsChanged(); }, saved[f]);
    else { await page.click('#btn-parts');
      await page.waitForFunction(() => MP.S.mini.parts && !MP.S.tapQueue.length && !MP.S.decoding && !MP.S.tidying, null, { timeout: 500000 }); await page.waitForTimeout(500);
      saved[f] = await page.evaluate(() => { let s = ''; const P = MP.S.mini.parts; for (let i = 0; i < P.length; i += 8192) s += String.fromCharCode(...P.subarray(i, i + 8192)); return btoa(s); }); }
    // name the parts by their paint colour (majority of the part's pixels, if over 40%)
    const r = await page.evaluate(async (CL) => { const classify = eval(CL), S = MP.S, P = S.mini.parts, D = S.orig.data, votes = new Map(), area = new Map();
      const lab = (r, gg, bb) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const R = f(r), G = f(gg), B = f(bb);
        const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
        const t = (v) => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116; return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))]; };
      for (let i = 0; i < P.length; i++) { if (!P[i]) continue; area.set(P[i], (area.get(P[i]) || 0) + 1); if (i & 1) continue;
        const k = classify(...lab(D[i * 4], D[i * 4 + 1], D[i * 4 + 2])); if (!k) continue; let v = votes.get(P[i]); if (!v) votes.set(P[i], v = {}); v[k] = (v[k] || 0) + 2; }
      const N = {}; for (const [id, v] of votes) { const [k, n] = Object.entries(v).sort((x, y) => y[1] - x[1])[0]; if (n > 0.4 * area.get(id)) N[id] = k; }
      S.mini.partNames = N; MP.partsChanged(); await MP.saveNow(); return { n: area.size, named: Object.keys(N).length, id: S.mini.id }; }, CLASSIFY);
    await page.waitForFunction(() => MP.S.mini.feat && MP.S.mini.feat.emb, null, { timeout: 60000 }).catch(() => console.log('(no embedding stored)'));
    console.log(`${f}: ${r.n} parts, ${r.named} named by colour`); ids.push([f, r.id]);
  }
  fs.writeFileSync(path.join(OUT, 'namer-team.json'), JSON.stringify(saved));
  const VARIANTS = { all: null, 'v5.4 first': { align: 0, group: 0, colour: 1, emb: 1.5 }, 'no align': { align: 0 }, 'no group': { group: 0 }, 'colour 4': { colour: 4 }, 'emb only': { colour: 0, pos: 0, size: 0, shape: 0, emb: 1, group: 0, align: 0 }, 'colour only': { pos: 0, size: 0, shape: 0, emb: 0, group: 0 } };
  const tot = {};
  for (const [f, id] of ids) {
    await page.evaluate((id) => MP.openMini(id), id); await page.waitForFunction(() => MP.S.sam.embedded, null, { timeout: 300000 });
    await page.evaluate(() => MP.nameFromProject()); await page.waitForFunction(() => MP.S.nameSug && MP.S.nameSug.m === MP.S.mini, null, { timeout: 60000 });
    const r = await page.evaluate(async (V) => { const N = await import('./js/namer.js'), NS = MP.S.nameSug, truth = NS.m.partNames, out = {};
      const ids = Object.keys(truth).filter(id => NS.feat.parts[id]);
      for (const [k, v] of Object.entries(V)) { const sug = N.suggest(NS.feat, NS.refs, v ? { ...N.WEIGHTS, ...v } : N.WEIGHTS);
        let ok = 0, all = 0, okN = 0, sureOk = 0, sureBad = 0;
        for (const id of ids) { const a = NS.feat.parts[id].n, s = sug[id], good = s && s.name === truth[id]; all += a; if (good) { ok += a; okN++; } if (s && s.conf >= 0.25) good ? sureOk++ : sureBad++; }
        out[k] = [ok / all, okN, ids.length, sureOk, sureBad]; }
      document.getElementById('sheet').classList.add('hidden'); return out; }, VARIANTS);
    console.log(`\n${f} named from the other three`);
    for (const [k, [a, okN, n, so, sb]] of Object.entries(r)) { console.log(`  ${k.padEnd(12)} ${String(Math.round(a * 100)).padStart(3)}% of the area, ${okN}/${n} parts; ticked ${so} right, ${sb} wrong`);
      const t = tot[k] || (tot[k] = [0, 0, 0, 0, 0]); t[0] += a; t[1] += okN; t[2] += n; t[3] += so; t[4] += sb; }
    await page.evaluate(() => { const S = MP.S, NS = S.nameSug, g = S.ovCv.getContext('2d'), fs = Math.round(S.orig.width / 30); g.font = `600 ${fs}px sans-serif`; g.textAlign = 'center';
      for (const [id, s] of Object.entries(NS.sug)) { const f = NS.feat.parts[id], [x0, y0, x1, y1] = NS.feat.fig, x = x0 + f.cx * (x1 - x0), y = y0 + f.cy * (y1 - y0), ok = s.name === NS.m.partNames[id];
        const t = s.name + (s.conf >= 0.25 ? '' : '?'), tw = g.measureText(t).width + 8; g.fillStyle = ok ? 'rgba(0,90,0,.8)' : 'rgba(150,0,0,.8)'; g.fillRect(x - tw / 2, y - fs, tw, fs * 1.25); g.fillStyle = '#fff'; g.fillText(t, x, y); }
      S.ovOn = true; MP.draw(); });
    await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, 'namer-team-' + f.replace('.jpg', '.png')) });
  }
  console.log('\nall four');
  for (const [k, [a, okN, n, so, sb]] of Object.entries(tot)) console.log(`  ${k.padEnd(12)} ${String(Math.round(a * 25)).padStart(3)}% of the area, ${okN}/${n} parts; ticked ${so} right, ${sb} wrong`);
  await b.close();
})();
