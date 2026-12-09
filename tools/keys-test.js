// v9.2 (issue #13): keyboard shortcuts: O original, Tab modes, Ctrl+Z undo, [ ] colours, tools, Esc, ?; none while typing.
// No AI.   Needs :8765 served:   node tools/keys-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1200, height: 800 } });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 300, 300); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'k.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  await page.evaluate(async () => { const S = MP.S; S.mini.parts = new Uint8Array(S.orig.width * S.orig.height).fill(1); MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="paint"]'); await page.mouse.click(600, 30); // (focus off any button)
  await page.keyboard.press('o'); ok(await page.evaluate(() => MP.S.hold && MP.S.holdLock), 'O shows the original');
  await page.keyboard.press('o'); ok(await page.evaluate(() => !MP.S.hold), '...and O again goes back');
  const mode = () => page.evaluate(() => MP.S.mode);
  await page.keyboard.press('Tab'); const m1 = await mode(); await page.keyboard.press('Tab'); const m2 = await mode(); await page.keyboard.press('Shift+Tab'); const m3 = await mode();
  ok(m1 === 'transfers' && m2 === 'parts' && m3 === 'transfers', `Tab / Shift+Tab step through the modes (${m1}, ${m2}, ${m3})`);
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); ok(await mode() === 'paint', 'back to Paint');
  await page.keyboard.press('b'); ok(await page.evaluate(() => MP.S.tool) === 'brush' || await page.evaluate(() => !!MP.S.byParts), 'B picks the Brush in Paint');
  const a0 = await page.evaluate(() => MP.S.active); await page.keyboard.press(']'); const a1 = await page.evaluate(() => MP.S.active);
  ok(a1 === (a0 + 1) % (await page.evaluate(() => MP.S.mini.roles.length)), `] goes to the next colour (${a0} → ${a1})`);
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); // Parts
  await page.keyboard.press('j'); ok(await page.evaluate(() => MP.S.ptool) === 'join', 'J picks 🔗 Join in Parts');
  await page.keyboard.press('Escape'); ok(await page.evaluate(() => MP.S.ptool) === 'none', 'Esc chooses no tool');
  // undo
  await page.evaluate(() => { MP.S.mini.parts.fill(0); }); await page.evaluate(() => { const P = MP.S.mini.parts; MP.S.undo.push({ labels: MP.S.mini.labels.slice(), roles: MP.S.mini.roles.slice(), paint: JSON.parse(JSON.stringify(MP.S.mini.paint)), parts: new Uint8Array(P.length).fill(1), names: {}, clean: {}, tr: [], scheme: [null, null] }); });
  await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
  ok(await page.evaluate(() => MP.S.mini.parts[0]) === 1, 'Ctrl+Z undoes');
  await page.keyboard.press('?'); await page.waitForTimeout(200);
  ok(/Keyboard shortcuts/.test(await page.textContent('#sheet-title')) && await page.isVisible('#sheet'), '? lists the shortcuts');
  await page.keyboard.press('Escape'); ok(await page.isHidden('#sheet'), 'Esc closes the sheet');
  // typing in a box isn't a shortcut
  await page.click('#btn-menu'); await page.click('text=✎ Rename this model'); await page.waitForSelector('.nm-ren'); await page.fill('.nm-ren', '');
  await page.keyboard.type('Bob'); ok(await page.inputValue('.nm-ren') === 'Bob' && await mode() === 'parts' && await page.evaluate(() => MP.S.ptool) === 'none', 'typing a name (with B in it) does no shortcut');
  await b.close(); process.exit(fails ? 1 : 0);
})();
