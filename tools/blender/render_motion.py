# Renders the frames written by `node tools/monster_motion.mjs frames` (one or more versions of the same creature),
# every version from the same fixed camera per clip, so the pictures can be laid side by side.
#
#   blender python render_motion.py -- outDir az1,az2 size prefixA prefixB ...
#     az   camera angles round the creature in degrees (0 = in front of it, 180 = behind)
#   writes outDir/<prefix name>__<clip>_<frame>__<az>.png
import bpy, sys, json, math, os
import numpy as np
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
OUT, AZ, SIZE, PREF = a[0], [float(x) for x in a[1].split(',')], int(a[2]), a[3:]
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True); scn = bpy.context.scene
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 10; scn.cycles.use_denoising = False
scn.cycles.max_bounces = 2; scn.render.threads_mode = 'FIXED'; scn.render.threads = 4
scn.render.resolution_x = SIZE; scn.render.resolution_y = int(SIZE * 1.25); scn.render.film_transparent = False
scn.view_settings.view_transform = 'Standard'
w = bpy.data.worlds.new('w'); scn.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.58, 0.65, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.9
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.2; sun.rotation_euler = (math.radians(50), 0, math.radians(-30)); scn.collection.objects.link(sun)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = 50; scn.collection.objects.link(cam); scn.camera = cam
# a floor so feet sinking or floating can be seen
fl = bpy.data.meshes.new('floor'); fl.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)]); flo = bpy.data.objects.new('floor', fl); scn.collection.objects.link(flo)
fm = bpy.data.materials.new('floor'); fm.use_nodes = True; fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.42, 0.36, 0.3, 1); fl.materials.append(fm)

def build(prefix):
    D = json.load(open(prefix + '.json')); nV = D['nV']
    pos = np.fromfile(prefix + '.bin', dtype=np.float32).reshape(-1, nV, 3)
    pos = np.stack([pos[..., 0], -pos[..., 2], pos[..., 1]], -1)   # glTF (Y up) -> Blender (Z up)
    T = D['tris']; me = bpy.data.meshes.new(os.path.basename(prefix))
    me.from_pydata(pos[0].tolist(), [], [T[i:i + 3] for i in range(0, len(T), 3)])
    uv = np.array(D['uv']).reshape(-1, 2); lay = me.uv_layers.new(); li = np.zeros(len(me.loops), dtype=np.int32); me.loops.foreach_get('vertex_index', li)
    lay.data.foreach_set('uv', np.stack([uv[li, 0], 1 - uv[li, 1]], -1).ravel())
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; bs = nt.nodes['Principled BSDF']; bs.inputs['Roughness'].default_value = 0.7
    if D.get('col'):
        ca = me.color_attributes.new('wc', 'FLOAT_COLOR', 'POINT'); c = np.array(D['col'], dtype=np.float32).reshape(-1, 3)
        ca.data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1), np.float32)], 1).ravel())
        an = nt.nodes.new('ShaderNodeAttribute'); an.attribute_name = 'wc'; nt.links.new(an.outputs['Color'], bs.inputs['Base Color'])
    elif D['tex'] and os.path.exists(prefix + '.jpg'):
        tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = bpy.data.images.load(prefix + '.jpg'); nt.links.new(tx.outputs[0], bs.inputs['Base Color'])
    else: bs.inputs['Base Color'].default_value = (0.6, 0.6, 0.6, 1)
    me.materials.append(m)
    ob = bpy.data.objects.new(me.name, me); scn.collection.objects.link(ob); ob.hide_render = True
    return ob, pos, D['frames']

V = [build(p) for p in PREF]
frames = V[0][2]
clips = {}
for i, f in enumerate(frames): clips.setdefault(f['clip'] or 'rest', []).append(i)
for clip, idx in clips.items():
    allp = np.concatenate([v[1][idx].reshape(-1, 3) for v in V]); lo, hi = allp.min(0), allp.max(0)
    ctr = (lo + hi) / 2; size = max(hi[2] - lo[2], (hi[0] - lo[0]) * 0.8, (hi[1] - lo[1]) * 0.8) * 1.12
    for az in AZ:
        r = size / 2 / math.tan(math.atan(18 / 50)) * 1.0   # 36 mm sensor, lens 50: fit the height
        th = math.radians(az); d = Vector((math.sin(th), -math.cos(th), 0.18)).normalized() * r   # 0 = from -Y (glTF +Z, the creature's front)
        cam.location = Vector(ctr.tolist()) + d; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        for k, fi in enumerate(idx):
            for ob, pos, _ in V:
                ob.data.vertices.foreach_set('co', pos[fi].ravel()); ob.data.update()
                ob.hide_render = False
                scn.render.filepath = f"{OUT}/{ob.name}__{clip}_{k}__{int(az)}.png"; bpy.ops.render.render(write_still=True)
                ob.hide_render = True
print('rendered', len(V), 'versions', len(frames), 'frames', len(AZ), 'angles', flush=True)
