# A Cycles preview of the sandstone kit at golden hour, for review before it goes in the game.
# Usage: blender python sandstone_preview.py -- world-kit.glb jaali.png out.png [samples]
import bpy, math, sys
args = sys.argv[sys.argv.index('--') + 1:]
KIT, JAALI, OUT = args[0], args[1], args[2]; SPP = int(args[3]) if len(args) > 3 else 32
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = SPP; scn.cycles.use_denoising = True
scn.render.resolution_x, scn.render.resolution_y = 1600, 900
scn.view_settings.view_transform = 'Filmic' if 'Filmic' in [i.identifier for i in scn.view_settings.bl_rna.properties['view_transform'].enum_items] else 'AgX'
bpy.ops.import_scene.gltf(filepath=KIT)
w = bpy.data.worlds.new('W'); scn.world = w; w.use_nodes = True; nt = w.node_tree; nt.nodes.clear()
sky = nt.nodes.new('ShaderNodeTexSky'); sky.sky_type = next(t for t in ('MULTIPLE_SCATTERING', 'NISHITA') if t in [i.identifier for i in sky.bl_rna.properties['sky_type'].enum_items])
for k, v in dict(sun_elevation=math.radians(9), sun_rotation=math.radians(-35), dust_density=4.0, air_density=1.2, sun_intensity=0.35).items():
    if hasattr(sky, k): setattr(sky, k, v)
bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.35; o = nt.nodes.new('ShaderNodeOutputWorld')
nt.links.new(sky.outputs[0], bg.inputs[0]); nt.links.new(bg.outputs[0], o.inputs[0])
sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN')); scn.collection.objects.link(sun)
sun.data.energy = 4.5; sun.data.color = (1.0, 0.66, 0.36); sun.data.angle = math.radians(0.6)
sun.rotation_euler = (math.radians(90 - 9), 0, math.radians(-35 + 90))

