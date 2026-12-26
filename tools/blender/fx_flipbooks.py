# Flipbook textures for Dojo World's combat effects, simulated and rendered in Blender:
#   a particle gas simulation (numpy) - each puff is pushed by an outward blast or by buoyancy, swirled by curl
#   noise, slowed by drag and grows as it cools - is turned into a real volume every frame with Geometry Nodes
#   (Points to Volume) and rendered by Cycles as glowing gas (fire, flame) or lit smoke. 16 frames go in a 4x4 atlas.
#   fx_fire.png  - an explosion burst (hit sparks, Ki blast impacts)
#   fx_flame.png - a rising flame tongue (Awakening aura, slash wisps)
#   fx_smoke.png - a smoke puff that billows and thins (dust, Ki blast trail)
# Usage: blender python fx_flipbooks.py -- frames_dir, then python3 fx_pack.py frames_dir out_dir
import bpy, sys, os, math, numpy as np
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/fx'; os.makedirs(OUT, exist_ok=True)
F, PX = 16, 128

def curl(p, t, s=1.3):
    x, y, z = p[:, 0] * s, p[:, 1] * s, p[:, 2] * s
    # curl of a smooth vector potential made of sines: divergence-free swirls
    a = np.cos(y * 1.7 + t) - np.cos(z * 2.1 - t * 0.7); b = np.cos(z * 1.9 + t * 0.6) - np.cos(x * 1.5 - t)
    c = np.cos(x * 2.3 - t * 0.8) - np.cos(y * 1.3 + t * 0.9)
    return np.stack([a, b, c], 1)
def simulate(kind, seed=1):
    R = np.random.default_rng(seed); N = 2600
    d = R.normal(size=(N, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True)
    if kind == 'fire': pos = d * 0.15; vel = d * R.uniform(2.5, 4.5, (N, 1)); rad = np.full(N, 0.12)
    elif kind == 'flame': pos = np.c_[R.normal(0, 0.18, N), R.normal(0, 0.18, N), R.uniform(-0.1, 0.1, N) - 1.0]; vel = np.c_[R.normal(0, 0.2, (N, 2)), R.uniform(1.2, 2.4, N)]; rad = np.full(N, 0.1)
    else: pos = d * 0.2; vel = d * R.uniform(0.8, 1.8, (N, 1)) + [0, 0, 0.4]; rad = np.full(N, 0.16)
    born = R.uniform(0, 0.55 if kind == 'flame' else 0.08, N); life = R.uniform(0.6, 1.0, N)
    frames = []; dt = 1.0 / 30; t = 0
    for f in range(F):
        for _ in range(3):
            alive = t >= born
            up = {'fire': 1.6, 'flame': 2.8, 'smoke': 0.9}[kind]
            acc = curl(pos, t * 2) * {'fire': 2.0, 'flame': 3.0, 'smoke': 1.4}[kind] + np.array([0, 0, up])
            vel[alive] += acc[alive] * dt; vel[alive] *= (1 - {'fire': 2.6, 'flame': 1.6, 'smoke': 2.2}[kind] * dt)
            if kind == 'flame': vel[alive, :2] -= vel[alive, :2].mean(0)   # keep the flame standing over its source
            pos[alive] += vel[alive] * dt; rad[alive] += {'fire': 0.5, 'flame': 0.12, 'smoke': 0.45}[kind] * dt
            t += dt
        age = np.clip((t - born) / (F * 3 * dt), 0, 2)
        keep = (t >= born) & (age < life) & (R.random(N) > age * (0.55 if kind != 'smoke' else 0.4))
        frames.append((pos[keep].copy(), rad[keep] * (1 - 0.35 * age[keep] if kind == 'flame' else 1)))
    return frames

bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.engine = 'CYCLES'; scn.cycles.samples = 24; scn.cycles.device = 'CPU'
scn.render.resolution_x = scn.render.resolution_y = PX; scn.render.film_transparent = True
scn.cycles.volume_step_rate = 0.5; scn.cycles.use_denoising = True
try: scn.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception: pass
scn.view_settings.view_transform = 'Standard'
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); scn.collection.objects.link(co); scn.camera = co
cam.type = 'ORTHO'; co.location = (0, -10, 0.2); co.rotation_euler = (math.pi / 2, 0, 0)
sun = bpy.data.lights.new('s', 'SUN'); sun.energy = 5; so = bpy.data.objects.new('s', sun); scn.collection.objects.link(so); so.rotation_euler = (0.6, 0.5, 0.3)
w = bpy.data.worlds.new('w'); scn.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 0.4

