"""Engrave the Phoenix emblem as a line drawing, the way a banknote carries a portrait.

Every line keeps its own path and only its THICKNESS changes: dark parts of the emblem make it swell,
light parts thin it to nothing. The drawing is therefore the official emblem, never a new one, and it
is vector, so it stays sharp at any zoom and in print.

    python engrave-watermark.py <phoenix-login-emblem.png> <out.svg>

Needs numpy, scipy and Pillow.
"""
import math
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

SIZE = 1200.0  # the drawing's own units, 10 to a millimetre at 120 mm wide
PITCH = 6.6  # distance between two lines
STEP = 5.0  # distance between two samples along a line
THINNEST, THICKEST = 0.4, 5.1


def tone(path):
    """How dark the emblem is, 0 to 1, and where it is."""
    image = np.asarray(Image.open(path).convert("RGBA"), dtype=float) / 255
    alpha = image[..., 3]
    light = image[..., 0] * 0.30 + image[..., 1] * 0.52 + image[..., 2] * 0.18
    light = light * alpha + (1 - alpha)
    # Local contrast first: the feathers are bright orange on bright orange and vanish without it.
    wide = gaussian_filter(light, 11)
    light = np.clip(light + 1.15 * (gaussian_filter(light, 0.7) - wide), 0, 1)
    dark = np.clip((1 - light) ** 0.92, 0, 1) * alpha
    return gaussian_filter(dark, 0.6), alpha


def engrave(path):
    dark, alpha = tone(path)
    scale = dark.shape[0] / SIZE

    def read(field, x, y):
        return map_coordinates(field, [y * scale - 0.5, x * scale - 0.5], order=1, mode="constant")

    lines = []
    # Arcs about the tip of the flame, so the lines rise out of it. Never level lines: they read as table rules.
    cx, cy = SIZE / 2, SIZE * 0.905
    for radius in np.arange(PITCH, SIZE * 1.1, PITCH):
        turn = np.arange(-1.25 * math.pi, 0.25 * math.pi, STEP / radius)
        lines.append((cx + radius * np.cos(turn), cy + radius * np.sin(turn), np.cos(turn), np.sin(turn)))

    shapes = []
    for x, y, nx, ny in lines:
        inside = read(alpha, x, y)
        width = THINNEST + (THICKEST - THINNEST) * read(dark, x, y)
        on = inside > 0.5
        start = None
        for index in range(len(x) + 1):
            if index < len(x) and on[index]:
                start = index if start is None else start
                continue
            if start is not None and index - start >= 3:
                run = slice(start, index)
                half = width[run] / 2
                half[0] = half[-1] = 0.1
                shapes.append(outline(x[run], y[run], nx[run], ny[run], half))
            start = None
    return "".join(shapes)


def outline(x, y, nx, ny, half):
    """One swelling line as a closed shape, in whole tenths so the file stays small."""
    keep = thin_out(half)
    left = [(x[i] + nx[i] * half[i], y[i] + ny[i] * half[i]) for i in keep]
    right = [(x[i] - nx[i] * half[i], y[i] - ny[i] * half[i]) for i in reversed(keep)]
    points = [(round(px * 10), round(py * 10)) for px, py in left + right]
    out, at = f"M{points[0][0]} {points[0][1]}l", points[0]
    for point in points[1:]:
        out += f"{point[0] - at[0]} {point[1] - at[1]} "
        at = point
    return (out.strip() + "z").replace(" -", "-")


def thin_out(half):
    """Drop a sample the straight line between its neighbours already draws."""
    keep = [0]
    for index in range(1, len(half) - 1):
        last = keep[-1]
        if index - last >= 4 or abs(half[index] - half[last]) > 0.28 or abs(half[index + 1] - half[index]) > 0.4:
            keep.append(index)
    return keep + [len(half) - 1]


if __name__ == "__main__":
    source, target = sys.argv[1], sys.argv[2]
    path = engrave(source)
    side = round(SIZE * 10)
    with open(target, "w", encoding="utf-8", newline="") as file:
        file.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {side} {side}"><path fill="#b4480f" d="{path}"/></svg>')
    print(f"{len(path) // 1024} KB")
