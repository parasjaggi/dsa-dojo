# Realism PR C: a CC-BY sculpted monster (Sketchfab) turned into a game creature: one mesh under the triangle budget
# with its own colour, normal and roughness maps, standing on its feet and facing +Z in the game, rigged with a
# skeleton the game's creatures and the Mixamo retarget (retarget_mixamo.py) both understand.
#
#   humanoid  a hero-style skeleton (hips, spine, chest, neck, head, arms, legs) fitted to the body's own proportions,
#             skin weights from each vertex's distance to the bones, kept to its own side for arms and legs
#   static    no skeleton: the game sways it as a whole (props)
#
# The source's materials become 'cc.<surface>' so the game keeps their maps (creatures.js). Textures are scaled down.
# Usage: blender python cc_creature.py -- src out.glb mode faces texsize rotZdeg height surface
import bpy, bmesh, sys, math
import numpy as np
from mathutils import Vector, Matrix
a = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT, MODE, FACES, TEX, ROTZ, HEIGHT, SURF = a[0], a[1], a[2], int(a[3]), int(a[4]), float(a[5]), float(a[6]), a[7]
bpy.ops.wm.read_factory_settings(use_empty=True); scn = bpy.context.scene
if SRC.lower().endswith('.fbx'): bpy.ops.import_scene.fbx(filepath=SRC)
else: bpy.ops.import_scene.gltf(filepath=SRC)
# meshes only, with their transforms applied, joined into one
for o in list(scn.objects):
    if o.type != 'MESH': continue
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
for o in list(scn.objects):
    if o.type != 'MESH': bpy.data.objects.remove(o)
meshes = list(scn.objects); bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True); o.modifiers.clear()
    if o.data.shape_keys: o.shape_key_clear()
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active; me = ob.data
# turn to face -Y (the game's +Z), then stand it on the ground, centred over its feet, at the wanted height
me.transform(Matrix.Rotation(math.radians(ROTZ), 4, 'Z'))
V = np.array([v.co[:] for v in me.vertices]); zmin, zmax = V[:, 2].min(), V[:, 2].max(); H0 = zmax - zmin
foot = V[V[:, 2] < zmin + 0.06 * H0]; cx, cy = (foot[:, 0].min() + foot[:, 0].max()) / 2, (foot[:, 1].min() + foot[:, 1].max()) / 2
s = HEIGHT / H0
LIFT = float(a[8]) if len(a) > 8 else 0.0   # a flyer hovers this high (metres) above its shadow
me.transform(Matrix.Translation((0, 0, LIFT)) @ Matrix.Scale(s, 4) @ Matrix.Translation((-cx, -cy, -zmin))); me.update()
# under the triangle budget: weld the sculpt's split seams first, then collapse
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=HEIGHT * 1e-4); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
tris = len(me.polygons)
if tris > FACES:
    m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = FACES / tris; m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='dec')
print('TRIS', tris, '->', len(me.polygons), flush=True)
for p in me.polygons: p.use_smooth = True
# materials: the game keeps 'cc.' materials as they are; textures scaled to the budget
for i, mat in enumerate(me.materials):
    if not mat: continue
    mat.name = f'cc.{SURF}' + (f'{i}' if i else '')
    if mat.node_tree:
        for n in mat.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image and max(n.image.size) > TEX:
                w, h = n.image.size; k = TEX / max(w, h); n.image.scale(max(1, int(w * k)), max(1, int(h * k)))
        # re-texture to the game's palette: TINT="sat,r,g,b" desaturates the colour maps and multiplies them by a tint
        import os
        if os.environ.get('TINT'):
            sat, *tint = [float(x) for x in os.environ['TINT'].split(',')]
            bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            lk = bsdf and bsdf.inputs['Base Color'].links
            img = lk and lk[0].from_node.type == 'TEX_IMAGE' and lk[0].from_node.image
            if img and not img.get('tinted'):
                px = np.array(img.pixels[:]).reshape(-1, 4); g = px[:, :3] @ np.array([0.3, 0.59, 0.11])
                px[:, :3] = (g[:, None] + (px[:, :3] - g[:, None]) * sat) * np.array(tint); img.pixels[:] = px.ravel(); img['tinted'] = 1

