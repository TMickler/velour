"""Renders the hills round the track with Blender (pip install "bpy==4.5.17" numpy, Python 3.11).

    python tools/rio.py out.png [width] [samples]

All the way round, 45 degrees up to 3 degrees below the horizon, on a clear background. Distances and heights
are roughly those of Rio: Sugarloaf 400 m high, Corcovado 710 m with the statue on top.
Compass bearings are the game's, which run clockwise seen from above, so y is turned round for Blender.
"""
import math
import random
import sys

import bpy
import numpy as np
from mathutils import Vector

out = sys.argv[1]
WIDTH = int(sys.argv[2]) if len(sys.argv) > 2 else 2048
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 16
SUGARLOAF, CORCOVADO = -0.25, -2.3  # bearings, as in scenery.js
EYE = 8.0
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def hashed(x, y, seed):
    h = (x * 374761393 + y * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def noise(x, y, seed=0):
    x0, y0 = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = x - x0, y - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = hashed(x0, y0, seed) * (1 - fx) + hashed(x0 + 1, y0, seed) * fx
    b = hashed(x0, y0 + 1, seed) * (1 - fx) + hashed(x0 + 1, y0 + 1, seed) * fx
    return a * (1 - fy) + b * fy


def ridged(x, y, octaves, seed=0):
    total, weight, norm = 0, 1.0, 0
    for i in range(octaves):
        total = total + weight * (1 - np.abs(noise(x, y, seed + i) * 2 - 1))
        norm += weight
        x, y, weight = x * 2.07 + 3.1, y * 2.07 + 1.7, weight * 0.5
    return total / norm


def spot(b, r):
    return r * math.cos(b), r * math.sin(b)


def hill(x, y, b, r, height, wide, shape=2.0, squash=1.0, turn=0.0):
    cx, cy = spot(b, r)
    dx, dy = x - cx, y - cy
    c, s = math.cos(turn), math.sin(turn)
    u, v = dx * c + dy * s, (-dx * s + dy * c) * squash
    return height * np.exp(-((np.hypot(u, v) / wide) ** shape))


def ground(x, y):
    r = np.hypot(x, y)
    # Bend the ground plan a little, so that no hill is a perfect cone.
    wx = x + 160 * (noise(x / 420, y / 420, 60) - 0.5) + 60 * (noise(x / 130, y / 130, 61) - 0.5)
    wy = y + 160 * (noise(x / 420, y / 420, 70) - 0.5) + 60 * (noise(x / 130, y / 130, 71) - 0.5)
    z = np.zeros_like(x)
    peaks = [
        (CORCOVADO, 2150, 745, 360, 1.25, 1.0, 0.0), (CORCOVADO + 0.24, 2350, 520, 460, 1.6, 0.9, 0.5),
        (CORCOVADO - 0.28, 2300, 455, 420, 1.7, 1.0, 0.2), (CORCOVADO + 0.55, 2000, 400, 400, 1.8, 1.2, 0.8),
        (CORCOVADO - 0.62, 2500, 420, 520, 1.8, 1.0, 0.0),
        (1.9, 1900, 450, 380, 1.6, 1.2, 0.3), (2.25, 2300, 380, 480, 1.8, 1.0, 0.0), (1.52, 2400, 330, 420, 1.7, 1.0, 0.4),
        (2.7, 2600, 330, 520, 1.8, 1.0, 0.0), (1.0, 2900, 320, 520, 1.8, 0.8, 0.0), (0.55, 3300, 300, 520, 1.8, 0.8, 0.0),
        (-1.25, 2500, 300, 420, 1.8, 1.0, 0.2), (-0.85, 3100, 330, 460, 1.7, 1.0, 0.2),
    ]
    for p in peaks:
        z = np.maximum(z, hill(wx, wy, *p)) + 0.18 * np.minimum(z, hill(wx, wy, *p))
    # The far range: Dedo de Deus and the Serra dos Órgãos, 9 km off.
    b = np.arctan2(y, x)
    skyline = 900 + 330 * noise(b * 5 + 40, b * 0, 80) + 420 * ridged(b * 9 + 90, b * 0, 5, 81) ** 2
    z = np.maximum(z, skyline * np.exp(-(((r - 9000) / 1500) ** 2)))
    z = z + 14 * (noise(x / 300, y / 300, 5) - 0.3)
    rough = np.clip(z / 260, 0, 1)
    z = z + rough * (150 * (ridged(x / 620, y / 620, 6, 10) - 0.62) + 26 * (ridged(x / 110, y / 110, 4, 30) - 0.6))
    near = np.clip((6000 - r) / 2000, 0, 1)
    return z + near * np.clip(z / 60, 0, 1) * 9 * (noise(x / 17, y / 17, 50) + 0.6 * noise(x / 8, y / 8, 51))  # treetops


def grid(name, x, y, z):
    rows, cols = x.shape
    index = np.arange(rows * cols).reshape(rows, cols)
    faces = np.stack([index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]], -1).reshape(-1, 4)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(np.stack([x, -y, z], -1).reshape(-1, 3).tolist(), [], faces.tolist())
    mesh.shade_smooth()
    o = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(o)
    return o


