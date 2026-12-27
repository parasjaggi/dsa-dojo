# The sandstone architecture of Dojo World, run from world_kit.py (it uses that file's block, wall_blocks and join).
# Weathered red-and-gold sandstone in the spirit of stepwells, temples and Persian courtyards, all original designs:
#   house       a haveli pavilion on a stepped plinth: a scalloped horseshoe-arch door, carved jaali windows, a deep
#               eave on brackets, a crenellated parapet and a small domed kiosk on the roof
#   tower       a gate tower: a horseshoe-arch passage, jaali windows above, a parapet, corner pinnacles, a fluted dome
#   ruin_wall   a broken arcade screen of cusped arches filled with jaali
#   ruin_arch   a grand scalloped horseshoe gateway in a framed portal
#   stairs      a stepwell flight between stepped walls
#   banners     crimson and indigo cloth strips hanging from eaves and the gateway (the game sways them in the wind)
#   braziers    a brass bowl on a tripod with its fire
# Jaali panels and banners carry UVs (the jaali pattern is a cut-out texture, so the lattice costs no triangles); the
# stone itself is wrapped in the game's triplanar sandstone.
for n in ('jaali', 'cloth_red', 'cloth_indigo', 'brass', 'trim'): MATS[n] = bpy.data.materials.new(n)

def mesh_obj(name, verts, faces, uvs=None):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    if uvs is not None:
        uvl = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li, vi in zip(poly.loop_indices, poly.vertices): uvl.data[li].uv = uvs[vi]
    o = bpy.data.objects.new(name, me); scn.collection.objects.link(o); return o

