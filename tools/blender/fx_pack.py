# Packs the 16 frames of each Blender-rendered effect (fx_flipbooks.py) into a 4x4 flipbook atlas.
# Cycles writes straight alpha, so a glowing gas's visible light is colour x alpha: that product is normalised over the
# whole sequence and stored as a grey glow whose alpha follows its brightness, ready for the game to tint and add.
# Smoke keeps its lit shading and alpha. Usage: python3 fx_pack.py frames_dir out_dir
import sys, os, numpy as np
from PIL import Image, ImageFilter
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
for kind in ('fire', 'flame', 'smoke'):
    tiles = [np.asarray(Image.open(os.path.join(src, f'_{kind}_{f:02d}.png')).convert('RGBA')).astype(np.float32) / 255 for f in range(16)]
    px = tiles[0].shape[0]; atlas = np.zeros((px * 4, px * 4, 4), np.float32)
    if kind != 'smoke':
        glow = [t[..., 0] * t[..., 3] for t in tiles]; peak = np.percentile(np.concatenate([g.ravel() for g in glow]), 99.5) or 1
        for i, g in enumerate(glow):
            v = np.clip(g / peak, 0, 1); tl = np.dstack([v, v, v, np.sqrt(v)])
            atlas[(i // 4) * px:(i // 4 + 1) * px, (i % 4) * px:(i % 4 + 1) * px] = tl
    else:
        for i, t in enumerate(tiles): atlas[(i // 4) * px:(i // 4 + 1) * px, (i % 4) * px:(i % 4 + 1) * px] = t
    Image.fromarray((atlas * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9)).save(   # a slight blur hides the sim's grain
        os.path.join(out, f'fx_{kind}.png'), optimize=True)
print('packed', out)
