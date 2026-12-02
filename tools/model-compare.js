// Runs segmentation models on a photo at given tap points and saves a grid of the masks per model.
// Usage: node tools/model-compare.js <photo-url-path-under-server> (folder served on 8765)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const CONFIGS = JSON.parse(process.env.CONFIGS || '[]');
const POINTS = JSON.parse(process.env.POINTS || '[]');
(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const browser = await chromium.launch({ proxy, args: process.env.WEBGPU ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-webgpu-adapter=swiftshader', '--disable-vulkan-surface'] : [] });
  fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
  for (const cfg of CONFIGS) {
    const page = await browser.newPage();
    page.on('pageerror', e => console.log('  pageerror', e.message));
    await page.goto('http://localhost:8765/tools/model-compare.html?' + new URLSearchParams(cfg));
    await page.waitForFunction(() => window.ready);
    let res;
    try { res = await page.evaluate(([u, p]) => run(u, p), [process.argv[2], POINTS]); }
    catch (e) { console.log(cfg.model, cfg.dtype, 'FAILED', e.message.slice(0, 300)); await page.close(); continue; }
    console.log(`${cfg.model} ${cfg.dtype}: load ${(res.load / 1000).toFixed(1)}s, analyse ${(res.embed / 1000).toFixed(1)}s, per tap ${res.decode.toFixed(0)}ms`);
    res.out.forEach((ms, i) => console.log('   point', i, ms.map(m => `${m.c}px@${m.score.toFixed(2)}`).join('  ')));
    // draw grid: rows = points, cols = masks
    const name = `${cfg.model.split('/')[1]}-${cfg.dtype}`;
    const png = await page.evaluate(async ([u]) => {
      const res = window.LAST;
      const img = new Image(); img.src = u; await img.decode();
      const s = 0.35, w = Math.round(res.w * s), h = Math.round(res.h * s);
      const c = document.createElement('canvas'); c.width = w * 3; c.height = h * res.out.length;
      const ctx = c.getContext('2d');
      res.out.forEach((ms, r) => ms.forEach((m, k) => {
        const t = document.createElement('canvas'); t.width = res.w; t.height = res.h;
        const tc = t.getContext('2d'); tc.drawImage(img, 0, 0);
        const d = tc.getImageData(0, 0, res.w, res.h);
        for (let i = 0; i < m.mask.length; i++) if (m.mask[i]) { d.data[i * 4] = 40; d.data[i * 4 + 1] = 200; d.data[i * 4 + 2] = 230; }
        tc.putImageData(d, 0, 0);
        ctx.drawImage(t, k * w, r * h, w, h);
        ctx.fillStyle = '#ff0'; ctx.font = '14px sans-serif'; ctx.fillText(m.score.toFixed(2), k * w + 4, r * h + 16);
      }));
      return c.toDataURL('image/jpeg', 0.85);
    }, [process.argv[2]]);
    fs.writeFileSync(path.join(__dirname, 'out', `cmp-${name}.jpg`), Buffer.from(png.split(',')[1], 'base64'));
    await page.close();
  }
  await browser.close();
})();
