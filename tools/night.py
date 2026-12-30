"""The same skyline after dark, night.webp: afterglow, stars, a moon, lit windows and the statue under its floodlights.

Usage: python tools/night.py sky.npy rio.png      (the same two renders as background.py; needs numpy and pillow)
"""
import sys

import numpy as np
from PIL import Image, ImageFilter

rng = np.random.default_rng(11)
light = np.load(sys.argv[1]).astype('float32')
rio = np.asarray(Image.open(sys.argv[2]).convert('RGBA')).astype('float32') / 255
H, W = rio.shape[:2]
land = rio[..., 3:]
up = np.radians(45 - 48 * (np.arange(H) + 0.5) / H)[:, None]
bearing = (np.arange(W) + 0.5)[None] / W * 2 * np.pi - np.pi
turn = lambda a, b: (a - b + np.pi) % (2 * np.pi) - np.pi


def blur(a, r):
    """Three box blurs make a soft round one. It joins up all the way round, and stops at the top and bottom."""
    k = max(1, round(r))
    for _ in range(3):
        for axis, how in ((1, 'wrap'), (0, 'edge')):
            wide = np.pad(a, [(k + 1, k) if i == axis else (0, 0) for i in range(3)], mode=how).cumsum(axis, dtype='float64')
            n = a.shape[axis]
            a = ((np.take(wide, range(2 * k + 1, 2 * k + 1 + n), axis) - np.take(wide, range(n), axis)) / (2 * k + 1)).astype('float32')
    return a


# Sky, in linear light: indigo overhead, magenta and orange where the sun went down.
h = np.clip(up / np.radians(45), 0, 1)
west = np.exp(-(turn(bearing, 0.7) / 1.15) ** 2)
mix = lambda a, b, t: a * (1 - t[..., None]) + b * t[..., None]
c = lambda *v: np.array(v, 'float32')
full = np.ones((H, W), 'float32')
sky = mix(c(0.050, 0.030, 0.110), c(0.004, 0.007, 0.030), (h ** 0.55) * full)
sky += np.exp(-h * 5.5)[..., None] * (0.30 + 0.70 * west)[..., None] * c(0.420, 0.055, 0.260)
sky += np.exp(-h * 13)[..., None] * west[..., None] * c(1.25, 0.34, 0.07)
# The day's clouds, thinned out and lit from below.
white = np.clip((light[..., 0] - 0.30) / 0.55, 0, 1) * (1 - 0.8 * np.exp(-(turn(bearing, 0.7) / 0.35) ** 2) * (h > 0.45))
under = mix(c(0.055, 0.030, 0.105), c(0.42, 0.085, 0.16), np.exp(-h * 3.2) * (0.25 + 0.75 * west))
sky = mix(sky, under, white * 0.55)
# Stars.
n = 2600
x, y = rng.integers(2, W - 2, n), (rng.random(n) ** 1.2 * H * 0.72).astype(int) + 1
bright = rng.random(n) ** 5 * 1.3 + 0.08
for dx, dy, k in ((0, 0, 1), (1, 0, 0.35), (-1, 0, 0.35), (0, 1, 0.35), (0, -1, 0.35)):
    yy = np.clip(y + dy, 0, H - 1)
    sky[yy, x + dx] += (bright * k * (1 - white[yy, x]) * np.clip(h[yy, 0] * 3, 0, 1))[:, None] * c(0.85, 0.92, 1.0)
# A full moon, off the back straight.
d = np.hypot(turn(bearing, -1.75) * np.cos(up), up - np.radians(25)) / np.radians(1.5)
patches = blur(rng.random((H, W, 1)).astype('float32'), 7)[..., 0]
patches = np.clip((patches - patches.mean()) / patches.std() * 0.10 + 0.92, 0.6, 1.1)
disc = np.clip((1 - d) * 9, 0, 1)
sky = mix(sky, c(1.0, 0.95, 0.83) * patches[..., None], disc)
sky += (np.exp(-np.maximum(d - 1, 0) * 0.45) * 0.10 + np.exp(-np.maximum(d - 1, 0) * 1.6) * 0.16)[..., None] * (1 - disc)[..., None] * c(0.65, 0.72, 1.0)

