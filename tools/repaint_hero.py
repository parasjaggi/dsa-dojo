# Polish PR: repaints parts of the hero's texture atlases (models/hero/*_albedo|normal|orm[_1k].jpg) by UV region,
# found from the mesh itself: which material a triangle uses and which bone moves it.
#   sleeves  body.cloth on the upper arms and forearms -> dark slate woven linen (the folds' shading is kept)
#   gloves   body.skin on the hands and fingers -> dark leather, with the joint creases between finger segments darkened
#   mask     head.armor (the half-mask) -> dark woven cloth: flat colour and a flat normal, so no ribbing and no seam
#   lashes   the head skin along each upper eyelid -> a dark lash line
# Usage: python3 tools/repaint_hero.py hero_dump.json models/hero_dir
#   hero_dump.json comes from tools/dump_hero.mjs (each primitive's material, bind positions, UVs and main bone)
import json, sys, os
import numpy as np
from PIL import Image, ImageDraw

dump, hero = sys.argv[1], sys.argv[2]
D = [o for o in json.load(open(dump)) if o['node'] == 'Hero']
by = {o['mat']: o for o in D}

def tris(o, keep):
    """UV triangles (0..1) of primitive o whose three vertices pass keep(i)."""
    I = o['idx']; out = []
    for t in range(0, len(I), 3):
        a, b, c = I[t:t + 3]
        if keep(a) and keep(b) and keep(c): out.append([o['uv'][a], o['uv'][b], o['uv'][c]])
    return out

def mask(tri_list, size, grow=2):
    m = Image.new('L', size, 0); d = ImageDraw.Draw(m); W, H = size
    for t in tri_list: d.polygon([(u * W, v * H) for u, v in t], fill=255, outline=255)
    if grow: m = m.filter(__import__('PIL.ImageFilter', fromlist=['MaxFilter']).MaxFilter(2 * grow + 1))
    return np.asarray(m, np.float32) / 255

arm = {'upperarm.L', 'upperarm.R', 'forearm.L', 'forearm.R'}
cl = by['body.cloth']; sleeve = tris(cl, lambda i: cl['bone'][i] in arm)
sk = by['body.skin']; hand = lambda b: b.startswith(('hand', 'index', 'middle', 'ring', 'pinky', 'thumb'))
glove = tris(sk, lambda i: hand(sk['bone'][i]))
I = sk['idx']; crease = []
for t in range(0, len(I), 3):   # a triangle that spans two finger segments sits on a joint: its crease
    bs = {sk['bone'][k] for k in I[t:t + 3]}
    if len(bs) > 1 and all(hand(b) for b in bs) and any(b[:-2] in ('index1', 'index2', 'middle1', 'middle2', 'ring1', 'ring2', 'pinky1', 'pinky2') or b[:-1] in ('index1', 'index2') for b in bs):
        crease.append([sk['uv'][k] for k in I[t:t + 3]])
mk = by['head.armor']; maskT = tris(mk, lambda i: True)
# the upper lash line: head skin just above each eye's top edge, across the eye's width
ey = by['head.eye']; EP = np.array(ey['pos']); hs = by['head.skin']; HP = np.array(hs['pos'])
lash = []
for side in (-1, 1):
    e = EP[EP[:, 0] * side > 0]; x0, x1 = e[:, 0].min() - 0.002, e[:, 0].max() + 0.002; top = e[:, 1].max(); zf = e[:, 2].max()
    ok = lambda i: x0 <= HP[i, 0] <= x1 and top - 0.003 <= HP[i, 1] <= top + 0.009 and HP[i, 2] > zf - 0.03
    lash += tris(hs, ok)
print('triangles: sleeves', len(sleeve), 'gloves', len(glove), 'creases', len(crease), 'mask', len(maskT), 'lashes', len(lash))

def recolor(img, m, target, gamma=0.8):
    """Paint target (sRGB 0..255) into img where m > 0, keeping the original's light and shade (its folds)."""
    a = np.asarray(img.convert('RGB'), np.float32); lum = a @ np.array([0.3, 0.59, 0.11], np.float32)
    sel = m > 0.5; ref = max(1.0, float(lum[sel].mean())) if sel.any() else 1.0
    shade = np.clip((lum / ref) ** gamma, 0.35, 1.6)[..., None]
    out = a * (1 - m[..., None]) + (np.array(target, np.float32) * shade) * m[..., None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))

def flat(img, m, value):
    a = np.asarray(img.convert('RGB'), np.float32); out = a * (1 - m[..., None]) + np.array(value, np.float32) * m[..., None]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))

def darken(img, m, k):
    a = np.asarray(img.convert('RGB'), np.float32); out = a * (1 - m[..., None] * (1 - k))
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))

rng = np.random.default_rng(3)
for sfx in ('', '_1k'):
    # body: sleeves and gloves
    p = os.path.join(hero, 'body_albedo' + sfx + '.jpg'); im = Image.open(p); S = im.size
    im = recolor(im, mask(sleeve, S), (62, 64, 74))           # dark slate linen
    im = recolor(im, mask(glove, S), (58, 44, 34), 0.9)        # dark worn leather
    im = darken(im, mask(crease, S, 1), 0.55)                  # knuckle and joint creases
    im.save(p, quality=92)
    p = os.path.join(hero, 'body_orm' + sfx + '.jpg'); om = Image.open(p)
    a = np.asarray(om.convert('RGB'), np.float32); g = mask(glove, S)[..., None]; s2 = mask(sleeve, S)[..., None]
    a = a * (1 - g) + np.array([255, 140, 0], np.float32) * g   # leather: roughness about 0.55, no metal
    a = a * (1 - s2) + np.array([255, 225, 0], np.float32) * s2  # linen: rough, no metal
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(p, quality=92)
    # head: the mask and the lash line
    p = os.path.join(hero, 'head_albedo' + sfx + '.jpg'); im = Image.open(p); S = im.size
    # the mask grows a few pixels past its own triangles to hide the seams, but never into the skin's islands
    skinA = mask(tris(hs, lambda i: True), S, 0); mm = np.maximum(mask(maskT, S, 0), mask(maskT, S, 3) * (1 - skinA))
    a = np.asarray(im.convert('RGB'), np.float32); n = (rng.random(a.shape[:2]) - 0.5)[..., None] * 6
    a = a * (1 - mm[..., None]) + (np.array([46, 44, 47], np.float32) + n) * mm[..., None]
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); im = darken(im, mask(lash, S, 0) * skinA, 0.45); im.save(p, quality=92)
    p = os.path.join(hero, 'head_normal' + sfx + '.jpg'); im = flat(Image.open(p), mm, (128, 128, 255)); im.save(p, quality=92)
    p = os.path.join(hero, 'head_orm' + sfx + '.jpg'); im = flat(Image.open(p), mm, (255, 220, 0)); im.save(p, quality=92)
print('repainted', hero)
