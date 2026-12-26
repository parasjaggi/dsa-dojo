# The armoured hero for Dojo World's realistic look (version 2), modelled, rigged, textured and animated in Blender.
#   - an anatomical undersuit: chest, ribcage, waist, glutes, deltoids, biceps, forearms, thighs, calves, heels and
#     hands with four two-joint fingers and a thumb (Skin modifier joints shaped like muscles, then subdivided)
#   - angular armour like a game hero: a faceted V-keel chest plate and back plate, faceted abdomen bands, layered
#     pauldrons, three-lame gauntlets with knuckle plates, a faceted horned helmet with a crest and visor slits,
#     tassets, knee guards and greaves; facets keep crisp highlights through edge splits and bevels
#   - cloth that moves: scarf tails, sash tails, helmet ribbons and a ponytail of hair cards, each skinned to a
#     spring-bone chain that the game simulates (hero_rig.py)
#   - three 2K texture sets instead of one: body (undersuit, gloves, belt, cloth), armour and head, each baked from
#     procedural Blender shaders: colour with edge wear and grime, tangent normals, roughness, metalness, AO and glow
#   - the mesh is split into materials by surface (cloth, leather, armour, blade, hair, glow) so the game can give
#     cloth a sheen, metal a brushed anisotropic highlight and leather a clear coat
# Output: ninja-armored.glb (skinned, 15 animations) and bake PNGs. Usage: blender python ninja_armored.py -- out_dir [size]
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Matrix, Euler
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hero_rig import make_skeleton_v2, add_animations_v2, SPRING, FINGERS, chain_bones, spring_bone_names, finger_bone_names

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/hero'; SIZE = int(args[1]) if len(args) > 1 else 2048
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.fps = 30
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 16

TYPES = ['cloth', 'leather', 'armor', 'hair', 'blade', 'glow', 'accent', 'skin', 'eye', 'iris']
REGIONS = ['body', 'armor', 'head']
MAT = {}
def mat(region, mtype):
    k = f'{region}.{mtype}'
    if k not in MAT: MAT[k] = bpy.data.materials.new(k)
    return MAT[k]
HEAD_BONES = {'head', 'neck'} | {b for c in ('ribbon.L', 'ribbon.R', 'hair.C') for b in chain_bones(c)}
def region_of(mtype, bone):
    if bone in HEAD_BONES: return 'head'
    return 'armor' if mtype in ('armor', 'blade', 'glow') else 'body'
parts = []   # (object, {bone: weight} or a bone name)

def finish(o, mtype, bone=None, mods=(), smooth=True, region=None):
    for kind, kw in mods:
        md = o.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(md, k, v)
    bpy.context.view_layer.objects.active = o
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)
    o.data.materials.clear(); o.data.materials.append(mat(region or region_of(mtype, bone if isinstance(bone, str) else None), mtype))
    for p in o.data.polygons: p.use_smooth = smooth
    parts.append((o, bone)); return o
def act(): return bpy.context.active_object
def cut(o, co, no):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Vector(co), plane_no=Vector(no), clear_outer=True)
    bm.to_mesh(o.data); bm.free()
