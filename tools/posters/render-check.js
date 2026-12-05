// v7.9: paints the poster's Blinding Light head (h_04.png, the near-white one, as the photo) with each Speedpaint through the app
// (run in the folder heads.py wrote to; the folder served on :8765). Writes r<3|1><tag>_NN.png (3 colours / base only).
//   node render-check.js <both|3|1> 1 <tag> [paints.json] ['{"shade":0.8}' or '{"auto":1} for the app's Speedpaint finish']
const { chromium } = require('playwright'); const fs = require('fs');
const DIR = process.cwd() + '/', MODE = process.argv[2] || 'both', SCALE = +(process.argv[3] || 1), TAG = process.argv[4] || '', PJ = process.argv[5], FIN = JSON.parse(process.argv[6] || '{}');
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 900, height: 900 } });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; window.MP_NOBAND = true; });
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const head = fs.readFileSync(DIR + 'h_04.png'), mask = fs.readFileSync(DIR + 'm_04.png');
  await page.setInputFiles('#file-photo', { name: 'head.png', mimeType: 'image/png', buffer: head });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(500);
  const info = await page.evaluate(async (mb64) => {
    const im = new Image(); im.src = 'data:image/png;base64,' + mb64; await im.decode();
    const S = MP.S, w = S.orig.width, h = S.orig.height, c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data;
    const L = S.mini.labels; for (let i = 0; i < w * h; i++) L[i] = d[i * 4] > 127 ? 1 : 0;
    for (const r of S.mini.roles.slice(1)) delete S.mini.paint[r];
    S.refsDirty = true; MP.partsChanged(); return { w, h, role: S.mini.roles[0] };
  }, mask.toString('base64'));
  console.log(info);
  const paints = PJ ? JSON.parse(fs.readFileSync(DIR + PJ)) : await page.evaluate(() => MP.S.paints.filter(p => p.contrast).map(p => ({ ...p })));
  for (const [k, p] of paints.entries()) {
    for (const tri of MODE === 'both' ? [1, 0] : [MODE === '3' ? 1 : 0]) {
      const url = await page.evaluate(async ([p, tri, role, fin]) => {
        const spec = { name: p.name, hex: p.hex, metal: p.metal, wash: 0.5, highlight: 0.35, shade: 1, ...fin }; if (fin.auto) { delete spec.auto; Object.assign(spec, { shade: 0.8, wash: 0.25, highlight: p.metal ? 0.3 : 0.7 }); }
        if (tri) { spec.shadeHex = p.shadeHex; spec.hiHex = p.hiHex; }
        MP.S.mini.paint[role] = spec; MP.requestPaint();
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return MP.S.outCv.toDataURL('image/png');
      }, [p, tri, info.role, FIN]);
      fs.writeFileSync(DIR + `r${tri ? 3 : 1}${TAG}_${String(k).padStart(2, '0')}.png`, Buffer.from(url.split(',')[1], 'base64'));
    }
  }
  console.log('done', paints.length, paints[0].name, paints[88].name);
  await b.close();
})();
