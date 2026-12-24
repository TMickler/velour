"""Renders the sprites round the track with Blender (pip install "bpy==4.5.17", Python 3.11).

    python tools/crowd.py crowd out.png [samples]   16 spectators and 3 palms on one 1024 x 1024 sheet
    python tools/crowd.py blimp out.png [samples]   the blimp, 1024 x 420 (needs pillow for the lettering)
"""
import math
import random
import sys
import tempfile

import bpy
from mathutils import Vector

what, out = sys.argv[1:3]
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 32
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
random.seed(11)
made = {}


def paint(colour, rough=0.8, bump=0.0, scale=30):
    key = (*colour, rough)
    if key not in made:
        m = bpy.data.materials.new('paint')
        m.use_nodes = True
        t = m.node_tree
        b = t.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*colour, 1)
        b.inputs['Roughness'].default_value = rough
        if bump:
            n = t.nodes.new('ShaderNodeTexNoise')
            n.inputs['Scale'].default_value = scale
            c = t.nodes.new('ShaderNodeTexCoord')
            t.links.new(c.outputs['Object'], n.inputs['Vector'])
            k = t.nodes.new('ShaderNodeBump')
            k.inputs['Strength'].default_value = bump
            k.inputs['Distance'].default_value = 0.03
            t.links.new(n.outputs['Fac'], k.inputs['Height'])
            t.links.new(k.outputs['Normal'], b.inputs['Normal'])
        made[key] = m
    return made[key]


def ball(at, size, m, turn=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, location=at, rotation=turn)
    o = bpy.context.object
    o.scale = size if isinstance(size, tuple) else (size,) * 3
    o.data.shade_smooth()
    o.data.materials.append(m)
    return o


def limb(points, radii, m):
    c = bpy.data.curves.new('limb', 'CURVE')
    c.dimensions = '3D'
    c.bevel_depth = 1
    c.bevel_resolution = 5
    c.use_fill_caps = True
    s = c.splines.new('POLY')
    s.points.add(len(points) - 1)
    for p, at, r in zip(s.points, points, radii):
        p.co, p.radius = (*at, 1), r
    o = bpy.data.objects.new('limb', c)
    scene.collection.objects.link(o)
    c.materials.append(m)
    for at, r in zip(points, radii):
        ball(at, r, m)


SKIN = [(0.55, 0.30, 0.19), (0.32, 0.155, 0.085), (0.66, 0.41, 0.29), (0.13, 0.060, 0.035)]
SHIRT = [(0.86, 0.60, 0.02), (0.02, 0.32, 0.10), (0.82, 0.82, 0.80), (0.62, 0.04, 0.03), (0.03, 0.13, 0.46), (0.86, 0.60, 0.02), (0.80, 0.24, 0.04), (0.10, 0.45, 0.55)]
HAIR = [(0.012, 0.009, 0.007), (0.05, 0.025, 0.012), (0.22, 0.12, 0.05), (0.30, 0.29, 0.28)]


