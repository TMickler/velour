"""Sky and clouds for the panorama: every pixel looks out through a layer of cumulus and adds up its light.

Usage: python tools/clouds.py out.npy [width]      (needs numpy and numba)
"""
import math
import sys

import numpy as np
from numba import njit, prange

EL_TOP, EL_BOTTOM = math.radians(45), math.radians(-3)  # as in surface.js
SUN_BEARING, SUN_ELEVATION = 0.7, 0.6  # as in scenery.js
BASE, TOP = 1150.0, 2150.0  # metres: the cloud layer


@njit(fastmath=True, inline='always')
def rnd(x, y, z):
    h = (x * 374761393 + y * 668265263 + z * 2147483647) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


@njit(fastmath=True)
def noise(x, y, z):
    x0, y0, z0 = math.floor(x), math.floor(y), math.floor(z)
    fx, fy, fz = x - x0, y - y0, z - z0
    fx, fy, fz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    i, j, k = int(x0), int(y0), int(z0)
    a = rnd(i, j, k) * (1 - fx) + rnd(i + 1, j, k) * fx
    b = rnd(i, j + 1, k) * (1 - fx) + rnd(i + 1, j + 1, k) * fx
    c = rnd(i, j, k + 1) * (1 - fx) + rnd(i + 1, j, k + 1) * fx
    d = rnd(i, j + 1, k + 1) * (1 - fx) + rnd(i + 1, j + 1, k + 1) * fx
    return (a * (1 - fy) + b * fy) * (1 - fz) + (c * (1 - fy) + d * fy) * fz


@njit(fastmath=True)
def density(x, y, z, detail):
    h = (z - BASE) / (TOP - BASE)
    if h <= 0 or h >= 1:
        return 0.0
    # Where clouds stand, then how lumpy they are. Flat bottoms, tops that thin out.
    place = 0.65 * noise(x / 1500 + 7.3, y / 1500 + 2.1, 0.5) + 0.35 * noise(x / 760, y / 760, 3.5)
    body = place - 0.672 - 0.24 * h * h + 0.05 * min(1.0, h * 8)
    if body < -0.16:
        return 0.0
    total, size, weight = 0.0, 330.0, 0.26
    for _ in range(5 if detail else 3):
        total += weight * (abs(noise(x / size, y / size, z / size) * 2 - 1) - 0.42)
        size *= 0.47
        weight *= 0.56
    return min(1.0, max(0.0, (body - total * 0.75) * 7.0)) * min(1.0, h * 12)


@njit(parallel=True, fastmath=True)
def render(width, height):
    out = np.zeros((height, width, 3), np.float32)
    sx = math.cos(SUN_ELEVATION) * math.cos(SUN_BEARING)
    sy = math.cos(SUN_ELEVATION) * math.sin(SUN_BEARING)
    sz = math.sin(SUN_ELEVATION)
    for row in prange(height):
        el = EL_TOP + (EL_BOTTOM - EL_TOP) * (row + 0.5) / height
        for col in range(width):
            b = ((col + 0.5) / width - 0.5) * 2 * math.pi
            dx, dy, dz = math.cos(el) * math.cos(b), math.cos(el) * math.sin(b), math.sin(el)
            up = max(0.0, dz)
            toward = max(0.0, dx * sx + dy * sy + dz * sz)
            k = up ** 0.62
            glow = 0.10 * toward ** 6 + 0.35 * toward ** 60 + 1.6 * toward ** 900
            r = 0.52 + (0.045 - 0.52) * min(1.0, k * 1.15) + glow
            g = 0.70 + (0.180 - 0.70) * min(1.0, k * 1.15) + glow * 0.95
            bl = 0.90 + (0.560 - 0.90) * min(1.0, k * 1.15) + glow * 0.80
            if dz > 0.035:
                near, far = BASE / dz, min(TOP / dz, BASE / dz + 9000)
                steps = 120
                step = (far - near) / steps
                through, cr, cg, cb = 1.0, 0.0, 0.0, 0.0
                t = near + step * rnd(col, row, 5)
                phase = 0.75 + 0.9 * toward ** 8
                for _ in range(steps):
                    x, y, z = dx * t, dy * t, dz * t
                    d = density(x, y, z, True)
                    if d > 0.002:
                        shade = 0.0
                        for i in range(1, 7):
                            s = 26.0 * i * i ** 0.6
                            shade += density(x + sx * s, y + sy * s, z + sz * s, False) * 26.0 * (1.6 * i ** 0.6)
                        lit = 0.72 * math.exp(-shade * 0.012) + 0.28 * math.exp(-shade * 0.0025)
                        h = (z - BASE) / (TOP - BASE)
                        keep = math.exp(-d * step * 0.016)
                        amount = through * (1 - keep)
                        far_off = 1 - math.exp(-t / 16000)
                        sun = 1.12 * lit * phase
                        ar, ag, ab = 0.44 + 0.16 * h, 0.50 + 0.17 * h, 0.60 + 0.17 * h
                        cr += amount * ((sun + ar) * (1 - far_off) + 0.62 * far_off)
                        cg += amount * ((sun * 0.955 + ag) * (1 - far_off) + 0.76 * far_off)
                        cb += amount * ((sun * 0.87 + ab) * (1 - far_off) + 0.90 * far_off)
                        through *= keep
                        if through < 0.01:
                            break
                    t += step
                fade = min(1.0, (dz - 0.035) / 0.05)
                a = (1 - through) * fade
                if through < 0.999:
                    r = r * (1 - a) + cr * fade
                    g = g * (1 - a) + cg * fade
                    bl = bl * (1 - a) + cb * fade
            out[row, col, 0], out[row, col, 1], out[row, col, 2] = r, g, bl
    return out


if __name__ == '__main__':
    width = int(sys.argv[2]) if len(sys.argv) > 2 else 6144
    np.save(sys.argv[1], render(width, round(width * 48 / 360)))
