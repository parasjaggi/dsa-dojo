# Dojo World's monsters as real 3D creatures, modelled, rigged and animated in Blender. Each of the nine guardians
# (and the smaller monsters that share their look) is built from one of five body plans:
#   biped   - demon (horns, bat wings, tail), oni (horns, belly, iron club), knight (plate armour, greatsword), colossus (stone)
#   quad    - wolf (long snout, ears, bushy tail, fur ridges), chimera (maned lion with horns and a serpent tail)
#   serpent - a coiled snake that rears up, with a hood and fangs
#   wraith  - a floating cloaked spirit with a hood, glowing eyes and long claws
#   swarm   - a cloud of winged insects circling a glowing core
# Organic bodies use the Skin modifier on a joint graph (subdivided), weighted to the skeleton automatically; armour,
# horns and weapons follow one bone each. Colour is painted per vertex (with ambient occlusion baked by Cycles), and
# each part is tagged skin / horn / armor / rock / cloth / glow so the game can give it the right PBR detail.
# Every creature gets idle, walk, attack, hit and death animations. Usage: blender python monsters.py -- out_dir [name ...]
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Matrix
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/monsters'; ONLY = set(args[1:]); os.makedirs(OUT, exist_ok=True)
T = math.tau

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 16; s.cycles.device = 'CPU'; s.render.fps = 30
    w = bpy.data.worlds.new('w'); s.world = w; w.light_settings.distance = 0.35
    return s
def act(): return bpy.context.active_object
def apply_tf(o, loc=False):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=loc, rotation=True, scale=True)
def seg_cone(a, b, r1, r2, verts=10):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = act(); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); apply_tf(o); return o
def horn(base, d, length, r, curl, segs=5):
    pts = [Vector(base)]; dirv = Vector(d).normalized()
    for i in range(segs):
        dirv = (dirv + Vector(curl) * 0.35).normalized(); pts.append(pts[-1] + dirv * length / segs)
    return [seg_cone(pts[i], pts[i + 1] + (pts[i + 1] - pts[i]) * 0.05, r * (1 - i / segs) + 0.004, r * (1 - (i + 1) / segs) + 0.002, 8) for i in range(segs)]

