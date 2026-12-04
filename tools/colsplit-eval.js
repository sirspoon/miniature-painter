// v6.0: Find parts’ split by paint colour (js/colsplit.js) on parts already found: the owner's new Noble, the four team
// models (painted), and the models in their back-up (painted and unpainted). Prints the paint spread and the splits and
// saves pictures (tools/out/colsplit-*.png: new borders red). The owner's photos are in tools/out (not in the repository).
// Needs the folder served on :8765.   node tools/colsplit-eval.js ['{"gap":16,...}']
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'out'), opt = JSON.parse(process.argv[2] || '{}');
const url = (f) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(OUT, f)).toString('base64');
const sets = [];
if (fs.existsSync(path.join(OUT, 'noble-new-parts.json'))) sets.push({ name: 'noble-new', photo: url('noble-new.jpg'), parts: JSON.parse(fs.readFileSync(path.join(OUT, 'noble-new-parts.json'))) });
if (fs.existsSync(path.join(OUT, 'namer-team.json'))) for (const [f, p] of Object.entries(JSON.parse(fs.readFileSync(path.join(OUT, 'namer-team.json'))))) sets.push({ name: f.replace('.jpg', ''), photo: url(f), parts: p });
const bk = path.join(OUT, 'backup/backup5.json');
if (fs.existsSync(bk)) for (const m of JSON.parse(fs.readFileSync(bk)).minis) if (m.parts) sets.push({ name: m.name, photo: m.photo, parts: m.parts.split(',')[1], w: m.w, h: m.h });
(async () => {
  const b = await chromium.launch(); const page = await b.newPage();
  await page.goto('http://localhost:8765/sw.js');
  for (const s of sets) {
    const r = await page.evaluate(async ([s, opt]) => { const C = await import('/js/colsplit.js');
      const P = Uint8Array.from(atob(s.parts), c => c.charCodeAt(0)), img = new Image(); img.src = s.photo; await img.decode();
      const ar = img.width / img.height, h = s.h || Math.round(Math.sqrt(P.length / ar)), w = s.w || P.length / h;
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
      const im = g.getImageData(0, 0, w, h); let n = 0; for (const v of P) if (v > n) n = v; const before = P.slice(), t0 = performance.now();
      const res = C.splitByColour(im, P, n, opt), ms = performance.now() - t0;
      const d = im.data; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x;
        const e = (Q) => Q[i] && ((x < w - 1 && Q[i + 1] !== Q[i]) || (y < h - 1 && Q[i + w] !== Q[i]));
        if (e(P) && !e(before)) { d[i * 4] = 255; d[i * 4 + 1] = 0; d[i * 4 + 2] = 0; } else if (e(before)) { d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 0; } }
      g.putImageData(im, 0, 0);
      return { w, h, n, after: res.n, split: res.split, spread: res.spread.toFixed(1), ms: Math.round(ms), png: c.toDataURL('image/png') }; }, [s, opt]);
    fs.writeFileSync(path.join(OUT, `colsplit-${s.name}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
    console.log(`${s.name.padEnd(12)} ${r.w}×${r.h} spread ${r.spread.padStart(5)}: ${r.n} → ${r.after} parts ${JSON.stringify(r.split)} (${r.ms} ms)`);
  }
  await b.close();
})();
