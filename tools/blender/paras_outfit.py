# Killer Paras, PR 1 stage B: dresses the MPFB body from paras_body.py, rigs the cloth, bakes three 2K texture sets
# and exports the game hero (assets/world/models/ninja-armored.glb, same skeleton names, materials and animations).
#   Look (docs/ART_DIRECTION.md): an ancient Indian / Persian warrior-assassin. Linen tunic, charcoal trousers, a long
#   sleeveless indigo coat with gold-thread borders whose four tails swing on spring bones, a lowered hood, a maroon
#   sash, worn leather bracers, wrapped boots and a baldric, etched steel on the left shoulder, the throat and the half-mask
#   (with a blue lightning line), dark hair tied back with a glowing blue streak, and the katana sheathed across the back.
# Budget: under 20k triangles, three 2K texture sets. Usage: python paras_outfit.py -- body.blend out_dir [size]
import bpy, bmesh, math, sys, os, random
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hero_rig
from hero_rig import add_animations_v2

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
IN = args[0] if args else '/tmp/mp/body.blend'; OUT = args[1] if len(args) > 1 else '/tmp/mp/hero'; SIZE = int(args[2]) if len(args) > 2 else 2048
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=IN)
scn = bpy.context.scene; scn.render.fps = 30
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 16
body = bpy.data.objects['Body']; rig = bpy.data.objects['Rig']
BN = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in rig.data.bones}
EYE = [(Vector(e[:3]), e[3]) for e in body['eyes']]   # left, right: centre and radius
R = random.Random(11)

# ---------- helpers ----------
REGIONS = ['body', 'armor', 'head']; MAT = {}; parts = []   # (object, weighting): 'KEEP', 'XFER', a bone name or a spring chain
def mat(region, mtype):
    k = f'{region}.{mtype}'
    if k not in MAT: MAT[k] = bpy.data.materials.new(k)
    return MAT[k]
def act(): return bpy.context.active_object
def activate(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def apply_mods(o):
    activate(o)
    for md in list(o.modifiers):
        if md.type != 'ARMATURE': bpy.ops.object.modifier_apply(modifier=md.name)
def paint(o, tint, trim=None):
    """Per-vertex tint (base colour the bake shader uses) and a trim mask (gold-thread embroidery on cloth)."""
    me = o.data
    for nm in ('tint', 'trim'):
        if nm not in me.color_attributes: me.color_attributes.new(nm, 'FLOAT_COLOR', 'POINT')
    tc, tr = me.color_attributes['tint'], me.color_attributes['trim']
    for v in me.vertices:
        tc.data[v.index].color = (*tint, 1.0)
        t = trim(o.matrix_world @ v.co) if trim else 0.0
        tr.data[v.index].color = (t, t, t, 1.0)
def finish(o, mtype, weighting, mods=(), region='body', tint=(0.5, 0.5, 0.5), trim=None, smooth=True):
    for kind, kw in mods:
        md = o.modifiers.new(kind, kind)
        for k, v in kw.items(): setattr(md, k, v)
    apply_mods(o)
    for nm in ('UVMap', 'strand'):   # every part carries both UV sets, so the join keeps the hair cards' strand UVs
        if nm not in o.data.uv_layers: o.data.uv_layers.new(name=nm)
    o.data.materials.clear(); o.data.materials.append(mat(region, mtype))
    for p in o.data.polygons: p.use_smooth = smooth
    paint(o, tint, trim); parts.append((o, weighting)); return o
SOLID = lambda t, off=1.0: ('SOLIDIFY', dict(thickness=t, offset=off, use_even_offset=True))
BEVEL = lambda w, s=2: ('BEVEL', dict(width=w, segments=s, limit_method='ANGLE', angle_limit=math.radians(35)))
SUB = lambda n: ('SUBSURF', dict(levels=n, render_levels=n))
DEC = lambda r: ('DECIMATE', dict(ratio=r))
def seg_cone(a, b, r1, r2, verts=16):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=d.length, location=(a + b) / 2)
    o = act(); o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    activate(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); return o
