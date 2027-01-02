# The hooded spectral hero: "Spectral Sentinel" by Rignu (Sketchfab, CC BY 4.0, see CREDITS.md) fitted to the game
# hero's own skeleton, so every animation, the sword draw and the spring bones keep working.
#   1. joins the model's parts, takes off the liquid puddle round its feet and cuts it to about 18k triangles
#   2. scales it to the hero's height, feet on the ground, facing the same way
#   3. turns a copy of the hero's skeleton to the model's arm pose, gives the model bone-heat skin weights there,
#      then bends the model back into the hero's own rest pose, so the weights match the game's skeleton
#   4. exports the model with the skeleton (tools/anime_hero_merge.mjs --body grafts it onto the game's hero file)
# Usage: python sentinel_hero.py -- sentinel/scene.gltf hero-decoded.glb out.glb out_dir [triangles]
import bpy, bmesh, sys, os, math
from mathutils import Vector, Matrix
A = sys.argv[sys.argv.index('--') + 1:]
SRC, HERO, OUT, OD = A[:4]; TRIS = int(A[4]) if len(A) > 4 else 18000
# a source already simplified with its UV seams kept (tools/sentinel_simplify.mjs) keeps its own textures: no cut, no bake
SIMPLE = SRC.endswith('.glb')
OWN_CLAWS = os.environ.get('SENTINEL_OWN_CLAWS', '1') == '1'   # keep the model's own blue claws, held rigid by the hands
os.makedirs(OD, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True); scn = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=HERO)
rig = bpy.data.objects['Rig']
for o in [o for o in bpy.data.objects if o.type == 'MESH']: bpy.data.objects.remove(o)   # only the skeleton is kept
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=SRC)
parts = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join()
body = bpy.context.active_object; body.name = 'Sentinel'
body.parent = None
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in [o for o in bpy.data.objects if o not in before and o is not body]: bpy.data.objects.remove(o)
me = body.data
print('source triangles', sum(len(p.vertices) - 2 for p in me.polygons))

# ---- 1. the puddle: loose pieces lying flat on the ground, and ground-level faces away from the feet ----
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
zs = [v.co.z for v in bm.verts]; z0, z1 = min(zs), max(zs); H = z1 - z0
feet = [v.co for v in bm.verts if v.co.z < z0 + 0.06 * H]
kill = set()
seen = set()
for f in bm.faces:   # loose parts
    if f.index in seen: continue
    comp, stack = [], [f]; seen.add(f.index)
    while stack:
        g = stack.pop(); comp.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen: seen.add(h.index); stack.append(h)
    top = max(v.co.z for g in comp for v in g.verts)
    if top < z0 + 0.03 * H: kill.update(comp)
legs = [v.co for v in bm.verts if z0 + 0.08 * H < v.co.z < z0 + 0.12 * H]
lx = sorted(c.x for c in legs); mid = lx[len(lx) // 2]
cL = Vector((sum(c.x for c in legs if c.x > mid) / max(1, sum(1 for c in legs if c.x > mid)), sum(c.y for c in legs if c.x > mid) / max(1, sum(1 for c in legs if c.x > mid)), 0))
cR = Vector((sum(c.x for c in legs if c.x <= mid) / max(1, sum(1 for c in legs if c.x <= mid)), sum(c.y for c in legs if c.x <= mid) / max(1, sum(1 for c in legs if c.x <= mid)), 0))
for f in bm.faces:
    c = f.calc_center_median()
    if c.z < z0 + 0.035 * H and min((Vector((c.x, c.y, 0)) - cL).length, (Vector((c.x, c.y, 0)) - cR).length) > 0.09 * H: kill.add(f)
bmesh.ops.delete(bm, geom=list(kill), context='FACES'); bm.to_mesh(me); bm.free()
print('puddle faces taken off', len(kill))

# ---- cut to the triangle budget (a full-detail copy is kept to bake fresh maps from) ----
hi = None if SIMPLE else body.copy()
if hi: hi.data = me.copy(); hi.name = 'Detail'; scn.collection.objects.link(hi)
# the scan is a loose soup of pieces: they are welded where they touch before it is cut down
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0008 * (z1 - z0)); bm.to_mesh(me); bm.free()
bpy.context.view_layer.objects.active = body
tris = sum(len(p.vertices) - 2 for p in me.polygons)
if not SIMPLE:
    m = body.modifiers.new('dec', 'DECIMATE'); m.ratio = TRIS / tris; m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='dec')
print('triangles now', sum(len(p.vertices) - 2 for p in me.polygons))
if not SIMPLE: bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
for p_ in me.polygons: p_.use_smooth = True
if os.environ.get('SENTINEL_DEBUG'):
    bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); bpy.context.view_layer.objects.active = body
    bpy.ops.export_scene.gltf(filepath=os.path.join(OD, 'debug_cut.glb'), export_format='GLB', use_selection=True)

# ---- 2. height, ground and facing (the model faces -Y, like the hero) ----
zs = [v.co.z for v in me.vertices]; z0, z1 = min(zs), max(zs)
TARGET = 1.86   # the hero's height to the top of the hair, now to the top of the hood
s = TARGET / (z1 - z0)
cx = sum(v.co.x for v in me.vertices) / len(me.vertices)
torso = [v.co for v in me.vertices if abs(v.co.x - cx) < 0.12 * (z1 - z0) and z0 + 0.55 * (z1 - z0) < v.co.z < z0 + 0.7 * (z1 - z0)]
cy = (min(c.y for c in torso) + max(c.y for c in torso)) / 2
for mm_ in ([me] if SIMPLE else [me, hi.data]):
    for v in mm_.vertices: v.co = Vector(((v.co.x - cx) * s, (v.co.y - cy) * s - 0.005, (v.co.z - z0) * s))
    mm_.update()



