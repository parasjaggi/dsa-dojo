# Killer Paras, PR 1 stage A: a realistic body from MPFB (MakeHuman, CC0 base mesh and targets), posed to the game's rest
# pose and skinned to the game's existing skeleton names, so every animation and all game code keep working.
# Usage: python paras_body.py -- out.blend     (MPFB must be linked as the Blender extension bl_ext.user_default.mpfb)
import bpy, sys, os, importlib, math
from mathutils import Vector, Matrix
import addon_utils
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from hero_rig import FINGERS

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/mp/body.blend'
addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
P = 'bl_ext.user_default.mpfb'
HumanService = importlib.import_module(P + '.services.humanservice').HumanService
TargetService = importlib.import_module(P + '.services.targetservice').TargetService
LocationService = importlib.import_module(P + '.services.locationservice').LocationService
HP = importlib.import_module(P + '.entities.objectproperties').HumanObjectProperties
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
scn = bpy.context.scene

# ---------- a lean, athletic man in his mid-twenties with a strong jaw and high cheekbones ----------
h = HumanService.create_human()
for k, v in [('gender', 1.0), ('age', 0.5), ('muscle', 0.82), ('weight', 0.42), ('height', 0.58), ('proportions', 1.0),
             ('african', 0.32), ('asian', 0.08), ('caucasian', 0.6)]:
    HP.set_value(k, v, entity_reference=h)
TargetService.reapply_macro_details(h)
T = LocationService.get_mpfb_data('targets')
for rel, w in [('chin/chin-width-incr', 0.45), ('eyes/l-eye-epicanthus-out', 0.4), ('eyes/r-eye-epicanthus-out', 0.4), ('nose/nose-volume-incr', 0.15), ('chin/chin-prominent-incr', 0.3), ('chin/chin-bones-incr', 0.4),
               ('cheek/l-cheek-bones-incr', 0.55), ('cheek/r-cheek-bones-incr', 0.55), ('cheek/l-cheek-volume-decr', 0.4), ('cheek/r-cheek-volume-decr', 0.4),
               ('eyebrows/eyebrows-angle-down', 0.45), ('eyes/l-eye-height2-incr', 0.7), ('eyes/r-eye-height2-incr', 0.7), ('eyes/l-eye-corner2-up', 0.35), ('eyes/r-eye-corner2-up', 0.35), ('nose/nose-scale-horiz-decr', 0.2),
               # a defined brow ridge, a shorter forehead and eyes set back under it with a heavier upper lid
               ('eyebrows/eyebrows-trans-forward', 0.55), ('forehead/forehead-scale-vert-decr', 0.45), ('forehead/forehead-nubian-incr', 0.3),
               ('eyes/l-eye-push1-in', 0.35), ('eyes/r-eye-push1-in', 0.35), ('eyes/l-eye-eyefold-down', 0.1), ('eyes/r-eye-eyefold-down', 0.1)]:
    TargetService.load_target(h, os.path.join(T, rel + '.target.gz'), weight=w)
mrig = HumanService.add_builtin_rig(h, 'game_engine')

# bake the shape into the mesh, drop helper geometry (placeholder eyes, teeth, joint cubes)
bpy.context.view_layer.objects.active = h; h.select_set(True)
EYE = {}
h.shape_key_add(name='mix', from_mix=True)
for kb in list(h.data.shape_keys.key_blocks)[:-1]: h.shape_key_remove(kb)
h.shape_key_remove(h.data.shape_keys.key_blocks[0])
gi = {g.name: g.index for g in h.vertex_groups}
for side in 'lr':   # remember where the eyes sit before the helpers go
    pts = [h.matrix_world @ v.co for v in h.data.vertices if any(g.group == gi[f'helper-{side}-eye'] and g.weight > 0.5 for g in v.groups)]
    c = sum(pts, Vector()) / len(pts); r = max((p - c).length for p in pts); EYE[side] = (c, r)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