def surface(name, fn, nu, nv, center):
    bm = bmesh.new(); V = [[bm.verts.new(fn(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            f = bm.faces.new((V[i][j], V[i + 1][j], V[i + 1][j + 1], V[i][j + 1])); f.normal_update()
            c = f.calc_center_median()
            if f.normal.dot(c - Vector(center(c))) < 0: f.normal_flip()
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o); return o
def strip(name, pts, width, side, twist=0.0, taper=0.6, rows=5):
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

# the full body stays untouched as the source of skin weights and surface projection
src = body.copy(); src.data = body.data.copy(); scn.collection.objects.link(src); src.name = 'BodySrc'
for m in list(src.modifiers): src.modifiers.remove(m)
bm0 = bmesh.new(); bm0.from_mesh(src.data); bm0.normal_update(); bvh = BVHTree.FromBMesh(bm0)
def on_body(p, lift):
    loc, nrm, _, _ = bvh.find_nearest(Vector(p)); return loc + nrm * lift
def dist_out(c, d, tree=None):   # distance from c along d to the outside of the body (0 if it starts outside)
    hit = (tree or bvh).ray_cast(c + d * 0.4, -d, 0.4)
    return 0.4 - hit[3] if hit[0] else 0.0
def loft(name, stations, n, push, cap_end=True, tree=None):
    """A closed tube round the body: at each (centre, axis) station, rays go out round the axis to the skin."""
    bm = bmesh.new(); rings = []
    for c, ax in stations:
        ax = ax.normalized(); u = ax.cross(Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))).normalized(); w = ax.cross(u)
        ring = []
        for k in range(n):
            a = k / n * math.tau; d = (u * math.cos(a) + w * math.sin(a)).normalized(); p = c + d * (dist_out(c, d, tree) + push)
            p.z = max(p.z, 0.004); ring.append(bm.verts.new(p))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(n): bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))
    if cap_end: bm.faces.new(rings[-1]); bm.faces.new(rings[0][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o); return o
gi = {g.index: g.name for g in body.vertex_groups}
DOM = []
for v in body.data.vertices:
    ws = [(g.weight, gi[g.group]) for g in v.groups if not gi[g.group].startswith('mask_')]
    DOM.append(max(ws)[1] if ws else 'hips')
MASKG = {gi[g.group] for v in body.data.vertices for g in v.groups if gi[g.group].startswith('mask_')}
def in_mask(v, name): return any(gi[g.group] == 'mask_' + name and g.weight > 0.5 for g in v.groups)
TORSO = {'hips', 'spine', 'chest'}; ARMU = {'upperarm.L', 'upperarm.R'}; ARMF = {'forearm.L', 'forearm.R'}
LEGU = {'thigh.L', 'thigh.R'}; LEGL = {'shin.L', 'shin.R'}; FOOT = {'foot.L', 'foot.R'}
def along(co, bone):   # 0 at the bone's head, 1 at its tail
    h, t = BN[bone]; d = t - h; return (co - h).dot(d) / d.length_squared
SH_Z = BN['upperarm.L'][0].z; NECK_Z = BN['neck'][0].z; KNEE_Z = BN['shin.L'][0].z; HIP_Z = BN['thigh.L'][0].z
CHIN_Z = min(v.co.z for i, v in enumerate(body.data.vertices) if DOM[i] == 'head' and v.co.y < -0.08 and abs(v.co.x) < 0.02)
EYE_Z = EYE[0][0].z

def shell(name, keep, push, flare=lambda co: 0.0, edge_push=None):
    """A garment made from a copy of the body's own surface (so it keeps the skin weights), pushed out along normals."""
    me = src.data.copy(); o = bpy.data.objects.new(name, me); scn.collection.objects.link(o)
    for vg in src.vertex_groups: o.vertex_groups.new(name=vg.name)
    bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep(v.index, v.co, DOM[v.index])], context='VERTS')
    bm.normal_update()
    for v in bm.verts: v.co += v.normal * (edge_push if edge_push is not None and v.is_boundary else push + flare(v.co))
    for _ in range(8):   # smooth the cut edges: deleting whole faces leaves a stair-stepped hem
        new = {}
        for v in bm.verts:
            if not v.is_boundary: continue
            nb = [e.other_vert(v) for e in v.link_edges if e.is_boundary]
            if len(nb) == 2: new[v] = v.co * 0.4 + (nb[0].co + nb[1].co) * 0.3
        for v, c in new.items(): v.co = c
    bm.to_mesh(me); bm.free()
    for g in list(o.vertex_groups):
        if g.name.startswith('mask_'): o.vertex_groups.remove(g)
    return o

# ---------- spring chains: four coat tails, two sash ends and the ponytail ----------
WAIST_Z = 1.06
def ell(z, a, rx, ry, cy=0.005): return Vector((math.cos(a) * rx, cy + math.sin(a) * ry, z))
TAIL = {'coatf.L': (-1.45, -0.42), 'coatb.L': (0.3, 1.4), 'coatb.R': (1.74, 2.84), 'coatf.R': (-2.72, -1.69)}   # angle ranges (rad, +y is the back)
TUNIC = {'tunicf.C': (-math.pi / 2 - 0.62, -math.pi / 2 + 0.62), 'tunicb.C': (math.pi / 2 - 0.68, math.pi / 2 + 0.68)}
TAIL_TOP, TAIL_BOT = HIP_Z + 0.02, KNEE_Z - 0.09
tb = bmesh.new(); tb.from_mesh(src.data); tb.verts.ensure_lookup_table()
bmesh.ops.delete(tb, geom=[v for v in tb.verts if DOM[v.index] not in TORSO | LEGU], context='VERTS')
torsotree = BVHTree.FromBMesh(tb)
HUG = {}
def hug(a):   # the coat's own radius round the hips at this angle, so the skirt grows out of it without a step
    k = round(a, 3)
    if k not in HUG:
        c = Vector((0, 0.005, TAIL_TOP)); d = Vector((math.cos(a), math.sin(a), 0)); HUG[k] = dist_out(c, d, torsotree) + 0.026
    return HUG[k]
def skirt_pt(a, v, flare, drop, inset=0.0):
    z = TAIL_TOP + (TAIL_BOT - TAIL_TOP + drop) * v
    return Vector((math.cos(a), math.sin(a), 0)) * (hug(a) - inset + 0.004 + flare * v ** 1.4) + Vector((0, 0.005, z))
SPRING = {}
for c, (a0, a1) in TAIL.items():
    am = (a0 + a1) / 2
    SPRING[c] = ('hips', [tuple(skirt_pt(am, k / 3, 0.125, -0.035 * (c[4] == 'b')) + Vector((0, 0, 0))) for k in range(4)])
for c, (a0, a1) in TUNIC.items():   # the tunic's own skirt, under the coat, covering the gaps front and back
    am = (a0 + a1) / 2
    SPRING[c] = ('hips', [tuple(skirt_pt(am, k / 3, 0.06, 0.07 if c[5] == 'f' else 0.04, 0.02)) for k in range(4)])
SASH_ROOT = on_body((0.12, -0.2, WAIST_Z - 0.02), 0.05)
SPRING['sash.L'] = ('hips', [tuple(SASH_ROOT + Vector((0.01 * k, -0.012 * k, -0.11 * k))) for k in range(4)])
SPRING['sash.R'] = ('hips', [tuple(SASH_ROOT + Vector((0.045 + 0.008 * k, -0.01 * k, -0.1 * k))) for k in range(4)])
TIE = Vector((0, BN['head'][0].y + 0.105, EYE_Z + 0.035))
SPRING['hair.C'] = ('head', [tuple(TIE + Vector((0, 0.03 * k, -0.1 * k))) for k in range(4)])
hero_rig.SPRING.clear(); hero_rig.SPRING.update(SPRING)
chain_bones = hero_rig.chain_bones
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT'); eb = rig.data.edit_bones
for c, (parent, pts) in SPRING.items():
    prev = parent
    for i, n in enumerate(chain_bones(c)):
        b = eb.new(n); b.head = pts[i]; b.tail = pts[i + 1]; b.parent = eb[prev]; b.use_connect = i > 0; b.align_roll(Vector((1, 0, 0))); prev = n
