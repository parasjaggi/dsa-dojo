# The hair cards' strand mask: fine tapered strands across each card (u), root at v=0 and soft pointed tips towards v=1.
# Used as the alpha map of every hair card (second UV set) in the game and in the Blender previews.
# Usage: python3 make_strand_alpha.py out.png
import sys, numpy as np
from PIL import Image
N = 512; rng = np.random.default_rng(7)
u = (np.arange(N) + 0.5) / N; v = (np.arange(N) + 0.5) / N; U, V = np.meshgrid(u, v)
a = np.zeros((N, N), np.float32)
for layer, count in ((0, 10), (1, 8)):   # two staggered rows of strands so the card never shows a gap down its middle
    for i in range(count):
        cx = (i + 0.5 + 0.5 * layer) / count % 1.0 + rng.uniform(-0.02, 0.02)
        end = rng.uniform(0.93, 1.0); hw = rng.uniform(0.04, 0.06) * (1.2 if layer == 0 else 0.9)
        wave = 0.012 * np.sin(V * rng.uniform(5, 9) + rng.uniform(0, 6))
        w = hw * np.clip(1.0 - (V / end) ** 7.0, 0.0, 1.0)            # tapers to a point at its own length
        d = np.abs(U - cx - wave) / np.maximum(w, 1e-4)
        a = np.maximum(a, np.clip(1.4 - d, 0.0, 1.0) * (V < end))
a[: int(N * 0.05)] = np.maximum(a[: int(N * 0.05)], 0.85)          # the root edge stays solid where it meets the scalp
# the root sits on the image's bottom row: Blender reads v = 0 there, and the game's glTF UVs (v flipped on export, flipY off) land on it too
Image.fromarray((np.flipud(np.clip(a, 0, 1)) * 255).astype(np.uint8)).convert('RGB').save(sys.argv[1])
print('saved', sys.argv[1], round(float(a.mean()), 3))
