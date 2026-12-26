# Tiling detail normal maps for the armoured hero, made from filtered noise (FFT, so every map tiles seamlessly):
#   weave   - a plain cloth weave: over-under threads with fibre noise
#   grain   - pebbled leather: soft cells with fine creases
#   brushed - brushed metal: fine scratches stretched along one direction
# Usage: python3 hero_detail_maps.py out_dir [size]
import sys, os, numpy as np
from PIL import Image
out = sys.argv[1]; N = int(sys.argv[2]) if len(sys.argv) > 2 else 512; os.makedirs(out, exist_ok=True)
rng = np.random.default_rng(5)
fx = np.fft.fftfreq(N)[None, :]; fy = np.fft.fftfreq(N)[:, None]
def noise(sx, sy, power=2.0):
    f = np.sqrt((fx * sx) ** 2 + (fy * sy) ** 2) + 1e-6
    spec = np.fft.fft2(rng.standard_normal((N, N))) / f ** (power / 2); spec[0, 0] = 0
    n = np.real(np.fft.ifft2(spec)); return (n - n.mean()) / (n.std() + 1e-9)
def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.dstack([-dx, -dy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))
y, x = np.mgrid[0:N, 0:N] / N
T = 32   # threads per tile
u, v = x * T, y * T
cu, cv = np.floor(u), np.floor(v)
over = ((cu + cv) % 2 == 0)
warp = np.sin(np.pi * (u - cu)) ** 0.6 * (0.6 + 0.4 * np.sin(np.pi * (v - cv)))
weft = np.sin(np.pi * (v - cv)) ** 0.6 * (0.6 + 0.4 * np.sin(np.pi * (u - cu)))
weave = np.where(over, warp, weft) + 0.12 * noise(1, 1, 0.6)
normal_map(weave, 2.2).save(os.path.join(out, 'detail_weave.jpg'), quality=92)
cells = np.abs(noise(1, 1, 3.0)); pebble = np.tanh(noise(1, 1, 2.2) * 1.5) + 0.35 * np.abs(noise(1, 1, 1.2)) - 0.4 * cells
normal_map(pebble, 1.6).save(os.path.join(out, 'detail_grain.jpg'), quality=92)
brushed = noise(0.08, 3.0, 1.6) * 0.8 + noise(0.02, 6.0, 1.2) * 0.4
normal_map(brushed, 1.2).save(os.path.join(out, 'detail_brushed.jpg'), quality=92)
print('detail maps', out)