def gas_material(kind):
    m = bpy.data.materials.new(kind); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputMaterial'); pv = nt.nodes.new('ShaderNodeVolumePrincipled'); L(pv.outputs[0], out.inputs['Volume'])
    # break the gas into wisps: the volume's own density times fractal noise, sharpened
    at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'density'
    nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.6 if kind == 'smoke' else 3.4; nz.inputs['Detail'].default_value = 6; nz.inputs['Roughness'].default_value = 0.6
    mr = nt.nodes.new('ShaderNodeMapRange'); L(nz.outputs['Fac'], mr.inputs['Value']); mr.inputs['From Min'].default_value = 0.38; mr.inputs['From Max'].default_value = 0.72
    mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; L(at.outputs['Fac'], mul.inputs[0]); L(mr.outputs['Result'], mul.inputs[1])
    k = nt.nodes.new('ShaderNodeMath'); k.operation = 'MULTIPLY'; k.name = 'k'; L(mul.outputs[0], k.inputs[0])
    pv.inputs['Density Attribute'].default_value = ''
    if kind == 'smoke':
        pv.inputs['Color'].default_value = (0.92, 0.9, 0.88, 1); pv.inputs['Anisotropy'].default_value = 0.45
        k.inputs[1].default_value = 2.2; L(k.outputs[0], pv.inputs['Density'])
    else:   # glowing gas: white emission that follows the density, tinted by the game from white-hot to dark red as it cools
        pv.inputs['Color'].default_value = (0, 0, 0, 1); pv.inputs['Emission Color'].default_value = (1, 1, 1, 1)
        k.inputs[1].default_value = 2.4 if kind == 'fire' else 5.0; L(k.outputs[0], pv.inputs['Emission Strength'])
        d = nt.nodes.new('ShaderNodeMath'); d.operation = 'MULTIPLY'; d.inputs[1].default_value = 0.35; L(mul.outputs[0], d.inputs[0]); L(d.outputs[0], pv.inputs['Density'])
    return m
def gn_volume(obj, mat):
    ng = bpy.data.node_groups.new('pv', 'GeometryNodeTree'); ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = ng.nodes; gi = n.new('NodeGroupInput'); go = n.new('NodeGroupOutput')
    m2p = n.new('GeometryNodeMeshToPoints'); ra = n.new('GeometryNodeInputNamedAttribute'); ra.data_type = 'FLOAT'; ra.inputs['Name'].default_value = 'r'
    p2v = n.new('GeometryNodePointsToVolume'); sm = n.new('GeometryNodeSetMaterial'); sm.inputs['Material'].default_value = mat
    L = ng.links.new; L(gi.outputs[0], m2p.inputs['Mesh']); L(ra.outputs['Attribute'], m2p.inputs['Radius'])
    L(m2p.outputs['Points'], p2v.inputs['Points']); L(ra.outputs['Attribute'], p2v.inputs['Radius'])
    if 'Voxel Size' in p2v.inputs: p2v.inputs['Voxel Size'].default_value = 0.04
    p2v.inputs['Density'].default_value = 1.0
    L(p2v.outputs['Volume'], sm.inputs['Geometry']); L(sm.outputs['Geometry'], go.inputs[0])
    md = obj.modifiers.new('gn', 'NODES'); md.node_group = ng

for kind, scale in (('fire', 6.0), ('flame', 4.0), ('smoke', 5.6)):
    cam.ortho_scale = scale; co.location.z = 0.6 if kind == 'flame' else 0.25
    frames = simulate(kind); mat = gas_material(kind); tiles = []
    for f, (P, Rr) in enumerate(frames):
        me = bpy.data.meshes.new('p'); me.from_pydata([tuple(p) for p in P], [], []); at = me.attributes.new('r', 'FLOAT', 'POINT'); at.data.foreach_set('value', Rr.astype(np.float32))
        ob = bpy.data.objects.new('p', me); scn.collection.objects.link(ob); gn_volume(ob, mat)
        fade = (1 - f / F) ** 1.3; mat.node_tree.nodes['k'].inputs[1].default_value = {'smoke': 2.2, 'fire': 2.4, 'flame': 5.0}[kind] * (0.25 + 0.75 * fade)
        scn.render.filepath = os.path.join(OUT, f'_{kind}_{f:02d}.png'); bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(ob); bpy.data.meshes.remove(me)
    print('FLIPBOOK', kind, flush=True)
# the frames are packed into 4x4 atlases by fx_pack.py (plain Python with Pillow)
