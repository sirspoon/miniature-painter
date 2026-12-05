// v7.5: the title screen (▶ Open last project, 📁 Projects, ⚙ Settings, "By SirSpoon"), and no phone keyboard popping up
// when a naming sheet opens: the tap on the picture that opens 🏷 Name doesn't land in its name box. Touch taps on an
// emulated phone. No AI needed. Needs the folder served on :8765:   node tools/title-test.js [photo]
const { chromium, devices } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['Pixel 7'] }); const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await page.addInitScript(() => { window.MP_NOLEAVE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  // (what shows at the first moment: recorded as soon as the page's elements exist)
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const t = document.getElementById('title');
    window.__first = { title: getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().height > 0, mp: !!window.MP && !!window.MP.S.projects.length }; }));
  await page.goto('http://localhost:8765/'); await page.evaluate(() => { indexedDB.deleteDatabase('mini-painter'); localStorage.clear(); }); await page.reload(); await page.waitForTimeout(1200);
  const first = await page.evaluate(() => window.__first);
  ok(first && first.title, `the title screen is there from the first moment (nothing else shows before it): ${JSON.stringify(first)}`);
  ok(await page.isVisible('#title') && /By SirSpoon/i.test(await page.textContent('#title .by-sirspoon')), 'the app opens on the title screen, "By SirSpoon" under the name');
  ok(await page.isDisabled('#tt-last') && /No projects yet/.test(await page.textContent('#tt-last')), 'with no projects, Open last project is greyed out');
  await page.tap('#tt-settings'); await page.waitForTimeout(300);
  ok(await page.isVisible('#sheet:not(.hidden)') && /Settings/.test(await page.textContent('#sheet-title')), '⚙ Settings opens (empty for now)');
  await page.evaluate(() => MP.closeSheet());
  await page.tap('#tt-projects'); await page.waitForTimeout(400);
  ok(await page.isHidden('#title') && await page.isVisible('#home .hp-new'), '📁 Projects opens the projects list');
  await page.tap('#home .hp-new'); await page.waitForTimeout(400);
  ok(await page.isVisible('#sheet .pf-name') && await page.evaluate(() => document.activeElement !== document.querySelector('#sheet .pf-name')), 'New project: the name box isn’t focused until tapped (no keyboard)');
  await page.evaluate(() => MP.closeSheet());
  await page.tap('#home .hb-title'); await page.waitForTimeout(300);
  ok(await page.isVisible('#title'), '⌂ on the projects list goes back to the title screen');
  // a model, then open the app again
  await page.evaluate(() => MP.closeHome()); await page.evaluate(() => document.getElementById('title').classList.add('hidden'));
  await page.setInputFiles('#file-photo', photo); await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(500);
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h).fill(1); for (let i = w * h / 2; i < w * h; i++) P[i] = 2; S.mini.parts = P; MP.partsChanged(); await MP.saveNow(); });
  await page.reload(); await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(500);
  const what = await page.textContent('#tt-last');
  ok(await page.isVisible('#title') && /My models · elf/.test(what), `opened again: the title screen, with the last project and model ("${what.trim()}")`);
  await page.tap('#tt-last'); await page.waitForTimeout(400);
  ok(await page.isHidden('#title') && await page.isHidden('#home') && await page.evaluate(() => MP.S.mini && MP.S.mini.name === 'elf'), '▶ Open last project goes straight to that model');
  // 🏷 Name, on a phone held sideways (there the sheet's name box opens over the picture): tap the picture right where
  // the name box will be
  const c2 = await b.newContext({ ...devices['Pixel 7 landscape'] }), pg = await c2.newPage(), cdp2 = await c2.newCDPSession(pg);
  await pg.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); pg.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await pg.goto('http://localhost:8765/'); await pg.waitForTimeout(800); await pg.evaluate(() => MP.closeHome());
  await pg.setInputFiles('#file-photo', photo); await pg.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await pg.waitForTimeout(500);
  await pg.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height; S.mini.parts = new Uint8Array(w * h).fill(1); MP.partsChanged(); await MP.saveNow(); });
  await pg.tap('[data-mode="parts"]'); await pg.tap('[data-ptool="name"]'); await pg.waitForTimeout(200);
  await pg.evaluate(() => MP.onTap(10, 10)); await pg.waitForTimeout(300);
  const ib = await pg.locator('#pname-in').boundingBox(); await pg.evaluate(() => MP.closeSheet()); await pg.waitForTimeout(300);
  const x = ib.x + 30, y = ib.y + ib.height / 2;
  const onPic = await pg.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [x, y]);
  const tap = async (x, y) => { await cdp2.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await pg.waitForTimeout(60); await cdp2.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await pg.waitForTimeout(500); };
  await tap(x, y);
  const r = await pg.evaluate(() => ({ open: !document.getElementById('sheet').classList.contains('hidden'), title: document.getElementById('sheet-title').textContent, focused: document.activeElement?.id || document.activeElement?.tagName }));
  ok(onPic === 'view' && r.open && /Name this part/.test(r.title), `a tap on the picture opens 🏷 Name (${r.title}), its name box where the finger was`);
  ok(r.focused !== 'pname-in', `...and the name box isn't focused, so no keyboard (focus: ${r.focused}): the names below can be tapped`);
  await tap(x, y);
  ok(await pg.evaluate(() => document.activeElement?.id) === 'pname-in', 'tapping the name box itself does focus it (keyboard)');
  await b.close(); process.exit(fails ? 1 : 0);
})();
