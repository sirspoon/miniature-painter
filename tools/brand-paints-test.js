// v7.8: the Army Painter ranges in the paint editor: a range chooser, Speedpaints (contrast paints) setting their own
// shade and highlight ("Speedpaint: 3 colours", and the next ordinary paint putting them back on auto), 🎯 Snap to
// paints (mixed colours become the nearest paint shown) and the 🎯 nearest-paint button. On a phone (touch). Makes its
// own test picture, so no photo or AI is needed.   Needs the folder served on :8765:   node tools/brand-paints-test.js
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] }); const page = await ctx.newPage();
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; if (!sessionStorage.cleared) { localStorage.clear(); sessionStorage.cleared = 1; } });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 800; const g = c.getContext('2d');
    g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 600, 800); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'grey.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  if (!(await page.$('#pe .prow'))) { await page.click('#chips .chip.pal >> nth=0'); await page.waitForTimeout(300); }
  const role = await page.evaluate(() => MP.S.edRole), spec = () => page.evaluate((r) => JSON.parse(JSON.stringify(MP.S.mini.paint[r])), role);
  const opts = await page.$$eval('#pe .pepane[data-t=colour] .p-range option', o => o.map(x => x.textContent));
  ok(['All paints', 'Starter', 'Warpaints Fanatic', 'Fanatic Metallics', 'Fanatic Washes', 'Fanatic Effects', 'Speedpaint 2.0'].every(r => opts.includes(r)), `the range chooser lists the ranges (${opts.join(', ')})`);
  const count = () => page.$$eval('#pe .pepane[data-t=colour] .swatches.strip .swatch:not(.mix)', s => s.length);
  const all = await count();
  await page.selectOption('#pe .p-range', 'Speedpaint 2.0'); await page.waitForTimeout(200);
  const nsp = await count();
  ok(all >= 299 + 37 && nsp === 89, `the strip shows the chosen range only (all: ${all}, Speedpaint 2.0: ${nsp})`);
  ok(await page.isVisible('#pe .p-tri'), '"Speedpaint: 3 colours" shows with Speedpaints');
  await page.locator('#pe').screenshot({ path: 'tools/out/brand-paints-sp.png' });
  // a Speedpaint: base, shade and highlight from the paint
  await page.click('#pe .swatch[data-name="Grim Black"]'); await page.waitForTimeout(300);
  let s = await spec();
  ok(s.name === 'Grim Black' && s.hex === '#25251d' && s.shadeHex === '#110d01' && s.hiHex === '#363732' && s.tri === 'Grim Black', `a Speedpaint sets base, shade and highlight (${s.hex} / ${s.shadeHex} / ${s.hiHex})`);
  const slots = await page.$$eval('#pe .slot small', e => e.map(x => x.textContent));
  ok(slots[1] === 'Grim Black' && slots[3] === 'Grim Black', `the Shade and Highlight buttons name it (${slots.join(' | ')})`);
  // an ordinary paint after it: shade and highlight back on auto
  await page.selectOption('#pe .p-range', 'Warpaints Fanatic'); await page.waitForTimeout(200);
  ok(!(await page.isVisible('#pe .p-tri')), '...the tick box hides for a range without Speedpaints');
  await page.click('#pe .swatch[data-name="Pure Red"]'); await page.waitForTimeout(300);
  s = await spec();
  ok(s.name === 'Pure Red' && !s.shadeHex && !s.hiHex && !s.tri, 'an ordinary paint next puts shade and highlight back on auto');
  // a shade chosen by hand stays when a Speedpaint is replaced
  await page.selectOption('#pe .p-range', 'Speedpaint 2.0'); await page.click('#pe .swatch[data-name="Blood Red"]'); await page.waitForTimeout(200);
  await page.click('#pe .slot[data-slot="shade"]'); await page.click('#pe .swatch[data-name="Murder Scene"]'); await page.click('#pe .slot[data-slot="base"]');
  await page.selectOption('#pe .p-range', 'Warpaints Fanatic'); await page.click('#pe .swatch[data-name="Dragon Red"]'); await page.waitForTimeout(200);
  s = await spec();
  ok(s.shadeName === 'Murder Scene' && !s.hiHex, `...but keeps a shade chosen by hand (${s.shadeName}, highlight ${s.hiHex || 'auto'})`);
  // 3 colours off: a Speedpaint is just its base colour
  await page.click('#pe .slot[data-slot="shade"]'); await page.click('#pe .ce-auto'); await page.click('#pe .slot[data-slot="base"]');
  await page.selectOption('#pe .p-range', 'Speedpaint 2.0'); await page.click('#pe .p-tri input'); await page.click('#pe .swatch[data-name="Magic Blue"]'); await page.waitForTimeout(200);
  s = await spec();
  ok(s.name === 'Magic Blue' && !s.shadeHex && !s.hiHex && await page.evaluate(() => localStorage.getItem('mp-tri')) === '0', 'with "3 colours" off, a Speedpaint sets just the base (and the choice is kept)');
  // 🎯 nearest paint for a mixed colour
  await page.selectOption('#pe .p-range', 'Warpaints Fanatic');
  await page.click('#pe .swatch.mix'); await page.fill('#pe .mixhex', '#d01a22'); await page.waitForTimeout(300);
  s = await spec();
  const near = await page.textContent('#pe .ce-near');
  ok(s.hex === '#d01a22' && !s.name && /Pure Red/.test(near), `a mixed colour offers the nearest paint ("${near.trim()}")`);
  await page.click('#pe .ce-near'); await page.waitForTimeout(200); s = await spec();
  ok(s.name === 'Pure Red' && s.hex === '#cf181f' && await page.isHidden('#pe .ce-near'), '...and tapping it uses that paint');
  // 🎯 Snap: mixing gives paints
  await page.click('#pe .p-snap input'); await page.fill('#pe .mixhex', '#2e4a8f'); await page.waitForTimeout(300); s = await spec();
  ok(s.name === 'Ultramarine Blue', `with Snap to paints on, a mixed colour becomes the nearest paint (${s.name} ${s.hex})`);
  // phone width: nothing wider than the screen
  const wide = await page.evaluate(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('#pe .prow, #pe .prow *, #pe .ce-near')].filter(e => e.getBoundingClientRect().right > w + 1).length; });
  ok(wide === 0, `the new row fits a phone screen (${wide} things overflow)`);
  await page.screenshot({ path: 'tools/out/brand-paints.png' });
  // kept after a reload; built-in paints aren't in backups
  await page.reload(); await page.waitForTimeout(1500);
  ok(await page.evaluate(() => localStorage.getItem('mp-range') === 'Warpaints Fanatic' && localStorage.getItem('mp-snap') === '1'), 'the range and Snap are remembered');
  await b.close(); process.exit(fails ? 1 : 0);
})();
