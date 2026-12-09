// v9.3 (issue #9): a pattern's second colour (◆2) can be grouped on its own. No AI.   Needs :8765:  node tools/group-c2-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 } });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  // the sync rules, on a made-up project
  const r = await page.evaluate(() => {
    const sp = (hex, pat) => ({ hex, name: '', shade: 1, wash: 0.5, highlight: 0.35, ...(pat ? { pattern: { kind: 'stripes', hex: pat, name: '', size: 0.05, angle: 0 } } : {}) });
    const p = { groups: [['shield#2', 'trim'], ['shield', 'cloak']] };
    const map = { Shield: sp('#aa0000', '#0000aa'), Trim: sp('#0000aa'), Cloak: sp('#aa0000', '#00aa00'), Other: sp('#123456', '#654321') };
    const keys = Object.keys(map), out = {};
    // Shield's colour 2 changes → Trim follows, Cloak's colour 2 doesn't
    let before = JSON.parse(JSON.stringify(map.Shield)); map.Shield.pattern.hex = '#ffff00';
    out.a = MP.groupSync(p, map, keys, 'Shield', before); out.trim = map.Trim.hex; out.cloak2 = map.Cloak.pattern.hex;
    // Trim changes → Shield's colour 2 follows, Shield's main doesn't
    before = JSON.parse(JSON.stringify(map.Trim)); map.Trim.hex = '#00ffff';
    out.b = MP.groupSync(p, map, keys, 'Trim', before); out.shield2 = map.Shield.pattern.hex; out.shield = map.Shield.hex;
    // Shield's main changes → Cloak follows (its own group), Trim doesn't
    before = JSON.parse(JSON.stringify(map.Shield)); map.Shield.hex = '#ff00ff';
    out.c = MP.groupSync(p, map, keys, 'Shield', before); out.cloak = map.Cloak.hex; out.trim2 = map.Trim.hex;
    return out; });
  ok(r.trim === '#ffff00' && r.cloak2 === '#00aa00', `Shield's Colour 2 grouped with Trim: changing it changes Trim (${r.trim}), not Cloak's Colour 2 (${r.cloak2})`);
  ok(r.shield2 === '#00ffff' && r.shield === '#aa0000', `changing Trim changes Shield's Colour 2 (${r.shield2}), not its main colour (${r.shield})`);
  ok(r.cloak === '#ff00ff' && r.trim2 === '#00ffff', `Shield's main colour still follows its own group (Cloak ${r.cloak}; Trim stays ${r.trim2})`);
  // the project screen offers ◆2 chips to group
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 200, 200); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'g.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  await page.evaluate(async () => { const p = MP.S.project; p.names.push('Shield', 'Trim'); p.paint.Shield = { hex: '#aa0000', name: '', pattern: { kind: 'stripes', hex: '#0000aa', name: '' } }; p.paint.Trim = { hex: '#0000aa', name: '' }; MP.openHome(p.id); });
  await page.waitForTimeout(500);
  ok(await page.isVisible('#home .proj-names .chip.c2[data-n="Shield#2"]'), 'the project screen shows Shield ◆2 to group');
  await page.click('#home .proj-names .chip.c2'); await page.click('#home .proj-names .chip[data-n="Trim"]', { modifiers: ['Shift'] }); await page.waitForTimeout(100);
  await page.click('#home .grp-make'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => JSON.stringify(MP.S.project.groups)) === JSON.stringify([['shield#2', 'trim']]), `tapping ◆2 and Trim, then 🔗 Group, groups them (${await page.evaluate(() => JSON.stringify(MP.S.project.groups))})`);
  await b.close(); process.exit(fails ? 1 : 0);
})();