# The land: dark, a little moonlight left in it, purple with distance.
day = rio[..., :3] ** 2.2
grey = day @ c(0.3, 0.6, 0.1)
ground = grey[..., None] * c(0.10, 0.10, 0.22) + c(0.006, 0.005, 0.016)
far = np.clip((rio[..., 2] - rio[..., 1]) * 6, 0, 1) * (np.arange(H)[:, None] < H * 0.86)
ground = mix(ground, c(0.050, 0.022, 0.085), far * 0.7)

# Windows. Buildings are the part of the city band that is not green or blue.
rows = np.arange(H)[:, None] / H
green = rio[..., 1] - np.maximum(rio[..., 0], rio[..., 2])
city = (land[..., 0] > 0.9) & (rows > 0.835) & (rows < 0.945) & (green < 0.02) & (far < 0.75)
city = np.asarray(Image.fromarray((city * 255).astype('uint8')).filter(ImageFilter.MinFilter(3))) > 0
busy = rng.random((W // 26 + 1, H // 16 + 1)) ** 1.5 * 1.8  # some buildings are nearly dark
lamps = np.zeros((H, W, 3), 'float32')
tint = np.array([[1.0, 0.62, 0.25], [1.0, 0.78, 0.45], [0.75, 0.88, 1.0], [1.0, 0.45, 0.65]], 'float32')
for gy in range(int(H * 0.835), int(H * 0.945), 4):
    for gx in range(0, W - 3, 4):
        if city[gy, gx] and rng.random() < 0.19 * busy[gx // 26, gy // 16]:
            colour = tint[rng.choice(4, p=[0.45, 0.33, 0.16, 0.06])] * rng.uniform(0.35, 1.25)
            lamps[gy:gy + 2, gx:gx + 2] = colour
# Houses climbing the feet of the hills, thinning out upwards, and a road along the shore.
hill = (land[..., 0] > 0.9) & (green >= 0.02)
for _ in range(9000):
    gx, k = rng.integers(0, W - 2), rng.random() ** 2.2
    gy = int(H * (0.90 - 0.13 * k))
    if hill[gy, gx] and patches[gy, gx] > 0.90:
        lamps[gy, gx:gx + 2] = tint[rng.integers(0, 2)] * rng.uniform(0.25, 0.9)
for gx in range(0, W, 13):
    gy = int(H * 0.945)
    lamps[gy:gy + 2, gx:gx + 2] = c(1.0, 0.70, 0.34) * 1.3
# The statue, floodlit: the white figure at the top of the tallest peak.
x0, x1, y0, y1 = int(W * 0.127), int(W * 0.138), int(H * 0.47), int(H * 0.545)
white_ = np.zeros((H, W), 'float32')
white_[y0:y1, x0:x1] = np.clip((grey[y0:y1, x0:x1] - 0.35) * 4, 0, 1) * land[y0:y1, x0:x1, 0]
statue = white_[..., None] * c(1.0, 0.97, 0.88)
scene = sky * (1 - land) + ground * land
scene = scene * (1 - white_[..., None]) + statue + lamps
scene += blur(lamps, 4) * 0.8 + blur(lamps, 20) * 0.7 + blur(statue, 16) * 2.2 + blur(statue, 45) * 2.0
# The bay mirrors it all, drawn out downwards.
shore = int(H * 0.953)
deep = H - shore
mirror = scene[shore - deep:shore][::-1].copy()
mirror = np.stack([np.asarray(Image.fromarray(mirror[..., i]).resize((W, 5), Image.BOX).resize((W, deep), Image.BILINEAR)) for i in range(3)], -1)
scene[shore:] = mirror * 0.75 + c(0.006, 0.006, 0.020)
scene = scene / (1 + np.maximum(scene - 0.75, 0))
out = np.clip(scene, 0, 1) ** (1 / 2.2) * 255 + rng.uniform(-0.8, 0.8, (H, W, 1))  # a little noise, or the dark sky shows steps
Image.fromarray(np.clip(out, 0, 255).astype('uint8')).save('night.webp', quality=84, method=6)