if MODE == 'humanoid':
    V = np.array([v.co[:] for v in me.vertices]); H = HEIGHT
    def band(z0, z1): return V[(V[:, 2] > z0 * H) & (V[:, 2] < z1 * H)]
    # the torso's own width just under the shoulders (median, so a cape or weapon doesn't widen it)
    sh = band(0.76, 0.82); torso = sh[np.abs(sh[:, 0]) < np.percentile(np.abs(sh[:, 0]), 70)]
    shx = max(0.11 * H, np.percentile(np.abs(sh[:, 0]), 70) * 0.85); shz = 0.80 * H
    P = {'hips': (0, 0, 0.53), 'spine': (0, 0, 0.61), 'chest': (0, 0, 0.70), 'neck': (0, 0, 0.83), 'head': (0, 0, 0.88), 'head_end': (0, 0, 1.0)}
    P = {k: Vector((x, y, z * H)) for k, (x, y, z) in P.items()}
    yb = np.median(band(0.55, 0.85)[:, 1]); [P[k].__setitem__(1, yb) for k in P]
    for side, sg in (('L', 1), ('R', -1)):
        S = Vector((sg * shx, yb, shz))
        arm = V[(V[:, 0] * sg > shx * 1.05) & (V[:, 2] > 0.42 * H) & (V[:, 2] < 0.84 * H)]
        if len(arm) > 30:
            near = arm[np.linalg.norm(arm - np.array(S), axis=1) < 0.36 * H]; d = Vector(near.mean(0)) - S if len(near) > 10 else Vector((sg * 0.5, 0, -1))
        else: d = Vector((sg * 0.5, 0, -1))
        d.normalize(); L = 0.34 * H
        P[f'upperarm.{side}'] = S; P[f'forearm.{side}'] = S + d * L * 0.5; P[f'hand.{side}'] = S + d * L; P[f'hand_end.{side}'] = S + d * L * 1.2
        ft = V[(V[:, 2] < 0.05 * H) & (V[:, 0] * sg > 0.01 * H)]
        fx = float(np.median(ft[:, 0])) if len(ft) > 10 else sg * 0.1 * H; fy = float(np.median(ft[:, 1])) if len(ft) > 10 else 0.0
        fx = sg * min(max(abs(fx), 0.04 * H), 0.08 * H); fy = min(max(fy, yb - 0.06 * H), yb + 0.06 * H)   # a long cape or robe hem is not the feet
        hipj = Vector((sg * 0.055 * H, yb, 0.5 * H)); ank = Vector((fx, fy + 0.02 * H, 0.06 * H))
        P[f'thigh.{side}'] = hipj; P[f'shin.{side}'] = (hipj + ank) / 2 + Vector((0, -0.02 * H, 0)); P[f'foot.{side}'] = ank; P[f'foot_end.{side}'] = Vector((fx, fy - 0.1 * H, 0.01 * H))
    arm_ob = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig')); scn.collection.objects.link(arm_ob)
    bpy.context.view_layer.objects.active = arm_ob; bpy.ops.object.mode_set(mode='EDIT'); eb = arm_ob.data.edit_bones
    def bone(n, h, t, par=None):
        b = eb.new(n); b.head = h; b.tail = t if (t - h).length > 1e-4 else h + Vector((0, 0, 0.05))
        if par: b.parent = eb[par]
        return b
    bone('hips', P['hips'], P['spine']); bone('spine', P['spine'], P['chest'], 'hips'); bone('chest', P['chest'], P['neck'], 'spine')
    bone('neck', P['neck'], P['head'], 'chest'); bone('head', P['head'], P['head_end'], 'neck')
    for sd in 'LR':
        bone(f'upperarm.{sd}', P[f'upperarm.{sd}'], P[f'forearm.{sd}'], 'chest'); bone(f'forearm.{sd}', P[f'forearm.{sd}'], P[f'hand.{sd}'], f'upperarm.{sd}')
        bone(f'hand.{sd}', P[f'hand.{sd}'], P[f'hand_end.{sd}'], f'forearm.{sd}')
        bone(f'thigh.{sd}', P[f'thigh.{sd}'], P[f'shin.{sd}'], 'hips'); bone(f'shin.{sd}', P[f'shin.{sd}'], P[f'foot.{sd}'], f'thigh.{sd}')
        bone(f'foot.{sd}', P[f'foot.{sd}'], P[f'foot_end.{sd}'], f'shin.{sd}')
    segs = {b.name: (np.array(b.head), np.array(b.tail)) for b in eb}
    bpy.ops.object.mode_set(mode='OBJECT')
    # skin weights: a soft falloff with distance to each bone; arms and legs only on their own side, legs only below the waist
    names = list(segs); A = np.array([segs[n][0] for n in names]); B = np.array([segs[n][1] for n in names])
    AB = B - A; L2 = (AB ** 2).sum(1)
    t = np.clip(((V[:, None, :] - A[None]) * AB[None]).sum(2) / L2[None], 0, 1)
    D = np.linalg.norm(V[:, None, :] - (A[None] + t[..., None] * AB[None]), axis=2)
    side = np.array([1 if n.endswith('.L') else -1 if n.endswith('.R') else 0 for n in names])
    leg = np.array([n.split('.')[0] in ('thigh', 'shin', 'foot') for n in names]); arm = np.array([n.split('.')[0] in ('upperarm', 'forearm', 'hand') for n in names])
    gate = np.ones_like(D, dtype=bool)
    gate &= ~((side[None] == 1) & (V[:, 0:1] < -0.02 * H)); gate &= ~((side[None] == -1) & (V[:, 0:1] > 0.02 * H))
    gate &= ~(leg[None] & (V[:, 2:3] > 0.56 * H)); gate &= ~(arm[None] & (np.abs(V[:, 0:1]) < shx * 0.7))
    behind = V[:, 1:2] > yb + 0.06 * H   # a cape or cloak behind the back hangs from the shoulders: it doesn't follow the arms, and only loosely the legs
    gate &= ~(arm[None] & behind); gate &= ~(leg[None] & behind & (V[:, 1:2] > yb + 0.12 * H))
    W = np.where(gate, np.exp(-(D / (0.055 * H)) ** 2) + 1e-9 * np.exp(-D), 0)
    W[W.sum(1) == 0, names.index('hips')] = 1
    K = min(4, W.shape[1]); top = np.argsort(-W, axis=1)[:, :K]; Wt = np.take_along_axis(W, top, 1); Wt /= Wt.sum(1, keepdims=True)
    vg = {n: ob.vertex_groups.new(name=n) for n in names}
    for i in range(len(V)):
        for k in range(K):
            if Wt[i, k] > 0.01: vg[names[top[i, k]]].add([i], float(Wt[i, k]), 'REPLACE')
    ob.parent = arm_ob; md = ob.modifiers.new('arm', 'ARMATURE'); md.object = arm_ob
    print('RIG', {k: [round(x, 2) for x in v] for k, v in P.items() if k in ('hand.L', 'hand.R', 'foot.L', 'foot.R', 'upperarm.L')}, flush=True)


