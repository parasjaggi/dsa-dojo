# Leaf, needle and bark textures for the Blender trees (made with numpy and PIL, every map tiles or sits in an atlas):
#   leaves_broad.png  - a 2x2 atlas of leaf clusters with alpha: each leaf a pointed oval with a midrib and veins,
#                       shades varied leaf to leaf, darker toward the cluster's centre
#   leaves_pine.png   - a 2x2 atlas of needle sprays with alpha
#   bark_{albedo,normal,orm}{,_1k}.jpg - furrowed bark: long vertical ridges broken into plates, with moss in the cracks
# Usage: python3 foliage_textures.py tex_dir
import sys, os, math, random, numpy as np
from PIL import Image, ImageDraw, ImageFilter
out = sys.argv[1]; os.makedirs(out, exist_ok=True); R = random.Random(4)
def leaf_atlas(N=1024):
    im = Image.new('RGBA', (N, N), (0, 0, 0, 0)); h = N // 2
    for cell in range(4):
        ox, oy = (cell % 2) * h, (cell // 2) * h; d = ImageDraw.Draw(im)
        for k in range(120):
            cx, cy = ox + h / 2 + R.gauss(0, h * 0.17), oy + h / 2 + R.gauss(0, h * 0.17)
            if not (ox + 30 < cx < ox + h - 30 and oy + 30 < cy < oy + h - 30): continue
            ang = R.uniform(0, math.tau); L = R.uniform(40, 70); W = L * R.uniform(0.38, 0.5)
            dist = math.hypot(cx - ox - h / 2, cy - oy - h / 2) / (h / 2)
            g = R.uniform(0.75, 1.15) * (0.7 + 0.3 * dist)
            col = (int(60 * g + R.uniform(-8, 8)), int(105 * g + R.uniform(-10, 10)), int(38 * g), 255)
            pts = []
            for t in np.linspace(0, math.tau, 24):
                x = math.cos(t) * L / 2; y = math.sin(t) * W / 2 * (1 - 0.35 * math.cos(t)) * (abs(math.sin(t)) ** 0.15)
                pts.append((cx + x * math.cos(ang) - y * math.sin(ang), cy + x * math.sin(ang) + y * math.cos(ang)))
            d.polygon(pts, fill=col)
            tip = (cx + math.cos(ang) * L / 2, cy + math.sin(ang) * L / 2); base = (cx - math.cos(ang) * L / 2, cy - math.sin(ang) * L / 2)
            vc = tuple(min(255, int(c * 1.25)) for c in col[:3]) + (255,)
            d.line([base, tip], fill=vc, width=2)
            for v in range(1, 5):
                f = v / 5; px, py = base[0] + (tip[0] - base[0]) * f, base[1] + (tip[1] - base[1]) * f
                for sgn in (-1, 1):
                    a2 = ang + sgn * 0.8; d.line([(px, py), (px + math.cos(a2) * W * 0.4, py + math.sin(a2) * W * 0.4)], fill=vc, width=1)
            d.line([base, (base[0] - math.cos(ang) * 8, base[1] - math.sin(ang) * 8)], fill=(70, 55, 30, 255), width=2)
    return im
def needle_atlas(N=1024):
    im = Image.new('RGBA', (N, N), (0, 0, 0, 0)); h = N // 2; d = ImageDraw.Draw(im)
    for cell in range(4):
        ox, oy = (cell % 2) * h, (cell // 2) * h
        d.line([(ox + 20, oy + h / 2), (ox + h - 20, oy + h / 2 + R.uniform(-15, 15))], fill=(70, 50, 30, 255), width=5)
        for k in range(160):
            f = R.uniform(0.02, 0.98); x0 = ox + 20 + f * (h - 40); y0 = oy + h / 2; s = R.choice((-1, 1))
            L = R.uniform(30, 95) * (1 - 0.6 * f); a = s * R.uniform(0.6, 1.2) - 0.25
            g = R.uniform(0.7, 1.2); col = (int(32 * g), int(70 * g), int(40 * g), 255)
            d.line([(x0, y0), (x0 + math.cos(a) * L, y0 + math.sin(a) * L)], fill=col, width=3)
    return im
leaf_atlas().save(os.path.join(out, 'leaves_broad.png'), optimize=True)
needle_atlas().save(os.path.join(out, 'leaves_pine.png'), optimize=True)
# bark: tileable FFT noise stretched vertically for ridges, cells for plates
N = 1024; rng = np.random.default_rng(3); fx = np.fft.fftfreq(N)[None, :]; fy = np.fft.fftfreq(N)[:, None]
def noise(sx, sy, p):
    f = np.sqrt((fx * sx) ** 2 + (fy * sy) ** 2) + 1e-6; sp = np.fft.fft2(rng.standard_normal((N, N))) / f ** (p / 2); sp[0, 0] = 0
    n = np.real(np.fft.ifft2(sp)); return (n - n.mean()) / n.std()
ridges = noise(0.08, 1.0, 2.4); plates = noise(0.5, 1.0, 3.0); fine = noise(1, 1, 1.0)
hgt = np.tanh(ridges * 1.2) + 0.35 * np.tanh(plates * 2) + 0.12 * fine
crack = np.clip(-hgt, 0, None); hn = (hgt - hgt.min()) / (hgt.max() - hgt.min())
base = np.array([0.29, 0.22, 0.16]); dark = np.array([0.1, 0.075, 0.06]); moss = np.array([0.2, 0.25, 0.1])
alb = base[None, None] * (0.75 + 0.5 * hn[..., None]); alb = alb * (1 - 0.6 * np.clip(crack, 0, 1)[..., None]) + dark * 0.6 * np.clip(crack, 0, 1)[..., None]
m = np.clip(noise(1, 1, 3.0) * 0.6 + crack * 0.8 - 0.6, 0, 1)[..., None]; alb = alb * (1 - m * 0.35) + moss * m * 0.35
dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 3; dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 3
nrm = np.dstack([-dx, -dy, np.ones_like(hgt)]); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
orm = np.dstack([np.clip(0.55 + 0.45 * hn, 0, 1), np.clip(0.85 + 0.1 * (1 - hn), 0, 1), np.zeros_like(hn)])
for name, arr in (('albedo', np.clip(alb, 0, 1) ** (1 / 2.2)), ('normal', nrm * 0.5 + 0.5), ('orm', orm)):
    im = Image.fromarray((arr * 255).astype(np.uint8)); im.save(os.path.join(out, f'bark_{name}.jpg'), quality=88)
    im.resize((512, 512), Image.LANCZOS).save(os.path.join(out, f'bark_{name}_1k.jpg'), quality=88)
print('foliage', out)