# ---------------------------------------------------------------- materials
class Nodes:
    """Just enough to write shader sums on one line."""
    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.b = self.t.nodes['Principled BSDF']
        self.b.inputs['Roughness'].default_value = 0.9
        self.b.inputs['Specular IOR Level'].default_value = 0.1
        self.pos = self.t.nodes.new('ShaderNodeNewGeometry')

    def noise(self, scale, detail=5, stretch=(1, 1, 1)):
        k = self.t.nodes.new('ShaderNodeVectorMath')
        k.operation = 'MULTIPLY'
        k.inputs[1].default_value = [scale * s for s in stretch]
        self.t.links.new(self.pos.outputs['Position'], k.inputs[0])
        n = self.t.nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = 1
        n.inputs['Detail'].default_value = detail
        self.t.links.new(k.outputs[0], n.inputs['Vector'])
        return n.outputs['Fac']

    def ramp(self, value, stops):
        n = self.t.nodes.new('ShaderNodeValToRGB')
        e = n.color_ramp.elements
        while len(e) < len(stops):
            e.new(0.5)
        for el, (at, colour) in zip(e, stops):
            el.position = at
            el.color = (*colour, 1) if not isinstance(colour, (int, float)) else (colour, colour, colour, 1)
        self.t.links.new(value, n.inputs['Fac'])
        return n.outputs['Color']

    def mix(self, k, a, b, kind='MIX'):
        n = self.t.nodes.new('ShaderNodeMix')
        n.data_type = 'RGBA'
        n.blend_type = kind
        for socket, value in ((n.inputs['Factor'], k), (n.inputs[6], a), (n.inputs[7], b)):
            if isinstance(value, bpy.types.NodeSocket):
                self.t.links.new(value, socket)
            else:
                socket.default_value = value if isinstance(value, float) else (*value, 1)
        return n.outputs[2]

    def finish(self, colour, bump=None, depth=1.0):
        t = self.t
        if isinstance(colour, bpy.types.NodeSocket):
            t.links.new(colour, self.b.inputs['Base Color'])
        else:
            self.b.inputs['Base Color'].default_value = (*colour, 1)
        if bump is not None:
            k = t.nodes.new('ShaderNodeBump')
            k.inputs['Distance'].default_value = depth
            t.links.new(bump, k.inputs['Height'])
            t.links.new(k.outputs['Normal'], self.b.inputs['Normal'])
        # The air in between turns everything bluer and paler with distance.
        far = t.nodes.new('ShaderNodeCameraData').outputs['View Distance']
        curve = t.nodes.new('ShaderNodeMath')
        curve.operation = 'MULTIPLY'
        curve.inputs[1].default_value = -1 / 7500
        t.links.new(far, curve.inputs[0])
        e = t.nodes.new('ShaderNodeMath')
        e.operation = 'EXPONENT'
        t.links.new(curve.outputs[0], e.inputs[0])
        air = t.nodes.new('ShaderNodeEmission')
        air.inputs['Color'].default_value = (0.36, 0.55, 0.80, 1)
        mix = t.nodes.new('ShaderNodeMixShader')
        t.links.new(e.outputs[0], mix.inputs['Fac'])
        t.links.new(air.outputs[0], mix.inputs[1])
        t.links.new(self.b.outputs[0], mix.inputs[2])
        t.links.new(mix.outputs[0], t.nodes['Material Output'].inputs['Surface'])
        return self.m


def rock(n):
    streaks = n.ramp(n.noise(0.02, 6, (1, 1, 0.10)), [(0.30, (0.17, 0.125, 0.095)), (0.5, (0.42, 0.33, 0.255)), (0.68, (0.60, 0.50, 0.40))])
    return n.mix(0.55, streaks, n.ramp(n.noise(0.006, 6), [(0.3, 0.45), (0.7, 1.0)]), 'MULTIPLY')


