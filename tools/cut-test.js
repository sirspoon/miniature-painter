// v8.2 (issue #1): ✂ Split with a drag cuts a part in two along the line drawn (the line's ends carry on to the part's
// edge; a part crossed twice by a zigzag gives three; a tap chooses the part; ✨ AI split asks the AI). Makes its own test picture, no AI.
//   Needs the folder served on :8765:   node tools/cut-test.js
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; window.MP_NOTITLE = true; });
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  page.on('dialog', d => d.accept());
  await page.goto('http://localhost:8765/'); await page.evaluate(() => indexedDB.deleteDatabase('mini-painter')); await page.reload(); await page.waitForTimeout(800);
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d');
    g.fillStyle = '#a0a0a0'; g.fillRect(0, 0, 800, 600); return c.toDataURL('image/png'); });
  await page.setInputFiles('#file-photo', { name: 'grey.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') });
  await page.waitForFunction(() => MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(300);
  // part 1: a box in the middle (with a separate blob far right, the same part); part 2 around it
  await page.evaluate(async () => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = x / w, v = y / h;
      P[y * w + x] = (u > 0.2 && u < 0.6 && v > 0.2 && v < 0.8) || (u > 0.8 && u < 0.9 && v > 0.4 && v < 0.5) ? 1 : 2; }
    S.mini.parts = P; MP.setPartName(1, 'Armour'); MP.partsChanged(); await MP.saveNow(); });
  await page.click('[data-mode="parts"]'); await page.waitForTimeout(200);
  await page.click('[data-ptool="split"]'); await page.waitForTimeout(100);
  ok(/draw a line across/i.test(await page.textContent('body')), 'the Split hint says a line can be drawn');
  const at = (x, y) => page.evaluate(([x, y]) => { const S = MP.S, w = S.orig.width; return S.mini.parts[Math.floor(y * S.orig.height) * w + Math.floor(x * w)]; }, [x, y]);
  const scr = (x, y) => page.evaluate(([x, y]) => { const S = MP.S, v = S.view, r = document.getElementById('view').getBoundingClientRect(); return [r.left + v.x + x * S.orig.width * v.s, r.top + v.y + y * S.orig.height * v.s]; }, [x, y]);
  // a short line across the middle of the box, not reaching its edges (a real drag on the picture)
  const drag = async (pts) => { const [x0, y0] = await scr(...pts[0]); await page.mouse.move(x0, y0); await page.mouse.down();
    for (const p of pts.slice(1)) for (let k = 1; k <= 10; k++) { const [x, y] = await scr(...p); await page.mouse.move(x, y); }
    await page.mouse.up(); await page.waitForTimeout(300); };
  await drag([[0.3, 0.5], [0.4, 0.52], [0.5, 0.5]]);
  const top = await at(0.4, 0.3), bot = await at(0.4, 0.7), blob = await at(0.85, 0.45), out = await at(0.1, 0.1);
  ok(top !== bot && [top, bot].includes(1), `a line across the box cuts it in two (top ${top}, bottom ${bot}) though the line stopped short of its edges`);
  ok(blob === 1 && out === 2, `the part's separate bit elsewhere and the part around are left alone (${blob}, ${out})`);
  const names = await page.evaluate(() => MP.S.mini.partNames || null);
  const nm = await page.evaluate(([a, b]) => [a, b].map(id => (MP.S.mini.partNames || {})[id]), [top, bot]);
  ok(nm.filter(Boolean).length === 1, `one side keeps the part's name, the other is new (${JSON.stringify(nm)})`); void names;
  const left = await page.evaluate(() => { const S = MP.S, P = S.mini.parts; let n = 0; for (let i = 0; i < P.length; i++) if (P[i] === 0) n++; return n; });
  ok(left === 0, `the line's own pixels go to a side (${left} left in no part)`);
  // undo puts it back
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(200);
  ok(await at(0.4, 0.3) === 1 && await at(0.4, 0.7) === 1, 'undo puts the part back whole');
  // a zigzag across the box twice: three pieces
  await drag([[0.25, 0.1], [0.3, 0.9], [0.4, 0.1], [0.45, 0.9]]);
  const ids = new Set([await at(0.22, 0.5), await at(0.35, 0.5), await at(0.55, 0.5)]);
  ok(ids.size >= 3, `a zigzag that crosses the box gives more pieces (${[...ids]})`);
  // a line that doesn't cut anything in two: nothing changes
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(200);
  const und = await page.evaluate(() => MP.S.undo.length);
  await drag([[0.05, 0.5], [0.15, 0.5]]); // across the ring round the box once: it stays in one piece
  ok(await page.evaluate(() => MP.S.undo.length) === und && await at(0.1, 0.1) === 2 && await at(0.1, 0.9) === 2, 'a line that leaves the part in one piece (once across a ring) changes nothing and leaves no undo step');
  // v9.8: a tap in ✂ Split only chooses the part (no AI); then a line cuts only the chosen part
  const tap = async (x, y) => { const [sx, sy] = await scr(x, y); await page.mouse.click(sx, sy); await page.waitForTimeout(250); };
  await tap(0.4, 0.5);
  ok(await page.evaluate(() => MP.S.selPart) === 1 && await page.evaluate(() => MP.S.tapQueue.length) === 0, 'a tap in Split chooses the part and doesn\'t start the AI');
  ok(/Draw a line across/.test(await page.textContent('#sel-name')) && (await page.textContent('#btn-parts')).includes('Find subparts'), 'the row says to draw a line, and ✨ Find parts reads Find subparts');
  await drag([[0.05, 0.5], [0.5, 0.5]]); // from the ring right across into the box
  const t2 = await at(0.4, 0.3), b2 = await at(0.4, 0.7);
  ok(t2 !== b2 && await at(0.1, 0.3) === 2 && await at(0.1, 0.7) === 2, `the line cuts only the chosen part (${t2}/${b2}), not the ring it also crossed`);
  await page.evaluate(() => MP.doUndo()); await page.waitForTimeout(200);
  // no tool: a tap chooses a part (then ✂ Split cuts it)
  await page.click('[data-ptool="split"]'); await page.waitForTimeout(100);
  ok(await page.evaluate(() => MP.S.ptool) === 'none', 'tapping ✂ Split again leaves no tool chosen');
  await tap(0.1, 0.1);
  ok(await page.evaluate(() => MP.S.selPart) === 2 && /Chosen/.test(await page.textContent('#sel-name')), 'with no tool, a tap chooses the part');
  const undo0 = await page.evaluate(() => MP.S.undo.length);
  ok(await at(0.1, 0.1) === 2 && await page.evaluate(() => MP.S.undo.length) === undo0, 'and changes nothing');
  // a part in separate bits (the box and the blob far right): a line between them, across no bit, separates them
  await page.click('[data-ptool="split"]'); await page.waitForTimeout(100);
  await tap(0.4, 0.5);
  await drag([[0.7, 0.3], [0.72, 0.7]]);
  const bx = await at(0.4, 0.5), bl = await at(0.85, 0.45);
  ok(bx !== bl && [bx, bl].includes(1) && await at(0.1, 0.1) === 2, `a line between a part's separate bits splits them (${bx} / ${bl}), the part around untouched`);
  ok(await at(0.3, 0.3) === bx && await at(0.55, 0.75) === bx, 'the bit on each side stays whole');
  // v10.1: with ✦ Pick (any tool but Join) a chosen part shows, ✨ Find parts reads Find subparts, ✕ unchooses it
  await page.click('[data-ptool="pick"]'); await page.waitForTimeout(100);
  ok(await page.isVisible('#sel-row') && await page.isVisible('#sel-x') && /Find subparts/.test(await page.textContent('#btn-parts')), 'with a part chosen (✦ Pick on) the row shows it with ✕, and the button reads Find subparts');
  await page.click('#sel-x'); await page.waitForTimeout(100);
  ok(await page.evaluate(() => MP.S.selPart) === 0 && /^✨ Find parts$/.test(await page.textContent('#btn-parts')) && !await page.isVisible('#sel-row'), '✕ chooses nothing: the button reads Find parts again');
  await b.close(); process.exit(fails ? 1 : 0);
})();
