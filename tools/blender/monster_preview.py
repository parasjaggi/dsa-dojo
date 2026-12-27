# A Cycles preview of the dark-fantasy monsters (PR 4), rim-lit against the sandstone ruins at dusk, for review before
# they replace the originals.  Usage: blender python monster_preview.py -- monsters_dir world-kit.glb out.png name [name ...]
import bpy, math, sys, os
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]; DIR, KIT, OUT, NAMES = a[0], a[1], a[2], a[3:]
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene; scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 48; scn.cycles.use_denoising = True
scn.render.resolution_x, scn.render.resolution_y = 1600, 900
vt = [i.identifier for i in scn.view_settings.bl_rna.properties['view_transform'].enum_items]; scn.view_settings.view_transform = 'AgX' if 'AgX' in vt else 'Filmic'
w = bpy.data.worlds.new('W'); scn.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.06, 0.12, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
def light(kind, energy, color, rot, size=0.5, loc=(0, 0, 5)):
    l = bpy.data.objects.new(kind, bpy.data.lights.new(kind, kind)); scn.collection.objects.link(l); l.data.energy = energy; l.data.color = color
    l.rotation_euler = rot; l.location = loc
    if kind == 'SUN': l.data.angle = math.radians(size)
    else: l.data.size = size
    return l
light('SUN', 2.2, (1.0, 0.62, 0.32), (math.radians(78), 0, math.radians(-40)))            # the low amber sun from the front left
light('AREA', 900, (0.55, 0.85, 1.0), (math.radians(-60), 0, 0), 3.0, (0, 6, 4.5))         # a strong cool rim from behind
light('AREA', 120, (0.35, 0.4, 0.9), (math.radians(60), 0, math.radians(180)), 6.0, (0, -8, 3))   # indigo fill
bpy.ops.import_scene.gltf(filepath=KIT)
for o in list(scn.objects):
    if o.type == 'MESH' and not o.name.startswith('ruin_arch'): bpy.data.objects.remove(o)
for o in scn.objects:
    if o.type == 'MESH':
        o.location = (0, 7.5, 0); m = bpy.data.materials.new('st'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.45, 0.3, 0.2, 1); o.data.materials.clear(); o.data.materials.append(m)
bpy.ops.mesh.primitive_plane_add(size=60); g = bpy.context.active_object; gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.3, 0.22, 0.14, 1); g.data.materials.append(gm)
SURF = {'skin': (0.55, 0.0), 'horn': (0.4, 0.0), 'cloth': (0.85, 0.0), 'armor': (0.35, 0.9), 'rock': (0.9, 0.0), 'glow': (0.3, 0.0)}
for i, name in enumerate(NAMES):
    before = set(scn.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(DIR, name + '.glb')); new = [o for o in scn.objects if o not in before]
    alb = bpy.data.images.load(os.path.join(DIR, name + '_albedo.png')); nor = bpy.data.images.load(os.path.join(DIR, name + '_normal.png')); nor.colorspace_settings.name = 'Non-Color'
    for o in new:
        if o.parent is None: o.location.x += (i - (len(NAMES) - 1) / 2) * 2.6; o.rotation_euler.z += (0.35 if i == 0 else -0.35)
        if o.type != 'MESH': continue
        for m in o.data.materials:
            kind = m.name.split('.')[0]; m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); out = nt.nodes.new('ShaderNodeOutputMaterial'); p = nt.nodes.new('ShaderNodeBsdfPrincipled'); nt.links.new(p.outputs[0], out.inputs[0])
            ta = nt.nodes.new('ShaderNodeTexImage'); ta.image = alb; tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = nor; nm = nt.nodes.new('ShaderNodeNormalMap')
            nt.links.new(ta.outputs[0], p.inputs['Base Color']); nt.links.new(tn.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], p.inputs['Normal'])
            r, met = SURF.get(kind, (0.6, 0)); p.inputs['Roughness'].default_value = r; p.inputs['Metallic'].default_value = met
            if kind == 'glow': nt.links.new(ta.outputs[0], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = 25
            if kind == 'skin' and 'Subsurface Weight' in p.inputs: p.inputs['Subsurface Weight'].default_value = 0.08
cam = bpy.data.objects.new('C', bpy.data.cameras.new('C')); scn.collection.objects.link(cam); scn.camera = cam; cam.data.lens = 40
cam.location = (0.6, -7.2, 1.7); cam.rotation_euler = (-(cam.location - Vector((0, 0, 1.35))).to_track_quat('Z', 'Y').to_euler().x * 0 + math.radians(88), 0, math.radians(4))
scn.render.filepath = OUT; bpy.ops.render.render(write_still=True); print('PREVIEW', OUT)