class Creature:
    def __init__(s, name):
        s.name = name; s.scn = reset(); s.parts = []; s.mats = {}
        s.arm = bpy.data.armatures.new('Rig'); s.rig = bpy.data.objects.new('Rig', s.arm); s.scn.collection.objects.link(s.rig)
        bpy.context.view_layer.objects.active = s.rig; bpy.ops.object.mode_set(mode='EDIT'); s.B = {}
    def bone(s, n, h, t, parent=None, conn=False, roll=(0, -1, 0)):
        b = s.arm.edit_bones.new(n); b.head = h; b.tail = t
        if parent: b.parent = s.B[parent]; b.use_connect = conn
        b.align_roll(Vector(roll)); s.B[n] = b; return b
    def chain(s, prefix, pts, parent, roll=(0, -1, 0)):
        prev = parent; names = []
        for i in range(len(pts) - 1):
            n = f'{prefix}{i}'; s.bone(n, pts[i], pts[i + 1], prev, i > 0, roll); prev = n; names.append(n)
        return names
    def end_bones(s): bpy.ops.object.mode_set(mode='OBJECT')
    def mat(s, kind):
        if kind not in s.mats: s.mats[kind] = bpy.data.materials.new(kind)
        return s.mats[kind]
    def skin_body(s, joints, edges, color, kind='skin', sub=2, flat=None, bumps=1.0):
        joints = dict(joints); edges = list(edges)
        deg = {}
        for a_, b_ in edges: deg[a_] = deg.get(a_, 0) + 1; deg[b_] = deg.get(b_, 0) + 1
        for n, d in list(deg.items()):   # a Skin modifier ends flat at a leaf joint: add a small tip beyond it so ends are round
            if d != 1: continue
            other = [a_ if b_ == n else b_ for a_, b_ in edges if n in (a_, b_)][0]
            p, r = Vector(joints[n][0]), joints[n][1]; dirv = (p - Vector(joints[other][0])).normalized()
            joints[n + '_tip'] = (tuple(p + dirv * r * 0.95), r * 0.5); edges.append((n, n + '_tip'))
        names = list(joints); me = bpy.data.meshes.new('body'); me.from_pydata([joints[n][0] for n in names], [(names.index(a), names.index(b)) for a, b in edges], [])
        o = bpy.data.objects.new('body', me); s.scn.collection.objects.link(o)
        sk = o.modifiers.new('skin', 'SKIN'); sk.use_smooth_shade = True; sk.branch_smoothing = 0.6
        for i, n in enumerate(names): r = joints[n][1]; o.data.skin_vertices[0].data[i].radius = (r, r * (flat or {}).get(n, 1.0))
        o.data.skin_vertices[0].data[0].use_root = True
        o.modifiers.new('sub', 'SUBSURF').levels = sub
        tx = bpy.data.textures.new('bumps', 'VORONOI'); tx.noise_scale = 0.09; tx.distance_metric = 'DISTANCE'
        ds = o.modifiers.new('disp', 'DISPLACE'); ds.texture = tx; ds.strength = 0.03 * bumps; ds.mid_level = 0.6; ds.texture_coords = 'GLOBAL'
        tx2 = bpy.data.textures.new('fine', 'CLOUDS'); tx2.noise_scale = 0.04
        ds2 = o.modifiers.new('disp2', 'DISPLACE'); ds2.texture = tx2; ds2.strength = 0.012 * bumps; ds2.texture_coords = 'GLOBAL'
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers):
            if m.type == 'DISPLACE' and m.strength == 0: o.modifiers.remove(m); continue
            bpy.ops.object.modifier_apply(modifier=m.name)
        s.color(o, color); o.data.materials.append(s.mat(kind))
        for p in o.data.polygons: p.use_smooth = True
        s.body = o; return o
    def color(s, o, c, noise=0.12, seed=1):
        R = random.Random(seed); ca = o.data.color_attributes.get('Col') or o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
        for i, v in enumerate(o.data.vertices):
            k = 1 + (math.sin(v.co.x * 23 + seed) * math.sin(v.co.y * 19) * math.sin(v.co.z * 17)) * noise + R.uniform(-noise, noise) * 0.4
            col = c(v.co) if callable(c) else c
            ca.data[i].color = (col[0] * k, col[1] * k, col[2] * k, 1)
    def part(s, objs, bone, color, kind, smooth=True, mods=()):
        if not isinstance(objs, (list, tuple)): objs = [objs]
        for o in objs:
            for kindm, kw in mods:
                md = o.modifiers.new(kindm, kindm)
                for k, v in kw.items(): setattr(md, k, v)
            bpy.context.view_layer.objects.active = o
            for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
            apply_tf(o, True); s.color(o, color); o.data.materials.clear(); o.data.materials.append(s.mat(kind))
            for p in o.data.polygons: p.use_smooth = smooth
            s.parts.append((o, bone))
    # Grounded anatomy (PR 4): the body built from sculpted muscle masses (metaball ellipsoids that melt into one
    # another: pecs, deltoids, traps, lats, a ridged abdomen, biceps and triceps, forearms, glutes, quads, hamstrings and
    # calves, a heavy skull with a brow ridge and jaw), voxel-remeshed into one high-detail surface. That surface is
    # what the detail bake reads; the game mesh is a decimated copy of it.
    def muscle_body(s, M, color, kind='skin', game_faces=6500):
        mb = bpy.data.metaballs.new('muscles'); mb.resolution = 0.015; mb.render_resolution = 0.015; mb.threshold = 0.42
        for c, r, d in M:   # centre, radii, direction of the long axis (or None)
            e = mb.elements.new(); e.type = 'ELLIPSOID'; e.co = c; e.radius = 1.0; e.stiffness = 1.0   # soft fields, so the masses melt together
            e.size_x, e.size_y, e.size_z = (v * 1.75 for v in r)
            if d is not None and Vector(d).length > 1e-6: e.rotation = Vector((0, 0, 1)).rotation_difference(Vector(d).normalized())
        mo = bpy.data.objects.new('muscles', mb); s.scn.collection.objects.link(mo)
        bpy.ops.object.select_all(action='DESELECT'); mo.select_set(True); bpy.context.view_layer.objects.active = mo
        bpy.ops.object.convert(target='MESH'); hi = act(); hi.name = 'hi_src'
        rm = hi.modifiers.new('rm', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.009; bpy.ops.object.modifier_apply(modifier='rm')
        sm = hi.modifiers.new('sm', 'CORRECTIVE_SMOOTH'); sm.iterations = 6; sm.smooth_type = 'LENGTH_WEIGHTED'; bpy.ops.object.modifier_apply(modifier='sm')
        for p in hi.data.polygons: p.use_smooth = True
        lo = bpy.data.objects.new('body', hi.data.copy()); s.scn.collection.objects.link(lo)
        bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); bpy.context.view_layer.objects.active = lo
        dm = lo.modifiers.new('dm', 'DECIMATE'); dm.ratio = min(1.0, game_faces / max(1, len(lo.data.polygons))); bpy.ops.object.modifier_apply(modifier='dm')
        s.color(lo, color); lo.data.materials.append(s.mat(kind)); hi.data.materials.append(s.mat(kind))
        for p in lo.data.polygons: p.use_smooth = True
        hi.hide_render = True; hi.hide_set(True); s.hi_src = hi; s.body = lo; return lo
    # Grounded anatomy from MPFB (MakeHuman's CC0 base mesh and targets): a heavily muscled body with real anatomy, scaled
    # to the creature's height and bulk, with the creature's skeleton laid on MPFB's own joints, and a monstrous head
    # (heavier brow, longer jaw, broader skull). Returns the joint positions by the creature's bone names.
    def mpfb_body(s, P, w):
        import importlib, addon_utils
        addon_utils.enable('bl_ext.user_default.mpfb', default_set=True); pk = 'bl_ext.user_default.mpfb'
        HS = importlib.import_module(pk + '.services.humanservice').HumanService; TS = importlib.import_module(pk + '.services.targetservice').TargetService
        HP = importlib.import_module(pk + '.entities.objectproperties').HumanObjectProperties
        h = HS.create_human()
        for k, v in [('gender', 1.0), ('age', 0.6), ('muscle', 1.0), ('weight', 0.75), ('height', 1.0), ('proportions', 1.0)] + list(P.get('macros', {}).items()): HP.set_value(k, v, entity_reference=h)
        TS.reapply_macro_details(h); rig = HS.add_builtin_rig(h, 'game_engine')
        bpy.context.view_layer.objects.active = h; h.select_set(True)
        h.shape_key_add(name='mix', from_mix=True)
        for kb in list(h.data.shape_keys.key_blocks)[:-1]: h.shape_key_remove(kb)
        h.shape_key_remove(h.data.shape_keys.key_blocks[0])
        gi = {g.name: g.index for g in h.vertex_groups}; eyes = []
        for side in 'lr':
            pts = [h.matrix_world @ v.co for v in h.data.vertices if any(g.group == gi[f'helper-{side}-eye'] and g.weight > 0.5 for g in v.groups)]
            eyes.append(sum(pts, Vector()) / len(pts))
        drop = {gi['HelperGeometry'], gi['JointCubes']}
        bm = bmesh.new(); bm.from_mesh(h.data); dl = bm.verts.layers.deform.active
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if any(g in drop and wt > 0.5 for g, wt in v[dl].items())], context='VERTS'); bm.to_mesh(h.data); bm.free()
        for m in list(h.modifiers): h.modifiers.remove(m)
        top = max((h.matrix_world @ v.co).z for v in h.data.vertices); k = 2.12 / top
        S = Matrix.Diagonal((k * w, k * (0.5 + 0.5 * w), k, 1.0))
        pb = {b.name: (rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local) for b in rig.data.bones}
        JP = lambda n, end=0: (S @ pb[n][end]).to_tuple()
        h.data.transform(S @ h.matrix_world); h.matrix_world = Matrix(); eyes = [S @ e for e in eyes]
        bpy.data.objects.remove(rig)
        for g in list(h.vertex_groups): h.vertex_groups.remove(g)
        hz = JP('head')[2]; hc = Vector(JP('head', 1)) * 0.5 + Vector(JP('head')) * 0.5
        wz, sz = JP('spine_01')[2], JP('neck_01')[2]
        for v in h.data.vertices:   # a hulking upper body: chest, back and shoulders broadened above the waist
            t = max(0.0, min(1.0, (v.co.z - wz) / (sz - wz))) * (1.0 if v.co.z < hz - 0.04 else 0.0)
            v.co.x *= 1 + 0.16 * t * P.get('hulk', 1.0); v.co.y *= 1 + 0.1 * t * P.get('hulk', 1.0)
        if P.get('beast_legs'):
            for m in 'lr':
                kn, an, hp = Vector(JP(f'calf_{m}')), Vector(JP(f'foot_{m}')), Vector(JP(f'thigh_{m}')); sg = 1 if kn.x > 0 else -1
                for v in h.data.vertices:
                    if (v.co.x > 0) != (sg > 0) or v.co.z > hp.z: continue
                    if v.co.z > kn.z:   # thighs: a little heavier
                        t = (v.co.z - kn.z) / (hp.z - kn.z); c_ = kn.lerp(hp, t); k_ = 1 + 0.12 * math.sin(math.pi * t)
                        v.co.x = c_.x + (v.co.x - c_.x) * k_; v.co.y = c_.y + (v.co.y - c_.y) * k_; continue
                    t = min(1.0, (kn.z - v.co.z) / (kn.z - an.z)); c_ = kn.lerp(an, t)
                    k_ = 1 + 0.34 * math.exp(-((t - 0.3) / 0.22) ** 2) + 0.2 * math.exp(-((t - 0.9) / 0.16) ** 2)   # a calf like a bull's, a thick ankle
                    if v.co.z < an.z + 0.06:   # the foot: broader and longer, blended in from the ankle
                        f_ = max(0.0, min(1.0, (v.co.z - an.z) / 0.06)); kx = 1.45 + (k_ - 1.45) * f_
                        v.co.x = an.x + (v.co.x - an.x) * kx
                        dy = v.co.y - an.y; v.co.y = an.y + dy * ((1.22 if dy < 0 else 1.1) + (k_ - (1.22 if dy < 0 else 1.1)) * f_); continue
                    dy = v.co.y - c_.y; v.co.x = c_.x + (v.co.x - c_.x) * k_; v.co.y = c_.y + dy * k_ * (1.12 if dy > 0 else 1.0)
        for v in h.data.vertices:   # the monstrous head
            if v.co.z < hz - 0.04: continue
            f = min(1.0, (v.co.z - (hz - 0.04)) / 0.06); d = v.co - hc
            v.co = hc + Vector((d.x * (1 + 0.18 * f), d.y * (1 + 0.1 * f), d.z * (1 + 0.08 * f)))
            br = math.exp(-((v.co.z - (eyes[0].z + 0.035)) / 0.025) ** 2) * (v.co.y < hc.y - 0.04)
            v.co.y -= 0.03 * br * f                                                                         # a heavy brow ridge
            jw = max(0.0, (eyes[0].z - 0.06) - v.co.z) / 0.08 * (v.co.y < hc.y)
            v.co.y -= 0.035 * jw * f; v.co.z -= 0.02 * jw * f                                              # a longer, jutting jaw
        J = {'hips': (JP('pelvis'), JP('spine_01')), 'spine': (JP('spine_01'), JP('spine_02')), 'chest': (JP('spine_02'), JP('neck_01')),
             'neck': (JP('neck_01'), JP('head')), 'head': (JP('head'), JP('head', 1))}
        for sd, m in (('L', 'l'), ('R', 'r')):
            J.update({f'uarm.{sd}': (JP(f'upperarm_{m}'), JP(f'lowerarm_{m}')), f'farm.{sd}': (JP(f'lowerarm_{m}'), JP(f'hand_{m}')), f'hand.{sd}': (JP(f'hand_{m}'), JP(f'middle_03_{m}', 1)),
                      f'thigh.{sd}': (JP(f'thigh_{m}'), JP(f'calf_{m}')), f'shin.{sd}': (JP(f'calf_{m}'), JP(f'foot_{m}')), f'foot.{sd}': (JP(f'foot_{m}'), JP(f'ball_{m}', 1))})
        s.eyes = eyes; return h, J
    def adopt_body(s, h, color, kind='skin', game_faces=7000):
        """Make an imported mesh the creature's body: the sculpt (subdivided once) for the bake, a decimated copy for the game."""
        bpy.ops.object.select_all(action='DESELECT'); h.select_set(True); bpy.context.view_layer.objects.active = h
        h.data.materials.clear(); h.data.materials.append(s.mat(kind))
        lo = bpy.data.objects.new('body', h.data.copy()); s.scn.collection.objects.link(lo)
        sb = h.modifiers.new('sb', 'SUBSURF'); sb.levels = 1; bpy.ops.object.modifier_apply(modifier='sb')
        bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); bpy.context.view_layer.objects.active = lo
        dm = lo.modifiers.new('dm', 'DECIMATE'); dm.ratio = min(1.0, game_faces / max(1, len(lo.data.polygons))); bpy.ops.object.modifier_apply(modifier='dm')
        s.color(lo, color)
        for o in (h, lo):
            for p in o.data.polygons: p.use_smooth = True
        h.hide_render = True; h.hide_set(True); s.hi_src = h; s.body = lo; s.body_nf = len(lo.data.polygons); return lo
    def biped_muscles(s, w, P):
        """Muscle masses for a heavy biped (metres, z up, -y forward)."""
        V = Vector; M = []
        def seg(a, b, r0, r1, n=3, k=0.62, side=(0, 0, 0)):   # a run of ellipsoids along a bone, tapering from r0 to r1
            a, b = V(a), V(b); d = b - a
            for i in range(n):
                t = (i + 0.5) / n; r = r0 + (r1 - r0) * t; M.append(((a + d * t + V(side)) [:], (r, r * 0.92, d.length / n * k + r * 0.4), d))
        hd = P.get('head', 1)
        M += [((0, -0.01, 1.5), (0.25 * w, 0.17 * w, 0.24), None), ((0, 0.0, 1.27), (0.19 * w, 0.14 * w, 0.17), None), ((0, 0.01, 1.04), (0.2 * w, 0.14 * w, 0.12), None)]   # ribcage, waist, pelvis
        for x in (1, -1):
            M += [((0.1 * x * w, -0.1 * w, 1.58), (0.11 * w, 0.06, 0.08), None),                       # pectorals
                  ((0.12 * x * w, 0.04, 1.74), (0.12 * w, 0.07, 0.06), None),                         # trapezius
                  ((0.19 * x * w, 0.07, 1.42), (0.08 * w, 0.1, 0.2), (x * 0.3, 0.2, 1)),             # lats
                  ((0.34 * x * w, 0.0, 1.66), (0.11 * w, 0.11 * w, 0.12), (x, 0, -0.6)),             # deltoids
                  ((0.13 * x * w, 0.1, 1.0), (0.12 * w, 0.09, 0.11), None),                           # glutes
                  ((0.15 * x * w, -0.06 * w, 1.3), (0.06, 0.06, 0.13), None)]                         # obliques
            for row in range(3):   # a ridged abdomen
                M.append(((0.045 * x, -0.11 * w, 1.19 + row * 0.08), (0.045, 0.035, 0.035), None))
            sh, el, wr, hdp = V((0.34 * x * w, 0, 1.62)), V((0.5 * x * w, 0.02, 1.32)), V((0.6 * x * w, -0.08, 0.98)), V((0.65 * x * w, -0.12, 0.84))
            seg(sh, el, 0.1 * w, 0.07 * w, 3, side=(0, -0.025, 0)); seg(sh, el, 0.08 * w, 0.06 * w, 2, side=(0, 0.03, 0))   # biceps, triceps
            seg(el, wr, 0.085 * w, 0.05 * w, 3); M.append(((wr + (hdp - wr) * 0.6)[:], (0.055 * w, 0.035 * w, 0.08), hdp - wr))   # forearm, hand
            hp, kn, an, to = V((0.15 * x * w, 0, 0.95)), V((0.18 * x * w, -0.04, 0.55)), V((0.18 * x * w, 0.04, 0.13)), V((0.18 * x * w, -0.18, 0.05))
            seg(hp, kn, 0.14 * w, 0.085 * w, 3, side=(0, -0.03, 0)); seg(hp, kn, 0.11 * w, 0.07 * w, 2, side=(0, 0.04, 0))     # quads, hamstrings
            seg(kn, an, 0.065 * w, 0.045 * w, 3); M.append(((kn + (an - kn) * 0.3 + V((0, 0.05, 0)))[:], (0.07 * w, 0.065 * w, 0.12), an - kn))   # shin, calf
            M.append(((an + (to - an) * 0.45)[:], (0.055 * w, 0.1, 0.045), None))                                                 # foot
        M += [((0, -0.02, 1.8), (0.085 * w, 0.085 * w, 0.11), None), ((0, -0.03, 1.88), (0.08 * w, 0.08 * w, 0.07), None),   # a thick neck
              ((0, -0.04, 1.99), (0.13 * hd, 0.15 * hd, 0.14 * hd), None),                             # skull
              ((0, -0.1 * hd, 2.03), (0.11 * hd, 0.05, 0.035), None),                                  # brow ridge
              ((0, -0.11 * hd, 1.92), (0.085 * hd, 0.07, 0.05), None)]                                  # jaw
        return M
    # Dark-fantasy pass (PR 4): weathered bone plates over the spine, shoulders and forearms, glowing weak-point veins
    # that crack out from a core in the chest and run down the forearms, and the creature's own eye colour in them.
    def plate(s, at, size, normal, bone, col, curl=0.5):
        """A thin, curved bone plate: a shallow shell cut from a sphere, turned to face along `normal`, its rim chipped."""
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, radius=1.0); o = act()
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < curl], context='VERTS')
        R = random.Random(int(at[0] * 1000 + at[2] * 100))
        for v in bm.verts:
            if v.co.z < curl + 0.08: v.co *= 1 + R.uniform(-0.06, 0.02)   # a worn, chipped edge
        bm.to_mesh(o.data); bm.free()
        o.scale = (size[0], size[1], size[2]); o.location = Vector(at) - Vector(normal).normalized() * size[2] * curl * 0.95
        o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(Vector(normal).normalized())
        s.part(o, bone, col, 'horn', smooth=True, mods=[('SOLIDIFY', dict(thickness=0.03, offset=0))])
    def veins(s, pts_list, bone, col, r=0.007):
        """Glowing cracks: thin tubes along a path, pressed onto the skin so they read as fissures, not wires."""
        objs = []
        for pts in pts_list: objs += [seg_cone(pts[i], pts[i + 1], r * (1 - 0.6 * i / len(pts)), r * (1 - 0.6 * (i + 1) / len(pts)), 5) for i in range(len(pts) - 1)]
        for o in objs:
            sw = o.modifiers.new('sw', 'SHRINKWRAP'); sw.target = s.body; sw.wrap_method = 'NEAREST_SURFACEPOINT'; sw.offset = 0.002
        s.part(objs, bone, col, 'glow')
    # Dark-fantasy pass (PR 4): weathered bone plates over the spine, shoulders and forearms, and glowing weak-point cracks
    # that branch out from a core in the chest and run down the forearms, in the creature's own eye colour.
    def dark_fantasy(s, P, w=1.0, chest=(0, -0.02, 1.52), spine_y=0.17, zs=(1.05, 1.85), arms=True):
        R = random.Random(7); bone = P.get('bonecol', (0.58, 0.52, 0.42)); glow = P.get('eye', (1, 0.5, 0.1))
        n = 7 if P.get('plates', True) else 0
        for k in range(n):   # a ridge of spine plates, largest between the shoulders
            t = k / (n - 1); z = zs[0] + (zs[1] - zs[0]) * t; r = (0.05 + 0.04 * math.sin(math.pi * t)) * w
            s.plate((0, spine_y * w + 0.02, z), (r, r * 1.3, r * 0.8), (0, 1, 0.25), 'chest' if z > 1.45 else 'spine' if z > 1.15 else 'hips', bone, 0.4)
        if arms:
            for sd, x in (('L', 1), ('R', -1)):
                MJ = getattr(s, 'mj', None); shp = Vector(MJ[f'uarm.{sd}'][0]) if MJ else Vector((0.34 * x * w, 0, 1.66))
                el_, wr_ = (Vector(MJ[f'farm.{sd}'][0]), Vector(MJ[f'farm.{sd}'][1])) if MJ else (Vector((0.5 * x * w, 0.02, 1.32)), Vector((0.6 * x * w, -0.08, 0.98)))
                for k in range(3 if P.get('plates', True) else 0):   # overlapping shoulder plates, like a pauldron of bone
                    s.plate((shp + Vector(((0.03 + k * 0.035) * x * w, 0.0, 0.12 - k * 0.075)))[:], ((0.13 - k * 0.02) * w, (0.12 - k * 0.015) * w, 0.08 * w), (x * 0.55, 0, 1), f'uarm.{sd}', bone, 0.35)
                for k in range(3 if P.get('plates', True) else 0):   # forearm plates
                    t = 0.25 + 0.25 * k; p_ = el_.lerp(wr_, t)
                    s.plate((p_ + Vector((0.05 * x * w, 0.03, 0)))[:], (0.05 * w, 0.045 * w, 0.06 * w), (x, 0.4, 0), f'farm.{sd}', bone, 0.4)
                a_, b_ = el_ + Vector((0, -0.04, 0)), wr_ + Vector((0, -0.05, 0.02))
                s.veins([[a_.lerp(b_, i / 6) + Vector((R.uniform(-0.012, 0.012), 0, R.uniform(-0.01, 0.01))) for i in range(7)]], f'farm.{sd}', glow, 0.006)
        c0 = Vector(chest) + Vector((0, -0.17 * w, 0.03))   # the weak point: a cracked, glowing wound over the heart
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.03 * w, location=c0); s.part(act(), 'chest', glow, 'glow')
        paths = []
        for k in range(6):   # branching fissures, jagged and of uneven length
            ang = k / 6 * T + R.uniform(-0.3, 0.3); L = R.uniform(0.07, 0.16) * w; pts = [c0]
            for i in range(5): pts.append(pts[-1] + Vector((math.cos(ang + R.uniform(-0.5, 0.5)) * L / 5, 0, math.sin(ang + R.uniform(-0.5, 0.5)) * L / 5)))
            paths.append(pts)
            if R.random() < 0.6: paths.append([pts[2], pts[2] + Vector((math.cos(ang + 0.9) * L * 0.3, 0, math.sin(ang + 0.9) * L * 0.3))])
        s.veins(paths, 'chest', glow, 0.006)
    def scarred(s, base):
        """Skin colour with old scars: thin pale-red welts slashed across the body, and darker grime in the creases."""
        cuts = [(Vector((math.cos(a), 0.3, math.sin(a))).normalized(), o) for a, o in ((0.6, 0.0), (2.2, 0.13), (-0.9, 0.31), (1.4, -0.22), (2.9, 0.4))]
        def f(co):
            c = base(co) if callable(base) else base; d = min(abs((co.dot(n) - o) % 0.37 - 0.18) for n, o in cuts)
            k = max(0.0, 1 - d / 0.006) * (0.5 + 0.5 * math.sin(co.x * 40 + co.z * 31))
            return (c[0] * (1 - k) + 0.55 * k, c[1] * (1 - k) + 0.22 * k, c[2] * (1 - k) + 0.18 * k)
        return f
    # Film-level surface detail: a copy of the body is subdivided to about half a million faces and sculpted by
    # layered displacement per surface (muscle lumps, scales and wrinkles on skin, cracks on stone, ridges on horn,
    # pitting on armour, folds on cloth). Its colour (with crevices darkened by curvature) and its surface normals are
    # then baked onto the game mesh's UVs, so the light in the game sees every scale without the extra geometry.
    def detail(s, b, res):
        vl = bpy.context.view_layer; bpy.ops.object.select_all(action='DESELECT'); b.select_set(True); vl.objects.active = b
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.006); bpy.ops.object.mode_set(mode='OBJECT')
        src = getattr(s, 'hi_src', None)
        hi = bpy.data.objects.new('hi', (src.data if src else b.data).copy()); s.scn.collection.objects.link(hi); hi.matrix_world = b.matrix_world
        if src:   # the sculpted surface: give it the body's colours, transferred from the game mesh
            dt = hi.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = b; dt.use_loop_data = False; dt.use_vert_data = True; dt.data_types_verts = {'COLOR_VERTEX'}; dt.vert_mapping = 'NEAREST'
            bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); bpy.context.view_layer.objects.active = hi
            bpy.ops.object.datalayout_transfer(modifier='dt'); bpy.ops.object.modifier_apply(modifier='dt')
            # and the parts (horns, plates, claws, glowing veins), copied from the game mesh, so they bake too
            pm = b.data.copy(); bm = bmesh.new(); bm.from_mesh(pm); sk = [i for i, m in enumerate(b.data.materials) if m.name.split('.')[0] == 'skin']; nf = getattr(s, 'body_nf', None); bm.faces.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.index < nf if nf is not None else f.material_index in sk)], context='FACES'); bm.to_mesh(pm); bm.free()
            po = bpy.data.objects.new('parts', pm); s.scn.collection.objects.link(po); po.matrix_world = b.matrix_world
            bpy.ops.object.select_all(action='DESELECT'); po.select_set(True); hi.select_set(True); bpy.context.view_layer.objects.active = hi; bpy.ops.object.join()
        kinds = [m.name.split('.')[0] for m in b.data.materials]
        for i, k in enumerate(kinds):
            vg = hi.vertex_groups.get('k_' + k) or hi.vertex_groups.new(name='k_' + k)
            vg.add(list({v for p in hi.data.polygons if p.material_index == i for v in p.vertices}), 1.0, 'REPLACE')
        if not src: hi.modifiers.new('sub', 'SUBSURF').levels = 3
        def disp(kind, tex, scale, strength, **kw):
            if 'k_' + kind not in hi.vertex_groups: return
            t = bpy.data.textures.new(kind + tex, tex); t.noise_scale = scale
            for k_, v_ in kw.items(): setattr(t, k_, v_)
            d = hi.modifiers.new(kind + tex, 'DISPLACE'); d.texture = t; d.strength = strength; d.vertex_group = 'k_' + kind; d.texture_coords = 'LOCAL'; d.mid_level = 0.5
        disp('skin', 'CLOUDS', 0.22, 0.03 if s.name != 'elder' else 0.006)   # muscle and sinew
        if s.name != 'elder': disp('skin', 'VORONOI', 0.018, 0.007, distance_metric='DISTANCE')    # scales (people have none)
        disp('skin', 'CLOUDS', 0.035, 0.005, noise_depth=4)                  # wrinkles
        if getattr(s, 'df', False): disp('skin', 'WOOD', 0.012, 0.004, wood_type='BANDNOISE', turbulence=3.0)   # muscle fibre striations
        disp('rock', 'VORONOI', 0.07, 0.035); disp('rock', 'CLOUDS', 0.025, 0.012)
        disp('horn', 'MARBLE', 0.02, 0.005); disp('armor', 'CLOUDS', 0.015, 0.0025)
        disp('cloth', 'WOOD', 0.05, 0.0015 if getattr(s, 'df', False) else 0.006 if s.name != 'elder' else 0.003, wood_type='BANDNOISE', turbulence=8.0)
        vl.objects.active = hi
        for m in list(hi.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
        hm = bpy.data.materials.new('hiBake'); hm.use_nodes = True; nt = hm.node_tree; nt.nodes.clear(); N = nt.nodes.new; Lk = nt.links.new
        out = N('ShaderNodeOutputMaterial'); em = N('ShaderNodeEmission'); at = N('ShaderNodeVertexColor'); at.layer_name = 'Col'; geo = N('ShaderNodeNewGeometry')
        mr = N('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = 0.44; mr.inputs['From Max'].default_value = 0.56; mr.inputs['To Min'].default_value = 0.55; mr.inputs['To Max'].default_value = 1.15
        mul = N('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
        Lk(geo.outputs['Pointiness'], mr.inputs['Value']); Lk(at.outputs['Color'], mul.inputs[6]); Lk(mr.outputs['Result'], mul.inputs[7]); Lk(mul.outputs[2], em.inputs['Color']); Lk(em.outputs[0], out.inputs[0])
        hi.data.materials.clear(); hi.data.materials.append(hm)
        imgs = {'albedo': bpy.data.images.new(s.name + '_albedo', res, res), 'normal': bpy.data.images.new(s.name + '_normal', res, res)}
        imgs['normal'].colorspace_settings.name = 'Non-Color'
        nodes = []
        for m in b.data.materials:
            m.use_nodes = True; tn = m.node_tree.nodes.new('ShaderNodeTexImage'); m.node_tree.nodes.active = tn; nodes.append(tn)
        bk = s.scn.render.bake; bk.target = 'IMAGE_TEXTURES'; bk.use_selected_to_active = True; bk.cage_extrusion = 0.02; bk.max_ray_distance = 0.045; bk.margin = 6
        s.scn.cycles.samples = 1
        bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); b.select_set(True); vl.objects.active = b
        for kind, btype in (('albedo', 'EMIT'), ('normal', 'NORMAL')):
            for tn in nodes: tn.image = imgs[kind]
            bpy.ops.object.bake(type=btype)
            imgs[kind].filepath_raw = os.path.join(OUT, f'{s.name}_{kind}.png'); imgs[kind].file_format = 'PNG'; imgs[kind].save()
        for m, tn in zip(b.data.materials, nodes): m.node_tree.nodes.remove(tn)
        bk.use_selected_to_active = False; s.scn.cycles.samples = 16
        bpy.data.objects.remove(hi); print('DETAIL', s.name, flush=True)
    def finish(s, anims, height):
        b = s.body
        bpy.ops.object.select_all(action='DESELECT'); b.select_set(True); s.rig.select_set(True); bpy.context.view_layer.objects.active = s.rig
        bpy.ops.object.parent_set(type='ARMATURE_AUTO')
        for o, bn in s.parts:
            if callable(bn):   # a part that bends with several bones (a wing membrane, a robe)
                for v in o.data.vertices:
                    for n_, w_ in bn(o.matrix_world @ v.co):
                        if w_ > 1e-3: (o.vertex_groups.get(n_) or o.vertex_groups.new(name=n_)).add([v.index], w_, 'REPLACE')
                continue
            vg = o.vertex_groups.new(name=bn); vg.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
        bpy.ops.object.select_all(action='DESELECT')
        for o, _ in s.parts: o.select_set(True)
        b.select_set(True); bpy.context.view_layer.objects.active = b
        if s.parts: bpy.ops.object.join()
        # bake ambient occlusion into a vertex colour and darken the paint with it
        ao = b.data.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT'); b.data.color_attributes.active_color = ao
        for m in b.data.materials:
            m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); bs = nt.nodes.new('ShaderNodeBsdfPrincipled'); nt.links.new(bs.outputs[0], out.inputs[0])
        bpy.ops.object.select_all(action='DESELECT'); b.select_set(True); bpy.context.view_layer.objects.active = b
        s.scn.render.bake.target = 'VERTEX_COLORS'; bpy.ops.object.bake(type='AO')
        col = b.data.color_attributes['Col']
        hv = {v for p in b.data.polygons if b.data.materials[p.material_index].name.split('.')[0] == 'horn' for v in p.vertices}   # thin bone shells: no black specks where plates overlap
        for i in range(len(b.data.vertices)):
            a = ao.data[i].color[0]; c = col.data[i].color; k = (0.62 + 0.38 * a) if i in hv else 0.35 + 0.65 * a
            col.data[i].color = (c[0] * k, c[1] * k, c[2] * k, 1)
        b.data.color_attributes.remove(ao); b.data.color_attributes.active_color = b.data.color_attributes['Col']
        if not b.data.uv_layers: b.data.uv_layers.new(name='UVMap')
        if os.environ.get('NODETAIL') != '1': s.detail(b, int(os.environ.get('RES', 1024)))
        if getattr(s, 'hi_src', None): bpy.data.objects.remove(s.hi_src); s.hi_src = None   # the sculpt is only for the bake
        wa = b.data.attributes.get('wisp_h')
        if wa is not None:   # the tattered hem: its colour is in the baked map, so the vertex colour carries the fade (alpha) the game cuts by
            wi = [i for i, m in enumerate(b.data.materials) if m.name.split('.')[0] == 'wisp']; col = b.data.color_attributes['Col']
            for p in b.data.polygons:
                if p.material_index in wi:
                    for vi in p.vertices: col.data[vi].color = (1, 1, 1, wa.data[vi].value)
            b.data.attributes.remove(wa)
        tri = b.modifiers.new('tri', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='tri')
        # animations
        PB = s.rig.pose.bones
        for pb in PB: pb.rotation_mode = 'XYZ'
        s.rig.animation_data_create()
        for name, keys in anims.items():
            a = bpy.data.actions.new(name); a.use_fake_user = True; s.rig.animation_data.action = a
            for f in sorted(keys):
                for pb in PB: pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
                for bn, r in keys[f].items():
                    if bn == 'loc': PB[s.rootb].location = (r[0], r[2], -r[1]); continue
                    if bn in PB: PB[bn].rotation_euler = r
                for pb in PB: pb.keyframe_insert('rotation_euler', frame=f, group=pb.name)
                PB[s.rootb].keyframe_insert('location', frame=f, group=s.rootb)
        s.rig.animation_data.action = bpy.data.actions['idle']
        for pb in PB: pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
        # scale to the game's size: 'height' metres tall
        zmax = max((b.matrix_world @ v.co).z for v in b.data.vertices); k = height / zmax
        s.rig.scale = (k, k, k); b.scale = (1, 1, 1)
        print('CREATURE', s.name, len(b.data.polygons), 'tris', flush=True)
        bpy.ops.object.select_all(action='SELECT')
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, s.name + '.glb'), export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_apply=True, export_yup=True,
            export_skins=True, export_force_sampling=True, export_frame_step=2, export_optimize_animation_size=True, export_materials='EXPORT', export_image_format='NONE', export_vertex_color='ACTIVE', export_all_vertex_colors=False)