def forest(n):
    crowns = n.ramp(n.noise(0.075, 4), [(0.34, (0.010, 0.026, 0.008)), (0.52, (0.040, 0.085, 0.020)), (0.70, (0.100, 0.150, 0.036))])
    return n.mix(0.7, crowns, n.ramp(n.noise(0.0045, 5), [(0.32, (0.55, 0.75, 0.55)), (0.68, (1.0, 0.95, 0.72))]), 'MULTIPLY')


def slope(n, low, high, wobble=0.35):
    """1 where the ground is flat enough for trees, 0 on bare rock faces."""
    sep = n.t.nodes.new('ShaderNodeSeparateXYZ')
    n.t.links.new(n.pos.outputs['Normal'], sep.inputs[0])
    add = n.t.nodes.new('ShaderNodeMath')
    add.operation = 'MULTIPLY_ADD'
    n.t.links.new(n.noise(0.011, 6), add.inputs[0])
    add.inputs[1].default_value = wobble
    n.t.links.new(sep.outputs['Z'], add.inputs[2])
    return n.ramp(add.outputs[0], [(low, 0.0), (high, 1.0)])


land = Nodes('land')
land.finish(land.mix(slope(land, 0.62, 0.74), rock(land), forest(land)), land.noise(0.10, 5), 5.0)
granite = Nodes('granite')
granite.finish(granite.mix(slope(granite, 0.80, 0.93, 0.45), rock(granite), forest(granite)), granite.noise(0.03, 8, (1, 1, 0.25)), 5.0)
marble = Nodes('marble')
marble.finish((0.78, 0.76, 0.70))

# ---------------------------------------------------------------- land
around, deep = (2600, 420) if WIDTH > 2500 else (1400, 260)
bearing, distance = np.meshgrid(np.linspace(-math.pi, math.pi, around + 1), np.geomspace(300, 11000, deep))
x, y = distance * np.cos(bearing), distance * np.sin(bearing)
z = ground(x, y)
grid('land', x, y, z).data.materials.append(land.m)


def dome(b, r, height, wide, steep, seed, lopsided=0.0):
    """A bald granite dome: steep sides and a rounded top."""
    a, k = np.meshgrid(np.linspace(0, 2 * math.pi, 361), np.linspace(0, 1, 220))
    level = 1 - k
    reach = wide * (1 - level ** steep) ** (1 / 1.9)
    reach = reach * (1 + 0.16 * (noise(np.cos(a) * 1.3 + 5, np.sin(a) * 1.3 + 5, seed) - 0.5) * 2)
    reach = reach + 16 * (noise(np.cos(a) * 7 + 20, np.sin(a) * 7 + level * 1.5 + 20, seed + 1) - 0.5) + 9 * (noise(a * 9, level * 12, seed + 2) - 0.5) * np.sin(a / 2)
    cx, cy = spot(b, r)
    lean = lopsided * level
    side = b + math.pi / 2
    grid('dome', cx + reach * np.cos(a) + lean * math.cos(side), cy + reach * np.sin(a) + lean * math.sin(side), height * level - 12).data.materials.append(granite.m)


dome(SUGARLOAF, 1350, 420, 172, 3.0, 100, 25)
dome(SUGARLOAF - 0.27, 1300, 235, 205, 2.6, 110, -20)
dome(SUGARLOAF + 0.24, 1700, 150, 190, 2.4, 120)

# ---------------------------------------------------------------- the statue, arms out along the line of sight's side
ring = [(CORCOVADO + db, r) for db in np.linspace(-0.05, 0.05, 41) for r in np.linspace(2000, 2300, 61)]
px = np.array([spot(b, r) for b, r in ring])
tops = ground(px[:, 0], px[:, 1])
best = int(np.argmax(tops))
sx, sy, sz = px[best][0], -px[best][1], float(tops[best]) - 6


def block(size, at, taper=1.0):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    for v in o.data.vertices:
        k = taper if v.co.z > 0 else 1.0
        v.co = (v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2])
    face = math.atan2(-sy, -sx)
    o.rotation_euler = (0, 0, face + math.pi / 2)
    o.location = (sx, sy, sz + at)
    o.data.materials.append(marble.m)
    return o


GROW = 1.7  # half as big again as the real one, or it would only be a few pixels tall
block((12 * GROW, 12 * GROW, 14 * GROW), 7 * GROW, 0.8)
block((9 * GROW, 7 * GROW, 27 * GROW), 27 * GROW, 0.72)
block((29 * GROW, 4 * GROW, 4.2 * GROW), 35.5 * GROW)
bpy.ops.mesh.primitive_uv_sphere_add(radius=2.7 * GROW, location=(sx, sy, sz + 43 * GROW))
bpy.context.object.data.materials.append(marble.m)

