# Packs the armoured hero's baked maps into the files the game loads, for each texture set (body, armor, head):
# {set}_albedo.jpg (sRGB colour), {set}_normal.jpg (tangent space), {set}_orm.jpg (R = AO, G = roughness, B = metalness),
# {set}_glow.jpg (energy lines), each at full size and at 1K (the _1k files are what slow devices load).
# Usage: python3 pack_hero_maps.py bake_dir out_dir
import sys, os
from PIL import Image
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
for old in ('albedo', 'normal', 'orm', 'glow'):
    p = os.path.join(out, old + '.jpg')
    if os.path.exists(p): os.remove(p)
for reg in ('body', 'armor', 'head'):
    g = lambda n: Image.open(os.path.join(src, f'{reg}_{n}.png'))
    maps = {'albedo': (g('base').convert('RGB'), 86), 'normal': (g('NORMAL').convert('RGB'), 92),
            'orm': (Image.merge('RGB', [g('AO').convert('L'), g('rough').convert('L'), g('metal').convert('L')]), 86), 'glow': (g('glow').convert('L'), 86)}
    for name, (im, q) in maps.items():
        im.save(os.path.join(out, f'{reg}_{name}.jpg'), quality=q, optimize=True)
        im.resize((1024, 1024), Image.LANCZOS).save(os.path.join(out, f'{reg}_{name}_1k.jpg'), quality=q, optimize=True)
print('packed', out)
