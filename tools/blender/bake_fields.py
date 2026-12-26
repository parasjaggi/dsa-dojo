# Bakes seamless procedural noise fields with Blender's own Noise and Voronoi textures.
# Each field is evaluated on a 4D torus (u and v wrapped into circles), so the result tiles with no seams.
# The fields are saved as .npy arrays; tools/blender/make_textures.py combines them into PBR texture sets.
# Usage: python bake_fields.py -- out_dir [size]
import bpy, math, sys, os
import numpy as np
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/fields'; N = int(args[1]) if len(args) > 1 else 2048
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 1
bpy.ops.mesh.primitive_plane_add(size=2); plane = bpy.context.active_object
img = bpy.data.images.new('bake', N, N, float_buffer=True)

# name: (kind, ru, rv, scale, detail, roughness, extra)
FIELDS = {
    'lo':    ('noise', 1.0, 1.0, 1.6, 4, 0.55, None),
    'mid':   ('noise', 1.0, 1.0, 5.0, 6, 0.6, None),
    'hi':    ('noise', 1.0, 1.0, 22.0, 4, 0.65, None),
    'grit':  ('noise', 1.0, 1.0, 90.0, 2, 0.7, None),
    'grain': ('noise', 6.0, 0.35, 6.0, 6, 0.6, None),       # stretched along v: wood grain, brushed metal
    'cells': ('voronoi', 1.0, 1.0, 9.0, 0, 0, 'F1'),         # pits and pebbles
    'cracks': ('voronoi', 1.0, 1.0, 4.0, 0, 0, 'DISTANCE_TO_EDGE'),
}

def build(kind, ru, rv, scale, detail, rough, extra):
    m = bpy.data.materials.new('f'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); L(tc.outputs['UV'], sep.inputs[0])
    def math_node(op, a, b=None):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = op
        (L(a, n.inputs[0]) if not isinstance(a, (int, float)) else n.inputs[0].__setattr__('default_value', a))
        if b is not None: (L(b, n.inputs[1]) if not isinstance(b, (int, float)) else n.inputs[1].__setattr__('default_value', b))
        return n.outputs[0]
    au = math_node('MULTIPLY', sep.outputs['X'], 2 * math.pi); av = math_node('MULTIPLY', sep.outputs['Y'], 2 * math.pi)
    cu = math_node('MULTIPLY', math_node('COSINE', au), ru); su = math_node('MULTIPLY', math_node('SINE', au), ru)
    cv = math_node('MULTIPLY', math_node('COSINE', av), rv); sv = math_node('MULTIPLY', math_node('SINE', av), rv)
    vec = nt.nodes.new('ShaderNodeCombineXYZ'); L(cu, vec.inputs[0]); L(su, vec.inputs[1]); L(cv, vec.inputs[2])
    if kind == 'noise':
        t = nt.nodes.new('ShaderNodeTexNoise'); t.noise_dimensions = '4D'
        t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = detail; t.inputs['Roughness'].default_value = rough
        out = t.outputs['Fac']
    else:
        t = nt.nodes.new('ShaderNodeTexVoronoi'); t.voronoi_dimensions = '4D'; t.feature = extra
        t.inputs['Scale'].default_value = scale; out = t.outputs['Distance']
    L(vec.outputs[0], t.inputs['Vector']); L(sv, t.inputs['W'])
    em = nt.nodes.new('ShaderNodeEmission'); L(out, em.inputs['Color']); mo = nt.nodes.new('ShaderNodeOutputMaterial'); L(em.outputs[0], mo.inputs['Surface'])
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img; nt.nodes.active = tn
    return m

for name, spec in FIELDS.items():
    plane.data.materials.clear(); plane.data.materials.append(build(*spec))
    bpy.ops.object.bake(type='EMIT', margin=0)
    a = np.array(img.pixels[:], dtype=np.float32).reshape(N, N, 4)[::-1, :, 0]
    np.save(os.path.join(OUT, name + '.npy'), a)
    print('FIELD', name, float(a.min()), float(a.max()))