def person(x, z, i):
    """Someone facing the track (towards -y), feet at height z. Two in five are on their feet."""
    skin, shirt = paint(SKIN[(i * 3 + i // 4) % 4], 0.6), paint(SHIRT[(i * 5 + i // 8) % 8], 0.9, 0.5, 14)
    legs = paint([(0.03, 0.05, 0.12), (0.05, 0.05, 0.055), (0.30, 0.25, 0.18)][i % 3], 0.9)
    hair = paint(HAIR[(i * 7 // 3) % 4], 0.7, 0.8, 40)
    up = i % 5 in (1, 4)
    hip = 0.90 if up else 0.52
    wide = random.uniform(0.93, 1.08)
    turn = random.uniform(-0.10, 0.10)
    at = lambda dx, dy, dz: (x + dx * wide + dy * turn, dy, z + dz)
    for side in (-1, 1):
        if up:
            limb([at(side * 0.10, 0, hip), at(side * 0.12, -0.02, 0.48), at(side * 0.13, 0.02, 0.07)], [0.088, 0.062, 0.045], legs)
        else:
            knee = side * random.uniform(0.12, 0.20)
            limb([at(side * 0.10, 0, hip), at(knee, -0.42, 0.53), at(knee, -0.36, 0.08)], [0.088, 0.070, 0.046], legs)
        ball(at(side * 0.14, -0.10 if up else -0.42, 0.045), (0.050, 0.13, 0.045), paint((0.75, 0.75, 0.75) if i % 2 else (0.05, 0.05, 0.05)))
    limb([at(-0.07, 0, hip + 0.03), at(0.07, 0, hip + 0.03)], [0.115, 0.115], legs)
    limb([at(0, 0, hip + 0.13), at(0, 0.0, hip + 0.24), at(0, 0.0, hip + 0.43)], [0.150, 0.158, 0.135], shirt)
    limb([at(-0.15, 0, hip + 0.46), at(0.15, 0, hip + 0.46)], [0.080, 0.080], shirt)
    limb([at(0, 0, hip + 0.50), at(0, -0.02, hip + 0.60)], [0.055, 0.052], skin)
    head = at(0, -0.03, hip + 0.71)
    ball(head, (0.082, 0.098, 0.115), skin)
    ball((head[0], head[1] + 0.022, head[2] + 0.028), (0.090, 0.100, 0.108), hair)
    ball((head[0], head[1] - 0.098, head[2] - 0.012), (0.014, 0.018, 0.020), skin)
    if i % 4 == 2:  # a cap
        cap = paint(SHIRT[(i * 3 + 1) % 8], 0.8)
        ball((head[0], head[1], head[2] + 0.05), (0.094, 0.106, 0.075), cap)
        ball((head[0], head[1] - 0.12, head[2] + 0.045), (0.072, 0.07, 0.010), cap)
    if i % 4 == 3:  # sunglasses
        ball((head[0], head[1] - 0.075, head[2] + 0.018), (0.070, 0.032, 0.020), paint((0.01, 0.01, 0.012), 0.2))
    pose = [0, 2, 1, 0, 3, 1, 0, 2, 1, 3, 0, 2, 1, 0, 2, 0][i]
    for side in (-1, 1):
        shoulder = at(side * 0.19, 0, hip + 0.46)
        if pose == 2 or (pose == 3 and side == 1):  # arms in the air
            elbow, hand = at(side * 0.30, -0.06, hip + 0.68), at(side * random.uniform(0.20, 0.34), -0.10, hip + 0.93)
        elif pose == 1:  # clapping
            elbow, hand = at(side * 0.26, -0.12, hip + 0.24), at(side * 0.03, -0.32, hip + 0.38)
        else:  # hands on knees, or by the sides
            elbow, hand = at(side * 0.27, 0.0 if up else -0.08, hip + 0.22), at(side * (0.24 if up else 0.13), -0.08 if up else -0.34, hip + (0.0 if up else 0.10))
        middle = tuple((a * 0.45 + b * 0.55) for a, b in zip(shoulder, elbow))
        limb([shoulder, middle], [0.062, 0.056], shirt)
        limb([middle, elbow, hand], [0.040, 0.038, 0.030], skin)
        ball(hand, (0.036, 0.036, 0.050), skin)


def palm(x, z, tall, seed):
    """A coconut palm, drawn at 1 : 2.1 so it fits on the sheet."""
    rng = random.Random(seed)
    bend = rng.uniform(-0.35, 0.35)
    trunk = [(x + bend * (k / 12) ** 2 - bend * 0.5, 0, z + tall * k / 12) for k in range(13)]
    limb(trunk, [0.085 - 0.040 * (k / 12) ** 0.6 for k in range(13)], paint((0.27, 0.205, 0.145), 0.95, 0.9, 25))
    top = Vector(trunk[-1])
    greens = [paint(c, 0.55) for c in ((0.050, 0.120, 0.022), (0.085, 0.165, 0.030), (0.032, 0.085, 0.020))]
    for f in range(24):
        a = f * 2.4 + rng.uniform(-0.2, 0.2)
        rise = rng.uniform(-0.35, 1.15)
        reach = rng.uniform(1.0, 1.28)
        out_ = Vector((math.cos(a), math.sin(a) * 0.8, 0))
        spine = []
        for k in range(15):
            t = k / 14
            spine.append(top + out_ * reach * (t * math.cos(rise * 0.7)) + Vector((0, 0, reach * (math.sin(rise) * t - 0.95 * t * t))))
        verts, faces = [], []
        for k in range(1, 15):
            along = (spine[k] - spine[k - 1]).normalized()
            side = along.cross(Vector((0, 0, 1))).normalized()
            for j in range(3):
                base = spine[k - 1].lerp(spine[k], j / 3)
                t = (k - 1 + j / 3) / 14
                long_ = 0.40 * math.sin(math.pi * min(1, 0.12 + t * 0.9)) ** 0.7 * rng.uniform(0.85, 1.1)
                for s in (-1, 1):
                    tip = base + side * s * long_ * 0.72 + along * long_ * 0.5 + Vector((0, 0, -long_ * rng.uniform(0.35, 0.65)))
                    n = len(verts)
                    verts += [base - along * 0.014, base + along * 0.014, tip]
                    faces.append((n, n + 1, n + 2))
        mesh = bpy.data.meshes.new('frond')
        mesh.from_pydata(verts, [], faces)
        mesh.materials.append(greens[f % 3])
        scene.collection.objects.link(bpy.data.objects.new('frond', mesh))
        limb([tuple(p) for p in spine[::2]], [0.014] * 8, greens[1])
    for k in range(6):
        ball(tuple(top + Vector((math.cos(k) * 0.09, math.sin(k) * 0.09 - 0.04, -0.09))), 0.052, paint((0.10, 0.13, 0.03), 0.6))


def light(kind, at, energy, colour=(1, 1, 1), angle=0.02):
    l = bpy.data.lights.new(kind, 'SUN')
    l.energy, l.color, l.angle = energy, colour, angle
    o = bpy.data.objects.new(kind, l)
    o.rotation_euler = Vector(at).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(o)


if what == 'crowd':
    W, H, SPAN = 1024, 1024, 8.0  # one metre is 128 pixels
    for i in range(16):
        person(-3.5 + i % 8, 4 - 1.86 * (1 + i // 8), i)
    for i in range(3):
        palm(-4 + SPAN * (i + 0.5) / 3, -3.98, (3.05, 2.55, 2.85)[i], i + 5)
    centre = (0, 0)
else:
    from PIL import Image, ImageDraw, ImageFont
    W, H, SPAN = 1024, 420, 10.6
    # Lettering painted on a flat picture and wrapped on from the side.
    big = Image.new('RGB', (2048, 1024), (236, 238, 241))
    d = ImageDraw.Draw(big)
    d.rectangle((0, 690, 2048, 760), fill=(196, 32, 32))
    d.rectangle((0, 772, 2048, 792), fill=(24, 60, 130))
    font = ImageFont.truetype(sys.argv[4], 300)
    d.text((1060, 520), 'VELOUR', font=font, fill=(196, 32, 32), anchor='mm')
    file = tempfile.mktemp('.png')
    big.save(file)
    skin = paint((0.9, 0.9, 0.9), 0.35)
    t = skin.node_tree
    c = t.nodes.new('ShaderNodeTexCoord')
    mapping = t.nodes.new('ShaderNodeMapping')
    mapping.inputs['Rotation'].default_value = (math.radians(-90), 0, 0)
    mapping.inputs['Scale'].default_value = (0.5, 0.5, 0.5)
    mapping.inputs['Location'].default_value = (0.5, 0.5, 0)
    image = t.nodes.new('ShaderNodeTexImage')
    image.image = bpy.data.images.load(file)
    t.links.new(c.outputs['Object'], mapping.inputs['Vector'])
    t.links.new(mapping.outputs['Vector'], image.inputs['Vector'])
    t.links.new(image.outputs['Color'], t.nodes['Principled BSDF'].inputs['Base Color'])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=96, rotation=(0, 0, 0))
    hull = bpy.context.object
    for v in hull.data.vertices:
        # Fuller at the nose (left), drawn out towards the tail, with shallow gores between the seams.
        k = v.co.x
        gore = 1 + 0.010 * abs(math.sin(8 * math.atan2(v.co.z, v.co.y)))
        fat = (1 - 0.14 * k - 0.05 * k * k) * gore
        v.co.y *= fat
        v.co.z *= fat
    hull.scale = (4.7, 1.22, 1.22)
    hull.data.shade_smooth()
    hull.data.materials.append(skin)
    red = paint((0.55, 0.012, 0.012), 0.4)
    for a in range(4):
        angle = math.pi / 4 + a * math.pi / 2
        s, k = math.cos(angle), math.sin(angle)
        verts = []
        for off in (-0.05, 0.05):
            for px, pr in ((2.9, 0.62), (3.75, 1.62), (4.75, 1.62), (4.6, 0.1)):
                verts.append((px, s * pr - k * off, k * pr + s * off))
        mesh = bpy.data.meshes.new('fin')
        mesh.from_pydata(verts, [], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
        mesh.materials.append(red)
        scene.collection.objects.link(bpy.data.objects.new('fin', mesh))
    ball((-0.55, 0, -1.34), (0.92, 0.27, 0.25), paint((0.80, 0.81, 0.83), 0.3))
    ball((-0.62, -0.05, -1.30), (0.80, 0.25, 0.11), paint((0.01, 0.015, 0.02), 0.1))
    for side in (-1, 1):
        limb([(0.05, side * 0.2, -1.36), (0.1, side * 0.55, -1.36)], [0.03, 0.03], paint((0.3, 0.3, 0.32)))
        limb([(-0.12, side * 0.55, -1.36), (0.32, side * 0.55, -1.36)], [0.10, 0.07], paint((0.35, 0.36, 0.38), 0.3))
    centre = (0, 0)

light('sun', (0.45, -0.75, 0.95) if what == 'crowd' else (-0.5, -0.55, 1.2), 3.4, (1, 0.94, 0.84), 0.03)
world = bpy.data.worlds.new('sky')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.62, 0.74, 0.95, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.75
scene.world = world
cam = bpy.data.cameras.new('camera')
cam.type = 'ORTHO'
cam.ortho_scale = SPAN
o = bpy.data.objects.new('camera', cam)
o.location = (centre[0], -30, centre[1])
o.rotation_euler = (math.radians(90), 0, 0)
scene.collection.objects.link(o)
scene.camera = o
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