# ---------------------------------------------------------------- the city between the track and the hills
walls = []
for i, colour in enumerate([(0.74, 0.70, 0.62), (0.62, 0.60, 0.57), (0.78, 0.77, 0.74), (0.60, 0.42, 0.30), (0.52, 0.58, 0.62), (0.72, 0.56, 0.36)]):
    n = Nodes('wall%d' % i)
    # Floors and windows: dark bands every 3.2 m, broken up along the front.
    wave = n.t.nodes.new('ShaderNodeTexWave')
    wave.bands_direction = 'Z'
    wave.inputs['Scale'].default_value = 0.31 / 3.2
    n.t.links.new(n.pos.outputs['Position'], wave.inputs['Vector'])
    floors = n.ramp(wave.outputs['Fac'], [(0.45, 0.0), (0.6, 1.0)])
    broken = n.ramp(n.noise(0.35, 0, (1, 1, 0.01)), [(0.40, 0.25), (0.56, 1.0)])
    n.finish(n.mix(n.mix(1.0, floors, broken, 'MULTIPLY'), colour, tuple(c * 0.28 for c in colour)))
    walls.append(n.m)
towers = [[] for _ in walls]
for _ in range(5200):
    b = random.uniform(-math.pi, math.pi)
    r = random.uniform(520, 1750) if random.random() < 0.8 else random.uniform(1750, 2600)
    x, y = spot(b, r)
    if noise(np.array([x / 260]), np.array([y / 260]), 200)[0] < 0.42 or abs(math.atan2(math.sin(b - SUGARLOAF), math.cos(b - SUGARLOAF))) < 0.42 and r > 900:
        continue
    z = float(ground(np.array([x]), np.array([y]))[0])
    if z > 95:
        continue
    tall = random.choice([12, 18, 26, 34, 42, 55]) * random.uniform(0.8, 1.2) * (0.55 if z > 45 else 1) * min(1, r / 900)
    towers[random.randrange(len(walls))].append((x, -y, z, random.uniform(12, 26), random.uniform(12, 24), tall, random.uniform(0, 3.14)))
for m, group in zip(walls, towers):
    verts, faces = [], []
    for x, y, z, w, d, h, a in group:
        k = len(verts)
        for dz in (-10, h):
            for dx, dy in ((-w, -d), (w, -d), (w, d), (-w, d)):
                verts.append((x + (dx * math.cos(a) - dy * math.sin(a)) / 2, y + (dx * math.sin(a) + dy * math.cos(a)) / 2, z + dz))
        faces += [(k, k + 1, k + 5, k + 4), (k + 1, k + 2, k + 6, k + 5), (k + 2, k + 3, k + 7, k + 6), (k + 3, k, k + 4, k + 7), (k + 4, k + 5, k + 6, k + 7)]
    mesh = bpy.data.meshes.new('city')
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(m)
    scene.collection.objects.link(bpy.data.objects.new('city', mesh))

# ---------------------------------------------------------------- light, camera, picture
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy, sun.color, sun.angle = 4.2, (1.0, 0.93, 0.82), math.radians(0.6)
o = bpy.data.objects.new('sun', sun)
scene.collection.objects.link(o)
# From the right of the game's sun and a little lower: straight into it, every hill would be a silhouette.
towards = Vector((math.cos(0.6) * math.cos(0.7), -math.cos(0.6) * math.sin(0.7), math.sin(0.6)))
o.rotation_euler = towards.to_track_quat('Z', 'Y').to_euler()
world = bpy.data.worlds.new('sky')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.42, 0.60, 0.92, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.85
scene.world = world
cam = bpy.data.cameras.new('camera')
cam.type = 'PANO'
cam.panorama_type = 'EQUIRECTANGULAR'
cam.latitude_min, cam.latitude_max = math.radians(-3), math.radians(45)
cam.longitude_min, cam.longitude_max = -math.pi, math.pi
cam.clip_end = 40000
co = bpy.data.objects.new('camera', cam)
co.location = (0, 0, EYE)
co.rotation_euler = (math.radians(90), 0, math.radians(-90))  # the middle of the picture looks along x
scene.collection.objects.link(co)
scene.camera = co
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 3
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = WIDTH, round(WIDTH * 48 / 360)
scene.render.image_settings.color_mode = 'RGBA'
scene.view_settings.view_transform = 'Standard'
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