# ---- 3. arm pose: where the model's hands hang, against where the hero's skeleton puts them ----
B = {b.name: (rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local) for b in rig.data.bones}
def hand_at(side):
    hx = B['hand.' + side][0]
    pts = [v.co for v in me.vertices if (v.co.x > 0.25 if side == 'L' else v.co.x < -0.25) and 0.78 < v.co.z < 1.05 and v.co.y < 0.05]
    pts = sorted(pts, key=lambda c: -abs(c.x))[:max(1, len(pts) // 3)]   # the outermost third: the hand, not the cape
    return sum(pts, Vector()) / len(pts), len(pts), hx
rot = {}
for side in 'LR':
    hp, n, hx = hand_at(side); sh = B['upperarm.' + side][0]
    a = (B['hand.' + side][0] - sh).normalized(); b = (hp - sh).normalized()
    rot[side] = a.rotation_difference(b)
    print(side, 'hand at', tuple(round(x, 3) for x in hp), 'from', n, 'points; skeleton hand', tuple(round(x, 3) for x in hx), 'turn', round(math.degrees(rot[side].angle), 1), 'deg')

# a copy of the skeleton turned to the model's pose, made its rest pose, then the model is weighted to it
rig2 = rig.copy(); rig2.data = rig.data.copy(); rig2.name = 'Fit'; scn.collection.objects.link(rig2); rig2.animation_data_clear()
KEEP_OUT = ('sheath', 'sword', 'coat', 'tunic', 'sash', 'scarf', 'mantle', 'hair', 'ribbon')
for b in rig2.data.bones: b.use_deform = not any(k in b.name for k in KEEP_OUT)
bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = rig2; rig2.select_set(True)
bpy.ops.object.mode_set(mode='POSE')
for pb in rig2.pose.bones: pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
for side in 'LR':
    pb = rig2.pose.bones['upperarm.' + side]; R = (rig2.matrix_world @ pb.bone.matrix_local).to_quaternion()
    pb.rotation_quaternion = R.inverted() @ rot[side] @ R   # the world turn, in the bone's own frame
bpy.context.view_layer.update(); bpy.ops.pose.armature_apply(selected=False); bpy.ops.object.mode_set(mode='OBJECT')
# skin weights by distance to each bone, gated by body region (bone heat finds no solution on this scan even through a
# closed voxel copy): limbs take only their own side, the legs only below the hips, the arms only out from the ribs;
# the cloak behind the body and round the legs follows the spine, hips and the coat's spring chains, so it swings
import numpy as np
rig2.data.pose_position = 'REST'; bpy.context.view_layer.update()
BW = {bn.name: (np.array(rig2.matrix_world @ bn.head_local), np.array(rig2.matrix_world @ bn.tail_local)) for bn in rig2.data.bones}
V = np.array([v.co[:] for v in me.vertices])
def seg_d(P, a, b):
    ab = b - a; t = np.clip(((P - a) @ ab) / max(1e-9, ab @ ab), 0, 1); return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)
x, y, z = V[:, 0], V[:, 1], V[:, 2]
hipz = BW['hips'][0][2]; shz = BW['upperarm.L'][0][2]
d_hand = np.minimum(seg_d(V, *BW['hand.L']), seg_d(V, *BW['hand.R']))
# the long blue claws reach past each hand along the forearm's line: they stay with the hand, never with the cloak
def reach(side):
    a, b = BW['forearm.' + side]; d = (b - a) / np.linalg.norm(b - a); return seg_d(V, b, b + d * 0.32)
claw = np.minimum(reach('L'), reach('R')) < 0.085
d_hand = np.where(claw, 0.0, d_hand)
cloak = ((y > 0.12 + 0.05 * (z > 1.3)) | ((np.abs(x) > 0.27) & (z < 0.8))) & (d_hand > 0.11)   # behind the body, or hanging out past the legs, but not the hands
body_core = ~cloak
# a more powerful build: thighs, calves and upper arms are pushed out from their bones (muscle), the ends of each
# segment less than its middle so the knees, hips and elbows keep their shape
if os.environ.get('SENTINEL_BULK', '1') == '1':
    GROW = {'thigh': 1.14, 'shin': 1.06, 'upperarm': 1.08, 'forearm': 1.05}   # calves stay: the liquid inside them would show through
    Vn = V.copy(); dmin = np.full(len(V), 9.0)
    for n, k_ in [(n, GROW[n.split('.')[0]]) for n in BW if n.split('.')[0] in GROW]:
        a, b = BW[n]; ab = b - a; t = np.clip(((V - a) @ ab) / (ab @ ab), 0, 1); c = a + t[:, None] * ab; d_ = np.linalg.norm(V - c, axis=1)
        sel = (d_ < dmin) & (d_ < 0.16) & ~cloak & ~claw
        f_ = 1 + (k_ - 1) * np.sin(np.pi * t) ** 0.7
        Vn[sel] = c[sel] + (V[sel] - c[sel]) * f_[sel, None]; dmin = np.where(sel, d_, dmin)
    near_other = np.zeros(len(V), bool)   # the torso is not inflated: only where a limb's bone is the closest
    for n in ('hips', 'spine', 'chest'): near_other |= seg_d(V, *BW[n]) < dmin - 0.01
    Vn[near_other] = V[near_other]
    for i in np.where(np.any(Vn != V, axis=1))[0]: me.vertices[i].co = Vector(Vn[i])
    print('limb skin pushed out', int(np.any(Vn != V, axis=1).sum())); V = Vn; x, y, z = V[:, 0], V[:, 1], V[:, 2]
d_arm = np.minimum(seg_d(V, *BW['forearm.L']), seg_d(V, *BW['forearm.R'])); d_arm = np.minimum(d_arm, np.minimum(seg_d(V, *BW['hand.L']), seg_d(V, *BW['hand.R'])))
d_leg = np.minimum(seg_d(V, *BW['thigh.L']), seg_d(V, *BW['thigh.R']))
d_limb = np.minimum.reduce([seg_d(V, *BW[n]) for n in ('upperarm.L', 'upperarm.R', 'forearm.L', 'forearm.R')])
armzone = (((np.abs(x) > 0.215) & (z > 0.7)) | ((d_limb < 0.075) & (z > 0.9) & (np.abs(x) > 0.18))) & body_core   # out past the thighs: the arms, hands and claws
G = {}
# which leg a vertex belongs to: by its side, but below the crotch by whichever leg's bones are nearer, so the inner
# ankles and calves that touch near the middle line go with their own leg (not left on the hips to stretch)
_dl = np.minimum.reduce([seg_d(V, *BW[n]) for n in ('thigh.L', 'shin.L', 'foot.L')]); _dr = np.minimum.reduce([seg_d(V, *BW[n]) for n in ('thigh.R', 'shin.R', 'foot.R')])
_low = z < hipz - 0.08
for side, sg in (('L', 1), ('R', -1)):
    own = np.where(_low, (_dl < _dr) if sg > 0 else (_dr <= _dl), sg * x > 0.02)
    G['thigh.' + side] = own & (z < hipz + 0.04) & body_core & ~armzone
    G['shin.' + side] = own & (z < hipz - 0.25) & body_core & ~armzone
    G['foot.' + side] = own & (z < 0.16) & body_core
    arm = ((sg * x > 0.02) & armzone) | ((sg * x > 0.02) & claw)
    G['upperarm.' + side] = arm & (z > 1.05) & ~claw; G['forearm.' + side] = arm & ~claw; G['hand.' + side] = arm & (z < 1.08)
G['chest'] = np.ones(len(V), bool)
for n in ('hips', 'spine'): G[n] = ~armzone
G['neck'] = z > 1.45; G['head'] = z > 1.55
coat = [n for n in BW if n.startswith(('coatb', 'tunicb'))]   # the back tails and the centre back panel: the cape blends across all three, so it never tears down the middle
for n in coat: G[n] = cloak & (z < hipz + 0.02)
names = list(G); D = np.stack([seg_d(V, *BW[n]) for n in names], 1)
mask = np.stack([G[n] for n in names], 1)
SIG = {n: (0.05 if n.startswith(('hand', 'forearm', 'foot')) else 0.11 if n.startswith(('coat', 'tunic')) else 0.08) for n in names}
W = np.exp(-(D / np.array([SIG[n] for n in names])) ** 2) * mask + 1e-12 * mask
# each vertex keeps its four strongest bones
idx = np.argsort(-W, 1)[:, :4]; top = np.take_along_axis(W, idx, 1); top = top / np.maximum(1e-12, top.sum(1, keepdims=True))
# the cloak takes most of its motion from the coat's spring chains (the game ties those into one sheet of cloth, so it
# trails and billows as one piece) and keeps a share on the hips so it never tears from the waist
_chain = np.array([n.startswith(('coat', 'tunic')) for n in names]); _hi = names.index('hips'); CLOTH = float(os.environ.get('SENTINEL_CLOTH_SHARE', '0.85'))
for i in np.where(cloak)[0]:
    cw = sum(top[i, k] for k in range(4) if _chain[idx[i, k]])
    if cw <= 0: continue
    for k in range(4):
        if _chain[idx[i, k]]: top[i, k] *= CLOTH
    if _hi in idx[i]: top[i, list(idx[i]).index(_hi)] += cw * (1 - CLOTH)
    else: k_ = int(np.argmin(top[i])); idx[i, k_] = _hi; top[i, k_] = cw * (1 - CLOTH)
    top[i] /= top[i].sum()
for vg in list(body.vertex_groups): body.vertex_groups.remove(vg)
VG = {n: body.vertex_groups.new(name=n) for n in names}
for i in range(len(V)):
    for k in range(4):
        if top[i, k] > 0.01: VG[names[idx[i, k]]].add([i], float(top[i, k]), 'REPLACE')
# the skin the hands and claws rested on was never painted (it was hidden under them): it is marked here and later
# takes the colour of the painted skin next to it
from mathutils.kdtree import KDTree as _KD
_hv = np.where((G['hand.L'] | G['hand.R'] | claw))[0]; _kd = _KD(len(_hv)); [_kd.insert(Vector(V[i]), k) for k, i in enumerate(_hv)]; _kd.balance()
_leg = np.where((G['thigh.L'] | G['thigh.R'] | G['hips']) & ~(G['hand.L'] | G['hand.R'] | claw))[0]
_occ = [int(i) for i in _leg if _kd.find(Vector(V[i]))[2] < float(os.environ.get('SENTINEL_OCC', '0.09'))]
_lv = np.where(G['thigh.L'] | G['thigh.R'])[0]; _kdl = _KD(len(_lv)); [_kdl.insert(Vector(V[i]), k) for k, i in enumerate(_lv)]; _kdl.balance()
_arm = np.where((G['forearm.L'] | G['forearm.R'] | G['hand.L'] | G['hand.R']) & ~claw)[0]   # and the inside of the arms that lay on the hips
_occ += [int(i) for i in _arm if _kdl.find(Vector(V[i]))[2] < 0.05]
for sd, od in (('L', 'R'), ('R', 'L')):   # the inner calves, where the lower legs touched, take the colour round them
    _mine = np.where((G['shin.' + sd] | G['foot.' + sd]) & (z < hipz - 0.3) & (z > 0.08))[0]
    _dop = np.minimum(seg_d(V[_mine], *BW['shin.' + od]), seg_d(V[_mine], *BW['foot.' + od])); _dme = np.minimum(seg_d(V[_mine], *BW['shin.' + sd]), seg_d(V[_mine], *BW['foot.' + sd]))
    _occ += [int(i) for i in _mine[_dop < _dme + 0.04]]
body.vertex_groups.new(name='_occl').add(_occ, 1.0, 'REPLACE'); print('hidden skin vertices', len(_occ))
# the liquid cloak reads as a shapeless mass once it moves, so by default it comes off and the body underneath (a
# fitted suit with its hood) moves limb by limb; SENTINEL_CLOAK=1 keeps it
if not os.environ.get('SENTINEL_CLOAK'):
    # and anything that hangs off the body further than its own limb's thickness: strips of cloak on the arms and back
    R_ = {'hips': 0.26, 'spine': 0.26, 'chest': 0.28, 'neck': 0.2, 'head': 0.26, 'upperarm': 0.12, 'forearm': 0.09, 'hand': 0.15, 'thigh': 0.17, 'shin': 0.14, 'foot': 0.16}
    near = np.zeros(len(V), bool)
    for n in BW:
        r_ = R_.get(n.split('.')[0]);
        if r_: near |= seg_d(V, *BW[n]) < r_
    gone = ((cloak & (z < 1.45)) | (~near & (z > 0.95))) & ~claw   # legs keep their whole surface, hands their claws
    if os.environ.get('SENTINEL_CAPE', '1') == '1':   # the cloak's back panel stays as a cape on the coat's spring chains, so it swings
        cape = cloak & (y > 0.02) & (np.abs(x) < 0.42) & (z > float(os.environ.get('SENTINEL_CAPE_LOW', '0.35'))) & (z < 1.5) & (d_hand > 0.15)   # his own liquid cloak, behind him and hanging behind his arms, clear of the hands
        gone &= ~cape; print('cape vertices kept', int(cape.sum()))
        body.vertex_groups.new(name='_cape').add([int(i) for i in np.where(cape & ~gone)[0]], 1.0, 'REPLACE')
    print('off the body', int((~near).sum()))
    # a mark that survives the delete (vertex groups move with their vertices; the arrays are rebuilt from the mesh)
    V0 = V.copy()
    mk = body.vertex_groups.new(name='_gone'); mk.add([int(i) for i in np.nonzero(gone)[0]], 1.0, 'REPLACE')
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = body; body.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='DESELECT'); body.vertex_groups.active_index = mk.index
    bpy.ops.object.vertex_group_select(); bpy.ops.mesh.delete(type='VERT')
    # then pieces the cut leaves floating
    bpy.ops.mesh.select_all(action='DESELECT'); bm = bmesh.from_edit_mesh(me); bm.verts.index_update(); bm.faces.index_update()
    seen = set()
    for f in bm.faces:
        if f.index in seen: continue
        comp, stack = [], [f]; seen.add(f.index)
        while stack:
            g = stack.pop(); comp.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen: seen.add(h.index); stack.append(h)
        cen_ = sum((g.calc_center_median() for g in comp), Vector()) / len(comp)
        by_hand = min((cen_ - Vector(BW['hand.' + sd][1])).length for sd in 'LR') < 0.07   # only pieces on the hand itself, not drips beside it
        if len(comp) < 300 and not (OWN_CLAWS and by_hand):   # loose crumbs go; the scan's own claws by the hands stay
            for g in comp: g.select = True
    bmesh.update_edit_mesh(me); bpy.ops.mesh.delete(type='FACE'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.delete_loose()
    bpy.ops.object.mode_set(mode='OBJECT'); body.vertex_groups.remove(body.vertex_groups['_gone'])
    # rebuild the per-vertex arrays the next steps use, from the weights that moved with the vertices
    V = np.array([v.co[:] for v in me.vertices]); x, y, z = V[:, 0], V[:, 1], V[:, 2]
    gi = {g.index: g.name for g in body.vertex_groups}; ni = {n: k for k, n in enumerate(names)}
    idx = np.zeros((len(V), 4), int); top = np.zeros((len(V), 4))
    for v in me.vertices:
        gs = sorted(((g.weight, ni[gi[g.group]]) for g in v.groups if gi[g.group] in ni), reverse=True)[:4]
        for k, (w, j) in enumerate(gs): idx[v.index, k] = j; top[v.index, k] = w
    print('cloak taken off, vertices left', len(V))
# the full-detail copy loses the same cloak, so nothing of it is baked onto the body underneath
if hi and not os.environ.get('SENTINEL_CLOAK'):
    from mathutils.kdtree import KDTree
    kd = KDTree(len(V0)); [kd.insert(Vector(c), i) for i, c in enumerate(V0)]; kd.balance()
    hb_ = bmesh.new(); hb_.from_mesh(hi.data)
    bmesh.ops.delete(hb_, geom=[v for v in hb_.verts if gone[kd.find(v.co)[1]]], context='VERTS'); hb_.to_mesh(hi.data); hb_.free()
if SIMPLE:   # the scan's own material and maps, whole
    m_ = me.materials[0]; m_.name = 'cc.sentinel'; nt = m_.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    linked = lambda n, sock: any(l.to_socket.name == sock for o in n.outputs for l in o.links)
    col = next(n.image for n in nt.nodes if n.type == 'TEX_IMAGE' and linked(n, 'Base Color'))
    for n in [n for n in nt.nodes if n.type == 'TEX_IMAGE' and not linked(n, 'Base Color') and not any(l.to_node.type == 'NORMAL_MAP' for o in n.outputs for l in o.links)]: nt.nodes.remove(n)   # a matte suit: no metal/roughness map
    bsdf.inputs['Metallic'].default_value = 0.0
    col.filepath_raw = os.path.join(OD, 'sentinel_albedo.png'); col.file_format = 'PNG'
else:
    # ---- fresh UVs and maps: cutting the scan down tears its many small texture islands, so the cut-down (welded) body
    # gets its own unwrap, and its colour and surface detail are baked from the full-detail copy ----
    SIZE = 2048
    bpy.ops.object.select_all(action='DESELECT'); bpy.context.view_layer.objects.active = body; body.select_set(True)
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='UVMap')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003, area_weight=0.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    print('uv islands (approx. loops / faces)', len(me.loops), len(me.polygons))
    def bake(kind, img_name, colorspace):
        img = bpy.data.images.new(img_name, SIZE, SIZE, alpha=False); img.colorspace_settings.name = colorspace
        bm_ = bpy.data.materials.new('bake_' + kind); bm_.use_nodes = True; nt = bm_.node_tree
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img; nt.nodes.active = tex
        me.materials.clear(); me.materials.append(bm_)
        scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 4
        scn.render.bake.use_selected_to_active = True; scn.render.bake.cage_extrusion = 0.015; scn.render.bake.max_ray_distance = 0.04; scn.render.bake.margin = 8
        if kind == 'DIFFUSE': scn.render.bake.use_pass_direct = False; scn.render.bake.use_pass_indirect = False; scn.render.bake.use_pass_color = True
        bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = body
        bpy.ops.object.bake(type=kind)
        path = os.path.join(OD, img_name + '.png'); img.filepath_raw = path; img.file_format = 'PNG'; img.save(); print('baked', kind, path); return img
    col = bake('DIFFUSE', 'sentinel_albedo', 'sRGB')
    nrm = bake('NORMAL', 'sentinel_normal', 'Non-Color')
    m_ = bpy.data.materials.new('cc.sentinel'); m_.use_nodes = True; nt = m_.node_tree; bsdf = nt.nodes['Principled BSDF']
    tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = col; nt.links.new(tc.outputs[0], bsdf.inputs['Base Color'])
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nrm
    nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tn.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], bsdf.inputs['Normal'])
