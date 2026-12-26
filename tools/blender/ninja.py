# Builds the Dojo World ninja in Blender: a sculpted skin-modifier body, head, hair, mask, gear and katana,
# a named skeleton with automatic weights, and a set of hand-keyed animations, exported as one GLB.
import bpy, bmesh, math, sys
from mathutils import Vector, Euler, Matrix
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/home/user/blender/out/ninja.glb'
VARIANT = sys.argv[sys.argv.index('--') + 2] if '--' in sys.argv and len(sys.argv) > sys.argv.index('--') + 2 else 'sd'
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.fps = 30
PAL = {'sd': dict(gi=(0.035, 0.04, 0.06), gi2=(0.07, 0.085, 0.12), red=(0.62, 0.03, 0.05), armor=(0.25, 0.27, 0.32), skin=(0.95, 0.72, 0.58), hair=(0.03, 0.025, 0.035), boot=(0.02, 0.02, 0.025), wrap=(0.25, 0.03, 0.04), blade=(0.85, 0.88, 0.92), guard=(0.8, 0.6, 0.2)),
       'dp': dict(gi=(0.18, 0.05, 0.02), gi2=(0.32, 0.1, 0.03), red=(1.0, 0.42, 0.05), armor=(0.45, 0.25, 0.1), skin=(0.95, 0.7, 0.55), hair=(0.12, 0.03, 0.02), boot=(0.05, 0.02, 0.01), wrap=(0.08, 0.03, 0.02), blade=(1.0, 0.45, 0.1), guard=(0.9, 0.7, 0.2))}[VARIANT]