def wave(n, f): return {i * n // 4: f(i / 4 * T) for i in range(5)}

# ---------------- body plans ----------------
BONES = ('hips', 'spine', 'chest', 'neck', 'head', 'uarm.L', 'farm.L', 'hand.L', 'thigh.L', 'shin.L', 'foot.L', 'uarm.R', 'farm.R', 'hand.R', 'thigh.R', 'shin.R', 'foot.R')
def nearest_bone(MJ, co):
    best, bn = 9.0, 'chest'
    for n in BONES:
        a, b = Vector(MJ[n][0]), Vector(MJ[n][1]); ab = b - a; t = max(0.0, min(1.0, (co - a).dot(ab) / max(1e-9, ab.length_squared))); d = (co - a - ab * t).length
        if n in ('spine', 'chest', 'hips'): d *= 0.8   # the trunk is broad
        if d < best: best, bn = d, n
    return bn
def shell(c, MJ, keep, off, col, kind='armor', thick=0.008, gaps=True, name='shell'):
    """Armour that fits the body: a copy of the body's surface where keep(co) holds, pushed out along its normals and
    given a thickness, each vertex following its nearest bone, and split into separate plates at the joints."""
    bm = bmesh.new(); bm.from_mesh(c.body.data); bm.normal_update()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(v.co)], context='VERTS')
    nb = {v: nearest_bone(MJ, v.co) for v in bm.verts}
    if gaps: bmesh.ops.delete(bm, geom=[f for f in bm.faces if len({nb[v] for v in f.verts}) > 1], context='FACES')
    for v in bm.verts: v.co += v.normal * off
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); c.scn.collection.objects.link(o)
    c.part(o, lambda co: [(nearest_bone(MJ, co), 1.0)], col, kind, mods=[('SOLIDIFY', dict(thickness=thick, offset=1))] if thick > 0 else []); return o
def lamellar(base, trim, rowh=0.032, w=0.045):
    """Steel painted as lamellar: rows of small overlapping plates with dark seams, a little rust, gold at the belt."""
    def f(co):
        r = co.z / rowh; fr = r % 1.0; cx = (co.x + (0.5 * w if int(r) % 2 else 0)) / w % 1.0; seam = fr < 0.13 or cx < 0.08
        k = 0.45 if seam else 1.0 - 0.12 * fr
        rust = 0.5 + 0.5 * math.sin(co.x * 31 + co.z * 17) * math.sin(co.y * 23)
        col = tuple(b_ * k * (1 - 0.15 * rust) + (0.08 * rust if i == 0 else 0.03 * rust if i == 1 else 0) for i, b_ in enumerate(base))
        return col
    return f
def dark_plate(c, P, MJ):
    """The fallen knight's armour, Persian in cut: lamellar plate over the whole body in separate plates, a pointed
    helm with a spike and a narrow eye slit, a mail drape over the neck, gold trim, and a tattered cloak."""
    steel, gold = P.get('steel', (0.2, 0.2, 0.22)), (0.55, 0.38, 0.12)
    hz, nz = MJ['head'][0][2], MJ['neck'][0][2]; e = c.eyes
    shell(c, MJ, lambda co: co.z < nz - 0.02 and co.z > 0.03, 0.028, lamellar(steel, gold), name='plate', thick=0)
    ey, ez = (e[0].y + e[1].y) / 2, (e[0].z + e[1].z) / 2   # the eye slit is cut out of the helm, so the eyes burn through it
    shell(c, MJ, lambda co: co.z > hz + 0.0 and not (abs(co.z - ez) < 0.017 and co.y < ey + 0.03 and abs(co.x) < 0.075), 0.03, lambda co: gold if co.z < hz + 0.035 else steel, gaps=False, name='helm', thick=0.012)
    shell(c, MJ, lambda co: nz - 0.04 < co.z < hz + 0.02, 0.045, lambda co: tuple(v * (0.55 + 0.25 * abs(math.sin(co.z * 260) * math.sin(co.x * 200))) for v in (0.42, 0.42, 0.44)), gaps=False, name='mail', thick=0.006)
    top = Vector(MJ['head'][1]) + Vector((0, 0, 0.02))
    c.part(seg_cone(top[:], (top + Vector((0, 0.02, 0.2)))[:], 0.03, 0.003, 8), 'head', gold, 'armor')
    hp = Vector(MJ['hips'][0])   # a gold-studded belt
    bpy.ops.mesh.primitive_torus_add(major_radius=0.2, minor_radius=0.022, major_segments=24, minor_segments=6, location=(0, hp.y + 0.01, hp.z - 0.02)); bt = act(); bt.scale = (1.0, 0.8, 1)
    c.part(bt, 'hips', gold, 'armor')
    cape(c, P, MJ)
