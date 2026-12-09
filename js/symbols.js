// Transfer symbols (v3.4): simple shapes drawn for Mini Painter, in a 100×100 box (filled even-odd, so inner shapes
// are holes). symbolMask(key) gives an alpha mask (S×S, 0..1) to draw them with; symbolThumb(key) a small picture.
const star = (() => { let d = ''; for (let k = 0; k < 10; k++) { const r = k % 2 ? 19 : 47, a = -Math.PI / 2 + k * Math.PI / 5; d += (k ? 'L' : 'M') + (50 + r * Math.cos(a)).toFixed(1) + ' ' + (53 + r * Math.sin(a)).toFixed(1) + ' '; } return d + 'Z'; })();
export const SYMBOLS = {
  heart: { name: 'Heart', d: 'M50 90 C22 68 4 50 4 30 C4 15 16 6 28 6 C38 6 46 12 50 21 C54 12 62 6 72 6 C84 6 96 15 96 30 C96 50 78 68 50 90 Z' },
  bolt: { name: 'Lightning', d: 'M60 2 L16 56 L43 56 L32 98 L84 38 L56 38 L72 2 Z' },
  skull: { name: 'Skull', d: 'M50 4 C25 4 10 21 10 43 C10 57 16 66 25 71 L25 84 C25 90 29 95 35 95 L65 95 C71 95 75 90 75 84 L75 71 C84 66 90 57 90 43 C90 21 75 4 50 4 Z '
    + 'M23 46 C23 38 29 34 36 34 C43 34 46 40 46 46 C46 53 41 58 35 58 C28 58 23 53 23 46 Z M54 46 C54 40 57 34 64 34 C71 34 77 38 77 46 C77 53 72 58 65 58 C59 58 54 53 54 46 Z '
    + 'M50 60 L44 72 L56 72 Z M38 83 L41 83 L41 95 L38 95 Z M48.5 83 L51.5 83 L51.5 95 L48.5 95 Z M59 83 L62 83 L62 95 L59 95 Z' },
  flames: { name: 'Flames', d: 'M50 98 C25 98 10 82 12 62 C13 49 21 40 25 27 C30 40 34 45 39 47 C36 32 42 16 55 2 C57 20 65 30 71 40 C73 34 73 28 71 21 C84 34 91 50 89 66 C87 85 73 98 50 98 Z '
    + 'M50 91 C38 91 30 83 32 71 C33 63 38 57 42 49 C44 59 48 63 53 65 C53 57 57 49 61 43 C67 53 71 62 69 74 C67 85 61 91 50 91 Z' },
  star: { name: 'Star', d: star },
  moon: { name: 'Crescent', d: 'M51.7 6.2 A44 44 0 1 0 89 65.9 A36 36 0 1 1 51.7 6.2 Z' },
  // v8.3 (issue #4)
  diamond: { name: 'Diamond', d: 'M50 4 L84 50 L50 96 L16 50 Z' },
  tear: { name: 'Teardrop', d: 'M50 4 C58 16 82 44 82 64 C82 82 68 96 50 96 C32 96 18 82 18 64 C18 44 42 16 50 4 Z' },
  orcskull: { name: 'Orc skull', d: 'M50 6 C28 6 14 20 13 38 L8 44 L13 50 C14 60 18 66 24 70 L22 88 L30 94 L70 94 L78 88 L76 70 C82 66 86 60 87 50 L92 44 L87 38 C86 20 72 6 50 6 Z '
    + 'M24 40 L45 47 L43 58 L28 56 Z M76 40 L55 47 L57 58 L72 56 Z M50 60 L45 71 L55 71 Z M36 81 L39.5 81 L39.5 94 L36 94 Z M48.25 81 L51.75 81 L51.75 94 L48.25 94 Z M60.5 81 L64 81 L64 94 L60.5 94 Z '
    + 'M21 87 C14 83 9 74 11 60 C15 69 18 73 21.3 75 Z M79 87 C86 83 91 74 89 60 C85 69 82 73 78.7 75 Z' },
  leaf: { name: 'Elf leaf', d: 'M50 4 C76 24 86 54 50 96 C14 54 24 24 50 4 Z M48.8 22 L51.2 22 L51.6 84 L48.4 84 Z' },
  elfrune: { name: 'Elf rune', sw: 8, d: 'M50 94 L50 8 M50 42 L26 16 M50 42 L74 16 M50 68 L31 52 M50 68 L69 52' },
  elfstar: { name: 'Elf star', d: (() => { let d = ''; for (let k = 0; k < 16; k++) { const r = k % 2 ? 13 : 47, a = -Math.PI / 2 + k * Math.PI / 8; d += (k ? 'L' : 'M') + (50 + r * Math.cos(a)).toFixed(1) + ' ' + (50 + r * Math.sin(a)).toFixed(1) + ' '; } return d + 'Z M50 41 A9 9 0 1 0 50.01 41 Z'; })() },
  // numbers (or a few letters) in three styles: the transfer's own text (t.text)
  numblock: { name: 'Number', text: 'bold 100px Arial, Helvetica, sans-serif' },
  numserif: { name: 'Number (serif)', text: 'bold 100px Georgia, "Times New Roman", serif' },
  omega: { name: 'Omega', text: 'bold 100px Georgia, "Times New Roman", serif', fixed: 'Ω' }, // (the plain letter)
  numstencil: { name: 'Number (stencil)', text: 'bold 100px Impact, "Arial Black", sans-serif', stencil: true },
  // v6.4: along a part's edge (js/edgefx.js draws it; the path is only its button's picture)
  edgeflames: { name: 'Edge flames', edge: true, d: 'M4 96 L4 80 C10 70 12 52 8 30 C20 44 26 60 24 78 C30 66 34 44 30 12 C46 32 50 58 46 78 C54 64 60 46 58 22 C72 40 76 60 70 80 C78 70 84 56 86 40 C94 56 96 72 96 80 L96 96 Z' },
};
const S = 192, cache = {};
// draws symbol key (with text, for a number) in white into a 100×100 box on g
function drawSym(g, key, text) {
  const v = SYMBOLS[key];
  if (v.text) {
    const t = v.fixed || String(text ?? '1').slice(0, 4) || '1';
    g.font = v.text; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const m = g.measureText(t), tw = m.width || 1, asc = m.actualBoundingBoxAscent || 72, dsc = m.actualBoundingBoxDescent || 0, th = asc + dsc;
    const k = Math.min(92 / tw, 92 / th);
    g.save(); g.translate(50, 50 + (asc - dsc) * k / 2); g.scale(k, k); g.fillText(t, 0, 0); g.restore();
    if (v.stencil) { g.save(); g.globalCompositeOperation = 'destination-out'; g.fillRect(0, 48.5, 100, 3); g.restore(); } // (a stencil's bridge)
    return;
  }
  const p = new Path2D(v.d);
  if (v.sw) { g.lineWidth = v.sw; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle; g.stroke(p); } else g.fill(p, 'evenodd');
}
export function symbolMask(key, text) {
  const ck = SYMBOLS[key]?.text ? key + '|' + (text ?? '1') : key;
  if (cache[ck]) return cache[ck];
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); g.scale(S / 100, S / 100); g.fillStyle = '#fff'; drawSym(g, key, text);
  const d = g.getImageData(0, 0, S, S).data, m = new Float32Array(S * S);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255;
  return (cache[ck] = { mask: m, S });
}
const thumbs = {};
export function symbolThumb(key, text) {
  const ck = SYMBOLS[key]?.text ? key + '|' + (text ?? '12') : key;
  if (thumbs[ck]) return thumbs[ck];
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const g = c.getContext('2d'); g.scale(0.48, 0.48); g.fillStyle = '#e8e9ec'; drawSym(g, key, text ?? '12');
  return (thumbs[ck] = c.toDataURL());
}
