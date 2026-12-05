import json
fan = json.load(open('fan.json')); sp = json.load(open('sp.json')); SH = {o['name']: o for o in json.load(open('sp_heads.json'))}
def lum(h): r, g, b = (int(h[i:i+2], 16) for i in (1, 3, 5)); return 0.2126*r + 0.7152*g + 0.0722*b
SKIP = {'Warpaints Stabilizer', 'Warpaints Retarder', 'Gloss Varnish', 'Matt Varnish', 'Brush-On Primer', 'Wash Medium'}
groups = {'Warpaints Fanatic': [], 'Fanatic Metallics': [], 'Fanatic Washes': [], 'Fanatic Effects': []}
for o in fan:
  n = o['name'].replace('’', "'")
  if n in SKIP: continue
  g = 'Fanatic Effects' if o['y'] == 591 else 'Fanatic Metallics' if o['y'] == 643 else 'Fanatic Washes' if o['y'] == 695 else 'Warpaints Fanatic'
  groups[g].append((n, o['hex']))
METAL_SP = {'Glittering Loot', 'Hoplite Gold', 'Golden Armour', 'Hoard Bronze', 'Brazen Copper', 'Talos Bronze', 'Enchanted Steel', 'Broadsword Silver', 'Polished Silver', 'Aztec Gold'}
spd = []
for o in sp:
  q = SH[o['name']]  # (v7.9: from the painted head, not the cube)
  spd.append((o['name'], q['hex'], q['shadeHex'], q['hiHex'], o['name'] in METAL_SP))
L = ["// The Army Painter paint ranges (v7.8), colours sampled from the company's own posters (thearmypainter.com,",
     "// Downloads): Warpaints Fanatic, its metallics, washes and effects, and Speedpaint 2.0. Speedpaints are contrast",
     "// paints: each has three colours, measured on the poster's photo of a head painted with it (v7.9; the swatch cubes'",
     "// colours didn't match the painted heads): base = its tones around the 60th percentile of lightness, shade = the",
     "// 5-20th, highlight = the 90-98th. Screen colours are approximations of real paint.",
     "// Product names are trademarks of their owner. Not for a commercial release as is (see NOTES.md).",
     "const R = (range, list, metal) => list.map(([name, hex]) => ({ name, hex, metal: !!metal, range, builtin: true }));",
     "export const BRAND_PAINTS = ["]
for g, lst in groups.items():
  L.append(f"  ...R({json.dumps(g)}, [")
  for i in range(0, len(lst), 4): L.append('    ' + ' '.join(f"[{json.dumps(n)}, '{h}']," for n, h in lst[i:i+4]))
  L.append(f"  ]{', 1' if g == 'Fanatic Metallics' else ''}),")
L.append("  // Speedpaint 2.0: [name, base, shade, highlight, metallic]")
L.append("  ...[")
for i in range(0, len(spd), 2):
  L.append('    ' + ' '.join(f"[{json.dumps(n)}, '{b}', '{s}', '{h}'{', 1' if m else ''}]," for n, b, s, h, m in spd[i:i+2]))
L.append("  ].map(([name, hex, shadeHex, hiHex, metal]) => ({ name, hex, shadeHex, hiHex, metal: !!metal, range: 'Speedpaint 2.0', contrast: true, builtin: true })),")
L.append("];")
open('paints-tap.js', 'w').write('\n'.join(L) + '\n')
print({g: len(v) for g, v in groups.items()}, len(spd))