def cape(c, P, MJ):
    """A heavy cloak from the shoulders to the calves, in vertical folds, its lower part torn into the same tattered hem."""
    sh = Vector(MJ['uarm.L'][0]); top = sh.z + 0.02; by = back_y(c.body, 0.0, top - 0.12) + 0.05; zb = 0.42; zh = 0.85; N = 30; col = P.get('capecol', (0.2, 0.05, 0.05))
    def pt(u, z):
        t = (top - z) / (top - zb); half = 0.3 + 0.12 * t; x = (u - 0.5) * 2 * half
        fold = (0.02 + 0.06 * t) * (1 - abs(math.sin(u * 9 + z * 1.3))) ** 1.6
        return Vector((x, by + 0.05 * x * x / 0.09 + 0.18 * t * t + fold, z))
    for kind, z0, z1, rows in (('cloth', zh, top, 14), ('wisp', zb, zh, 8)):
        bm = bmesh.new(); hl = bm.verts.layers.float.new('wisp_h') if kind == 'wisp' else None; G = []
        for j in range(rows + 1):
            z = z1 - (z1 - z0) * j / rows; r_ = []
            for i in range(N + 1):
                v = bm.verts.new(pt(i / N, z))
                if hl: v[hl] = (zh - z) / (zh - zb)
                r_.append(v)
            G.append(r_)
        for j in range(rows):
            for i in range(N): bm.faces.new((G[j][i], G[j][i + 1], G[j + 1][i + 1], G[j + 1][i]))
        me = bpy.data.meshes.new('cape'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('cape', me); c.scn.collection.objects.link(o)
        def w(co):
            t = max(0.0, min(1.0, (co.z - (top - 0.5)) / 0.4)); return [('chest', t), ('hips', 1 - t)]
        c.part(o, w, lambda co: tuple(v * (0.6 + 0.4 * (1 - abs(math.sin(co.x * 30 + co.z * 2)))) for v in col), kind)
def gada(c, P, MJ):
    """The brute's mace: a long iron shaft with a gold-banded grip and a heavy fluted head crowned with a spike."""
    h0, h1 = Vector(MJ['hand.R'][0]), Vector(MJ['hand.R'][1]); g = h0.lerp(h1, 0.6); d = Vector((0, -0.75, 0.45)).normalized()
    a, b = g - d * 0.22, g + d * 1.05; iron, gold = (0.16, 0.15, 0.15), (0.6, 0.42, 0.14)
    c.part(seg_cone(a[:], b[:], 0.026, 0.034, 10), 'hand.R', iron, 'armor')
    for t in (0.18, 0.3):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.033, minor_radius=0.009, major_segments=14, minor_segments=5, location=a.lerp(b, t)); r_ = act()
        r_.rotation_mode = 'QUATERNION'; r_.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d); c.part(r_, 'hand.R', gold, 'armor')
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.16, location=b + d * 0.12); hd = act(); hd.scale = (1, 1, 1.15)
    hd.rotation_mode = 'QUATERNION'; hd.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d); apply_tf(hd, True)
    bm = bmesh.new(); bm.from_mesh(hd.data); cen = b + d * 0.12
    for v in bm.verts:   # eight flanges round the head
        r = v.co - cen; ax = r - d * r.dot(d)
        if ax.length > 1e-4:
            side = d.cross(Vector((1, 0, 0))).normalized(); ang = math.atan2(ax.dot(d.cross(side)), ax.dot(side))
            v.co += ax.normalized() * 0.05 * max(0.0, math.cos(ang * 8)) ** 6 * (1 - abs(r.dot(d)) / 0.2)
    bm.to_mesh(hd.data); bm.free(); c.part(hd, 'hand.R', iron, 'armor', smooth=False)
    c.part(seg_cone((b + d * 0.28)[:], (b + d * 0.46)[:], 0.03, 0.002, 8), 'hand.R', gold, 'armor')
def shamshir(c, P, MJ):
    """A long curved sword held point-forward: a single-edged blade sweeping up toward its tip, a gold cross-guard."""
    h0, h1 = Vector(MJ['hand.R'][0]), Vector(MJ['hand.R'][1]); g = h0.lerp(h1, 0.6); d = Vector((0, -0.92, -0.38)).normalized(); up = Vector((0, -0.35, 0.95)).normalized()
    steel, gold = (0.62, 0.64, 0.68), (0.6, 0.42, 0.14)
    c.part(seg_cone((g - d * 0.13)[:], (g + d * 0.1)[:], 0.018, 0.018, 8), 'hand.R', (0.12, 0.06, 0.04), 'armor')
    bpy.ops.mesh.primitive_cube_add(size=1, location=g + d * 0.11); gd = act(); gd.scale = (0.2, 0.03, 0.03); c.part(gd, 'hand.R', gold, 'armor')
    bm = bmesh.new(); prev = None; n = 16
    for i in range(n + 1):   # the blade: an arc, widest a third of the way, curving up to the point
        t = i / n; p_ = g + d * (0.12 + 0.95 * t) + up * (0.22 * t * t); wdt = 0.05 * (1 - t ** 3) * (0.85 + 0.3 * math.sin(math.pi * min(1, t * 1.5)))
        row = [bm.verts.new(p_), bm.verts.new(p_ - up * wdt)]
        if prev: bm.faces.new((prev[0], prev[1], row[1], row[0]))
        prev = row
    me = bpy.data.meshes.new('blade'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('blade', me); c.scn.collection.objects.link(o)
    c.part(o, 'hand.R', steel, 'armor', mods=[('SOLIDIFY', dict(thickness=0.008, offset=0))])
def stone_col(base):
    """Weathered stone: patches lighter and darker, with dark lichen in the creases of the body."""
    def f(co):
        k = 0.8 + 0.2 * math.sin(co.x * 13 + co.z * 7) * math.sin(co.y * 11 - co.z * 5) + 0.1 * math.sin(co.z * 40)
        return tuple(v * k for v in base)
    return f
def stone_slabs(c, P, MJ):
    """Slabs of rock grown out of the stone giant's body: big on the shoulders, back and forearms, cracked between,
    each pushed out along the body's surface and following its nearest bone."""
    R = random.Random(11); vs = [v for v in c.body.data.vertices if v.co.z > 0.35 and v.co.z < MJ['neck'][0][2] + 0.02]
    picks = sorted(R.sample(vs, min(len(vs), 46)), key=lambda v: -v.co.z)
    for v in picks:
        co, nrm = Vector(v.co), Vector(v.normal); big = 1.6 if (abs(co.x) > 0.18 and co.z > MJ['chest'][0][2] + 0.2) or nrm.y > 0.6 else 1.0
        if nrm.y < -0.6 and abs(co.x) < 0.12 and co.z > MJ['chest'][0][2]: continue   # keep the chest wound clear
        r = R.uniform(0.05, 0.09) * big
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=co + nrm * r * 0.25); rk = act()
        rk.rotation_mode = 'QUATERNION'; rk.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(nrm); rk.scale = (R.uniform(0.9, 1.3), R.uniform(0.9, 1.3), R.uniform(0.35, 0.55))
        c.part(rk, nearest_bone(MJ, co), tuple(x * R.uniform(0.8, 1.15) for x in P['skin']), 'rock', smooth=False)
def back_y(o, x, z, r=0.04):
    """How far back the body's surface is at (x, z): where a wing roots on the shoulder blade."""
    ys = [v.co.y for v in o.data.vertices if abs(v.co.x - x) < r and abs(v.co.z - z) < r]
    return max(ys) if ys else 0.12
def bat_wing(c, P, sd, x, J):
    """A demon's wing: an arm of bone (shoulder, elbow, wrist) with a hooked thumb claw, three long finger ribs and a dark
    leather membrane stretched between them and down to the hip, its trailing edge scalloped between the fingertips.
    The membrane is painted darker over the bones and a deep translucent red between them, with fine veins, and bends
    with the wing bones and the body."""
    S_, El, W_, hip = J; V = Vector
    tips = [W_ + V((0.62 * x, 0.06, -0.28)), W_ + V((0.42 * x, 0.12, -0.92)), W_ + V((-0.02 * x, 0.1, -1.2))]
    body = V((0.2 * x, S_.y - 0.02, hip.z + 0.12))
    bone_col = (0.16, 0.09, 0.07)
    c.part(seg_cone(S_[:], El[:], 0.038, 0.03, 8), f'wing.{sd}0', bone_col, 'horn')
    c.part(seg_cone(El[:], W_[:], 0.03, 0.022, 8), f'wing.{sd}1', bone_col, 'horn')
    for p_ in (El, W_):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.038, location=p_); c.part(act(), f'wing.{sd}1', bone_col, 'horn')
    for i, t_ in enumerate(tips):   # finger ribs: two joints each, the last segment a little bent back, a small claw at the tip
        mid = W_.lerp(t_, 0.55) + V((0, 0.03, 0.02 * (2 - i)))
        c.part([seg_cone(W_[:], mid[:], 0.02, 0.014, 7), seg_cone(mid[:], t_[:], 0.014, 0.004, 7)], f'wing.{sd}1', bone_col, 'horn')
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.02, location=mid); c.part(act(), f'wing.{sd}1', bone_col, 'horn')
        d_ = (t_ - mid).normalized(); c.part(horn(t_[:], d_[:], 0.06, 0.008, (0, 0, -1), 3), f'wing.{sd}1', (0.08, 0.06, 0.05), 'horn')
    c.part(horn((W_ + V((0, -0.02, 0.02)))[:], (0.35 * x, -0.3, 0.6), 0.16, 0.022, (0.2 * x, -0.6, -0.4), 4), f'wing.{sd}1', (0.1, 0.07, 0.06), 'horn')   # the thumb claw
    # the membrane: a ruled surface from a root line (the wrist, then back along the arm to the shoulder) to the trailing
    # edge (fingertip to fingertip, then down to the hip), scalloped inward between the tips and billowing back a little
    U, Vn = 16, 9
    def arm_at(t):   # wrist (0) back to the shoulder (1)
        return W_.lerp(El, t * 2) if t < 0.5 else El.lerp(S_, t * 2 - 1)
    sectors = [((lambda t: W_), tips[0], tips[1]), ((lambda t: W_), tips[1], tips[2]), (arm_at, tips[2], body)]
    rows = []
    for si, (root, a_, b_) in enumerate(sectors):
        for j in range(U + (1 if si == len(sectors) - 1 else 0)):
            t = j / U; e = a_.lerp(b_, t); r = root(t); sag = math.sin(math.pi * t) * (0.2 if si < 2 else 0.3)
            e = e.lerp(r, sag)   # the scallop
            rows.append((r, e, math.sin(math.pi * t)))
    bm = bmesh.new(); grid = []; seen = {}
    def vert(p_):   # the fan sectors share one vertex at the wrist
        key = tuple(round(c_, 5) for c_ in p_)
        if key not in seen: seen[key] = bm.verts.new(p_)
        return seen[key]
    for r, e, bl in rows:
        grid.append([vert(r.lerp(e, k / Vn) + V((0, 0.09 * bl * math.sin(math.pi * k / Vn), 0))) for k in range(Vn + 1)])   # billowing back
    for i in range(len(grid) - 1):
        for k in range(Vn):
            q = []
            for v_ in (grid[i][k], grid[i + 1][k], grid[i + 1][k + 1], grid[i][k + 1]):
                if v_ not in q: q.append(v_)
            if len(q) >= 3:
                try: bm.faces.new(q)
                except ValueError: pass
    me = bpy.data.meshes.new('mem'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('mem', me); c.scn.collection.objects.link(o)
    ribs = [(S_, El), (El, W_)] + [(W_, t_) for t_ in tips]
    def dseg(p_, a, b):
        ab = b - a; t = max(0.0, min(1.0, (p_ - a).dot(ab) / ab.length_squared)); return (p_ - a - ab * t).length
    def paint(co):   # dark over the bones, a translucent blood-red between them, with fine veins
        d = min(dseg(co, a, b) for a, b in ribs); k = min(1.0, d / 0.22)
        ang = math.atan2(co.z - W_.z, (co.x - W_.x) * x); vein = max(0.0, 1 - abs(math.sin(ang * 9 + d * 14)) * 12) * (0.4 + 0.6 * k)
        base = (0.035 + 0.11 * k, 0.012 + 0.014 * k, 0.012 + 0.008 * k)
        return (base[0] + 0.16 * vein, base[1] + 0.03 * vein, base[2] + 0.012 * vein)
    def weights(co):   # the root follows the chest, the rest the wing's arm and hand
        t0 = max(0.0, min(1.0, (abs(co.x) - 0.25) / 0.3)); t1 = max(0.0, min(1.0, (abs(co.x) - abs(El.x) + 0.15) / 0.3))
        if co.z < hip.z + 0.45 and abs(co.x) < 0.5: t0 *= max(0.0, (abs(co.x) - 0.2) / 0.3)
        return [('chest', 1 - t0), (f'wing.{sd}0', t0 * (1 - t1)), (f'wing.{sd}1', t0 * t1)]
    c.part(o, weights, paint, 'membrane')
def robe(c, P):
    """The sand-wraith's robe: heavy cloth falling from the shoulders in sharp vertical folds that deepen and twist toward
    the hem, ending in a tattered band (the 'wisp' surface, cut away in long tongues and holes by the game's shader)
    that floats above the ground."""
    cl = P['cloth']; N, Z0, Z1, ZH = 72, 0.16, 1.52, 0.62   # rings around, hem bottom, top, where the tattered band starts
    def rad(z):
        t = (z - Z0) / (Z1 - Z0)
        return 0.47 - 0.25 * t
    def fold(a, z):
        t = (Z1 - z) / (Z1 - Z0); ph = 0.35 * math.sin(z * 2.3 + a * 2) + 0.25 * t
        f1 = 1 - abs(math.sin(5 * a + ph)); f2 = 1 - abs(math.sin(13 * a + 1.7 * ph + 0.8))   # sharp crests, deep valleys
        return (0.035 + 0.24 * t ** 1.1) * (f1 ** 2.2 - 0.3) + 0.06 * t * (f2 ** 2.5 - 0.3)
    def ring(z): return [Vector((math.cos(i / N * T) * rad(z) * (1 + fold(i / N * T, z)), math.sin(i / N * T) * rad(z) * (1 + fold(i / N * T, z)) * 0.88, z)) for i in range(N)]
    def build(zs, kind, col, h=None):
        bm = bmesh.new(); hl = bm.verts.layers.float.new('wisp_h') if h else None; R_ = []
        for z in zs:
            r_ = [bm.verts.new(p_) for p_ in ring(z)]
            if h:
                for v in r_: v[hl] = h(z)
            R_.append(r_)
        for j in range(len(R_) - 1):
            for i in range(N): bm.faces.new((R_[j][i], R_[j][(i + 1) % N], R_[j + 1][(i + 1) % N], R_[j + 1][i]))
        me = bpy.data.meshes.new(kind); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(kind, me); c.scn.collection.objects.link(o)
        def w(co):
            t = max(0.0, min(1.0, (co.z - 1.15) / 0.3)); return [('root', 1 - t), ('chest', t)]
        c.part(o, w, col, kind); return o
    top = [ZH + (Z1 - ZH) * k / 26 for k in range(27)]; hem = [Z0 + (ZH - Z0) * k / 10 for k in range(11)]
    def paint(co, lo=0.72):   # darker in the deep valleys of the folds and toward the dusty hem
        f = fold(math.atan2(co.y / 0.88, co.x), co.z) / (0.035 + 0.24 * ((Z1 - co.z) / (Z1 - Z0)) ** 1.1)
        k = (lo + (1 - lo) * min(1.0, max(0.0, (co.z - 0.3) / 1.2))) * (0.62 + 0.38 * max(0.0, min(1.0, f + 0.3)))
        return tuple(v * k for v in cl)
    build(top, 'cloth', paint)
    build(hem, 'wisp', lambda co: paint(co, 0.6), h=lambda z: (ZH - z) / (ZH - Z0))
def crooked_hand(c, sd, x, a_, b_, R):
    """Long gaunt fingers, bent at crooked angles at each knuckle and hooked into talons."""
    d = (b_ - a_).normalized(); side = d.cross(Vector((0, 0, 1))).normalized(); down = side.cross(d).normalized()
    if down.z > 0: down = -down
    col = (0.62, 0.58, 0.5); b_ = a_ + d * 0.1
    c.part(seg_cone((a_ - d * 0.03)[:], b_[:], 0.036, 0.03, 8), f'hand.{sd}', (0.32, 0.28, 0.22), 'horn')
    for k in range(5):
        th = k == 4; sp = (-0.75 if th else (k - 1.5) * 0.28) * x
        base = b_ + side * ((k - 1.5) * 0.026 * x if not th else -0.03 * x) - d * (0.05 if th else 0.0)
        dirv = (Matrix.Rotation(sp, 3, down) @ d).normalized(); p0 = base; segs = [0.075, 0.06, 0.055] if not th else [0.06, 0.05]
        for j, L in enumerate(segs):
            dirv = (Matrix.Rotation(R.uniform(0.35, 0.75), 3, side * -x) @ dirv).normalized()          # curl down
            dirv = (Matrix.Rotation(R.uniform(-0.25, 0.25), 3, down) @ dirv).normalized()           # a crooked sideways kink
            p1 = p0 + dirv * L; last = j == len(segs) - 1
            c.part(seg_cone(p0[:], p1[:], 0.012 - 0.003 * j, 0.0012 if last else 0.009 - 0.002 * j, 6), f'hand.{sd}', col if not last else (0.3, 0.27, 0.24), 'horn')
            if not last:
                bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.0135 - 0.003 * j, location=p1); c.part(act(), f'hand.{sd}', col, 'horn')
            p0 = p1
