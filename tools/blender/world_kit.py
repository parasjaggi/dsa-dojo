# Dojo World's realistic scenery kit, modelled in Blender and exported as one GLB of named meshes:
#   trees  - broadleaf, pine and dead trees grown from a branching skeleton (Skin modifier gives one continuous
#            trunk and branches that taper), with leaf cards clustered at the branch tips (UVs into a leaf atlas)
#   stone  - a ruined wall of uneven bevelled blocks, an arch of wedge stones, a stair, a watchtower with
#            battlements and a timber roof, and a village house with a door, windows and a tiled roof
# The game wraps bark, stone and wood in its triplanar PBR sets, so only the leaf cards need UVs.
# Usage: blender python world_kit.py -- out.glb
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/world-kit.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
MATS = {n: bpy.data.materials.new(n) for n in ('bark', 'leaf', 'needle', 'stone', 'wood', 'tile')}
def act(): return bpy.context.active_object
def apply_all(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
def join(objs, name, mat, smooth=False):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True); bpy.context.view_layer.objects.active = o
    for o in objs: apply_all(o)
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = act(); o.name = name; o.data.name = name; o.data.materials.clear(); o.data.materials.append(MATS[mat])
    for p in o.data.polygons: p.use_smooth = smooth
    return o

# ---------- trees ----------
def grow(kind, seed):
    R = random.Random(seed); V, E, RAD, tips = [], [], [], []
    def add(p, r, parent=None):
        V.append(Vector(p)); RAD.append(r); i = len(V) - 1
        if parent is not None: E.append((parent, i))
        return i
    def branch(i0, d, length, r, depth, segs):
        i, p = i0, V[i0].copy()
        for k in range(segs):
            d = (d + Vector((R.uniform(-0.25, 0.25), R.uniform(-0.25, 0.25), R.uniform(-0.1, 0.18) if kind != 'dead' else R.uniform(-0.2, 0.1)))).normalized()
            p = p + d * (length / segs); rr = r * (1 - 0.75 * (k + 1) / segs); i = add(p, max(0.012, rr), i)
            if depth > 0 and k >= segs // 3 and R.random() < (0.55 if kind == 'broad' else 0.4):
                side = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(0.15, 0.7) if kind == 'broad' else R.uniform(-0.1, 0.4))).normalized()
                branch(i, side, length * R.uniform(0.45, 0.65), rr * 0.65, depth - 1, max(2, segs - 1))
        tips.append((p.copy(), d.copy(), depth))
    root = add((0, 0, 0), 0.34 if kind != 'dead' else 0.3)
    for a in range(5):   # root flare
        ang = a / 5 * math.tau + R.random(); add((math.cos(ang) * 0.45, math.sin(ang) * 0.45, -0.15), 0.1, root)
    if kind == 'pine':
        top = root; H = 7.5; n = 14
        for k in range(1, n + 1):
            top = add((R.uniform(-0.03, 0.03), R.uniform(-0.03, 0.03), H * k / n), 0.3 * (1 - 0.92 * k / n), top)
            if k > 3 and k < n:
                for b in range(4):
                    ang = b / 4 * math.tau + k * 0.7; L = (1 - k / n) * 2.4 + 0.3
                    d = Vector((math.cos(ang), math.sin(ang), -0.25)).normalized(); j = top; p = V[top].copy()
                    for s in range(3):
                        p = p + d * (L / 3) + Vector((0, 0, -0.06 * s)); j = add(p, max(0.015, 0.05 * (1 - s / 3) * (1 - k / n) + 0.012), j)
                        tips.append((p.copy(), d.copy(), 0))
        return V, E, RAD, tips
    trunk_h = 2.6 if kind == 'broad' else 2.2
    i = root
    for k in range(4): i = add((R.uniform(-0.08, 0.08), R.uniform(-0.08, 0.08), trunk_h * (k + 1) / 4), 0.3 * (1 - 0.35 * (k + 1) / 4), i)
    for b in range(4 if kind == 'broad' else 3):
        ang = b / 4 * math.tau + R.random()
        branch(i, Vector((math.cos(ang), math.sin(ang), 1.1 if kind == 'broad' else 0.6)).normalized(), 2.6 if kind == 'broad' else 2.2, 0.17, 2, 5)
    branch(i, Vector((0, 0, 1)), 2.2, 0.16, 2, 4)
    return V, E, RAD, tips