bpy.ops.object.mode_set(mode='OBJECT')
HEAD_BONES = {'head', 'neck'} | set(chain_bones('hair.C'))
def chain_weights(o, chain):
    pts = [Vector(p) for p in SPRING[chain][1]]; bones = chain_bones(chain); parent = SPRING[chain][0]; W = {}
    for v in o.data.vertices:
        best = None
        for i in range(len(pts) - 1):
            a, b = pts[i], pts[i + 1]; d = b - a; f = max(0.0, min(1.0, (v.co - a).dot(d) / d.length_squared))
            dist = (a + d * f - v.co).length
            if best is None or dist < best[0]: best = (dist, i + f)
        s = best[1]; w = {bn: max(0.0, 1 - abs(s - (i + 0.5))) for i, bn in enumerate(bones)}
        if s < 0.5: w = {parent: 1 - s * 2, bones[0]: s * 2}   # the top row stays sewn to the parent
        if s > len(bones) - 0.5: w = {bones[-1]: 1.0}
        tot = sum(w.values()) or 1
        for bn, x in w.items():
            if x > 0: W.setdefault(bn, []).append((v.index, x / tot))
    return W

# ---------- trousers, tunic, coat, hood and sash: shells of the body ----------
LINEN, CHAR, INDIGO, MAROON, GOLD = (0.6, 0.53, 0.41), (0.12, 0.11, 0.1), (0.05, 0.06, 0.12), (0.3, 0.035, 0.045), (0.6, 0.43, 0.14)
LEATHER, LEATHER2, STEEL = (0.17, 0.105, 0.065), (0.27, 0.19, 0.12), (0.5, 0.5, 0.53)
tr = shell('trousers', lambda i, c, d: (d in LEGU | LEGL or (d == 'hips' and c.z < HIP_Z + 0.07)) and c.z > 0.2, 0.01,
           lambda c: 0.016 * math.exp(-((c.z - 0.42) / 0.16) ** 2))
finish(tr, 'cloth', 'KEEP', [DEC(0.32)], tint=CHAR)
tunic = shell('tunic', lambda i, c, d: (d in TORSO and c.z > HIP_Z - 0.06) or (d in LEGU and c.z > HIP_Z - 0.05) or (d == 'neck' and c.z < NECK_Z + 0.03)
              or (d in ARMU) or (d in ARMF and along(c, 'forearm.L' if c.x > 0 else 'forearm.R') < 0.93), 0.011,
              lambda c: 0.012 * max(0.0, HIP_Z + 0.05 - c.z) / 0.2)
finish(tunic, 'cloth', 'KEEP', [DEC(0.25)], tint=LINEN, trim=lambda c: 1.0 if c.z > NECK_Z - 0.005 else 0.0)
def coat_keep(i, c, d):
    if d not in TORSO and not (d in ARMU and c.z > SH_Z - 0.035): return False
    if c.z < HIP_Z - 0.02: return False
    if c.y < -0.02 and abs(c.x) < 0.045 + max(0.0, c.z - 1.33) * 0.55: return False   # open front, V at the neck
    if abs(c.x) > 0.165 and c.z < SH_Z - 0.06 and d != 'hips': return False          # armholes
    return c.z < NECK_Z + 0.01
coat = shell('coat', coat_keep, 0.026, lambda c: 0.006 * max(0.0, 1.1 - c.z) / 0.12)
edge = lambda c: 1.0 if (c.y < -0.02 and abs(c.x) < 0.085 + max(0.0, c.z - 1.33) * 0.55) or c.z < HIP_Z + 0.01 else 0.0
finish(coat, 'cloth', 'KEEP', [DEC(0.4)], tint=INDIGO, trim=edge)
for c, (a0, a1) in TAIL.items():   # the four tails, each a curved panel growing smoothly out of the coat at the hips
    def fn(u, v, a0=a0, a1=a1, c=c): return skirt_pt(a0 + (a1 - a0) * u, v, 0.125, -0.035 * (c[4] == 'b'))
    o = surface(c, fn, 7, 9, lambda p: Vector((0, 0.005, p.z)))
    hem = lambda p, c=c: 1.0 if p.z < TAIL_BOT + 0.045 - 0.035 * (c[4] == 'b') else 0.0
    finish(o, 'cloth', c, [SOLID(0.007)], tint=INDIGO, trim=hem)
for c, (a0, a1) in TUNIC.items():   # the longer cream tunic hem, front and back
    drop = 0.07 if c[5] == 'f' else 0.04
    def fn(u, v, a0=a0, a1=a1, drop=drop): return skirt_pt(a0 + (a1 - a0) * u, v, 0.06, drop, 0.02)
    o = surface(c, fn, 8, 8, lambda p: Vector((0, 0.005, p.z)))
    hem = lambda p, drop=drop: 1.0 if p.z < TAIL_BOT + drop + 0.035 else 0.0
    finish(o, 'cloth', c, [SOLID(0.005)], tint=LINEN, trim=hem)
def hood_fn(u, v):   # a lowered hood bunched round the neck, open at the front
    a = -0.5 * math.pi + 0.45 + u * (2 * math.pi - 0.9); back = max(0.0, math.sin(a))
    r = 0.105 + 0.05 * v + 0.05 * back * v; z = NECK_Z + 0.035 - 0.07 * v - 0.06 * back * v
    return Vector((math.cos(a) * r, BN['neck'][0].y + 0.02 + math.sin(a) * r * 0.95, z))