def mat(name, col, rough=0.7, metal=0.0, emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit: b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = 3.0
    return m
M = {k: mat(k, v) for k, v in PAL.items()}
M['blade'] = mat('blade', PAL['blade'], 0.15, 1.0, PAL['blade'] if VARIANT == 'dp' else None)
M['eyeW'] = mat('eyeW', (1, 1, 1), 0.3); M['iris'] = mat('iris', (0.05, 0.25, 0.6) if VARIANT == 'sd' else (0.9, 0.35, 0.05), 0.2, 0, (0.1, 0.5, 1.0) if VARIANT == 'sd' else (1, 0.4, 0.05))

# ---------- body: a stick skeleton turned into a smooth body by the Skin modifier ----------
J = {  # name: (position, (radius x, radius y))
 'pelvis': ((0, 0, 0.98), (0.17, 0.12)), 'waist': ((0, 0, 1.13), (0.145, 0.1)), 'chest': ((0, 0, 1.33), (0.2, 0.13)), 'neck': ((0, 0, 1.52), (0.068, 0.068)), 'neckT': ((0, 0, 1.6), (0.062, 0.062)),
}
for s, x in (('L', 1), ('R', -1)):
    J.update({f'sh{s}': ((0.2 * x, 0, 1.45), (0.075, 0.075)), f'el{s}': ((0.33 * x, 0.0, 1.21), (0.06, 0.06)), f'wr{s}': ((0.42 * x, -0.02, 1.01), (0.047, 0.047)),
              f'hp{s}': ((0.1 * x, 0, 0.93), (0.12, 0.12)), f'kn{s}': ((0.11 * x, -0.01, 0.52), (0.085, 0.085)), f'an{s}': ((0.11 * x, 0.02, 0.1), (0.056, 0.056)), f'to{s}': ((0.11 * x, -0.12, 0.035), (0.052, 0.034))})
E = [('pelvis', 'waist'), ('waist', 'chest'), ('chest', 'neck'), ('neck', 'neckT')]
for s in 'LR': E += [('chest', f'sh{s}'), (f'sh{s}', f'el{s}'), (f'el{s}', f'wr{s}'), ('pelvis', f'hp{s}'), (f'hp{s}', f'kn{s}'), (f'kn{s}', f'an{s}'), (f'an{s}', f'to{s}')]
names = list(J); me = bpy.data.meshes.new('body'); me.from_pydata([J[n][0] for n in names], [(names.index(a), names.index(b)) for a, b in E], [])
body = bpy.data.objects.new('Body', me); scn.collection.objects.link(body)
sk = body.modifiers.new('skin', 'SKIN'); sk.use_smooth_shade = True; sk.branch_smoothing = 0.6
for i, n in enumerate(names):
    body.data.skin_vertices[0].data[i].radius = J[n][1]
body.data.skin_vertices[0].data[0].use_root = True
ss = body.modifiers.new('sub', 'SUBSURF'); ss.levels = 2; ss.render_levels = 2
bpy.context.view_layer.objects.active = body; body.select_set(True)
bpy.ops.object.modifier_apply(modifier='skin'); bpy.ops.object.modifier_apply(modifier='sub')
bpy.ops.object.shade_smooth()
# materials by region: gi everywhere, darker gi2 on the forearms and shins, red sash at the waist, wraps on the shins, boots, skin hands
for k in ('gi', 'gi2', 'red', 'wrap', 'boot', 'skin', 'armor'): body.data.materials.append(M[k])
idx = {k: i for i, k in enumerate(('gi', 'gi2', 'red', 'wrap', 'boot', 'skin', 'armor'))}
for p in body.data.polygons:
    c = p.center; ax = abs(c.x)
    if 1.03 < c.z < 1.11 and ax < 0.2: p.material_index = idx['red']
    elif c.z < 0.16: p.material_index = idx['boot']
    elif c.z < 0.36 and ax < 0.2: p.material_index = idx['wrap']
    elif ax > 0.385 and c.z < 1.05: p.material_index = idx['skin']
    elif ax > 0.27 and c.z < 1.2: p.material_index = idx['gi2']

def add(obj, parts=None):
    scn.collection.objects.link(obj) if obj.name not in scn.collection.objects else None; return obj
def prim(fn, name, m, **kw):
    fn(**kw); o = bpy.context.active_object; o.name = name; o.data.materials.append(M[m]) if m else None; bpy.ops.object.shade_smooth(); return o

# ---------- head: an anime-proportioned head with a pointed chin, mask, eyes, brows, headband and spiky hair ----------
head = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'Head', 'skin', segments=40, ring_count=24, radius=0.125, location=(0, 0, 1.73))
for v in head.data.vertices:
    co = v.co
    if co.z < 0: co.z *= 1.25; co.x *= 1 - min(0.35, -co.z * 2.2); co.y *= 1 - min(0.2, -co.z * 1.2)  # chin
    co.y *= 0.95
mask = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'Mask', 'gi', segments=40, ring_count=24, radius=0.129, location=(0, 0, 1.73))
bm = bmesh.new(); bm.from_mesh(mask.data)
for v in list(bm.verts):
    co = v.co
    if co.z < 0: co.z *= 1.25; co.x *= 1 - min(0.35, -co.z * 2.2); co.y *= 1 - min(0.2, -co.z * 1.2)
    co.y *= 0.95
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > -0.012], context='VERTS'); bm.to_mesh(mask.data); bm.free()
for sx in (1, -1):
    e = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'EyeW', 'eyeW', segments=16, ring_count=10, radius=0.026, location=(0.045 * sx, -0.108, 1.745)); e.scale = (1.35, 0.45, 0.8); e.rotation_euler = (0, 0, -0.25 * sx)
    i = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'Iris', 'iris', segments=12, ring_count=8, radius=0.016, location=(0.043 * sx, -0.12, 1.743)); i.scale = (0.9, 0.4, 1.15)
    b = prim(bpy.ops.mesh.primitive_cube_add, 'Brow', 'hair', size=1, location=(0.048 * sx, -0.115, 1.785)); b.scale = (0.045, 0.008, 0.007); b.rotation_euler = (0, -0.3 * sx, 0)
