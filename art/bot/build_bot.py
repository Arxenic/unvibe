"""Builds the Unvibe guide bot in Blender, exports a GLB for the app and renders preview stills.
Run:  blender -b -P build_bot.py -- <out_dir> [render]
Node names used by the app (web/guide3d.js): Bot, Head, Face, Body, ArmL, ArmR, Badge.
"""
import bpy, sys, os, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else os.path.dirname(__file__)
RENDER = 'render' in argv
HERE = os.path.dirname(os.path.abspath(__file__))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- materials ----------
def mat(name, color, rough=0.4, metal=0.0, emit=None, strength=0.0, coat=0.0, image=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if 'Coat Weight' in b.inputs: b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    if image:
        tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(image)
        nt.links.new(tex.outputs['Color'], b.inputs['Emission Color'])
        nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])
        b.inputs['Emission Strength'].default_value = strength
    return m

def srgb(h):  # hex -> linear rgb
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)

CREAM = mat('Cream', srgb('#EADBC8'), rough=0.42, coat=0.2)
VISOR = mat('Visor', srgb('#0C0C0E'), rough=0.08, coat=1.0)
AMBER = mat('Glow', srgb('#F5A623'), rough=0.3, emit=srgb('#FFA414'), strength=3.0)
SCARF = mat('Scarf', srgb('#F29A12'), rough=0.55)
DARK = mat('Dark', srgb('#26262A'), rough=0.35)
FACE = mat('FaceMat', (0, 0, 0), rough=0.2, image=os.path.join(HERE, 'face.png'), strength=2.2)
BADGE = mat('BadgeMat', (0, 0, 0), rough=0.2, image=os.path.join(HERE, 'badge.png'), strength=2.0)

# ---------- helpers ----------
def smooth(o, bevel=None, segs=8, sub=0):
    bpy.context.view_layer.objects.active = o
    if bevel:
        m = o.modifiers.new('bevel', 'BEVEL'); m.width = bevel; m.segments = segs; m.limit_method = 'NONE'
    if sub:
        m = o.modifiers.new('sub', 'SUBSURF'); m.levels = sub; m.render_levels = sub
    for p in o.data.polygons: p.use_smooth = True
    return o

def put(o, m, name, parent=None):
    o.name = name; o.data.materials.clear(); o.data.materials.append(m)
    if parent: o.parent = parent; o.matrix_parent_inverse = parent.matrix_world.inverted()
    return o

def cube(name, size, loc, m, bevel, parent=None, segs=10):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.object
    o.scale = size; bpy.ops.object.transform_apply(scale=True)
    smooth(o, bevel=bevel, segs=segs); return put(o, m, name, parent)

def sphere(name, r, loc, m, scale=(1, 1, 1), parent=None, seg=48):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=seg, ring_count=seg // 2); o = bpy.context.object
    o.scale = scale; bpy.ops.object.transform_apply(scale=True); smooth(o); return put(o, m, name, parent)

def empty(name, loc, parent=None):
    bpy.ops.object.empty_add(type='PLAIN_AXES', location=loc); e = bpy.context.object; e.name = name
    if parent: e.parent = parent; e.matrix_parent_inverse = parent.matrix_world.inverted()
    return e

# ---------- rig-like hierarchy (empties as pivots) ----------
bot = empty('Bot', (0, 0, 0))
body = empty('Body', (0, 0, 0.62), bot)
head = empty('Head', (0, 0, 0.9), body)          # neck pivot

# head shell: soft rounded box
cube('HeadShell', (1.34, 1.06, 1.0), (0, 0, 1.36), CREAM, 0.42, head, segs=12)
# cloud tuft on top
for i, (x, y, z, r) in enumerate([(-0.22, 0.05, 1.86, 0.25), (0.06, -0.04, 1.95, 0.28), (0.32, 0.08, 1.86, 0.22), (0.05, 0.24, 1.84, 0.23), (-0.4, -0.1, 1.78, 0.17), (0.45, -0.12, 1.76, 0.15)]):
    sphere(f'Tuft{i}', r, (x, y, z), CREAM, parent=head)
# visor + face
cube('Visor', (1.0, 0.2, 0.6), (0, -0.44, 1.34), VISOR, 0.27, head, segs=12)
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, -0.545, 1.34), rotation=(math.radians(90), 0, 0))
face = bpy.context.object; face.scale = (0.78, 0.44, 1); bpy.ops.object.transform_apply(scale=True)
put(face, FACE, 'Face', head)
# ear pods with glowing rings
for side, nm in ((-1, 'EarL'), (1, 'EarR')):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.25, depth=0.18, location=(side * 0.7, 0, 1.36), rotation=(0, math.radians(90), 0), vertices=64)
    ear = smooth(bpy.context.object, bevel=0.06, segs=4); put(ear, CREAM, nm, head)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.16, minor_radius=0.045, location=(side * 0.75, 0, 1.36), rotation=(0, math.radians(90), 0), major_segments=64, minor_segments=16)
    ring = smooth(bpy.context.object); put(ring, AMBER, nm + 'Ring', head)
    sphere(nm + 'Cap', 0.11, (side * 0.77, 0, 1.36), DARK, scale=(0.3, 1, 1), parent=head)

