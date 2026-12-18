// v7.8-v8.0: the Army Painter ranges in the paint editor: 🎨 Paints / ⚡ Speedpaints (either or), a range chooser,
// Speedpaints setting their own shade, highlight and finish (and the next ordinary paint putting them back), 🎯 Snap to
// paints (mixed colours, and shade / wash / highlight, become real paints) and the 🎯 nearest-paint button. On a phone (touch). Makes its
// own test picture, so no photo or AI is needed.   Needs the folder served on :8765:   node tools/brand-paints-test.js
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] }); const page = await ctx.newPage();
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; if (!sessionStorage.cleared) { localStorage.clear(); sessionStorage.cleared = 1; } });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const g = c.getContext('2d');
    g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 600, 800); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'grey.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  if (!(await page.$('#pe .prow'))) { await page.evaluate(() => MP.openColours()); await page.click('#chips .chip.pal >> nth=0'); await page.waitForTimeout(300); }
  const role = await page.evaluate(() => MP.S.edRole), spec = () => page.evaluate((r) => JSON.parse(JSON.stringify(MP.S.mini.paint[r])), role);
  const P = '#pe .pepane[data-t=colour] ', click = async (sel) => { await page.click(P + sel); await page.waitForTimeout(250); };
  const kind = () => page.$eval(P + '.p-range', e => e.value.startsWith('⚡') ? 'speed' : 'paint'); // (v11.3: Speedpaints are a choice in the range list)
  const names = () => page.$$eval(P + '.swatches.strip .swatch:not(.mix)', s => s.map(x => x.dataset.name));
  const count = async () => (await names()).length;
  // 🎨 Paints: ordinary paints only, in ranges
  const opts = await page.$$eval(P + '.p-range option', o => o.map(x => x.textContent));
  ok(await kind() === 'paint' && ['All paints', 'Starter', 'Warpaints Fanatic', 'Fanatic Metallics', 'Fanatic Washes', 'Fanatic Effects'].every(r => opts.includes(r)) && !opts.includes('Speedpaint 2.0'), `Paints mode lists the ordinary ranges only (${opts.join(', ')})`);
  const all = await count(), sp = await page.evaluate(() => MP.S.paints.filter(p => p.contrast).map(p => p.name));
  const nonSp = await page.evaluate(() => MP.S.paints.filter(p => !p.contrast).length);
  ok(all === nonSp && !(await page.$(P + '.swatch[style*="30% 65%"]')), `"All paints" shows the ${nonSp} ordinary paints and no Speedpaints (${all})`);
  await page.selectOption(P + '.p-range', 'Warpaints Fanatic'); await page.waitForTimeout(200);
  ok(await count() === 162, `the strip shows the chosen range only (${await count()})`);
  // ⚡ Speedpaints: only Speedpaints
  await page.selectOption(P + '.p-range', '⚡'); await page.waitForTimeout(250);
  ok(await kind() === 'speed' && await count() === 89 && await page.isHidden(P + '.p-snap'), 'Speedpaints mode shows the 89 Speedpaints only (no Snap: always the nearest Speedpaint)');
  await page.locator('#pe').screenshot({ path: 'tools/out/brand-paints-sp.png' });
  await click('.swatch[data-name="Grim Black"]');
  let s = await spec();
  const gb = await page.evaluate(() => MP.S.paints.find(p => p.name === 'Grim Black' && p.contrast));
  ok(s.name === 'Grim Black' && s.hex === gb.hex && s.shadeHex === gb.shadeHex && s.hiHex === gb.hiHex && s.tri === 'Grim Black', `a Speedpaint sets base, shade and highlight (${s.hex} / ${s.shadeHex} / ${s.hiHex})`);
  ok(s.shade === 0.8 && s.wash === 0.25 && s.highlight === 0.7 && s.triFin && s.triFin.prev.wash === 0.5, `...and the Speedpaint finish (shading ${s.shade}, wash ${s.wash}, highlight ${s.highlight}; the old one kept)`);
  const dis = await page.$$eval(P + '.slot', b => b.map(x => x.disabled));
  ok(!dis[0] && dis[1] && dis[2] && dis[3], `while on a Speedpaint, Shade / Wash / Highlight can't be set on their own (${dis.join(',')})`);
  await click('.swatch[data-name="Polished Silver"]'); s = await spec();
  ok(s.metal && s.highlight === 0.3 && s.triFin.prev.highlight === 0.35, `a metallic Speedpaint: metallic, with a lower highlight (${s.highlight}), the finish from before the first Speedpaint still kept`);
  // Mix… in Speedpaints mode gives the nearest Speedpaint
  await click('.swatch.mix'); await page.fill(P + '.mixhex', '#c81e2a'); await page.waitForTimeout(300); s = await spec();
  ok(s.tri && sp.includes(s.name) && s.shadeHex, `in Speedpaints mode a mixed colour becomes the nearest Speedpaint (${s.name})`);
  await click('.mixdone');
  // back to 🎨 Paints: the Speedpaint stays until a paint is chosen; then shade / highlight / finish go back
  await page.selectOption(P + '.p-range', 'All paints'); await page.waitForTimeout(250);
  ok(await kind() === 'paint' && (await spec()).tri, 'switching to Paints changes nothing until a paint is chosen');
  await click('.swatch[data-name="Pure Red"]'); s = await spec();
  ok(s.name === 'Pure Red' && !s.shadeHex && !s.hiHex && !s.tri && !s.triFin && s.shade === 1 && s.wash === 0.5 && s.highlight === 0.35, `a paint then puts shade and highlight back on auto, and the finish back (${s.shade}, ${s.wash}, ${s.highlight})`);
  ok(!(await page.$$eval(P + '.slot', b => b.some(x => x.disabled))), '...and Shade / Wash / Highlight can be set again');
  // a finish changed by hand while on a Speedpaint stays
  await page.selectOption(P + '.p-range', '⚡'); await page.waitForTimeout(250); await click('.swatch[data-name="Poppy Red"]');
  await page.evaluate((r) => { MP.S.mini.paint[r].wash = 0.6; }, role);
  await page.selectOption(P + '.p-range', 'All paints'); await page.waitForTimeout(250); await click('.swatch[data-name="Pure Red"]'); s = await spec();
  ok(s.wash === 0.6 && s.shade === 1 && s.highlight === 0.35, `...but a finish slider moved by hand on the Speedpaint stays where it was put (wash ${s.wash})`);
  // the mode follows the colour when it's changed from elsewhere (↶)
  await page.evaluate((r) => { const q = MP.S.paints.find(p => p.name === 'Magic Blue' && p.contrast); Object.assign(MP.S.mini.paint[r], { hex: q.hex, name: q.name, shadeHex: q.shadeHex, shadeName: q.name, hiHex: q.hiHex, hiName: q.name, tri: q.name }); MP.openPaintEditor(r); }, role);
  await page.waitForTimeout(300);
  ok(await kind() === 'speed', 'a colour on a Speedpaint opens in Speedpaints mode');
  await page.selectOption(P + '.p-range', 'All paints'); await page.waitForTimeout(250); await click('.swatch[data-name="Dragon Red"]');
  // 🎯 nearest paint for a mixed colour
  await click('.swatch.mix'); await page.fill(P + '.mixhex', '#d01a22'); await page.waitForTimeout(300);
  s = await spec();
  const near = await page.textContent(P + '.ce-near');
  ok(s.hex === '#d01a22' && !s.name && /Pure Red/.test(near), `a mixed colour offers the nearest paint ("${near.trim()}")`);
  await click('.ce-near'); s = await spec();
  ok(s.name === 'Pure Red' && s.hex === '#cf181f' && await page.isHidden(P + '.ce-near'), '...and tapping it uses that paint');
  // 🎯 Snap: shade, wash and highlight become real paints too, and follow the base
  await click('.p-snap input'); s = await spec();
  const fan = await page.evaluate(() => MP.S.paints.filter(p => !p.contrast).map(p => p.name)), washes = await page.evaluate(() => MP.S.paints.filter(p => /wash/i.test(p.range || '')).map(p => p.name));
  ok(fan.includes(s.shadeName) && fan.includes(s.hiName) && washes.includes(s.washName) && JSON.stringify(s.snapK) === '["shade","wash","hi"]', `turning Snap on makes shade, wash and highlight real paints (${s.shadeName} / ${s.washName} / ${s.hiName})`);
  const slotTxt = await page.$$eval(P + '.slot small', e => e.map(x => x.textContent));
  ok(slotTxt[1].startsWith('🎯') && await page.isHidden(P + '.autoall'), `...shown as snapped (${slotTxt.slice(0, 4).join(' | ')}), not as colours chosen by hand`);
  const s1 = s; await page.fill(P + '.mixhex', '#2e4a8f'); await page.waitForTimeout(300); s = await spec();
  ok(s.name === 'Ultramarine Blue' && s.shadeName !== s1.shadeName && s.hiName !== s1.hiName && fan.includes(s.hiName), `a mixed base becomes the nearest paint, and shade / highlight follow it (${s.name}: ${s.shadeName} / ${s.washName} / ${s.hiName})`);
  await click('.slot[data-slot="hi"]'); await click('.swatch[data-name="Frost Blue"]'); await click('.slot[data-slot="base"]');
  await click('.swatch[data-name="Gothic Blue"]'); s = await spec();
  ok(s.hiName === 'Frost Blue' && s.shadeName && JSON.stringify(s.snapK) === '["shade","wash"]', `a highlight chosen by hand stays when the base changes (${s.hiName}; snapped: ${s.snapK})`);
  await click('.p-snap input'); s = await spec();
  ok(!s.shadeHex && !s.washHex && s.hiName === 'Frost Blue' && !s.snapK, 'turning Snap off puts the snapped ones back on auto (the hand-chosen one stays)');
  await page.selectOption(P + '.p-range', 'Warpaints Fanatic'); await page.waitForTimeout(200);
  await click('.p-snap input');
  // phone width: nothing wider than the screen
  const wide = await page.evaluate(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('#pe .prow, #pe .prow *, #pe .ce-near')].filter(e => e.getBoundingClientRect().right > w + 1).length; });
  ok(wide === 0, `the new rows fit a phone screen (${wide} things overflow)`);
  await page.screenshot({ path: 'tools/out/brand-paints.png' });
  await page.reload(); await page.waitForTimeout(1500);
  ok(await page.evaluate(() => localStorage.getItem('mp-range') === 'Warpaints Fanatic' && localStorage.getItem('mp-snap') === '1'), 'the range and Snap are remembered');
  await b.close(); process.exit(fails ? 1 : 0);
})();