SOLID = lambda t: ('SOLIDIFY', dict(thickness=t, offset=1.0, use_even_offset=True))
BEVEL = lambda w, s=2: ('BEVEL', dict(width=w, segments=s, limit_method='ANGLE', angle_limit=math.radians(35)))
SUB = lambda n: ('SUBSURF', dict(levels=n, render_levels=n))
FACET = ('EDGE_SPLIT', dict(split_angle=math.radians(22)))
def seg_cone(a, b, r1, r2, verts=20):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = act(); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); return o
def apply_tf(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
def surface(name, fn, nu, nv, center):
    """A grid surface p = fn(u in -1..1, v in 0..1), with faces turned to point away from `center` (a function of p)."""
    bm = bmesh.new(); V = [[bm.verts.new(fn(-1 + 2 * i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            f = bm.faces.new((V[i][j], V[i + 1][j], V[i + 1][j + 1], V[i][j + 1])); f.normal_update()
            c = f.calc_center_median()
            if f.normal.dot(c - Vector(center(c))) < 0: f.normal_flip()
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o); return o
def strip(name, pts, width, side, twist=0.0, taper=0.6, rows=6):
    """A flat cloth strip along a polyline, `width` wide across `side`, subdivided along its length."""
    P = [Vector(p) for p in pts]; S = Vector(side).normalized(); seg = []
    for i in range(len(P) - 1):
        for r in range(rows): seg.append((i, r / rows))
    seg.append((len(P) - 2, 1.0))
    bm = bmesh.new(); rowsV = []
    for k, (i, f) in enumerate(seg):
        c = P[i].lerp(P[i + 1], f); s = k / (len(seg) - 1); w = width * (1 - taper * s) / 2
        ax = S.copy(); ax.rotate(Matrix.Rotation(twist * s, 3, (P[i + 1] - P[i]).normalized()))
        rowsV.append((bm.verts.new(c - ax * w), bm.verts.new(c + ax * w)))
    for a, b in zip(rowsV, rowsV[1:]): bm.faces.new((a[0], a[1], b[1], b[0]))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o); return o
def chain_weights(o, chain):
    """Weights for a strip or card that follows a spring chain: each vertex blends the two nearest chain bones."""
    pts = [Vector(p) for p in SPRING[chain][1]]; bones = chain_bones(chain); W = {}
    for v in o.data.vertices:
        best = None
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]; d = b - a; f = max(0.0, min(1.0, (v.co - a).dot(d) / d.length_squared))
            dist = (a + d * f - v.co).length
            if best is None or dist < best[0]: best = (dist, i + f)
        s = best[1]; w = {}
        for i, bn in enumerate(bones):
            w[bn] = max(0.0, 1 - abs(s - (i + 0.5)))
        if s < 0.5: w = {bones[0]: 1.0}
        if s > len(bones) - 0.5: w = {bones[-1]: 1.0}
        tot = sum(w.values()) or 1
        for bn, x in w.items():
            if x > 0: W.setdefault(bn, []).append((v.index, x / tot))
    return W

# ---------- undersuit body: joints shaped like muscle groups ----------
J = {'pelvis': ((0, 0, 0.98), 0.158), 'waist': ((0, 0, 1.11), 0.128), 'ribs': ((0, -0.004, 1.23), 0.152), 'chest': ((0, -0.012, 1.35), 0.178),
     'upchest': ((0, -0.004, 1.44), 0.165), 'neck': ((0, 0.005, 1.53), 0.06), 'neckT': ((0, 0.005, 1.61), 0.056)}
for s, x in (('L', 1), ('R', -1)):
    J.update({f'sh{s}': ((0.19 * x, 0, 1.455), 0.07), f'dl{s}': ((0.235 * x, 0.0, 1.4), 0.068), f'bi{s}': ((0.272 * x, -0.004, 1.31), 0.058),
              f'el{s}': ((0.33 * x, 0, 1.21), 0.046), f'fa{s}': ((0.36 * x, -0.008, 1.14), 0.051), f'wr{s}': ((0.415 * x, -0.02, 1.015), 0.035),
              f'gl{s}': ((0.075 * x, 0.055, 0.93), 0.085),
              f'hp{s}': ((0.1 * x, 0, 0.92), 0.105), f'th{s}': ((0.104 * x, -0.008, 0.78), 0.095), f'tl{s}': ((0.108 * x, -0.012, 0.63), 0.08),
              f'kn{s}': ((0.11 * x, -0.01, 0.52), 0.064), f'ca{s}': ((0.11 * x, 0.012, 0.4), 0.068), f'sl{s}': ((0.11 * x, 0.015, 0.24), 0.05),
              f'an{s}': ((0.11 * x, 0.02, 0.1), 0.043), f'he{s}': ((0.11 * x, 0.055, 0.045), 0.04), f'to{s}': ((0.11 * x, -0.125, 0.035), 0.038)})
E = [('pelvis', 'waist'), ('waist', 'ribs'), ('ribs', 'chest'), ('chest', 'upchest'), ('upchest', 'neck'), ('neck', 'neckT')]
for s in 'LR':
    E += [('upchest', f'sh{s}'), (f'sh{s}', f'dl{s}'), (f'dl{s}', f'bi{s}'), (f'bi{s}', f'el{s}'), (f'el{s}', f'fa{s}'), (f'fa{s}', f'wr{s}'),
          ('pelvis', f'gl{s}'), ('pelvis', f'hp{s}'), (f'hp{s}', f'th{s}'), (f'th{s}', f'tl{s}'), (f'tl{s}', f'kn{s}'), (f'kn{s}', f'ca{s}'), (f'ca{s}', f'sl{s}'),
          (f'sl{s}', f'an{s}'), (f'an{s}', f'he{s}'), (f'an{s}', f'to{s}')]
names = list(J); me = bpy.data.meshes.new('body'); me.from_pydata([J[n][0] for n in names], [(names.index(a), names.index(b)) for a, b in E], [])
body = bpy.data.objects.new('Hero', me); scn.collection.objects.link(body)
sk = body.modifiers.new('skin', 'SKIN'); sk.use_smooth_shade = True; sk.branch_smoothing = 0.7
for i, n in enumerate(names):
    r = J[n][1] * (1.0 if n in ('pelvis', 'waist', 'ribs', 'chest', 'upchest', 'neck', 'neckT') else 1.22); flat = 0.72 if n in ('pelvis', 'waist', 'ribs', 'chest', 'upchest') else 1.0   # the torso is deeper side to side than front to back
    body.data.skin_vertices[0].data[i].radius = (r, r * flat)
body.data.skin_vertices[0].data[0].use_root = True
ss = body.modifiers.new('sub', 'SUBSURF'); ss.levels = 3
bpy.context.view_layer.objects.active = body
bpy.ops.object.modifier_apply(modifier='skin'); bpy.ops.object.modifier_apply(modifier='sub')
for v in body.data.vertices:  # pectorals and shoulder blades
    c = v.co
    for sx in (1, -1):
        d = (Vector((0.085 * sx, -0.13, 1.36)) - c).length
        if d < 0.09 and c.y < -0.05: c.y -= 0.018 * (1 - d / 0.09) ** 2
        d = (Vector((0.08 * sx, 0.1, 1.38)) - c).length
        if d < 0.08 and c.y > 0.05: c.y += 0.01 * (1 - d / 0.08) ** 2
bt = {}
for k in ('cloth', 'leather'): body.data.materials.append(mat('body', k))
for p in body.data.polygons:
    p.use_smooth = True; c = p.center
    p.material_index = 1 if (abs(c.x) > 0.37 and c.z < 1.08) or c.z < 0.16 else 0   # gloves and boots are leather

rig = make_skeleton_v2(scn)
NO_AUTO = set(spring_bone_names()) | set(finger_bone_names())
for b in rig.data.bones:
    if b.name in NO_AUTO: b.use_deform = False      # the body is weighted to the main bones only
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
for b in rig.data.bones: b.use_deform = True

# ---------- hands: palms, two-joint fingers and thumbs (leather gloves) with knuckle plates ----------
for sx, s in ((1, 'L'), (-1, 'R')):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.44 * sx, -0.026, 0.962)); pm = act(); pm.scale = (0.026, 0.078, 0.082); pm.rotation_euler = (0, 0.03 * sx, 0); apply_tf(pm)
    finish(pm, 'leather', f'hand.{s}', [BEVEL(0.01, 3)])
    palm = Vector((0.455 * sx, -0.03, 0.92)); d = Vector((0.03 * sx, 0, -1)).normalized()
    for name, oy, l1, l2 in FINGERS:
        b0 = palm + Vector((0, oy, 0.005))
        for j, (a, b, r) in enumerate(((b0, b0 + d * l1, 0.0088), (b0 + d * l1, b0 + d * (l1 + l2), 0.0078))):
            c = seg_cone(a, b, r, r * 0.92, 10); apply_tf(c); finish(c, 'leather', f'{name}{j + 1}.{s}', [BEVEL(0.002, 1)])
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=r * 0.98, location=b); k = act(); finish(k, 'leather', f'{name}{j + 1}.{s}')
        kp = seg_cone(b0 + d * 0.004 + Vector((0.004 * sx, 0, 0)), b0 + d * (l1 * 0.8) + Vector((0.004 * sx, 0, 0)), 0.0105, 0.0095, 6)
        apply_tf(kp); cut(kp, (-0.002 * sx, 0, 0), (-sx, 0, 0)); finish(kp, 'armor', f'{name}1.{s}', [SOLID(0.0025), FACET], smooth=True)
    t0 = Vector((0.43 * sx, -0.045, 0.975)); td = Vector((0.15 * sx, -0.6, -0.78)).normalized()
    for j, (a, b, r) in enumerate(((t0, t0 + td * 0.035, 0.0105), (t0 + td * 0.035, t0 + td * 0.065, 0.0088))):
        c = seg_cone(a, b, r, r * 0.9, 10); apply_tf(c); finish(c, 'leather', f'thumb{j + 1}.{s}', [BEVEL(0.002, 1)])
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=r * 0.97, location=b); k = act(); finish(k, 'leather', f'thumb{j + 1}.{s}')
    # back-of-hand plate
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.458 * sx, -0.028, 0.965)); hp = act(); hp.scale = (0.012, 0.07, 0.06); hp.rotation_euler = (0, 0.03 * sx, 0); apply_tf(hp)
    finish(hp, 'armor', f'hand.{s}', [BEVEL(0.004, 2), FACET])

