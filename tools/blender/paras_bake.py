# Bake and export step of paras_outfit.py (run from it with exec, so it shares its names: hero, rig, MAT, OUT, SIZE, scn).
# Procedural bake shaders per surface type. Every part carries a 'tint' colour attribute (its base colour) and a 'trim'
# mask (gold-thread embroidery on cloth), so one shader per type serves the linen tunic, the indigo coat and the sash.
import bpy, os, math
OUTS = {}
def build(m, mtype):
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); L = nt.links.new
    def N(kind, **inp):
        n = nt.nodes.new(kind)
        for k, v in inp.items():
            if k.startswith('_'): setattr(n, k[1:], v); continue
            if hasattr(v, 'is_output'): L(v, n.inputs[k])
            else: n.inputs[k].default_value = v
        return n
    def mrange(x, a, b, c=0.0, d=1.0): return N('ShaderNodeMapRange', Value=x, **{'From Min': a, 'From Max': b, 'To Min': c, 'To Max': d}).outputs[0]
    def _mixn(dtype, a, b, f, ia, ib, out):
        n = nt.nodes.new('ShaderNodeMix'); n.data_type = dtype
        for i, v in ((0, f), (ia, a), (ib, b)):
            if hasattr(v, 'is_output'): L(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[out]
    def mix(a, b, f): return _mixn('RGBA', a, b, f, 6, 7, 2)
    def mixf(a, b, f): return _mixn('FLOAT', a, b, f, 2, 3, 0)
    def mul_c(a, b):
        n = nt.nodes.new('ShaderNodeMix'); n.data_type = 'RGBA'; n.blend_type = 'MULTIPLY'; n.inputs[0].default_value = 1.0
        for i, v in ((6, a), (7, b)):
            if hasattr(v, 'is_output'): L(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[2]
    def _math(op, a, b=0.0):
        n = nt.nodes.new('ShaderNodeMath'); n.operation = op
        for i, v in enumerate((a, b)):
            if hasattr(v, 'is_output'): L(v, n.inputs[i])
            else: n.inputs[i].default_value = v
        return n.outputs[0]
    def grey(x): return N('ShaderNodeCombineColor', Red=x, Green=x, Blue=x).outputs[0]
    geo = N('ShaderNodeNewGeometry'); tc = N('ShaderNodeTexCoord'); obj = tc.outputs['Object']
    tint = N('ShaderNodeAttribute', _attribute_name='tint').outputs['Color']
    trim = N('ShaderNodeSeparateColor', Color=N('ShaderNodeAttribute', _attribute_name='trim').outputs['Color']).outputs['Red']
    ao = N('ShaderNodeAmbientOcclusion', Distance=0.05, _samples=16).outputs['AO']
    point = geo.outputs['Pointiness']
    n1 = N('ShaderNodeTexNoise', Vector=obj, Scale=16.0, Detail=6.0).outputs['Fac']
    n2 = N('ShaderNodeTexNoise', Vector=obj, Scale=75.0, Detail=4.0).outputs['Fac']
    grime = mrange(ao, 0.35, 0.95, 1.0, 0.0)
    var = mrange(n1, 0.3, 0.7, 0.82, 1.15)
    glow = 0.0; metal = 0.0
    if mtype == 'armor':   # etched steel: arabesque cells engraved in bands, dark oxide in the cuts, bright worn edges, faint blue lines
        wear = _math('MULTIPLY', mrange(point, 0.55, 0.63), mrange(n1, 0.5, 0.68))
        cells = N('ShaderNodeTexVoronoi', Vector=obj, Scale=60.0, _feature='DISTANCE_TO_EDGE').outputs['Distance']
        petals = N('ShaderNodeTexWave', Vector=obj, Scale=22.0, _wave_type='RINGS', _rings_direction='SPHERICAL', Distortion=0.6).outputs['Fac']
        band = mrange(N('ShaderNodeTexNoise', Vector=obj, Scale=4.0).outputs['Fac'], 0.42, 0.5)
        etch = _math('MULTIPLY', mrange(petals, 0.06, 0.0), band)
        base = mix(mix(mul_c(tint, grey(var)), (0.75, 0.75, 0.78, 1), wear), (0.04, 0.035, 0.035, 1), _math('MAXIMUM', _math('MULTIPLY', etch, 0.9), _math('MULTIPLY', grime, 0.6)))
        rough = mixf(mixf(mixf(0.34, 0.22, wear), 0.6, etch), 0.75, grime); metal = mixf(1.0, 0.3, _math('MAXIMUM', etch, grime))
        lines = _math('MULTIPLY', mrange(N('ShaderNodeTexVoronoi', Vector=obj, Scale=9.0, _feature='DISTANCE_TO_EDGE').outputs['Distance'], 0.005, 0.0),
                      mrange(N('ShaderNodeTexNoise', Vector=obj, Scale=5.0).outputs['Fac'], 0.52, 0.57))
        glow = 0.0
        height = _math('ADD', _math('MULTIPLY', etch, -0.8), _math('MULTIPLY', n2, 0.12)); bump_s = 0.35
    elif mtype in ('cloth', 'accent'):   # woven cloth, dust towards the hem, gold-thread embroidery on the trim
        weave = _math('MULTIPLY', N('ShaderNodeTexWave', Vector=obj, Scale=320.0, _wave_type='BANDS', _bands_direction='X').outputs['Fac'],
                      N('ShaderNodeTexWave', Vector=obj, Scale=320.0, _wave_type='BANDS', _bands_direction='Y').outputs['Fac'])
        folds = N('ShaderNodeTexNoise', Vector=N('ShaderNodeMapping', Vector=obj, Scale=(6.0, 6.0, 1.5)).outputs[0], Scale=6.0, Detail=3.0).outputs['Fac']
        dust = _math('MULTIPLY', mrange(N('ShaderNodeSeparateXYZ', Vector=obj).outputs['Z'], 0.7, 0.1), mrange(n1, 0.3, 0.7))
        emb = _math('MAXIMUM', mrange(N('ShaderNodeTexWave', Vector=obj, Scale=28.0, _wave_type='BANDS', _bands_direction='Z').outputs['Fac'], 0.12, 0.02),
                    _math('MULTIPLY', mrange(N('ShaderNodeTexWave', Vector=obj, Scale=55.0, _wave_type='RINGS', _rings_direction='SPHERICAL').outputs['Fac'], 0.2, 0.05), 0.7))
        thread = _math('MULTIPLY', trim, emb)
        base = mix(mul_c(tint, grey(_math('MULTIPLY', var, mrange(weave, 0.0, 1.0, 0.86, 1.04)))), (0.42, 0.33, 0.24, 1), _math('MULTIPLY', dust, 0.4))   # the weave shows in the colour too
        base = mix(base, (0.5, 0.37, 0.14, 1), _math('MULTIPLY', thread, 0.8))
        base = mix(base, (0.01, 0.01, 0.015, 1), _math('MULTIPLY', grime, 0.55))
        rough = mixf(mixf(0.86, 0.96, dust), 0.42, thread); metal = _math('MULTIPLY', thread, 0.65)
        height = _math('ADD', _math('ADD', _math('MULTIPLY', weave, 0.25), _math('MULTIPLY', folds, 0.5)), _math('MULTIPLY', thread, 0.5)); bump_s = 0.4
    elif mtype == 'leather':
        crease = mrange(N('ShaderNodeTexVoronoi', Vector=obj, Scale=55.0, _feature='DISTANCE_TO_EDGE').outputs['Distance'], 0.0, 0.05)
        scuff = mrange(N('ShaderNodeTexNoise', Vector=N('ShaderNodeMapping', Vector=obj, Scale=(40.0, 40.0, 4.0)).outputs[0], Scale=3.0).outputs['Fac'], 0.6, 0.7)
        wear = _math('MAXIMUM', _math('MULTIPLY', mrange(point, 0.52, 0.58), mrange(n1, 0.4, 0.6)), _math('MULTIPLY', scuff, 0.5))
        base = mix(mul_c(tint, grey(var)), mul_c(tint, grey(1.7)), wear)
        base = mix(base, (0.015, 0.01, 0.008, 1), _math('MULTIPLY', grime, 0.6))
        rough = mixf(mixf(0.6, 0.42, wear), 0.85, grime)
        height = _math('ADD', _math('MULTIPLY', crease, 0.45), _math('MULTIPLY', n2, 0.25)); bump_s = 0.35
    elif mtype in ('hair', 'strand'):
        strands = N('ShaderNodeTexNoise', Vector=N('ShaderNodeMapping', Vector=obj, Scale=(220.0, 5.0, 220.0)).outputs[0], Scale=3.0, Detail=2.0).outputs['Fac']
        base = mix(mul_c(tint, grey(0.8)), mul_c(tint, grey(1.25)), strands); rough = 0.62
        height = strands; bump_s = 0.04
        if mtype == 'strand': glow = trim   # the streak's glowing strands
    elif mtype == 'blade':
        base = (0.8, 0.82, 0.86, 1); rough = mixf(0.16, 0.28, n2); metal = 1.0
        glow = mrange(point, 0.53, 0.6); height = n2; bump_s = 0.05
    elif mtype == 'skin':   # warm brown skin: blotches, faint redness, pores and darker creases
        pores = mrange(N('ShaderNodeTexVoronoi', Vector=obj, Scale=700.0, _feature='F1').outputs['Distance'], 0.0, 0.35)
        red = mrange(N('ShaderNodeTexNoise', Vector=obj, Scale=9.0).outputs['Fac'], 0.45, 0.7)
        base = mix(mul_c(tint, grey(var)), (0.5, 0.22, 0.16, 1), _math('MULTIPLY', red, 0.18))
        base = mix(base, (0.2, 0.09, 0.06, 1), _math('MULTIPLY', grime, 0.45))
        rough = mixf(0.42, 0.58, n2)
        height = _math('ADD', _math('MULTIPLY', pores, 0.25), _math('MULTIPLY', n2, 0.15)); bump_s = 0.18
    elif mtype in ('eye', 'iris', 'spark'):
        ring = mrange(N('ShaderNodeTexWave', Vector=obj, Scale=400.0, _wave_type='RINGS', _rings_direction='SPHERICAL').outputs['Fac'], 0.2, 0.9, 0.7, 1.2)
        base = mul_c(tint, grey(ring)) if mtype == 'iris' else tint; rough = 0.05; height = 0.0; bump_s = 0.0
    else:  # glow: the blue streak and the lightning line
        base = mul_c(tint, grey(0.35)); rough = 0.35; glow = 1.0; height = 0.0; bump_s = 0.0
    bump = N('ShaderNodeBump', Strength=min(1.0, bump_s * 2.2), Distance=0.003)
    if hasattr(height, 'is_output'): L(height, bump.inputs['Height'])
    bsdf = N('ShaderNodeBsdfPrincipled')
    for k, v in (('Base Color', base), ('Roughness', rough), ('Metallic', metal)):
        if hasattr(v, 'is_output'): L(v, bsdf.inputs[k])
        else: bsdf.inputs[k].default_value = v
    if mtype == 'skin': bsdf.inputs['Subsurface Weight'].default_value = 0.15
    if mtype in ('hair', 'strand'): bsdf.inputs['Specular IOR Level'].default_value = 0.25
    if mtype == 'glow' or (mtype == 'armor'):
        bsdf.inputs['Emission Color'].default_value = (0.3, 0.72, 1.0, 1)
        if hasattr(glow, 'is_output'): L(glow, bsdf.inputs['Emission Strength'])
        else: bsdf.inputs['Emission Strength'].default_value = glow * 1.5
    L(bump.outputs['Normal'], bsdf.inputs['Normal'])
    em = N('ShaderNodeEmission'); out = N('ShaderNodeOutputMaterial'); img = N('ShaderNodeTexImage')
    L(bsdf.outputs[0], out.inputs['Surface'])
    OUTS[m.name] = dict(nt=nt, bsdf=bsdf, em=em, out=out, img=img, base=base, rough=rough, metal=metal, glow=glow)
for m in list(MAT.values()): build(m, m.name.split('.')[1])

def set_pass(kind, images):
    for name, o in OUTS.items():
        nt, L = o['nt'], o['nt'].links.new
        for l in list(o['out'].inputs['Surface'].links): nt.links.remove(l)
        for l in list(o['em'].inputs['Color'].links): nt.links.remove(l)
        o['img'].image = images[name.split('.')[0]]; nt.nodes.active = o['img']
        if kind in ('NORMAL', 'AO'): L(o['bsdf'].outputs[0], o['out'].inputs['Surface']); continue
        v = o[kind]
        if hasattr(v, 'is_output'): L(v, o['em'].inputs['Color'])
        else: o['em'].inputs['Color'].default_value = (v, v, v, 1) if isinstance(v, float) else v
        L(o['em'].outputs[0], o['out'].inputs['Surface'])
bpy.ops.object.select_all(action='DESELECT'); hero.select_set(True); bpy.context.view_layer.objects.active = hero
scn.render.bake.margin = 16
world = bpy.data.worlds.new('w'); scn.world = world; world.light_settings.distance = 0.1
if os.environ.get('PREVIEW'):   # stop here and keep the full shaders for a Cycles preview of the model
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'hero_preview.blend')); print('PREVIEW SAVED'); raise SystemExit
if os.environ.get('NOBAKE') != '1':
    for kind, btype, color in (('base', 'EMIT', 'sRGB'), ('rough', 'EMIT', 'Non-Color'), ('metal', 'EMIT', 'Non-Color'), ('glow', 'EMIT', 'Non-Color'), ('NORMAL', 'NORMAL', 'Non-Color'), ('AO', 'AO', 'Non-Color')):
        ims = {}
        for reg in REGIONS:
            im = bpy.data.images.new(f'{reg}_{kind}', SIZE, SIZE); im.colorspace_settings.name = color; ims[reg] = im
        set_pass(kind, ims)
        if btype == 'NORMAL': scn.render.bake.normal_space = 'TANGENT'
        bpy.ops.object.bake(type=btype)
        for reg, im in ims.items():
            im.filepath_raw = os.path.join(OUT, f'{reg}_{kind}.png'); im.file_format = 'PNG'; im.save()
        print('BAKED', kind, flush=True)

# ---------- export: one material per region and surface (the game assigns the physical materials), skeleton and actions ----------
for m in MAT.values():
    m.node_tree.nodes.clear(); o = m.node_tree.nodes.new('ShaderNodeOutputMaterial'); b = m.node_tree.nodes.new('ShaderNodeBsdfPrincipled'); m.node_tree.links.new(b.outputs[0], o.inputs[0])
for ca in list(hero.data.color_attributes): hero.data.color_attributes.remove(ca)
add_animations_v2(rig)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'ninja-armored.glb'), export_format='GLB', export_animations=True, export_animation_mode='ACTIONS', export_apply=True, export_yup=True, export_skins=True, export_tangents=True, export_force_sampling=True, export_materials='EXPORT', export_image_format='NONE', export_frame_step=1, export_optimize_animation_size=True)
print('EXPORTED', OUT)