def mat(name, build):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial'); sh = build(t); t.links.new(sh.outputs[0], out.inputs[0]); return m
def sandstone(t, light=0.0):
    p = t.nodes.new('ShaderNodeBsdfPrincipled'); n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 0.9
    cr = t.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].color = (0.42 + light, 0.14 + light * 0.6, 0.07 + light * 0.4, 1); cr.color_ramp.elements[1].color = (0.7 + light, 0.42 + light, 0.2 + light * 0.5, 1)
    t.links.new(n.outputs['Fac'], cr.inputs[0])
    ao = t.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 0.25
    moss = t.nodes.new('ShaderNodeMix'); moss.data_type = 'RGBA'; moss.inputs['B'].default_value = (0.12, 0.17, 0.06, 1)
    inv = t.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 0.85; t.links.new(ao.outputs['AO'], inv.inputs[1])
    cl = t.nodes.new('ShaderNodeMath'); cl.operation = 'MULTIPLY'; cl.use_clamp = True; cl.inputs[1].default_value = 2.5; t.links.new(inv.outputs[0], cl.inputs[0])
    t.links.new(cl.outputs[0], moss.inputs['Factor']); t.links.new(cr.outputs[0], moss.inputs['A'])
    if light < 0.05:   # ashlar coursing, as the game's shader draws it
        tc = t.nodes.new('ShaderNodeTexCoord'); sx = t.nodes.new('ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Object'], sx.inputs[0])
        ad = t.nodes.new('ShaderNodeMath'); ad.operation = 'ADD'; t.links.new(sx.outputs[0], ad.inputs[0]); t.links.new(sx.outputs[1], ad.inputs[1])
        cb = t.nodes.new('ShaderNodeCombineXYZ'); t.links.new(ad.outputs[0], cb.inputs[0]); t.links.new(sx.outputs[2], cb.inputs[1])
        bk = t.nodes.new('ShaderNodeTexBrick'); bk.inputs['Scale'].default_value = 1.0; bk.inputs['Mortar Size'].default_value = 0.02
        bk.inputs['Brick Width'].default_value = 0.9; bk.inputs['Row Height'].default_value = 0.42; t.links.new(cb.outputs[0], bk.inputs['Vector'])
        mo = t.nodes.new('ShaderNodeMix'); mo.data_type = 'RGBA'; mo.inputs['B'].default_value = (0.2, 0.15, 0.1, 1)
        t.links.new(bk.outputs['Fac'], mo.inputs['Factor']); t.links.new(moss.outputs['Result'], mo.inputs['A']); t.links.new(mo.outputs['Result'], p.inputs['Base Color'])
    else: t.links.new(moss.outputs['Result'], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = 0.88
    bn = t.nodes.new('ShaderNodeBump'); bn.inputs['Strength'].default_value = 0.35; n2 = t.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 18
    t.links.new(n2.outputs['Fac'], bn.inputs['Height']); t.links.new(bn.outputs[0], p.inputs['Normal']); return p
def jaali(t):
    p = sandstone(t, 0.04); im = t.nodes.new('ShaderNodeTexImage'); im.image = bpy.data.images.load(JAALI)
    m = t.nodes.new('ShaderNodeMixShader'); tr = t.nodes.new('ShaderNodeBsdfTransparent')
    t.links.new(im.outputs['Color'], m.inputs[0]); t.links.new(tr.outputs[0], m.inputs[1]); t.links.new(p.outputs[0], m.inputs[2]); return m
def flat(c, rough=0.8, metal=0.0, emit=None):
    def b(t):
        p = t.nodes.new('ShaderNodeBsdfPrincipled'); p.inputs['Base Color'].default_value = (*c, 1); p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal
        if emit: p.inputs['Emission Color'].default_value = (*emit, 1); p.inputs['Emission Strength'].default_value = 3
        return p
    return b
M = {'stone': mat('P_stone', sandstone), 'tile': mat('P_tile', lambda t: sandstone(t, 0.06)), 'jaali': mat('P_jaali', jaali), 'wood': mat('P_wood', flat((0.25, 0.13, 0.06))),
     'cloth_red': mat('P_red', flat((0.45, 0.03, 0.03), 0.9)), 'cloth_indigo': mat('P_ind', flat((0.04, 0.05, 0.3), 0.9)), 'brass': mat('P_brass', flat((0.75, 0.5, 0.2), 0.3, 1.0)),
     'glow': mat('P_glow', flat((1, 0.4, 0.1), 0.5, 0, (1.0, 0.45, 0.12)))}
LAY = {'house': (0, 0, 0), 'tower': (-9.5, 5, 0.3), 'ruin_wall': (8.5, 1.5, -0.4), 'ruin_arch': (1, 13, 0), 'stairs': (13, 7, 0.6), 'prop_brazier': (-1.9, -3.6, 0)}
keep = []
for ob in list(scn.objects):
    if ob.type != 'MESH': continue
    key = next((k for k in sorted(LAY, key=len, reverse=True) if ob.name.startswith(k)), None)
    if not key: bpy.data.objects.remove(ob); continue
    x, y, r = LAY[key]; ob.location = (x, y, 0); ob.rotation_euler = (math.radians(90), 0, r) if False else (ob.rotation_euler[0], ob.rotation_euler[1], ob.rotation_euler[2] + r)
    mn = ob.active_material.name.split('.')[0] if ob.active_material else 'stone'
    ob.data.materials.clear(); ob.data.materials.append(M.get(mn, M['stone']))
    if key == 'prop_brazier':
        dup = ob.copy(); dup.data = ob.data; dup.location = (1.9, -3.6, 0); scn.collection.objects.link(dup)
bpy.ops.mesh.primitive_plane_add(size=120); g = bpy.context.active_object; g.data.materials.append(mat('P_sand', flat((0.62, 0.45, 0.28), 0.95)))
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam')); scn.collection.objects.link(cam); scn.camera = cam; cam.data.lens = 28
cam.location = (12.5, -15.5, 5.2); d = (cam.location - __import__('mathutils').Vector((-0.5, 3.5, 2.6))); cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
scn.render.filepath = OUT; bpy.ops.render.render(write_still=True); print('PREVIEW', OUT)
