import re, json, sys
from PIL import Image, ImageDraw
import numpy as np
W = [(float(a), float(b), float(c), float(d), t) for a, b, c, d, t in re.findall(r'xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<', open(sys.argv[1]).read())]
W = [w for w in W if w[1] > 90 and w[1] < 790]
n = len(W); par = list(range(n))
def f(i):
  while par[i] != i: par[i] = par[par[i]]; i = par[i]
  return i
cen = [((a + c) / 2, (b + d) / 2) for a, b, c, d, t in W]
for i in range(n):
  for j in range(i + 1, n):
    if abs(cen[i][0] - cen[j][0]) < 24 and abs(cen[i][1] - cen[j][1]) < 13: par[f(i)] = f(j)
G = {}
for i in range(n): G.setdefault(f(i), []).append(i)
im = Image.open(sys.argv[2]).convert('RGB'); A = np.asarray(im).astype(int); k = im.size[0] / 1190.55
dr = ImageDraw.Draw(im); out = []
for g in G.values():
  g.sort(key=lambda i: (round(W[i][1]), W[i][0]))
  name = ' '.join(W[i][4] for i in g)
  x0 = min(W[i][0] for i in g); x1 = max(W[i][2] for i in g); y0 = min(W[i][1] for i in g); y1 = max(W[i][3] for i in g)
  cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
  px = []
  for dy in (-25, 25):
    X, Y = int((cx) * k), int((cy + dy) * k); R = int(3 * k)
    px.append(A[Y-R:Y+R+1, X-R:X+R+1].reshape(-1, 3)); dr.rectangle([X-R, Y-R, X+R, Y+R], outline=(255, 0, 255), width=2)
  top, bot = [np.median(p, axis=0) for p in px]
  c = np.median(np.concatenate(px), axis=0)
  out.append({'name': name, 'hex': '#%02x%02x%02x' % tuple(int(v) for v in c), 'top': '#%02x%02x%02x' % tuple(int(v) for v in top), 'bot': '#%02x%02x%02x' % tuple(int(v) for v in bot), 'x': round(cx), 'y': round(cy)})
out.sort(key=lambda o: (round(o['y'] / 26), o['x']))
json.dump(out, open(sys.argv[3], 'w'), indent=0); im.save(sys.argv[4])
print(len(out))
for o in out: print(o['name'], o['hex'], o['top'], o['bot'], o['y'])
