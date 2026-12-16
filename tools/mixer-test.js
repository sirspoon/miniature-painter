// v5.8: the paint editor's "any colour" button opens the app's Mix sliders (no phone colour picker), and the sliders
// start at the current colour (the base, a shade slot, after picking a paint, another colour). No AI needed. Needs the
// folder served on :8765:   node tools/mixer-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload();
  await page.evaluate(() => { const e = document.getElementById('home'); if (e && !e.classList.contains('hidden')) MP.closeHome(); });
  await page.setInputFiles('#file-photo', photo); await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(500);
  await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  const roles = await page.evaluate(() => MP.S.mini.roles.slice(0, 2)); await page.evaluate((r) => MP.openPaintEditor(r), roles[0]); await page.waitForTimeout(200);
  ok(!(await page.$('#pe input[type=color]')), 'no phone colour picker in the paint editor');
  // sliders → hex, compared with the colour shown (each channel within 3)
  const read = () => page.evaluate(() => { const v = [...document.querySelectorAll('#pe .mixer input[type=range]')].map(i => +i.value), hidden = document.querySelector('#pe .mixer').classList.contains('hidden');
    const f = (hh, ss, ll) => { ss /= 100; ll /= 100; const a = ss * Math.min(ll, 1 - ll), g = (n) => { const k = (n + hh / 30) % 12; return Math.round(255 * (ll - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); }; return [g(0), g(8), g(4)]; };
    const hx = document.querySelector('#pe .ce-hex').textContent.trim(), want = /^#[0-9a-f]{6}$/i.test(hx) ? [1, 3, 5].map(k => parseInt(hx.slice(k, k + 2), 16)) : null;
    return { hidden, v, hx, box: document.querySelector('#pe .mixhex').value, diff: want ? Math.max(...f(...v).map((c, k) => Math.abs(c - want[k]))) : 99 }; });
  await page.click('#pe .ce-color'); await page.waitForTimeout(300);
  let r = await read(); ok(!r.hidden && r.diff <= 3 && r.box === r.hx, `the any-colour button opens the sliders at the current colour (${r.hx}: ${r.v}, off by ${r.diff})`);
  await page.click('#pe .swatch:not(.mix) >> nth=7'); await page.waitForTimeout(200);
  r = await read(); ok(r.diff <= 3 && r.box === r.hx, `...and they follow a paint picked from the strip (${r.hx}: ${r.v})`);
  await page.click('#pe .slot[data-slot="shade"]'); await page.waitForTimeout(200);
  const sh = await page.evaluate(() => getComputedStyle(document.querySelector('#pe .slot[data-slot="shade"] .sw')).backgroundColor);
  r = await read(); const shv = sh.match(/\d+/g).map(Number), hx2 = '#' + shv.map(v => v.toString(16).padStart(2, '0')).join('');
  ok(r.box === hx2, `...the Shade slot: the sliders start at the shade colour (${hx2}, box ${r.box})`);
  await page.click('#pe .slot[data-slot="base"]'); await page.evaluate(() => MP.setActive(1)); await page.waitForTimeout(300);
  ok(await page.evaluate((r) => MP.S.edRole === r, roles[1]), 'another colour chosen (' + roles[1] + ')');
  r = await read(); ok(!r.hidden && r.diff <= 3 && r.box === r.hx, `...another colour: the sliders start at its colour (${r.hx}: ${r.v})`);
  await page.locator('#pe .mixer input[type=range]').nth(2).evaluate(e => { e.value = 20; e.dispatchEvent(new Event('input')); }); await page.waitForTimeout(200);
  r = await read(); ok(r.v[2] === 20 && r.diff <= 3, `dragging a slider changes the colour (${r.hx})`);
  await page.click('#pe .mixdone'); await page.click('#pe .ce-color'); await page.waitForTimeout(300);
  r = await read(); ok(!r.hidden && r.diff <= 3, `closed and opened again, it starts at the colour (${r.hx}: ${r.v})`);
  await page.screenshot({ path: 'tools/out/mixer.png' });
  await b.close(); process.exit(fails ? 1 : 0);
})();