# ---------- head: an open, handsome face (defined jaw and cheekbones, straight nose, lips, ears, clear eyes under
#            strong brows) with swept-back spiky dark hair and a fringe over the headband; the mask is pulled down
#            round the neck as a scarf ----------
def head_shape(co):
    if co.z < 0: co.z *= 1.1; co.x *= 1 - min(0.3, -co.z * 2.2); co.y *= 1 - min(0.14, -co.z * 0.9)
    co.y *= 0.95
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=0.118, location=(0, 0, 1.73)); face = act()
for v in face.data.vertices:
    c = v.co; head_shape(c); front = c.y < -0.05
    if front and -0.045 < c.z < 0.02: c.y -= 0.016 * max(0, 1 - abs(c.x) / 0.022) * max(0, 1 - abs(c.z + 0.012) / 0.034)        # nose
    if front and 0.008 < c.z < 0.032: c.y -= 0.007 * max(0, 1 - abs(abs(c.x) - 0.04) / 0.035)                                     # brow ridge
    if c.y < -0.02 and -0.02 < c.z < 0.01: c.x *= 1 + 0.05 * max(0, 1 - abs(abs(c.x) - 0.085) / 0.03)                             # cheekbones
    if front and -0.085 < c.z < -0.055: c.y += 0.004 * max(0, 1 - abs(c.z + 0.07) / 0.012) * max(0, 1 - abs(c.x) / 0.03)          # mouth line
    if front and -0.07 < c.z < -0.05: c.y -= 0.003 * max(0, 1 - abs(c.x) / 0.025)                                                  # lips
    if c.z < -0.09: c.y -= 0.006 * max(0, 1 - abs(c.x) / 0.03)                                                                    # chin
finish(face, 'skin', 'head')
for sx in (1, -1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.0175, location=(0.037 * sx, -0.097, 1.739)); e = act(); e.scale = (1.2, 1, 0.85); apply_tf(e); finish(e, 'eye', 'head')
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.0098, location=(0.037 * sx, -0.1125, 1.739)); ir = act(); ir.scale = (1, 0.45, 1.05); apply_tf(ir); finish(ir, 'iris', 'head')
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.039 * sx, -0.111, 1.762)); br = act(); br.scale = (0.04, 0.009, 0.008); br.rotation_euler = (0, 0.22 * sx, 0); apply_tf(br)
    finish(br, 'hair', 'head', [BEVEL(0.003, 2)])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.026, location=(0.113 * sx, 0.0, 1.725)); ear = act(); ear.scale = (0.4, 0.8, 1.15); apply_tf(ear); finish(ear, 'skin', 'head')
