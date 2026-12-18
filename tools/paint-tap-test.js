// v5.0: in 🎨 Paint on a model with parts, a tap opens the tapped part's colour (it doesn't paint it); "This part:" moves a
// part to another colour or one of its own; ⧉ Copy / 📋 Paste copies a whole colour set-up (with its blend) onto all the
// parts of a colour or just the one tapped. Quick (no AI). Needs the folder served on :8765:  node tools/paint-tap-test.js [photo]
const { chromium } = require('playwright');
const path = require('path');
const photo = process.argv[2] || 'tools/out/elf.jpg';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 400, height: 840 }, hasTouch: true });
  await page.addInitScript(() => { window.MP_NOLEAVE = true; if (!localStorage.getItem("mp-folds")) localStorage.setItem("mp-folds", "{\"finish\":true,\"sw\":true,\"part\":true,\"fadeset\":true}"); /* v10.5/10.6: folds open for the tests */ window.MP_NOTITLE = true; }); // (v6.9: no leave-the-model question here; tools/leave-test.js tests it)
  page.on('pageerror', e => { console.log('ERR', e.message); fails++; });
  await page.goto('http://localhost:8765/'); await page.evaluate(() => localStorage.removeItem('mp-clip'));
  await page.setInputFiles('#file-photo', photo);
  await page.waitForFunction(() => window.MP && MP.S.mini && MP.S.orig, null, { timeout: 60000 }); await page.waitForTimeout(800);
  // parts: 1 and 2 named Armour (red), 3 named Base, 4 unnamed and unpainted
  await page.evaluate(() => { const S = MP.S, w = S.orig.width, h = S.orig.height, P = new Uint8Array(w * h), L = S.mini.labels;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x;
      P[i] = Math.hypot(x - w * 0.3, y - h * 0.3) < w * 0.15 ? 1 : Math.hypot(x - w * 0.7, y - h * 0.3) < w * 0.15 ? 2 : y > h * 0.8 ? 3 : y > h * 0.55 && y < h * 0.7 ? 4 : 0; L[i] = 0; }
    S.mini.parts = P; S.mini.partNames = { 1: 'Armour', 2: 'Armour', 3: 'Base' }; MP.partsChanged();
    const a = MP.S.mini.roles.indexOf('Armour') + 1, bs = MP.S.mini.roles.indexOf('Base') + 1;
    for (let i = 0; i < P.length; i++) L[i] = P[i] === 1 || P[i] === 2 ? a : P[i] === 3 ? bs : 0;
    S.mini.paint.Armour = { name: 'Red', hex: '#b01818', shade: 1, wash: 0.5, highlight: 0.35 }; MP.partsChanged(); });
  await page.click('[data-mode="parts"]'); await page.click('[data-mode="paint"]'); await page.waitForTimeout(300);
  const scr = (fx, fy) => page.evaluate(([fx, fy]) => { const S = MP.S, r = document.getElementById('view').getBoundingClientRect(); return [r.left + S.view.x + fx * S.orig.width * S.view.s, r.top + S.view.y + fy * S.orig.height * S.view.s]; }, [fx, fy]);
  const tap = async (fx, fy) => { await page.evaluate(() => MP.openColours(false)); const [x, y] = await scr(fx, fy); await page.touchscreen.tap(x, y); await page.waitForTimeout(250); await page.evaluate(() => MP.openColours()); }; // (v11.3: the part's line is in the colours list)
  const st = () => page.evaluate(() => { const S = MP.S, m = S.mini, P = m.parts, L = m.labels, k = {};
    for (let i = 0; i < P.length; i++) if (P[i]) (k[P[i]] ||= new Set()).add(m.roles[L[i] - 1] || '');
    return { active: m.roles[S.active], ed: S.edRole, roles: m.roles.slice(), of: Object.fromEntries(Object.entries(k).map(([id, s]) => [id, [...s].join('|')])), names: { ...m.partNames }, paint: JSON.parse(JSON.stringify(m.paint)), head: document.querySelector('#cd-part .pehead .pe-what')?.textContent || '' }; });
  await page.evaluate(() => MP.openColours()); await page.click('#chips .chip:has-text("Base")'); await page.waitForTimeout(200);
  const s0 = await st();
  // tap a part: its colour opens; nothing is painted
  await tap(0.7, 0.3); const s1 = await st();
  ok(s1.active === 'Armour' && s1.ed === 'Armour' && JSON.stringify(s1.of) === JSON.stringify(s0.of), `tapping a part opens its colour (${s1.active}) and paints nothing`);
  ok(/Armour/.test(s1.head) && /1 other part/.test(s1.head) && await page.isVisible('#cd-part .pe-part select'), `the editor says which part and colour (“${s1.head.trim()}”) and offers This part:`);
  await page.screenshot({ path: path.join(__dirname, 'out', 'paint-tap.png') });
  // an unpainted part gets a colour of its own
  await tap(0.5, 0.62); const s2 = await st();
  ok(s2.roles.length === s1.roles.length + 1 && s2.of[4] === s2.active && s2.ed === s2.active && s2.paint[s2.active], `an unpainted part gets a colour of its own (“${s2.active}”), opened`);
  // copy Armour (with a fade) and paste onto just part 2
  await tap(0.3, 0.3);
  await page.click('#pe .seg.look [data-look="fade"]'); await page.waitForTimeout(150);
  await page.click('#cd-part .pe-copy'); await page.waitForTimeout(100);
  const clip = await page.evaluate(() => JSON.parse(localStorage.getItem('mp-clip')));
  ok(clip && clip.from === 'Armour' && clip.spec.fade?.hex, '⧉ Copy copies the whole set-up, fade included (kept for other models too)');
  await tap(0.5, 0.62); await page.click('#cd-part .pe-paste'); await page.waitForTimeout(250); const s3 = await st();
  ok(s3.paint[s3.active]?.hex === '#b01818' && s3.paint[s3.active]?.fade?.hex && s3.of[4] === s3.active && s3.paint.Armour.fade, `📋 Paste onto a colour with one part sets its paint and fade (“${s3.active}”)`);
  // paste with a choice: the Base colour pasted onto just part 2 of Armour
  await tap(0.5, 0.9); await page.click('#cd-part .pe-copy');
  await tap(0.7, 0.3); await page.click('#cd-part .pe-paste'); await page.waitForTimeout(150);
  ok(await page.isVisible('#cd-part .pe-pastewhere [data-w="one"]') && /All 2 parts/.test(await page.textContent('#cd-part .pe-pastewhere')), 'pasting onto a colour with more parts asks: all of them, or just this part');
  await page.click('#cd-part .pe-pastewhere [data-w="one"]'); await page.waitForTimeout(250); const s4 = await st();
  ok(s4.of[1] === 'Armour' && s4.of[2] !== 'Armour' && s4.of[2] === s4.active && s4.names[2] === s4.active && s4.paint[s4.active].hex === s4.paint.Base.hex && s4.paint.Armour.hex === '#b01818',
    `“Just this part” gives it its own colour (“${s4.active}”, the part renamed to match), Armour's other part unchanged`);
  await page.click('#btn-undo'); await page.waitForTimeout(250); const s5 = await st();
  ok(s5.of[2] === 'Armour' && s5.roles.length === s3.roles.length, '↶ undoes the paste');
  // paste onto all parts of the colour
  await tap(0.7, 0.3); await page.click('#cd-part .pe-paste'); await page.click('#cd-part .pe-pastewhere [data-w="all"]'); await page.waitForTimeout(250); const s6 = await st();
  ok(s6.of[1] === 'Armour' && s6.of[2] === 'Armour' && s6.paint.Armour.hex === s6.paint.Base.hex && !s6.paint.Armour.pattern, '“All parts” changes the colour itself (both parts)');
  // This part: move part 2 to Base
  await tap(0.7, 0.3);
  await page.selectOption('#cd-part .pe-part select', { label: 'Base' }); await page.waitForTimeout(250); const s7 = await st();
  ok(s7.of[2] === 'Base' && s7.of[1] === 'Armour' && s7.names[2] === 'Base' && s7.active === 'Base', 'This part: [Base] moves just that part to Base (its name follows)');
  // a chip still opens a colour without painting
  await page.evaluate(() => MP.openColours()); await page.click('#chips .chip:has-text("Armour")'); await page.waitForTimeout(150); const s8 = await st();
  ok(s8.ed === 'Armour' && JSON.stringify(s8.of) === JSON.stringify(s7.of), 'choosing a colour chip shows its paint and paints nothing');
  await page.screenshot({ path: path.join(__dirname, 'out', 'paint-tap2.png') });
  await b.close(); process.exit(fails ? 1 : 0);
})();