bsdf.inputs['Roughness'].default_value = 0.35; bsdf.inputs['Metallic'].default_value = 0.0   # glossy, like the artist's render
# the godly look: the suit's dark lines and the claws burn bright blue (an emission map from the colour map's dark
# parts), and its blue parts glow softly, so the game's bloom gives him a blue aura
W_, H_ = col.size; px4 = np.array(col.pixels[:], dtype=np.float32).reshape(H_, W_, 4)
# a cool tint written into the colour map itself (a shader tint does not survive export): white and ice-blue even
# in the warm evening sun
px4[:, :, :3] *= np.array([0.72, 0.82, 0.95], np.float32)   # deeper, so the game's sun doesn't wash him white; col.pixels[:] = px4.ravel(); col.save()
px = px4[:, :, :3]
lum = px @ np.array([0.299, 0.587, 0.114]); blue = np.clip((px[:, :, 2] - np.maximum(px[:, :, 0], px[:, :, 1])) * 3.0, 0, 1)
painted = px.sum(2) > 0.02   # not the empty space between UV islands
lines = np.clip((0.2 - lum) / 0.12, 0, 1) * painted
em = np.zeros((H_, W_, 4), np.float32); em[:, :, 3] = 1
# bolder veins: the suit's thin dark lines (not the broad black of the hands and claws, which a few pixels' erosion
# wipes out while thin lines vanish) are widened and deepened in the colour map, with a faint blue core
dark = (lum < 0.25) & painted
def _shift_all(m, op):
    out = m.copy()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)): out = op(out, np.roll(np.roll(m, dy, 0), dx, 1))
    return out