# a small straight nose and a firm mouth line, so the face reads at game distance
nb = bmesh.new(); nv = [nb.verts.new(p) for p in ((0, -0.1085, 1.742), (0.011, -0.104, 1.708), (-0.011, -0.104, 1.708), (0, -0.124, 1.704))]
for f in ((0, 1, 3), (0, 3, 2), (1, 2, 3)): nb.faces.new([nv[i] for i in f])
nme = bpy.data.meshes.new('nose'); nb.to_mesh(nme); nb.free(); nose = bpy.data.objects.new('nose', nme); scn.collection.objects.link(nose); finish(nose, 'skin', 'head', smooth=False)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.104, 1.668)); mo = act(); mo.scale = (0.03, 0.006, 0.0035); apply_tf(mo)
for v in mo.data.vertices: v.co.y += 30 * v.co.x ** 2
finish(mo, 'iris', 'head', [BEVEL(0.0015, 2)])
R_ = random.Random(11)
bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.127, location=(0, 0, 1.735)); cap = act()   # hair cap over the skull
for v in cap.data.vertices: head_shape(v.co)
bm = bmesh.new(); bm.from_mesh(cap.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if (lambda c: (c.y < -0.035 and c.z < 0.045) or c.z < -0.065 + (0.0 if c.y > 0.04 else 0.05) or (abs(c.x) > 0.09 and c.z < 0.02 and c.y < 0.04))(f.calc_center_median())], context='FACES')
bm.to_mesh(cap.data); bm.free(); finish(cap, 'hair', 'head', [SOLID(0.006)])
spikes = []; streak = []
for k in range(22):   # long strands combed straight back over the skull into the tie at the back
    a = (k / 21 - 0.5) * 2.4; x0 = math.sin(a) * 0.1; base = Vector((x0, -0.075 + abs(a) * 0.03, 1.835 - abs(a) * 0.03))
    mid = Vector((x0 * 1.12, 0.02, 1.86 - abs(a) * 0.035)); end = Vector((x0 * 0.5, 0.11, 1.78))
    o1 = seg_cone(base, mid, 0.024, 0.02, 6); o2 = seg_cone(mid, end, 0.02, 0.006, 6)
    (streak if k in (7, 8) else spikes).extend([o1, o2])
for sx in (1, -1):    # one loose lock falls by each temple
    base = Vector((0.085 * sx, -0.07, 1.8)); spikes.append(seg_cone(base, base + Vector((0.02 * sx, -0.015, -0.085)), 0.014, 0.002, 6))
for o in streak: apply_tf(o); finish(o, 'glow', 'head')
for o in spikes: apply_tf(o); finish(o, 'hair', 'head')
bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.134, depth=0.022, location=(0, 0, 1.792)); hb = act(); hb.scale = (1, 0.92, 1); apply_tf(hb)
finish(hb, 'accent', 'head', [SOLID(0.003)])
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.131, 1.79)); hp = act(); hp.scale = (0.075, 0.008, 0.032); apply_tf(hp)
for v in hp.data.vertices: v.co.y += 0.9 * v.co.x ** 2
finish(hp, 'armor', 'head', [BEVEL(0.004, 2)])
bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=0.124, location=(0, 0, 1.73)); hm_ = act()   # steel half-mask over nose and mouth
for v in hm_.data.vertices: head_shape(v.co)
cut(hm_, (0, 0, -0.006), (0, 0, 1)); cut(hm_, (0, -0.035, 0), (0, 1, 0)); finish(hm_, 'armor', 'head', [SOLID(0.004), BEVEL(0.002, 1)])
def on_mask(x, z):   # a point on the mask's surface, a hair outside it
    dz = (z - 1.73) / (1.2 if z < 1.73 else 1.0); r = max(0.0, 0.1285 ** 2 - x * x - dz * dz) ** 0.5
    return (x, -r * 0.95, z)
bolt = [on_mask(x, z) for x, z in ((0.03, 1.72), (0.055, 1.703), (0.042, 1.699), (0.07, 1.678), (0.058, 1.69), (0.08, 1.668))]
for a_, b_ in zip(bolt, bolt[1:]): o_ = seg_cone(a_, b_, 0.0035, 0.0035, 5); apply_tf(o_); finish(o_, 'glow', 'head')   # the lightning engraving
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.079, depth=0.07, location=(0, 0.008, 1.592)); col_ = act(); col_.scale = (1.08, 1.0, 1.0); apply_tf(col_)   # high coat collar
for v in col_.data.vertices:
    if v.co.z > 1.592: v.co.x *= 1.1; v.co.y = (v.co.y - 0.008) * 1.1 + 0.008
bm_ = bmesh.new(); bm_.from_mesh(col_.data); bmesh.ops.delete(bm_, geom=[f for f in bm_.faces if abs(f.normal.z) > 0.9 or (f.calc_center_median().y < -0.07 and abs(f.calc_center_median().x) < 0.02)], context='FACES'); bm_.to_mesh(col_.data); bm_.free()
finish(col_, 'cloth', 'neck', [SOLID(0.008)])

# ---------- cloth on spring chains: a long crimson scarf, sash tails, headband ribbons and a ponytail of hair cards ----------
SPRUNG = []
for c, (w, side, twist, mt) in {'scarf.L': (0.07, (1, 0, 0), 0.2, 'accent'), 'scarf.R': (0.07, (1, 0, 0), -0.2, 'accent'),
                                'sash.L': (0.055, (1, 0, 0), 0.3, 'accent'), 'sash.R': (0.05, (1, 0, 0), -0.25, 'accent'),
                                'ribbon.L': (0.03, (1, 0, 0), 0.6, 'accent'), 'ribbon.R': (0.03, (1, 0, 0), -0.6, 'accent')}.items():
    o = strip(c, SPRING[c][1], w, side, twist, 0.35); finish_mods = [SOLID(0.004), SUB(1)]
    SPRUNG.append((o, c)); finish(o, mt, {b: 0 for b in chain_bones(c)}, finish_mods, region='head' if c.startswith('ribbon') else 'body')
