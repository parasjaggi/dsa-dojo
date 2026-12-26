# Turns each flat monster picture into a lit 2.5D sprite: from the picture's outline (alpha) it builds a soft,
# rounded height field (a "pillow" that is thickest in the middle of the body), adds the painted brush detail
# from the colour as fine relief, and writes a tangent-space normal map (OpenGL, +Y up) next to the picture.
# In the realistic look the game lights the monsters with these normals, so the sun shades one side and
# the shadow side picks up the cool sky fill, like real objects in the scene.
# Usage: python3 make_normals.py assets_dir out_dir
import sys, os, glob
import numpy as np
from PIL import Image

src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
def blur(a, s):
    h, w = a.shape; ky = np.fft.fftfreq(h)[:, None] ** 2; kx = np.fft.fftfreq(w)[None, :] ** 2
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * np.pi ** 2 * s ** 2 * (ky + kx))))
for f in sorted(glob.glob(os.path.join(src, 'boss-*.webp'))):
    im = Image.open(f).convert('RGBA'); a = np.asarray(im, np.float32) / 255
    pad = 48; A = np.pad(a[..., 3], pad); L = np.pad(a[..., :3] @ np.array([0.3, 0.59, 0.11], np.float32), pad)
    mask = (A > 0.45).astype(np.float32)
    # rounded body: blurred copies of the outline at several sizes, kept inside the outline
    body = sum(w * np.clip(blur(mask, s), 0, 1) for s, w in ((6, 0.2), (16, 0.35), (36, 0.45)))
    body = np.sqrt(np.clip(body, 0, 1)) * mask
    detail = (L - blur(L, 2.5)) * mask        # brush strokes and painted folds as fine relief
    h = body * 70 + detail * 7
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    n = np.stack([-dx, dy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    n = (n * 0.5 + 0.5)[pad:-pad, pad:-pad]
    rgb = (np.clip(n, 0, 1) * 255 + 0.5).astype(np.uint8)
    name = os.path.basename(f).replace('.webp', '_n.webp')
    Image.fromarray(rgb, 'RGB').save(os.path.join(out, name), quality=92)
    print('normal map', name)