er = dark.copy()
for _ in range(6): er = _shift_all(er, np.logical_and)
broad = er.copy()
for _ in range(8): broad = _shift_all(broad, np.logical_or)
thin = dark & ~broad
bold = thin.copy()
for _ in range(2): bold = _shift_all(bold, np.logical_or)
bold &= painted & ~broad
px4[:, :, :3] = np.where(bold[:, :, None], px4[:, :, :3] * 0.3, px4[:, :, :3]); col.pixels[:] = px4.ravel(); col.save()
px = px4[:, :, :3]; lines = thin.astype(np.float32) * 0.45
print('vein texels bolder', int(bold.sum()), 'broad black (hands) kept', int(broad.sum()))
LINES = float(os.environ.get('SENTINEL_LINES', '1'))   # 0: the suit's lines and his claws stay black, as the artist painted them
em[:, :, :3] = LINES * lines[:, :, None] * np.array([0.1, 0.55, 1.0]) + (blue * 0.25 * painted)[:, :, None] * np.array([0.1, 0.4, 1.0])   # his blue liquid glows softly
emi = bpy.data.images.new('sentinel_glow', W_, H_, alpha=False); emi.pixels[:] = em.ravel(); emi.filepath_raw = os.path.join(OD, 'sentinel_glow.png'); emi.file_format = 'PNG'; emi.save()
te = nt.nodes.new('ShaderNodeTexImage'); te.image = emi; nt.links.new(te.outputs[0], bsdf.inputs['Emission Color']); bsdf.inputs['Emission Strength'].default_value = 2.2
print('glow texels', int((lines > 0.5).sum()))
me.materials.clear(); me.materials.append(m_)
if hi: bpy.data.objects.remove(hi)
# below the armpits an arm touches only where the scan's claws and forearms rested on its hips and thighs: those
# joins are cut, so the hands come away cleanly when the arms move
ARMB = {n for n in names if n.startswith(('upperarm', 'forearm', 'hand'))}
dom = np.array([names[idx[i, 0]] in ARMB for i in range(len(V))])
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
cut = [f for f in bm.faces if f.calc_center_median().z < 1.1 and len({bool(dom[v.index]) for v in f.verts}) > 1]
# the scan's calves and ankles touch: faces joining the left leg to the right one below the crotch are cut too, so
# each leg can stride on its own
LEGS = {n: ('L' if n.endswith('.L') else 'R') for n in names if n.startswith(('thigh', 'shin', 'foot'))}
legside = [LEGS.get(names[idx[i, 0]]) for i in range(len(V))]
cut2 = [f for f in bm.faces if f not in cut and f.calc_center_median().z < hipz - 0.08 and len({legside[v.index] for v in f.verts if legside[v.index]}) > 1]
cut += cut2
# the inside of each calf, where the two lower legs pressed together in the scan, is torn and was never painted: it is
# taken off (the gap is closed and smoothed below), so each calf is one clean, round shape
_in = np.zeros(len(V), bool)
for sd, od in (('L', 'R'), ('R', 'L')):
    _dop = np.minimum(seg_d(V, *BW['shin.' + od]), seg_d(V, *BW['foot.' + od])); _dme = np.minimum(seg_d(V, *BW['shin.' + sd]), seg_d(V, *BW['foot.' + sd]))
    _in |= (np.array([ls == sd for ls in legside])) & (_dop < _dme + 0.015) & (z < hipz - 0.3) & (z > 0.1)