hood = surface('hood', hood_fn, 20, 4, lambda p: Vector((0, BN['neck'][0].y + 0.02, p.z + 0.1)))
finish(hood, 'cloth', 'XFER', [SOLID(0.012)], tint=INDIGO, trim=lambda c: 1.0 if c.z > NECK_Z + 0.02 else 0.0)
sash = shell('sash', lambda i, c, d: d in TORSO and WAIST_Z - 0.045 < c.z < WAIST_Z + 0.045, 0.036)
finish(sash, 'accent', 'KEEP', [DEC(0.5)], tint=MAROON)
for c, w in (('sash.L', 0.07), ('sash.R', 0.06)):
    o = strip(c, SPRING[c][1], w, (1, -0.2, 0), 0.25 if c.endswith('L') else -0.3, 0.3)
    finish(o, 'accent', c, [SOLID(0.004)], tint=MAROON, trim=lambda p: 1.0 if p.z < SPRING[c][1][-1][2] + 0.03 else 0.0)

# ---------- leather: bracers with straps, wrapped boots, a belt and the baldric ----------
for s, x in (('L', 1), ('R', -1)):
    fa = f'forearm.{s}'
    br = shell('bracer' + s, lambda i, c, d, fa=fa: d == fa and 0.3 < along(c, fa) < 0.97, 0.024, lambda c, fa=fa: 0.01 * (1 - along(c, fa)), edge_push=0.006)   # ends rolled in to the arm: no open tube
    finish(br, 'leather', 'KEEP', [DEC(0.5), SOLID(0.004)], tint=LEATHER)
    for t in (0.42, 0.62, 0.84):
        band = shell('strap', lambda i, c, d, fa=fa, t=t: d == fa and abs(along(c, fa) - t) < 0.06, 0.03 + 0.01 * (1 - t))
        finish(band, 'leather', 'KEEP', [SOLID(0.003)], tint=LEATHER2)
    plate = shell('vambrace', lambda i, c, d, fa=fa, x=x: d == fa and 0.35 < along(c, fa) < 0.92 and (c - BN[fa][0]).x * x > 0.012, 0.038)
    finish(plate, 'armor', 'KEEP', [DEC(0.3), SOLID(0.004)], region='armor', tint=STEEL)
for s_ in 'LR':   # boots: a leg tube down the shin and a foot from heel to toe, smooth over the toes
    kh, an = BN[f'shin.{s_}']; ft = BN[f'foot.{s_}'][1]
    lb = bmesh.new(); lb.from_mesh(src.data); lb.verts.ensure_lookup_table()
    bmesh.ops.delete(lb, geom=[v for v in lb.verts if DOM[v.index] not in (f'shin.{s_}', f'foot.{s_}')], context='VERTS')
    legtree = BVHTree.FromBMesh(lb)
    leg = [(an.lerp(kh, t), kh - an) for t in (0.0, 0.08, 0.16, 0.26, 0.38, 0.5, 0.6)][::-1]
    o = loft('boot', leg, 18, 0.012, cap_end=False, tree=legtree); finish(o, 'leather', 'XFER', [], tint=LEATHER)
    heel = an + Vector((0, 0.045, -0.035)); fd = ft - heel
    foot = [(heel.lerp(ft, t) + Vector((0, 0, 0.012 * (1 - t))), fd) for t in (0.02, 0.2, 0.42, 0.62, 0.8, 0.93)]
    o = loft('boot', foot, 16, 0.009, tree=legtree); finish(o, 'leather', 'XFER', [], tint=LEATHER)
for z in (0.12, 0.17, 0.22, 0.27, 0.32):   # cloth wraps over the boot
    w = shell('wrap', lambda i, c, d, z=z: d in LEGL and abs(c.z - z - 0.02 * math.sin(math.atan2(c.y, c.x))) < 0.028, 0.019)
    finish(w, 'leather', 'KEEP', [DEC(0.45), SOLID(0.003)], tint=LEATHER2)
belt = shell('belt', lambda i, c, d: d in TORSO | {'thigh.L', 'thigh.R'} and abs(c.z - (HIP_Z + 0.025)) < 0.018 and c.z > HIP_Z - 0.01, 0.034)
finish(belt, 'leather', 'KEEP', [DEC(0.5), SOLID(0.004)], tint=LEATHER)
def bodyline(pts, lift):
    out = []
    for a, b in zip(pts, pts[1:]):
        for k in range(6): out.append(on_body(Vector(a).lerp(Vector(b), k / 6), lift))
    out.append(on_body(pts[-1], lift)); return out
def strand(name, pts, width, ref, rows=2, tipw=0.04):
    """A hair strand: pointed at both ends, widest a third of the way along, lying flat on the head. Hair cards
    (tipw > 0.04) taper less, because the strand mask gives them their fine tips; their second UV set runs u across
    the card and v from root (0) to tip (1)."""
    P = [Vector(p) for p in pts]; bm = bmesh.new(); rowsV = []; n = len(P); UVV = {}
    for k, p in enumerate(P):
        t = k / (n - 1); w = width * max(tipw, min(1.0, 3.0 * t + 0.3) * (1.0 - t) ** (0.8 if tipw < 0.1 else 0.35)) / 2   # a soft root, widest a third along, a fine point
        fwd = (P[min(k + 1, n - 1)] - P[max(k - 1, 0)]).normalized(); side = fwd.cross((p - ref).normalized()).normalized()
        rowsV.append((bm.verts.new(p - side * w), bm.verts.new(p + side * w))); UVV[rowsV[-1][0]] = (0.0, t); UVV[rowsV[-1][1]] = (1.0, t)
    bm.loops.layers.uv.new('UVMap'); suv = bm.loops.layers.uv.new('strand')
    for a, b in zip(rowsV, rowsV[1:]):
        f = bm.faces.new((a[0], a[1], b[1], b[0])); f.normal_update()
        if f.normal.dot(f.calc_center_median() - ref) < 0: f.normal_flip()
        for l in f.loops: l[suv].uv = UVV[l.vert]
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o); return o
bal = bodyline([(-0.13, -0.2, SH_Z + 0.03), (-0.02, -0.25, 1.32), (0.12, -0.22, WAIST_Z + 0.01)], 0.045)
o = strip('baldric', bal, 0.045, (1, 0, 0.6), 0.0, 0.0, rows=2); finish(o, 'leather', 'XFER', [SOLID(0.006)], tint=LEATHER)
balb = bodyline([(-0.13, 0.2, SH_Z + 0.03), (0.0, 0.25, 1.3), (0.14, 0.2, WAIST_Z + 0.01)], 0.045)
o = strip('baldric_b', balb, 0.045, (1, 0, 0.6), 0.0, 0.0, rows=2); finish(o, 'leather', 'XFER', [SOLID(0.006)], tint=LEATHER)

