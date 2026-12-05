import json, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as nd
H = json.load(open('heads.json')); tags = sys.argv[1].split(',') if len(sys.argv) > 1 else ['3', '1']
def lab(rgb):
  c = rgb / 255.0; c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
  M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
  xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
  f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
  return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)
ref = np.asarray(Image.open('m_04.png')) > 0
refE = nd.binary_erosion(ref, iterations=3)
def thirds(px):  # median Lab of the darkest, middle and lightest third of a head's pixels
  o = np.argsort(px[:, 0]); n = len(o)
  return [np.median(px[o[int(n * a):int(n * b)]], axis=0) for a, b in ((0.03, 0.33), (0.33, 0.67), (0.67, 0.97))]
rows = []
for o in H:
  i = o['i']; P = np.asarray(Image.open(f'h_{i:02d}.png').convert('RGB')).astype(float)
  m = np.asarray(Image.open(f'm_{i:02d}.png')) > 0
  if not (0.85 < m.sum() / ref.sum() < 1.15): m = ref[:m.shape[0], :m.shape[1]] if m.shape[1] <= ref.shape[1] else np.pad(ref, ((0, 0), (0, 1)))
  mE = nd.binary_erosion(m, iterations=3)
  tp = thirds(lab(P[mE]))
  r = {'name': o['name'], 'poster': tp}
  for t in tags:
    R = np.asarray(Image.open(f'r{t}_{i:02d}.png').convert('RGB')).astype(float)
    tr = thirds(lab(R[refE]))
    r[t] = tr; r['dE' + t] = [float(np.linalg.norm(a - b)) for a, b in zip(tp, tr)]
  rows.append(r)
for t in tags:
  d = np.array([r['dE' + t] for r in rows])
  print(f'mode {t}: mean dE dark/mid/light', d.mean(axis=0).round(1), 'overall', d.mean().round(1), ' L diff (ours-poster) dark/mid/light', np.mean([[x[k][0] - r["poster"][k][0] for k in range(3)] for r in rows for x in [r[t]]], axis=0).round(1))
t0 = tags[0]
worst = sorted(rows, key=lambda r: -np.mean(r['dE' + t0]))[:12]
print('worst (' + t0 + '):', ', '.join(f"{r['name']} {np.mean(r['dE' + t0]):.0f}" for r in worst))
json.dump([{k: (np.asarray(v).round(1).tolist() if k != 'name' else v) for k, v in r.items()} for r in rows], open('cmp.json', 'w'))
# sheet: per paint poster | each mode
cw, ch = 110, 194; per = 1 + len(tags); cols = 6
sheet = Image.new('RGB', (cols * per * cw + cols * 8, ((len(H) + cols - 1) // cols) * (ch + 16)), (40, 40, 40)); dr = ImageDraw.Draw(sheet)
for k, o in enumerate(H):
  i = o['i']; X = (k % cols) * (per * cw + 8); Y = (k // cols) * (ch + 16)
  ims = [Image.open(f'h_{i:02d}.png').convert('RGB')] + [Image.open(f'r{t}_{i:02d}.png').convert('RGB') for t in tags]
  for j, im in enumerate(ims): sheet.paste(im.resize((cw, ch)), (X + j * cw, Y))
  dr.text((X + 2, Y + ch + 2), o['name'] + '  ' + ' '.join(f"{np.mean(rows[k]['dE' + t]):.0f}" for t in tags), fill=(230, 230, 230))
sheet.save('sheet_' + '_'.join(tags) + '.jpg', quality=88)
