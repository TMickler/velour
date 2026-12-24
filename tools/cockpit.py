"""Renders cockpit.webp, the rider's own handlebars, with Blender (pip install "bpy==4.5.17", Python 3.11).

    python tools/cockpit.py out.png [width] [samples]

Units are metres: x right, y forward, z up, from the middle of the bar clamp.
A mass-start track bike: one narrow blade of a stem, wing-shaped bar tops, taped drops, and a fork whose
legs run up outside the head tube to a second crown under the stem.
"""
import math
import sys

import bpy
from mathutils import Matrix, Vector

out = sys.argv[1]
WIDTH = int(sys.argv[2]) if len(sys.argv) > 2 else 1000
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 48
WIDER = 1.35  # extra width at the sides, so the arms run off the screen when the bike leans
ASPECT = 0.56 / WIDER
CAMERA = (0, -0.42, 0.34)  # low, so the stem lies away from you
LOOK_AT = (0, 0, -0.02)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# ---------------------------------------------------------------- materials
def material(name, colour, rough=0.4, metal=0.0, coat=0.0, bump=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.04
    if bump:
        bump(m.node_tree, b)
    return m


def noise_bump(scale, strength, distance=0.001):
    def add(t, b):
        c = t.nodes.new('ShaderNodeTexCoord')
        n = t.nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = 4
        k = t.nodes.new('ShaderNodeBump')
        k.inputs['Strength'].default_value = strength
        k.inputs['Distance'].default_value = distance
        t.links.new(c.outputs['Object'], n.inputs['Vector'])
        t.links.new(n.outputs['Fac'], k.inputs['Height'])
        t.links.new(k.outputs['Normal'], b.inputs['Normal'])
    return add


def tape(t, b):
    """Wrapped tape: the edge of each turn shows as a slanted step along the bar. UV: u round, v metres along."""
    uv = t.nodes.new('ShaderNodeUVMap')
    sep = t.nodes.new('ShaderNodeSeparateXYZ')
    mul = t.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = 1 / 0.017
    add = t.nodes.new('ShaderNodeMath'); add.operation = 'ADD'
    frac = t.nodes.new('ShaderNodeMath'); frac.operation = 'FRACT'
    k = t.nodes.new('ShaderNodeBump'); k.inputs['Strength'].default_value = 1; k.inputs['Distance'].default_value = 0.0012
    n = t.nodes.new('ShaderNodeTexVoronoi'); n.inputs['Scale'].default_value = 900
    c = t.nodes.new('ShaderNodeTexCoord')
    k2 = t.nodes.new('ShaderNodeBump'); k2.inputs['Strength'].default_value = 0.35; k2.inputs['Distance'].default_value = 0.0004
    l = t.links.new
    l(uv.outputs['UV'], sep.inputs[0]); l(sep.outputs['Y'], mul.inputs[0]); l(mul.outputs[0], add.inputs[0])
    l(sep.outputs['X'], add.inputs[1]); l(add.outputs[0], frac.inputs[0]); l(frac.outputs[0], k.inputs['Height'])
    l(c.outputs['Object'], n.inputs['Vector']); l(n.outputs['Distance'], k2.inputs['Height'])
    l(k.outputs['Normal'], k2.inputs['Normal']); l(k2.outputs['Normal'], b.inputs['Normal'])


def weave(t, b):
    """Carbon twill under lacquer: small tiles catching the light in two directions."""
    c = t.nodes.new('ShaderNodeTexCoord')
    r = t.nodes.new('ShaderNodeMapping'); r.inputs['Rotation'].default_value = (0, 0, math.radians(45))
    k = t.nodes.new('ShaderNodeTexChecker'); k.inputs['Scale'].default_value = 620
    k.inputs['Color1'].default_value = (0.006, 0.006, 0.007, 1); k.inputs['Color2'].default_value = (0.034, 0.034, 0.036, 1)
    l = t.links.new
    l(c.outputs['Object'], r.inputs['Vector']); l(r.outputs['Vector'], k.inputs['Vector']); l(k.outputs['Color'], b.inputs['Base Color'])


CARBON = material('carbon', (0.02, 0.02, 0.02), 0.38, 0.0, 0.45, weave)
GLOSS = material('gloss black', (0.006, 0.006, 0.007), 0.3, 0, 0.6)
RED = material('pearl red', (0.42, 0.008, 0.012), 0.3, 0.55, 1.0)
WHITE = material('white', (0.85, 0.85, 0.83), 0.35)
TAPE = material('tape', (0.012, 0.012, 0.014), 0.62, 0, 0, tape)
GOLD = material('titanium', (0.75, 0.48, 0.2), 0.25, 1)
GLOVE = material('glove', (0.014, 0.015, 0.018), 0.75, 0, 0, noise_bump(700, 0.5))
SLEEVE = material('sleeve', (0.36, 0.012, 0.014), 0.55, 0, 0, noise_bump(1100, 0.25))
SKIN_GAP = material('cuff', (0.8, 0.8, 0.78), 0.6)


# ---------------------------------------------------------------- geometry
def smooth(points, per=14):
    """Catmull-Rom through tuples of any length."""
    pts = [points[0], *points, points[-1]]
    res = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1:i + 3]
        for s in range(per):
            t = s / per
            res.append(tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
                             for a, b, c, d in zip(p0, p1, p2, p3)))
    res.append(tuple(points[-1]))
    return res


