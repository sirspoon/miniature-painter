# the three colours from each painted head: shade = its darker tones, base = around the 60th percentile (where the
# renderer puts the base), highlight = its light tones. argv: shade band, base band, hi band as a-b percent
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
H = json.load(open('heads.json')); ref = np.asarray(Image.open('m_04.png')) > 0
bands = [tuple(float(x) / 100 for x in b.split('-')) for b in sys.argv[1:4]] if len(sys.argv) > 3 else [(0.05, 0.2), (0.5, 0.7), (0.9, 0.98)]
def lab(rgb):
  c = rgb / 255.0; c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
  M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
  xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
  f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
  return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)
def tohex(L):
  fy = (L[0] + 16) / 116; fx = fy + L[1] / 500; fz = fy - L[2] / 200
  t = lambda v: v ** 3 if v ** 3 > 0.008856 else (v - 16 / 116) / 7.787
  xyz = np.array([t(fx) * 0.95047, t(fy), t(fz) * 1.08883])
  M = np.array([[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.2040, 1.0570]])
  c = np.clip(M @ xyz, 0, 1); c = np.where(c <= 0.0031308, 12.92 * c, 1.055 * c ** (1 / 2.4) - 0.055)
  return '#%02x%02x%02x' % tuple(int(round(v * 255)) for v in c)
paints = json.load(open('sp.json'))
out = []
for o, p in zip(H, paints):
  assert o['name'] == p['name'], (o['name'], p['name'])
  i = o['i']; P = np.asarray(Image.open(f'h_{i:02d}.png').convert('RGB')).astype(float)
  m = np.asarray(Image.open(f'm_{i:02d}.png')) > 0
  if not (0.85 < m.sum() / ref.sum() < 1.15): m = np.pad(ref, ((0, 0), (0, max(0, m.shape[1] - ref.shape[1]))))[:m.shape[0], :m.shape[1]]
  px = lab(P[nd.binary_erosion(m, iterations=3)]); o2 = np.argsort(px[:, 0]); n = len(o2)
  med = lambda a, b: np.median(px[o2[int(n * a):int(n * b)]], axis=0)
  s, b_, h = [tohex(med(*bb)) for bb in bands]
  out.append({'name': p['name'], 'hex': b_, 'shadeHex': s, 'hiHex': h})
json.dump(out, open(sys.argv[4] if len(sys.argv) > 4 else 'sp_heads.json', 'w'))
print(out[0], out[86])