cut3 = [f for f in bm.faces if f not in set(cut) and any(_in[v.index] for v in f.verts)]
cut += cut3; print('inner calf faces taken off', len(cut3))
bmesh.ops.delete(bm, geom=cut, context='FACES'); bm.to_mesh(me); bm.free(); print('arm-to-body joins cut', len(cut) - len(cut2), 'leg-to-leg joins cut', len(cut2))
rig2.data.pose_position = 'POSE'
body.parent = rig2; am = body.modifiers.new('fit', 'ARMATURE'); am.object = rig2
print('cloak vertices', int(cloak.sum()), 'of', len(V))
print('weighted vertices', sum(1 for v in body.data.vertices if v.groups), 'of', len(body.data.vertices), 'groups', len(body.vertex_groups))
# bend the model back to the hero's rest pose, through its own new weights, and keep it there
bpy.context.view_layer.objects.active = rig2; bpy.ops.object.mode_set(mode='POSE')
for side in 'LR':
    pb = rig2.pose.bones['upperarm.' + side]; R = (rig2.matrix_world @ pb.bone.matrix_local).to_quaternion()
    pb.rotation_quaternion = R.inverted() @ rot[side].inverted() @ R
bpy.ops.object.mode_set(mode='OBJECT'); bpy.context.view_layer.update()
bpy.context.view_layer.objects.active = body
before_co = [v.co.copy() for v in me.vertices]
for md in list(body.modifiers):
    if md.type == 'ARMATURE': bpy.ops.object.modifier_apply(modifier=md.name)
# where the scan's claws touched its thighs the weld joined them; bending the arms out pulls those joins into long
# webs, which are taken off (any face whose edge grew to more than twice its length)
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
web = [f for f in bm.faces if any((e.verts[0].co - e.verts[1].co).length > max(0.04, 3.0 * (before_co[e.verts[0].index] - before_co[e.verts[1].index]).length) for e in f.edges)]
bmesh.ops.delete(bm, geom=web, context='FACES')
loose = [v for v in bm.verts if not v.link_faces]; bmesh.ops.delete(bm, geom=loose, context='VERTS')
# and small loose crumbs left over from the scan
bm.faces.ensure_lookup_table(); seen = set(); crumbs = []
for f in bm.faces:
    if f.index in seen: continue
    comp, stack = [], [f]; seen.add(f.index)
    while stack:
        g = stack.pop(); comp.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen: seen.add(h.index); stack.append(h)
    if len(comp) < 40 or (len(comp) < 1500 and (sum(g.calc_center_median().z for g in comp) / len(comp)) < hipz - 0.15): crumbs += comp   # torn shards between the calves too
bmesh.ops.delete(bm, geom=crumbs, context='FACES'); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
# small holes the cuts leave (where a claw or the cloak was joined to the hips or thighs) are closed; the new faces
# take the colour of the surface round them
bm.edges.ensure_lookup_table()
before_f = set(bm.faces)
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=48)
# the liquid cloak's bigger holes and gaps (up to a hand's span round) are closed as well; its outer rim is left open
seen_e = set(); big = []
for e0 in [e for e in bm.edges if e.is_boundary]:
    if e0 in seen_e: continue
    loop_, st_ = [], [e0]; seen_e.add(e0)
    while st_:
        e_ = st_.pop(); loop_.append(e_)
        for v_ in e_.verts:
            for e2 in v_.link_edges:
                if e2.is_boundary and e2 not in seen_e: seen_e.add(e2); st_.append(e2)
    _cz = sum((e_.verts[0].co.z for e_ in loop_)) / len(loop_)
    if sum(e_.calc_length() for e_ in loop_) < 0.7 or (_cz < hipz - 0.2 and _cz > 0.08): big += loop_   # any gap on a lower leg
if big:
    _bf = set(bm.faces); bmesh.ops.holes_fill(bm, edges=big, sides=0)
    _nf = [f for f in bm.faces if f not in _bf]
    _tri = bmesh.ops.triangulate(bm, faces=_nf, quad_method='BEAUTY', ngon_method='BEAUTY')['faces']
    _ts = set(_tri)
    _sub = bmesh.ops.subdivide_edges(bm, edges=list({e for f in _tri for e in f.edges if all(g in _ts for g in e.link_faces)}), cuts=2, use_grid_fill=True)
    _rim = {v for e in big if e.is_valid for v in e.verts}
    _lv = {v for f in bm.faces if f not in _bf for v in f.verts} - _rim
    for _ in range(25): bmesh.ops.smooth_vert(bm, verts=list(_lv), factor=0.8, use_axis_x=True, use_axis_y=True, use_axis_z=True)
new_f = [f for f in bm.faces if f not in before_f]
uvl_ = bm.loops.layers.uv.active
_newset = set(new_f); _oldl = [(f.calc_center_median(), f) for f in bm.faces if f not in _newset]
from mathutils.kdtree import KDTree as _KD5
_kd5 = _KD5(len(_oldl)); [_kd5.insert(c, k) for k, (c, _) in enumerate(_oldl)]; _kd5.balance()
for f in new_f:   # every patch face, inner ones too, takes one texel from the nearest painted face
    nb = _oldl[_kd5.find(f.calc_center_median())[1]][1]
    for lay in bm.loops.layers.uv.values():
        cu = sum((l2[lay].uv for l2 in nb.loops), Vector((0, 0))) / len(nb.loops)
        for l in f.loops: l[lay].uv = cu
for f in []:
    ring = [l2 for v in f.verts for l2 in v.link_loops if l2.face not in new_f]
    if ring and uvl_:
        # each corner keeps the UV its vertex has on the surface next to it, so the patch reads the colour round it
        # one colour for the patch: the texel at the middle of the surface face next to it
        nb = ring[0].face
        for lay in bm.loops.layers.uv.values():   # one texel from the skin right beside the hole, in every UV set
            cu = sum((l2[lay].uv for l2 in nb.loops), Vector((0, 0))) / len(nb.loops)
            for l in f.loops: l[lay].uv = cu
