"""Engrave the Phoenix emblem as a line drawing, the way a banknote carries a portrait.

The emblem's own black keylines are traced as solid shapes. Between them, fine lines FOLLOW THE FORM:
along each feather, round the ring, up the bars. Only a line's thickness carries the light and shade,
so dark parts swell and highlights go clear. The drawing is therefore the official emblem, never a new
one, and it is vector, so it stays sharp at any zoom and in print.

    python engrave-watermark.py <phoenix-hr-email-signature.png, the 1024 px original> <out.svg>

Needs numpy, scipy, scikit-image and Pillow. Run on one original it always gives the same drawing.
"""
import math
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, gaussian_filter1d, map_coordinates
from skimage.measure import approximate_polygon, find_contours

SIZE = 1200.0  # the drawing's own units
WORK = 1800  # pixels the emblem is studied at
PITCH = 6.2  # distance between two lines
STEP = 1.6  # distance walked between two samples
THICKEST = 4.5
CLEAR = 0.35  # a line thinner than this is a highlight, and is not cut at all
SHORTEST = 16.0
KEYLINE = 0.135  # anything darker than this is one of the emblem's own black lines
FADE = 0.26  # the brown of the bars and the ring
SPECK = 45.0  # a traced shape smaller than this is dust from the original picture
RIM = 4.2  # how much of a broad black mass stays solid round its edge


def study(path):
    image = Image.open(path).convert("RGBA")
    box = image.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox()
    side = max(box[2] - box[0], box[3] - box[1]) * 1.03
    mx, my = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    image = image.crop((round(mx - side / 2), round(my - side / 2), round(mx + side / 2), round(my + side / 2)))
    # Premultiplied before it is enlarged, so the clear ground never bleeds into an edge.
    data = np.asarray(image, dtype=float) / 255
    data[..., :3] *= data[..., 3:]
    size = (WORK, WORK)
    r, g, b, alpha = (
        np.clip(np.asarray(Image.fromarray(data[..., i].astype(np.float32)).resize(size, Image.BICUBIC)), 0, 1)
        for i in range(4)
    )
    light = (0.36 * r + 0.50 * g + 0.14 * b) / np.maximum(alpha, 0.05)
    return np.clip(light, 0, 1), alpha, np.stack([r, g, b])


def redness(original):
    """A dark feather is pure red. The bars and the ring are brown, so red and green stay close."""
    return gaussian_filter(original[0] - original[1], 2.5)


def direction(light, alpha):
    """Which way the drawing runs at every point: the structure tensor's calm axis."""
    field = gaussian_filter(light * alpha + (1 - alpha), 2.0)
    gy, gx = np.gradient(field)
    xx, yy, xy = (gaussian_filter(v, 8.0) for v in (gx * gx, gy * gy, gx * gy))
    # A wide second opinion where the near one has nothing to say, such as the middle of a broad feather.
    wide = [gaussian_filter(v, 26.0) for v in (gx * gx, gy * gy, gx * gy)]
    xx, yy, xy = (near + 0.05 * far for near, far in zip((xx, yy, xy), wide))
    angle = 0.5 * np.arctan2(2 * xy, xx - yy) + math.pi / 2
    # Kept doubled, so that a line and its reverse are the same direction.
    return np.cos(2 * angle), np.sin(2 * angle)


