# The armoured ninja for Dojo World's realistic look, built and textured entirely in Blender:
#   - a sculpted undersuit (Skin modifier + subdivision) on the same skeleton as the anime ninja (ninja_rig.py)
#   - bevelled, solidified armour plates: chest, segmented abdomen, layered pauldrons, bracers, tassets, knee guards,
#     greaves, a horned mask with glowing eye slits, cowl and scarf, belt, back sheath and katana
#   - one UV atlas for the whole character, with every material baked into it from procedural Blender shaders:
#     colour (with edge wear on plate edges and grime in cavities), tangent-space normals (panel lines, scratches,
#     cloth weave, leather creases), roughness, metalness, ambient occlusion and a glow mask for the energy lines
# Output: a GLB (one skinned mesh, 12 animations) plus albedo / normal / orm / glow JPEGs next to it.
# Usage: python ninja_armored.py -- out_dir [atlas_size]
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix, Euler
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ninja_rig import make_skeleton, add_animations

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/hero'; SIZE = int(args[1]) if len(args) > 1 else 2048
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.fps = 30
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 16

TYPES = ['cloth', 'leather', 'armor', 'hair', 'blade', 'glow']
MAT = {t: bpy.data.materials.new(t) for t in TYPES}
parts = []   # (object, bone or None for the skinned body)

def finish(o, mtype, bone=None, mods=()):
    for m in mods:
        kind, kw = m
        md = o.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(md, k, v)
    bpy.context.view_layer.objects.active = o
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    o.data.materials.clear(); o.data.materials.append(MAT[mtype])
    for p in o.data.polygons: p.use_smooth = True
    parts.append((o, bone)); return o
def act(): return bpy.context.active_object
def keep(o, test):  # delete vertices that fail a test in object space
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not test(v.co)], context='VERTS'); bm.to_mesh(o.data); bm.free()
def cut(o, co, no):  # slice the mesh with a plane and remove everything on the side the normal points to (clean, straight edges)
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Vector(co), plane_no=Vector(no), clear_outer=True)
    bm.to_mesh(o.data); bm.free()