def loft(name, stations, mat, up=(0, 0, 1), power=2.0, sides=48, per=14, cap=True):
    """Sweep a superellipse along stations of (x, y, z, half chord, half thickness)."""
    st = smooth(stations, per)
    pos = [Vector(s[:3]) for s in st]
    normal = Vector(up).normalized()
    verts, faces, uvs = [], [], []
    along = 0
    for i, p in enumerate(pos):
        tangent = (pos[min(i + 1, len(pos) - 1)] - pos[max(i - 1, 0)]).normalized()
        normal = (normal - tangent * normal.dot(tangent)).normalized()
        chord = tangent.cross(normal)
        if i:
            along += (p - pos[i - 1]).length
        for k in range(sides):
            a = 2 * math.pi * k / sides
            c, s = math.cos(a), math.sin(a)
            sup = lambda v: math.copysign(abs(v) ** (2 / power), v)
            verts.append(p + chord * sup(c) * st[i][3] + normal * sup(s) * st[i][4])
            uvs.append((k / sides, along))
    for i in range(len(pos) - 1):
        for k in range(sides):
            n = (k + 1) % sides
            faces.append((i * sides + k, i * sides + n, (i + 1) * sides + n, (i + 1) * sides + k))
    if cap:
        faces.append(tuple(range(sides))[::-1])
        faces.append(tuple((len(pos) - 1) * sides + k for k in range(sides)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new()
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v = mesh.loops[li].vertex_index
            u, w = uvs[v]
            if u == 0 and poly.index < len(faces) - 2 and poly.index % sides == sides - 1:
                u = 1
            layer.data[li].uv = (u, w)
    for poly in mesh.polygons:
        poly.use_smooth = len(poly.vertices) == 4
    mesh.materials.append(mat)
    mesh.validate()
    ob = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(ob)
    import bmesh
    bm = bmesh.new(); bm.from_mesh(mesh); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(mesh); bm.free()
    return ob


def capsule(bits, a, b, ra, rb):
    """Add a tapered capsule to a list of (centre, radius) balls, to be fused later."""
    a, b = Vector(a), Vector(b)
    n = max(2, int((b - a).length / (min(ra, rb) * 0.22)))
    for i in range(n + 1):
        t = i / n
        bits.append((a.lerp(b, t), ra + (rb - ra) * t))


def fuse(name, bits, mat, voxel=0.0016, rounds=6):
    """One smooth skin round a set of balls."""
    import bmesh
    bm = bmesh.new()
    for c, r in bits:
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r, matrix=Matrix.Translation(c))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh); bm.free()
    mesh.materials.append(mat)
    ob = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(ob)
    r = ob.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel; r.use_smooth_shade = True
    s = ob.modifiers.new('s', 'SMOOTH'); s.factor = 0.5; s.iterations = rounds
    return ob


def bolt(at, normal, radius=0.0042):
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=radius, depth=0.004, location=at)
    o = bpy.context.object
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector(normal).to_track_quat('Z', 'Y')
    o.data.materials.append(GOLD)
    b = o.modifiers.new('b', 'BEVEL'); b.width = 0.0008; b.segments = 3
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=radius * 0.5, depth=0.0042, location=Vector(at) + Vector(normal).normalized() * 0.0002)
    h = bpy.context.object
    h.rotation_mode = 'QUATERNION'
    h.rotation_quaternion = Vector(normal).to_track_quat('Z', 'Y')
    h.data.materials.append(GLOSS)


