// v8.5 (issue #5): importing photos. Several at once go into one project and are named together ("Orc 1", "Orc 2");
// ⋮ → Rename this model; a crop started in Parts with ✦ Pick on isn't taken for a scribble, and its corners drag;
// ⭘ Outline the model: outside it is background (paint and parts cut back, now and after later changes); the keyboard
// goes when a sheet closes. No AI.   Needs :8765 served:   node tools/import-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; window.MP_ASKNAME = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const mk = (col) => page.evaluate((col) => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 600, 400); return c.toDataURL('image/png'); }, col);
  const buf = (u) => Buffer.from(u.split(',')[1], 'base64');
  await page.setInputFiles('#file-photo', [{ name: 'a.png', mimeType: 'image/png', buffer: buf(await mk('#909090')) }, { name: 'b.png', mimeType: 'image/png', buffer: buf(await mk('#a0a0a0')) }]);
  await page.waitForSelector('#sheet:not(.hidden) .nm-new', { timeout: 20000 });
  ok(/Name the 2 new models/.test(await page.textContent('#sheet-title')), 'two photos at once: one sheet asks for their name');
  await page.fill('.nm-new', 'Orc'); await page.click('.nm-ok'); await page.waitForTimeout(500);
  const minis = await page.evaluate(async () => { const db = await new Promise(r => { const q = indexedDB.open('mini-painter'); q.onsuccess = () => r(q.result); });
    return await new Promise(r => { const q = db.transaction('minis').objectStore('minis').getAll(); q.onsuccess = () => r(q.result.map(m => [m.name, m.projectId])); }); });
  ok(minis.length === 2 && minis.map(m => m[0]).sort().join() === 'Orc 1,Orc 2' && minis[0][1] === minis[1][1], `both go into the same project, named Orc 1 and Orc 2 (${JSON.stringify(minis.map(m => m[0]))})`);
  ok(await page.evaluate(() => document.activeElement === document.body || !document.activeElement || document.activeElement.tagName !== 'INPUT'), 'after OK nothing is left focused (the keyboard goes)');
  ok(await page.textContent('#mini-name') === 'Orc 1', 'the first one is open, with its new name in the top bar');
  // rename from the photo screen
  await page.click('#btn-menu'); await page.click('text=✎ Rename this model'); await page.fill('.nm-ren', 'Orc boss'); await page.press('.nm-ren', 'Enter'); await page.waitForTimeout(300);
  ok(await page.textContent('#mini-name') === 'Orc boss' && await page.evaluate(() => MP.S.mini.name) === 'Orc boss', '⋮ → Rename this model renames it there');
  // crop from Parts mode with ✦ Pick on: drag the bottom-right corner in
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height; S.mini.parts = new Uint8Array(w * h).fill(1); MP.partsChanged(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-ptool="pick"]').catch(() => {});
  await page.click('#btn-menu'); await page.click('text=Crop photo'); await page.waitForTimeout(200);
  const scr = (x, y) => page.evaluate(([x, y]) => { const S = MP.S, v = S.view, r = document.getElementById('view').getBoundingClientRect(); return [r.left + v.x + x * S.orig.width * v.s, r.top + v.y + y * S.orig.height * v.s]; }, [x, y]);
  ok(await page.evaluate(() => !!MP.S.crop), 'Crop starts with a box to adjust');
  const [cx, cy] = await scr(0.95, 0.95), [tx, ty] = await scr(0.5, 0.6);
  await page.mouse.move(cx, cy); await page.mouse.down(); for (let k = 1; k <= 10; k++) await page.mouse.move(cx + (tx - cx) * k / 10, cy + (ty - cy) * k / 10); await page.mouse.up(); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !MP.S.scribble && MP.S.tool === 'crop'), 'dragging in Crop (from Parts with Pick on) is a crop, not a scribble');
  const c = await page.evaluate(() => { const c = MP.S.crop, w = MP.S.orig.width, h = MP.S.orig.height; return [c.x0 / w, c.y0 / h, c.x1 / w, c.y1 / h].map(v => +v.toFixed(2)); });
  ok(Math.abs(c[2] - 0.5) < 0.03 && Math.abs(c[3] - 0.6) < 0.03 && Math.abs(c[0] - 0.05) < 0.01, `dragging a corner moves just that corner (${c})`);
  // v10.0: a drag off the corners and sides moves the picture and leaves the box alone; a corner moves by the finger's move
  const v0 = await page.evaluate(() => ({ ...MP.S.view })), [px, py] = await scr(0.25, 0.3);
  await page.mouse.move(px, py); await page.mouse.down(); for (let k = 1; k <= 10; k++) await page.mouse.move(px + 6 * k, py + 4 * k); await page.mouse.up(); await page.waitForTimeout(200);
  const v1 = await page.evaluate(() => ({ ...MP.S.view })), c1 = await page.evaluate(() => { const c = MP.S.crop, w = MP.S.orig.width, h = MP.S.orig.height; return [c.x0 / w, c.y0 / h, c.x1 / w, c.y1 / h].map(v => +v.toFixed(2)); });
  ok(Math.abs(v1.x - v0.x - 60) < 2 && Math.abs(v1.y - v0.y - 40) < 2 && c1.join() === c.join(), `a drag inside the box moves the picture, not the box (${c1})`);
  const [ex, ey] = await scr(0.5, 0.6); await page.mouse.move(ex + 8, ey + 8); await page.mouse.down(); for (let k = 1; k <= 5; k++) await page.mouse.move(ex + 8 + 4 * k, ey + 8); await page.mouse.up(); await page.waitForTimeout(200);
  const c2 = await page.evaluate(() => { const c = MP.S.crop; return [c.x1, c.x0]; });
  ok(Math.abs(c2[0] - (await page.evaluate(() => MP.S.orig.width)) * 0.5 - 20 / v1.s) < 2, `grabbing a corner off-centre moves it by the drag, without jumping (${c2[0].toFixed(1)})`);
  await page.evaluate(([x]) => { MP.S.crop.x1 = x; }, [await page.evaluate(() => MP.S.orig.width * 0.5)]);
  await page.click('#crop-apply'); await page.waitForTimeout(500);
  ok(await page.evaluate(() => [MP.S.orig.width, MP.S.orig.height].join()) === '270,220', `the crop is applied (${await page.evaluate(() => [MP.S.orig.width, MP.S.orig.height].join())})`);
  // outline: a loop round the middle; outside loses its parts and paint, also after a later change
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height; S.mini.parts = new Uint8Array(w * h).fill(1); S.mini.labels.fill(1); MP.partsChanged(); });
  await page.click('#btn-menu'); await page.click('text=Outline the model'); await page.waitForTimeout(200);
  const loop = []; for (let k = 0; k <= 40; k++) { const a = k / 40 * Math.PI * 2; loop.push(await scr(0.5 + 0.3 * Math.cos(a), 0.5 + 0.3 * Math.sin(a))); }
  await page.mouse.move(...loop[0]); await page.mouse.down(); for (const p of loop) await page.mouse.move(...p); await page.mouse.up(); await page.waitForTimeout(300);
  const at = (x, y) => page.evaluate(([x, y]) => { const S = MP.S, w = S.orig.width, i = Math.floor(y * S.orig.height) * w + Math.floor(x * w); return [S.mini.parts[i], S.mini.labels[i]]; }, [x, y]);
  ok((await at(0.5, 0.5)).join() === '1,1' && (await at(0.05, 0.05)).join() === '0,0', `outside the outline is background, inside stays (${await at(0.5, 0.5)} / ${await at(0.05, 0.05)})`);
  await page.evaluate(() => { MP.S.mini.labels.fill(1); MP.partsChanged(); });
  ok((await at(0.05, 0.05)).join() === '0,0', 'paint put outside later is cut back too');
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(200);
  ok(await page.evaluate(() => !MP.S.mini.keep), '↶ takes the outline away');
  await b.close(); process.exit(fails ? 1 : 0);
})();
