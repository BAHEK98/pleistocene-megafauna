"""Готовит окружения сцены из панорам Poly Haven (CC0): фон, свет неба, солнце и цвет земли.
python tools/env.py <папка с e1/*.exr, s8/*.png, g/*.jpg> — пишет img/env/* и data/env.js"""
import sys, os, json, numpy as np, cv2, OpenEXR
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
SRC, OUT = sys.argv[1], os.path.join(os.path.dirname(__file__), '..')
# исходник, азимут солнца в сцене (рад), во сколько поднять солнце (град), фактура земли, экспозиция снимка,
# сила солнца относительно неба, общая освещённость, ретушь столбов и проводов
# (в пикселях панорамы 8K: L — убрать тонкие тёмные линии, F — залить небом, C — скопировать соседний участок со сдвигом)
ENV = {
  'snow': ('passendorf_snow', 1.3, 30, 'snow', .544, 2.4, 4.4, [('C',1996,2015,2024,2112,30),('C',1641,1659,2034,2107,-28),('C',2620,2652,2005,2116,-38),('C',4650,4674,2000,2080,30),('C',4944,4966,2010,2075,28)]),
  'meadow': ('autumn_meadow', 1.3, 34, 'grass', .696, 2.6, 4.6, [('L',1080,2590,120,1735,25),('L',1540,1600,1700,1762,15),('L',4300,5620,200,1580,25),('L',4600,5320,1560,1700,25),('F',1178,1258,1745,1875),('F',1306,1390,1745,1866,1),('F',1244,1280,1880,1955,1),('F',1196,1236,1870,1925),('C',1196,1236,1915,2000,-42),('C',1330,1364,1872,1980,46),('F',4925,5052,1590,1785,2),('C',4954,5008,1792,2045,-60),('F',5162,5306,1585,1800),('F',5190,5312,1790,2014,2),('C',5190,5312,2010,2060,-125)]),
  'steppe': ('qwantani_late_afternoon', 1.3, 32, 'grass', 1., 2.6, 4.6, []),
  'pampa': ('scythian_tombs_2', 1.3, 30, 'grass', .722, 1.8, 4.6, [('C',x-13,x+13,1910,2084,28) for x in (1136,1726,1932,7104,7888)]),
  'desert': ('syferfontein_18d_clear', 1.3, 32, 'dirt', 2.642, 2.6, 4.6, []),
  'savanna': ('mpumalanga_veld', 1.0, 30, 'grass', 3.753, 2.6, 4.6, []),
  'sunset': ('plains_sunset', 1.2, 13, 'grass', .587, 1.5, 2.6, [('L',6912,6952,1790,1850,15)]),
}
TOP, BOT = 50, -28
def exr(p):
    c = OpenEXR.File(p).channels(); return np.nan_to_num((c['RGB'].pixels if 'RGB' in c else c['RGBA'].pixels[..., :3]).astype(np.float64))