# ---------------------------------------------------------------- bars
for side in (-1, 1):
    X = lambda x, y, z, a, b: (side * x, y, z, a, b)
    bar = [
        X(0.0, 0.0, 0.0, 0.0165, 0.0165), X(0.022, 0.0, 0.0, 0.0165, 0.0165), X(0.040, 0.001, 0.0, 0.021, 0.0115),
        X(0.075, 0.004, -0.001, 0.0255, 0.0085), X(0.115, 0.012, -0.004, 0.0245, 0.0085), X(0.150, 0.030, -0.009, 0.0195, 0.0105),
        X(0.173, 0.058, -0.020, 0.0145, 0.0128), X(0.184, 0.080, -0.043, 0.0128, 0.0126), X(0.188, 0.086, -0.073, 0.0125, 0.0125),
        X(0.191, 0.070, -0.104, 0.0125, 0.0125), X(0.195, 0.034, -0.124, 0.0125, 0.0125), X(0.199, -0.015, -0.131, 0.0125, 0.0125),
        X(0.202, -0.066, -0.133, 0.0125, 0.0125),
    ]
    loft('bar', bar, CARBON)
    wrap = [(x, y, z, a + 0.0026, b + 0.0026) for x, y, z, a, b in bar[7:]]
    ref = (0, -1, 0.2)
    loft('tape', wrap, TAPE, up=ref)
    loft('plug', [X(0.202, -0.064, -0.133, 0.0152, 0.0152), X(0.2022, -0.070, -0.133, 0.0152, 0.0152), X(0.2023, -0.073, -0.133, 0.012, 0.012)], GOLD, up=ref, per=4)

# ---------------------------------------------------------------- stem, crowns, fork, head tube
SLOPE = 0.012
loft('stem', [
    (0, 0.021, 0.000, 0.0150, 0.0150), (0, 0.016, 0.000, 0.0185, 0.0205), (0, 0.000, 0.001, 0.0200, 0.0225), (0, -0.022, 0.003, 0.0165, 0.0225),
    (0, -0.055, 0.006, 0.0160, 0.0235), (0, -0.085, 0.009, 0.0190, 0.0250), (0, -0.115, SLOPE, 0.0195, 0.0250), (0, -0.137, SLOPE, 0.0140, 0.0220), (0, -0.147, SLOPE, 0.006, 0.0150),
], GLOSS, power=3.4)
axis = Vector((0, math.cos(math.radians(74.5)), -math.sin(math.radians(74.5))))  # down the steering axis
top = Vector((0, -0.107, -0.026))
for side in (-1, 1):
    # The leg: starts at the upper crown beside the stem, runs down outside the head tube, then past the wheel.
    at = lambda s, x, chord, thick, fore=0.0: (side * x, *(top + axis * s + Vector((0, fore, 0)))[1:], chord, thick)
    loft('leg', [at(-0.012, 0.030, 0.014, 0.004), at(0.0, 0.0335, 0.021, 0.0058), at(0.05, 0.035, 0.024, 0.0062), at(0.14, 0.036, 0.025, 0.0065),
                 at(0.25, 0.040, 0.025, 0.0068, 0.004), at(0.40, 0.044, 0.021, 0.006, 0.015), at(0.56, 0.047, 0.014, 0.005, 0.034)], RED, up=(1, 0, 0))
loft('crown', [(-0.036, *(top + axis * 0.004)[1:], 0.020, 0.0075), (-0.018, *(top + axis * 0.002)[1:], 0.025, 0.0095), (0.018, *(top + axis * 0.002)[1:], 0.025, 0.0095),
               (0.036, *(top + axis * 0.004)[1:], 0.020, 0.0075)], RED)
loft('head tube', [(0, *(top + axis * s + Vector((0, -0.02, 0)))[1:], c, 0.0165) for s, c in ((0.012, 0.045), (0.06, 0.055), (0.15, 0.06))], GLOSS, up=(1, 0, 0), power=2.4)
loft('top tube', [(0, -0.130, -0.050, 0.016, 0.022), (0, -0.30, -0.055, 0.015, 0.022), (0, -0.6, -0.06, 0.014, 0.02)], GLOSS, power=2.8)

for y in (-0.096, -0.123):
    bolt((0, y, 0.0352 if y > -0.11 else 0.0372), (0, 0, 1), 0.0045)