SOLID = lambda t: ('SOLIDIFY', dict(thickness=t, offset=1.0, use_even_offset=True))
BEVEL = lambda w, s=2: ('BEVEL', dict(width=w, segments=s, limit_method='ANGLE', angle_limit=math.radians(35)))
SUB = lambda n: ('SUBSURF', dict(levels=n, render_levels=n))
def seg_cone(a, b, r1, r2, verts=20):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = act(); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); return o
def apply_tf(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

# ---------- undersuit body ----------
J = {'pelvis': ((0, 0, 0.98), (0.165, 0.115)), 'waist': ((0, 0, 1.13), (0.14, 0.098)), 'chest': ((0, 0, 1.33), (0.19, 0.125)), 'neck': ((0, 0, 1.52), (0.065, 0.065)), 'neckT': ((0, 0, 1.6), (0.06, 0.06))}
for s, x in (('L', 1), ('R', -1)):
    J.update({f'sh{s}': ((0.2 * x, 0, 1.45), (0.072, 0.072)), f'el{s}': ((0.33 * x, 0.0, 1.21), (0.056, 0.056)), f'wr{s}': ((0.42 * x, -0.02, 1.01), (0.044, 0.044)),
              f'hp{s}': ((0.1 * x, 0, 0.93), (0.115, 0.115)), f'kn{s}': ((0.11 * x, -0.01, 0.52), (0.08, 0.08)), f'an{s}': ((0.11 * x, 0.02, 0.1), (0.054, 0.054)), f'to{s}': ((0.11 * x, -0.12, 0.035), (0.052, 0.034))})
E = [('pelvis', 'waist'), ('waist', 'chest'), ('chest', 'neck'), ('neck', 'neckT')]
for s in 'LR': E += [('chest', f'sh{s}'), (f'sh{s}', f'el{s}'), (f'el{s}', f'wr{s}'), ('pelvis', f'hp{s}'), (f'hp{s}', f'kn{s}'), (f'kn{s}', f'an{s}'), (f'an{s}', f'to{s}')]
names = list(J); me = bpy.data.meshes.new('body'); me.from_pydata([J[n][0] for n in names], [(names.index(a), names.index(b)) for a, b in E], [])
body = bpy.data.objects.new('Hero', me); scn.collection.objects.link(body)
sk = body.modifiers.new('skin', 'SKIN'); sk.use_smooth_shade = True; sk.branch_smoothing = 0.6
for i, n in enumerate(names): body.data.skin_vertices[0].data[i].radius = J[n][1]
body.data.skin_vertices[0].data[0].use_root = True
ss = body.modifiers.new('sub', 'SUBSURF'); ss.levels = 2
bpy.context.view_layer.objects.active = body
bpy.ops.object.modifier_apply(modifier='skin'); bpy.ops.object.modifier_apply(modifier='sub')
for t in TYPES: body.data.materials.append(MAT[t])
for p in body.data.polygons:
    p.use_smooth = True; c = p.center
    p.material_index = TYPES.index('leather') if (abs(c.x) > 0.385 and c.z < 1.05) or c.z < 0.17 else TYPES.index('cloth')

rig = make_skeleton(scn)
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')

# ---------- head: hood, horned mask with glowing eye slits, spiky hair ----------
def head_shape(co):
    if co.z < 0: co.z *= 1.22; co.x *= 1 - min(0.3, -co.z * 2.0); co.y *= 1 - min(0.18, -co.z * 1.1)
    co.y *= 0.95
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=28, radius=0.128, location=(0, 0, 1.73)); hood = act()
for v in hood.data.vertices: head_shape(v.co)
finish(hood, 'cloth', 'head')
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=28, radius=0.134, location=(0, 0, 1.73)); mask = act()
for v in mask.data.vertices: head_shape(v.co)
cut(mask, (0, -0.035, 0), (0, 1, 0)); cut(mask, (0, 0, 0.08), (0, 0, 1))
finish(mask, 'armor', 'head', [SOLID(0.007), BEVEL(0.0025)])
for sx in (1, -1):
    h = seg_cone((0.05 * sx, -0.1, 1.8), (0.095 * sx, -0.02, 1.95), 0.022, 0.002, 12); apply_tf(h); finish(h, 'armor', 'head', [BEVEL(0.002)])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.043 * sx, -0.132, 1.742)); e = act(); e.scale = (0.05, 0.012, 0.011); e.rotation_euler = (0, -0.28 * sx, 0); apply_tf(e)
    finish(e, 'glow', 'head', [BEVEL(0.003, 2)])
import random; R = random.Random(11); spikes = []
for i in range(24):
    a = i / 24 * math.tau
    if math.cos(a) < -0.55: continue  # leave the face clear
    length = 0.11 + R.random() * 0.08 + (0.05 if math.cos(a) > 0.2 else 0)
    pos = Vector((math.sin(a) * 0.09, math.cos(a) * 0.09, 1.81 + R.random() * 0.02))
    d = Vector((math.sin(a) * 1.0, math.cos(a) * 1.1 + 0.7, 0.6 + R.random() * 0.4)).normalized()
    c = seg_cone(pos, pos + d * length, 0.034, 0.0, 6); apply_tf(c); finish(c, 'hair', 'head')
# cowl round the neck and two scarf tails down the back
bpy.ops.mesh.primitive_torus_add(major_radius=0.08, minor_radius=0.03, major_segments=32, minor_segments=12, location=(0, 0.005, 1.58)); cowl = act(); cowl.scale = (1.05, 1.0, 0.9); apply_tf(cowl); finish(cowl, 'cloth', 'neck')
for sx in (1, -1):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.04 * sx, 0.14, 1.36)); t = act(); t.scale = (0.055, 0.012, 0.36); t.rotation_euler = (-0.12, 0.08 * sx, 0.05 * sx); apply_tf(t)
    finish(t, 'cloth', 'chest', [SUB(1)])