# ---------- beasts: a skeleton fitted to the body, skin weights by distance, and hand-made animation ----------
from mathutils import Quaternion
def make_rig(bones):   # bones: list of (name, head, tail, parent)
    arm_ob = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig')); scn.collection.objects.link(arm_ob)
    bpy.context.view_layer.objects.active = arm_ob; bpy.ops.object.mode_set(mode='EDIT'); eb = arm_ob.data.edit_bones
    for n, h, t, par in bones:
        b = eb.new(n); b.head = h; b.tail = t if (t - h).length > 1e-4 else h + Vector((0, 0, 0.05))
        if par: b.parent = eb[par]
    segs = {b.name: (np.array(b.head), np.array(b.tail)) for b in eb}
    bpy.ops.object.mode_set(mode='OBJECT'); return arm_ob, segs
def skin(arm_ob, segs, sigma, gate_fn, forced=None):
    V = np.array([v.co[:] for v in me.vertices]); names = list(segs)
    A = np.array([segs[n][0] for n in names]); B = np.array([segs[n][1] for n in names]); AB = B - A; L2 = np.maximum((AB ** 2).sum(1), 1e-9)
    t = np.clip(((V[:, None, :] - A[None]) * AB[None]).sum(2) / L2[None], 0, 1)
    D = np.linalg.norm(V[:, None, :] - (A[None] + t[..., None] * AB[None]), axis=2)
    G = gate_fn(V, names)
    W = np.where(G, np.exp(-(D / sigma) ** 2) + 1e-9 * np.exp(-D), 0); W[W.sum(1) == 0, 0] = 1
    if forced is not None:   # vertices that belong wholly to one bone (an insect's wings)
        for i, n in forced.items(): W[i] = 0; W[i, names.index(n)] = 1
    K = min(4, W.shape[1]); top = np.argsort(-W, axis=1)[:, :K]; Wt = np.take_along_axis(W, top, 1); Wt /= Wt.sum(1, keepdims=True)
    vg = {n: ob.vertex_groups.new(name=n) for n in names}
    for i in range(len(V)):
        for k in range(K):
            if Wt[i, k] > 0.01: vg[names[top[i, k]]].add([i], float(Wt[i, k]), 'REPLACE')
    ob.parent = arm_ob; md = ob.modifiers.new('arm', 'ARMATURE'); md.object = arm_ob