for x in (-0.0095, 0.0095):
    bolt((x, 0.010, 0.0208), (0, 0.35, 1), 0.0034)

# Name along the top of the stem, read from the saddle.
text = bpy.data.curves.new('name', 'FONT')
text.body = 'VELOUR'
text.size = 0.0150
text.align_x = 'CENTER'
text.align_y = 'CENTER'
text.space_character = 1.12
text.extrude = 0.0001
name = bpy.data.objects.new('name', text)
# The stem climbs a little towards the saddle, so the lettering is tipped to lie on it.
name.matrix_world = Matrix.Translation((0, -0.046, 0.0297)) @ Matrix.Rotation(math.radians(-6.5), 4, 'X') @ Matrix.Rotation(math.radians(90), 4, 'Z')
scene.collection.objects.link(name)
text.materials.append(WHITE)

# The computer: life size (49 x 76 mm), lying along the top of the stem. view3d.js writes the numbers on its screen, at the
# corners printed at the end (as fractions of the finished picture's width, from its top left).
TILT = Matrix.Translation((0, -0.040, 0.0400)) @ Matrix.Rotation(math.radians(8), 4, 'X')


def slab(half, at, m, bevel):
    bpy.ops.mesh.primitive_cube_add(size=2)
    o = bpy.context.object
    for v in o.data.vertices:
        v.co = [c * h for c, h in zip(v.co, half)]
    b = o.modifiers.new('bevel', 'BEVEL')
    b.width, b.segments, b.limit_method = bevel, 6, 'NONE'
    o.matrix_world = TILT @ Matrix.Translation(at)
    o.data.shade_smooth()
    o.data.materials.append(m)


CASE = material('case', (0.012, 0.013, 0.015), rough=0.38)
GLASS = material('glass', (0.004, 0.005, 0.007), rough=0.12)
SCREEN = (0.0205, 0.0330)
slab((0.0245, 0.0380, 0.0060), (0, 0, 0), CASE, 0.0052)
slab((0.0222, 0.0352, 0.0010), (0, 0, 0.0059), GLASS, 0.0009)
for x in (-1, 1):
    slab((0.0010, 0.0060, 0.0020), (x * 0.0246, 0.010, 0), RED, 0.0008)
slab((0.0110, 0.0150, 0.0060), (0, 0, -0.0085), CASE, 0.0030)

# No front wheel: from a low racing position the bars and stem hide it.

# ---------------------------------------------------------------- hands on the drops
for side in (-1, 1):
    # The grip: this stretch of the drop, from the little finger forward to the index finger.
    back, front = Vector((side * 0.1965, 0.006, -0.1285)), Vector((side * 0.1912, 0.069, -0.106))
    ax = (front - back).normalized()
    outward = Vector((side, 0, 0)); outward = (outward - ax * outward.dot(ax)).normalized()
    upward = (ax.cross(outward) * -side).normalized()
    if upward.z < 0:
        upward = -upward
    around = lambda p, deg, r: p + (upward * math.cos(math.radians(deg)) + outward * math.sin(math.radians(deg))) * r
    wrist = Vector((side * 0.226, -0.068, -0.068))
    hand = []
    knuckles = []
    for i in range(4):
        p = back.lerp(front, i / 3) + ax * 0.002
        size = (0.0082, 0.0092, 0.0095, 0.0092)[i]
        knuckle = around(p, 58, 0.0375 + 0.002 * (i in (1, 2)))
        second = around(p + ax * 0.004, 122, 0.0345)
        third = around(p + ax * 0.003, 190, 0.0265)
        tip = around(p, 245, 0.0245)
        knuckles.append(knuckle)
        capsule(hand, knuckle, second, size * 1.25, size * 1.08)
        capsule(hand, second, third, size * 1.08, size)
        capsule(hand, third, tip, size * 0.95, size * 0.85)
        capsule(hand, wrist.lerp(back, 0.12), knuckle, 0.0185, size * 1.4)  # back of the hand
        capsule(hand, wrist.lerp(back, 0.35), around(p, 25, 0.030), 0.016, 0.0115)  # palm
    for a, b in zip(knuckles, knuckles[1:]):
        capsule(hand, a, b, 0.0112, 0.0112)
        capsule(hand, wrist.lerp(a, 0.55), wrist.lerp(b, 0.55), 0.0165, 0.0165)
    # The hand closes over the top of the bar, and the thumb comes round the inside.
    for i in range(3):
        p = back.lerp(front, i / 3)
        capsule(hand, wrist, around(p, 28, 0.0285), 0.0175, 0.0125)
        capsule(hand, wrist, around(p, 0, 0.0275), 0.0170, 0.0115)
    base = around(back + ax * 0.002, -22, 0.031)
    joint = around(back + ax * 0.026, -58, 0.0295)
    end = around(back + ax * 0.047, -100, 0.0262)
    capsule(hand, wrist, base, 0.017, 0.0145)
    capsule(hand, base, joint, 0.0145, 0.0108)
    capsule(hand, joint, end, 0.0108, 0.0092)
    capsule(hand, wrist, wrist + Vector((side * 0.006, -0.028, 0.013)), 0.0215, 0.0235)
    fuse('hand', hand, GLOVE)
    elbow = Vector((side * 0.300, -0.330, 0.060))
    direction = (elbow - wrist).normalized()
    shoulder = wrist + direction * 0.62
    cuff = []
    capsule(cuff, wrist + direction * 0.030, wrist + direction * 0.040, 0.0288, 0.0292)
    fuse('cuff', cuff, SKIN_GAP, 0.0014, 8)
    arm = []
    capsule(arm, wrist + direction * 0.040, wrist + direction * 0.150, 0.0262, 0.037)
    capsule(arm, wrist + direction * 0.150, elbow, 0.037, 0.043)
    capsule(arm, elbow, shoulder, 0.043, 0.050)
    fuse('sleeve', arm, SLEEVE, 0.0025, 10)

