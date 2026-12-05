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
  // v6.4: along a part's edge (js/edgefx.js draws it; the path is only its button's picture)
  edgeflames: { name: 'Edge flames', edge: true, d: 'M4 96 L4 80 C10 70 12 52 8 30 C20 44 26 60 24 78 C30 66 34 44 30 12 C46 32 50 58 46 78 C54 64 60 46 58 22 C72 40 76 60 70 80 C78 70 84 56 86 40 C94 56 96 72 96 80 L96 96 Z' },
};
const S = 192, cache = {};
export function symbolMask(key) {
  if (cache[key]) return cache[key];
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); g.scale(S / 100, S / 100); g.fillStyle = '#fff'; g.fill(new Path2D(SYMBOLS[key].d), 'evenodd');
  const d = g.getImageData(0, 0, S, S).data, m = new Float32Array(S * S);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255;
  return (cache[key] = { mask: m, S });
}
const thumbs = {};
export function symbolThumb(key) {
  if (thumbs[key]) return thumbs[key];
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const g = c.getContext('2d'); g.scale(0.48, 0.48); g.fillStyle = '#e8e9ec'; g.fill(new Path2D(SYMBOLS[key].d), 'evenodd');
  return (thumbs[key] = c.toDataURL());
}