R = random.Random(7)
for k in range(11):   # hair cards fanned round the ponytail chain
    a = (k / 11 - 0.5) * 1.7; off = Vector((math.sin(a) * 0.035, math.cos(a) * 0.02 - 0.01, 0.006 * R.random()))
    pts = [Vector(p) + off * (1 + 0.6 * i) for i, p in enumerate(SPRING['hair.C'][1])]
    o = strip('hair%d' % k, pts, 0.034, (math.cos(a), -math.sin(a) * 0.4, 0), 0.5 * (R.random() - 0.5), 0.85, rows=5)
    SPRUNG.append((o, 'hair.C')); finish(o, 'hair', {b: 0 for b in chain_bones('hair.C')}, [SOLID(0.0025)], region='head')

# ---------- clothes that move with the body: a gi jacket, loose sleeves and hakama trousers, made from copies of the
#            body's own surface (so they keep its skin weights), pushed out and flared ----------
def shell(name, keep, push, flare=lambda co: 0.0, mtype='cloth'):
    me = body.data.copy(); o = bpy.data.objects.new(name, me); scn.collection.objects.link(o)
    for vg in body.vertex_groups: o.vertex_groups.new(name=vg.name)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(v.co)], context='VERTS')
    for v in bm.verts: v.co += v.normal * (push + flare(v.co))
    bm.to_mesh(me); bm.free()
    o.data.materials.clear(); o.data.materials.append(mat('body', mtype))
    for p in o.data.polygons: p.use_smooth = True
    parts.append((o, 'KEEP')); return o
def copy_weights(dst, src):
    dt = dst.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = src; dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}
    dt.vert_mapping = 'POLYINTERP_NEAREST'; dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
    bpy.context.view_layer.objects.active = dst; bpy.ops.object.modifier_apply(modifier='dt')
torso = lambda c: 0.98 < c.z < 1.52 and not (abs(c.x) > 0.2 and c.z < 1.43)
gi = shell('gi', torso, 0.012, lambda c: 0.01 * max(0.0, 1.12 - c.z) / 0.14)
sleeves = shell('sleeves', lambda c: abs(c.x) > 0.17 and 1.18 < c.z < 1.5, 0.014, lambda c: 0.03 * max(0.0, 1.38 - c.z) / 0.2)
coat = shell('coat', lambda c: 0.5 < c.z < 1.06 and (c.y > -0.02 or abs(c.x) > 0.15), 0.03, lambda c: 0.05 * max(0.0, 0.95 - c.z) / 0.45)
hakama = shell('hakama', lambda c: 0.44 < c.z < 1.02 and abs(c.x) < 0.24, 0.016, lambda c: 0.032 * max(0.0, 0.85 - c.z) / 0.4)
for sx in (1, -1):   # crossed lapels of the gi
    lp = strip('lapel', [(0.09 * sx, -0.07, 1.5), (0.02 * -sx, -0.15, 1.33), (-0.07 * sx, -0.135, 1.12)], 0.045, (1, 0, 0.3), 0.0, 0.0, rows=4)
    finish(lp, 'cloth', 'chest', [SOLID(0.006)])

# ---------- light armour: a leather chest guard, an obi sash, single shoulder plates, two-lame forearm guards,
#            knee and shin guards over cloth shin wraps ----------
def chest_fn(u, v):
    zb = 1.21 + 0.12 * abs(u); zt = 1.44 + 0.06 * abs(u); z = zb + (zt - zb) * v
    y = -0.168 + 0.04 * abs(u) + 0.085 * u * u + 0.05 * max(0.0, 0.45 - v) + 0.04 * max(0.0, v - 0.82)
    return (0.175 * u, y, z)