# ---------------------------------------------------------------- light: open sky above, warm boards below
world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
t = world.node_tree
coord = t.nodes.new('ShaderNodeTexCoord')
sep = t.nodes.new('ShaderNodeSeparateXYZ')
ramp = t.nodes.new('ShaderNodeValToRGB')
half = t.nodes.new('ShaderNodeMath'); half.operation = 'MULTIPLY_ADD'; half.inputs[1].default_value = 0.5; half.inputs[2].default_value = 0.5
e = ramp.color_ramp.elements
e[0].position, e[0].color = 0.0, (0.30, 0.19, 0.09, 1)
e[1].position, e[1].color = 1.0, (0.10, 0.16, 0.27, 1)
for at, c in ((0.47, (0.42, 0.28, 0.14, 1)), (0.495, (0.10, 0.10, 0.11, 1)), (0.52, (0.85, 0.92, 1.0, 1)), (0.68, (0.26, 0.36, 0.52, 1))):
    x = e.new(at); x.color = c
t.links.new(coord.outputs['Generated'], sep.inputs[0]); t.links.new(sep.outputs['Z'], half.inputs[0])
t.links.new(half.outputs[0], ramp.inputs['Fac']); t.links.new(ramp.outputs['Color'], t.nodes['Background'].inputs['Color'])
t.nodes['Background'].inputs['Strength'].default_value = 0.9
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.2; sun.angle = math.radians(1.2); sun.color = (1, 0.94, 0.84)
so = bpy.data.objects.new('sun', sun); so.rotation_euler = (math.radians(-38), math.radians(28), 0); scene.collection.objects.link(so)

# ---------------------------------------------------------------- camera and render
cam = bpy.data.cameras.new('c'); cam.angle = 2 * math.atan(math.tan(math.radians(32)) * WIDER); cam.clip_start = 0.01
co = bpy.data.objects.new('c', cam); co.location = CAMERA; scene.collection.objects.link(co)
co.rotation_mode = 'QUATERNION'
co.rotation_quaternion = (Vector(LOOK_AT) - co.location).to_track_quat('-Z', 'Y')
scene.camera = co
r = scene.render
r.engine = 'CYCLES'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
r.resolution_x, r.resolution_y = WIDTH, int(WIDTH * ASPECT)
r.film_transparent = True
r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.view_settings.exposure = 0.35
r.filepath = out
from bpy_extras.object_utils import world_to_camera_view
bpy.context.view_layer.update()
print('SCREEN', [[round(v, 5) for v in (c.x, (1 - c.y) * scene.render.resolution_y / scene.render.resolution_x)] for c in (
    world_to_camera_view(scene, co, TILT @ Vector((x * SCREEN[0], y * SCREEN[1], 0.0069))) for x, y in ((-1, 1), (1, 1), (1, -1), (-1, -1)))])
bpy.ops.render.render(write_still=True)
