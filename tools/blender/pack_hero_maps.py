# Packs the armoured hero's baked maps into the files the game loads:
# albedo.jpg (sRGB colour), normal.jpg (tangent space), orm.jpg (R = AO, G = roughness, B = metalness), glow.jpg (energy lines)
# Usage: python3 pack_hero_maps.py bake_dir out_dir
import sys, os
from PIL import Image
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
g = lambda n: Image.open(os.path.join(src, f'_{n}.png'))
g('base').convert('RGB').save(os.path.join(out, 'albedo.jpg'), quality=90, optimize=True)
g('NORMAL').convert('RGB').save(os.path.join(out, 'normal.jpg'), quality=94, optimize=True)
Image.merge('RGB', [g('AO').convert('L'), g('rough').convert('L'), g('metal').convert('L')]).save(os.path.join(out, 'orm.jpg'), quality=90, optimize=True)
g('glow').convert('L').save(os.path.join(out, 'glow.jpg'), quality=90, optimize=True)
print('packed', out)