def biped(name, P):
    c = Creature(name); bulk = P.get('bulk', 1.0); B = c.bone
    if P.get('mpfb'):   # grounded anatomy: an MPFB body, with the skeleton laid on its joints
        bpy.ops.object.mode_set(mode='OBJECT'); mh, MJ = c.mpfb_body(P, bulk)
        if os.environ.get('DUMPMJ'): print('MJ', {k: [tuple(round(x_, 3) for x_ in p_) for p_ in v] for k, v in MJ.items()}, flush=True); sys.exit(0)
        bpy.context.view_layer.objects.active = c.rig; bpy.ops.object.mode_set(mode='EDIT')
        par = {'spine': 'hips', 'chest': 'spine', 'neck': 'chest', 'head': 'neck'}
        for n in ('hips', 'spine', 'chest', 'neck', 'head'): B(n, *MJ[n], par.get(n), n != 'hips')
        for sd in 'LR':
            B(f'uarm.{sd}', *MJ[f'uarm.{sd}'], 'chest'); B(f'farm.{sd}', *MJ[f'farm.{sd}'], f'uarm.{sd}', True); B(f'hand.{sd}', *MJ[f'hand.{sd}'], f'farm.{sd}', True)
            B(f'thigh.{sd}', *MJ[f'thigh.{sd}'], 'hips'); B(f'shin.{sd}', *MJ[f'shin.{sd}'], f'thigh.{sd}', True); B(f'foot.{sd}', *MJ[f'foot.{sd}'], f'shin.{sd}', True)
            x = 1 if sd == 'L' else -1
            if P.get('wings'):
                sh = Vector(MJ[f'uarm.{sd}'][0]); S_ = Vector((sh.x * 0.55, back_y(mh, sh.x * 0.55, sh.z - 0.06) - 0.01, sh.z - 0.06))
                El = S_ + Vector((0.4 * x, 0.24, 0.34)); W_ = El + Vector((0.55 * x, 0.1, 0.08))
                c.wingj = getattr(c, 'wingj', {}); c.wingj[sd] = (S_, El, W_, Vector(MJ['hips'][0]))
                c.chain(f'wing.{sd}', [S_[:], El[:], W_[:]], 'chest')
        if P.get('tail'): c.chain('tail', [(0, 0.15, 1.0), (0, 0.45, 0.8), (0, 0.75, 0.55), (0, 1.05, 0.4), (0, 1.3, 0.38)], 'hips', roll=(0, 0, 1))
        c.end_bones(); c.rootb = 'hips'; c.mj = MJ
        return biped_rest(c, P, bulk, mh)
    B('hips', (0, 0, 1.0), (0, 0, 1.2)); B('spine', (0, 0, 1.2), (0, 0, 1.45), 'hips', True); B('chest', (0, 0, 1.45), (0, 0, 1.75), 'spine', True)
    B('neck', (0, 0, 1.75), (0, -0.04, 1.86), 'chest', True); B('head', (0, -0.04, 1.86), (0, -0.06, 2.12), 'neck', True)
    for sd, x in (('L', 1), ('R', -1)):
        B(f'uarm.{sd}', (0.32 * x * bulk, 0, 1.68), (0.5 * x * bulk, 0.02, 1.32), 'chest'); B(f'farm.{sd}', (0.5 * x * bulk, 0.02, 1.32), (0.6 * x * bulk, -0.08, 0.98), f'uarm.{sd}', True)
        B(f'hand.{sd}', (0.6 * x * bulk, -0.08, 0.98), (0.64 * x * bulk, -0.12, 0.82), f'farm.{sd}', True)
        B(f'thigh.{sd}', (0.16 * x * bulk, 0, 0.98), (0.18 * x * bulk, -0.03, 0.55), 'hips'); B(f'shin.{sd}', (0.18 * x * bulk, -0.03, 0.55), (0.18 * x * bulk, 0.04, 0.12), f'thigh.{sd}', True)
        B(f'foot.{sd}', (0.18 * x * bulk, 0.04, 0.12), (0.18 * x * bulk, -0.16, 0.03), f'shin.{sd}', True)
        if P.get('wings'):
            c.chain(f'wing.{sd}', [(0.16 * x, 0.12, 1.62), (0.55 * x, 0.35, 1.95), (1.05 * x, 0.42, 2.05)], 'chest')
    if P.get('tail'): c.chain('tail', [(0, 0.15, 1.0), (0, 0.45, 0.8), (0, 0.75, 0.55), (0, 1.05, 0.4), (0, 1.3, 0.38)], 'hips', roll=(0, 0, 1))
    c.end_bones(); c.rootb = 'hips'
    return biped_rest(c, P, bulk, None)

def biped_rest(c, P, bulk, mh):
    MJ = getattr(c, 'mj', None)
    w = bulk; J = {'pelvis': ((0, 0, 1.0), 0.2 * w), 'belly': ((0, -0.03 * P.get('belly', 1), 1.25), (0.21 + 0.07 * P.get('belly', 0)) * w), 'chest': ((0, -0.02, 1.52), 0.27 * w),
         'neck': ((0, -0.03, 1.8), 0.1 * w), 'head': ((0, -0.05, 1.98), 0.15 * P.get('head', 1))}
    E = [('pelvis', 'belly'), ('belly', 'chest'), ('chest', 'neck'), ('neck', 'head')]
    if not P.get('armor') and not P.get('rock'):
        J['jaw'] = ((0, -0.2 * P.get('head', 1), 1.9), 0.09 * P.get('head', 1)); E.append(('head', 'jaw'))
    for sd, x in (('L', 1), ('R', -1)):
        J.update({f'sh{sd}': ((0.34 * x * w, 0, 1.66), 0.14 * w), f'el{sd}': ((0.5 * x * w, 0.02, 1.32), 0.09 * w), f'wr{sd}': ((0.6 * x * w, -0.08, 0.98), 0.07 * w),
                  f'hd{sd}': ((0.65 * x * w, -0.12, 0.84), 0.075 * w), f'hp{sd}': ((0.16 * x * w, 0, 0.96), 0.15 * w), f'kn{sd}': ((0.18 * x * w, -0.04, 0.55), 0.11 * w),
                  f'an{sd}': ((0.18 * x * w, 0.04, 0.13), 0.08 * w), f'to{sd}': ((0.18 * x * w, -0.18, 0.05), 0.075 * w)})
        E += [('chest', f'sh{sd}'), (f'sh{sd}', f'el{sd}'), (f'el{sd}', f'wr{sd}'), (f'wr{sd}', f'hd{sd}'), ('pelvis', f'hp{sd}'), (f'hp{sd}', f'kn{sd}'), (f'kn{sd}', f'an{sd}'), (f'an{sd}', f'to{sd}')]
    if P.get('tail'):
        for i, p in enumerate([(0, 0.45, 0.8), (0, 0.75, 0.55), (0, 1.05, 0.4), (0, 1.32, 0.38)]): J[f't{i}'] = (p, 0.1 * (1 - i / 4.5) * w)
        E += [('pelvis', 't0'), ('t0', 't1'), ('t1', 't2'), ('t2', 't3')]
    c.df = P.get('df', False)
    if mh is not None: c.adopt_body(mh, (c.scarred(P['skin']) if not P.get('rock') else stone_col(P['skin'])) if c.df else P['skin'], 'rock' if P.get('rock') else 'skin', game_faces=P.get('faces', 7000))
    elif c.df and P.get('anatomy', True):
        Mus = c.biped_muscles(w, P)
        if P.get('tail'): Mus += [((0, 0.25 + 0.27 * i, 0.9 - 0.13 * i), (0.09 * (1 - i / 5) * w, 0.09 * (1 - i / 5) * w, 0.17), (0, 1, -0.4)) for i in range(5)]
        c.muscle_body(Mus, c.scarred(P['skin']))
    else: c.skin_body(J, E, c.scarred(P['skin']) if c.df else P['skin'], 'rock' if P.get('rock') else 'skin', flat={'chest': 0.75, 'belly': 0.8, 'pelvis': 0.8})
    if c.df: c.dark_fantasy(P, w, chest=(Vector(MJ['chest'][0]) * 0.5 + Vector(MJ['chest'][1]) * 0.5)[:] if MJ else (0, -0.02, 1.52))
    ht = Vector(MJ['head'][1]) if MJ else Vector((0, -0.06, 2.12))   # the top of the head
    if P.get('horns'):
        for x in (1, -1): c.part(horn((ht + Vector((0.07 * x, -0.03, -0.05)))[:], (0.6 * x, 0.1, 0.8), 0.42 * P.get('hornk', 1), 0.05, (0.3 * x, 0.6, -0.3)), 'head', P.get('horncol', (0.12, 0.1, 0.09)), 'horn')
    if 'jaw' in J and not MJ:
        for k in range(6):
            tx_ = (k - 2.5) * 0.028; c.part(seg_cone((tx_, -0.26 * P.get('head', 1), 1.93), (tx_, -0.27 * P.get('head', 1), 1.86 - (0.03 if k in (0, 5) else 0)), 0.012, 0.001, 5), 'head', (0.9, 0.86, 0.75), 'horn')
    for x in (1, -1):   # glowing eyes and claws
        sd = 'L' if x > 0 else 'R'
        ep = (c.eyes[0 if x > 0 else 1] + Vector((0, -0.006, 0)))[:] if MJ else (0.055 * x, -0.18 * P.get('head', 1), 2.0)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.02 if MJ else 0.028, location=ep); c.part(act(), 'head', P.get('eye', (1, 0.5, 0.1)), 'glow')
        if MJ:   # talons from the finger tips
            a_, b_ = Vector(MJ[f'hand.{sd}'][0]), Vector(MJ[f'hand.{sd}'][1]); d_ = (b_ - a_).normalized()
            for k in range(4): t0 = b_ + Vector(((k - 1.5) * 0.022 * x, (k - 1.5) * -0.01, 0)); c.part(seg_cone(t0[:], (t0 + d_ * 0.09 + Vector((0, -0.03, -0.02)))[:], 0.011, 0.001, 6), f'hand.{sd}', (0.85, 0.8, 0.7), 'horn')
            continue
        for k in range(3):
            hx = 0.65 * x * w; c.part(seg_cone((hx + (k - 1) * 0.03, -0.16, 0.8), (hx + (k - 1) * 0.04, -0.24, 0.7), 0.018, 0.002, 6), f'hand.{sd}', (0.85, 0.8, 0.7), 'horn')
    if P.get('tusks') and MJ:   # tusks jutting up from the lower jaw
        for k, x in enumerate((1, -1)):
            e = c.eyes[k]; b0 = Vector((0.032 * x, e.y - 0.01, e.z - 0.095))
            c.part(horn(b0[:], (0.25 * x, -0.4, 1), 0.075, 0.014, (0.4 * x, 0.1, 0.3), 4), 'head', P.get('horncol', (0.8, 0.76, 0.6)), 'horn')
    if P.get('beast_legs') and MJ:   # talons on the toes and a spur at the heel
        for sd in 'LR':
            an, to = Vector(MJ[f'foot.{sd}'][0]), Vector(MJ[f'foot.{sd}'][1]); f_ = to - an; f_.z = 0; f_.normalize(); sdv = f_.cross(Vector((0, 0, 1))).normalized()
            for k in range(4):
                base = to + sdv * ((k - 1.5) * 0.036) - f_ * (0.02 + 0.015 * abs(k - 1.5)) + Vector((0, 0, 0.022))
                c.part(horn(base[:], (f_ + Vector((0, 0, -0.25)))[:], 0.085 - 0.012 * abs(k - 1.5), 0.016, (0, 0, -1), 4), f'foot.{sd}', (0.1, 0.08, 0.07), 'horn')
            c.part(horn((an - f_ * 0.07 + Vector((0, 0, -0.03)))[:], (-f_ + Vector((0, 0, -0.5)))[:], 0.07, 0.016, (0, 0, -1), 3), f'foot.{sd}', (0.1, 0.08, 0.07), 'horn')
    if P.get('wings') and MJ:
        for sd, x in (('L', 1), ('R', -1)): bat_wing(c, P, sd, x, c.wingj[sd])
    elif P.get('wings'):
        for sd, x in (('L', 1), ('R', -1)):
            bm = bmesh.new(); pts = [(0.16 * x, 0.12, 1.62), (0.55 * x, 0.35, 1.95), (1.05 * x, 0.42, 2.05), (0.95 * x, 0.5, 1.25), (0.7 * x, 0.45, 1.05), (0.45 * x, 0.35, 1.15), (0.25 * x, 0.2, 1.3)]
            vs = [bm.verts.new(p) for p in pts]; bm.faces.new(vs); me = bpy.data.meshes.new('w'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('w', me); c.scn.collection.objects.link(o)
            c.part(o, f'wing.{sd}1', P.get('wingcol', (0.2, 0.06, 0.06)), 'cloth', mods=[('SOLIDIFY', dict(thickness=0.015))])
            c.part(seg_cone(pts[1], pts[2], 0.03, 0.012, 6), f'wing.{sd}1', (0.15, 0.1, 0.1), 'horn')
    if P.get('club') and MJ: gada(c, P, MJ)
    elif P.get('club'):
        c.part([seg_cone((-0.64, -0.14, 0.85), (-0.62, -0.95, 1.15), 0.05, 0.13, 10)] + [seg_cone((-0.63, -0.5 - k * 0.1, 0.99 + k * 0.04), (-0.63 - 0.12 * math.cos(k * 2), -0.5 - k * 0.1, 1.05 + 0.12 * math.sin(k * 2)), 0.025, 0.002, 6) for k in range(4)], 'hand.R', (0.25, 0.25, 0.27), 'armor')
    if P.get('sword') and MJ: shamshir(c, P, MJ)
    elif P.get('sword'):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.66, -0.75, 0.92)); s_ = act(); s_.scale = (0.02, 1.25, 0.12); c.part(s_, 'hand.R', (0.6, 0.62, 0.66), 'armor', mods=[('BEVEL', dict(width=0.01, segments=1))])
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.66, -0.13, 0.86)); g = act(); g.scale = (0.05, 0.05, 0.34); c.part(g, 'hand.R', (0.2, 0.15, 0.08), 'armor')
    if P.get('armor') and MJ: dark_plate(c, P, MJ)
    elif P.get('armor'):   # plate armour: breastplate, pauldrons, helm with a slit, greaves
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.3, location=(0, -0.05, 1.5)); bp = act(); bp.scale = (1.05 * w, 0.75, 0.95); apply_tf(bp)
        c.part(bp, 'chest', (0.3, 0.31, 0.34), 'armor', smooth=False, mods=[('BEVEL', dict(width=0.01, segments=1))])
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.17, location=(0, -0.05, 2.0)); hm = act(); hm.scale = (1, 1.05, 1.15); apply_tf(hm)
        c.part(hm, 'head', (0.28, 0.29, 0.32), 'armor', smooth=False)
        for sd, x in (('L', 1), ('R', -1)):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.19, location=(0.36 * x * w, 0, 1.7)); pd = act(); pd.scale = (1, 1, 0.7); apply_tf(pd); c.part(pd, f'uarm.{sd}', (0.3, 0.31, 0.34), 'armor', smooth=False)
            c.part(seg_cone((0.18 * x * w, -0.06, 0.52), (0.18 * x * w, 0.0, 0.14), 0.12 * w, 0.1 * w, 10), f'shin.{sd}', (0.3, 0.31, 0.34), 'armor', smooth=False)
    if P.get('rock') and MJ: stone_slabs(c, P, MJ)
    elif P.get('rock'):   # stone plates grown out of the body
        R = random.Random(4)
        for k in range(26):
            z = R.uniform(0.6, 2.0); a = R.uniform(0, T); r = 0.25 * w if z > 1.1 else 0.18 * w
            bn = 'chest' if z > 1.45 else 'spine' if z > 1.15 else 'hips'
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=R.uniform(0.1, 0.18) * w, location=(math.cos(a) * r, math.sin(a) * r * 0.8, z)); rk = act()
            c.part(rk, bn, (0.42, 0.4, 0.37), 'rock', smooth=False)
        for x in (1, -1):
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.17 * w, location=(0.36 * x * w, 0, 1.78)); c.part(act(), f'uarm.{"L" if x > 0 else "R"}', (0.45, 0.43, 0.4), 'rock', smooth=False)
    if P.get('belly'):
        pass
    # animations: idle breathing with shoulders, a heavy walk, an overhead strike, a recoil and a fall
    walk = {}
    for i in range(9):
        f = i * 4; p = i / 8 * T; sL = math.sin(p)
        walk[f] = {'thigh.L': (sL * 0.45, 0, 0), 'thigh.R': (-sL * 0.45, 0, 0), 'shin.L': (-max(0, math.cos(p)) * 0.8 - 0.1, 0, 0), 'shin.R': (-max(0, -math.cos(p)) * 0.8 - 0.1, 0, 0),
                   'uarm.L': (-sL * 0.35, 0, 0.15), 'uarm.R': (sL * 0.35, 0, -0.15), 'farm.L': (0.4, 0, 0), 'farm.R': (0.4, 0, 0), 'spine': (0.1, sL * 0.1, 0), 'hips': (0, -sL * 0.08, sL * 0.06),
                   'wing.L0': (0, 0, -0.2 + 0.15 * sL), 'wing.R0': (0, 0, 0.2 - 0.15 * sL), 'tail0': (0.1, 0, sL * 0.25), 'tail1': (0, 0, sL * 0.25), 'loc': (0, 0, -0.04 * abs(math.cos(p)))}
    idle = {f: {'chest': (0.04 * math.sin(f / 60 * T), 0, 0), 'head': (0.05 * math.sin(f / 60 * T + 1), 0.15 * math.sin(f / 120 * T), 0), 'uarm.L': (0.1, 0, 0.2), 'uarm.R': (0.1, 0, -0.2),
                'farm.L': (0.5 + 0.05 * math.sin(f / 60 * T), 0, 0), 'farm.R': (0.5, 0, 0), 'wing.L0': (0, 0, -0.3 + 0.12 * math.sin(f / 30 * T)), 'wing.R0': (0, 0, 0.3 - 0.12 * math.sin(f / 30 * T)),
                'tail0': (0.1, 0, 0.2 * math.sin(f / 60 * T)), 'tail1': (0, 0, 0.25 * math.sin(f / 60 * T + 1)), 'loc': (0, 0, 0.015 * math.sin(f / 60 * T))} for f in (0, 15, 30, 45, 60, 75, 90, 105, 120)}
    atk = {0: {}, 8: {'uarm.R': (-2.4, 0, -0.3), 'uarm.L': (-2.2, 0, 0.3), 'farm.R': (0.6, 0, 0), 'farm.L': (0.6, 0, 0), 'spine': (-0.25, 0, 0), 'chest': (-0.15, 0, 0), 'wing.L0': (0, 0, -0.9), 'wing.R0': (0, 0, 0.9)},
           14: {'uarm.R': (0.9, 0, -0.1), 'uarm.L': (0.9, 0, 0.1), 'farm.R': (0.2, 0, 0), 'farm.L': (0.2, 0, 0), 'spine': (0.45, 0, 0), 'chest': (0.2, 0, 0), 'thigh.L': (0.6, 0, 0), 'shin.L': (-0.7, 0, 0), 'thigh.R': (-0.3, 0, 0), 'loc': (0, -0.2, -0.12)},
           22: {'uarm.R': (0.6, 0, -0.1), 'uarm.L': (0.6, 0, 0.1), 'spine': (0.3, 0, 0), 'thigh.L': (0.4, 0, 0), 'shin.L': (-0.5, 0, 0), 'loc': (0, -0.1, -0.08)}, 32: {}}
    hit = {0: {}, 4: {'spine': (-0.35, 0, 0), 'chest': (-0.2, 0.15, 0), 'head': (-0.4, 0, 0), 'uarm.L': (-0.6, 0, 0.6), 'uarm.R': (-0.4, 0, -0.6), 'loc': (0, 0.1, 0)}, 14: {}}
    death = {0: {}, 8: {'spine': (-0.4, 0, 0), 'head': (-0.5, 0, 0), 'thigh.L': (0.5, 0, 0), 'shin.L': (-1.3, 0, 0), 'thigh.R': (0.4, 0, 0), 'shin.R': (-1.2, 0, 0), 'loc': (0, 0.05, -0.35)},
             22: {'hips': (-1.5, 0, 0), 'uarm.L': (-0.3, 0, 1.2), 'uarm.R': (-0.3, 0, -1.1), 'wing.L0': (0, 0, -1.2), 'wing.R0': (0, 0, 1.2), 'loc': (0, 0.4, -0.78)},
             28: {'hips': (-1.55, 0, 0), 'uarm.L': (-0.3, 0, 1.25), 'uarm.R': (-0.3, 0, -1.15), 'head': (0.2, 0.3, 0), 'loc': (0, 0.42, -0.8)}}
    c.finish({'idle': idle, 'walk': walk, 'attack': atk, 'hit': hit, 'death': death}, P.get('height', 2.3))

