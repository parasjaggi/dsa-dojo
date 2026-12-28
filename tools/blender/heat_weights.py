# Bone-heat skin weights for a humanoid monster (see tools/monster_weights.mjs, which dumps its input and applies its
# output). The rest-pose mesh and skeleton come in as JSON (glTF axes, Y up); Blender's automatic weights spread each
# bone's influence through the body from the bone outward, so the wide chest stays on the chest and an arm starts at
# its shoulder joint. Writes, per vertex in the same order, the bones that move it and how much.
#
#   blender python heat_weights.py -- rest.json heat.json
import bpy, sys, json
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; SRC, OUT = a[0], a[1]
D = json.load(open(SRC))
bpy.ops.wm.read_factory_settings(use_empty=True); scn = bpy.context.scene
Z = lambda p: Vector((p[0], -p[2], p[1]))   # glTF (Y up) -> Blender (Z up)
P = D['pos']; verts = [Z(P[i:i + 3]) for i in range(0, len(P), 3)]; T = D['tris']
me = bpy.data.meshes.new('body'); me.from_pydata(verts, [], [T[i:i + 3] for i in range(0, len(T), 3)]); me.update()
ob = bpy.data.objects.new('body', me); scn.collection.objects.link(ob)
zs = [v.z for v in verts]; H = max(zs) - min(zs)
J = D['joints']; heads = [Z(j['head']) for j in J]; names = [j['name'] for j in J]; ix = {n: i for i, n in enumerate(names)}
# each bone points at the child that continues its chain; the end bones get a length of their own
CHAIN = {'hips': 'spine', 'spine': 'chest', 'chest': 'neck', 'neck': 'head'}
for s in 'LR': CHAIN.update({f'upperarm.{s}': f'forearm.{s}', f'forearm.{s}': f'hand.{s}', f'thigh.{s}': f'shin.{s}', f'shin.{s}': f'foot.{s}'})
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig')); scn.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT'); eb = arm.data.edit_bones
for i, n in enumerate(names):
    b = eb.new(n); b.head = heads[i]
    if n in CHAIN and CHAIN[n] in ix: b.tail = heads[ix[CHAIN[n]]]
    elif n.startswith('hand'):
        fa = heads[ix['forearm.' + n[-1]]]; b.tail = heads[i] + (heads[i] - fa) * 0.55
    elif n == 'head': b.tail = heads[i] + Vector((0, 0, max(0.08 * H, (max(zs) - heads[i].z) * 0.8)))
    elif n.startswith('foot'): b.tail = Vector((heads[i].x, heads[i].y - 0.1 * H, min(zs) + 0.01 * H))
    else: b.tail = heads[i] + Vector((0, 0, 0.05 * H))
    if (b.tail - b.head).length < 1e-3: b.tail = b.head + Vector((0, 0, 0.05 * H))
for i, n in enumerate(names):
    if J[i]['parent'] >= 0: eb[n].parent = eb[names[J[i]['parent']]]
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
gi = {g.index: g.name for g in ob.vertex_groups}
W = [[[ix[gi[g.group]], round(g.weight, 4)] for g in v.groups if g.weight > 1e-3 and gi[g.group] in ix] for v in me.vertices]
print('HEAT vertices', len(W), 'with no weight', sum(1 for w in W if not w), flush=True)
json.dump({'bones': names, 'w': W}, open(OUT, 'w'))
