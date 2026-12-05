// v5.2: in 🧩 Parts → 🏷 Name, a tap on a part opens the name sheet, and the click that follows the tap must not land on a
// name in the sheet that opened under the finger (it renamed the part to a random name). Taps all over a part that fills
// the picture (phone in landscape, where the sheet covers it), so some fall where the sheet's names appear. Quick (no AI). Needs the folder served on :8765:
// node tools/name-tap-test.js [photo]
const { chromium } = require('playwright');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 840, height: 400 }, hasTouch: true, isMobile: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(800);
  await page.evaluate(() => { const S = MP.S, P = new Uint8Array(S.orig.width * S.orig.height).fill(1); S.mini.parts = P; S.mini.partNames = { 1: 'Armour' }; MP.partsChanged(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-ptool="name"]'); await page.waitForTimeout(200);
  const r = await page.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(), S = MP.S;
    return { x0: Math.max(v.left, v.left + S.view.x) + 10, x1: Math.min(v.right, v.left + S.view.x + S.orig.width * S.view.s) - 10,
      y0: Math.max(v.top, v.top + S.view.y) + 10, y1: Math.min(v.bottom, v.top + S.view.y + S.orig.height * S.view.s) - 10 }; });
  let opened = 0, renamed = 0, overChip = 0, n = 0;
  for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 4; gx++) {
    const x = r.x0 + (r.x1 - r.x0) * (gx + 0.5) / 4, y = r.y0 + (r.y1 - r.y0) * (gy + 0.5) / 5; n++;
    await page.touchscreen.tap(x, y); await page.waitForTimeout(250);
    const st = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y);
      return { open: !document.getElementById('sheet').classList.contains('hidden'), name: MP.S.mini.partNames[1], chip: !!(e && e.closest('#sheet-body button')) }; }, [x, y]);
    if (st.open) opened++; if (st.name !== 'Armour') renamed++; if (st.chip) overChip++;
    if (st.open) await page.click('#sheet-close'); else if (st.name !== 'Armour') await page.evaluate(() => { MP.S.mini.partNames[1] = 'Armour'; MP.partsChanged(); });
    await page.waitForTimeout(100);
  }
  ok(opened === n && renamed === 0, `every tap opens the name sheet and renames nothing (${opened} of ${n} opened, ${renamed} renamed)`);
  // a real choice in the sheet still names it
  await page.touchscreen.tap((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2); await page.waitForTimeout(700);
  await page.locator('#sheet-body .chip', { hasText: /^Cloak$/ }).first().tap(); await page.waitForTimeout(200);
  ok(await page.evaluate(() => MP.S.mini.partNames[1] === 'Cloak'), 'tapping a name in the sheet (after it has opened) names the part');
  await b.close(); process.exit(fails ? 1 : 0);
})();
