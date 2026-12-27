# Packs the armoured hero's baked maps into the files the game loads, for each texture set (body, armor, head):
# {set}_albedo.jpg (sRGB colour), {set}_normal.jpg (tangent space), {set}_orm.jpg (R = AO, G = roughness, B = metalness),
# {set}_glow.jpg (energy lines), each at full size and at 1K (the _1k files are what slow devices load).
# Usage: python3 pack_hero_maps.py bake_dir out_dir
import sys, os
import numpy as np
from PIL import Image
def dilate(im, cov):
    """Fill the empty space between UV islands with the nearest island colours (push-pull), so mip levels never pull black into the edges."""
    a = np.asarray(im, np.float32); a = a[..., None] if a.ndim == 2 else a; w = cov[..., None].astype(np.float32)
    lv = [(a * w, w)]
    while lv[-1][1].shape[0] > 4:
        c, m = lv[-1]; h2, w2 = c.shape[0] // 2, c.shape[1] // 2
        lv.append((c[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2, -1).sum((1, 3)), m[:h2 * 2, :w2 * 2].reshape(h2, 2, w2, 2, -1).sum((1, 3))))
    col = lv[-1][0] / np.maximum(lv[-1][1], 1e-6)
    for c, m in reversed(lv[:-1]):
        up = np.repeat(np.repeat(col, 2, 0), 2, 1)[:c.shape[0], :c.shape[1]]
        f = np.minimum(m, 1.0); col = c / np.maximum(m, 1e-6) * f + up * (1 - f)
    out = np.where(cov[..., None], a, col).clip(0, 255).astype(np.uint8)
    return Image.fromarray(out[..., 0] if out.shape[2] == 1 else out)
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
for old in ('albedo', 'normal', 'orm', 'glow'):
    p = os.path.join(out, old + '.jpg')
    if os.path.exists(p): os.remove(p)
for reg in ('body', 'armor', 'head'):
    g = lambda n: Image.open(os.path.join(src, f'{reg}_{n}.png'))
    maps = {'albedo': (g('base').convert('RGB'), 86), 'normal': (g('NORMAL').convert('RGB'), 92),
            'orm': (Image.merge('RGB', [g('AO').convert('L'), g('rough').convert('L'), g('metal').convert('L')]), 86), 'glow': (g('glow').convert('L'), 86)}
    cov = np.asarray(g('base'))[..., 3] > 0 if g('base').mode == 'RGBA' else np.asarray(g('base').convert('L')) > 2
    for name, (im, q) in maps.items():
        im = dilate(im, cov)
        im.save(os.path.join(out, f'{reg}_{name}.jpg'), quality=q, optimize=True)
        im.resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, f'{reg}_{name}_1k.jpg'), quality=q, optimize=True)
print('packed', out)