class Engraver:
    def __init__(self, path):
        self.light, self.alpha, original = study(path)
        self.c2, self.s2 = direction(self.light, self.alpha)
        self.scale = WORK / SIZE
        # The original's edge is a staircase of pixels, so the edge is smoothed before anything is traced.
        edge = np.clip((gaussian_filter(self.alpha, 3.2) - 0.5) * 5 + 0.5, 0, 1)
        soft = gaussian_filter(self.light * self.alpha, 2.2) / np.maximum(gaussian_filter(self.alpha, 2.2), 0.05)
        self.alpha = edge
        self.key = soft * edge + (1 - edge)
        # A keyline is solid. A broad black mass is not: its heart is cut in heavy lines like everything else.
        # Its rim is kept only against something bright. Where the bars and the ring fade from brown to black
        # there is no edge in the emblem, so none is drawn.
        fading = (self.key < FADE) & (redness(original) < 0.21)
        black = (self.key < KEYLINE) | fading
        heart = distance_transform_edt(black) / self.scale - RIM
        heart = gaussian_filter(np.clip(heart / 2 + 0.5, 0, 1), 2.5)
        self.key = np.where(heart > 0.02, np.maximum(self.key, KEYLINE * 2 * heart), self.key)
        dark = np.clip((0.80 - soft) / 0.66, 0, 1) ** 0.9
        self.width = THICKEST * gaussian_filter(dark, 1.5)
        self.cell = PITCH
        self.grid = {}

    def read(self, field, x, y):
        i, j = int(y * self.scale), int(x * self.scale)
        return field[i, j] if 0 <= i < WORK and 0 <= j < WORK else 0.0

    def open(self, x, y):
        return self.read(self.alpha, x, y) > 0.98 and self.read(self.key, x, y) > KEYLINE and self.read(self.width, x, y) > CLEAR

    def crowded(self, x, y, nearest):
        cx, cy = int(x // self.cell), int(y // self.cell)
        for gx in range(cx - 1, cx + 2):
            for gy in range(cy - 1, cy + 2):
                for px, py in self.grid.get((gx, gy), ()):
                    if (px - x) ** 2 + (py - y) ** 2 < nearest * nearest:
                        return True
        return False

    def heading(self, x, y, hx, hy):
        angle = 0.5 * math.atan2(self.read(self.s2, x, y), self.read(self.c2, x, y))
        dx, dy = math.cos(angle), math.sin(angle)
        return (dx, dy) if dx * hx + dy * hy >= 0 else (-dx, -dy)

    def walk(self, x, y, hx, hy):
        points = []
        for _ in range(900):
            dx, dy = self.heading(x, y, hx, hy)
            mx, my = self.heading(x + dx * STEP / 2, y + dy * STEP / 2, dx, dy)
            if mx * hx + my * hy < 0.72:
                break
            x, y, hx, hy = x + mx * STEP, y + my * STEP, mx, my
            if not self.open(x, y) or self.crowded(x, y, PITCH * 0.62):
                break
            points.append((x, y))
        return points

    def lines(self):
        waiting, kept = [], []
        seeds = [(x, y) for y in np.arange(4, SIZE, 9.0) for x in np.arange(4, SIZE, 9.0)]
        seeds.sort(key=lambda p: -self.read(self.width, *p))  # the darkest feathers are cut first
        while seeds or waiting:
            x, y = waiting.pop(0) if waiting else seeds.pop(0)
            if not self.open(x, y) or self.crowded(x, y, PITCH * 0.97):
                continue
            hx, hy = self.heading(x, y, 1, 0)
            line = self.walk(x, y, -hx, -hy)[::-1] + [(x, y)] + self.walk(x, y, hx, hy)
            if len(line) * STEP < SHORTEST:
                continue
            for point in line:
                self.grid.setdefault((int(point[0] // self.cell), int(point[1] // self.cell)), []).append(point)
            kept.append(line)
            for index in range(2, len(line) - 2, 6):
                (ax, ay), (bx, by) = line[index - 1], line[index + 1]
                length = math.hypot(bx - ax, by - ay) or 1
                nx, ny = -(by - ay) / length * PITCH, (bx - ax) / length * PITCH
                waiting += [(line[index][0] + nx, line[index][1] + ny), (line[index][0] - nx, line[index][1] - ny)]
        return kept

    def swelling(self, line):
        points = np.array(line)
        points[:, 0], points[:, 1] = gaussian_filter(points[:, 0], 2, mode="nearest"), gaussian_filter(points[:, 1], 2, mode="nearest")
        half = map_coordinates(self.width, [points[:, 1] * self.scale, points[:, 0] * self.scale], order=1) / 2
        half = gaussian_filter(half, 2.5, mode="nearest")
        # Each line is drawn out to a point at both ends, as a graver leaves the plate.
        run = np.arange(len(half)) * STEP
        half *= np.clip(np.minimum(run, run[::-1]) / 9.0, 0, 1) ** 0.7
        half = np.maximum(half, 0.06)
        turn = np.gradient(points, axis=0)
        turn /= np.maximum(np.hypot(turn[:, 0], turn[:, 1]), 1e-6)[:, None]
        side = np.column_stack([-turn[:, 1], turn[:, 0]]) * half[:, None]
        left = approximate_polygon(points + side, 0.09)
        right = approximate_polygon((points - side)[::-1], 0.09)
        return np.vstack([left, right])

    def keylines(self):
        for contour in find_contours(np.pad(self.key, 1, constant_values=1.0), KEYLINE):
            shape = (contour[:, ::-1] - 0.5) / self.scale
            # Smoothed along its own length: a traced edge still carries the faint steps of the pixels.
            if len(shape) > 60:
                shape = gaussian_filter1d(shape[:-1], 3.5, axis=0, mode="wrap")
                shape = np.vstack([shape, shape[:1]])
            if abs(area(shape)) > SPECK:
                yield approximate_polygon(shape, 0.06)[:-1], area(shape)


def area(shape):
    x, y = shape[:, 0], shape[:, 1]
    return 0.5 * float(np.sum(x * np.roll(y, -1) - y * np.roll(x, -1)))


def closed(shape):
    """One closed shape in whole tenths, each point told from the last, so the file stays small."""
    points = [(round(x * 10), round(y * 10)) for x, y in shape]
    out, at = f"M{points[0][0]} {points[0][1]}l", points[0]
    for point in points[1:]:
        if point != at:
            out += f"{point[0] - at[0]} {point[1] - at[1]} "
            at = point
    return (out.strip() + "z").replace(" -", "-")


def engrave(path):
    plate = Engraver(path)
    shapes = [shape for shape, _ in plate.keylines()]
    # A solid shape and a hole in it run opposite ways already. The lines must run with the solid ones.
    solid = max((size for _, size in plate.keylines()), key=abs, default=1.0)
    lines = [plate.swelling(line) for line in plate.lines()]
    print(f"{len(shapes)} keylines, {len(lines)} lines")
    shapes += [line if area(line) * solid > 0 else line[::-1] for line in lines]
    return "".join(closed(shape) for shape in shapes)


if __name__ == "__main__":
    source, target = sys.argv[1], sys.argv[2]
    path = engrave(source)
    side = round(SIZE * 10)
    with open(target, "w", encoding="utf-8", newline="") as file:
        file.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {side} {side}"><path fill="#b4480f" d="{path}"/></svg>')
    print(f"{len(path) // 1024} KB")