def quad(name, P):
    c = Creature(name); B = c.bone; L = P.get('len', 1.0)
    B('hips', (0, 0.45 * L, 1.0), (0, 0.15 * L, 1.02), roll=(0, 0, 1)); B('spine', (0, 0.15 * L, 1.02), (0, -0.2 * L, 1.06), 'hips', True, (0, 0, 1)); B('chest', (0, -0.2 * L, 1.06), (0, -0.5 * L, 1.1), 'spine', True, (0, 0, 1))
    B('neck', (0, -0.5 * L, 1.1), (0, -0.75 * L, 1.35), 'chest', True, (0, 0, 1)); B('head', (0, -0.75 * L, 1.35), (0, -1.15 * L, 1.28), 'neck', True, (0, 0, 1))
    for sd, x in (('L', 1), ('R', -1)):
        for fb, y in (('f', -0.45 * L), ('b', 0.42 * L)):
            par = 'chest' if fb == 'f' else 'hips'
            B(f'{fb}leg.{sd}', (0.22 * x, y, 1.0), (0.23 * x, y + (0.05 if fb == 'f' else -0.08), 0.52), par); B(f'{fb}low.{sd}', (0.23 * x, y + (0.05 if fb == 'f' else -0.08), 0.52), (0.23 * x, y, 0.1), f'{fb}leg.{sd}', True)
            B(f'{fb}paw.{sd}', (0.23 * x, y, 0.1), (0.23 * x, y - 0.14, 0.04), f'{fb}low.{sd}', True)
    c.chain('tail', [(0, 0.55 * L, 1.02), (0, 0.85 * L, 1.0), (0, 1.15 * L, 0.88), (0, 1.4 * L, 0.7), (0, 1.6 * L, 0.55)], 'hips', roll=(0, 0, 1))
    if P.get('wings'):
        for sd, x in (('L', 1), ('R', -1)): c.chain(f'wing.{sd}', [(0.15 * x, -0.25, 1.25), (0.6 * x, -0.05, 1.6), (1.15 * x, 0.1, 1.75)], 'chest')
    c.end_bones(); c.rootb = 'hips'
    w = P.get('bulk', 1.0); hd = P.get('head', 1.0)
    J = {'rump': ((0, 0.42 * L, 1.0), 0.27 * w), 'waist': ((0, 0.05 * L, 1.02), 0.24 * w), 'chest': ((0, -0.38 * L, 1.08), 0.33 * w), 'neck': ((0, -0.68 * L, 1.32), 0.2 * w),
         'skull': ((0, -0.85 * L, 1.38), 0.17 * hd), 'snout': ((0, -1.12 * L, 1.28), 0.08 * hd * P.get('snout', 1)), 'nose': ((0, -1.25 * L, 1.27), 0.05 * hd)}
    E = [('rump', 'waist'), ('waist', 'chest'), ('chest', 'neck'), ('neck', 'skull'), ('skull', 'snout'), ('snout', 'nose')]
    for sd, x in (('L', 1), ('R', -1)):
        for fb, y in (('f', -0.45 * L), ('b', 0.42 * L)):
            k = fb + sd; dy = 0.05 if fb == 'f' else -0.08
            J.update({f'{k}0': ((0.2 * x, y, 0.92), 0.17 * w), f'{k}1': ((0.23 * x, y + dy, 0.52), 0.1 * w), f'{k}2': ((0.23 * x, y, 0.12), 0.07 * w), f'{k}3': ((0.23 * x, y - 0.14, 0.05), 0.075 * w)})
            E += [('chest' if fb == 'f' else 'rump', f'{k}0'), (f'{k}0', f'{k}1'), (f'{k}1', f'{k}2'), (f'{k}2', f'{k}3')]
    for i, p in enumerate([(0, 0.85 * L, 1.0), (0, 1.15 * L, 0.88), (0, 1.4 * L, 0.7), (0, 1.62 * L, 0.55)]): J[f't{i}'] = (p, P.get('tailr', 0.08) * (1 - i / 5) * w)
    E += [('rump', 't0'), ('t0', 't1'), ('t1', 't2'), ('t2', 't3')]
    c.skin_body(J, E, P['skin'], flat={'chest': 1.15, 'rump': 1.1})
    for x in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.03, location=(0.08 * x, -0.98 * L, 1.45)); c.part(act(), 'head', P.get('eye', (1, 0.6, 0.1)), 'glow')
        c.part(seg_cone((0.09 * x, -0.82 * L, 1.5), (0.13 * x, -0.78 * L, 1.72), 0.05, 0.004, 6), 'head', P['skin'], 'skin')   # ears
        for k in range(2): c.part(seg_cone((0.03 * x + k * 0.02 * x, -1.18 * L, 1.22), (0.03 * x + k * 0.02 * x, -1.2 * L, 1.12), 0.012, 0.001, 5), 'head', (0.9, 0.88, 0.8), 'horn')   # fangs
    R = random.Random(3)
    for k in range(P.get('ridge', 14)):   # fur ridge or spikes along the back
        t = k / max(1, P.get('ridge', 14) - 1); y = (-0.7 + 1.15 * t) * L; z = 1.32 - 0.2 * abs(t - 0.2)
        c.part(seg_cone((0, y, z - 0.05), (0, y + 0.08, z + 0.14 * P.get('spike', 1) * R.uniform(0.7, 1.2)), 0.045, 0.003, 6), 'chest' if y < -0.2 * L else 'spine' if y < 0.15 * L else 'hips', P.get('ridgecol', P['skin']), 'horn' if P.get('spike', 1) > 1.2 else 'skin')
    if P.get('mane'):
        for k in range(36):
            a = R.uniform(0, T); r = 0.24; p = Vector((math.cos(a) * r, -0.7 * L + R.uniform(-0.1, 0.12), 1.35 + math.sin(a) * r * 0.9))
            d = (p - Vector((0, -0.7 * L, 1.35))).normalized() + Vector((0, 0.5, 0)); c.part(seg_cone(p, p + d.normalized() * R.uniform(0.15, 0.28), 0.05, 0.004, 5), 'neck', P['manecol'], 'skin')
    if P.get('horns'):
        for x in (1, -1): c.part(horn((0.08 * x, -0.82 * L, 1.52), (0.3 * x, 0.4, 0.8), 0.45, 0.045, (0.4 * x, 0.6, -0.4)), 'head', (0.15, 0.12, 0.1), 'horn')
    if P.get('snaketail'):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.09, location=(0, 1.66 * L, 0.6)); hd_ = act(); hd_.scale = (1, 1.6, 0.8); apply_tf(hd_); c.part(hd_, 'tail3', (0.2, 0.32, 0.15), 'skin')
    if P.get('wings'):
        for sd, x in (('L', 1), ('R', -1)):
            bm = bmesh.new(); pts = [(0.15 * x, -0.25, 1.25), (0.6 * x, -0.05, 1.6), (1.15 * x, 0.1, 1.75), (1.0 * x, 0.25, 1.05), (0.55 * x, 0.15, 1.0), (0.2 * x, 0.0, 1.12)]
            vs = [bm.verts.new(p) for p in pts]; bm.faces.new(vs); me = bpy.data.meshes.new('w'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('w', me); c.scn.collection.objects.link(o)
            c.part(o, f'wing.{sd}1', (0.25, 0.08, 0.06), 'cloth', mods=[('SOLIDIFY', dict(thickness=0.015))])
    walk = {}
    for i in range(9):
        f = i * 3; p = i / 8 * T; s1 = math.sin(p); s2 = math.sin(p + math.pi)
        walk[f] = {'fleg.L': (s1 * 0.5, 0, 0), 'bleg.R': (s1 * 0.5, 0, 0), 'fleg.R': (s2 * 0.5, 0, 0), 'bleg.L': (s2 * 0.5, 0, 0),
                   'flow.L': (-max(0, math.cos(p)) * 0.7, 0, 0), 'blow.R': (max(0, math.cos(p)) * 0.6, 0, 0), 'flow.R': (-max(0, -math.cos(p)) * 0.7, 0, 0), 'blow.L': (max(0, -math.cos(p)) * 0.6, 0, 0),
                   'spine': (0, 0, s1 * 0.06), 'neck': (0.05 * math.sin(2 * p), 0, 0), 'tail0': (0, 0, s1 * 0.3), 'tail1': (0, 0, s1 * 0.3), 'tail2': (0, 0, s1 * 0.25),
                   'wing.L0': (0, 0, 0.3 * s1), 'wing.R0': (0, 0, -0.3 * s1), 'loc': (0, 0, -0.04 * abs(math.cos(p)))}
    idle = {f: {'chest': (0.03 * math.sin(f / 60 * T), 0, 0), 'neck': (0.08 * math.sin(f / 60 * T + 1), 0, 0.1 * math.sin(f / 120 * T)), 'head': (0, 0, 0.15 * math.sin(f / 120 * T + 2)),
                'tail0': (0.1, 0, 0.3 * math.sin(f / 60 * T)), 'tail1': (0, 0, 0.35 * math.sin(f / 60 * T + 1)), 'tail2': (0, 0, 0.3 * math.sin(f / 60 * T + 2)),
                'wing.L0': (0, 0, -0.2 + 0.1 * math.sin(f / 30 * T)), 'wing.R0': (0, 0, 0.2 - 0.1 * math.sin(f / 30 * T))} for f in (0, 15, 30, 45, 60, 75, 90, 105, 120)}
    atk = {0: {}, 8: {'bleg.L': (0.5, 0, 0), 'bleg.R': (0.5, 0, 0), 'blow.L': (0.8, 0, 0), 'blow.R': (0.8, 0, 0), 'neck': (-0.4, 0, 0), 'head': (-0.3, 0, 0), 'loc': (0, 0.15, -0.15)},
           14: {'fleg.L': (-0.9, 0, 0), 'fleg.R': (-0.7, 0, 0), 'bleg.L': (-0.4, 0, 0), 'bleg.R': (-0.4, 0, 0), 'neck': (0.5, 0, 0), 'head': (0.4, 0, 0), 'loc': (0, -0.55, 0.15)},
           20: {'fleg.L': (-0.3, 0, 0), 'neck': (0.3, 0, 0), 'head': (0.2, 0, 0), 'loc': (0, -0.35, 0)}, 30: {}}
    hit = {0: {}, 4: {'neck': (-0.5, 0, 0.3), 'head': (-0.3, 0, 0.2), 'spine': (0, 0, 0.15), 'loc': (0, 0.15, 0.05)}, 14: {}}
    death = {0: {}, 10: {'hips': (0, 0.6, 0), 'neck': (-0.3, 0, 0), 'loc': (0, 0, -0.2)}, 22: {'hips': (0, 1.45, 0), 'neck': (0.3, 0, 0.4), 'fleg.L': (-0.4, 0, 0), 'bleg.L': (0.4, 0, 0), 'loc': (0.3, 0, -0.6)},
             28: {'hips': (0, 1.5, 0), 'neck': (0.35, 0, 0.45), 'head': (0, 0, 0.3), 'fleg.L': (-0.4, 0, 0), 'bleg.L': (0.4, 0, 0), 'loc': (0.32, 0, -0.62)}}
    c.finish({'idle': idle, 'walk': walk, 'attack': atk, 'hit': hit, 'death': death}, P.get('height', 1.6))

def serpent(name, P):
    c = Creature(name); n = 12
    pts = []
    for i in range(n + 1):   # tail on the ground curling round, then the front rearing up
        t = i / n
        if t < 0.65: a = t / 0.65 * 1.4 * math.pi; pts.append((math.sin(a) * 0.7, 0.9 - t * 1.4 + math.cos(a) * 0.4, 0.14))
        else: u = (t - 0.65) / 0.35; pts.append((pts[-1][0] * (1 - u), -0.05 - u * 0.35, 0.14 + u * 1.9))
    pts = pts[::-1]   # chain from head down to tail so the head is the root of nothing: root at the base instead
    pts = pts[::-1]
    names = c.chain('s', pts, None, roll=(0, 0, 1)); c.bone('head', pts[-1], (pts[-1][0], pts[-1][1] - 0.35, pts[-1][2] - 0.05), names[-1], True, (0, 0, 1))
    c.end_bones(); c.rootb = 's0'
    J = {f'p{i}': (p, 0.05 + 0.13 * math.sin(min(1, i / n * 1.15) * math.pi * 0.85) * P.get('bulk', 1)) for i, p in enumerate(pts)}
    J['jaw'] = ((pts[-1][0], pts[-1][1] - 0.33, pts[-1][2] - 0.04), 0.09)
    E = [(f'p{i}', f'p{i + 1}') for i in range(n)] + [(f'p{n}', 'jaw')]
    c.skin_body(J, E, lambda co: P['belly'] if co.y < 0 and co.z > 0.4 else P['skin'])
    hp = Vector(pts[-1])
    for x in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.028, location=hp + Vector((0.07 * x, -0.17, 0.06))); c.part(act(), 'head', P.get('eye', (1, 0.8, 0.2)), 'glow')
        c.part(seg_cone(hp + Vector((0.04 * x, -0.33, -0.06)), hp + Vector((0.04 * x, -0.34, -0.16)), 0.015, 0.001, 5), 'head', (0.95, 0.92, 0.85), 'horn')
        bm = bmesh.new(); hv = [hp + Vector((0.05 * x, 0.05, -0.25)), hp + Vector((0.38 * x, 0.12, 0.0)), hp + Vector((0.28 * x, 0.15, 0.3)), hp + Vector((0.04 * x, 0.08, 0.15))]
        vs = [bm.verts.new(p) for p in hv]; bm.faces.new(vs); me = bpy.data.meshes.new('h'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('h', me); c.scn.collection.objects.link(o)
        c.part(o, names[-1], P['hood'], 'skin', mods=[('SOLIDIFY', dict(thickness=0.02))])
    k = len(names)
    def bendall(f): return {nm: f(i) for i, nm in enumerate(names)}
    idle = {f: dict(bendall(lambda i: (0, 0, 0.06 * math.sin(f / 60 * T + i * 0.6) * (i / k))), head=(0.1 * math.sin(f / 60 * T), 0, 0.1 * math.sin(f / 90 * T))) for f in range(0, 121, 15)}
    walk = {f: bendall(lambda i: (0, 0, 0.18 * math.sin(f / 24 * T + i * 0.9) * (1 - i / k * 0.5))) for f in range(0, 25, 3)}
    atk = {0: {}, 8: dict(bendall(lambda i: (0.12 if i > k - 4 else 0, 0, 0)), head=(-0.3, 0, 0)), 13: dict(bendall(lambda i: (-0.28 if i > k - 4 else 0, 0, 0)), head=(0.4, 0, 0)), 22: {}}
    hit = {0: {}, 4: dict(bendall(lambda i: (0.15 if i > k - 4 else 0, 0, 0.1)), head=(-0.4, 0, 0)), 14: {}}
    death = {0: {}, 14: dict(bendall(lambda i: (0.25 if i > k - 5 else 0, 0, 0.1))), 26: dict(bendall(lambda i: (0.42 if i > k - 5 else 0.02, 0, 0.12)), head=(0.4, 0, 0.5))}
    c.finish({'idle': idle, 'walk': walk, 'attack': atk, 'hit': hit, 'death': death}, P.get('height', 2.1))

def wraith(name, P):
    c = Creature(name); B = c.bone
    B('root', (0, 0, 0.2), (0, 0, 0.6)); B('spine', (0, 0, 0.6), (0, 0, 1.3), 'root', True); B('chest', (0, 0, 1.3), (0, 0, 1.7), 'spine', True); B('head', (0, -0.05, 1.75), (0, -0.08, 2.05), 'chest')
    for sd, x in (('L', 1), ('R', -1)):
        B(f'uarm.{sd}', (0.26 * x, 0, 1.62), (0.5 * x, -0.12, 1.35), 'chest'); B(f'farm.{sd}', (0.5 * x, -0.12, 1.35), (0.62 * x, -0.4, 1.15), f'uarm.{sd}', True); B(f'hand.{sd}', (0.62 * x, -0.4, 1.15), (0.66 * x, -0.62, 1.05), f'farm.{sd}', True)
    c.end_bones(); c.rootb = 'root'
    J = {'hem': ((0, 0, 0.25), 0.42), 'robe': ((0, 0, 0.8), 0.33), 'waist': ((0, 0, 1.25), 0.24), 'chest': ((0, 0, 1.55), 0.25), 'hood': ((0, -0.02, 1.88), 0.19)}
    E = [('hem', 'robe'), ('robe', 'waist'), ('waist', 'chest'), ('chest', 'hood')]
    if P.get('df'):   # the robe is sculpted separately; the body is only the torso, hood and sleeves
        J = {'waist': ((0, 0, 1.2), 0.2), 'chest': ((0, 0, 1.52), 0.24), 'hood': ((0, -0.02, 1.88), 0.17)}; E = [('waist', 'chest'), ('chest', 'hood')]
    for sd, x in (('L', 1), ('R', -1)):
        J.update({f's{sd}': ((0.28 * x, 0, 1.6), 0.11), f'e{sd}': ((0.5 * x, -0.12, 1.35), 0.09), f'w{sd}': ((0.62 * x, -0.4, 1.15), 0.115 if P.get('df') else 0.075)})   # wide hanging sleeves on the sand-wraith
        E += [('chest', f's{sd}'), (f's{sd}', f'e{sd}'), (f'e{sd}', f'w{sd}')]
    o = c.skin_body(J, E, lambda co: tuple(v * (0.6 + 0.4 * min(1, co.z)) for v in P['cloth']), 'cloth', flat={'hem': 0.9}, bumps=0.0 if P.get('df') else 1.0)
    if P.get('df'):
        robe(c, P)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=0.225, location=(0, -0.01, 1.9)); hd = act(); hd.scale = (1.0, 1.1, 1.12); apply_tf(hd, True)
        bm = bmesh.new(); bm.from_mesh(hd.data)   # a deep cowl: an opening at the front, its rim pulled forward to a peak
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.04 and (v.co.x / 0.13) ** 2 + ((v.co.z - 1.85) / 0.17) ** 2 < 1], context='VERTS')
        for v in bm.verts:
            if v.co.y < 0: v.co.y *= 1.4
            if v.co.y < -0.1 and v.co.z > 1.93: v.co.z += 0.07 * (-v.co.y - 0.1) / 0.2; v.co.y -= 0.03 * (v.co.z - 1.93) / 0.1
            if v.co.z < 1.7: v.co.x *= 1.12
        bm.to_mesh(hd.data); bm.free()
        c.part(hd, 'head', lambda co: tuple(v * (0.35 if co.y < -0.12 else 0.75) for v in P['cloth']), 'cloth', mods=[('SOLIDIFY', dict(thickness=0.016))])
    bm = bmesh.new(); bm.from_mesh(o.data)   # a ragged hem and a dark hollow face under the hood
    for v in bm.verts:
        if v.co.z < 0.45: v.co.z -= 0.18 * (0.5 + 0.5 * math.sin(math.atan2(v.co.y, v.co.x) * 7)) * (0.45 - v.co.z) / 0.45 * 2
    bm.to_mesh(o.data); bm.free()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.13, location=(0, -0.1, 1.84)); f_ = act(); f_.scale = (1, 0.6, 1.1); apply_tf(f_); c.part(f_, 'head', (0.004, 0.004, 0.006), 'cloth')
    for x in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.026, location=(0.05 * x, -0.2, 1.86)); c.part(act(), 'head', P.get('eye', (0.5, 0.9, 1)), 'glow')
        if P.get('df'):
            crooked_hand(c, 'L' if x > 0 else 'R', x, Vector((0.62 * x, -0.4, 1.15)), Vector((0.66 * x, -0.62, 1.05)), random.Random(5 + x)); continue
        for k in range(4):
            hx = 0.66 * x; c.part(seg_cone((hx + (k - 1.5) * 0.03, -0.6, 1.07), (hx + (k - 1.5) * 0.05, -0.85, 0.95 - k * 0.02), 0.016, 0.001, 5), f'hand.{"L" if x > 0 else "R"}', (0.75, 0.78, 0.8), 'horn')
    if P.get('df'):   # the sand-wraith: a cracked bone mask over the hollow face, a bone ribcage over the wrappings, glowing veins
        c.df = True
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.12, location=(0, -0.13, 1.85)); mk = act(); mk.scale = (0.95, 0.5, 1.15)
        bm = bmesh.new(); bm.from_mesh(mk.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > 0.02], context='VERTS')
        for v in bm.verts:   # eye holes and a jagged lower edge
            for ex in (0.045, -0.045):
                if math.hypot(v.co.x - ex, v.co.z - 0.01) < 0.03: v.co.y += 0.03
            if v.co.z < -0.07: v.co.z -= 0.02 * abs(math.sin(v.co.x * 60))
        bm.to_mesh(mk.data); bm.free(); c.part(mk, 'head', P.get('maskcol', (0.34, 0.31, 0.25)), 'horn', smooth=False, mods=[('SOLIDIFY', dict(thickness=0.012))])
        for k in range(5):   # ribs across the chest
            z = 1.62 - k * 0.075; r = 0.21 - abs(k - 1.5) * 0.012
            bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=0.011, major_segments=18, minor_segments=5, location=(0, -0.03, z)); rb = act(); rb.scale = (1.1, 0.95, 1)
            bm = bmesh.new(); bm.from_mesh(rb.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > 0.05], context='VERTS'); bm.to_mesh(rb.data); bm.free()
            c.part(rb, 'chest', P.get('bonecol', (0.66, 0.6, 0.48)), 'horn')
        c.dark_fantasy(P, 0.85, chest=(0, -0.02, 1.5), spine_y=0.2, zs=(1.2, 1.8), arms=False)
    idle = {f: {'root': (0.03 * math.sin(f / 60 * T), 0, 0), 'chest': (0.06 * math.sin(f / 60 * T + 1), 0, 0), 'uarm.L': (0.3 + 0.1 * math.sin(f / 60 * T), 0, 0.2), 'uarm.R': (0.3 + 0.1 * math.sin(f / 60 * T + 1), 0, -0.2),
                'loc': (0, 0, 0.12 + 0.08 * math.sin(f / 60 * T))} for f in range(0, 121, 15)}
    walk = {f: {'root': (0.25, 0, 0.05 * math.sin(f / 24 * T)), 'uarm.L': (0.6, 0, 0.3), 'uarm.R': (0.6, 0, -0.3), 'loc': (0, 0, 0.18 + 0.05 * math.sin(f / 24 * T * 2))} for f in range(0, 25, 6)}
    atk = {0: {'loc': (0, 0, 0.15)}, 8: {'uarm.R': (-1.6, 0, -0.6), 'uarm.L': (-1.4, 0, 0.6), 'chest': (-0.3, 0, 0), 'loc': (0, 0.1, 0.3)},
           14: {'uarm.R': (1.1, 0, 0.2), 'uarm.L': (1.0, 0, -0.2), 'chest': (0.4, 0, 0), 'root': (0.3, 0, 0), 'loc': (0, -0.45, 0.1)}, 24: {'loc': (0, 0, 0.15)}}
    hit = {0: {'loc': (0, 0, 0.15)}, 4: {'chest': (-0.4, 0, 0), 'head': (-0.3, 0, 0), 'loc': (0, 0.2, 0.2)}, 14: {'loc': (0, 0, 0.15)}}
    death = {0: {'loc': (0, 0, 0.15)}, 12: {'chest': (0.5, 0, 0), 'head': (0.4, 0, 0), 'uarm.L': (0.5, 0, 0.8), 'uarm.R': (0.5, 0, -0.8), 'loc': (0, 0, -0.4)}, 26: {'root': (0.8, 0, 0), 'chest': (0.6, 0, 0), 'loc': (0, -0.2, -1.0)}}
    c.finish({'idle': idle, 'walk': walk, 'attack': atk, 'hit': hit, 'death': death}, P.get('height', 2.2))