# ---------- etched steel: a layered left pauldron, a throat guard and the half-mask ----------
def plate(name, fn, nu, nv, center, bone='KEEP'):
    o = surface(name, fn, nu, nv, center); return o
SHC = BN['upperarm.L'][0] + Vector((-0.01, 0.0, 0.025))
for k, (e0, e1, gap) in enumerate(((0.0, 0.62, 0.03), (0.5, 0.92, 0.036), (0.82, 1.18, 0.042))):   # three overlapping lames down the shoulder
    def fn(u, v, e0=e0, e1=e1, gap=gap):
        az = -1.25 + 2.5 * u; el = e0 + (e1 - e0) * v          # around the arm (front to back), down from the top
        d = Vector((math.sin(el), math.sin(az) * math.cos(el) * 0.9, math.cos(az) * math.cos(el))).normalized()
        d = Vector((d.x * 0.8 + 0.2, d.y, d.z)).normalized()
        return SHC + d * (dist_out(SHC, d) + gap)
    pd = surface('pauldron', fn, 10, 4, lambda p: SHC)
    finish(pd, 'armor', 'XFER', [SOLID(0.005)], region='armor', tint=STEEL)
NC = Vector((0, BN['neck'][0].y + 0.005, NECK_Z - 0.035))
def gfn(u, v):   # a crescent throat guard over the front of the collar
    a = -1.05 + 2.1 * u; z = NC.z + 0.015 - 0.05 * v * (1 - 0.5 * abs(math.sin(a * 1.2))); c = Vector((NC.x, NC.y, z))
    d = Vector((math.sin(a), -math.cos(a), -0.25 * v)).normalized(); return c + d * (dist_out(c, d) + 0.04 + 0.006 * v)
gorget = surface('gorget', gfn, 16, 3, lambda p: NC)
finish(gorget, 'armor', 'XFER', [SOLID(0.005)], region='armor', tint=STEEL)
MASK_TOP = EYE_Z - 0.03
HCa = Vector((0, BN['head'][0].y + 0.01, 0))
def mfn(u, v, lift=0.008):
    a = -1.25 + 2.5 * u; z = CHIN_Z - 0.014 + (MASK_TOP - 0.006 * abs(2 * u - 1) ** 2 * 3 - CHIN_Z + 0.014) * v
    c = Vector((HCa.x, HCa.y, z)); d = Vector((math.sin(a), -math.cos(a), 0)).normalized()
    return c + d * (dist_out(c, d) + lift)
mask = surface('mask', mfn, 20, 7, lambda p: Vector((HCa.x, HCa.y, p.z)))
finish(mask, 'armor', 'head', [SOLID(0.003)], region='head', tint=STEEL)
def mask_keep(i, c, d):   # skin well inside the mask is never seen
    return d == 'head' and CHIN_Z + 0.012 < c.z < MASK_TOP - 0.014 and c.y < EYE[0][0].y + 0.035 and abs(c.x) < 0.055
# (no glowing line on the mask: in close-ups it read as strands poking through the steel)