# ---------- torso armour ----------
bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.2, location=(0, -0.035, 1.37)); cp = act(); cp.scale = (1.02, 0.5, 0.76); apply_tf(cp)
cut(cp, (0, -0.035, 0), (0, 1, 0))
finish(cp, 'armor', 'chest', [SOLID(0.014), BEVEL(0.004, 3)])
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.135, 1.37)); ridge = act(); ridge.scale = (0.022, 0.02, 0.17); apply_tf(ridge); finish(ridge, 'armor', 'chest', [BEVEL(0.008, 3)])
for k, z in enumerate((1.25, 1.19, 1.13)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.15 - k * 0.006, depth=0.05, location=(0, 0, z)); ab = act(); ab.scale = (1.0, 0.78, 1); apply_tf(ab)
    cut(ab, (0, -0.02, 0), (0, 1, 0))
    finish(ab, 'armor', 'spine', [SOLID(0.01), BEVEL(0.004, 2)])
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.168, depth=0.065, location=(0, 0, 1.03)); belt = act(); belt.scale = (1, 0.82, 1); apply_tf(belt)
cut(belt, (0, 0, 0.03), (0, 0, 1)); cut(belt, (0, 0, -0.03), (0, 0, -1))
finish(belt, 'leather', 'hips', [SOLID(0.012), BEVEL(0.003)])
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.152, 1.03)); bk = act(); bk.scale = (0.07, 0.025, 0.06); apply_tf(bk); finish(bk, 'armor', 'hips', [BEVEL(0.006, 3)])
for sx in (1, -1):  # tassets over the upper thighs
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.12, depth=0.2, location=(0.11 * sx, 0.0, 0.86)); ts = act(); ts.scale = (1.0, 0.9, 1); apply_tf(ts)
    cut(ts, (0, -0.03, 0), (0, 1, 0)); cut(ts, (-0.06 * sx, 0, 0), (-sx, 0, 0))
    finish(ts, 'armor', 'thigh.' + ('L' if sx > 0 else 'R'), [SOLID(0.009), BEVEL(0.004)])

# ---------- arms ----------
for sx, s in ((1, 'L'), (-1, 'R')):
    for k in range(3):  # layered pauldron plates
        r = 0.105 - k * 0.012
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=r, location=(0.215 * sx, 0, 1.48 - k * 0.045)); pd = act(); pd.scale = (1.1, 1.05, 0.7); pd.rotation_euler = (0, 0.45 * sx, 0); apply_tf(pd)
        cut(pd, (0, 0, -0.01), (0, 0, -1)); cut(pd, (-0.03 * sx, 0, 0), (-sx, 0, 0))
        finish(pd, 'armor', 'upperarm.' + s, [SOLID(0.01), BEVEL(0.004, 2)])
    br = seg_cone((0.335 * sx, 0.0, 1.19), (0.41 * sx, -0.018, 1.04), 0.062, 0.052, 24); apply_tf(br); finish(br, 'armor', 'forearm.' + s, [SOLID(0.006), BEVEL(0.003)])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.428 * sx, -0.04, 0.975)); kn = act(); kn.scale = (0.045, 0.022, 0.04); apply_tf(kn); finish(kn, 'armor', 'hand.' + s, [BEVEL(0.008, 3)])

# ---------- legs ----------
for sx, s in ((1, 'L'), (-1, 'R')):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=0.075, location=(0.11 * sx, -0.055, 0.52)); kg = act(); kg.scale = (0.95, 0.7, 1.1); apply_tf(kg)
    cut(kg, (0, -0.01, 0), (0, 1, 0))
    finish(kg, 'armor', 'shin.' + s, [SOLID(0.008), BEVEL(0.003)])
    gr = seg_cone((0.11 * sx, -0.005, 0.46), (0.11 * sx, 0.02, 0.17), 0.083, 0.064, 28); apply_tf(gr)
    cut(gr, (0, 0.0, 0), (0, 1, 0))
    finish(gr, 'armor', 'shin.' + s, [SOLID(0.007), BEVEL(0.003)])
    cuff = seg_cone((0.11 * sx, 0.02, 0.17), (0.11 * sx, 0.02, 0.1), 0.066, 0.064, 24); apply_tf(cuff); finish(cuff, 'leather', 'shin.' + s, [SOLID(0.006)])