drop = {gi['HelperGeometry'], gi['JointCubes']}
for v in h.data.vertices: v.select = any(g.group in drop and g.weight > 0.5 for g in v.groups)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='VERT'); bpy.ops.object.mode_set(mode='OBJECT')
for m in list(h.modifiers):
    if m.type == 'MASK': h.modifiers.remove(m)

# ---------- pose the MPFB skeleton into the game's rest pose, then make that the new rest ----------
TGT = {'upperarm': (0.14, 0, -0.24), 'lowerarm': (0.09, -0.02, -0.2), 'hand': (0.035, -0.01, -0.09),
       'thigh': (0.012, -0.01, -0.41), 'calf': (0, 0.03, -0.42), 'foot': (0, -0.14, -0.065)}
bpy.context.view_layer.objects.active = mrig; bpy.ops.object.mode_set(mode='POSE')
for n in ['thigh', 'calf', 'foot', 'upperarm', 'lowerarm', 'hand']:
    for s, x in (('l', 1), ('r', -1)):
        pb = mrig.pose.bones[f'{n}_{s}']; t = Vector(TGT[n]); t.x *= x; t.normalize()
        M = pb.matrix.copy(); cur = (M.to_3x3() @ Vector((0, 1, 0))).normalized()
        R = cur.rotation_difference(t).to_matrix().to_4x4()
        loc = M.translation.copy(); pb.matrix = Matrix.Translation(loc) @ R @ Matrix.Translation(-loc) @ M
        bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.objects.active = h
am = [m for m in h.modifiers if m.type == 'ARMATURE'][0]; bpy.ops.object.modifier_apply(modifier=am.name)
bpy.context.view_layer.objects.active = mrig; bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
for s in 'lr':   # eyes follow the head, which did not move
    pass

# ---------- the game's skeleton, built on the MPFB joints ----------
MB = {b.name: (mrig.matrix_world @ b.head_local, mrig.matrix_world @ b.tail_local) for b in mrig.data.bones}
arm = bpy.data.armatures.new('Rig'); rig = bpy.data.objects.new('Rig', arm); scn.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT'); B = {}
def bone(n, hd, tl, parent=None, conn=False, roll=Vector((0, -1, 0))):
    b = arm.edit_bones.new(n); b.head = hd; b.tail = tl
    if parent: b.parent = B[parent]; b.use_connect = conn
    b.align_roll(roll); B[n] = b; return b
H = lambda n: MB[n][0]; Tl = lambda n: MB[n][1]
mid = lambda a, b: (a + b) / 2
hip_c = mid(H('thigh_l'), H('thigh_r')); hip_c.y = H('pelvis').y
bone('hips', hip_c, Vector((0, hip_c.y, H('spine_02').z)))
bone('spine', B['hips'].tail.copy(), Vector((0, H('spine_03').y, H('spine_03').z)), 'hips', True)
bone('chest', B['spine'].tail.copy(), H('neck_01').copy(), 'spine', True)
bone('neck', H('neck_01').copy(), H('head').copy(), 'chest', True)
bone('head', H('head').copy(), H('head') + Vector((0, 0, 0.26)), 'neck', True)
for s, x in (('L', 1), ('R', -1)):
    m = s.lower()
    bone(f'upperarm.{s}', H(f'upperarm_{m}'), H(f'lowerarm_{m}'), 'chest')
    bone(f'forearm.{s}', H(f'lowerarm_{m}'), H(f'hand_{m}'), f'upperarm.{s}', True)
    bone(f'hand.{s}', H(f'hand_{m}'), H(f'middle_01_{m}'), f'forearm.{s}', True)
    bone(f'thigh.{s}', H(f'thigh_{m}'), H(f'calf_{m}'), 'hips'); bone(f'shin.{s}', H(f'calf_{m}'), H(f'foot_{m}'), f'thigh.{s}', True)
    bone(f'foot.{s}', H(f'foot_{m}'), Tl(f'ball_{m}'), f'shin.{s}', True)
    palm_n = (B[f'hand.{s}'].tail - B[f'hand.{s}'].head).cross(Vector((0, 1, 0)) if x > 0 else Vector((0, -1, 0))).normalized()
    toward_palm = Vector((-x, 0, 0))
    for name, *_ in FINGERS:
        bone(f'{name}1.{s}', H(f'{name}_01_{m}'), H(f'{name}_02_{m}'), f'hand.{s}', roll=toward_palm)
        bone(f'{name}2.{s}', H(f'{name}_02_{m}'), Tl(f'{name}_03_{m}'), f'{name}1.{s}', True, roll=toward_palm)
    bone(f'thumb1.{s}', H(f'thumb_02_{m}'), H(f'thumb_03_{m}'), f'hand.{s}', roll=Vector((-x, 0.6, 0)))
    bone(f'thumb2.{s}', H(f'thumb_03_{m}'), Tl(f'thumb_03_{m}'), f'thumb1.{s}', True, roll=Vector((-x, 0.6, 0)))