def anim(arm_ob, name, secs, fn, loop=True):
    # fn(t) -> {bone: (world axis, angle)} and {'loc': {bone: world offset}}; turned into each bone's own frame
    act = bpy.data.actions.new(name); act.use_fake_user = True
    arm_ob.animation_data_create(); arm_ob.animation_data.action = act
    PB = arm_ob.pose.bones; DB = arm_ob.data.bones
    for pb in PB: pb.rotation_mode = 'QUATERNION'
    n = max(2, int(round(secs * 30)))
    for f in range(n + 1):
        tt = (f % n if loop else f) / 30.0; rot, loc = fn(tt)
        for pb in PB:
            R = DB[pb.name].matrix_local.to_3x3().inverted()
            q = Quaternion()
            for ax, ang in rot.get(pb.name, []): q = Quaternion((R @ Vector(ax)).normalized(), ang) @ q
            pb.rotation_quaternion = q; pb.location = R @ Vector(loc.get(pb.name, (0, 0, 0)))
            pb.keyframe_insert('rotation_quaternion', frame=f, group=pb.name); pb.keyframe_insert('location', frame=f, group=pb.name)
    print('ANIM', name, n, flush=True)
X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
sn = math.sin; TAU = math.tau

if MODE == 'quad':
    V = np.array([v.co[:] for v in me.vertices]); H = HEIGHT; ymin, ymax = V[:, 1].min(), V[:, 1].max(); Ln = ymax - ymin
    feet = V[V[:, 2] < 0.07 * H]; ymed = np.median(feet[:, 1])
    def foot(sg, front):
        f = feet[(feet[:, 0] * sg > 0.01 * H) & ((feet[:, 1] < ymed) if front else (feet[:, 1] >= ymed))]
        return Vector((float(np.median(f[:, 0])), float(np.median(f[:, 1])), 0.03 * H)) if len(f) > 5 else Vector((sg * 0.15 * H, (ymin + 0.25 * Ln) if front else (ymax - 0.25 * Ln), 0.03 * H))
    F = {('L', 1): foot(1, True), ('R', 1): foot(-1, True), ('L', 0): foot(1, False), ('R', 0): foot(-1, False)}
    yf = (F[('L', 1)].y + F[('R', 1)].y) / 2; yb = (F[('L', 0)].y + F[('R', 0)].y) / 2; zs = 0.62 * H
    headV = V[V[:, 1] < ymin + 0.16 * Ln]; hc = Vector(headV.mean(0))
    hips, chest = Vector((0, yb, zs)), Vector((0, yf, zs + 0.04 * H)); spine = (hips + chest) / 2
    neck_end = chest + (hc - chest) * 0.55
    bones = [('hips', hips, spine, None), ('spine', spine, chest, 'hips'), ('chest', chest, neck_end, 'spine'), ('neck', neck_end, hc, 'chest'), ('head', hc, hc + (hc - neck_end).normalized() * 0.15 * Ln, 'neck')]
    for (sd, front), ft in F.items():
        top = Vector((ft.x * 0.85, ft.y, 0.55 * H)); knee = Vector((ft.x, ft.y + (-0.03 if front else 0.04) * Ln, 0.28 * H))
        nm = ('f' if front else 'b') + sd; par = 'chest' if front else 'hips'
        bones += [(f'leg1{nm}', top, knee, par), (f'leg2{nm}', knee, ft, f'leg1{nm}'), (f'paw{nm}', ft, ft + Vector((0, -0.06 * Ln, 0)), f'leg2{nm}')]
    tail = V[V[:, 1] > yb + 0.1 * Ln]
    if len(tail) > 50:
        tip = Vector(tail[tail[:, 1] > np.percentile(tail[:, 1], 95)].mean(0)); t0 = Vector((0, yb + 0.06 * Ln, zs))
        for i in range(3): bones.append((f'tail{i}', t0.lerp(tip, i / 3), t0.lerp(tip, (i + 1) / 3), 'hips' if i == 0 else f'tail{i - 1}'))
    arm_ob, segs = make_rig(bones)
    def gate(V, names):
        G = np.ones((len(V), len(names)), bool)
        for j, n in enumerate(names):
            if n.startswith(('leg', 'paw')):
                sg = 1 if n.endswith('L') else -1; front = n[-2] == 'f'
                G[:, j] = (V[:, 0] * sg > -0.01 * H) & (V[:, 2] < 0.62 * H) & ((V[:, 1] < (yf + yb) / 2) if front else (V[:, 1] > (yf + yb) / 2))
            if n.startswith('tail'): G[:, j] = V[:, 1] > yb
            if n in ('neck', 'head'): G[:, j] = V[:, 1] < yf + 0.05 * Ln
        return G
    skin(arm_ob, segs, 0.07 * H, gate)
    legs = [n for n in segs if n.startswith('leg1')]; ph = {'leg1fL': 0, 'leg1bR': 0, 'leg1fR': math.pi, 'leg1bL': math.pi}
    tails = [n for n in segs if n.startswith('tail')]
    def idle(t):
        w = sn(TAU * t / 2.4); r = {'spine': [(X, 0.02 * w)], 'neck': [(X, 0.05 * w), (Z, 0.06 * sn(TAU * t / 4.8))], 'head': [(X, -0.04 * w)]}
        for i, n in enumerate(tails): r[n] = [(Z, 0.18 * sn(TAU * t / 2.4 - i * 0.7))]
        return r, {'hips': (0, 0, 0.008 * H * w)}
    def walk(t):
        p = TAU * t / 0.9; r = {'neck': [(X, 0.05 * sn(2 * p))], 'head': [(X, -0.03 * sn(2 * p))]}
        for n in legs: a = p + ph[n]; r[n] = [(X, 0.42 * sn(a))]; r['leg2' + n[4:]] = [(X, -0.5 * max(0.0, sn(a + 1.2)))]
        for i, n in enumerate(tails): r[n] = [(Z, 0.22 * sn(p - i * 0.7))]
        return r, {'hips': (0, 0, 0.02 * H * abs(sn(p)))}
    def attack(t):   # rear back, then lunge and snap
        k = min(1, t / 0.3); l = max(0, min(1, (t - 0.3) / 0.15)); b = max(0, min(1, (t - 0.55) / 0.35)); up = k * (1 - l); lunge = l * (1 - b)
        r = {'spine': [(X, 0.12 * up - 0.06 * lunge)], 'neck': [(X, 0.35 * up - 0.45 * lunge)], 'head': [(X, -0.2 * up + 0.3 * lunge)],
             'leg1fL': [(X, -0.5 * up + 0.4 * lunge)], 'leg1fR': [(X, -0.45 * up + 0.35 * lunge)]}
        return r, {'hips': (0, -0.18 * H * lunge, 0.06 * H * up)}
    def hit(t):
        k = sn(math.pi * min(1, t / 0.5)); return {'neck': [(X, 0.3 * k)], 'spine': [(X, 0.08 * k)]}, {'hips': (0, 0.08 * H * k, 0)}
    def death(t):
        k = min(1, t / 1.0) ** 1.5; r = {'hips': [(Y, 1.45 * k)], 'neck': [(X, -0.3 * k)]}
        for n in legs: r[n] = [(X, 0.3 * k)]
        return r, {'hips': (0.15 * H * k, 0, -0.32 * H * k)}
    anim(arm_ob, 'idle', 2.4, idle); anim(arm_ob, 'walk', 0.9, walk); anim(arm_ob, 'attack', 0.9, attack, False); anim(arm_ob, 'hit', 0.5, hit, False); anim(arm_ob, 'death', 1.2, death, False)