# ---------- back sheath and katana ----------
sh = seg_cone((0.2, 0.17, 1.05), (-0.22, 0.15, 1.62), 0.026, 0.022, 16); apply_tf(sh); finish(sh, 'leather', 'chest')
sd = (Vector((-0.22, 0.15, 1.62)) - Vector((0.2, 0.17, 1.05))).normalized()
for p in (Vector((0.2, 0.17, 1.05)), Vector((-0.22, 0.15, 1.62))):
    cap = seg_cone(p - sd * 0.025, p + sd * 0.025, 0.031, 0.031, 16); apply_tf(cap); finish(cap, 'armor', 'chest', [BEVEL(0.004)])
grip = seg_cone((0, 0, -0.12), (0, 0, 0.12), 0.017, 0.017, 12); tsuba = None
bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.045, depth=0.012, location=(0, 0, 0.125)); tsuba = act()
bme = bpy.data.meshes.new('blade'); bm = bmesh.new(); prof = []
for i in range(17):
    t = i / 16; prof.append(((t ** 2) * 0.05 - (0.017 * (1 - t ** 3) + 0.002) * 0.4, 0.13 + t * 0.8, 0.017 * (1 - t ** 3) + 0.002))
vs = [(bm.verts.new((0, cy + w, z)), bm.verts.new((0.004, cy - w * 0.2, z)), bm.verts.new((0, cy - w * 0.9, z)), bm.verts.new((-0.004, cy - w * 0.2, z))) for (cy, z, w) in prof]
for a, b in zip(vs, vs[1:]):
    for k in range(4): bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
tip = bm.verts.new((0, prof[-1][0] + 0.01, 0.95))
for k in range(4): bm.faces.new((vs[-1][k], vs[-1][(k + 1) % 4], tip))
bm.to_mesh(bme); bm.free(); blade = bpy.data.objects.new('Blade', bme); scn.collection.objects.link(blade)
hb = rig.data.bones['hand.R']; hm = rig.matrix_world @ hb.matrix_local
place = Matrix.Translation(hm @ Vector((0, 0.06, 0))) @ (hm.to_3x3() @ Euler((math.radians(-95), 0, 0)).to_matrix()).to_4x4()
for o, mt in ((grip, 'leather'), (tsuba, 'armor'), (blade, 'blade')):
    o.matrix_world = place @ o.matrix_world; bpy.context.view_layer.objects.active = o; apply_tf(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); finish(o, mt, 'hand.R')

# ---------- join: rigid parts follow one bone each, the undersuit keeps its automatic weights ----------
for o, bn in parts:
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    vg = o.vertex_groups.new(name=bn); vg.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
bpy.ops.object.select_all(action='DESELECT')
for o, _ in parts: o.select_set(True)
body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
hero = body
print('POLYS', len(hero.data.polygons))