cp = surface('chest', chest_fn, 14, 10, lambda c: (0, 0.0, c.z)); finish(cp, 'leather', 'chest', [SOLID(0.01), FACET, BEVEL(0.003, 2)])
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.168, depth=0.085, location=(0, 0, 1.09)); obi = act(); obi.scale = (1, 0.8, 1); apply_tf(obi)
cut(obi, (0, 0, 0.04), (0, 0, 1)); cut(obi, (0, 0, -0.04), (0, 0, -1)); finish(obi, 'accent', 'spine', [SOLID(0.012)])
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.172, depth=0.03, location=(0, 0, 1.03)); belt = act(); belt.scale = (1, 0.82, 1); apply_tf(belt)
cut(belt, (0, 0, 0.014), (0, 0, 1)); cut(belt, (0, 0, -0.014), (0, 0, -1)); finish(belt, 'leather', 'hips', [SOLID(0.01), BEVEL(0.002)])
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.152, 1.03)); bk = act(); bk.scale = (0.05, 0.02, 0.04); apply_tf(bk); finish(bk, 'armor', 'hips', [BEVEL(0.005, 2)])
for sx, s in ((1, 'L'), (-1, 'R')):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, radius=0.1, location=(0.222 * sx, 0, 1.47)); pd = act(); pd.scale = (1.05, 1.0, 0.62); pd.rotation_euler = (0, 0.5 * sx, 0); apply_tf(pd)
    cut(pd, (0, 0, -0.005), (0, 0, -1)); cut(pd, (-0.03 * sx, 0, 0), (-sx, 0, 0)); finish(pd, 'armor', 'upperarm.' + s, [SOLID(0.008), FACET, BEVEL(0.003, 2)])
    for k in range(2):
        a = Vector((0.34 * sx, -0.002, 1.17)).lerp(Vector((0.41 * sx, -0.018, 1.04)), k / 2); b = Vector((0.34 * sx, -0.002, 1.17)).lerp(Vector((0.41 * sx, -0.018, 1.04)), (k + 1.2) / 2)
        lm = seg_cone(a, b, 0.06 - k * 0.004, 0.055 - k * 0.004, 12); apply_tf(lm); cut(lm, (-0.012 * sx, 0, 0), (-sx, 0.3, 0))
        finish(lm, 'armor', 'forearm.' + s, [SOLID(0.005), FACET, BEVEL(0.003)])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.07, location=(0.11 * sx, -0.06, 0.52)); kg = act(); kg.scale = (0.95, 0.7, 1.05); apply_tf(kg)
    cut(kg, (0, -0.01, 0), (0, 1, 0)); finish(kg, 'armor', 'shin.' + s, [SOLID(0.007), FACET, BEVEL(0.003)])
    gr = seg_cone((0.11 * sx, -0.01, 0.44), (0.11 * sx, 0.015, 0.19), 0.078, 0.062, 12); apply_tf(gr)
    for v in gr.data.vertices:
        if v.co.y < 0.0: v.co.y -= 0.008 * (1 - min(1, abs(v.co.x - 0.11 * sx) / 0.07))
    cut(gr, (0, 0.0, 0), (0, 1, 0)); finish(gr, 'armor', 'shin.' + s, [SOLID(0.006), FACET, BEVEL(0.003)])
    for k in range(5):   # cloth wraps round the shins
        z = 0.42 - k * 0.055; bpy.ops.mesh.primitive_torus_add(major_radius=0.066 - k * 0.002, minor_radius=0.008, major_segments=24, minor_segments=6, location=(0.11 * sx, 0.012, z)); w = act()
        w.rotation_euler = (0.12 * (1 if k % 2 else -1), 0, 0); apply_tf(w); finish(w, 'cloth', 'shin.' + s)
    cuff = seg_cone((0.11 * sx, 0.02, 0.17), (0.11 * sx, 0.02, 0.1), 0.066, 0.064, 24); apply_tf(cuff); finish(cuff, 'leather', 'shin.' + s, [SOLID(0.006)])

# ---------- back sheath and katana ----------
sh = seg_cone((0.2, 0.17, 1.05), (-0.22, 0.15, 1.62), 0.026, 0.022, 16); apply_tf(sh); finish(sh, 'leather', 'chest')
sd = (Vector((-0.22, 0.15, 1.62)) - Vector((0.2, 0.17, 1.05))).normalized()
for p in (Vector((0.2, 0.17, 1.05)), Vector((-0.22, 0.15, 1.62))):
    cap = seg_cone(p - sd * 0.025, p + sd * 0.025, 0.031, 0.031, 16); apply_tf(cap); finish(cap, 'armor', 'chest', [BEVEL(0.004)])
hb = rig.data.bones['hand.R']; hm = rig.matrix_world @ hb.matrix_local
place = Matrix.Translation(hm @ Vector((0, 0.06, 0))) @ (hm.to_3x3() @ Euler((math.radians(-95), 0, 0)).to_matrix()).to_4x4()
# 'sword' follows the hand; 'sheath' sits on the back. The game moves the sword bone onto the sheath bone to put the
# blade away and back to the hand to draw it, so both bones describe the same sword, in hand and in its sheath.
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT'); eb = rig.data.edit_bones
sw = eb.new('sword'); sw.head = place @ Vector((0, 0, 0)); sw.tail = place @ Vector((0, 0, 0.2)); sw.parent = eb['hand.R']; sw.align_roll(place.to_3x3() @ Vector((0, -1, 0)))
top, bot = Vector((-0.22, 0.15, 1.62)), Vector((0.2, 0.17, 1.05)); d_ = (bot - top).normalized()
sk = eb.new('sheath'); sk.head = top - d_ * 0.135; sk.tail = sk.head + d_ * 0.2; sk.parent = eb['chest'] if 'chest' in eb else eb['spine']; sk.align_roll(Vector((0, 1, 0)))
bpy.ops.object.mode_set(mode='OBJECT')
grip = seg_cone((0, 0, -0.13), (0, 0, 0.115), 0.019, 0.017, 10); grip.scale = (1, 1.35, 1); apply_tf(grip)   # an oval grip
wraps = []
for k in range(9):    # diamond wrap of the grip
    z = -0.115 + k * 0.026
    for sg in (1, -1):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, z)); w_ = act(); w_.scale = (0.043, 0.054, 0.006); w_.rotation_euler = (0, sg * 0.55, 0); wraps.append(w_)
bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.05, depth=0.009, location=(0, 0, 0.122)); tsuba = act(); tsuba.scale = (1, 1.2, 1); apply_tf(tsuba)   # an eight-sided guard
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.004, 0.14)); habaki = act(); habaki.scale = (0.014, 0.044, 0.026); apply_tf(habaki)   # collar
bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.02, depth=0.014, location=(0, 0, -0.135)); kashira = act(); kashira.scale = (1, 1.35, 1); apply_tf(kashira)   # pommel cap
bme = bpy.data.meshes.new('blade'); bm = bmesh.new(); prof = []
for i in range(25):
    t = i / 24; prof.append(((t ** 2) * 0.085 - (0.017 * (1 - t ** 3) + 0.002) * 0.4, 0.15 + t * 0.8, (0.0175 * (1 - t ** 3) + 0.003) * 1.2, 0.0095 * (1 - 0.5 * t)))
# six-sided section: cutting edge, the two ridge lines (shinogi), the two spine faces and the spine
vs = [(bm.verts.new((0, cy - w * 0.95, z)), bm.verts.new((th * 0.85, cy - w * 0.05, z)), bm.verts.new((th, cy + w * 0.75, z)), bm.verts.new((0, cy + w, z)),
       bm.verts.new((-th, cy + w * 0.75, z)), bm.verts.new((-th * 0.85, cy - w * 0.05, z))) for (cy, z, w, th) in prof]
for a, b in zip(vs, vs[1:]):
    for k in range(6): bm.faces.new((a[k], a[(k + 1) % 6], b[(k + 1) % 6], b[k]))
tip = bm.verts.new((0, prof[-1][0] - 0.004, 0.965))
for k in range(6): bm.faces.new((vs[-1][k], vs[-1][(k + 1) % 6], tip))
bm.faces.new(list(reversed(vs[0])))
bm.to_mesh(bme); bm.free(); blade = bpy.data.objects.new('Blade', bme); scn.collection.objects.link(blade)
for o, mt in [(grip, 'leather'), (tsuba, 'armor'), (habaki, 'armor'), (kashira, 'armor'), (blade, 'blade')] + [(w_, 'cloth') for w_ in wraps]:
    o.matrix_world = place @ o.matrix_world; bpy.context.view_layer.objects.active = o; apply_tf(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); finish(o, mt, 'sword', region='armor')

# ---------- join: rigid parts follow one bone, cloth follows its spring chain, the undersuit keeps automatic weights ----------
chain_of = {id(o): c for o, c in SPRUNG}
for o, bn in parts:
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if bn == 'KEEP': continue
    if id(o) in chain_of:
        for b, lst in chain_weights(o, chain_of[id(o)]).items():
            vg = o.vertex_groups.get(b) or o.vertex_groups.new(name=b)
            for i, w in lst: vg.add([i], w, 'REPLACE')
    else:
        vg = o.vertex_groups.new(name=bn); vg.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
bpy.ops.object.select_all(action='DESELECT')
for o, _ in parts: o.select_set(True)
body.select_set(True); bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
hero = body
print('POLYS', len(hero.data.polygons), 'MATS', [m.name for m in hero.data.materials])

# ---------- three UV atlases: body, armour, head (each region fills its own 0..1 square) ----------
for reg in REGIONS:
    bpy.ops.object.mode_set(mode='EDIT'); bm = bmesh.from_edit_mesh(hero.data)
    for f in bm.faces: f.select = hero.data.materials[f.material_index].name.split('.')[0] == reg
    bmesh.update_edit_mesh(hero.data)
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.003)   # fill the whole square, so every texel is used
    bpy.ops.object.mode_set(mode='OBJECT')