# ---------- eyes, brows and hair ----------
for (c, r), sx in zip(EYE, (1, -1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=r * 0.97, location=c + Vector((0, 0.0012, 0))); o = act()
    finish(o, 'eye', 'head', region='head', tint=(0.86, 0.84, 0.8))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=r * 0.58, location=c + Vector((0.0008 * sx, -r * 0.82 + 0.0012, -0.0012))); o = act()
    o.scale = (1, 0.45, 1); activate(o); bpy.ops.object.transform_apply(scale=True)
    finish(o, 'iris', 'head', region='head', tint=(0.2, 0.1, 0.035))
    cl = c + Vector((-0.0035 + 0.0008 * sx, -r * 1.04 + 0.0012, 0.0028)); bpy.ops.mesh.primitive_uv_sphere_add(segments=6, ring_count=4, radius=0.0016, location=cl); o = act()
    finish(o, 'spark', 'head', region='head', tint=(1.0, 1.0, 1.0))   # catchlight: shown bright in the game
    up = []   # the upper lid edge: for each column, the highest point where the eyeball shows in front of the skin
    for k in range(9):
        x = c.x + sx * r * (-0.92 + 1.84 * k / 8); best = None
        for j in range(40):
            z = c.z + r * (1.0 - j / 40.0); dx, dz = x - c.x, z - c.z; rr = (r * 0.99) ** 2 - dx * dx - dz * dz
            if rr <= 0: continue
            ye = c.y - 0.001 - math.sqrt(rr); hit = bvh.ray_cast(Vector((x, c.y - 0.1, z)), Vector((0, 1, 0)), 0.2)
            if hit[0] is None or ye < hit[0].y - 0.0002: best = Vector((x, min(ye, hit[0].y if hit[0] else ye), z)); break
        if best: up.append(best)
    if len(up) >= 3:
        lash = [p + Vector((0, -0.0007, 0.0003)) for p in up]   # right on the lid edge, no gap
        lash.append(lash[-1] + Vector((0.004 * sx, 0.002, 0.0025)))   # a short wing at the outer corner
        crease = [on_body(p + Vector((0, 0, 0.0055 + 0.002 * math.sin(math.pi * k / max(1, len(lash) - 1)))), 0.0006) for k, p in enumerate(lash[:-1])]
        oc = strip('crease', crease, 0.0013, (0, 0.2, 1), 0.0, 0.3, rows=1); finish(oc, 'hair', 'head', [], region='head', tint=(0.09, 0.05, 0.04))
        o = strip('lash', lash, 0.0019, (0, 0.3, 1), 0.0, -0.9, rows=1)
        for f in o.data.polygons:
            if f.normal.y > 0: f.flip()
        finish(o, 'hair', 'head', [SOLID(0.0008)], region='head', tint=(0.008, 0.007, 0.01))
    def front(x, z, lift):   # the skin seen from straight in front, so the brow sits on the brow ridge and not down on the lid
        hit = bvh.ray_cast(Vector((x, -0.4, z)), Vector((0, 1, 0)), 0.6); return hit[0] + hit[1] * lift
    brow = []
    for k in range(9):   # inner end low and close to the nose, rising to a sharp outer tail: a fierce, focused line
        t = k / 8; x = c.x + sx * (-0.022 + 0.05 * t); z = c.z + r + 0.0075 + 0.011 * math.sin(min(1.0, t * 1.25) * math.pi / 2) - 0.003 * max(0.0, t - 0.8) / 0.2
        brow.append(front(x, z, 0.0016))
    o = strand('brow', brow, 0.0085, Vector((c.x * 0.5, c.y + 0.07, c.z)), rows=1)
    for v in o.data.vertices: v.co = front(v.co.x, v.co.z, 0.0016)   # every vertex sits just on the skin
    finish(o, 'hair', 'head', [], region='head', tint=(0.006, 0.005, 0.007))   # lies flat on the skin
HC = Vector((0, BN['head'][0].y + 0.005, EYE_Z + 0.03))   # rough centre of the skull
HAIRLINE = lambda x: EYE_Z + 0.046 + 0.9 * x * x   # the new, lower hairline, rising a little at the temples
capk = lambda i, c, d: in_mask(body.data.vertices[i], 'scalp') or (d == 'head' and c.z > EYE_Z + 0.05 and c.y > EYE[0][0].y + 0.05) or (d == 'head' and c.z > HAIRLINE(c.x) and abs(c.x) < 0.095)
cap = shell('haircap', capk, 0.011, lambda c: 0.006 * max(0.0, c.y - EYE[0][0].y - 0.08) / 0.1, edge_push=0.0015)
finish(cap, 'hair', 'KEEP', [DEC(0.5)], region='head', tint=(0.016, 0.011, 0.008))   # same dark brown as the strands
sg = body.vertex_groups['mask_scalp'].index
scalp_set = {v.index for v in body.data.vertices if any(g.group == sg and g.weight > 0.5 for g in v.groups)}
edge_pts = []
for e in body.data.edges:
    a, b = e.vertices
    if (a in scalp_set) != (b in scalp_set):
        p = body.data.vertices[a if a in scalp_set else b].co
        if p.y < HC.y + 0.02 and p.z > EYE_Z + 0.02: edge_pts.append(p.copy())
edge_pts.sort(key=lambda p: math.atan2(p.x, -(p.y - HC.y)))
DARK, BLUE_D = (0.016, 0.011, 0.008), (0.02, 0.12, 0.6)
picks = [edge_pts[int(k * (len(edge_pts) - 1) / 13)] for k in range(14)]
for k, st in enumerate(picks):   # broad, soft swept-back strands lying close on the cap, starting a little behind the hairline
    end = TIE + Vector((st.x * 0.2, 0.0, 0.004)); t0 = 0.06
    pts = [on_body(st.lerp(end, t) + (st.lerp(end, t) - HC).normalized() * 0.02, 0.01135 + 0.0005 * (k % 2) + 0.0008 * math.sin(t * math.pi)) for t in [t0 + (1 - t0) * i / 8 for i in range(9)]]
    o = strand('hair', pts, 0.042, HC, tipw=0.3); finish(o, 'strand', 'XFER', [], region='head', tint=DARK)
for j, x0 in enumerate((0.018, 0.026, 0.034, 0.042)):   # the blue streak: a few thin strands woven into the dark hair
    st = min(edge_pts, key=lambda p: abs(p.x - x0) + 0.5 * abs(p.z - (EYE_Z + 0.08)))
    end = TIE + Vector((0.006 + 0.003 * j, 0.0, 0.004))
    pts = [on_body(st.lerp(end, t) + (st.lerp(end, t) - HC).normalized() * 0.02, 0.0121 + 0.0006 * math.sin(t * math.pi)) for t in [0.04 + 0.96 * i / 8 for i in range(9)]]
    o = strand('streak', pts, 0.016, HC, tipw=0.3); finish(o, 'strand', 'XFER', [], region='head', tint=BLUE_D, trim=(lambda co: 1.0) if j in (1, 2) else None)   # one continuous blue lock, its middle strands glowing