band = prim(bpy.ops.mesh.primitive_torus_add, 'Band', 'red', major_radius=0.127, minor_radius=0.014, location=(0, 0.004, 1.79), rotation=(0.18, 0, 0))
plate = prim(bpy.ops.mesh.primitive_cube_add, 'BandPlate', 'armor', size=1, location=(0, -0.13, 1.797)); plate.scale = (0.07, 0.01, 0.03)
tails = []
for sx in (1, -1):
    t = prim(bpy.ops.mesh.primitive_cone_add, 'BandTail', 'red', vertices=6, radius1=0.02, radius2=0.004, depth=0.22, location=(0.03 * sx, 0.17, 1.74), rotation=(1.9, 0, 0.3 * sx)); t.scale = (1, 0.35, 1); tails.append(t)
# spiky anime hair: swept cones around the crown and a fringe over the band
spikes = []
import random; R = random.Random(7)
for i in range(26):
    a = i / 26 * math.tau; up = 0.5 + 0.5 * math.cos(a)
    length = 0.13 + R.random() * 0.09 + (0.06 if math.cos(a) > 0.2 else 0)
    pos = Vector((math.sin(a) * 0.095, math.cos(a) * 0.095, 1.79 + 0.035 + R.random() * 0.02))
    c = prim(bpy.ops.mesh.primitive_cone_add, 'Spike', 'hair', vertices=6, radius1=0.04, radius2=0.0, depth=length, location=pos)
    d = Vector((math.sin(a) * 1.1, math.cos(a) * 1.1 + 0.6, 0.55 + R.random() * 0.4)).normalized()
    c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d); c.location = pos + d * length * 0.35
    spikes.append(c)
for i in range(7):
    x = (i - 3) * 0.03
    c = prim(bpy.ops.mesh.primitive_cone_add, 'Fringe', 'hair', vertices=5, radius1=0.026, radius2=0.0, depth=0.09, location=(x, -0.1, 1.79))
    c.rotation_euler = (math.radians(200 + R.random() * 15), x * 4, 0); spikes.append(c)
cap = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'HairCap', 'hair', segments=24, ring_count=12, radius=0.132, location=(0, 0.01, 1.745)); 
bm = bmesh.new(); bm.from_mesh(cap.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 0.03 or (v.co.y < -0.06 and v.co.z < 0.07)], context='VERTS'); bm.to_mesh(cap.data); bm.free()
bpy.ops.object.select_all(action='DESELECT')
for o in spikes + [cap]: o.select_set(True)
bpy.context.view_layer.objects.active = cap; bpy.ops.object.join(); hair = cap; hair.name = 'Hair'
# shoulder pads, chest plate and forearm guards
gear = []
for sx in (1, -1):
    p = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'Pad', 'armor', segments=20, ring_count=10, radius=0.085, location=(0.2 * sx, 0, 1.47)); p.scale = (1.1, 1, 0.6); p.rotation_euler = (0, 0.5 * sx, 0); gear.append(('upperarm.' + ('L' if sx > 0 else 'R'), p))
    g = prim(bpy.ops.mesh.primitive_cylinder_add, 'Guard', 'armor', vertices=16, radius=0.052, depth=0.14, location=(0.385 * sx, -0.012, 1.1)); g.rotation_euler = (0, 0.44 * sx, 0); gear.append(('forearm.' + ('L' if sx > 0 else 'R'), g))
cp = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'ChestPlate', 'gi2', segments=24, ring_count=12, radius=0.15, location=(0, -0.075, 1.37)); cp.scale = (1.15, 0.42, 0.75); gear.append(('chest', cp))
knot = prim(bpy.ops.mesh.primitive_uv_sphere_add, 'Knot', 'red', segments=12, ring_count=8, radius=0.035, location=(0.09, -0.08, 1.07)); gear.append(('hips', knot))
for sx in (1, -1):
    tl = prim(bpy.ops.mesh.primitive_cube_add, 'SashTail', 'red', size=1, location=(0.1 * sx * 0.6 + 0.09, -0.1, 0.96)); tl.scale = (0.035, 0.008, 0.13); tl.rotation_euler = (0.15, 0, 0.12 * sx); gear.append(('hips', tl))
