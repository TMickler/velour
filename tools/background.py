"""Puts the renders together as the pictures the app loads: background.webp, sprites.webp and blimp.webp.

Usage: python tools/background.py sky.npy rio.png crowd.png blimp.png      (needs numpy and pillow)
"""
import sys

import numpy as np
from PIL import Image

sky, rio, crowd, blimp = sys.argv[1:]
light = np.load(sky)
light = light / (1 + np.maximum(light - 0.75, 0))
scene = Image.fromarray((np.clip(light, 0, 1) ** (1 / 2.2) * 255).astype('uint8')).convert('RGBA')
scene.alpha_composite(Image.open(rio).convert('RGBA'))
scene.convert('RGB').save('background.webp', quality=82, method=6)
Image.open(crowd).save('sprites.webp', quality=88, method=6)
Image.open(blimp).resize((768, 315), Image.LANCZOS).save('blimp.webp', quality=88, method=6)