dl_ = bm.verts.layers.deform.active; oi_ = body.vertex_groups['_occl'].index
occ_v = {v for v in bm.verts if dl_ and oi_ in v[dl_]}
if occ_v and uvl_:
    from mathutils.kdtree import KDTree as _KD2
    good = [(l, v) for v in bm.verts if v not in occ_v and v.link_faces for l in v.link_loops[:1]]
    kd2 = _KD2(len(good)); [kd2.insert(v.co, k) for k, (l, v) in enumerate(good)]; kd2.balance()
    # the rough, stepped skin there is smoothed, and it takes the lightest clean skin colour among its neighbours
    # each hidden vertex goes back onto the round of its thigh: out from the thigh bone to the radius the painted skin
    # round it has, so the dents and steps the hand left are gone and the leg keeps its curve
    def _axis(p):
        best = None
        for n in ('thigh.L', 'thigh.R'):
            a, b = Vector(B[n][0]), Vector(B[n][1]); ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / ab.length_squared)); c = a + ab * t
            if best is None or (p - c).length < best[0]: best = ((p - c).length, c)
        return best
    new_co = {}
    for v in occ_v:
        d0, c0 = _axis(v.co)
        rs = [_axis(good[k][1].co)[0] for (_, k, _) in kd2.find_n(v.co, 24)]
        if rs and d0 > 1e-4: new_co[v] = c0 + (v.co - c0).normalized() * float(np.median(rs))
    for v, co in new_co.items(): v.co = co
    for _ in range(10): bmesh.ops.smooth_vert(bm, verts=list(occ_v), factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    img_ = col; W_, H_ = img_.size; px_ = np.array(img_.pixels[:]).reshape(H_, W_, 4)
    def lum_at(uv):
        u, v = int(uv.x % 1 * (W_ - 1)), int(uv.y % 1 * (H_ - 1)); pp = px_[max(0, v - 2):v + 3, max(0, u - 2):u + 3, :3]
        return pp.mean() - 2 * pp.std()   # light and even
    def lum_std(uv):
        u, v = int(uv.x % 1 * (W_ - 1)), int(uv.y % 1 * (H_ - 1)); return px_[max(0, v - 3):v + 4, max(0, u - 3):u + 4, :3].std()
    # one source texel per patch (in every UV set), so the patch is one even tone with one even normal, not speckle
    occ_f = {f for f in bm.faces if any(v in occ_v for v in f.verts)}; seen_ = set(); nf = 0
    for f0 in occ_f:
        if f0 in seen_: continue
        comp_, st_ = [], [f0]; seen_.add(f0)
        while st_:
            g_ = st_.pop(); comp_.append(g_)
            for e_ in g_.edges:
                for h_ in e_.link_faces:
                    if h_ in occ_f and h_ not in seen_: seen_.add(h_); st_.append(h_)
        cen_ = sum((g_.calc_center_median() for g_ in comp_), Vector()) / len(comp_)
        cands_ = [good[k][0] for (_, k, _) in kd2.find_n(cen_, 40)]
        if cen_.z < hipz - 0.25:   # on a calf the suit fades from white to blue: take the typical colour at that height, not the lightest
            mids_ = [float(px_[int(l_[uvl_].uv.y % 1 * (H_ - 1)), int(l_[uvl_].uv.x % 1 * (W_ - 1)), :3].mean()) for l_ in cands_]; med_ = float(np.median(mids_))
            src_l = cands_[int(np.argmin([abs(m - med_) + 2 * lum_at(l_[uvl_].uv) * 0 for m, l_ in zip(mids_, cands_)]))]
        else:
            src_l = max(cands_, key=lambda l_: lum_at(l_[uvl_].uv))
        for g_ in comp_:
            for lay in bm.loops.layers.uv.values():   # every UV set: the normal map reads its own (the scan's third set)
                for l in g_.loops: l[lay].uv = src_l[lay].uv.copy()
        nf += len(comp_)
    print('hidden skin faces recoloured', nf)
bmesh.ops.triangulate(bm, faces=new_f, quad_method='BEAUTY', ngon_method='BEAUTY')
for f in bm.faces: f.smooth = True
new_f = [f for f in new_f if f.is_valid]
bmesh.ops.recalc_face_normals(bm, faces=new_f)
# a face whose corners all read one texel has no direction across the texture, so the normal map there turns to
# noise: each such face's corners are spread a hair apart (a texel or two), keeping its one colour
_OFF = [Vector((0, 0)), Vector((0.0012, 0)), Vector((0, 0.0012)), Vector((0.0012, 0.0012))]
_nd = 0
# the normal map: patch faces read a flat spot of it (no bumps), so a patched calf stays smooth, not faceted
_nimg = next((n.image for m_ in me.materials if m_ and m_.use_nodes for n in m_.node_tree.nodes if n.type == 'TEX_IMAGE' and any(l.to_node.type == 'NORMAL_MAP' for o in n.outputs for l in o.links)), None)
_nlay = None; _flat = None
if _nimg is not None:
    _nm = next(n for n in me.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.image == _nimg)
    _uvn = next((l.from_node.uv_map for l in _nm.inputs['Vector'].links if l.from_node.type == 'UVMAP'), None)
    _lays = list(bm.loops.layers.uv.keys()); _nlay = bm.loops.layers.uv[_uvn] if _uvn in _lays else (bm.loops.layers.uv.values()[2] if len(_lays) > 2 else None)
    NW, NH = _nimg.size; npx = np.array(_nimg.pixels[:], np.float32).reshape(NH, NW, 4)
    fl = (np.abs(npx[:, :, 0] - 0.5) < 0.04) & (np.abs(npx[:, :, 1] - 0.5) < 0.04) & (npx[:, :, 2] > 0.9)
    for _ in range(6): fl = fl & np.roll(fl, 1, 0) & np.roll(fl, -1, 0) & np.roll(fl, 1, 1) & np.roll(fl, -1, 1)
    ys_, xs_ = np.nonzero(fl)
    if len(ys_): _flat = Vector(((xs_[len(xs_) // 2] + 0.5) / NW, (ys_[len(ys_) // 2] + 0.5) / NH)); print('flat normal texel', tuple(_flat), 'layer', _uvn)
_col0 = bm.loops.layers.uv.active
for f in bm.faces:
    uc_ = [l[_col0].uv for l in f.loops]
    if _flat is not None and _nlay is not None and len(uc_) >= 3 and abs((uc_[1] - uc_[0]).cross(uc_[2] - uc_[0])) < 1e-9:
        for k, l in enumerate(f.loops): l[_nlay].uv = _flat + _OFF[k % 4] * 0.3
    for lay in bm.loops.layers.uv.values():
        uvs_ = [l[lay].uv for l in f.loops]
        a_ = abs((uvs_[1] - uvs_[0]).cross(uvs_[2] - uvs_[0])) if len(uvs_) >= 3 else 1
        if a_ < 1e-9:
            c_ = uvs_[0].copy()
            for k, l in enumerate(f.loops): l[lay].uv = c_ + _OFF[k % 4]
            _nd += 1
print('flat-texel faces spread', _nd)
bm.to_mesh(me); bm.free(); print('web faces taken off', len(web), 'crumb faces', len(crumbs), 'holes closed', len(new_f))
body.parent = None; body.parent = rig; body.parent_type = 'OBJECT'; body.matrix_parent_inverse = rig.matrix_world.inverted(); md = body.modifiers.new('arm', 'ARMATURE'); md.object = rig
bpy.data.objects.remove(rig2)

# ---- 4. material name: cc.* so the game keeps the model's own colour, metal and normal maps ----
print('vis', rig.visible_get(), body.visible_get(), [c.name for c in rig.users_collection], [c.name for c in body.users_collection], rig.hide_viewport, len(rig.pose.bones), rig.data.pose_position, 'modifiers', [(md.type, md.object and md.object.name) for md in body.modifiers], 'parent', body.parent and body.parent.name, 'groups', len(body.vertex_groups), 'rig sel', rig.name)
# ---- energy claws: three long, curved blades of blue light from the knuckles of each hand (made here, not from the
# scan), skinned to the hand so they follow every strike ----
cb = bmesh.new()
for side, sg in (() if OWN_CLAWS else (('L', 1), ('R', -1))):
    h0, h1 = Vector(B['hand.' + side][0]), Vector(B['hand.' + side][1]); down = (h1 - h0).normalized()
    fwd = Vector((0, -1, 0)); side_v = down.cross(fwd).normalized()
    for k, off in enumerate((-0.022, 0.0, 0.022)):
        base = h1 + side_v * off + fwd * 0.018 - down * 0.01; L_ = 0.27 - abs(off) * 2.5; n = 7; ring_prev = None
        for i in range(n + 1):
            t = i / n; p_ = base + down * L_ * t + fwd * (0.09 * t * t) - side_v * off * 0.6 * t   # a hooked curve, fanned
            w = 0.02 * (1 - t) ** 0.7 + 0.001; th = 0.007 * (1 - t) + 0.0008
            ring = [cb.verts.new(p_ + side_v * w), cb.verts.new(p_ + fwd * th), cb.verts.new(p_ - side_v * w), cb.verts.new(p_ - fwd * th)]
            if ring_prev:
                for j in range(4): cb.faces.new((ring_prev[j], ring_prev[(j + 1) % 4], ring[(j + 1) % 4], ring[j]))
            ring_prev = ring
        cb.faces.new(ring_prev)
cm_ = bpy.data.meshes.new('claws'); cb.to_mesh(cm_); cb.free()
claws_o = bpy.data.objects.new('Claws', cm_); scn.collection.objects.link(claws_o)
for p_ in cm_.polygons: p_.use_smooth = True
cmat = bpy.data.materials.new('cc.claw'); cmat.use_nodes = True; cb_ = cmat.node_tree.nodes['Principled BSDF']
cb_.inputs['Base Color'].default_value = (0.02, 0.12, 0.45, 1); cb_.inputs['Emission Color'].default_value = (0.02, 0.35, 1.0, 1); cb_.inputs['Emission Strength'].default_value = 2.0
cb_.inputs['Roughness'].default_value = 0.25; cb_.inputs['Metallic'].default_value = 0.4; cm_.materials.append(cmat)
claws_o.parent = rig; cmod = claws_o.modifiers.new('arm', 'ARMATURE'); cmod.object = rig
for side in 'LR':
    g_ = claws_o.vertex_groups.new(name='hand.' + side); g_.add([v.index for v in cm_.vertices if (v.co.x > 0) == (side == 'L')], 1.0, 'REPLACE')
print('claw triangles', sum(len(p_.vertices) - 2 for p_ in cm_.polygons))
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); rig.select_set(True)
if OWN_CLAWS: bpy.data.objects.remove(claws_o); claws_o = None
# his liquid cloak, whole: it is lifted out of the body, rebuilt as one closed sheet of liquid (a voxel remesh closes
# its holes and tears), smoothed and given a glossy deep blue; each new vertex takes the weights of the nearest old one
liq_o = None
if '_cape' in body.vertex_groups and os.environ.get('SENTINEL_CAPE', '1') == '1':
    ci = body.vertex_groups['_cape'].index
    src = body.copy(); src.data = body.data.copy(); scn.collection.objects.link(src)
    bm_ = bmesh.new(); bm_.from_mesh(src.data); dl = bm_.verts.layers.deform.active
    bmesh.ops.delete(bm_, geom=[v for v in bm_.verts if not (dl and ci in v[dl])], context='VERTS'); bm_.to_mesh(src.data); bm_.free()
    bm_ = bmesh.new(); bm_.from_mesh(body.data); dl = bm_.verts.layers.deform.active
    bmesh.ops.delete(bm_, geom=[v for v in bm_.verts if dl and ci in v[dl]], context='VERTS'); bm_.to_mesh(body.data); bm_.free()
    # pieces left floating on the body where the cloak was lifted off (bits of it beside the hands) go too
    bm_ = bmesh.new(); bm_.from_mesh(body.data); bm_.faces.ensure_lookup_table(); seen_ = set(); drop_ = []
    for f0 in bm_.faces:
        if f0.index in seen_: continue
        comp_, st_ = [], [f0]; seen_.add(f0.index)
        while st_:
            g_ = st_.pop(); comp_.append(g_)
            for e_ in g_.edges:
                for h_ in e_.link_faces:
                    if h_.index not in seen_: seen_.add(h_.index); st_.append(h_)
        if len(comp_) < 400: drop_ += comp_
    bmesh.ops.delete(bm_, geom=drop_, context='FACES'); bmesh.ops.delete(bm_, geom=[v for v in bm_.verts if not v.link_faces], context='VERTS')
    bm_.to_mesh(body.data); bm_.free(); print('floating bits taken off', len(drop_))
    # his cloak keeps its own liquid surface and colour; every hole inside it is closed (its outer rim stays open),
    # so it reads as one flowing piece
    liq_o = src
    bm_ = bmesh.new(); bm_.from_mesh(liq_o.data)
    bmesh.ops.delete(bm_, geom=[f for f in bm_.faces if f.calc_area() < 1e-9], context='FACES')
    seen_e = set(); loops_ = []
    for e0 in [e for e in bm_.edges if e.is_boundary]:
        if e0 in seen_e: continue
        lp, st_ = [], [e0]; seen_e.add(e0)
        while st_:
            e_ = st_.pop(); lp.append(e_)
            for v_ in e_.verts:
                for e2 in v_.link_edges:
                    if e2.is_boundary and e2 not in seen_e: seen_e.add(e2); st_.append(e2)
        loops_.append(lp)
    loops_.sort(key=lambda lp: -sum(e.calc_length() for e in lp))
    inner = [e for lp in loops_[1:] for e in lp if sum(x.calc_length() for x in lp) < 1.6]
    before_ = set(bm_.faces)
    bmesh.ops.holes_fill(bm_, edges=inner, sides=0)
    nf_ = [f for f in bm_.faces if f not in before_]
    bmesh.ops.triangulate(bm_, faces=nf_, quad_method='BEAUTY', ngon_method='BEAUTY')
    ul_ = bm_.loops.layers.uv
    for f in [f for f in bm_.faces if f not in before_]:
        nb_ = [l2 for v in f.verts for l2 in v.link_loops if l2.face in before_]
        if nb_:
            for lay in ul_.values():
                for l in f.loops: l[lay].uv = nb_[0][lay].uv.copy()
    # loose crumbs of liquid go
    bm_.faces.ensure_lookup_table(); seen_ = set(); drop_ = []
    for f0 in bm_.faces:
        if f0.index in seen_: continue
        comp_, st_ = [], [f0]; seen_.add(f0.index)
        while st_:
            g_ = st_.pop(); comp_.append(g_)
            for e_ in g_.edges:
                for h_ in e_.link_faces:
                    if h_.index not in seen_: seen_.add(h_.index); st_.append(h_)
        if len(comp_) < 150: drop_ += comp_
    bmesh.ops.delete(bm_, geom=drop_, context='FACES'); bmesh.ops.delete(bm_, geom=[v for v in bm_.verts if not v.link_faces], context='VERTS')
    for f in bm_.faces: f.smooth = True
    bm_.to_mesh(liq_o.data); bm_.free()
    print('cloak holes closed', len(loops_) - 1, 'kept open', 1)
    liq_o.name = 'Liquid'
    for _g in ('_occl', '_cape'):
        if _g in liq_o.vertex_groups: liq_o.vertex_groups.remove(liq_o.vertex_groups[_g])
# the scan's own stored normals still held the old folds under the hands: they are dropped and worked out again from
# the smoothed surface
bpy.context.view_layer.objects.active = body
if body.data.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
body.data.shade_smooth()
for _g in ('_occl', '_cape'):
    if _g in body.vertex_groups: body.vertex_groups.remove(body.vertex_groups[_g])
# ---- the cape: one clean sheet of cloth from the shoulder blades to below the knees, made here (the scan's liquid
# cloak is full of holes), laid just off his back and hanging straight below the hips. Its top rides the chest and
# spine, its lower part the coat's three back spring chains, so it swings as he runs. Deep night blue with a glow
# along its hem and edges, in the Sentinel's blue.
cape_o = None
if os.environ.get('SENTINEL_CLOTH', '0') == '1':   # a made cloth cape: off, his own cloak is used
    BV = np.array([v.co[:] for v in me.vertices])
    def back_y(xq, zq, r=0.05):
        xq = max(-0.16, min(0.16, xq))   # the torso only: the arms hang beside it and would kink the cape
        m_ = (np.abs(BV[:, 0] - xq) < r) & (np.abs(BV[:, 2] - zq) < r) & (np.abs(BV[:, 0]) < 0.19)
        return float(BV[m_, 1].max()) if m_.any() else None
    hz = float(B['hips'][0].z); top = 1.41; NX, NZ = 28, 40
    y_hip = max(back_y(xq, hz + 0.05, 0.08) or 0.1 for xq in (-0.12, 0, 0.12))
    # folds gather at the shoulders and open out as the cloth falls: a few irregular waves, deeper toward the hem
    FOLD = [(0.55, 4.1, 0.3), (0.30, 7.3, 1.9), (0.15, 11.7, 4.2)]
    def fold(tx, tz): return sum(a_ * math.sin(f_ * math.pi * (tx * (0.7 + 0.3 * tz)) + p_) for a_, f_, p_ in FOLD)
    def hem(tx): return 0.36 + 0.03 * math.sin(tx * 2.3 + 0.7) + 0.016 * math.sin(tx * 6.9 + 2.0) + 0.02 * max(0.0, abs(tx) - 0.6)   # worn, uneven, a little higher at the sides
    cb2 = bmesh.new(); uvs = {}; rows = []; prev_y = [0.0] * (NX + 1)
    for j in range(NZ + 1):
        tz = j / NZ; row = []
        for i in range(NX + 1):
            tx = i / NX * 2 - 1
            zq = top + (hem(tx) - top) * tz
            drop = min(1.0, (top - zq) / (top - hz + 1e-6))
            half = 0.16 + 0.19 * drop ** 0.7   # off the shoulder blades, opening wide below the hips
            amp = 0.004 + 0.05 * tz ** 1.3
            xq = tx * half + 0.012 * tz * math.cos(4.1 * math.pi * tx)   # the cloth bunches a little sideways in the folds
            if zq > hz + 0.05:
                yq = max(back_y(xq, zq, 0.07) or y_hip, y_hip) + 0.03
            else:
                yq = y_hip + 0.05 + 0.2 * (hz + 0.05 - zq)   # hangs clear of the legs, flaring so a stride stays inside it
            if j: yq = max(yq, prev_y[i] - 0.004)   # cloth falls from the shoulders: it never tucks back in under itself
            prev_y[i] = yq
            yq += amp * fold(tx, tz)
            yq -= 0.12 * max(0.0, abs(tx) - 0.7) ** 1.5 * drop   # the edges curl a little round his sides
            v_ = cb2.verts.new((xq, yq, zq)); row.append(v_); uvs[v_] = (i / NX, 1 - tz)
        rows.append(row)
    for j in range(NZ):
        for i in range(NX):
            cb2.faces.new((rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]))
    ul = cb2.loops.layers.uv.new('UVMap')
    for f in cb2.faces:
        for l in f.loops: l[ul].uv = uvs[l.vert]
    cme = bpy.data.meshes.new('cape'); cb2.to_mesh(cme); cb2.free()
    for p_ in cme.polygons: p_.use_smooth = True
    cape_o = bpy.data.objects.new('Cape', cme); scn.collection.objects.link(cape_o)
    # its maps: deep blue cloth with faint folds; the glow is brightest along the hem and the two edges
    TW, TH = 256, 512; uu, vv = np.meshgrid(np.linspace(0, 1, TW), np.linspace(0, 1, TH))
    rng = np.random.default_rng(7)
    txg, tzg = uu * 2 - 1, 1 - vv
    fd = sum(a_ * np.sin(f_ * np.pi * (txg * (0.7 + 0.3 * tzg)) + p_) for a_, f_, p_ in FOLD) / 1.0
    shade = 0.72 + 0.3 * np.clip(fd, -1, 1) * np.clip(tzg * 1.5, 0.25, 1)   # the fold valleys fall into shadow
    weave = 1 + 0.06 * (np.sin(uu * TW * 1.9) * np.sin(vv * TH * 1.9)) + 0.05 * rng.standard_normal((TH, TW))
    streak = 1 + 0.08 * np.sin(uu * 93 + np.sin(vv * 7) * 2)   # long threads running down the cloth
    wear = np.clip(1 - vv / 0.12, 0, 1) ** 2 * 0.35   # a worn, dusty band along the hem
    base = np.array([0.085, 0.087, 0.098])[None, None, :] * (shade * weave * streak)[..., None]
    base = base * (1 - wear[..., None]) + np.array([0.13, 0.13, 0.135])[None, None, :] * wear[..., None]
    albedo = np.concatenate([np.clip(base, 0, 1), np.ones((TH, TW, 1))], -1)
    trim = (np.clip(1 - np.abs(vv - 0.035) / 0.012, 0, 1) + np.clip(1 - np.abs(np.minimum(uu, 1 - uu) - 0.02) / 0.008, 0, 1) * (vv < 0.92))
    g_ = np.clip(trim, 0, 1) * 0.6   # one thin line of the Sentinel's blue near the hem and edges, nothing more
    glow = np.stack([0.1 * g_, 0.5 * g_, 1.0 * g_, np.ones_like(uu)], -1)
    def mkimg(name, arr):
        im = bpy.data.images.new(name, TW, TH); im.pixels[:] = arr.astype(np.float32).ravel(); im.pack(); return im
    capem = bpy.data.materials.new('cc.cape'); capem.use_nodes = True; nt_ = capem.node_tree; bs_ = nt_.nodes['Principled BSDF']
    ta = nt_.nodes.new('ShaderNodeTexImage'); ta.image = mkimg('cape_albedo', albedo); nt_.links.new(ta.outputs['Color'], bs_.inputs['Base Color'])
    te = nt_.nodes.new('ShaderNodeTexImage'); te.image = mkimg('cape_glow', glow); nt_.links.new(te.outputs['Color'], bs_.inputs['Emission Color'])
    bs_.inputs['Emission Strength'].default_value = 1.6; bs_.inputs['Roughness'].default_value = 0.9; capem.use_backface_culling = False
    cme.materials.append(capem)
    cape_o.parent = rig; cape_o.matrix_parent_inverse = rig.matrix_world.inverted(); cmd_ = cape_o.modifiers.new('arm', 'ARMATURE'); cmd_.object = rig
    # weights: chest and spine at the top, then down the coat's back chains, each vertex to its nearest links
    CH_ = [n for n in B if n.startswith('tunicb')]   # the centre back chain alone: one swing for the whole cape, so it never twists
    VG2 = {n: cape_o.vertex_groups.new(name=n) for n in ['chest', 'spine', 'hips'] + CH_}
    for v_ in cme.vertices:
        co = v_.co; w_ = {}
        if co.z > hz + 0.35: w_['chest'] = 1.0
        elif co.z > hz: t_ = (co.z - hz) / 0.35; w_['chest'] = t_; w_['spine'] = 1 - t_   # a long, soft blend: no crease where the back bends
        else:
            d_ = {n: seg_d(np.array([co[:]]), np.array(B[n][0][:]), np.array(B[n][1][:]))[0] for n in CH_}
            ws = {n: math.exp(-(d_[n] / 0.12) ** 2) + 1e-6 for n in CH_}; top3 = sorted(ws, key=ws.get, reverse=True)[:3]
            # the hem takes up to half its swing from the chain and keeps the rest with the hips: it sways, it never
            # folds in on itself where the chain turns
            fade = 0.5 * min(1.0, (hz - co.z) / 0.5) ** 1.3; tot = sum(ws[n] for n in top3)
            for n in top3: w_[n] = fade * ws[n] / tot
            w_['hips'] = (1 - fade) * min(1.0, (hz - co.z) / 0.15); w_['spine'] = (1 - fade) - w_['hips']
        for n, w in w_.items():
            if w > 0.01: VG2[n].add([v_.index], w, 'REPLACE')
    print('cape vertices', len(cme.vertices))
for o in [o for o in bpy.data.objects if o not in (body, rig, claws_o, cape_o, liq_o) and o.type in ('MESH', 'ARMATURE')]: bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=False, export_animations=False, export_skins=True, export_yup=True, export_image_format='JPEG', export_jpeg_quality=88, export_vertex_color='ACTIVE')
print('wrote', OUT)
