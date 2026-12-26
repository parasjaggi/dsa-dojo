# Shared skeleton and hand-keyed animations for the Dojo World ninja models (anime and armoured).
# Every model built on this rig plays the same 12 actions, so the game code does not change between looks.
import bpy, math
from mathutils import Vector

def make_skeleton(scn):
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
    return rig

def add_animations(rig):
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