def roll(a, du): return np.roll(a, int(round(du * a.shape[1])), 1)
res = {}
def make(k):
    n, phi, el, tex, K, ratio, Et, boxes = ENV[k]
    E = exr(f'{SRC}/e1/{n}.exr') * K; H, W, _ = E.shape; Y = E.max(-1)
    th = (np.arange(H) + .5) / H * np.pi; lat = np.pi / 2 - th; lon = (np.arange(W) + .5) / W * 2 * np.pi; dw = (2 * np.pi / W) * (np.pi / H) * np.sin(th)[:, None]
    i, j = np.unravel_index(cv2.GaussianBlur(Y, (0, 0), 2).argmax(), Y.shape); su = (j + .5) / W
    # солнечный диск вырезаем из карты неба: им будет направленный свет с тенями
    v = np.stack([np.cos(lat)[:, None] * np.cos(lon), np.repeat(np.sin(lat)[:, None], W, 1), np.cos(lat)[:, None] * np.sin(lon)], -1); s = v[i, j]; ang = np.degrees(np.arccos(np.clip(v @ s, -1, 1)))
    ring = np.median(E[(ang > 7) & (ang < 10)], 0); disc = ang < 7; sun = (np.maximum(E - ring, 0) * dw[..., None])[disc].sum(0); E[disc] = np.minimum(E[disc], ring)
    du = .75 - phi / (2 * np.pi) - su; E = roll(E, du); r = np.radians(el); sd = np.array([np.sin(phi) * np.cos(r), np.sin(r), np.cos(phi) * np.cos(r)])
    sh = [(E * dw[..., None]).sum((0, 1)) / 4] + [(E * (v[..., c] * dw)[..., None]).sum((0, 1)) / 2 for c in range(3)]      # освещённость/π ≈ a + b·n
    LUM = np.array([.2126, .7152, .0722]); G = E[int(H * .56):int(H * .72)].mean((0, 1)); a0 = np.pi * (sh[0] + sh[2]) @ LUM; k0 = Et / (1 + ratio * sd[1]) / a0      # выравниваем экспозицию: серый зверь одинаково освещён в любом пейзаже
    E = E * k0; sh = [x * k0 for x in sh]; c = sun / (sun @ LUM); c = np.maximum(c * .62 + .38, .25); sun = c / (c @ LUM) * ratio * a0 * k0
    g = slice(int(H * .56), int(H * .72)); amb = np.pi * (sh[0] + sh[2]); alb = np.pi * G / (sun * sd[1] + amb)
    env = cv2.resize(E, (128, 64), interpolation=cv2.INTER_AREA); np.dstack([env, np.ones((64, 128))])[::-1].astype('<f2').tofile(f'{OUT}/img/env/{k}.bin')
    im = np.asarray(Image.open(f'{SRC}/s8/{n}.png').convert('RGB')).copy()
    for op, x0, x1, y0, y1, *q in boxes:
        p = im[y0 - 20:y1 + 20, x0 - 20:x1 + 20].copy(); mk = np.zeros(p.shape[:2], np.uint8)
        if op == 'L': l = p.min(-1); mk = cv2.dilate((cv2.morphologyEx(l, cv2.MORPH_CLOSE, np.ones((1, q[0]), np.uint8)).astype(int) - l > 4).astype(np.uint8), np.ones((3, 7), np.uint8)); mk[cv2.blur((l < cv2.dilate(l, np.ones((1, 301), np.uint8)).astype(int) - 55).astype(np.float32), (61, 61)) > .22] = 0; mk[:20] = mk[-20:] = 0; mk[:, :20] = mk[:, -20:] = 0
        else: mk[20:-20, 20:-20] = 1
        if op == 'C': r = im[y0 - 20:y1 + 20, x0 - 20 + q[0]:x1 + 20 + q[0]]; f = cv2.GaussianBlur(cv2.dilate(mk, np.ones((5, 5), np.uint8)).astype(np.float32), (0, 0), 2)[..., None]; p = (p * (1 - f) + r * f).astype(np.uint8)
        elif op == 'F':                                              # гладкое небо: тянем края сверху и с боков, шум снимка не нужен
            h, w = p.shape[:2]; t = np.linspace(0, 1, w)[None, :, None]; L = cv2.blur(p[:, :12].astype(np.float32), (1, 9)).mean(1, keepdims=True); R = cv2.blur(p[:, -12:].astype(np.float32), (1, 9)).mean(1, keepdims=True); L, R = {1: (L, L), 2: (R, R)}.get(q[0] if q else 0, (L, R)); r = L * (1 - t) + R * t; f = cv2.GaussianBlur(mk.astype(np.float32), (0, 0), 4)[..., None]; f = np.maximum(f, mk[..., None]); p = (p * (1 - f) + r * f).astype(np.uint8)
        else: p = cv2.inpaint(p, mk, 4, cv2.INPAINT_TELEA)
        im[y0 - 20:y1 + 20, x0 - 20:x1 + 20] = p
    im = roll(im, du); h8 = im.shape[0]; b = im[int((90 - TOP) / 180 * h8):int((90 - BOT) / 180 * h8)]
    hz = b[:4].mean((0, 1)); t = np.clip(1 - np.arange(b.shape[0]) / (b.shape[0] * .3), 0, 1)[:, None, None] ** 1.5; b = (b * (1 - t) + hz * t).astype(np.uint8)
    for w, suf, q in ((6144, '', 74), (4096, '-m', 68)):
        Image.fromarray(b).resize((w, round(w * b.shape[0] / b.shape[1])), Image.LANCZOS).save(f'{OUT}/img/env/{k}{suf}.webp', quality=q, method=6)
    if '--hi' in sys.argv: Image.fromarray(b).save(f'{SRC}/hi_{k}.png')
    hv = b[int(b.shape[0] * .6)].mean(0)
    rd = lambda a: [round(float(x), 4) for x in a]
    r = dict(sun=rd(sun / np.pi), dir=rd(sd), sh=[rd(x) for x in sh], ground=rd(np.clip(alb, 0, .95)), tex=tex)
    print(k, 'солнце', rd(sun), 'небо', rd(amb), 'земля', rd(alb), [os.path.getsize(f'{OUT}/img/env/{k}{s}.webp') // 1024 for s in ('', '-m')], flush=True); return k, r
from multiprocessing import Pool
with Pool(4) as pool: res = dict(pool.map(make, ENV, chunksize=1))
for name, f in (('snow', 'snow_02'), ('grass', 'withered_grass'), ('dirt', 'dry_ground_rocks')):
    a = np.asarray(Image.open(f'{SRC}/g/{f}.jpg').convert('RGB')).astype(np.float32) / 255; a = np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); m = a.mean((0, 1)); a = a / m
    if name == 'snow': a = 1 + (np.maximum(a, .8) - 1) * .8
    a = np.clip(a / 2.2, 0, 1); a = np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055); Image.fromarray((a * 255).astype(np.uint8)).save(f'{OUT}/img/env/g-{name}.webp', quality=70, method=6)
open(f'{OUT}/data/env.js', 'w').write('// Свет и земля, измеренные по панорамам Poly Haven (CC0). Создано tools/env.py\nexport const ENV = ' + json.dumps(res, separators=(',', ':')) + f';\nexport const BAND = [{TOP}, {BOT}];\n')