# katana
kat = []
grip = prim(bpy.ops.mesh.primitive_cylinder_add, 'Grip', 'wrap', vertices=10, radius=0.016, depth=0.24, location=(0, 0, 0)); kat.append(grip)
tsuba = prim(bpy.ops.mesh.primitive_cylinder_add, 'Tsuba', 'guard', vertices=20, radius=0.042, depth=0.012, location=(0, 0, 0.125)); kat.append(tsuba)
bme = bpy.data.meshes.new('blade'); bm = bmesh.new(); prof = []
N = 16
for i in range(N + 1):
    t = i / N; z = 0.13 + t * 0.78; curve = (t ** 2) * 0.05; w = 0.016 * (1 - t ** 3) + 0.002
    prof.append((curve - w * 0.4, z, w))
vs = []
for (cy, z, w) in prof:
    vs.append((bm.verts.new((0, cy + w, z)), bm.verts.new((0.004, cy - w * 0.2, z)), bm.verts.new((0, cy - w * 0.9, z)), bm.verts.new((-0.004, cy - w * 0.2, z))))
for a, b in zip(vs, vs[1:]):
    for k in range(4): bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
tip = bm.verts.new((0, prof[-1][0] + 0.01, 0.94))
for k in range(4): bm.faces.new((vs[-1][k], vs[-1][(k + 1) % 4], tip))
bm.to_mesh(bme); bm.free(); blade = bpy.data.objects.new('Blade', bme); scn.collection.objects.link(blade); blade.data.materials.append(M['blade']); kat.append(blade)
bpy.ops.object.select_all(action='DESELECT')
for o in kat: o.select_set(True)
bpy.context.view_layer.objects.active = grip; bpy.ops.object.join(); katana = grip; katana.name = 'Katana'

# ---------- skeleton ----------
arm = bpy.data.armatures.new('Rig'); rig = bpy.data.objects.new('Rig', arm); scn.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
B = {}
def bone(n, h, t, parent=None, conn=False):
    b = arm.edit_bones.new(n); b.head = h; b.tail = t
    if parent: b.parent = B[parent]; b.use_connect = conn
    b.align_roll(Vector((0, -1, 0))); B[n] = b; return b
bone('hips', (0, 0, 0.95), (0, 0, 1.1)); bone('spine', (0, 0, 1.1), (0, 0, 1.3), 'hips', True); bone('chest', (0, 0, 1.3), (0, 0, 1.5), 'spine', True)
bone('neck', (0, 0, 1.5), (0, 0, 1.62), 'chest', True); bone('head', (0, 0, 1.62), (0, 0, 1.9), 'neck', True)
for s, x in (('L', 1), ('R', -1)):
    bone(f'upperarm.{s}', (0.19 * x, 0, 1.45), (0.33 * x, 0, 1.21), 'chest'); bone(f'forearm.{s}', (0.33 * x, 0, 1.21), (0.42 * x, -0.02, 1.01), f'upperarm.{s}', True)
    bone(f'hand.{s}', (0.42 * x, -0.02, 1.01), (0.455 * x, -0.03, 0.92), f'forearm.{s}', True)
    bone(f'thigh.{s}', (0.1 * x, 0, 0.93), (0.11 * x, -0.01, 0.52), 'hips'); bone(f'shin.{s}', (0.11 * x, -0.01, 0.52), (0.11 * x, 0.02, 0.1), f'thigh.{s}', True)
    bone(f'foot.{s}', (0.11 * x, 0.02, 0.1), (0.11 * x, -0.12, 0.035), f'shin.{s}', True)