for k in range(20):   # side-swept bangs in two layers falling over the forehead, the tips at uneven lengths above the brows
    x0 = -0.058 + 0.116 * (k // 2) / 9 + 0.006 * (k % 2); a = Vector((x0 * 0.6, HC.y - 0.035, HC.z + 0.075))
    tip = Vector((x0 + 0.03 + 0.008 * math.sin(k * 1.7), EYE[0][0].y - 0.01, EYE_Z + 0.006 + 0.012 * abs(x0) / 0.05 + 0.01 * ((k * 7) % 4) / 3 + 0.007 * (k % 2)))
    pts = [on_body(a.lerp(tip, t) + Vector((0, 0, 0.01 * math.sin(t * math.pi))), 0.0124 + 0.0012 * (k % 2) + 0.0035 * math.sin(t * math.pi)) for t in [i / 5 for i in range(6)]]
    streak = k in (13, 14, 15, 16)
    o = strand('bang', pts, (0.032 if k % 2 == 0 else 0.028) if not streak else 0.022, HC, rows=2, tipw=0.55)
    finish(o, 'strand', 'head', [], region='head', tint=BLUE_D if streak else DARK, trim=(lambda co: 1.0) if k in (14, 15) else None)
for sx in (1, -1):   # locks framing the temples, falling past the ears to the cheekbones
    for j, (dx, dz, w) in enumerate(((0.0, 0.0, 0.032), (0.007, -0.01, 0.024))):
        a = HC + Vector(((0.076 + dx) * sx, -0.042 - dx, 0.02 + dz))
        pts = [on_body(a, 0.012), on_body(a + Vector((0.006 * sx, -0.006, -0.03)), 0.011), on_body(a + Vector((0.01 * sx, -0.012, -0.058)), 0.009) + Vector((0.004 * sx, 0, 0)),
               on_body(a + Vector((0.014 * sx, -0.014, -0.085)), 0.008)]
        o = strand('lock', pts, w * 1.25, HC, rows=3, tipw=0.3); finish(o, 'strand', 'head', [], region='head', tint=DARK)
bpy.ops.mesh.primitive_torus_add(major_radius=0.02, minor_radius=0.008, major_segments=12, minor_segments=6, location=TIE); o = act(); o.rotation_euler = (math.radians(80), 0, 0)
activate(o); bpy.ops.object.transform_apply(rotation=True); finish(o, 'leather', 'head', region='head', tint=LEATHER2)
for k in range(10):   # the ponytail: cards fanned round its spring chain
    a = (k / 10 - 0.5) * 2.2; off = Vector((math.sin(a) * 0.02, math.cos(a) * 0.012, 0.0))
    pts = [Vector(p) + off * (1 + 0.8 * i) for i, p in enumerate(SPRING['hair.C'][1])]
    o = strip('tail', pts, 0.034, (math.cos(a), -math.sin(a) * 0.4, 0), 0.4 * (R.random() - 0.5), 0.8, rows=2)
    glow = k == 7
    finish(o, 'glow' if glow else 'hair', 'hair.C', [SOLID(0.0025)], region='head', tint=(0.3, 0.72, 1.0) if glow else (0.03, 0.026, 0.035))

# ---------- back sheath and katana (sword bone in the hand, sheath bone on the back: the game moves one to the other) ----------
back_y = max(v.co.y for i, v in enumerate(src.data.vertices) if DOM[i] == 'chest' and abs(v.co.z - 1.33) < 0.02 and abs(v.co.x) < 0.08) + 0.075
top = Vector((-0.16, back_y, SH_Z + 0.09)); sd = Vector((0.4, 0.015, -0.6)).normalized(); bot = top + sd * 0.82
sh = seg_cone(bot, top, 0.024, 0.027); finish(sh, 'leather', 'chest', region='armor', tint=(0.06, 0.04, 0.035))
for p, l in ((bot, 0.03), (top - sd * 0.006, 0.008)):   # chape at the tip, a thin mouth ring at the top
    cp = seg_cone(p - sd * l, p + sd * l, 0.029, 0.029); finish(cp, 'armor', 'chest', [BEVEL(0.002)], region='armor', tint=STEEL)
hb = rig.data.bones['hand.R']; hm = rig.matrix_world @ hb.matrix_local
# the grip runs across the palm (along the hand's thumb axis), centred in the fist and a little to the palm side, blade tilted up off the knuckles
place = Matrix.Translation(hm @ Vector((-0.015, 0.062, 0))) @ (hm.to_3x3() @ Euler((math.radians(10), 0, 0)).to_matrix()).to_4x4()
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT'); eb = rig.data.edit_bones
swb = eb.new('sword'); swb.head = place @ Vector((0, 0, 0)); swb.tail = place @ Vector((0, 0, 0.2)); swb.parent = eb['hand.R']; swb.align_roll(place.to_3x3() @ Vector((0, -1, 0)))
skb = eb.new('sheath'); skb.head = top - sd * 0.135; skb.tail = skb.head + sd * 0.2; skb.parent = eb['chest']; skb.align_roll(Vector((0, 1, 0)))
bpy.ops.object.mode_set(mode='OBJECT')
grip = seg_cone((0, 0, -0.13), (0, 0, 0.115), 0.019, 0.017, 10)
wraps = []
for k in range(9):
    z = -0.115 + k * 0.026
    for sg in (1, -1):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, z)); w_ = act(); w_.scale = (0.043, 0.054, 0.006); w_.rotation_euler = (0, sg * 0.55, 0); wraps.append(w_)
bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.05, depth=0.009, location=(0, 0, 0.122)); tsuba = act(); tsuba.scale = (1, 1.2, 1)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.004, 0.14)); habaki = act(); habaki.scale = (0.014, 0.044, 0.026)
bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.02, depth=0.014, location=(0, 0, -0.135)); kashira = act(); kashira.scale = (1, 1.35, 1)
bme = bpy.data.meshes.new('blade'); bm = bmesh.new(); prof = []
for i in range(25):
    t = i / 24; prof.append(((t ** 2) * 0.085 - (0.017 * (1 - t ** 3) + 0.002) * 0.4, 0.15 + t * 0.8, (0.0175 * (1 - t ** 3) + 0.003) * 1.2, 0.0095 * (1 - 0.5 * t)))
vs = [(bm.verts.new((0, cy - w * 0.95, z)), bm.verts.new((th * 0.85, cy - w * 0.05, z)), bm.verts.new((th, cy + w * 0.75, z)), bm.verts.new((0, cy + w, z)),
       bm.verts.new((-th, cy + w * 0.75, z)), bm.verts.new((-th * 0.85, cy - w * 0.05, z))) for (cy, z, w, th) in prof]