if MODE == 'snake':
    # a spine of bones along the body's own centre line, found by walking the surface from the head to the tail tip:
    # vertices the same distance along the surface from the tail form rings round the body, and each ring's centre is
    # a point on the spine. The body then slithers with a wave that runs from the neck to the tail.
    import heapq
    V = np.array([v.co[:] for v in me.vertices]); H = HEIGHT; nV = len(V)
    eye = [i for i, p in enumerate(me.polygons) if me.materials[p.material_index] and 'ojos' in me.materials[p.material_index].name.lower()]
    eyev = list({v for i in eye for v in me.polygons[i].vertices})
    hc = V[eyev].mean(0) if eyev else V[V[:, 2].argmax()]
    adj = [[] for _ in range(nV)]
    for e in me.edges:
        i, j = e.vertices; w = float(np.linalg.norm(V[i] - V[j])); adj[i].append((j, w)); adj[j].append((i, w))
    def walk(src):
        D = np.full(nV, np.inf); D[src] = 0; q = [(0.0, src)]
        while q:
            d, i = heapq.heappop(q)
            if d > D[i]: continue
            for j, w in adj[i]:
                if d + w < D[j]: D[j] = d + w; heapq.heappush(q, (d + w, j))
        return D
    body = np.array([i for i in range(nV) if i not in set(eyev)])
    h0 = body[np.linalg.norm(V[body] - hc, axis=1).argmin()]
    D1 = walk(int(h0)); fin = np.isfinite(D1); tail = int(np.where(fin, D1, -1).argmax())
    D2 = walk(tail); fin = np.isfinite(D2); Lb = D2[fin].max(); s = np.where(fin, D2 / Lb, np.nan)
    # parts not joined to the body (the eyes) take the place of the nearest body vertex
    for i in np.where(~fin)[0]: s[i] = s[fin][np.linalg.norm(V[fin] - V[i], axis=1).argmin()]
    NB = 60; cen = []
    for k in range(NB):
        m = (s >= k / NB) & (s < (k + 1) / NB) & fin
        cen.append(V[m].mean(0) if m.any() else (cen[-1] if cen else V[tail]))
    cen = np.array(cen); cen[1:-1] = (cen[:-2] + cen[1:-1] + cen[2:]) / 3
    def at(u): f = np.clip(u, 0, 1) * (NB - 1); k = min(int(f), NB - 2); return Vector(cen[k] * (1 - (f - k)) + cen[k + 1] * (f - k))
    # u runs from the tail tip (0) to the snout (1); the root sits where the body meets the raised neck
    NT, NN, UR, UH = 10, 4, 0.62, 0.9
    tu = [UR * (1 - i / NT) for i in range(NT + 1)]      # root -> tail
    nu = [UR + (UH - UR) * i / NN for i in range(NN + 1)]  # root -> head
    bones = [('root', at(UR), at(UR - 0.03), None)]
    par = 'root'
    for i in range(NT): n = f'tail{i}'; bones.append((n, at(tu[i]), at(tu[i + 1]), par)); par = n
    par = 'root'
    for i in range(NN): n = 'neck' if i == 0 else f'neck{i}'; bones.append((n, at(nu[i]), at(nu[i + 1]), par)); par = n
    tip = at(1.0); bones.append(('head', at(UH), tip if (tip - at(UH)).length > 0.02 * H else at(UH) + (at(UH) - at(UH - 0.05)), par))
    arm_ob, segs = make_rig(bones)
    # weights along the body by surface distance, not straight-line distance, so touching coils never pull each other
    names = list(segs); su = {'root': UR}
    for i in range(NT): su[f'tail{i}'] = (tu[i] + tu[i + 1]) / 2
    for i in range(NN): su['neck' if i == 0 else f'neck{i}'] = (nu[i] + nu[i + 1]) / 2
    su['head'] = (UH + 1) / 2; U = np.array([su[n] for n in names])
    W = np.exp(-((s[:, None] - U[None]) / 0.045) ** 2); W[:, names.index('head')] = np.where(s > UH, 1, W[:, names.index('head')] * 0.3)
    W[:, names.index('root')] *= 0.6
    K = 3; top = np.argsort(-W, axis=1)[:, :K]; Wt = np.take_along_axis(W, top, 1); Wt /= np.maximum(Wt.sum(1, keepdims=True), 1e-9)
    vg = {n: ob.vertex_groups.new(name=n) for n in names}
    for i in range(nV):
        for k in range(K):
            if Wt[i, k] > 0.01: vg[names[top[i, k]]].add([i], float(Wt[i, k]), 'REPLACE')
    ob.parent = arm_ob; md = ob.modifiers.new('arm', 'ARMATURE'); md.object = arm_ob
    fwd = (Vector(tip) - at(UR)); fwd.z = 0; fwd = fwd.normalized() if fwd.length > 1e-4 else Vector((0, -1, 0)); side = fwd.cross(Vector(Z)).normalized()
    print('RIG snake length', round(Lb, 2), 'root', [round(x, 2) for x in at(UR)], flush=True)
    TN = [f'tail{i}' for i in range(NT)]; NK = ['neck'] + [f'neck{i}' for i in range(1, NN)]
    def wave(t, per, amp, lift=0.0):
        r = {}
        for i, n in enumerate(TN):   # a wave from the root to the tail tip, growing toward the tail
            ph = TAU * (t / per - i / 5.0); a = amp * (0.55 + 0.6 * i / NT)
            r[n] = [(Z, a * sn(ph)), (tuple(side), lift * sn(ph + 1.2))]
        for i, n in enumerate(NK):   # the raised neck answers the body's sway and the head stays steady on the prey
            r[n] = [(Z, -0.5 * amp * sn(TAU * t / per + 1.0 + i * 0.6))]
        r['head'] = [(Z, 0.6 * amp * sn(TAU * t / per + 1.0))]
        return r
    def idle(t):
        r = wave(t, 3.0, 0.05); r['neck'] += [(tuple(side), 0.04 * sn(TAU * t / 1.5))]
        return r, {'root': (0, 0, 0.004 * H * sn(TAU * t / 1.5))}
    def walk(t):
        r = wave(t, 1.2, 0.27, 0.04); return r, {'root': tuple(side * (0.03 * H * sn(TAU * t / 1.2)))}
    def attack(t):
        k = min(1, t / 0.35); l = max(0, min(1, (t - 0.35) / 0.12)); b = max(0, min(1, (t - 0.55) / 0.35)); back = k * (1 - l); st = l * (1 - b)
        r = wave(t, 0.9, 0.06)
        for i, n in enumerate(NK): r[n] = [(tuple(side), (-0.22 * back + 0.26 * st) * (1 - 0.15 * i))]
        r['head'] = [(tuple(side), 0.25 * back - 0.3 * st)]
        for i, n in enumerate(TN[:4]): r[n] = r[n] + [(Z, 0.12 * back * (1 - i / 4))]
        return r, {'root': tuple(fwd * (0.18 * H * st - 0.05 * H * back))}
    def hit(t):
        k = sn(math.pi * min(1, t / 0.5)); r = wave(t, 0.5, 0.15)
        for n in NK: r[n] = [(tuple(side), -0.12 * k)]
        return r, {'root': tuple(fwd * (-0.08 * H * k))}
    def death(t):
        k = min(1, t / 1.0); r = {}
        for i, n in enumerate(TN): r[n] = [(Z, 0.25 * k * sn(i * 1.3 + 0.5) * (1 - 0.6 * k) + 0.1 * k)]
        for i, n in enumerate(NK): r[n] = [(tuple(side), 0.32 * k * (1 + 0.2 * i))]
        r['head'] = [(tuple(side), 0.3 * k), (tuple(fwd), 0.6 * k)]
        return r, {'root': (0, 0, -0.03 * H * k)}
    anim(arm_ob, 'idle', 3, idle); anim(arm_ob, 'walk', 1.2, walk); anim(arm_ob, 'attack', 0.9, attack, False); anim(arm_ob, 'hit', 0.5, hit, False); anim(arm_ob, 'death', 1.2, death, False)