bpy.ops.object.mode_set(mode='OBJECT')
# body gets automatic (heat) weights; rigid parts follow single bones
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
def to_bone(o, bn):
    mw = o.matrix_world.copy(); o.parent = rig; o.parent_type = 'BONE'; o.parent_bone = bn; o.matrix_world = mw
for o in [head, mask, band, plate, hair] + tails + [ob for ob in bpy.data.objects if ob.name.startswith(('EyeW', 'Iris', 'Brow'))]: to_bone(o, 'head')
for bn, o in gear: to_bone(o, bn)
# katana in the right hand, edge forward, pointing ahead and slightly up in the guard stance
katana.location = (0, 0, 0); katana.rotation_euler = (0, 0, 0)
hb = rig.data.bones['hand.R']; hm = rig.matrix_world @ hb.matrix_local
katana.matrix_world = Matrix.Translation(hm @ Vector((0, 0.06, 0))) @ (hm.to_3x3() @ Euler((math.radians(-95), 0, 0)).to_matrix()).to_4x4()
to_bone(katana, 'hand.R')

# ---------- animations (30 fps), keyed as bone rotations; +X rotation swings a bone's tip forward ----------
PB = rig.pose.bones
for pb in PB: pb.rotation_mode = 'XYZ'
rig.animation_data_create()
def anim(name, keys, loop=True, hipsloc=None):
    act = bpy.data.actions.new(name); act.use_fake_user = True; rig.animation_data.action = act
    frames = sorted(keys)
    for f in frames:
        for pb in PB: pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
        for bn, r in keys[f].items():
            if bn == 'loc': PB['hips'].location = (r[0], r[2], -r[1]); continue  # world (x, back, up) -> hips bone space (x, up, forward)
            PB[bn].rotation_euler = r
        for pb in PB:
            pb.keyframe_insert('rotation_euler', frame=f, group=pb.name)
        PB['hips'].keyframe_insert('location', frame=f, group='hips')
    return act
def mirror(d):
    o = {}
    for k, v in d.items():
        if k.endswith('.L'): o[k[:-2] + '.R'] = (v[0], -v[1], -v[2])
        elif k.endswith('.R'): o[k[:-2] + '.L'] = (v[0], -v[1], -v[2])
        else: o[k] = v
    return o
GUARD = {'upperarm.R': (0.55, 0, -0.25), 'forearm.R': (1.0, 0, 0), 'hand.R': (0.2, 0, 0), 'upperarm.L': (0.15, 0, 0.2), 'forearm.L': (0.35, 0, 0)}
def pose(**kw):
    d = dict(GUARD); d.update({k.replace('_', '.'): v for k, v in kw.items()}); return d
# idle: breathing and a slow sway
anim('idle', {0: pose(chest=(0.02, 0, 0), loc=(0, 0, 0)), 30: pose(chest=(-0.03, 0, 0), head=(0.03, 0.05, 0), loc=(0, 0, 0.008)), 60: pose(chest=(0.02, 0, 0), loc=(0, 0, 0))})
# walk: two steps per cycle; knees lift on the forward swing, arms counter-swing
def walk(amp, knee, lean, bob, armamp, arm_bend, frames):
    k = {}
    n = frames
    for i in range(5):
        f = round(i * n / 4); ph = i / 4 * math.tau
        sL = math.sin(ph); cL = math.cos(ph)
        d = {
          'thigh.L': (sL * amp, 0, 0), 'thigh.R': (-sL * amp, 0, 0),
          'shin.L': (-max(0, cL) * knee - 0.05, 0, 0), 'shin.R': (-max(0, -cL) * knee - 0.05, 0, 0),
          'foot.L': (-sL * amp * 0.4 + max(0, cL) * 0.3, 0, 0), 'foot.R': (sL * amp * 0.4 + max(0, -cL) * 0.3, 0, 0),
          'spine': (lean, -sL * 0.08, 0), 'chest': (0.02, -sL * 0.12, 0), 'hips': (0, sL * 0.1, 0),
          'upperarm.L': (-sL * armamp, 0, 0.15), 'upperarm.R': (sL * armamp * 0.5 + 0.35, 0, -0.2), 'forearm.L': (arm_bend, 0, 0), 'forearm.R': (arm_bend + 0.6, 0, 0),
          'loc': (0, 0, -abs(sL) * 0.0 - (1 - abs(cL)) * 0 - bob * (abs(math.cos(ph)) )), }
        k[f] = d
    # extra in-between keys for knee lift (passing pose)
    return k
