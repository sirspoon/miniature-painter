// v7.6: the project screen's model cards show each model as it looks when opened: colour dots for the colours it uses
// (with the project's current colours, in the project's order; not the unused starter colours), and a painted picture,
// painted again in the background when the project's colours change. No AI needed. Needs the folder served on :8765:
//   node tools/model-cards-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 } });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  const add = async () => { const n0 = await page.evaluate(() => MP.S.mini?.id || '');
    await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
    await page.setInputFiles('#file-photo', photo); await page.waitForFunction((n0) => MP.S.mini && MP.S.orig && MP.S.mini.id !== n0, n0, { timeout: 60000 }); await page.waitForTimeout(500); };
  const setup = (names, cols) => page.evaluate(async ([names, cols]) => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), n = names.length;
    for (let i = 0; i < w * h; i++) P[i] = 1 + Math.min(n - 1, Math.floor(i / (w * h) * n));
    S.mini.parts = P; MP.partsChanged(); names.forEach((nm, k) => MP.setPartName(k + 1, nm));
    names.forEach((nm, k) => { const r = S.mini.roles.findIndex(x => x === nm) + 1; for (let i = 0; i < w * h; i++) if (P[i] === k + 1) S.mini.labels[i] = r;
      S.mini.paint[nm] = { ...(S.mini.paint[nm] || {}), hex: cols[k], name: '', shade: 0, wash: 0, highlight: 0 }; });
    MP.partsChanged(); await new Promise(r => setTimeout(r, 300)); await MP.saveNow(); }, [names, cols]);
  await add(); await page.click('[data-mode="parts"]'); await setup(['Armour', 'Cloak'], ['#c01010', '#1030c0']);
  const idA = await page.evaluate(() => MP.S.mini.id);
  await add(); await page.click('[data-mode="parts"]'); await setup(['Cloak'], ['#1030c0']);
  const card = (id) => page.evaluate((id) => { const im = document.querySelector(`#home img[data-mid="${id}"]`), it = im.closest('.item');
    return { dots: [...it.querySelectorAll('.dots i')].map(i => i.style.background), src: im.src.slice(0, 40), len: im.src.length }; }, id);
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(1500);
  const rgb = (hx) => page.evaluate((hx) => { const d = document.createElement('div'); d.style.background = hx; return d.style.background; }, hx);
  let a = await card(idA);
  ok(a.dots.length === 2 && a.dots[0] === await rgb('#c01010') && a.dots[1] === await rgb('#1030c0'), `a model's dots are the colours it uses (${a.dots.join(' | ')}), not its unused starter colours`);
  const avg = (id, fy0, fy1) => page.evaluate(([id, fy0, fy1]) => new Promise(res => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, Math.floor(im.height * fy0), im.width, Math.max(1, Math.floor(im.height * (fy1 - fy0)))).data; let r = 0, gg = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; } res([r / n, gg / n, b / n].map(Math.round)); }; im.src = document.querySelector(`#home img[data-mid="${id}"]`).src; }), [id, fy0, fy1]);
  let top = await avg(idA, 0.05, 0.4);
  ok(top[0] > top[1] * 1.5 && top[0] > top[2] * 1.5, `its picture is painted (top half reddish: ${top})`);
  // the project's Armour changed on the project screen, without putting it on the models: the card follows anyway
  await page.click('#home .proj-names .chip[data-n="Armour"]'); await page.waitForSelector('#sheet:not(.hidden) .scnav');
  await page.uncheck('#sheet .scn-models');
  await page.evaluate(() => { MP.S.project.paint.Armour.hex = '#10b020'; }); await page.locator('#sheet .swatch:not(.mix)').first().click(); await page.waitForTimeout(200);
  const nu = await page.evaluate(() => MP.S.project.paint.Armour.hex);
  await page.click('#sheet .scn-done'); await page.waitForTimeout(2500);
  const dbHex = await page.evaluate((id) => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('minis').objectStore('minis').get(id); t.onsuccess = () => r(t.result.paint.Armour.hex); }; }), idA);
  a = await card(idA);
  ok(dbHex === '#c01010' && a.dots[0] === await rgb(nu), `the model itself still has the old colour saved (${dbHex}), but its card shows the project's new one (${a.dots[0]} = ${nu}), as it will look when opened`);
  const top2 = await avg(idA, 0.05, 0.4);
  ok(Math.abs(top2[0] - top[0]) + Math.abs(top2[1] - top[1]) + Math.abs(top2[2] - top[2]) > 40, `...and its picture is painted again in the new colour (${top} → ${top2})`);
  const keyed = await page.evaluate((id) => new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => { const t = q.result.transaction('minis').objectStore('minis').get(id); t.onsuccess = () => r(!!t.result.pthumb && !!t.result.pthumbKey); }; }), idA);
  ok(keyed, 'the new picture is kept with the model (not painted again every time)');
  await page.evaluate(() => MP.openHome(MP.S.project.id)); await page.waitForTimeout(200);
  const im0 = await card(idA), t3 = await avg(idA, 0.05, 0.4); ok(/^data:image/.test(im0.src) && Math.abs(t3[1] - top2[1]) < 10, `opening the project screen again shows it straight away (${t3}, ${im0.len} chars)`);
  await page.screenshot({ path: 'tools/out/model-cards.png' });
  await b.close(); process.exit(fails ? 1 : 0);
})();