def tree(kind, seed):
    V, E, RAD, tips = grow(kind, seed)
    me = bpy.data.meshes.new(kind); me.from_pydata([tuple(v) for v in V], E, []); o = bpy.data.objects.new(kind, me); scn.collection.objects.link(o)
    sk = o.modifiers.new('skin', 'SKIN'); sk.branch_smoothing = 0.5
    for i, r in enumerate(RAD): o.data.skin_vertices[0].data[i].radius = (r, r)
    o.data.skin_vertices[0].data[0].use_root = True
    bark = join([o], f'tree_{kind}_bark', 'bark', True)
    if kind == 'dead': return
    R = random.Random(seed + 9); bm = bmesh.new(); uv = bm.loops.layers.uv.new()
    for p, d, depth in tips:
        n = (12 if kind == 'broad' else 3) if depth == 0 else (5 if kind == 'broad' else 2)
        for c in range(n):
            if kind == 'broad': cpos = p + Vector((R.uniform(-0.7, 0.7), R.uniform(-0.7, 0.7), R.uniform(-0.35, 0.55))); size = R.uniform(1.3, 1.9)
            else: cpos = p - d * R.uniform(0, 0.5); size = R.uniform(0.7, 1.0)
            nrm = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(0.3, 1.2) if kind == 'broad' else R.uniform(0.6, 1.4))).normalized()
            t = nrm.cross(Vector((0, 0, 1)) if abs(nrm.z) < 0.95 else Vector((1, 0, 0))).normalized(); b = nrm.cross(t)
            if kind == 'pine': t = d.copy(); b = d.cross(Vector((0, 0, 1))).normalized()
            q = [bm.verts.new(cpos + (t * sx + b * sy) * size / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            f = bm.faces.new(q); cell = R.randrange(4); u0, v0 = (cell % 2) * 0.5, (cell // 2) * 0.5   # 2x2 atlas of leaf clusters
            for l, (uu, vv) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): l[uv].uv = (u0 + uu * 0.5, v0 + vv * 0.5)
    me = bpy.data.meshes.new('leaves'); bm.to_mesh(me); bm.free(); lo = bpy.data.objects.new('l', me); scn.collection.objects.link(lo)
    join([lo], f'tree_{kind}_leaves', 'leaf' if kind == 'broad' else 'needle', False)
tree('broad', 3); tree('pine', 5); tree('dead', 8)

# ---------- stone buildings ----------
def block(c, size, rot=0.0, bev=0.04, jitter=0.0, R=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=c); b = act(); b.scale = size; b.rotation_euler = (0, 0, rot)
    if jitter and R: b.rotation_euler = (R.uniform(-jitter, jitter), R.uniform(-jitter, jitter), rot + R.uniform(-jitter, jitter))
    m = b.modifiers.new('bv', 'BEVEL'); m.width = bev; m.segments = 1; return b
def wall_blocks(x0, x1, z0, z1, thick, R, ruin=0.0, y=0.0, gaps=()):
    out = []; z = z0; row = 0
    while z < z1 - 0.05:
        h = min(R.uniform(0.42, 0.6), z1 - z); x = x0 - (R.uniform(0, 0.5) if row % 2 else 0)
        top_cut = ruin * (0.5 + 0.5 * math.sin(row * 1.3)) if ruin else 0
        while x < x1 - 0.05:
            w = min(R.uniform(0.7, 1.3), x1 - x); cx = x + w / 2
            hole = any(g[0] < cx < g[1] and g[2] < z + h / 2 < g[3] for g in gaps)
            broken = ruin and z > z0 + (z1 - z0) * (0.35 + 0.65 * (0.5 + 0.5 * math.sin(cx * 0.9 + 1.7) * math.cos(cx * 0.37))) - top_cut
            if not hole and not broken: out.append(block((cx, y + R.uniform(-0.02, 0.02), z + h / 2), (w - 0.035, thick + R.uniform(-0.03, 0.03), h - 0.03), 0, 0.035, 0.015, R))
            x += w
        z += h; row += 1
    return out
R = random.Random(21)
join(wall_blocks(-3, 3, 0, 3.0, 0.7, R, ruin=0.6) + [block((0, 0, -0.15), (6.4, 0.95, 0.4), 0, 0.06)], 'ruin_wall', 'stone')
arch = []
for sx in (-1, 1): arch += wall_blocks(sx * 4.6 - 0.6, sx * 4.6 + 0.6, 0, 3.6, 1.0, R, y=0) if False else [block((sx * 4.6, 0, 0.3 + k * 0.6), (1.2 + (0.15 if k == 0 else 0), 1.1 + (0.15 if k == 0 else 0), 0.58), 0, 0.05, 0.01, R) for k in range(7)]
N = 15
for k in range(N):   # wedge stones of the round arch
    a0, a1 = math.pi * k / N, math.pi * (k + 1) / N; am = (a0 + a1) / 2; rr = 4.6
    c = (math.cos(am) * rr, 0, 4.2 + math.sin(am) * rr * 0.75)
    b = block(c, (0.62, 1.1, 1.0), 0, 0.05); b.rotation_euler = (0, -(am - math.pi / 2) * 0.9, 0); arch.append(b)
arch.append(block((0, 0, 4.2 + 4.6 * 0.75 + 0.45), (1.2, 1.2, 0.6), 0, 0.06))   # keystone
join(arch, 'ruin_arch', 'stone')
st = []
for k in range(7): st.append(block((0, -k * 0.45, 0.11 + k * 0.22), (3.2, 0.48, 0.24 + k * 0.0), 0, 0.03, 0.01, R))
for sx in (-1, 1): st.append(block((sx * 1.85, -1.4, 0.8), (0.5, 3.4, 1.6), 0, 0.05))
for k in range(7): st.append(block((0, -k * 0.45, (0.11 + k * 0.22) / 2), (3.2, 0.46, 0.11 + k * 0.22), 0, 0.01))
join(st, 'stairs', 'stone')
tw = []
for side, (cx, cy, rot, ln) in enumerate(((0, -1.6, 0, 3.6), (0, 1.6, 0, 3.6), (-1.6, 0, math.pi / 2, 2.6), (1.6, 0, math.pi / 2, 2.6))):
    blocks = wall_blocks(-ln / 2, ln / 2, 0, 7.2, 0.5, R, gaps=((-0.4, 0.4, 0, 2.1),) if side == 0 else ((-0.3, 0.3, 4.6, 5.6),))
    for b in blocks:
        p = Vector(b.location); b.location = (cx + p.x * math.cos(rot) - p.y * math.sin(rot), cy + p.x * math.sin(rot) + p.y * math.cos(rot), p.z); b.rotation_euler.z += rot
    tw += blocks
for bx, by in ((-1.75, -1.75), (0, -1.75), (1.75, -1.75), (1.75, 0), (1.75, 1.75), (0, 1.75), (-1.75, 1.75), (-1.75, 0)):   # battlements
    tw.append(block((bx, by, 7.5), (0.55, 0.55, 0.6), 0, 0.04))
tw.append(block((0, 0, 7.05), (4.0, 4.0, 0.3), 0, 0.05))
join(tw, 'tower', 'stone')
bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=3.2, radius2=0.05, depth=2.4, location=(0, 0, 9.4)); roof = act(); roof.rotation_euler = (0, 0, math.pi / 4)
for k in range(4):
    a = k / 4 * math.tau + math.pi / 4; post = block((math.cos(a) * 1.6, math.sin(a) * 1.6, 7.6), (0.18, 0.18, 1.6), 0, 0.02); post.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.objects.active = post
join([roof], 'tower_roof', 'tile')
posts = [block((math.cos(k / 4 * math.tau + math.pi / 4) * 1.55, math.sin(k / 4 * math.tau + math.pi / 4) * 1.55, 7.85), (0.2, 0.2, 1.3), 0, 0.02) for k in range(4)]
join(posts, 'tower_posts', 'wood')
for o in list(scn.objects):
    if o.name.startswith('Cube') and o.type == 'MESH': bpy.data.objects.remove(o)
hs = []
for side, (cx, cy, rot, ln) in enumerate(((0, -2.0, 0, 5.4), (0, 2.0, 0, 5.4), (-2.7, 0, math.pi / 2, 3.6), (2.7, 0, math.pi / 2, 3.6))):
    gaps = ((-0.5, 0.5, 0, 2.0), (-2.0, -1.2, 1.0, 1.9), (1.2, 2.0, 1.0, 1.9)) if side == 0 else ((-0.4, 0.4, 1.0, 1.9),) if side > 1 else ((-1.8, -1.0, 1.0, 1.9),)
    blocks = wall_blocks(-ln / 2, ln / 2, 0, 2.9, 0.45, R, gaps=gaps)
    for b in blocks:
        p = Vector(b.location); b.location = (cx + p.x * math.cos(rot) - p.y * math.sin(rot), cy + p.x * math.sin(rot) + p.y * math.cos(rot), p.z); b.rotation_euler.z += rot
    hs += blocks
for sx in (-1, 1):   # gable ends
    bm = bmesh.new(); pts = [(sx * 2.7, -2.2, 2.9), (sx * 2.7, 2.2, 2.9), (sx * 2.7, 0, 4.4)]; vs = [bm.verts.new(p) for p in pts]; bm.faces.new(vs)
    me = bpy.data.meshes.new('g'); bm.to_mesh(me); bm.free(); g = bpy.data.objects.new('g', me); scn.collection.objects.link(g)
    sd = g.modifiers.new('s', 'SOLIDIFY'); sd.thickness = 0.4; sd.offset = 0; hs.append(g)
join(hs, 'house', 'stone')
rf = []
for sy in (-1, 1):
    for k in range(9):   # rows of overlapping roof tiles
        b = block((0, sy * (2.45 - k * 0.27), 2.75 + k * 0.19), (6.4, 0.42, 0.07), 0, 0.02); b.rotation_euler = (sy * -0.6, 0, 0); rf.append(b)
rf.append(block((0, 0, 4.48), (6.5, 0.3, 0.18), 0, 0.04))
join(rf, 'house_roof', 'tile')
beams = [block((0, sy * 2.05, 2.95), (5.8, 0.2, 0.2), 0, 0.02) for sy in (-1, 1)] + [block((0, -2.3, 1.0), (1.05, 0.1, 2.05), 0, 0.01)]
join(beams, 'house_wood', 'wood')
for o in list(scn.objects):
    if o.type == 'MESH' and (o.name.startswith('Cube') or o.name.startswith('Cone')): bpy.data.objects.remove(o)
for o in scn.objects:
    if o.type == 'MESH': print('KIT', o.name, len(o.data.polygons))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True, export_materials='EXPORT', export_image_format='NONE', export_normals=True)
print('EXPORTED', OUT)