for a, b in zip(vs, vs[1:]):
    for k in range(6): bm.faces.new((a[k], a[(k + 1) % 6], b[(k + 1) % 6], b[k]))
tip = bm.verts.new((0, prof[-1][0] - 0.004, 0.965))
for k in range(6): bm.faces.new((vs[-1][k], vs[-1][(k + 1) % 6], tip))
bm.faces.new(list(reversed(vs[0]))); bm.to_mesh(bme); bm.free(); blade = bpy.data.objects.new('Blade', bme); scn.collection.objects.link(blade)
for o, mt, tint in [(grip, 'leather', (0.05, 0.035, 0.03)), (tsuba, 'armor', STEEL), (habaki, 'armor', (0.55, 0.42, 0.2)), (kashira, 'armor', STEEL), (blade, 'blade', (0.8, 0.82, 0.86))] + [(w_, 'cloth', (0.03, 0.025, 0.025)) for w_ in wraps]:
    activate(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.transform(place); finish(o, mt, 'sword', region='armor', tint=tint)

# ---------- the visible body: head, neck and hands; everything under clothes, boots and the mask goes ----------
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
inner_scalp = {v.index for v in bm.verts if v.index in scalp_set and all(e.other_vert(v).index in scalp_set for e in v.link_edges)}   # hidden under the hair
keepb = lambda i, c: i not in inner_scalp and (DOM[i] in {'head', 'neck'} and not mask_keep(i, c, DOM[i]) and c.z > NECK_Z + 0.012) or DOM[i].startswith(('hand', 'index', 'middle', 'ring', 'pinky', 'thumb'))
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keepb(v.index, v.co)], context='VERTS')
bm.to_mesh(body.data); bm.free()
scalp = body.vertex_groups['mask_scalp'].index
hands = body.copy(); hands.data = body.data.copy(); scn.collection.objects.link(hands)
for o, keep in ((body, lambda d: d in ('head', 'neck')), (hands, lambda d: d not in ('head', 'neck'))):
    gi2 = {g.index: g.name for g in o.vertex_groups}
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    dw = o.data.vertices
    kill = []
    for v in bm.verts:
        ws = [(g.weight, gi2[g.group]) for g in dw[v.index].groups if not gi2[g.group].startswith('mask_')]
        if not keep(max(ws)[1] if ws else 'head'): kill.append(v)
    bmesh.ops.delete(bm, geom=kill, context='VERTS'); bm.to_mesh(o.data); bm.free()
for o, ratio in ((body, 1.0), (hands, 0.15)):
    for m in list(o.modifiers): o.modifiers.remove(m)
    finish(o, 'skin', 'KEEP', [DEC(ratio)] if ratio < 1 else [], region='head' if o is body else 'body', tint=(0.43, 0.27, 0.18))
    for g in list(o.vertex_groups):
        if g.name.startswith('mask_'): o.vertex_groups.remove(g)
parts.remove((body, 'KEEP'))

# ---------- weights, then join everything into one skinned mesh ----------
def copy_weights(dst):
    dt = dst.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = src; dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}
    dt.vert_mapping = 'POLYINTERP_NEAREST'; dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
    activate(dst); bpy.ops.object.datalayout_transfer(modifier='dt'); bpy.ops.object.modifier_apply(modifier='dt')
    for g in list(dst.vertex_groups):
        if g.name.startswith('mask_'): dst.vertex_groups.remove(g)
for o, w in parts:
    activate(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for m in list(o.modifiers): o.modifiers.remove(m)
    if w == 'KEEP': continue
    if w == 'XFER': copy_weights(o); continue
    if w in SPRING:
        for b, lst in chain_weights(o, w).items():
            vg = o.vertex_groups.get(b) or o.vertex_groups.new(name=b)
            for i, x in lst: vg.add([i], x, 'REPLACE')
    else:
        for g in list(o.vertex_groups): o.vertex_groups.remove(g)
        vg = o.vertex_groups.new(name=w); vg.add([v.index for v in o.data.vertices], 1.0, 'REPLACE')
TC = {}
for o, _ in parts + [(body, 0)]:
    k = o.name.split('.')[0]; TC[k] = TC.get(k, 0) + sum(len(p.vertices) - 2 for p in o.data.polygons)
print('PART TRIS', sorted(TC.items(), key=lambda x: -x[1]))
bpy.ops.object.select_all(action='DESELECT')
for o, _ in parts: o.select_set(True)
body.select_set(True); bpy.context.view_layer.objects.active = body
for m in list(body.modifiers): body.modifiers.remove(m)
bpy.ops.object.join(); hero = body; hero.name = 'Hero'
bpy.data.objects.remove(src)
for p in hero.data.polygons:   # materials by bone region: anything riding the head goes in the head atlas
    pass
mod = hero.modifiers.new('Armature', 'ARMATURE'); mod.object = rig; hero.parent = rig
print('TRIS before', sum(len(p.vertices) - 2 for p in hero.data.polygons), 'MATS', [m.name for m in hero.data.materials])

# ---------- three UV atlases: body, armour, head ----------
activate(hero)
for reg in REGIONS:
    bpy.ops.object.mode_set(mode='EDIT'); bm = bmesh.from_edit_mesh(hero.data)
    for f in bm.faces: f.select = hero.data.materials[f.material_index].name.split('.')[0] == reg
    bmesh.update_edit_mesh(hero.data)
    hero.data.uv_layers.active_index = 0   # the atlas goes in the first UV set; the second is the hair cards' strand UVs
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.003)
    bpy.ops.object.mode_set(mode='OBJECT')
tri = hero.modifiers.new('tri', 'TRIANGULATE'); tri.keep_custom_normals = True
bpy.ops.object.modifier_apply(modifier='tri')
print('TRIS', len(hero.data.polygons), flush=True)
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'paras_bake.py')).read())
