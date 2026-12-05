import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
from labmod import lab
H = json.load(open('heads.json')); ref = np.asarray(Image.open('m_04.png')) > 0; refE = nd.binary_erosion(ref, iterations=3)
METAL = {'Glittering Loot', 'Hoplite Gold', 'Golden Armour', 'Hoard Bronze', 'Brazen Copper', 'Talos Bronze', 'Enchanted Steel', 'Broadsword Silver', 'Polished Silver', 'Aztec Gold'}
def stats(rgb, m):
  L = lab(rgb)[..., 0]; B = nd.gaussian_filter(L, 2.5); hp = (L - B)[m]; l = L[m]
  Lab = lab(rgb)[m]; top = Lab[l > np.percentile(l, 90)]
  return [np.percentile(hp, 95) - np.percentile(hp, 5), np.percentile(l, 95) - np.percentile(l, 5), np.hypot(top[:, 1], top[:, 2]).mean()]
tags = sys.argv[1].split(',')
res = {}
for o in H:
  i = o['i']; P = np.asarray(Image.open(f'h_{i:02d}.png').convert('RGB')).astype(float); m = np.asarray(Image.open(f'm_{i:02d}.png')) > 0
  if not (0.85 < m.sum() / ref.sum() < 1.15): m = np.pad(ref, ((0, 0), (0, max(0, m.shape[1] - ref.shape[1]))))[:m.shape[0], :m.shape[1]]
  r = {'poster': stats(P, nd.binary_erosion(m, iterations=3))}
  for t in tags: r[t] = stats(np.asarray(Image.open(f'r{t}_{i:02d}.png').convert('RGB')).astype(float), refE)
  res[o['name']] = r
for grp, sel in (('metallic', lambda n: n in METAL), ('other', lambda n: n not in METAL)):
  for k in ['poster'] + tags:
    a = np.array([res[n][k] for n in res if sel(n)])
    print(f'{grp:9s} {k:7s} local contrast {a[:,0].mean():5.1f}  spread {a[:,1].mean():5.1f}  light chroma {a[:,2].mean():5.1f}')
if len(sys.argv) > 2:
  for n in METAL: print(n, [round(x, 1) for x in res[n]['poster']], [round(x, 1) for x in res[n][tags[0]]])