# body
sphere('Torso', 0.4, (0, 0, 0.5), CREAM, scale=(1.0, 0.9, 0.92), parent=body)
cube('BadgeBack', (0.28, 0.06, 0.24), (0, -0.345, 0.47), DARK, 0.08, body, segs=6)
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, -0.38, 0.47), rotation=(math.radians(90), 0, 0))
bd = bpy.context.object; bd.scale = (0.2, 0.18, 1); bpy.ops.object.transform_apply(scale=True); put(bd, BADGE, 'Badge', body)
# scarf: ring + tail
bpy.ops.mesh.primitive_torus_add(major_radius=0.34, minor_radius=0.13, location=(0, 0, 0.84), major_segments=64, minor_segments=24)
sc = smooth(bpy.context.object); sc.scale = (1.05, 0.95, 0.8); bpy.ops.object.transform_apply(scale=True); put(sc, SCARF, 'Scarf', body)
cube('ScarfTail', (0.24, 0.08, 0.46), (0.3, 0.28, 0.62), SCARF, 0.07, body)
bpy.data.objects['ScarfTail'].rotation_euler = (math.radians(-20), math.radians(-25), math.radians(15))

# arms (pivot at shoulder so the app can wave them)
for side, nm in ((-1, 'ArmL'), (1, 'ArmR')):
    piv = empty(nm, (side * 0.36, 0, 0.7), body)
    sphere(nm + 'Mesh', 0.12, (side * 0.47, -0.02, 0.5), CREAM, scale=(0.9, 0.9, 1.5), parent=piv)
    sphere(nm + 'Hand', 0.115, (side * 0.5, -0.05, 0.33), CREAM, parent=piv)
# legs
for side, nm in ((-1, 'LegL'), (1, 'LegR')):
    sphere(nm, 0.16, (side * 0.17, -0.03, 0.12), CREAM, scale=(1, 1.15, 0.95), parent=body)

# ---------- export GLB (modifiers applied) ----------
os.makedirs(OUT, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'guide.glb'), export_format='GLB', export_apply=True,
                          export_yup=True, export_texcoords=True, export_normals=True, export_materials='EXPORT',
                          export_image_format='AUTO', export_cameras=False, export_lights=False)
print('exported', os.path.join(OUT, 'guide.glb'))

if RENDER:
    # ---------- preview stills (Cycles, transparent) ----------
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = t; prefs.get_devices()
            for d in prefs.devices: d.use = True
            scene.cycles.device = 'GPU'; break
        except Exception: pass
    scene.cycles.samples = 128; scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 1024
    scene.view_settings.view_transform = 'Standard'; scene.view_settings.look = 'None'
    world = bpy.data.worlds.new('W'); scene.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.02, 0.02, 0.025, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6

    def area(name, loc, energy, size, color=(1, 1, 1)):
        bpy.ops.object.light_add(type='AREA', location=loc); l = bpy.context.object; l.name = name
        l.data.energy = energy; l.data.size = size; l.data.color = color
        d = Vector((0, 0, 1.0)) - l.location; l.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler(); return l
    area('Key', (-2.6, -3.2, 3.2), 520, 2.5)
    area('Fill', (3.0, -2.5, 1.6), 140, 3.0, (0.85, 0.9, 1))
    area('Rim', (1.5, 3.0, 2.8), 600, 1.5, (1, 0.62, 0.25))

    bpy.ops.object.camera_add(); cam = bpy.context.object; scene.camera = cam; cam.data.lens = 70
    def shoot(name, az_deg, el_deg=8, dist=6.4, target=(0, 0, 1.0)):
        a, e = math.radians(az_deg), math.radians(el_deg)
        cam.location = (dist * math.sin(a) * math.cos(e), -dist * math.cos(a) * math.cos(e), target[2] + dist * math.sin(e))
        d = Vector(target) - cam.location; cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(OUT, name); bpy.ops.render.render(write_still=True)
    shoot('guide-front.png', 0)
    shoot('guide-34.png', -28)
    shoot('guide-side.png', -80)
    # head close-up for the avatar
    scene.render.resolution_x = scene.render.resolution_y = 512
    shoot('guide-avatar.png', -18, 4, 3.4, (0, 0, 1.3))
