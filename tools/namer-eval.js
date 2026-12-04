// v5.4: how well ✨ Name from project names a model's parts from another model in the project. Uses the real AI (Find
// parts) on the owner's photos in tools/out (not in the repository):
//   fe-ref.jpg + fe-ref-after.png  an unpainted model and the same photo painted in the app (its colours name the parts)
//   fe-painted.jpg                 the same kit painted for real (its own colours say what each part is)
//   fe-grey2.jpg                   the unpainted model again, another photo (no answers: looked at by eye)
// Each direction: name one model's parts from its colours, Find parts on the other, suggest, and score the suggestions
// against that model's own colour answers (by area). Prints the scores for several weightings of the cues and saves
// pictures of the suggestions (tools/out/namer-*.png). Needs the folder served on :8765. Takes a few minutes.
//   node tools/namer-eval.js
const { chromium } = require('playwright');
const path = require('path');
const OUT = path.join(__dirname, 'out');
// what each colour is called (the same names on both models), from Lab
const CLASSIFY = `(L, a, b, kind) => {
  const c = Math.hypot(a, b);
  if (a < -12 && b > 10) return 'Base';
  if (kind === 'after' && b < -8 && L > 45) return 'Feathers';
  if (b > 38 && a < 22 && L > 45) return 'Yellow';
  if (a > 22 && b > 12 && L < 72) return 'Red armour';
  if (L < 30 && c < 14) return 'Black armour';
  if (L > 62 && c < 16) return 'Feathers';
  return '';
}`;
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 900, height: 1000 } });
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto('http://localhost:8765/?namer');
  await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  await page.waitForFunction(() => window.MP, null, { timeout: 30000 });
  const open = async (file) => {
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome?.(); });
    await page.setInputFiles('#file-photo', path.join(OUT, file));
    await page.waitForFunction((f) => MP.S.mini && MP.S.orig && MP.S.mini.name === f, file.replace(/\.[^.]+$/, ''), { timeout: 60000 });
    await page.waitForFunction(() => MP.S.sam.embedded, null, { timeout: 240000 });
    await page.click('[data-mode="parts"]'); await page.click('#btn-parts');
    await page.waitForFunction(() => MP.S.mini.parts && !MP.S.tapQueue.length && !MP.S.decoding && !MP.S.tidying, null, { timeout: 400000 });
    await page.waitForTimeout(500);
    return page.evaluate(() => { const s = new Set(MP.S.mini.parts); s.delete(0); return s.size; });
  };
  // the answers for the open model: each part's colour name, from a picture of it (its own photo, or the painted one)
  const answers = (src, kind) => page.evaluate(async ([src, kind, CL]) => {
    const classify = eval(CL), S = MP.S, w = S.orig.width, h = S.orig.height, P = S.mini.parts;
    const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h); const D = g.getImageData(0, 0, w, h).data, O = S.orig.data;
    const lab = (r, gg, bb) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; const R = f(r), G = f(gg), B = f(bb);
      const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
      const t = (v) => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116; return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))]; };
    const votes = new Map(), area = new Map(), cls = new Uint8ClampedArray(w * h * 4), COL = { Base: [40, 160, 40], Feathers: [220, 220, 255], Yellow: [240, 210, 40], 'Red armour': [230, 80, 30], 'Black armour': [40, 40, 50] };
    for (let i = 0; i < P.length; i++) { const p = i * 4;
      if (kind === 'after' && Math.abs(D[p] - O[p]) + Math.abs(D[p + 1] - O[p + 1]) + Math.abs(D[p + 2] - O[p + 2]) < 30) continue; // (not painted in the app)
      const [L, a, bb] = lab(D[p], D[p + 1], D[p + 2]), k = classify(L, a, bb, kind); if (!k) continue;
      const cc = COL[k]; cls[p] = cc[0]; cls[p + 1] = cc[1]; cls[p + 2] = cc[2]; cls[p + 3] = 255;
      if (!P[i]) continue; let v = votes.get(P[i]); if (!v) votes.set(P[i], v = {}); v[k] = (v[k] || 0) + 1; }
    for (let i = 0; i < P.length; i++) if (P[i]) area.set(P[i], (area.get(P[i]) || 0) + 1);
    const ans = {}; for (const [id, v] of votes) { const [k, n] = Object.entries(v).sort((x, y) => y[1] - x[1])[0]; if (n > 0.4 * area.get(id)) ans[id] = k; }
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').putImageData(new ImageData(cls, w, h), 0, 0);
    return { ans, area: Object.fromEntries(area), cls: cv.toDataURL() };
  }, [src, kind, CLASSIFY]);
  const toURL = async (file) => 'data:image/' + (file.endsWith('png') ? 'png' : 'jpeg') + ';base64,' + require('fs').readFileSync(path.join(OUT, file)).toString('base64');
  const nameRef = async (ans) => { await page.evaluate(async (ans) => { const m = MP.S.mini; m.partNames = { ...ans }; MP.partsChanged(); await MP.saveNow(); }, ans);
    await page.waitForFunction(() => MP.S.mini.feat && MP.S.mini.feat.emb, null, { timeout: 30000 }).catch(() => console.log('(no embedding stored)')); };
  const VARIANTS = { all: null, 'no emb': { emb: 0 }, 'emb only': { colour: 0, pos: 0, size: 0, shape: 0, emb: 1 }, 'pos+size+shape': { colour: 0, emb: 0 }, 'colour only': { pos: 0, size: 0, shape: 0, emb: 0 } };
  const score = (truth) => page.evaluate(async ([truth, V]) => { const N = await import('./js/namer.js'), NS = MP.S.nameSug, res = {};
    for (const [k, v] of Object.entries(V)) { const sug = N.suggest(NS.feat, NS.refs, v ? { ...N.WEIGHTS, ...v } : N.WEIGHTS);
      let ok = 0, tot = 0, okN = 0, n = 0, sure = 0, sureOk = 0;
      for (const [id, t] of Object.entries(truth.ans)) { const a = truth.area[id], s = sug[id]; tot += a; n++; const good = s && s.name === t; if (good) { ok += a; okN++; }
        if (s && s.conf >= 0.25) { sure++; if (good) sureOk++; } }
      res[k] = `${Math.round(100 * ok / tot)}% of the area right (${okN}/${n} parts); ticked ${sure}, of them right ${sureOk}`; }
    return res; }, [truth, VARIANTS]);
  const shot = async (file) => { await page.evaluate(() => { const S = MP.S, NS = S.nameSug, g = S.ovCv.getContext('2d');
      g.font = `600 ${Math.round(S.orig.width / 40)}px sans-serif`; g.textAlign = 'center';
      for (const [id, s] of Object.entries(NS.sug)) { const f = NS.feat.parts[id], [x0, y0, x1, y1] = NS.feat.fig; const x = x0 + f.cx * (x1 - x0), y = y0 + f.cy * (y1 - y0);
        g.fillStyle = s.conf >= 0.25 ? 'rgba(0,0,0,.75)' : 'rgba(120,0,0,.75)'; const t = s.name + (s.conf >= 0.25 ? '' : '?'), tw = g.measureText(t).width + 8;
        g.fillRect(x - tw / 2, y - S.orig.width / 40, tw, S.orig.width / 32); g.fillStyle = '#fff'; g.fillText(t, x, y); }
      S.ovOn = true; MP.closeSheet?.(); document.getElementById('sheet').classList.add('hidden'); S.view.fit = true; MP.draw(); });
    await page.waitForTimeout(300); await page.screenshot({ path: path.join(OUT, file) }); };
  const suggestNow = async () => { await page.evaluate(() => MP.nameFromProject()); await page.waitForFunction(() => MP.S.nameSug && MP.S.nameSug.m === MP.S.mini, null, { timeout: 60000 }); };

  console.log('reference: fe-ref (unpainted), named from the painted-in-the-app copy'); console.log('  parts', await open('fe-ref.jpg'));
  const refAns = await answers(await toURL('fe-ref-after.png'), 'after'); console.log('  named', Object.keys(refAns.ans).length, JSON.stringify(Object.values(refAns.ans).reduce((o, k) => (o[k] = (o[k] || 0) + 1, o), {})));
  await nameRef(refAns.ans);
  console.log('target: fe-painted (the same kit, painted for real)'); console.log('  parts', await open('fe-painted.jpg'));
  const paintAns = await answers(await toURL('fe-painted.jpg'), 'photo'); await suggestNow();
  for (const [k, v] of Object.entries(await score(paintAns))) console.log(`  ${k.padEnd(15)} ${v}`);
  await shot('namer-painted.png');
  require('fs').writeFileSync(path.join(OUT, 'namer-painted-truth.png'), Buffer.from(paintAns.cls.split(',')[1], 'base64'));
  console.log('target: fe-grey2 (the unpainted model, another photo; see namer-grey2.png)'); console.log('  parts', await open('fe-grey2.jpg'));
  await suggestNow(); await shot('namer-grey2.png');
  await b.close();
})();