def swarm(name, P):
    c = Creature(name); B = c.bone; R = random.Random(9)
    B('root', (0, 0, 1.0), (0, 0, 1.3)); bugs = []
    for i in range(14):
        a = i / 14 * T; r = 0.5 + R.random() * 0.4; p = (math.cos(a) * r, math.sin(a) * r, 0.6 + R.random() * 1.0)
        B(f'bug{i}', p, (p[0], p[1] - 0.15, p[2]), 'root'); bugs.append(p)
    c.end_bones(); c.rootb = 'root'
    J = {'c0': ((0, 0, 0.98), 0.16), 'c1': ((0, 0, 1.1), 0.2), 'c2': ((0, 0, 1.24), 0.14)}
    c.skin_body(J, [('c0', 'c1'), ('c1', 'c2')], P.get('core', (1.0, 0.5, 0.15)), 'glow')
    for i, p in enumerate(bugs):
        p = Vector(p); s = 0.7 + R.random() * 0.6
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.07 * s, location=p); bd = act(); bd.scale = (0.8, 1.6, 0.8); apply_tf(bd); c.part(bd, f'bug{i}', P['skin'], 'skin')
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=0.05 * s, location=p + Vector((0, -0.12 * s, 0.01))); c.part(act(), f'bug{i}', P['skin'], 'skin')
        for x in (1, -1):
            bm = bmesh.new(); vs = [bm.verts.new(p + Vector(q) * s) for q in ((0.02 * x, -0.03, 0.04), (0.22 * x, 0.02, 0.1), (0.2 * x, 0.1, 0.07), (0.02 * x, 0.05, 0.04))]; bm.faces.new(vs)
            me = bpy.data.meshes.new('w'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('w', me); c.scn.collection.objects.link(o); c.part(o, f'bug{i}', (0.6, 0.7, 0.75), 'cloth', mods=[('SOLIDIFY', dict(thickness=0.004))])
        bpy.ops.mesh.primitive_uv_sphere_add(segments=6, ring_count=4, radius=0.015 * s, location=p + Vector((0, -0.17 * s, 0.03))); c.part(act(), f'bug{i}', P.get('eye', (1, 0.3, 0.1)), 'glow')
    def orbit(f, k=1.0, tight=1.0):
        return {f'bug{i}': (0.2 * math.sin(f / 10 + i), 0.3 * math.sin(f / 7 + i * 2), 0) for i in range(14)} | {'root': (0, 0, f / 120 * T * k), 'loc': (0, 0, 0.1 * math.sin(f / 30 * T))}
    idle = {f: orbit(f) for f in range(0, 121, 10)}; walk = {f: orbit(f, 2) for f in range(0, 61, 10)}
    atk = {0: orbit(0), 8: orbit(8) | {'loc': (0, 0.2, 0.3)}, 14: orbit(14) | {'loc': (0, -0.7, -0.3)}, 24: orbit(24)}
    hit = {0: orbit(0), 4: orbit(4) | {'loc': (0, 0.25, 0.1)}, 14: orbit(14)}
    death = {0: orbit(0), 14: {f'bug{i}': (1.2, 0.4 * i, 0) for i in range(14)} | {'loc': (0, 0, -0.5)}, 28: {f'bug{i}': (1.5, 0.4 * i, 0) for i in range(14)} | {'loc': (0, 0, -0.95)}}
    c.finish({'idle': idle, 'walk': walk, 'attack': atk, 'hit': hit, 'death': death}, P.get('height', 2.0))

def elder(name, P):
    """The land's elder: an old master in layered robes with a long white beard, a topknot and a tall staff."""
    c = Creature(name); B = c.bone
    B('root', (0, 0, 0.0), (0, 0, 0.9)); B('spine', (0, 0, 0.9), (0, 0, 1.3), 'root', True); B('chest', (0, 0, 1.3), (0, 0, 1.55), 'spine', True)
    B('head', (0, -0.02, 1.58), (0, -0.04, 1.85), 'chest')
    for sd, x in (('L', 1), ('R', -1)):
        B(f'uarm.{sd}', (0.2 * x, 0, 1.47), (0.3 * x, -0.05, 1.18), 'chest'); B(f'farm.{sd}', (0.3 * x, -0.05, 1.18), (0.32 * x, -0.22, 1.0), f'uarm.{sd}', True)
        B(f'hand.{sd}', (0.32 * x, -0.22, 1.0), (0.33 * x, -0.3, 0.94), f'farm.{sd}', True)
    c.chain('beard', [(0, -0.12, 1.6), (0, -0.15, 1.45), (0, -0.14, 1.3)], 'head', roll=(0, 0, 1))
    c.end_bones(); c.rootb = 'root'
    robe = (0.42, 0.36, 0.28)
    J = {'hem': ((0, 0.02, 0.05), 0.36), 'knee': ((0, 0, 0.55), 0.27), 'waist': ((0, 0, 1.0), 0.19), 'chest': ((0, -0.01, 1.32), 0.2), 'neck': ((0, -0.02, 1.52), 0.07)}
    E = [('hem', 'knee'), ('knee', 'waist'), ('waist', 'chest'), ('chest', 'neck')]
    for sd, x in (('L', 1), ('R', -1)):
        J.update({f's{sd}': ((0.2 * x, 0, 1.45), 0.09), f'e{sd}': ((0.3 * x, -0.05, 1.18), 0.1), f'w{sd}': ((0.32 * x, -0.22, 1.0), 0.11)})
        E += [('chest', f's{sd}'), (f's{sd}', f'e{sd}'), (f'e{sd}', f'w{sd}')]
    c.skin_body(J, E, lambda co: (0.5, 0.17, 0.1) if 0.93 < co.z < 1.05 else robe, 'cloth', flat={'chest': 0.75})
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=0.1, location=(0, -0.03, 1.66)); hd = act(); hd.scale = (0.92, 1.0, 1.12); apply_tf(hd)
    c.part(hd, 'head', (0.6, 0.43, 0.33), 'skin')
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.04, location=(0, 0.02, 1.79)); c.part(act(), 'head', (0.88, 0.88, 0.86), 'cloth')   # topknot
    for x in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.014, location=(0.034 * x, -0.112, 1.685)); c.part(act(), 'head', (0.85, 0.84, 0.8), 'horn')
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.0075, location=(0.034 * x, -0.124, 1.685)); c.part(act(), 'head', (0.06, 0.05, 0.05), 'horn')
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0.036 * x, -0.12, 1.705)); br = act(); br.scale = (0.045, 0.012, 0.014); br.rotation_euler = (0, -0.3 * x, 0); apply_tf(br); c.part(br, 'head', (0.92, 0.92, 0.9), 'cloth')
        c.part(seg_cone((0.03 * x, -0.12, 1.635), (0.09 * x, -0.12, 1.55), 0.012, 0.004, 6), 'head', (0.92, 0.92, 0.9), 'cloth')   # moustache
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.05, location=(0.32 * x, -0.27, 0.97)); c.part(act(), f'hand.{"L" if x > 0 else "R"}', (0.6, 0.43, 0.33), 'skin')
    c.part(seg_cone((0, -0.118, 1.69), (0, -0.142, 1.645), 0.018, 0.008, 8), 'head', (0.6, 0.43, 0.33), 'skin')   # nose
    R = random.Random(5)
    for k in range(18):   # a long beard of white strands
        ox = (k / 17 - 0.5) * 0.1; p0 = Vector((ox, -0.11, 1.62)); p1 = p0 + Vector((ox * 0.3, -0.04 + R.uniform(-0.01, 0.01), -0.22 - R.uniform(0, 0.12)))
        c.part(seg_cone(p0, p1, 0.016, 0.003, 5), 'beard0' if p1.z > 1.48 else 'beard1', (0.9, 0.9, 0.88), 'cloth')
    c.part(seg_cone((-0.33, -0.27, 0.02), (-0.33, -0.27, 1.95), 0.022, 0.018, 8), 'hand.R', (0.3, 0.2, 0.12), 'horn')   # staff
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.06, location=(-0.33, -0.27, 2.0)); c.part(act(), 'hand.R', (0.5, 0.95, 1.0), 'glow')
    bpy.ops.mesh.primitive_torus_add(major_radius=0.07, minor_radius=0.012, location=(-0.33, -0.27, 1.92)); c.part(act(), 'hand.R', (0.7, 0.55, 0.2), 'armor')
    idle = {f: {'chest': (0.03 * math.sin(f / 60 * T), 0, 0), 'head': (0.04 * math.sin(f / 60 * T + 1), 0.12 * math.sin(f / 160 * T), 0), 'uarm.R': (0.25, 0, -0.1), 'farm.R': (0.2, 0, 0),
                'uarm.L': (0.15, 0, 0.1), 'farm.L': (0.9, 0, 0.3), 'beard0': (0.04 * math.sin(f / 60 * T), 0, 0)} for f in range(0, 161, 20)}
    talk = {0: idle[0], 10: idle[0] | {'uarm.L': (-0.6, 0, 0.4), 'farm.L': (0.6, 0, 0), 'head': (0.1, -0.15, 0)}, 25: idle[0] | {'uarm.L': (-0.4, 0, 0.6), 'farm.L': (0.3, 0, 0), 'head': (-0.05, 0.1, 0)}, 40: idle[0]}
    c.finish({'idle': idle, 'talk': talk, 'walk': idle, 'attack': talk, 'hit': idle, 'death': idle}, P.get('height', 1.85))

