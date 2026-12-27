# Skeleton and animations for the realistic armoured hero (version 2).
# The main bones keep the names and positions of ninja_rig.py, so the game treats both heroes the same.
# Added: two-segment fingers and a thumb on each hand, and three spring chains (scarf tails, sash tails and
# helmet ribbons) that the game simulates so cloth swings and settles. Spring bones are never keyed here.
# The 15 actions are keyed densely: anticipation, action, overshoot and settle on attacks, a foot roll and
# weight shift on walk and run, curled fingers on the sword hand, and new jump, roll, skid and hit-from-behind moves.
import bpy, math
from mathutils import Vector

FINGERS = [('index', -0.026, 0.042, 0.032), ('middle', -0.008, 0.046, 0.034), ('ring', 0.009, 0.043, 0.031), ('pinky', 0.024, 0.034, 0.026)]
SPRING = {  # chain name: (parent bone, points along the chain)
    'scarf.L': ('chest', [(0.045, 0.19, 1.53), (0.06, 0.205, 1.42), (0.075, 0.215, 1.3), (0.085, 0.22, 1.17)]),
    'scarf.R': ('chest', [(-0.045, 0.19, 1.53), (-0.06, 0.205, 1.42), (-0.075, 0.215, 1.3), (-0.085, 0.22, 1.17)]),
    'sash.L': ('hips', [(0.11, -0.17, 1.0), (0.125, -0.18, 0.89), (0.135, -0.185, 0.78)]),
    'sash.R': ('hips', [(0.07, -0.18, 1.0), (0.075, -0.19, 0.9), (0.08, -0.195, 0.8)]),
    'ribbon.L': ('head', [(0.045, 0.12, 1.79), (0.07, 0.19, 1.71), (0.09, 0.23, 1.61), (0.1, 0.25, 1.51)]),
    'ribbon.R': ('head', [(-0.045, 0.12, 1.79), (-0.07, 0.19, 1.71), (-0.09, 0.23, 1.61), (-0.1, 0.25, 1.51)]),
    'hair.C': ('head', [(0, 0.125, 1.77), (0, 0.2, 1.68), (0, 0.235, 1.57), (0, 0.245, 1.45)]),
}

def chain_bones(c):
    base, side = c.split('.'); return [f'{base}{i + 1}.{side}' for i in range(len(SPRING[c][1]) - 1)]
def spring_bone_names():
    return [b for c in SPRING for b in chain_bones(c)]
def finger_bone_names():
    return [f'{n}{j}.{s}' for n in [f[0] for f in FINGERS] + ['thumb'] for j in (1, 2) for s in 'LR']

def make_skeleton_v2(scn):
    arm = bpy.data.armatures.new('Rig'); rig = bpy.data.objects.new('Rig', arm); scn.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
    B = {}
    def bone(n, h, t, parent=None, conn=False, roll=Vector((0, -1, 0))):
        b = arm.edit_bones.new(n); b.head = h; b.tail = t
        if parent: b.parent = B[parent]; b.use_connect = conn
        b.align_roll(roll); B[n] = b; return b
    bone('hips', (0, 0, 0.95), (0, 0, 1.1)); bone('spine', (0, 0, 1.1), (0, 0, 1.3), 'hips', True); bone('chest', (0, 0, 1.3), (0, 0, 1.5), 'spine', True)
    bone('neck', (0, 0, 1.5), (0, 0, 1.62), 'chest', True); bone('head', (0, 0, 1.62), (0, 0, 1.9), 'neck', True)
    for s, x in (('L', 1), ('R', -1)):
        bone(f'upperarm.{s}', (0.19 * x, 0, 1.45), (0.33 * x, 0, 1.21), 'chest'); bone(f'forearm.{s}', (0.33 * x, 0, 1.21), (0.42 * x, -0.02, 1.01), f'upperarm.{s}', True)
        bone(f'hand.{s}', (0.42 * x, -0.02, 1.01), (0.455 * x, -0.03, 0.92), f'forearm.{s}', True)
        bone(f'thigh.{s}', (0.1 * x, 0, 0.93), (0.11 * x, -0.01, 0.52), 'hips'); bone(f'shin.{s}', (0.11 * x, -0.01, 0.52), (0.11 * x, 0.02, 0.1), f'thigh.{s}', True)
        bone(f'foot.{s}', (0.11 * x, 0.02, 0.1), (0.11 * x, -0.12, 0.035), f'shin.{s}', True)
        palm = Vector((0.455 * x, -0.03, 0.92)); d = Vector((0.03 * x, 0, -1)).normalized(); toward_palm = Vector((-x, 0, 0))
        for name, oy, l1, l2 in FINGERS:
            b0 = palm + Vector((0, oy, 0.005))
            bone(f'{name}1.{s}', b0, b0 + d * l1, f'hand.{s}', roll=toward_palm)
            bone(f'{name}2.{s}', b0 + d * l1, b0 + d * (l1 + l2), f'{name}1.{s}', True, roll=toward_palm)
        t0 = Vector((0.43 * x, -0.045, 0.975)); td = Vector((0.15 * x, -0.6, -0.78)).normalized()
        bone(f'thumb1.{s}', t0, t0 + td * 0.035, f'hand.{s}', roll=Vector((-x, 0.6, 0)))
        bone(f'thumb2.{s}', t0 + td * 0.035, t0 + td * 0.065, f'thumb1.{s}', True, roll=Vector((-x, 0.6, 0)))
    for c, (parent, pts) in SPRING.items():
        prev = parent
        for i, n in enumerate(chain_bones(c)):
            bone(n, pts[i], pts[i + 1], prev, i > 0, roll=Vector((1, 0, 0))); prev = n
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig

def add_animations_v2(rig):
    PB = rig.pose.bones; SKIP = set(spring_bone_names())
    for pb in PB: pb.rotation_mode = 'XYZ'
    rig.animation_data_create()
    GRIP = {}
    for s, curl in (('R', 1.0), ('L', 0.0)):
        for name, *_ in FINGERS:
            GRIP[f'{name}1.{s}'] = (0.25 + 1.15 * curl, 0, 0); GRIP[f'{name}2.{s}'] = (0.3 + 1.1 * curl, 0, 0)
        GRIP[f'thumb1.{s}'] = (0.2 + 0.5 * curl, 0, 0); GRIP[f'thumb2.{s}'] = (0.2 + 0.6 * curl, 0, 0)
    GUARD = {'upperarm.R': (0.55, 0, -0.25), 'forearm.R': (1.0, 0, 0), 'hand.R': (0.2, 0, 0), 'upperarm.L': (0.15, 0, 0.2), 'forearm.L': (0.35, 0, 0)}
    def pose(**kw):
        d = dict(GRIP); d.update(GUARD); d.update({k.replace('_', '.'): v for k, v in kw.items()}); return d
    def anim(name, keys):
        act = bpy.data.actions.new(name); act.use_fake_user = True; rig.animation_data.action = act
        for f in sorted(keys):
            for pb in PB:
                if pb.name in SKIP: continue
                pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
            for bn, r in keys[f].items():
                if bn == 'loc': PB['hips'].location = (r[0], r[2], -r[1]); continue
                PB[bn].rotation_euler = r
            for pb in PB:
                if pb.name in SKIP: continue
                pb.keyframe_insert('rotation_euler', frame=f, group=pb.name)
            PB['hips'].keyframe_insert('location', frame=f, group='hips')
        return act
    S, C, T = math.sin, math.cos, math.tau
    # idle: breathing in the chest, weight drifting between the feet, a slow look around, fingers resettling
    k = {}
    for i in range(9):
        f = i * 10; p = i / 8 * T
        k[f] = pose(chest=(0.025 * S(p * 2), 0.02 * S(p), 0), spine=(0.01, 0.015 * S(p), 0.01 * S(p)), hips=(0, -0.02 * S(p), 0.015 * S(p)),
                    head=(0.02 * S(p * 2 + 1), 0.08 * S(p), 0), neck=(0.01, 0.03 * S(p), 0), thigh_L=(0.02 * S(p), 0, 0), thigh_R=(-0.02 * S(p), 0, 0),
                    shin_L=(-0.04, 0, 0), shin_R=(-0.04, 0, 0), upperarm_L=(0.15 + 0.02 * S(p * 2), 0, -0.1), forearm_L=(0.35 + 0.03 * S(p * 2), 0, 0),
                    upperarm_R=(0.15 + 0.02 * S(p * 2 + 1), 0, 0.1), forearm_R=(0.35 + 0.03 * S(p * 2 + 1), 0, 0), hand_R=(0.1, 0, 0),   # arms relaxed by the sides
                    loc=(0.012 * S(p), 0, 0.006 * S(p * 2) - 0.01))
    anim('idle', k)
    # walk and run: 8 keys per cycle; heel strike, contact, passing and push-off with the foot rolling through each
    def cycle(frames, amp, knee, lean, bob, armamp, armbend, sway, kick):
        k = {}
        for i in range(9):
            f = round(i * frames / 8); p = i / 8 * T; sL, cL = S(p), C(p)
            lift = lambda c: max(0.0, c)
            k[f] = pose(
                thigh_L=(sL * amp, 0, 0), thigh_R=(-sL * amp, 0, 0),
                shin_L=(-lift(cL) * knee - 0.06 - lift(-sL) * kick, 0, 0), shin_R=(-lift(-cL) * knee - 0.06 - lift(sL) * kick, 0, 0),
                foot_L=(-sL * amp * 0.45 + lift(cL) * 0.35 - lift(-sL) * 0.25, 0, 0), foot_R=(sL * amp * 0.45 + lift(-cL) * 0.35 - lift(sL) * 0.25, 0, 0),
                hips=(0, sL * 0.12, -sL * sway * 0.5), spine=(lean, -sL * 0.07, sL * sway * 0.3), chest=(0.03, -sL * 0.16, 0), neck=(-lean * 0.4, sL * 0.06, 0), head=(-lean * 0.3, sL * 0.05, 0),
                upperarm_L=(-sL * armamp, 0, 0.18), forearm_L=(armbend + lift(-sL) * 0.3, 0, 0), upperarm_R=(sL * armamp * 0.55 + 0.35, 0, -0.22), forearm_R=(armbend + 0.6, 0, 0),
                loc=(sL * sway * 0.04, 0, -bob + bob * abs(C(p)) * 1.0))
        return k
    anim('walk', cycle(24, 0.5, 0.95, 0.06, 0.035, 0.42, 0.3, 0.06, 0.1))
    anim('run', cycle(18, 0.85, 1.65, 0.3, 0.07, 0.95, 1.2, 0.04, 0.5))
    # light combo: anticipation, strike, overshoot, settle
    anim('slash1', {0: pose(), 2: pose(upperarm_R=(-1.5, 0.2, -0.7), forearm_R=(0.8, 0, 0), chest=(0, 0.3, 0), spine=(0, 0.1, 0)),
                    4: pose(upperarm_R=(-2.0, 0.3, -0.9), forearm_R=(0.55, 0, 0), chest=(-0.05, 0.5, 0), spine=(0, 0.18, 0), thigh_L=(0.15, 0, 0)),
                    7: pose(upperarm_R=(1.2, -0.3, 0.4), forearm_R=(0.15, 0, 0), hand_R=(-0.3, 0, 0), chest=(0.15, -0.5, 0), spine=(0.1, -0.2, 0), thigh_R=(-0.3, 0, 0), thigh_L=(0.45, 0, 0), shin_L=(-0.5, 0, 0), loc=(0, -0.05, -0.04)),
                    9: pose(upperarm_R=(1.35, -0.35, 0.5), forearm_R=(0.1, 0, 0), chest=(0.18, -0.58, 0), spine=(0.12, -0.24, 0), thigh_L=(0.45, 0, 0), shin_L=(-0.5, 0, 0), loc=(0, -0.06, -0.05)),
                    13: pose(upperarm_R=(0.9, -0.1, 0.1), forearm_R=(0.6, 0, 0), chest=(0.05, -0.2, 0), thigh_L=(0.2, 0, 0), shin_L=(-0.2, 0, 0)), 16: pose()})
    anim('slash2', {0: pose(upperarm_R=(1.2, -0.3, 0.4), forearm_R=(0.15, 0, 0), chest=(0.15, -0.5, 0)), 3: pose(upperarm_R=(0.6, 0, 0.9), forearm_R=(1.6, 0, 0), chest=(0, -0.65, 0), spine=(0, -0.15, 0)),
                    7: pose(upperarm_R=(0.8, 0, -1.3), forearm_R=(0.2, 0, 0), chest=(0.05, 0.55, 0), spine=(0.05, 0.2, 0), thigh_L=(0.4, 0, 0), shin_L=(-0.4, 0, 0), loc=(0.03, -0.04, -0.03)),
                    9: pose(upperarm_R=(0.85, 0, -1.45), forearm_R=(0.15, 0, 0), chest=(0.06, 0.62, 0), spine=(0.06, 0.24, 0), thigh_L=(0.4, 0, 0), shin_L=(-0.4, 0, 0)),
                    13: pose(upperarm_R=(0.7, 0, -0.6), forearm_R=(0.7, 0, 0), chest=(0, 0.2, 0)), 16: pose()})
    anim('slash3', {0: pose(), 3: pose(upperarm_R=(0.9, 0, -0.2), forearm_R=(0.5, 0, 0), spine=(0.35, 0, 0), thigh_L=(0.6, 0, 0), thigh_R=(0.6, 0, 0), shin_L=(-1.2, 0, 0), shin_R=(-1.2, 0, 0), loc=(0, 0, -0.18)),
                    6: pose(upperarm_R=(-1.8, 0, -0.3), forearm_R=(0.3, 0, 0), spine=(-0.05, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-0.9, 0, 0), loc=(0, 0, 0.12)),
                    8: pose(upperarm_R=(-2.7, 0, -0.3), forearm_R=(0.1, 0, 0), spine=(-0.18, 0, 0), thigh_L=(0.3, 0, 0), shin_L=(-0.6, 0, 0), loc=(0, 0, 0.24)),
                    11: pose(upperarm_R=(1.5, 0, -0.1), forearm_R=(0.1, 0, 0), spine=(0.45, 0, 0), thigh_L=(0.8, 0, 0), shin_L=(-1.0, 0, 0), thigh_R=(-0.3, 0, 0), loc=(0, -0.05, -0.12)),
                    16: pose(upperarm_R=(1.1, 0, -0.1), spine=(0.3, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-0.7, 0, 0), loc=(0, 0, -0.06)), 20: pose()})
    anim('heavy', {0: pose(), 4: pose(upperarm_R=(-1.8, 0, -0.2), upperarm_L=(-1.6, 0, 0.3), forearm_R=(0.6, 0, 0), forearm_L=(0.8, 0, 0), spine=(-0.1, 0, 0), thigh_R=(-0.1, 0, 0), loc=(0, 0.02, -0.02)),
                   7: pose(upperarm_R=(-2.8, 0, -0.2), upperarm_L=(-2.6, 0, 0.3), forearm_R=(0.3, 0, 0), forearm_L=(0.5, 0, 0), spine=(-0.25, 0, 0), chest=(-0.1, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-0.9, 0, 0), thigh_R=(-0.2, 0, 0), loc=(0, 0, -0.05)),
                   11: pose(upperarm_R=(1.4, 0, -0.1), upperarm_L=(1.3, 0, 0.1), forearm_R=(0.1, 0, 0), forearm_L=(0.2, 0, 0), spine=(0.6, 0, 0), thigh_L=(0.9, 0, 0), shin_L=(-1.0, 0, 0), thigh_R=(-0.5, 0, 0), loc=(0, -0.08, -0.22)),
                   13: pose(upperarm_R=(1.55, 0, -0.1), upperarm_L=(1.45, 0, 0.1), forearm_R=(0.05, 0, 0), spine=(0.7, 0, 0), thigh_L=(0.95, 0, 0), shin_L=(-1.05, 0, 0), thigh_R=(-0.55, 0, 0), loc=(0, -0.09, -0.25)),
                   22: pose(upperarm_R=(1.0, 0, -0.1), spine=(0.4, 0, 0), thigh_L=(0.7, 0, 0), shin_L=(-0.9, 0, 0), loc=(0, 0, -0.15)), 30: pose()})
    D = dict(spine=(0.75, 0, 0), upperarm_R=(-0.8, 0, -0.3), upperarm_L=(-0.9, 0, 0.3), forearm_R=(0.4, 0, 0), thigh_L=(1.1, 0, 0), shin_L=(-1.6, 0, 0), thigh_R=(-0.3, 0, 0), shin_R=(-1.0, 0, 0), loc=(0, 0, -0.28))
    anim('dash', {0: pose(**D), 5: pose(**dict(D, chest=(0.05, 0.05, 0))), 10: pose(**D)})
    anim('blast', {0: pose(), 4: pose(upperarm_R=(0.2, 0, 0.4), upperarm_L=(0.2, 0, -0.4), forearm_R=(1.5, 0, 0), forearm_L=(1.5, 0, 0), chest=(0, 0.4, 0)),
                   7: pose(upperarm_R=(0.2, 0, 0.6), upperarm_L=(0.2, 0, -0.6), forearm_R=(1.9, 0, 0), forearm_L=(1.9, 0, 0), chest=(0, 0.6, 0), spine=(-0.1, 0.2, 0), thigh_L=(0.3, 0, 0), shin_L=(-0.5, 0, 0)),
                   11: pose(upperarm_R=(1.45, 0, 0.35), upperarm_L=(1.45, 0, -0.35), forearm_R=(0.1, 0, 0), forearm_L=(0.1, 0, 0), hand_R=(-0.9, 0, 0), hand_L=(-0.9, 0, 0), chest=(0.1, -0.15, 0), spine=(0.15, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-0.6, 0, 0), thigh_R=(-0.35, 0, 0),
                            **{f'{n}{j}.{s}': (0.0, 0, 0) for n, *_ in FINGERS for j in (1, 2) for s in 'LR'}),
                   22: pose(upperarm_R=(1.4, 0, 0.35), upperarm_L=(1.4, 0, -0.35), forearm_R=(0.1, 0, 0), forearm_L=(0.1, 0, 0), hand_R=(-0.9, 0, 0), hand_L=(-0.9, 0, 0)), 30: pose()})
    anim('hit', {0: pose(), 3: pose(spine=(-0.35, 0, 0), chest=(-0.2, 0.15, 0), head=(-0.3, 0, 0), upperarm_L=(-0.5, 0, 0.6), loc=(0, 0.04, -0.02)), 6: pose(spine=(-0.25, 0, 0), chest=(-0.1, 0.1, 0), head=(-0.15, 0, 0)), 12: pose()})
    anim('hitBack', {0: pose(), 3: pose(spine=(0.45, 0, 0), chest=(0.2, -0.1, 0), head=(0.35, 0, 0), upperarm_L=(0.6, 0, 0.5), upperarm_R=(1.0, 0, -0.4), loc=(0, -0.05, -0.03)), 6: pose(spine=(0.3, 0, 0), head=(0.15, 0, 0)), 12: pose()})
    anim('death', {0: pose(), 5: pose(spine=(-0.3, 0, 0), head=(-0.3, 0, 0), loc=(0, 0.03, -0.05)),
                   10: pose(spine=(-0.4, 0, 0), head=(-0.4, 0, 0), thigh_L=(0.5, 0, 0), shin_L=(-1.4, 0, 0), thigh_R=(0.4, 0, 0), shin_R=(-1.2, 0, 0), upperarm_L=(-0.6, 0, 0.7), loc=(0, 0, -0.35)),
                   20: pose(hips=(-1.45, 0, 0), thigh_L=(0.2, 0, 0), shin_L=(-0.3, 0, 0), upperarm_L=(-0.3, 0, 1.2), upperarm_R=(-0.3, 0, -1.0), loc=(0, 0.15, -0.72)),
                   24: pose(hips=(-1.5, 0, 0), thigh_L=(0.15, 0, 0), shin_L=(-0.25, 0, 0), upperarm_L=(-0.25, 0, 1.25), upperarm_R=(-0.25, 0, -1.05), head=(0.2, 0.3, 0), loc=(0, 0.16, -0.75))})
    AW = dict(upperarm_R=(0.3, 0, -1.2), upperarm_L=(0.3, 0, 1.2), forearm_R=(0.8, 0, 0), forearm_L=(0.8, 0, 0), spine=(-0.2, 0, 0), head=(-0.35, 0, 0), thigh_L=(0.2, 0, 0.25), thigh_R=(0.2, 0, -0.25), shin_L=(-0.4, 0, 0), shin_R=(-0.4, 0, 0), loc=(0, 0, -0.08))
    anim('awaken', {0: pose(), 6: pose(spine=(0.3, 0, 0), head=(0.3, 0, 0), upperarm_R=(0.6, 0, 0.3), upperarm_L=(0.6, 0, -0.3), forearm_R=(1.6, 0, 0), forearm_L=(1.6, 0, 0), thigh_L=(0.3, 0, 0), thigh_R=(0.3, 0, 0), shin_L=(-0.6, 0, 0), shin_R=(-0.6, 0, 0), loc=(0, 0, -0.15)),
                    12: pose(**AW), 26: pose(**AW), 36: pose()})
    # new moves: jump (crouch, launch, tuck, land), forward roll (the game moves the hero, so no forward root motion), skid stop
    anim('jump', {0: pose(), 4: pose(spine=(0.35, 0, 0), thigh_L=(0.7, 0, 0), thigh_R=(0.7, 0, 0), shin_L=(-1.3, 0, 0), shin_R=(-1.3, 0, 0), upperarm_L=(-0.6, 0, 0.3), upperarm_R=(-0.3, 0, -0.3), loc=(0, 0, -0.25)),
                  8: pose(spine=(-0.1, 0, 0), thigh_L=(-0.1, 0, 0), thigh_R=(0.2, 0, 0), shin_L=(-0.1, 0, 0), shin_R=(-0.3, 0, 0), upperarm_L=(1.8, 0, 0.3), upperarm_R=(1.2, 0, -0.3), foot_L=(-0.5, 0, 0), foot_R=(-0.4, 0, 0)),
                  14: pose(spine=(0.25, 0, 0), thigh_L=(1.3, 0, 0), thigh_R=(1.0, 0, 0), shin_L=(-1.9, 0, 0), shin_R=(-1.7, 0, 0), upperarm_L=(0.6, 0, 0.6), upperarm_R=(0.8, 0, -0.5)),
                  20: pose(spine=(0.1, 0, 0), thigh_L=(0.5, 0, 0), thigh_R=(0.3, 0, 0), shin_L=(-0.6, 0, 0), shin_R=(-0.5, 0, 0), upperarm_L=(0.4, 0, 0.7), foot_L=(0.3, 0, 0), foot_R=(0.3, 0, 0)),
                  24: pose(spine=(0.4, 0, 0), thigh_L=(0.8, 0, 0), thigh_R=(0.8, 0, 0), shin_L=(-1.4, 0, 0), shin_R=(-1.4, 0, 0), loc=(0, 0, -0.28)), 32: pose()})
    TUCK = dict(spine=(0.9, 0, 0), chest=(0.4, 0, 0), neck=(0.4, 0, 0), head=(0.4, 0, 0), thigh_L=(1.8, 0, 0), thigh_R=(1.8, 0, 0), shin_L=(-2.3, 0, 0), shin_R=(-2.3, 0, 0), upperarm_L=(1.0, 0, 0.4), upperarm_R=(1.0, 0, -0.4), forearm_L=(1.4, 0, 0), forearm_R=(1.4, 0, 0))
    anim('roll', {0: pose(spine=(0.4, 0, 0), thigh_L=(0.6, 0, 0), shin_L=(-0.9, 0, 0), loc=(0, 0, -0.15)),
                  4: pose(**dict(TUCK, hips=(1.2, 0, 0), loc=(0, 0, -0.55))), 8: pose(**dict(TUCK, hips=(2.6, 0, 0), loc=(0, 0, -0.6))),
                  12: pose(**dict(TUCK, hips=(4.4, 0, 0), loc=(0, 0, -0.55))), 16: pose(**dict(TUCK, hips=(6.0, 0, 0), loc=(0, 0, -0.35))),
                  20: pose(spine=(0.3, 0, 0), thigh_L=(0.7, 0, 0), thigh_R=(0.4, 0, 0), shin_L=(-1.1, 0, 0), shin_R=(-0.9, 0, 0), hips=(6.28, 0, 0), loc=(0, 0, -0.15)),
                  24: pose(hips=(6.28, 0, 0), loc=(0, 0, 0))})
    anim('skid', {0: pose(), 3: pose(spine=(-0.35, 0, 0), thigh_L=(-0.7, 0, 0), shin_L=(-0.1, 0, 0), thigh_R=(0.5, 0, 0), shin_R=(-1.1, 0, 0), foot_L=(0.5, 0, 0), upperarm_L=(0.8, 0, 0.9), upperarm_R=(0.6, 0, -0.9), loc=(0, 0.06, -0.18)),
                  9: pose(spine=(-0.25, 0, 0), thigh_L=(-0.6, 0, 0), thigh_R=(0.45, 0, 0), shin_R=(-1.0, 0, 0), foot_L=(0.4, 0, 0), upperarm_L=(0.6, 0, 0.7), upperarm_R=(0.5, 0, -0.7), loc=(0, 0.05, -0.15)),
                  16: pose(spine=(0.05, 0, 0), thigh_L=(-0.15, 0, 0), thigh_R=(0.15, 0, 0), loc=(0, 0, -0.04)), 20: pose()})
    rig.animation_data.action = bpy.data.actions['idle']
    for pb in PB: pb.rotation_euler = (0, 0, 0); pb.location = (0, 0, 0)
