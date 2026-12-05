import json, sys
from PIL import Image, ImageDraw
import numpy as np
im = Image.open(sys.argv[1]).convert('RGB'); A = np.asarray(im).astype(int)
s = im.size[0] / 1414
names = """Grim Black|Occultist Cloak|Gravelord Grey|Holy White|Blinding Light|Cloudburst Blue|Runic Grey|Ashen Stone|Battleship Grey|Dusk Red|Satchel Brown|Dark Wood
Burnished Red|Ruddy Fur|Hardened Leather|Noble Skin|Goddess Glow|Warrior Skin|Murder Scene|Slaughter Red|Blood Red|Poppy Red|Bright Red|Carmine Dragon
Maize Yellow|Ancient Honey|Zealot Yellow|Sand Golem|Nuclear Sunrise|Fire Giant Orange|Fire Drake|Aged Hide|Peachy Flesh|Crusader Skin|Bony Matter|Pallid Bone
Burnt Moss|Gunner Camo|Absolution Green|Orc Skin|Mummified Grime|Camo Cloak|Shamrock Green|Ghoul Green|Forest Sprite|Brownish Decay|Desolate Brown|Algae Green
Ghillie Dew|Charming Chartreuse|Malignant Green|Maggot Skin|Rigor Mortis|Ochre Clay|Tyrian Navy|Beowulf Blue|Highlord Blue|Plasmatic Bolt|Thunderbird Blue|Lizardfolk Cyan
Raging Sea|Caribbean Ocean|Magic Blue|Tidal Wave|Royal Robes|Periwinkle Purple|Purple Swarm|Hive Dweller Purple|Moody Mauve|Moonlake Coral|Purple Alchemy|Familiar Pink
Howling Sand|Pastel Yellow|Pastel Salmon|Princess Pink|Pastel Lavender|Pastel Indigo|Pastel Seafoam|Glittering Loot|Hoplite Gold|Golden Armour|Hoard Bronze|Brazen Copper
-|-|-|-|-|-|-|Talos Bronze|Enchanted Steel|Broadsword Silver|Polished Silver|Aztec Gold""".split('\n')
ys = [322, 555, 788, 1021, 1255, 1488, 1720, 1953]
out = []; dr = ImageDraw.Draw(im)
def P(x, y): return int(round(x * s)), int(round(y * s))
def patch(x, y, r=2):
  X, Y = P(x, y); R = int(r * s); a = A[Y-R:Y+R+1, X-R:X+R+1].reshape(-1, 3)
  return np.median(a, axis=0)
for ri, row in enumerate(names):
  for ci, n in enumerate(row.split('|')):
    if n == '-': continue
    cx0, cy0 = 97 + (1316 - 97) / 11 * ci, ys[ri]
    # refine: find the cube's dark outline extent in a window
    X0, Y0 = P(cx0 - 34, cy0 - 28); X1, Y1 = P(cx0 + 34, cy0 + 32)
    win = A[Y0:Y1, X0:X1]; bg = np.median(np.concatenate([win[:, :3].reshape(-1, 3), win[:, -3:].reshape(-1, 3)]), axis=0)
    m = np.abs(win - bg).sum(axis=2) > 60
    cols = np.where(m.mean(axis=0) > 0.35)[0]; rows = np.where(m.mean(axis=1) > 0.30)[0]
    cx, cy, hw, k = cx0, cy0, 23, 1.0
    pts = {'top': (cx, cy - 14), 'left': (cx - 15.5, cy + 3), 'right': (cx + 15.5, cy + 3)}
    cs = {f: patch(*p) for f, p in pts.items()}
    for f, p in pts.items():
      X, Y = P(*p); dr.rectangle([X-5, Y-5, X+5, Y+5], outline=(255, 0, 255), width=2)
    hexs = {f: '#%02x%02x%02x' % tuple(int(v) for v in c) for f, c in cs.items()}
    out.append({'name': n, **hexs, 'w': round(hw * 2, 1)})
json.dump(out, open(sys.argv[2], 'w'), indent=0)
im.save(sys.argv[3], quality=85)
print(len(out)); print(sorted(o['w'] for o in out)[:3], sorted(o['w'] for o in out)[-3:])
