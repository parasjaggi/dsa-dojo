# Polish PR: the hood and mantle's cloth: a charcoal twill with a cold indigo cast and sun-faded patches, and its
# normal map (the twill ribs and a coarse slub). Usage: python3 tools/gen_hood_cloth.py out_basecolor.jpg out_normal.jpg
import sys
import numpy as np
from PIL import Image
rng = np.random.default_rng(7); N = 512
y, x = np.mgrid[0:N, 0:N].astype(float)
weave = 0.5 + 0.25 * np.sin((x + y) * 2 * np.pi / 6) + 0.15 * np.sin(x * 2 * np.pi / 3) * np.sin(y * 2 * np.pi / 3)
up = lambda n: np.array(Image.fromarray((rng.random((n, n)) * 255).astype(np.uint8)).resize((N, N), Image.BICUBIC)) / 255
slub, fine, fade = up(N // 8), rng.random((N, N)), up(N // 32)
lum = 0.75 + 0.12 * (weave - 0.5) + 0.18 * (slub - 0.5) + 0.06 * (fine - 0.5)
col = np.clip(lum[..., None] * np.array([0.21, 0.22, 0.26]) * (0.85 + 0.3 * fade[..., None]), 0, 1)
Image.fromarray((col * 255).astype(np.uint8)).save(sys.argv[1], quality=90)
h = 0.6 * weave + 0.4 * slub; gx = np.roll(h, -1, 1) - np.roll(h, 1, 1); gy = np.roll(h, -1, 0) - np.roll(h, 1, 0)
n = np.dstack([-gx * 1.6, -gy * 1.6, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(sys.argv[2], quality=92)