CREATURES = {
    'elder': (elder, dict(height=1.9)),
    'demon': (biped, dict(skin=(0.36, 0.08, 0.06), horns=True, wings=True, tail=True, eye=(1, 0.55, 0.1), bulk=1.05, height=2.6)),
    'oni': (biped, dict(skin=(0.12, 0.2, 0.36), horns=True, hornk=0.6, horncol=(0.8, 0.76, 0.6), belly=1, bulk=1.25, head=1.15, club=True, eye=(1, 0.85, 0.2), height=2.7)),
    'knight': (biped, dict(skin=(0.08, 0.08, 0.09), armor=True, sword=True, eye=(0.4, 0.8, 1), bulk=1.0, height=2.5)),
    'colossus': (biped, dict(skin=(0.33, 0.3, 0.27), rock=True, bulk=1.4, head=0.8, eye=(0.4, 0.9, 1), height=3.2)),
    'wolf': (quad, dict(skin=(0.22, 0.21, 0.24), ridge=18, ridgecol=(0.12, 0.12, 0.14), tailr=0.1, snout=1.3, eye=(1, 0.75, 0.2), height=1.7)),
    'chimera': (quad, dict(skin=(0.45, 0.31, 0.15), mane=True, manecol=(0.32, 0.14, 0.05), horns=True, snaketail=True, wings=True, bulk=1.2, len=1.15, ridge=0, eye=(1, 0.4, 0.1), height=1.9)),
    'serpent': (serpent, dict(skin=(0.12, 0.3, 0.17), belly=(0.55, 0.5, 0.3), hood=(0.18, 0.36, 0.2), eye=(1, 0.85, 0.15), height=2.2)),
    'wraith': (wraith, dict(cloth=(0.13, 0.15, 0.2), eye=(0.45, 0.85, 1), height=2.4)),
    # PR 4 previews: the dark-fantasy pass on a biped and the wraith (shown to Paras before they replace the originals)
    'demon_df': (biped, dict(skin=(0.3, 0.07, 0.05), horns=True, wings=True, tail=True, eye=(1, 0.5, 0.08), bulk=1.08, height=2.7, df=True, mpfb=True, beast_legs=True, faces=5200)),
    'sandwraith': (wraith, dict(cloth=(0.42, 0.33, 0.22), eye=(0.35, 0.9, 1.0), height=2.5, df=True)),
    'oni_df': (biped, dict(skin=(0.1, 0.17, 0.32), horns=True, hornk=0.55, horncol=(0.78, 0.72, 0.56), tusks=True, club=True, eye=(1, 0.82, 0.2), bulk=1.2, height=2.8, df=True, mpfb=True, beast_legs=True,
                         faces=5600, macros={'weight': 1.0, 'muscle': 0.85}, hulk=1.3)),
    'knight_df': (biped, dict(skin=(0.06, 0.06, 0.07), armor=True, sword=True, eye=(0.35, 0.8, 1), bulk=1.05, height=2.6, df=True, mpfb=True, plates=False, faces=3400, capecol=(0.22, 0.04, 0.05))),
    'colossus_df': (biped, dict(skin=(0.36, 0.32, 0.27), rock=True, eye=(0.35, 0.9, 1), bulk=1.4, height=3.3, df=True, mpfb=True, plates=False, beast_legs=True, faces=5200, hulk=1.5)),
    'swarm': (swarm, dict(skin=(0.14, 0.18, 0.08), core=(1, 0.55, 0.15), eye=(1, 0.3, 0.1), height=2.1)),
}
for name, (fn, P) in CREATURES.items():
    if ONLY and name not in ONLY: continue
    fn(name, P)
print('DONE')
