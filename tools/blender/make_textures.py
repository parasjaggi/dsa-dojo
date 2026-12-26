# Combines the Blender-baked noise fields (bake_fields.py) into tiling PBR texture sets for Dojo World:
# weathered sandstone blocks, rippled sand, sun-bleached wood planks and worn, rusting metal.
# Each set has an albedo (colour), a tangent-space normal map (OpenGL, +Y up) and an ORM map:
# R = ambient occlusion, G = roughness, B = metalness. Edge wear lightens exposed edges; grime darkens cavities.
# Usage: python3 make_textures.py fields_dir out_dir
import sys, os
import numpy as np
from PIL import Image

F, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
f = {k[:-4]: np.load(os.path.join(F, k)) for k in os.listdir(F) if k.endswith('.npy')}
N = f['lo'].shape[0]
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N
def norm(a): a = a - a.min(); return a / (a.max() + 1e-6)
for k in list(f): f[k] = norm(f[k])
ss = lambda e0, e1, x: np.clip((x - e0) / (e1 - e0), 0, 1) ** 2 * (3 - 2 * np.clip((x - e0) / (e1 - e0), 0, 1))
def blur(a, sigma):  # gaussian blur that wraps around, so tiling survives
    k = np.fft.fftfreq(N)[:, None] ** 2 + np.fft.fftfreq(N)[None, :] ** 2
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * (np.pi ** 2) * (sigma ** 2) * k)))
def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * N * strength / 256
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * N * strength / 256
    n = np.stack([-dx, dy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5
def cavity_ao(h, depth):  # how far below its neighbourhood each point sits, at three scales
    c = sum((blur(h, s * N / 2048) - h) * w for s, w in ((3, 0.5), (12, 0.35), (40, 0.25)))
    return np.clip(1 - np.maximum(c, 0) * depth, 0.25, 1)
def col(rgb): return np.array(rgb, np.float32)[None, None, :]
def hash2(i, j): return (np.sin(i * 127.1 + j * 311.7) * 43758.5453) % 1.0
def save(name, albedo, h, rough, metal, nstrength, aodepth):
    ao = cavity_ao(h, aodepth)
    nm = normal_map(h, nstrength)
    orm = np.stack([ao, np.clip(rough, 0.04, 1), np.clip(metal, 0, 1)], -1)
    albedo = np.clip(albedo, 0, 1) ** (1 / 2.2)  # store colour in sRGB
    for suffix, size in (('', N), ('_1k', N // 2)):
        for kind, arr, q in (('albedo', albedo, 88), ('normal', nm, 94), ('orm', orm, 90)):
            im = Image.fromarray((np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB')
            if size != N: im = im.resize((size, size), Image.LANCZOS)
            im.save(os.path.join(OUT, f'{name}_{kind}{suffix}.jpg'), quality=q, optimize=True)
    print('saved', name)

lo, mid, hi, grit, grain, cells, cracks = (f[k] for k in ('lo', 'mid', 'hi', 'grit', 'grain', 'cells', 'cracks'))

# ---------- weathered sandstone blocks ----------
rows, cols = 6, 3
r = np.floor(yy * rows); off = (r % 2) * 0.5
cu = xx * cols + off; c = np.floor(cu) % cols; fu, fv = cu % 1, (yy * rows) % 1
edge = np.minimum(np.minimum(fu, 1 - fu) / rows * cols, np.minimum(fv, 1 - fv))  # distance to the block edge in tile units / rows
edge = edge + (hi - 0.5) * 0.02 + (mid - 0.5) * 0.015  # chipped, uneven edges
mortar = 1 - ss(0.006, 0.016, edge)
bevel = ss(0.0, 0.05, edge)
bid = hash2(r, c)
h = bevel * (0.72 + (mid - 0.5) * 0.35 + (hi - 0.5) * 0.2 + (grit - 0.5) * 0.08) - ss(0.06, 0.0, cells) * 0.12 * (bid > 0.4)
h += (lo - 0.5) * 0.1
base = col([0.74, 0.58, 0.40]) * (0.82 + bid[..., None] * 0.3)
alb = base * (1 + (lo[..., None] - 0.5) * 0.6) + (col([0.55, 0.50, 0.44]) - base) * ss(0.5, 0.8, mid)[..., None] * 0.55
alb = alb * (1 - 0.25 * ss(0.55, 0.85, hi) * ss(0.4, 0.7, lo))[..., None]  # lichen and weathering blotches
alb = alb * (1 - 0.22 * ss(0.3, 1.0, fv) * ss(0.5, 0.8, grain))[..., None]  # rain streaks run down each block
alb = alb + 0.10 * (1 - ss(0.0, 0.035, edge))[..., None] * (1 - mortar[..., None])  # edge wear: exposed corners are paler
alb = alb * (1 - 0.25 * ss(0.4, 0.75, grit))[..., None]
alb = alb * (1 - mortar[..., None]) + col([0.47, 0.41, 0.33]) * (0.9 + hi[..., None] * 0.2) * mortar[..., None]
ao_pre = cavity_ao(h, 6)
alb = alb * (0.4 + 0.6 * ao_pre[..., None] ** 1.5)  # grime settles in cavities and mortar
rough = 0.86 + (hi - 0.5) * 0.12 + mortar * 0.08 - (1 - ss(0.0, 0.03, edge)) * 0.08
save('stone', alb, h, rough, np.zeros_like(h), 2.4, 5)

# ---------- rippled desert sand ----------
rip = np.sin(2 * np.pi * (yy * 9 + (lo - 0.5) * 1.8 + (mid - 0.5) * 0.35))
rip = np.where(rip > 0, np.abs(rip) ** 0.7, -(np.abs(rip) ** 1.6))  # wind ripples: soft windward side, sharper lee side
h = rip * 0.35 + (hi - 0.5) * 0.18 + (grit - 0.5) * 0.12 + (lo - 0.5) * 0.4
alb = col([0.86, 0.72, 0.52]) * (1 + (lo[..., None] - 0.5) * 0.25) * (1 - (rip[..., None] < -0.3) * 0.06)
alb = alb + (col([0.70, 0.55, 0.38]) - alb) * ss(0.6, 0.9, grit)[..., None] * 0.35  # darker grains
rough = 0.93 + (grit - 0.5) * 0.08
save('sand', alb, h, rough, np.zeros_like(h), 1.6, 3)

# ---------- sun-bleached wood planks ----------
planks = 5; pu = xx * planks; pid = np.floor(pu); fu = pu % 1
seam = 1 - ss(0.0, 0.04, np.minimum(fu, 1 - fu))
g = grain + (mid - 0.5) * 0.25
rings = np.sin(g * 90 + pid * 3.1) * 0.5 + 0.5
streak = ss(0.35, 0.75, grain)
cracks_w = ss(0.12, 0.0, np.abs(np.sin(g * 23 + pid * 5)) ) * ss(0.55, 0.75, hi)
h = 0.6 - seam * 0.6 + (rings - 0.5) * 0.08 + (grain - 0.5) * 0.15 - cracks_w * 0.25
pv = hash2(pid, pid * 0.3)
brown, silver = col([0.42, 0.30, 0.19]), col([0.52, 0.49, 0.44])
weather = ss(0.45, 0.85, lo * 0.6 + pv * 0.5)[..., None] * 0.8
alb = (brown * (1 - weather) + silver * weather) * (0.7 + rings[..., None] * 0.22 + streak[..., None] * 0.25) * (0.8 + pv[..., None] * 0.3)
alb = alb * (1 - cracks_w[..., None] * 0.6) * (1 - seam[..., None] * 0.65)
rough = 0.8 + weather[..., 0] * 0.12 + cracks_w * 0.08
save('wood', alb, h, rough, np.zeros_like(h), 2.0, 4)

# ---------- worn metal plates with rust ----------
pn = 2; qu, qv = (xx * pn) % 1, (yy * pn) % 1
pe = np.minimum(np.minimum(qu, 1 - qu), np.minimum(qv, 1 - qv))
seam = 1 - ss(0.004, 0.012, pe)
rivet = np.zeros_like(xx)
for cx in (0.06, 0.94):
    for k in range(5):
        cy = 0.1 + k * 0.2
        for a, b in ((cx, cy), (cy, cx)):
            d = np.sqrt((qu - a) ** 2 + (qv - b) ** 2); rivet = np.maximum(rivet, ss(0.022, 0.012, d))
dent = (mid - 0.5) * 0.12 + (hi - 0.5) * 0.04
scratch = ss(0.72, 0.8, grain) * ss(0.5, 0.65, hi)
h = 0.5 - seam * 0.5 + rivet * 0.25 + dent - scratch * 0.03
cav = cavity_ao(h, 6)
rust = ss(0.45, 0.7, (1 - cav) * 2.2 + lo * 0.7 + (mid - 0.5) * 0.7 + seam * 0.5 + rivet * 0.3)
steel = col([0.42, 0.42, 0.43]) * (0.75 + hi[..., None] * 0.3) * (0.85 + lo[..., None] * 0.25)
rustc = col([0.42, 0.21, 0.09]) * (0.75 + grit[..., None] * 0.5)
alb = steel * (1 - rust[..., None]) + rustc * rust[..., None]
alb = alb + scratch[..., None] * 0.15 * (1 - rust[..., None])
rough = (0.38 + (hi - 0.5) * 0.15 - scratch * 0.1) * (1 - rust) + 0.9 * rust
metal = (1 - rust) * (1 - seam * 0.5)
h = h + rust * (grit - 0.5) * 0.06
save('metal', alb, h, rough, metal, 2.2, 5)

# ---------- natural weathered rock (boulders, cliffs) ----------
cr = ss(0.035, 0.0, cracks) * ss(0.35, 0.6, mid)  # crack network that fades in and out
strata = np.sin(2 * np.pi * (yy * 7 + (lo - 0.5) * 1.2)) * 0.5 + 0.5
h = (lo - 0.5) * 0.6 + (mid - 0.5) * 0.35 + (hi - 0.5) * 0.18 + (grit - 0.5) * 0.06 + strata * 0.08 - cr * 0.35
cav = cavity_ao(h, 6)
alb = col([0.64, 0.53, 0.40]) * (0.8 + strata[..., None] * 0.15) * (1 + (mid[..., None] - 0.5) * 0.5)
alb = alb + (col([0.50, 0.48, 0.44]) - alb) * ss(0.5, 0.75, lo)[..., None] * 0.5
alb = alb * (0.45 + 0.55 * cav[..., None] ** 1.4) * (1 - cr[..., None] * 0.4)
rough = 0.88 + (hi - 0.5) * 0.1
save('rock', alb, h, rough, np.zeros_like(h), 2.2, 5)