# ---------- one UV atlas ----------
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- procedural bake shaders ----------
OUTS = {}
def build(mtype):
    m = MAT[mtype]; m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    def N(kind, **inp):
        n = nt.nodes.new(kind)
        for k, v in inp.items():
            if k.startswith('_'): setattr(n, k[1:], v); continue
            if hasattr(v, 'is_output'): L(v, n.inputs[k])
            else: n.inputs[k].default_value = v
        return n
    def mrange(x, a, b, c=0.0, d=1.0): return N('ShaderNodeMapRange', Value=x, **{'From Min': a, 'From Max': b, 'To Min': c, 'To Max': d}).outputs[0]
    def _mixn(dtype, a, b, f, ia, ib, out):
        n = nt.nodes.new('ShaderNodeMix'); n.data_type = dtype
        for i, v in ((0, f), (ia, a), (ib, b)):
            if hasattr(v, 'is_output'): L(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[out]
    def mix(a, b, f): return _mixn('RGBA', a, b, f, 6, 7, 2)   # colour sockets of the Mix node
    def mixf(a, b, f): return _mixn('FLOAT', a, b, f, 2, 3, 0)
    def _math(op, a, b):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b)):
            if hasattr(v, 'is_output'): L(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[0]
    geo = N('ShaderNodeNewGeometry'); tc = N('ShaderNodeTexCoord'); obj = tc.outputs['Object']
    ao = N('ShaderNodeAmbientOcclusion', Distance=0.06, _samples=16).outputs['AO']
    point = geo.outputs['Pointiness']
    n1 = N('ShaderNodeTexNoise', Vector=obj, Scale=18.0, Detail=6.0).outputs['Fac']
    n2 = N('ShaderNodeTexNoise', Vector=obj, Scale=70.0, Detail=4.0).outputs['Fac']
    grime = mrange(ao, 0.35, 0.95, 1.0, 0.0)                       # 1 in cavities
    if mtype == 'armor':
        wear = _math('MULTIPLY', mrange(point, 0.535, 0.6), mrange(n1, 0.5, 0.65))  # exposed edges, broken up by noise
        scr = mrange(N('ShaderNodeTexNoise', Vector=N('ShaderNodeMapping', Vector=obj, Scale=(160.0, 6.0, 6.0)).outputs[0], Scale=4.0, Detail=2.0).outputs['Fac'], 0.62, 0.7)
        base = mix(mix((0.045, 0.05, 0.07, 1), (0.075, 0.07, 0.1, 1), n1), (0.42, 0.43, 0.47, 1), wear)
        base = mix(base, (0.03, 0.028, 0.03, 1), _math('MULTIPLY', grime, 0.7))
        rough = mixf(mixf(0.34, 0.22, wear), 0.72, grime); rough = _math('ADD', rough, _math('MULTIPLY', scr, -0.1))
        metal = mixf(1.0, 0.4, grime)
        vor = N('ShaderNodeTexVoronoi', Vector=obj, Scale=11.0, _feature='DISTANCE_TO_EDGE').outputs['Distance']
        lines = _math('MULTIPLY', mrange(vor, 0.006, 0.0), mrange(N('ShaderNodeTexNoise', Vector=obj, Scale=5.0).outputs['Fac'], 0.5, 0.56))  # sparse energy circuit lines
        glow = _math('MULTIPLY', lines, mrange(point, 0.5, 0.49, 1.0, 0.0))
        height = _math('ADD', _math('MULTIPLY', lines, -0.6), _math('ADD', _math('MULTIPLY', scr, -0.3), _math('MULTIPLY', n2, 0.15)))
        bump_s = 0.25
    elif mtype == 'cloth':
        weave = _math('MULTIPLY', N('ShaderNodeTexWave', Vector=obj, Scale=260.0, _wave_type='BANDS', _bands_direction='X').outputs['Fac'], N('ShaderNodeTexWave', Vector=obj, Scale=260.0, _wave_type='BANDS', _bands_direction='Y').outputs['Fac'])
        dust = _math('MULTIPLY', mrange(geo.outputs['Position'] if False else N('ShaderNodeSeparateXYZ', Vector=obj).outputs['Z'], 0.6, 0.05), mrange(n1, 0.3, 0.7))
        base = mix(mix((0.03, 0.032, 0.055, 1), (0.05, 0.05, 0.08, 1), n1), (0.35, 0.29, 0.22, 1), _math('MULTIPLY', dust, 0.45))
        base = mix(base, (0.015, 0.015, 0.02, 1), _math('MULTIPLY', grime, 0.6))
        rough = mixf(0.88, 0.97, dust); metal = 0.0; glow = 0.0
        height = _math('ADD', _math('MULTIPLY', weave, 0.25), _math('MULTIPLY', n1, 0.3)); bump_s = 0.35
    elif mtype == 'leather':
        crease = mrange(N('ShaderNodeTexVoronoi', Vector=obj, Scale=45.0, _feature='DISTANCE_TO_EDGE').outputs['Distance'], 0.0, 0.05)
        wear = _math('MULTIPLY', mrange(point, 0.52, 0.58), mrange(n1, 0.4, 0.6))
        base = mix(mix((0.06, 0.042, 0.03, 1), (0.1, 0.07, 0.05, 1), n1), (0.22, 0.16, 0.11, 1), wear)
        base = mix(base, (0.02, 0.015, 0.012, 1), _math('MULTIPLY', grime, 0.6))
        rough = mixf(mixf(0.62, 0.45, wear), 0.85, grime); metal = 0.0; glow = 0.0
        height = _math('ADD', _math('MULTIPLY', crease, 0.4), _math('MULTIPLY', n2, 0.2)); bump_s = 0.3
    elif mtype == 'hair':
        strands = N('ShaderNodeTexNoise', Vector=N('ShaderNodeMapping', Vector=obj, Scale=(90.0, 90.0, 4.0)).outputs[0], Scale=3.0).outputs['Fac']
        base = mix((0.015, 0.014, 0.022, 1), (0.05, 0.045, 0.07, 1), strands); rough = 0.5; metal = 0.0
        glow = mrange(N('ShaderNodeSeparateXYZ', Vector=obj).outputs['Z'], 1.9, 1.98)  # faint glow at the tips
        height = strands; bump_s = 0.3
    elif mtype == 'blade':
        base = (0.8, 0.82, 0.86, 1); rough = mixf(0.18, 0.3, n2); metal = 1.0
        glow = mrange(point, 0.53, 0.6); height = n2; bump_s = 0.05
    else:  # glow: the eye slits
        base = (0.05, 0.05, 0.08, 1); rough = 0.3; metal = 0.0; glow = 1.0; height = 0.0; bump_s = 0.0
    bump = N('ShaderNodeBump', Strength=min(1.0, bump_s * 2.2), Distance=0.004)
    if hasattr(height, 'is_output'): L(height, bump.inputs['Height'])
    bsdf = N('ShaderNodeBsdfPrincipled')
    for k, v in (('Base Color', base), ('Roughness', rough), ('Metallic', metal)):
        if hasattr(v, 'is_output'): L(v, bsdf.inputs[k])
        else: bsdf.inputs[k].default_value = v
    L(bump.outputs['Normal'], bsdf.inputs['Normal'])
    em = N('ShaderNodeEmission'); out = N('ShaderNodeOutputMaterial'); img = N('ShaderNodeTexImage'); nt.nodes.active = img
    OUTS[mtype] = dict(nt=nt, bsdf=bsdf, em=em, out=out, img=img, base=base, rough=rough, metal=metal, glow=glow)
for t in TYPES: build(t)

def set_pass(kind, image):
    for t, o in OUTS.items():
        nt, L = o['nt'], o['nt'].links.new
        for l in list(o['out'].inputs['Surface'].links): nt.links.remove(l)
        for l in list(o['em'].inputs['Color'].links): nt.links.remove(l)
        o['img'].image = image; nt.nodes.active = o['img']
        if kind in ('NORMAL', 'AO'): L(o['bsdf'].outputs[0], o['out'].inputs['Surface']); continue
        v = o[kind]
        if hasattr(v, 'is_output'): L(v, o['em'].inputs['Color'])
        else: o['em'].inputs['Color'].default_value = (v, v, v, 1) if isinstance(v, float) else v
        L(o['em'].outputs[0], o['out'].inputs['Surface'])
bpy.ops.object.select_all(action='DESELECT'); hero.select_set(True); bpy.context.view_layer.objects.active = hero
scn.render.bake.margin = 12
world = bpy.data.worlds.new('w'); scn.world = world; world.light_settings.distance = 0.12  # AO only sees nearby parts
for kind, btype, color in (('base', 'EMIT', 'sRGB'), ('rough', 'EMIT', 'Non-Color'), ('metal', 'EMIT', 'Non-Color'), ('glow', 'EMIT', 'Non-Color'), ('NORMAL', 'NORMAL', 'Non-Color'), ('AO', 'AO', 'Non-Color')):
    im = bpy.data.images.new(kind, SIZE, SIZE); im.colorspace_settings.name = color
    set_pass(kind, im)
    if btype == 'NORMAL': scn.render.bake.normal_space = 'TANGENT'
    bpy.ops.object.bake(type=btype)
    im.filepath_raw = os.path.join(OUT, f'_{kind}.png'); im.file_format = 'PNG'; im.save()
    print('BAKED', kind)

# ---------- export: one material, the skeleton and the 12 actions ----------
final = bpy.data.materials.new('hero'); hero.data.materials.clear(); hero.data.materials.append(final)
for p in hero.data.polygons: p.material_index = 0
add_animations(rig)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'ninja-armored.glb'), export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_apply=True, export_yup=True, export_skins=True, export_tangents=True, export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True)
print('EXPORTED', OUT)