if MODE == 'wasp':
    V = np.array([v.co[:] for v in me.vertices]); H = HEIGHT
    mats = [m.name if m else '' for m in me.materials]; vm = np.zeros(len(V), int)
    for p in me.polygons:
        for v in p.vertices: vm[v] = p.material_index
    # the two wing sheets are the thin materials whose vertices sit to either side of the body
    wing = {}
    for i in range(len(mats)):
        pts = V[vm == i]
        # a wing is a small part (a few percent of the mesh) that sits well off to one side of the body's midline
        if len(pts) and len(pts) < 0.15 * len(V) and abs(pts[:, 0].mean()) > 0.08 * (V[:, 0].max() - V[:, 0].min()): wing[i] = 'wingL' if pts[:, 0].mean() > 0 else 'wingR'
    body = V[~np.isin(vm, list(wing))]; ymin, ymax = body[:, 1].min(), body[:, 1].max(); Ln = ymax - ymin
    wl = V[np.isin(vm, list(wing))]; th = Vector((0, float(np.median(wl[:, 1])) if len(wl) else ymin + 0.4 * Ln, float(np.median(body[:, 2]))))
    tip = Vector((0, ymax, th.z - 0.05 * Ln))
    bones = [('root', th, th + Vector((0, -0.2 * Ln, 0)), None), ('abdomen', th + Vector((0, 0.08 * Ln, 0)), tip, 'root')]
    for i, n in wing.items():
        pts = V[vm == i]; far = Vector(pts[np.abs(pts[:, 0]).argmax()]); bones.append((n, Vector((0.02 * Ln * (1 if n == 'wingL' else -1), th.y, th.z + 0.03 * Ln)), far, 'root'))
    arm_ob, segs = make_rig(bones)
    def gate(V, names):
        G = np.ones((len(V), len(names)), bool)
        for j, n in enumerate(names):
            if n.startswith('wing'): G[:, j] = False
            if n == 'abdomen': G[:, j] = V[:, 1] > th.y + 0.05 * Ln
        return G
    forced = {int(i): wing[vm[i]] for i in range(len(V)) if vm[i] in wing}
    skin(arm_ob, segs, 0.12 * Ln, gate, forced)
    def flap(t, amp=0.6): w = amp * (1 if int(round(t * 30)) % 2 else -1); return {'wingL': [(Y, w)], 'wingR': [(Y, -w)]}
    def idle(t):
        r = flap(t); r['abdomen'] = [(X, 0.06 * sn(TAU * t / 1.0))]; return r, {'root': (0, 0, 0.05 * H * sn(TAU * t / 1.4))}
    def attack(t):
        k = sn(math.pi * min(1, t / 0.8)); r = flap(t); r['abdomen'] = [(X, -0.9 * k)]; r['root'] = [(X, 0.25 * k)]; return r, {'root': (0, -0.3 * H * k, -0.15 * H * k)}
    def hit(t): k = sn(math.pi * min(1, t / 0.5)); r = flap(t, 0.3); r['root'] = [(X, -0.3 * k)]; return r, {'root': (0, 0.15 * H * k, 0)}
    def death(t):
        k = min(1, t / 0.9) ** 2; r = {'root': [(Y, 2.6 * k)], 'wingL': [(Y, 0.5 * k)], 'wingR': [(Y, -0.5 * k)], 'abdomen': [(X, 0.4 * k)]}
        return r, {'root': (0, 0, -(LIFT * 0.92) * k)}
    anim(arm_ob, 'idle', 2.8, idle); anim(arm_ob, 'walk', 2.8, idle); anim(arm_ob, 'attack', 0.8, attack, False); anim(arm_ob, 'hit', 0.5, hit, False); anim(arm_ob, 'death', 1.0, death, False)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_skins=MODE != 'static', export_animations=MODE in ('quad', 'snake', 'wasp'), export_animation_mode='ACTIONS', export_force_sampling=True,
    export_image_format='JPEG', export_jpeg_quality=86, export_apply=False)
print('DONE', OUT, flush=True)