anim('walk', walk(0.5, 0.95, 0.06, 0.03, 0.4, 0.3, 24))
anim('run', walk(0.85, 1.6, 0.32, 0.06, 0.9, 1.2, 18))
# light combo: three slashes with anticipation, strike and follow-through
anim('slash1', {0: pose(), 3: pose(upperarm_R=(-1.9, 0.3, -0.9), forearm_R=(0.6, 0, 0), chest=(0, 0.45, 0), spine=(0, 0.15, 0)),
                7: pose(upperarm_R=(1.2, -0.3, 0.4), forearm_R=(0.15, 0, 0), chest=(0.15, -0.5, 0), spine=(0.1, -0.2, 0), thigh_R=(-0.3, 0, 0), thigh_L=(0.45, 0, 0), shin_L=(-0.5, 0, 0)),
                14: pose()}, loop=False)
anim('slash2', {0: pose(upperarm_R=(1.2, -0.3, 0.4), forearm_R=(0.15, 0, 0), chest=(0.15, -0.5, 0)), 3: pose(upperarm_R=(0.6, 0, 0.9), forearm_R=(1.6, 0, 0), chest=(0, -0.6, 0)),
                7: pose(upperarm_R=(0.8, 0, -1.3), forearm_R=(0.2, 0, 0), chest=(0.05, 0.55, 0), spine=(0.05, 0.2, 0), thigh_L=(0.4, 0, 0), shin_L=(-0.4, 0, 0)), 14: pose()}, loop=False)
anim('slash3', {0: pose(), 3: pose(upperarm_R=(0.9, 0, -0.2), forearm_R=(0.5, 0, 0), spine=(0.35, 0, 0), thigh_L=(0.6, 0, 0), thigh_R=(0.6, 0, 0), shin_L=(-1.2, 0, 0), shin_R=(-1.2, 0, 0), loc=(0, 0, -0.18)),
                8: pose(upperarm_R=(-2.6, 0, -0.3), forearm_R=(0.1, 0, 0), spine=(-0.15, 0, 0), thigh_L=(0.3, 0, 0), shin_L=(-0.6, 0, 0), loc=(0, 0, 0.22)), 16: pose()}, loop=False)
anim('heavy', {0: pose(), 6: pose(upperarm_R=(-2.8, 0, -0.2), upperarm_L=(-2.6, 0, 0.3), forearm_R=(0.3, 0, 0), forearm_L=(0.5, 0, 0), spine=(-0.25, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-0.9, 0, 0), thigh_R=(-0.2, 0, 0), loc=(0, 0, -0.05)),
               11: pose(upperarm_R=(1.4, 0, -0.1), upperarm_L=(1.3, 0, 0.1), forearm_R=(0.1, 0, 0), forearm_L=(0.2, 0, 0), spine=(0.6, 0, 0), thigh_L=(0.9, 0, 0), shin_L=(-1.0, 0, 0), thigh_R=(-0.5, 0, 0), loc=(0, 0, -0.22)),
               22: pose(upperarm_R=(1.0, 0, -0.1), spine=(0.4, 0, 0), thigh_L=(0.7, 0, 0), shin_L=(-0.9, 0, 0), loc=(0, 0, -0.15)), 30: pose()}, loop=False)
