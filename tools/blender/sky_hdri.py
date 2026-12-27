# Renders the Dojo World sky as an HDRI: Blender's physical (Nishita) sky at golden hour, a low amber sun in a dusty desert sky.
# Usage: python sky_hdri.py -- out.hdr [width]
import bpy, math, sys
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = args[0] if args else '/tmp/sky.hdr'; W = int(args[1]) if len(args) > 1 else 2048
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
scn.render.engine = 'CYCLES'; scn.cycles.device = 'CPU'; scn.cycles.samples = 4; scn.cycles.use_denoising = False
scn.render.resolution_x = W; scn.render.resolution_y = W // 2; scn.render.resolution_percentage = 100
scn.view_settings.view_transform = 'Standard'; scn.view_settings.look = 'None'; scn.view_settings.exposure = 0
world = bpy.data.worlds.new('Sky'); scn.world = world; world.use_nodes = True
nt = world.node_tree; nt.nodes.clear()
sky = nt.nodes.new('ShaderNodeTexSky'); types = [i.identifier for i in sky.bl_rna.properties['sky_type'].enum_items]
sky.sky_type = next(t for t in ('MULTIPLE_SCATTERING', 'NISHITA', 'SINGLE_SCATTERING') if t in types)
for k, v in dict(sun_elevation=math.radians(9), sun_rotation=math.radians(30), altitude=400, air_density=1.2, dust_density=4.0, aerosol_density=4.0, ozone_density=1.0, sun_size=math.radians(0.8), sun_intensity=0.35).items():
    if hasattr(sky, k): setattr(sky, k, v)
bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Strength'].default_value = 0.2
out = nt.nodes.new('ShaderNodeOutputWorld')
nt.links.new(sky.outputs['Color'], bg.inputs['Color']); nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
cam_d = bpy.data.cameras.new('Pano'); cam_d.type = 'PANO'
if hasattr(cam_d, 'panorama_type'): cam_d.panorama_type = 'EQUIRECTANGULAR'
else: cam_d.cycles.panorama_type = 'EQUIRECTANGULAR'
cam = bpy.data.objects.new('Pano', cam_d); scn.collection.objects.link(cam); scn.camera = cam
cam.rotation_euler = (math.radians(90), 0, 0)
scn.render.image_settings.file_format = 'HDR'; scn.render.filepath = OUT
bpy.ops.render.render(write_still=True)
# Below the horizon the physical sky is a dark void. Replace it with warm sunlit sand so the image-based light
# bounces warm light up into shadows, like light off a desert floor; then clamp the sun disc so it cannot spike.
import numpy as np
im = bpy.data.images.load(OUT); w, h = im.size; a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4)
horizon = a[h // 2 + 2].mean(axis=0)[:3]
ground = np.array([0.62, 0.50, 0.36], np.float32) * float(horizon.mean()) * 0.55
rows = np.arange(h)[:, None]; t = np.clip((h // 2 - rows) / (h * 0.04), 0, 1)[..., None]  # 0 at the horizon, 1 a little below it
a[..., :3] = np.where(rows[..., None] < h // 2, a[..., :3] * (1 - t) + ground * t, a[..., :3])
a[..., :3] = np.minimum(a[..., :3], 60.0)
im.pixels[:] = a.ravel(); im.file_format = 'HDR'; im.filepath_raw = OUT; im.save()
print('SKY', OUT, sky.sky_type)
