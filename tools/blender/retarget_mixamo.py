# Motion-captured animation for Killer Paras (realism PR B): Mixamo clips (FBX, "without skin") retargeted onto the
# hero's own skeleton and written back into his glb in place of the hand-keyed loops and attacks.
#
# How the retarget works: Mixamo's rest pose is a T-pose and the hero's is an A-pose, so first the Mixamo skeleton is
# turned, bone by bone, to point the way the hero's rest pose points (the calibration pose). From then on each frame is
# the world-space turn of every Mixamo bone away from that calibration pose, applied to the matching hero bone's rest.
# The hips' travel is scaled by the ratio of hip heights and kept in place (the game moves the hero), so only the bob
# and sway of the body remain. Attacks are trimmed to the swing and its recovery, so combat keeps its pace.
#
# Usage: blender python retarget_mixamo.py -- hero_unpacked.glb mixamo_dir anims_out.glb, then node tools/merge_anims.mjs
import bpy, sys, os, math
from mathutils import Matrix, Vector, Quaternion
a = sys.argv[sys.argv.index('--') + 1:]; HERO, MIX, OUT = a[0], a[1], a[2]

# hero bone <- Mixamo bone, and the bone whose head gives each bone's direction (its child) on both skeletons
MAP = {'hips': 'Hips', 'spine': 'Spine', 'chest': 'Spine2', 'neck': 'Neck', 'head': 'Head'}
for s, S in (('L', 'Left'), ('R', 'Right')):
    MAP.update({f'upperarm.{s}': f'{S}Arm', f'forearm.{s}': f'{S}ForeArm', f'hand.{s}': f'{S}Hand',
                f'thigh.{s}': f'{S}UpLeg', f'shin.{s}': f'{S}Leg', f'foot.{s}': f'{S}Foot'})
    for f in ('Index', 'Middle', 'Ring', 'Pinky', 'Thumb'):
        MAP[f'{f.lower()}1.{s}'] = f'{S}Hand{f}{1 if f != "Thumb" else 2}'; MAP[f'{f.lower()}2.{s}'] = f'{S}Hand{f}{2 if f != "Thumb" else 3}'
# which clip becomes which action, the frames kept (Mixamo frames at 30 fps; None keeps all), and a loop flag
CLIPS = {
    'idle':   ('Breathing_Idle', None, True),
    'run':    ('Fast_Run', None, True),
    'slash1': ('Great_Sword_Slash_1', (8, 40), False),
    'slash2': ('Great_Sword_Slash_2', (8, 40), False),
    'slash3': ('Great_Sword_Slash', (24, 62), False),
    'heavy':  ('Great_Sword_Jump_Attack', (4, 52), False),
    'hit':    ('Hit_Reaction', (1, 30), False),
    'death':  ('Dying', None, False),
    'jump':   ('Running_Jump', None, False),
}
if os.environ.get('CLIPS_JSON'):   # another clip set, for the monsters (realism PR C): {"name": ["Clip", [f0, f1] or null, loop]}
    import json; CLIPS = {k: (v[0], tuple(v[1]) if v[1] else None, v[2]) for k, v in json.loads(os.environ['CLIPS_JSON']).items()}
for k, v in list(CLIPS.items()):   # a trim can be overridden from the environment, e.g. TRIM_slash1=10,42
    e = os.environ.get('TRIM_' + k)
    if e: lo, hi = map(int, e.split(',')); CLIPS[k] = (v[0], (lo, hi), v[2])

bpy.ops.wm.read_factory_settings(use_empty=True); scn = bpy.context.scene; scn.render.fps = 30
bpy.ops.import_scene.gltf(filepath=HERO)
hero = [o for o in scn.objects if o.type == 'ARMATURE'][0]
HB = hero.data.bones; HW = hero.matrix_world
PRIMARY = {'hips': 'spine', 'chest': 'neck', 'hand.L': 'middle1.L', 'hand.R': 'middle1.R'}   # one child gives the direction where several branch off
def kids(b):
    if not b: return []
    if b.name in PRIMARY: return [c for c in b.children if c.name == PRIMARY[b.name]]
    return [c for c in b.children if c.name in MAP]
def dir_of(rest_head, child_heads, rest_mat):
    if child_heads: return (sum(child_heads, Vector()) / len(child_heads) - rest_head).normalized()
    return (rest_mat.to_3x3() @ Vector((0, 1, 0))).normalized()   # an end bone points along its own length
order = [b for b in HB if b.name in MAP]   # parents before children (bones are listed in hierarchy order)
hip_h = (HW @ HB['hips'].head_local).z