tri = hero.modifiers.new('tri', 'TRIANGULATE'); tri.keep_custom_normals = True
bpy.ops.object.modifier_apply(modifier='tri')   # the cut plates have n-gons; triangles let the exporter write tangents
print('TRIS', len(hero.data.polygons))
# ---------- procedural bake shaders ----------
OUTS = {}
def build(m, mtype):
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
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
        wear = _math('MULTIPLY', mrange(point, 0.56, 0.64), mrange(n1, 0.56, 0.7))  # only the sharpest exposed edges, broken up by noise
        scr = mrange(N('ShaderNodeTexNoise', Vector=N('ShaderNodeMapping', Vector=obj, Scale=(160.0, 6.0, 6.0)).outputs[0], Scale=4.0, Detail=2.0).outputs['Fac'], 0.62, 0.7)
        base = mix(mix((0.2, 0.205, 0.22, 1), (0.25, 0.25, 0.27, 1), n1), (0.5, 0.5, 0.52, 1), wear)
        base = mix(base, (0.03, 0.028, 0.03, 1), _math('MULTIPLY', grime, 0.7))
        rough = mixf(mixf(0.34, 0.22, wear), 0.72, grime); rough = _math('ADD', rough, _math('MULTIPLY', scr, -0.1))
        metal = mixf(1.0, 0.4, grime)
        vor = N('ShaderNodeTexVoronoi', Vector=obj, Scale=11.0, _feature='DISTANCE_TO_EDGE').outputs['Distance']
        lines = _math('MULTIPLY', mrange(vor, 0.006, 0.0), mrange(N('ShaderNodeTexNoise', Vector=obj, Scale=5.0).outputs['Fac'], 0.5, 0.56))  # sparse energy circuit lines
        glow = _math('MULTIPLY', lines, mrange(point, 0.5, 0.49, 1.0, 0.0))
        height = _math('ADD', _math('MULTIPLY', lines, -0.6), _math('ADD', _math('MULTIPLY', scr, -0.3), _math('MULTIPLY', n2, 0.15)))
        bump_s = 0.25
    elif mtype in ('cloth', 'accent'):
        weave = _math('MULTIPLY', N('ShaderNodeTexWave', Vector=obj, Scale=260.0, _wave_type='BANDS', _bands_direction='X').outputs['Fac'], N('ShaderNodeTexWave', Vector=obj, Scale=260.0, _wave_type='BANDS', _bands_direction='Y').outputs['Fac'])
        dust = _math('MULTIPLY', mrange(geo.outputs['Position'] if False else N('ShaderNodeSeparateXYZ', Vector=obj).outputs['Z'], 0.6, 0.05), mrange(n1, 0.3, 0.7))
        c0, c1 = ((0.3, 0.025, 0.03, 1), (0.4, 0.04, 0.045, 1)) if mtype == 'accent' else ((0.11, 0.125, 0.145, 1), (0.15, 0.165, 0.19, 1))   # storm grey
        base = mix(mix(c0, c1, n1), (0.35, 0.29, 0.22, 1), _math('MULTIPLY', dust, 0.45))
        base = mix(base, (0.015, 0.015, 0.02, 1), _math('MULTIPLY', grime, 0.6))
        rough = mixf(0.88, 0.97, dust); metal = 0.0; glow = 0.0
        height = _math('ADD', _math('MULTIPLY', weave, 0.25), _math('MULTIPLY', n1, 0.3)); bump_s = 0.35
    elif mtype == 'leather':
        crease = mrange(N('ShaderNodeTexVoronoi', Vector=obj, Scale=45.0, _feature='DISTANCE_TO_EDGE').outputs['Distance'], 0.0, 0.05)
        wear = _math('MULTIPLY', mrange(point, 0.52, 0.58), mrange(n1, 0.4, 0.6))
        base = mix(mix((0.13, 0.08, 0.05, 1), (0.18, 0.115, 0.07, 1), n1), (0.3, 0.21, 0.14, 1), wear)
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
    elif mtype == 'skin':   # warm skin with faint blotches and darker creases
        base = mix(mix((0.5, 0.33, 0.25, 1), (0.56, 0.37, 0.28, 1), n1), (0.42, 0.24, 0.2, 1), _math('MULTIPLY', grime, 0.5))
        rough = mixf(0.48, 0.6, n2); metal = 0.0; glow = 0.0; height = _math('MULTIPLY', n2, 0.3); bump_s = 0.12
    elif mtype == 'eye':
        base = (0.82, 0.8, 0.76, 1); rough = 0.08; metal = 0.0; glow = 0.0; height = 0.0; bump_s = 0.0
    elif mtype == 'iris':
        base = (0.07, 0.045, 0.03, 1); rough = 0.06; metal = 0.0; glow = 0.0; height = 0.0; bump_s = 0.0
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
    OUTS[m.name] = dict(nt=nt, bsdf=bsdf, em=em, out=out, img=img, base=base, rough=rough, metal=metal, glow=glow)
for m in list(MAT.values()): build(m, m.name.split('.')[1])

def set_pass(kind, images):
    for name, o in OUTS.items():
        nt, L = o['nt'], o['nt'].links.new
        for l in list(o['out'].inputs['Surface'].links): nt.links.remove(l)
        for l in list(o['em'].inputs['Color'].links): nt.links.remove(l)
        o['img'].image = images[name.split('.')[0]]; nt.nodes.active = o['img']
        if kind in ('NORMAL', 'AO'): L(o['bsdf'].outputs[0], o['out'].inputs['Surface']); continue
        v = o[kind]
        if hasattr(v, 'is_output'): L(v, o['em'].inputs['Color'])
        else: o['em'].inputs['Color'].default_value = (v, v, v, 1) if isinstance(v, float) else v
        L(o['em'].outputs[0], o['out'].inputs['Surface'])
bpy.ops.object.select_all(action='DESELECT'); hero.select_set(True); bpy.context.view_layer.objects.active = hero
scn.render.bake.margin = 12
world = bpy.data.worlds.new('w'); scn.world = world; world.light_settings.distance = 0.12
if os.environ.get('NOBAKE') != '1':
    for kind, btype, color in (('base', 'EMIT', 'sRGB'), ('rough', 'EMIT', 'Non-Color'), ('metal', 'EMIT', 'Non-Color'), ('glow', 'EMIT', 'Non-Color'), ('NORMAL', 'NORMAL', 'Non-Color'), ('AO', 'AO', 'Non-Color')):
        ims = {}
        for reg in REGIONS:
            im = bpy.data.images.new(f'{reg}_{kind}', SIZE, SIZE); im.colorspace_settings.name = color; ims[reg] = im
        set_pass(kind, ims)
        if btype == 'NORMAL': scn.render.bake.normal_space = 'TANGENT'
        bpy.ops.object.bake(type=btype)
        for reg, im in ims.items():
            im.filepath_raw = os.path.join(OUT, f'{reg}_{kind}.png'); im.file_format = 'PNG'; im.save()
        print('BAKED', kind, flush=True)

# ---------- export: one material per region and surface (the game assigns the physical materials), skeleton and 15 actions ----------
for m in MAT.values():
    m.node_tree.nodes.clear(); o = m.node_tree.nodes.new('ShaderNodeOutputMaterial'); b = m.node_tree.nodes.new('ShaderNodeBsdfPrincipled'); m.node_tree.links.new(b.outputs[0], o.inputs[0])
add_animations_v2(rig)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'ninja-armored.glb'), export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_apply=True, export_yup=True, export_skins=True, export_tangents=True, export_force_sampling=True, export_materials='EXPORT', export_image_format='NONE', export_frame_step=1, export_optimize_animation_size=True)
print('EXPORTED', OUT)
