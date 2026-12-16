// v9.3 (issue #9): a pattern's second colour (◆2) can be grouped on its own. No AI.   Needs :8765:  node tools/group-c2-test.js  (v10.2: + fades, Take out of group)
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
  await page.click('#home .proj-names .chip.c2', { modifiers: ['Shift'] }); /* v11.1: a plain tap opens its colour */ await page.click('#home .proj-names .chip[data-n="Trim"]', { modifiers: ['Shift'] }); await page.waitForTimeout(100);
  await page.click('#home .grp-make'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => JSON.stringify(MP.S.project.groups)) === JSON.stringify([['shield#2', 'trim']]), `tapping ◆2 and Trim, then 🔗 Group, groups them (${await page.evaluate(() => JSON.stringify(MP.S.project.groups))})`);
  // v10.2: what a colour fades to (#f) and what Colour 2 fades to (#2f) group on their own too
  const f = await page.evaluate(() => {
    const fd = (hex) => ({ hex, name: '', type: 'linear', across: 'part', angle: 90, from: 0, to: 1 });
    const p = { groups: [['cloak#f', 'gems'], ['cloak', 'robe'], ['shield#2f', 'trim']] };
    const map = { Cloak: { hex: '#aa0000', name: '', fade: fd('#220000') }, Robe: { hex: '#aa0000', name: '', fade: fd('#000022') }, Gems: { hex: '#00aa00', name: '' },
      Shield: { hex: '#111111', name: '', pattern: { kind: 'stripes', hex: '#222222', name: '', fade: fd('#333333') } }, Trim: { hex: '#444444', name: '' } };
    const keys = Object.keys(map), out = {}; let before;
    before = JSON.parse(JSON.stringify(map.Cloak)); map.Cloak.fade.hex = '#ff8800';
    MP.groupSync(p, map, keys, 'Cloak', before); out.gems = map.Gems.hex; out.robeF = map.Robe.fade.hex;
    before = JSON.parse(JSON.stringify(map.Gems)); map.Gems.hex = '#00ffff';
    MP.groupSync(p, map, keys, 'Gems', before); out.cloakF = map.Cloak.fade.hex; out.cloak = map.Cloak.hex;
    before = JSON.parse(JSON.stringify(map.Cloak)); map.Cloak.hex = '#ff00ff';
    MP.groupSync(p, map, keys, 'Cloak', before); out.robe = map.Robe.hex; out.gems2 = map.Gems.hex;
    before = JSON.parse(JSON.stringify(map.Trim)); map.Trim.hex = '#abcdef';
    MP.groupSync(p, map, keys, 'Trim', before); out.shield2f = map.Shield.pattern.fade.hex; out.shield2 = map.Shield.pattern.hex;
    return out; });
  ok(f.gems === '#ff8800' && f.robeF === '#000022', `Cloak's fade grouped with Gems: changing it changes Gems (${f.gems}), not Robe's fade (${f.robeF})`);
  ok(f.cloakF === '#00ffff' && f.cloak === '#aa0000', `changing Gems changes what Cloak fades to (${f.cloakF}), not Cloak (${f.cloak})`);
  ok(f.robe === '#ff00ff' && f.gems2 === '#00ffff', `Cloak's main colour still goes to Robe (${f.robe}), not Gems (${f.gems2})`);
  ok(f.shield2f === '#abcdef' && f.shield2 === '#222222', `Colour 2's fade grouped with Trim follows it (${f.shield2f}), Colour 2 stays (${f.shield2})`);
  // the chips: ◐ for a fade, and Take out of group leaves the rest grouped
  await page.evaluate(async () => { const p = MP.S.project; p.names.push('Cloak', 'Gems'); p.paint.Cloak = { hex: '#aa0000', name: '', fade: { hex: '#220000', name: '' } }; p.paint.Gems = { hex: '#00aa00', name: '' };
    p.groups = [['shield#2', 'trim', 'gems']]; await MP.saveProject?.(p); MP.openHome(p.id); });
  await page.waitForTimeout(500);
  ok(await page.isVisible('#home .proj-names .chip.c2[data-n="Cloak#f"]'), 'the project screen shows Cloak fade (what it fades to) to group');
  await page.click('#home .proj-names .chip[data-n="Gems"]', { modifiers: ['Shift'] }); await page.waitForTimeout(100);
  ok(await page.isVisible('#home .grp-out'), 'a grouped colour selected: Take out of group is offered');
  await page.click('#home .grp-out'); await page.waitForTimeout(400);
  ok(await page.evaluate(() => JSON.stringify(MP.S.project.groups)) === JSON.stringify([['shield#2', 'trim']]), `Take out of group takes only Gems out (${await page.evaluate(() => JSON.stringify(MP.S.project.groups))})`);
  await page.click('#home .proj-names .chip[data-n="Cloak#f"]', { modifiers: ['Shift'] }); await page.click('#home .proj-names .chip[data-n="Gems"]', { modifiers: ['Shift'] }); await page.waitForTimeout(100);
  await page.click('#home .grp-make'); await page.waitForTimeout(400);
  ok((await page.evaluate(() => JSON.stringify(MP.S.project.groups))).includes('["cloak#f","gems"]'), `fade and Gems grouped (${await page.evaluate(() => JSON.stringify(MP.S.project.groups))})`);
  await page.screenshot({ path: 'tools/out/group-c2.png' });
  await b.close(); process.exit(fails ? 1 : 0);
})();