def retarget(name, clip, trim, loop):
    before = set(scn.objects); bpy.ops.import_scene.fbx(filepath=os.path.join(MIX, clip + '.fbx'), automatic_bone_orientation=False)
    new = [o for o in scn.objects if o not in before]; src = [o for o in new if o.type == 'ARMATURE'][0]
    pre = 'mixamorig:' if any(b.name.startswith('mixamorig:') for b in src.data.bones) else ''
    SB = src.data.bones; SP = src.pose.bones; SW = src.matrix_world; act_src = src.animation_data.action
    f0, f1 = (int(act_src.frame_range[0]), int(act_src.frame_range[1])) if trim is None else trim
    # the calibration pose: each Mixamo bone turned from its rest to point the way the hero's rest bone points
    cal = {}
    for hb in order:
        sb = SB[pre + MAP[hb.name]]
        rs = SW @ sb.matrix_local; rt = HW @ hb.matrix_local
        sd = dir_of((SW @ sb.head_local), [SW @ SB[pre + MAP[c.name]].head_local for c in kids(hb)], rs)
        td = dir_of((HW @ hb.head_local), [HW @ c.head_local for c in kids(hb)], rt)
        cal[hb.name] = (sd.rotation_difference(td) @ rs.to_quaternion())
    s_hip0 = SW @ SB[pre + 'Hips'].head_local; scale = hip_h / max(1e-6, s_hip0.z)
    scn.frame_set(f0); base = SW @ SP[pre + 'Hips'].head   # where the hips start: horizontal travel is measured from here
    act = bpy.data.actions.get(name)
    if act: bpy.data.actions.remove(act)
    act = bpy.data.actions.new(name); act.use_fake_user = True
    hero.animation_data_create(); hero.animation_data.action = act
    PB = hero.pose.bones
    for pb in PB: pb.rotation_mode = 'QUATERNION'
    for f in range(f0, f1 + 1):
        scn.frame_set(f); M = {}
        for hb in order:
            sm = SW @ SP[pre + MAP[hb.name]].matrix; calq = cal[hb.name]
            q = (sm.to_quaternion() @ calq.inverted()) @ (HW @ hb.matrix_local).to_quaternion()   # the source's turn away from calibration, on the hero's rest
            if hb.parent is None:
                hp = SW @ SP[pre + 'Hips'].head; d = (hp - base) * scale
                t = HW @ hb.head_local + Vector((0, 0, d.z)) + Vector((d.x, d.y, 0)) * (0.0 if loop else 0.25)   # in place, but a lunge keeps a little of its step
            else:
                pm = M[hb.parent.name]; t = (pm @ hb.parent.matrix_local.inverted() @ hb.matrix_local).to_translation()
            Mw = Matrix.Translation(t) @ q.to_matrix().to_4x4(); M[hb.name] = HW.inverted() @ Mw
        for hb in order:
            pb = PB[hb.name]; rel = (hb.parent.matrix_local.inverted() @ hb.matrix_local) if hb.parent else hb.matrix_local
            pm = M[hb.parent.name] if hb.parent else Matrix()
            pb.matrix_basis = rel.inverted() @ pm.inverted() @ M[hb.name]
            pb.keyframe_insert('rotation_quaternion', frame=f - f0, group=hb.name)
            if hb.parent is None: pb.keyframe_insert('location', frame=f - f0, group=hb.name)
    if loop:   # close the loop: the last key equals the first
        for fc in (act.fcurves if hasattr(act, 'fcurves') else [fc for l in act.layers for st in l.strips for cb in st.channelbags for fc in cb.fcurves]):
            k0 = fc.keyframe_points[0].co[1]; fc.keyframe_points[-1].co[1] = k0
    for o in new: bpy.data.objects.remove(o)
    for x in list(bpy.data.actions):
        if x.users == 0 and x.name != name and x.name not in [n for n in CLIPS] and not x.use_fake_user: bpy.data.actions.remove(x)
    print('RETARGET', name, clip, f0, f1, flush=True)

for name, (clip, trim, loop) in CLIPS.items(): retarget(name, clip, trim, loop)
for pb in hero.pose.bones: pb.matrix_basis = Matrix()
hero.animation_data.action = bpy.data.actions['idle']
# only the skeleton and its new actions are written; tools/merge_anims.mjs puts them into the hero's own glb by bone name
for o in list(scn.objects):
    if o is not hero and o.type == 'MESH': bpy.data.objects.remove(o)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_yup=True,
    export_skins=False, export_force_sampling=True, export_optimize_animation_size=True)
print('DONE', OUT)