def fix_normals(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()

def place(o, x=0.0, y=0.0, z=0.0, rot=0.0):
    """Turn an object about Z by rot and move it to (x, y, z), baked into its vertices."""
    o.data.transform(Matrix.Translation((x, y, z)) @ Matrix.Rotation(rot, 4, 'Z')); return o

def arch_frame(w_open, spring, outer_w, outer_h, thick, cusps=7, cusp=0.07, shoe=0.3, pointed=0.12, segs=56):
    """A scalloped horseshoe arch set in a rectangular frame, in the XZ plane, centred on x = 0, standing on z = 0.
    w_open: the opening's width at the springing; spring: height of the arch's centre; the arc runs past the half
    circle by `shoe` radians on each side (the horseshoe), its intrados is cut into `cusps` lobes, its crown is
    slightly pointed (Persian), and the frame is `thick` deep."""
    r = w_open / 2; zc = spring; xj = r * math.cos(shoe)
    inner = [(xj, 0.0)]
    for i in range(segs + 1):
        a = -shoe + (math.pi + 2 * shoe) * i / segs; t = (a + shoe) / (math.pi + 2 * shoe)
        rr = r - cusp * abs(math.sin(cusps * math.pi * t))                                   # the lobes
        lift = pointed * r * max(0.0, 1 - abs(t - 0.5) * 4) ** 2                              # a gently pointed crown
        inner.append((rr * math.cos(a), zc + rr * math.sin(a) + lift))
    inner += [(-xj, 0.0)]
    hw = outer_w / 2
    def out_of(p, idx):   # the frame's outer edge point that matches an inner point
        x, z = p
        if idx < 1: return (hw, z)
        if idx >= len(inner) - 1: return (-hw, z)
        dx, dz = x, z - zc; best = 1e9
        for t in ((hw / dx) if dx > 1e-6 else 1e9, (-hw / dx) if dx < -1e-6 else 1e9, ((outer_h - zc) / dz) if dz > 1e-6 else 1e9):
            if 0 < t < best: best = t
        return (dx * best, zc + dz * best)
    outer = [out_of(p, i) for i, p in enumerate(inner)]
    def edge(p):   # which side of the frame a point lies on: 0 right, 1 top, 2 left
        return 0 if abs(p[0] - hw) < 1e-6 else 2 if abs(p[0] + hw) < 1e-6 else 1
    # one ring per face: inner point, outer point, and the frame's corner wherever the outer edge turns one
    V, F = [], []
    n = len(inner)
    for y in (-thick / 2, thick / 2):
        base = len(V)
        for (xi, zi), (xo, zo) in zip(inner, outer): V += [(xi, y, zi), (xo, y, zo)]
        corners = {}
        for i in range(n - 1):
            e0, e1 = edge(outer[i]), edge(outer[i + 1])
            if e0 != e1: corners[i] = len(V); V.append((hw if e0 == 0 else -hw, y, outer_h))
        for i in range(n - 1):
            a, b, c, d = base + 2 * i, base + 2 * i + 1, base + 2 * i + 3, base + 2 * i + 2
            F.append((a, b, corners[i], c, d) if i in corners else (a, b, c, d))
        if y < 0: front = (base, corners)
        else: back = (base, corners)
    fb, fc = front; bb, bc = back
    for i in range(n - 1):
        F.append((fb + 2 * i, fb + 2 * i + 2, bb + 2 * i + 2, bb + 2 * i))                    # the arch's soffit
        if i in fc: F += [(fb + 2 * i + 1, bb + 2 * i + 1, bc[i], fc[i]), (fc[i], bc[i], bb + 2 * i + 3, fb + 2 * i + 3)]
        else: F.append((fb + 2 * i + 1, bb + 2 * i + 1, bb + 2 * i + 3, fb + 2 * i + 3))     # the frame's outer side
    last = 2 * (n - 1)
    F.append((fb, fb + 1, bb + 1, bb)); F.append((fb + last, bb + last, bb + last + 1, fb + last + 1))   # the feet
    o = mesh_obj('arch', V, F); fix_normals(o); return o

def jaali(w, h, density=0.28):
    """A flat panel for the jaali lattice, in the XZ plane, UVs in pattern repeats (the texture tiles)."""
    V = [(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, 0, h), (-w / 2, 0, h)]
    uv = [(0, 0), (w / density, 0), (w / density, h / density), (0, h / density)]
    return mesh_obj('jaali', V, [(0, 1, 2, 3)], uv)

def banner(w, length, rows=10, point=0.25):
    """A cloth strip hanging from z = 0 down to -length, swallow-tailed at the bottom. UV v runs 0 at the top to 1 at the
    tip (after glTF's flip), so the game sways it more the further it hangs."""
    V, UV, F = [], [], []
    for j in range(rows + 1):
        t = j / rows; z = -t * length
        for x in (-w / 2, 0.0, w / 2):
            notch = point * length if (j == rows and x == 0) else 0.0          # the swallow-tail notch at the tip
            V.append((x, 0.0, z + notch)); UV.append(((x / w) + 0.5, 1 - t))
    for j in range(rows):
        for i in range(2):
            a = j * 3 + i; F.append((a, a + 1, a + 4, a + 3))
    o = mesh_obj('banner', V, F, UV)
    sd = o.modifiers.new('s', 'SOLIDIFY'); sd.thickness = 0.012; return o

def kangura(cx, y, z, w, depth, h):
    """One kangura: the stepped, pointed merlon of Indian and Persian parapets (a two-step shoulder and a pointed tip)."""
    prof = [(-w / 2, 0), (w / 2, 0), (w / 2, h * 0.45), (w * 0.32, h * 0.45), (w * 0.32, h * 0.72), (0, h), (-w * 0.32, h * 0.72), (-w * 0.32, h * 0.45), (-w / 2, h * 0.45)]
    n = len(prof); V = [(cx + x, yy, z + zz) for yy in (y - depth / 2, y + depth / 2) for x, zz in prof]
    F = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = mesh_obj('kangura', V, F); fix_normals(o); return o

def merlons(x0, x1, y, z, depth, R, w=0.32, gap=0.22, h=0.42):
    out = []; x = x0 + gap / 2
    while x + w <= x1 + 1e-3:
        out.append(kangura(x + w / 2, y, z, w, depth, h)); x += w + gap
    return out

def turn(objs, cx, cy, rot):
    for b in objs:
        p = Vector(b.location); b.location = (cx + p.x * math.cos(rot) - p.y * math.sin(rot), cy + p.x * math.sin(rot) + p.y * math.cos(rot), p.z); b.rotation_euler.z += rot
    return objs

def dome(r, h, z, fluted=0, segs=24, rings=10, name='dome'):
    """A slightly bulbous dome (Persian onion profile when h > r), optionally fluted, with a lotus finial."""
    bm = bmesh.new(); prof = []
    for k in range(rings + 1):
        t = k / rings
        prof.append((r * math.cos(t * math.pi / 2) ** 0.8 * (1 + 0.14 * math.sin(math.pi * t)), z + h * math.sin(t * math.pi / 2)))
    ringv = []
    for k, (rr, zz) in enumerate(prof[:-1]):
        ringv.append([bm.verts.new((rr * (1 + (0.04 * math.cos(fluted * a / segs * math.tau) if fluted else 0)) * math.cos(a / segs * math.tau),
                                    rr * (1 + (0.04 * math.cos(fluted * a / segs * math.tau) if fluted else 0)) * math.sin(a / segs * math.tau), zz)) for a in range(segs)])
    tip = bm.verts.new((0, 0, prof[-1][1]))
    for k in range(len(ringv) - 1):
        for a in range(segs): bm.faces.new((ringv[k][a], ringv[k][(a + 1) % segs], ringv[k + 1][(a + 1) % segs], ringv[k + 1][a]))
    for a in range(segs): bm.faces.new((ringv[-1][a], ringv[-1][(a + 1) % segs], tip))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); scn.collection.objects.link(o)
    top = prof[-1][1]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=5, radius=r * 0.09, location=(0, 0, top + r * 0.06)); f1 = act()
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r * 0.05, radius2=0.0, depth=r * 0.4, location=(0, 0, top + r * 0.3)); f2 = act()
    return [o, f1, f2]