anim('dash', {0: pose(spine=(0.75, 0, 0), upperarm_R=(-0.8, 0, -0.3), upperarm_L=(-0.9, 0, 0.3), forearm_R=(0.4, 0, 0), thigh_L=(1.1, 0, 0), shin_L=(-1.6, 0, 0), thigh_R=(-0.3, 0, 0), shin_R=(-1.0, 0, 0), loc=(0, 0, -0.28)),
              10: pose(spine=(0.75, 0, 0), upperarm_R=(-0.8, 0, -0.3), upperarm_L=(-0.9, 0, 0.3), forearm_R=(0.4, 0, 0), thigh_L=(1.1, 0, 0), shin_L=(-1.6, 0, 0), thigh_R=(-0.3, 0, 0), shin_R=(-1.0, 0, 0), loc=(0, 0, -0.28))})
anim('blast', {0: pose(), 6: pose(upperarm_R=(0.2, 0, 0.6), upperarm_L=(0.2, 0, -0.6), forearm_R=(1.9, 0, 0), forearm_L=(1.9, 0, 0), chest=(0, 0.6, 0), spine=(-0.1, 0.2, 0), thigh_L=(0.3, 0, 0), shin_L=(-0.5, 0, 0)),
               11: pose(upperarm_R=(1.45, 0, 0.35), upperarm_L=(1.45, 0, -0.35), forearm_R=(0.1, 0, 0), forearm_L=(0.1, 0, 0), hand_R=(-0.9, 0, 0), hand_L=(-0.9, 0, 0), chest=(0.1, -0.15, 0), spine=(0.15, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-0.6, 0, 0), thigh_R=(-0.35, 0, 0)),
               22: pose(upperarm_R=(1.4, 0, 0.35), upperarm_L=(1.4, 0, -0.35), forearm_R=(0.1, 0, 0), forearm_L=(0.1, 0, 0), hand_R=(-0.9, 0, 0), hand_L=(-0.9, 0, 0)), 30: pose()}, loop=False)
anim('hit', {0: pose(), 3: pose(spine=(-0.35, 0, 0), chest=(-0.2, 0.15, 0), head=(-0.3, 0, 0), upperarm_L=(-0.5, 0, 0.6), loc=(0, 0, -0.02)), 12: pose()}, loop=False)
anim('death', {0: pose(), 8: pose(spine=(-0.4, 0, 0), head=(-0.4, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-1.4, 0, 0), thigh_R=(0.4, 0, 0), shin_R=(-1.2, 0, 0), upperarm_L=(-0.6, 0, 0.7), loc=(0, 0, -0.35)),
               20: pose(hips=(-1.45, 0, 0), thigh_L=(0.2, 0, 0), shin_L=(-0.3, 0, 0), upperarm_L=(-0.3, 0, 1.2), upperarm_R=(-0.3, 0, -1.0), loc=(0, 0.15, -0.72))}, loop=False)
anim('awaken', {0: pose(), 10: pose(upperarm_R=(0.3, 0, -1.2), upperarm_L=(0.3, 0, 1.2), forearm_R=(0.8, 0, 0), forearm_L=(0.8, 0, 0), spine=(-0.2, 0, 0), head=(-0.35, 0, 0), thigh_L=(0.2, 0, 0.25), thigh_R=(0.2, 0, -0.25), shin_L=(-0.4, 0, 0), shin_R=(-0.4, 0, 0), loc=(0, 0, -0.08)),
                26: pose(upperarm_R=(0.3, 0, -1.2), upperarm_L=(0.3, 0, 1.2), forearm_R=(0.8, 0, 0), forearm_L=(0.8, 0, 0), spine=(-0.2, 0, 0), head=(-0.35, 0, 0), loc=(0, 0, -0.08)), 36: pose()}, loop=False)
rig.animation_data.action = bpy.data.actions['idle']
for pb in PB: pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_apply=True, export_yup=True, export_skins=True, export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True)
print('EXPORTED', OUT, [a.name for a in bpy.data.actions])
