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
    def skin_body(s, joints, edges, color, kind='skin', sub=2, flat=None):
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
        ds = o.modifiers.new('disp', 'DISPLACE'); ds.texture = tx; ds.strength = 0.03; ds.mid_level = 0.6; ds.texture_coords = 'GLOBAL'
        tx2 = bpy.data.textures.new('fine', 'CLOUDS'); tx2.noise_scale = 0.04
        ds2 = o.modifiers.new('disp2', 'DISPLACE'); ds2.texture = tx2; ds2.strength = 0.012; ds2.texture_coords = 'GLOBAL'
        bpy.context.view_layer.objects.active = o
        for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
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
    # Film-level surface detail: a copy of the body is subdivided to about half a million faces and sculpted by
    # layered displacement per surface (muscle lumps, scales and wrinkles on skin, cracks on stone, ridges on horn,
    # pitting on armour, folds on cloth). Its colour (with crevices darkened by curvature) and its surface normals are
    # then baked onto the game mesh's UVs, so the light in the game sees every scale without the extra geometry.
    def detail(s, b, res):
        vl = bpy.context.view_layer; bpy.ops.object.select_all(action='DESELECT'); b.select_set(True); vl.objects.active = b
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.006); bpy.ops.object.mode_set(mode='OBJECT')
        hi = bpy.data.objects.new('hi', b.data.copy()); s.scn.collection.objects.link(hi); hi.matrix_world = b.matrix_world
        kinds = [m.name.split('.')[0] for m in b.data.materials]
        for i, k in enumerate(kinds):
            vg = hi.vertex_groups.get('k_' + k) or hi.vertex_groups.new(name='k_' + k)
            vg.add(list({v for p in hi.data.polygons if p.material_index == i for v in p.vertices}), 1.0, 'REPLACE')
        hi.modifiers.new('sub', 'SUBSURF').levels = 3
        def disp(kind, tex, scale, strength, **kw):
            if 'k_' + kind not in hi.vertex_groups: return
            t = bpy.data.textures.new(kind + tex, tex); t.noise_scale = scale
            for k_, v_ in kw.items(): setattr(t, k_, v_)
            d = hi.modifiers.new(kind + tex, 'DISPLACE'); d.texture = t; d.strength = strength; d.vertex_group = 'k_' + kind; d.texture_coords = 'LOCAL'; d.mid_level = 0.5
        disp('skin', 'CLOUDS', 0.22, 0.03 if s.name != 'elder' else 0.006)   # muscle and sinew
        if s.name != 'elder': disp('skin', 'VORONOI', 0.018, 0.007, distance_metric='DISTANCE')    # scales (people have none)
        disp('skin', 'CLOUDS', 0.035, 0.005, noise_depth=4)                  # wrinkles
        disp('rock', 'VORONOI', 0.07, 0.035); disp('rock', 'CLOUDS', 0.025, 0.012)
        disp('horn', 'MARBLE', 0.02, 0.005); disp('armor', 'CLOUDS', 0.015, 0.0025)
        disp('cloth', 'WOOD', 0.05, 0.006 if s.name != 'elder' else 0.003, wood_type='BANDNOISE', turbulence=8.0)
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
        for i in range(len(b.data.vertices)):
            a = ao.data[i].color[0]; c = col.data[i].color; k = 0.35 + 0.65 * a
            col.data[i].color = (c[0] * k, c[1] * k, c[2] * k, 1)
        b.data.color_attributes.remove(ao); b.data.color_attributes.active_color = b.data.color_attributes['Col']
        if os.environ.get('NODETAIL') != '1': s.detail(b, int(os.environ.get('RES', 1024)))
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
def biped(name, P):
    c = Creature(name); bulk = P.get('bulk', 1.0); B = c.bone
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
    c.skin_body(J, E, P['skin'], 'rock' if P.get('rock') else 'skin', flat={'chest': 0.75, 'belly': 0.8, 'pelvis': 0.8})
    if P.get('horns'):
        for x in (1, -1): c.part(horn((0.08 * x, -0.06, 2.07), (0.6 * x, 0.1, 0.8), 0.42 * P.get('hornk', 1), 0.05, (0.3 * x, 0.6, -0.3)), 'head', P.get('horncol', (0.12, 0.1, 0.09)), 'horn')
    if 'jaw' in J:
        for k in range(6):
            tx_ = (k - 2.5) * 0.028; c.part(seg_cone((tx_, -0.26 * P.get('head', 1), 1.93), (tx_, -0.27 * P.get('head', 1), 1.86 - (0.03 if k in (0, 5) else 0)), 0.012, 0.001, 5), 'head', (0.9, 0.86, 0.75), 'horn')
    for x in (1, -1):   # glowing eyes and claws
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.028, location=(0.055 * x, -0.18 * P.get('head', 1), 2.0)); c.part(act(), 'head', P.get('eye', (1, 0.5, 0.1)), 'glow')
        for k in range(3):
            hx = 0.65 * x * w; c.part(seg_cone((hx + (k - 1) * 0.03, -0.16, 0.8), (hx + (k - 1) * 0.04, -0.24, 0.7), 0.018, 0.002, 6), f'hand.{"L" if x > 0 else "R"}', (0.85, 0.8, 0.7), 'horn')
    if P.get('wings'):
        for sd, x in (('L', 1), ('R', -1)):
            bm = bmesh.new(); pts = [(0.16 * x, 0.12, 1.62), (0.55 * x, 0.35, 1.95), (1.05 * x, 0.42, 2.05), (0.95 * x, 0.5, 1.25), (0.7 * x, 0.45, 1.05), (0.45 * x, 0.35, 1.15), (0.25 * x, 0.2, 1.3)]
            vs = [bm.verts.new(p) for p in pts]; bm.faces.new(vs); me = bpy.data.meshes.new('w'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('w', me); c.scn.collection.objects.link(o)
            c.part(o, f'wing.{sd}1', P.get('wingcol', (0.2, 0.06, 0.06)), 'cloth', mods=[('SOLIDIFY', dict(thickness=0.015))])
            c.part(seg_cone(pts[1], pts[2], 0.03, 0.012, 6), f'wing.{sd}1', (0.15, 0.1, 0.1), 'horn')
    if P.get('club'):
        c.part([seg_cone((-0.64, -0.14, 0.85), (-0.62, -0.95, 1.15), 0.05, 0.13, 10)] + [seg_cone((-0.63, -0.5 - k * 0.1, 0.99 + k * 0.04), (-0.63 - 0.12 * math.cos(k * 2), -0.5 - k * 0.1, 1.05 + 0.12 * math.sin(k * 2)), 0.025, 0.002, 6) for k in range(4)], 'hand.R', (0.25, 0.25, 0.27), 'armor')
    if P.get('sword'):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.66, -0.75, 0.92)); s_ = act(); s_.scale = (0.02, 1.25, 0.12); c.part(s_, 'hand.R', (0.6, 0.62, 0.66), 'armor', mods=[('BEVEL', dict(width=0.01, segments=1))])
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.66, -0.13, 0.86)); g = act(); g.scale = (0.05, 0.05, 0.34); c.part(g, 'hand.R', (0.2, 0.15, 0.08), 'armor')
    if P.get('armor'):   # plate armour: breastplate, pauldrons, helm with a slit, greaves
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.3, location=(0, -0.05, 1.5)); bp = act(); bp.scale = (1.05 * w, 0.75, 0.95); apply_tf(bp)
        c.part(bp, 'chest', (0.3, 0.31, 0.34), 'armor', smooth=False, mods=[('BEVEL', dict(width=0.01, segments=1))])
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.17, location=(0, -0.05, 2.0)); hm = act(); hm.scale = (1, 1.05, 1.15); apply_tf(hm)
        c.part(hm, 'head', (0.28, 0.29, 0.32), 'armor', smooth=False)
        for sd, x in (('L', 1), ('R', -1)):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.19, location=(0.36 * x * w, 0, 1.7)); pd = act(); pd.scale = (1, 1, 0.7); apply_tf(pd); c.part(pd, f'uarm.{sd}', (0.3, 0.31, 0.34), 'armor', smooth=False)
            c.part(seg_cone((0.18 * x * w, -0.06, 0.52), (0.18 * x * w, 0.0, 0.14), 0.12 * w, 0.1 * w, 10), f'shin.{sd}', (0.3, 0.31, 0.34), 'armor', smooth=False)
    if P.get('rock'):   # stone plates grown out of the body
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
    for sd, x in (('L', 1), ('R', -1)):
        J.update({f's{sd}': ((0.28 * x, 0, 1.6), 0.11), f'e{sd}': ((0.5 * x, -0.12, 1.35), 0.09), f'w{sd}': ((0.62 * x, -0.4, 1.15), 0.075)})
        E += [('chest', f's{sd}'), (f's{sd}', f'e{sd}'), (f'e{sd}', f'w{sd}')]
    o = c.skin_body(J, E, lambda co: tuple(v * (0.6 + 0.4 * min(1, co.z)) for v in P['cloth']), 'cloth', flat={'hem': 0.9})
    bm = bmesh.new(); bm.from_mesh(o.data)   # a ragged hem and a dark hollow face under the hood
    for v in bm.verts:
        if v.co.z < 0.45: v.co.z -= 0.18 * (0.5 + 0.5 * math.sin(math.atan2(v.co.y, v.co.x) * 7)) * (0.45 - v.co.z) / 0.45 * 2
    bm.to_mesh(o.data); bm.free()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=0.13, location=(0, -0.1, 1.84)); f_ = act(); f_.scale = (1, 0.6, 1.1); apply_tf(f_); c.part(f_, 'head', (0.01, 0.01, 0.015), 'cloth')
    for x in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.026, location=(0.05 * x, -0.2, 1.86)); c.part(act(), 'head', P.get('eye', (0.5, 0.9, 1)), 'glow')
        for k in range(4):
            hx = 0.66 * x; c.part(seg_cone((hx + (k - 1.5) * 0.03, -0.6, 1.07), (hx + (k - 1.5) * 0.05, -0.85, 0.95 - k * 0.02), 0.016, 0.001, 5), f'hand.{"L" if x > 0 else "R"}', (0.75, 0.78, 0.8), 'horn')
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
    'swarm': (swarm, dict(skin=(0.14, 0.18, 0.08), core=(1, 0.55, 0.15), eye=(1, 0.3, 0.1), height=2.1)),
}
for name, (fn, P) in CREATURES.items():
    if ONLY and name not in ONLY: continue
    fn(name, P)
print('DONE')