def slab(x0, x1, z0, z1, thick, holes=(), cx=0.0, cy=0.0, rot=0.0):
    """A solid wall slab from x0 to x1 and z0 to z1 (in its own frame), with rectangular openings cut through it, turned
    by rot and moved to (cx, cy). The block joints are the game shader's work, so a wall costs a few dozen triangles."""
    w = block(((x0 + x1) / 2, 0, (z0 + z1) / 2), (x1 - x0, thick, z1 - z0), 0, 0)
    for (a, b, c, d) in holes:
        cut = block(((a + b) / 2, 0, (c + d) / 2), (b - a, thick + 0.4, d - c), 0, 0)
        m = w.modifiers.new('cut', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cut; m.solver = 'EXACT'
        bpy.ops.object.select_all(action='DESELECT'); w.select_set(True); bpy.context.view_layer.objects.active = w; bpy.ops.object.modifier_apply(modifier='cut')
        bpy.data.objects.remove(cut)
    w.location.x += cx; w.location.y += cy
    if rot: bpy.ops.object.select_all(action='DESELECT'); w.select_set(True); bpy.context.view_layer.objects.active = w; w.rotation_euler.z = rot
    if rot: w.location = (cx + (w.location.x - cx) * math.cos(rot) - (w.location.y - cy) * math.sin(rot), cy + (w.location.x - cx) * math.sin(rot) + (w.location.y - cy) * math.cos(rot), w.location.z)
    return w

R = random.Random(21)
def banner_at(w, length, x, y, z, rot):
    o = banner(w, length); bpy.context.view_layer.objects.active = o; o.select_set(True)
    activate_apply(o); place(o, x, y, z, rot); return o
def activate_apply(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    for md in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=md.name)

# ---------- house: a haveli pavilion ----------
B0 = 0.54   # top of the plinth
hs = [block((0, 0, 0.15), (6.7, 5.5, 0.3), 0, 0.05), block((0, 0, 0.42), (6.1, 4.9, 0.24), 0, 0.04)]   # the stepped plinth
hs += [block((0, -3.05, 0.1), (2.5, 0.5, 0.2), 0, 0.03), block((0, -2.85, 0.22), (2.2, 0.4, 0.44), 0, 0.03)]   # steps up to the door
WIN = [(-2.0, -1.0, 0.9, 2.2), (1.0, 2.0, 0.9, 2.2)]
for side, (cx, cy, rot, ln) in enumerate(((0, -2.0, 0, 5.85), (0, 2.0, 0, 5.85), (-2.7, 0, math.pi / 2, 3.55), (2.7, 0, math.pi / 2, 3.55))):
    holes = [(-0.75, 0.75, -0.1, 2.0)] + WIN if side == 0 else [(-0.5, 0.5, 0.9, 2.2)] if side > 1 else WIN
    hs.append(slab(-ln / 2, ln / 2, B0, B0 + 2.85, 0.45, [(a, b, c + B0, d + B0) for a, b, c, d in holes], cx, cy, rot))
HT = [place(arch_frame(1.5, 1.75, 2.1, 2.85, 0.6, cusps=7, cusp=0.13, segs=34), 0, -2.0, B0)]   # carved trim: a paler, finer stone            # the door's scalloped horseshoe arch
JA = []
def window(x, y, rot, w=1.0, h=1.25):
    """A jaali window: a cusped arch frame with the lattice set in it."""
    fr = place(arch_frame(w, h - w / 2, w + 0.3, h + 0.24, 0.52, cusps=5, cusp=0.09, shoe=0.2, segs=26), 0, 0, 0)
    HT.append(place(fr, x, y, B0 + 0.86, rot)); JA.append(place(jaali(w, h), x, y, B0 + 0.86, rot))
window(-1.5, -2.0, 0); window(1.5, -2.0, 0)
window(-2.7, 0, math.pi / 2, 1.0); window(2.7, 0, math.pi / 2, 1.0); window(-1.5, 2.0, 0); window(1.5, 2.0, 0)
EAVE = B0 + 2.85
hs.append(block((0, 0, EAVE + 0.06), (6.2, 4.8, 0.12), 0, 0.03))                          # the chhajja: a deep eave
hs.append(block((0, 0, EAVE - 0.06), (5.7, 4.3, 0.12), 0, 0.02))
for x in (-2.3, -1.15, 0.0, 1.15, 2.3):
    for sy in (-1, 1): hs.append(block((x, sy * 2.22, EAVE - 0.2), (0.14, 0.34, 0.3), 0, 0))   # its brackets
HT += [block((0, 0, EAVE + 0.17), (6.0, 4.6, 0.1), 0, 0), block((0, 0, EAVE + 0.25), (6.1, 4.7, 0.06), 0, 0)]   # a moulded string course under the parapet
K0 = EAVE + 0.28
hs += merlons(-3.0, 3.0, -2.25, K0, 0.22, R) + merlons(-3.0, 3.0, 2.25, K0, 0.22, R)
hs += turn(merlons(-2.2, 2.2, 0, K0, 0.22, R), -2.95, 0, math.pi / 2) + turn(merlons(-2.2, 2.2, 0, K0, 0.22, R), 2.95, 0, math.pi / 2)
def rosette(x, y, z, rot=0.0):
    """A carved rosette panel: a square plaque with a raised eight-petal disc."""
    p = block((0, 0, 0), (0.42, 0.06, 0.42), 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.15, depth=0.05, location=(0, -0.04, 0), rotation=(math.pi / 2, 0, 0)); d = act()
    bm = bmesh.new(); bm.from_mesh(d.data)
    for v in bm.verts:
        a = math.atan2(v.co.y, v.co.x); r = math.hypot(v.co.x, v.co.y)
        if r > 0.05: k = 0.78 + 0.22 * abs(math.cos(4 * a)); v.co.x *= k; v.co.y *= k   # eight petals
    bm.to_mesh(d.data); bm.free()
    out = [p, d]
    for o in out: o.location.x += x; o.location.y += y; o.location.z += z
    return out
for x in (-1.5, 1.5): HT += rosette(x, -2.26, B0 + 2.55)
for x, y in ((-0.75, -0.75), (0.75, -0.75), (0.75, 0.75), (-0.75, 0.75)): hs.append(block((x, y, EAVE + 0.82), (0.17, 0.17, 1.4), 0, 0))   # the kiosk's pillars
hs.append(block((0, 0, EAVE + 1.58), (1.9, 1.9, 0.14), 0, 0.03))
join(hs, 'house', 'stone')
join(HT, 'house_trim', 'trim')
join(dome(0.85, 0.95, EAVE + 1.62, fluted=12, segs=20, rings=8, name='hdome'), 'house_roof', 'tile', True)
door = [block((0, -1.98, B0 + 1.15), (1.28, 0.08, 2.3), 0, 0.01)] + [block((x, -2.03, B0 + z), (0.05, 0.04, 0.05), 0, 0) for x in (-0.4, 0, 0.4) for z in (0.5, 1.0, 1.5)]
join(door, 'house_wood', 'wood')
join(JA, 'house_jaali', 'jaali')
join([banner_at(0.55, 1.9, x, -2.42, EAVE - 0.05, 0) for x in (-2.0,)] + [banner_at(0.55, 1.9, x, 2.42, EAVE - 0.05, math.pi) for x in (2.0,)], 'house_banner_red', 'cloth_red')
join([banner_at(0.55, 1.9, x, -2.42, EAVE - 0.05, 0) for x in (2.0,)] + [banner_at(0.55, 1.9, x, 2.42, EAVE - 0.05, math.pi) for x in (-2.0,)], 'house_banner_indigo', 'cloth_indigo')

# ---------- tower: a gate tower ----------
tw = [block((0, 0, 0.18), (4.3, 4.3, 0.36), 0, 0.05)]
for side, (cx, cy, rot, ln) in enumerate(((0, -1.6, 0, 3.7), (0, 1.6, 0, 3.7), (-1.6, 0, math.pi / 2, 2.7), (1.6, 0, math.pi / 2, 2.7))):
    holes = [(-0.62, 0.62, -0.1, 2.25), (-0.45, 0.45, 4.2, 5.35)] if side < 2 else [(-0.45, 0.45, 4.2, 5.35)]
    tw.append(slab(-ln / 2, ln / 2, 0.36, 6.66, 0.5, [(a, b, c + 0.36, d + 0.36) for a, b, c, d in holes], cx, cy, rot))
TT = [place(arch_frame(1.4, 1.95, 1.9, 3.0, 0.64, cusps=7, cusp=0.12, segs=34), 0, sy * 1.6, 0.36) for sy in (-1, 1)]   # the passage
TJ = []
TT += [block((0, 0, 3.55), (3.95, 3.95, 0.14), 0, 0), block((0, 0, 3.66), (3.85, 3.85, 0.08), 0, 0)]   # a string course round the tower
for (x, y, rot) in ((0, -1.6, 0), (0, 1.6, 0), (-1.6, 0, math.pi / 2), (1.6, 0, math.pi / 2)):
    fr = place(arch_frame(0.9, 0.7, 1.2, 1.36, 0.56, cusps=5, cusp=0.09, shoe=0.2, segs=34), 0, 0, 0); TT.append(place(fr, x, y, 4.5, rot))
    TJ.append(place(jaali(0.9, 1.15), x, y, 4.5, rot))
TOP = 6.66
tw.append(block((0, 0, TOP + 0.06), (4.2, 4.2, 0.14), 0, 0.03))
for sy in (-1, 1): tw += merlons(-2.0, 2.0, sy * 1.95, TOP + 0.13, 0.25, R)
for sx in (-1, 1): tw += turn(merlons(-1.7, 1.7, 0, TOP + 0.13, 0.25, R), sx * 1.95, 0, math.pi / 2)
tw.append(block((0, 0, TOP + 0.45), (2.4, 2.4, 0.6), 0, 0.04))          # the dome's drum
join(tw, 'tower', 'stone')
join(TT, 'tower_trim', 'trim')
join(dome(1.25, 1.8, TOP + 0.75, fluted=16, segs=24, rings=9, name='tdome'), 'tower_roof', 'tile', True)
pin = []
for x, y in ((-1.85, -1.85), (1.85, -1.85), (1.85, 1.85), (-1.85, 1.85)):   # corner pinnacles: a post and a small dome
    pin.append(block((x, y, TOP + 0.55), (0.3, 0.3, 0.8), 0, 0)); d = dome(0.22, 0.32, TOP + 0.95, segs=8, rings=4, name='pd')
    for o in d: o.location.x += x; o.location.y += y
    pin += d
join(pin, 'tower_posts', 'stone', True)
join(TJ, 'tower_jaali', 'jaali')
join([banner_at(0.6, 2.4, x, -2.0, TOP - 0.05, 0) for x in (-1.2,)] + [banner_at(0.6, 2.4, x, 2.0, TOP - 0.05, math.pi) for x in (-1.2,)], 'tower_banner_red', 'cloth_red')
join([banner_at(0.6, 2.4, x, -2.0, TOP - 0.05, 0) for x in (1.2,)] + [banner_at(0.6, 2.4, x, 2.0, TOP - 0.05, math.pi) for x in (1.2,)], 'tower_banner_indigo', 'cloth_indigo')

# ---------- ruin_wall: a broken arcade screen ----------
rw = [block((0, 0, -0.15), (6.6, 1.0, 0.4), 0, 0.06), block((0, 0, 0.12), (6.3, 0.85, 0.16), 0, 0.03)]
WJ = []; WT = []
for i, x in enumerate((-2.1, 0.0, 2.1)):
    WT.append(place(arch_frame(1.4, 1.55, 2.1, 2.75 if i != 2 else 2.2, 0.55, cusps=7, cusp=0.11, segs=30), x, 0, 0.2))
    WJ.append(place(jaali(1.4, 2.0 if i != 1 else 1.1), x, 0, 0.2 if i != 1 else 1.1))   # the middle bay's lower half has fallen in
for x in (-3.15, 3.15): rw += [block((x, 0, 1.6), (0.32, 0.7, 2.8), 0, 0.04)]
rw += [b for b in merlons(-3.2, 1.0, 0, 2.95, 0.5, R)]                        # the cresting, broken off at one end
for k in range(5): rw.append(block((2.4 + R.uniform(-0.8, 0.8), R.uniform(-1.4, 1.4), 0.12), (R.uniform(0.3, 0.6), R.uniform(0.3, 0.5), R.uniform(0.2, 0.35)), R.uniform(0, 3), 0.04, 0.2, R))   # fallen stones
join(rw, 'ruin_wall', 'stone')
join(WT, 'ruin_wall_trim', 'trim')
join(WJ, 'ruin_wall_jaali', 'jaali')

# ---------- ruin_arch: a grand scalloped horseshoe gateway ----------
ra = [block((sx * 4.6, 0, 0.25), (1.8, 1.7, 0.5), 0, 0.05) for sx in (-1, 1)] + [block((sx * 4.6, 0, 0.6), (1.5, 1.4, 0.2), 0, 0.03) for sx in (-1, 1)]
ra.append(place(arch_frame(7.0, 4.1, 10.4, 8.3, 1.1, cusps=11, cusp=0.16, shoe=0.28, pointed=0.1), 0, 0, 0.7))
ra.append(block((0, 0, 9.1), (10.6, 1.3, 0.3), 0, 0.04)); ra.append(block((0, 0, 8.85), (10.2, 1.2, 0.2), 0, 0.03))
ra += merlons(-5.2, 5.2, 0, 9.25, 0.6, R, w=0.45, gap=0.3, h=0.45)
for sx in (-1, 1): ra.append(block((sx * 5.05, 0, 4.7), (0.3, 1.25, 8.0), 0, 0.03))   # engaged columns on the portal's edges
join(ra, 'ruin_arch', 'stone')
join([banner_at(0.8, 3.2, x, sy * 0.6, 8.75, 0 if sy < 0 else math.pi) for x in (-2.6,) for sy in (-1, 1)], 'ruin_arch_banner_red', 'cloth_red')
join([banner_at(0.8, 3.2, x, sy * 0.6, 8.75, 0 if sy < 0 else math.pi) for x in (2.6,) for sy in (-1, 1)], 'ruin_arch_banner_indigo', 'cloth_indigo')

# ---------- stairs: a stepwell flight ----------
st = []
for k in range(7): st.append(block((0, -k * 0.45, 0.11 + k * 0.22), (3.2, 0.48, 0.24), 0, 0.03, 0.01, R))
for k in range(7): st.append(block((0, -k * 0.45, (0.11 + k * 0.22) / 2), (3.2, 0.46, 0.11 + k * 0.22), 0, 0.01))
for sx in (-1, 1):
    for k in range(4): st.append(block((sx * 1.85, -0.35 - k * 0.8, 0.35 + k * 0.4), (0.5, 0.8, 0.7 + k * 0.8), 0, 0.04))   # stepped side walls
    st.append(block((sx * 1.85, -3.15, 1.9), (0.62, 0.62, 0.3), 0, 0.03))
join(st, 'stairs', 'stone')

# ---------- a brass brazier ----------
def tube(a, b, r):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=r, depth=d.length, location=(a + b) / 2); o = act()
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); return o
br = [tube((0.42 * math.cos(a), 0.42 * math.sin(a), 0.0), (0.16 * math.cos(a), 0.16 * math.sin(a), 0.72), 0.03) for a in (0, math.tau / 3, 2 * math.tau / 3)]
br.append(tube((0, 0, 0.3), (0, 0, 0.72), 0.04))
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.42, location=(0, 0, 0.95)); bowl = act(); bowl.scale = (1, 1, 0.55)
bm = bmesh.new(); bm.from_mesh(bowl.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 0.05], context='VERTS'); bm.to_mesh(bowl.data); bm.free()
sd = bowl.modifiers.new('s', 'SOLIDIFY'); sd.thickness = 0.03; br.append(bowl)
bpy.ops.mesh.primitive_torus_add(major_radius=0.43, minor_radius=0.03, major_segments=20, minor_segments=6, location=(0, 0, 0.97)); br.append(act())
join(br, 'prop_brazier', 'brass', True)
fire = []
bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.36, location=(0, 0, 0.93)); co = act(); co.scale = (1, 1, 0.25); fire.append(co)   # the glowing coals
for k, (r, h) in enumerate(((0.2, 0.75), (0.12, 0.55), (0.1, 0.5))):   # flame tongues
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=r, radius2=0.0, depth=h, location=(0.08 * math.cos(k * 2.1) * (k > 0), 0.08 * math.sin(k * 2.1) * (k > 0), 0.98 + h / 2)); fire.append(act())
join(fire, 'prop_brazier_fire', 'glow', True)