bpy.ops.object.mode_set(mode='OBJECT')

# ---------- carry MPFB's skin weights over to the game's bone names ----------
MAP = {'pelvis': 'hips', 'spine_01': 'spine', 'spine_02': 'spine', 'spine_03': 'chest', 'clavicle_l': 'chest', 'clavicle_r': 'chest',
       'neck_01': 'neck', 'head': 'head', 'Root': 'hips'}
for s in 'lr':
    S = s.upper()
    MAP.update({f'upperarm_{s}': f'upperarm.{S}', f'lowerarm_{s}': f'forearm.{S}', f'hand_{s}': f'hand.{S}', f'thumb_01_{s}': f'hand.{S}',
                f'thumb_02_{s}': f'thumb1.{S}', f'thumb_03_{s}': f'thumb2.{S}', f'thigh_{s}': f'thigh.{S}', f'calf_{s}': f'shin.{S}',
                f'foot_{s}': f'foot.{S}', f'ball_{s}': f'foot.{S}'})
    for name, *_ in FINGERS:
        MAP.update({f'{name}_01_{s}': f'{name}1.{S}', f'{name}_02_{s}': f'{name}2.{S}', f'{name}_03_{s}': f'{name}2.{S}'})
gi = {g.index: g.name for g in h.vertex_groups}; W = {}
for v in h.data.vertices:
    acc = {}
    for g in v.groups:
        n = MAP.get(gi[g.group])
        if n: acc[n] = acc.get(n, 0) + g.weight
    for n, w in acc.items(): W.setdefault(n, []).append((v.index, w))
KEEPG = ('scalp', 'ears', 'lips', 'fingernails', 'toenails')   # surface masks the outfit script uses
for g in list(h.vertex_groups):
    if g.name not in KEEPG: h.vertex_groups.remove(g)
for g in list(h.vertex_groups): g.name = 'mask_' + g.name
for n, lst in W.items():
    g = h.vertex_groups.new(name=n)
    for i, w in lst: g.add([i], w, 'REPLACE')
for m in list(h.modifiers): h.modifiers.remove(m)
h.parent = None; h.matrix_world = h.matrix_world.copy()
mod = h.modifiers.new('Armature', 'ARMATURE'); mod.object = rig
bpy.data.objects.remove(mrig)
h.name = 'Body'; h['eyes'] = [list(EYE['l'][0]) + [EYE['l'][1]], list(EYE['r'][0]) + [EYE['r'][1]]]
zs = [(h.matrix_world @ v.co).z for v in h.data.vertices]
print('BODY', len(h.data.vertices), 'faces', len(h.data.polygons), 'height', round(max(zs) - min(zs), 3), 'eyes', [tuple(round(c, 3) for c in EYE[s][0]) for s in 'lr'])
bpy.ops.wm.save_as_mainfile(filepath=OUT)
