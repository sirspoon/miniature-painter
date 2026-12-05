# crop each Speedpaint's painted head from the poster, with a mask of the head
import json, sys
from PIL import Image
import numpy as np
from scipy import ndimage as nd
import os
HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
im = Image.open(sys.argv[1] if len(sys.argv) > 1 else 'spimg-000.jpg').convert('RGB'); A = np.asarray(im).astype(int); s = im.size[0] / 1414
names = [r.split('|') for r in open(HERE + 'speedpaint.py').read().split('names = """')[1].split('"""')[0].split('\n')]
ys = [322, 555, 788, 1021, 1255, 1488, 1720, 1953]
out = []
for ri, row in enumerate(names):
  for ci, n in enumerate(row):
    if n == '-': continue
    cx, cy = 97 + (1316 - 97) / 11 * ci, ys[ri]
    x0, y0, x1, y1 = [int(round(v * s)) for v in (cx - 44, cy - 182, cx + 44, cy - 27)]
    C = A[y0:y1, x0:x1]
    border = np.concatenate([C[:, :6].reshape(-1, 3), C[:, -6:].reshape(-1, 3), C[:8].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    d = np.sqrt(((C - bg) ** 2).sum(axis=2))
    sd = np.sqrt(((border - bg) ** 2).sum(axis=1)); thr = max(28, np.percentile(sd, 99) * 1.3)
    m = d > thr
    m = nd.binary_opening(m, iterations=1)
    lab, k = nd.label(m)
    if k: sizes = nd.sum(m, lab, range(1, k + 1)); m = lab == (1 + int(np.argmax(sizes)))
    m = nd.binary_fill_holes(nd.binary_closing(m, iterations=3))
    Image.fromarray(C.astype(np.uint8)).save(f'h_{len(out):02d}.png')
    Image.fromarray((m * 255).astype(np.uint8)).save(f'm_{len(out):02d}.png')
    out.append({'name': n, 'i': len(out), 'area': int(m.sum()), 'thr': round(float(thr), 1)})
json.dump(out, open('heads.json', 'w'), indent=0)
a = [o['area'] for o in out]; print(len(out), min(a), int(np.median(a)), max(a))
print([ (o['name'], o['area']) for o in out if o['area'] < np.median(a) * 0.85 or o['area'] > np.median(a) * 1.15])
