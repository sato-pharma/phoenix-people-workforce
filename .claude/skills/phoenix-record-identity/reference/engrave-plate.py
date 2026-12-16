"""Cut the closing plate: the engraved phoenix rising out of an open fan of its own plumes.

The bird is the watermark's engraving, untouched. The plumes are cut the way the opening feather is: a quill,
and barbs that swell and leave to a point. They stand in two rows, the back one showing only between the tips
of the front one, and are cut away round the bird with a margin of clear paper. It is a fan and never a
circle, with no rim and no lettering, because a rim would make it read as a seal and this paper carries none.

    python engrave-plate.py <phoenix-record-watermark.svg> <phoenix-hr-email-signature.png> <out.svg>

Needs numpy, scipy and Pillow. It always gives the same drawing.
"""
import math
import re
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter

BIRD = 12000  # the watermark's own units
WIDE, HIGH = 19000, 15300  # the plate, in the same units
LEFT, ABOVE = (WIDE - BIRD) / 2, HIGH - BIRD
CENTRE = (WIDE / 2, ABOVE + 6130)  # the middle of the emblem's ring
CLEAR = 150  # clear paper between the bird and a plume
STUDY = 10  # units to one pixel of the silhouette
FAN = 126  # how far round the fan opens, in degrees from the top
EACH = 9.0  # degrees to a plume
REACH = 9050  # from the centre to the tip of the middle plume
PITCH = 66
PLUME = "#c9a88c"


def silhouette(path):
    """How far each point of the plate is from the bird."""
    image = Image.open(path).convert("RGBA")
    box = image.getchannel("A").point(lambda a: 255 if a > 40 else 0).getbbox()
    side = max(box[2] - box[0], box[3] - box[1]) * 1.03
    mx, my = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    image = image.crop((round(mx - side / 2), round(my - side / 2), round(mx + side / 2), round(my + side / 2)))
    size = BIRD // STUDY
    alpha = np.asarray(image.getchannel("A").resize((size, size), Image.BICUBIC), dtype=float) / 255
    field = np.zeros((HIGH // STUDY, WIDE // STUDY))
    top, left = int(ABOVE / STUDY), int(LEFT / STUDY)
    field[top : top + size, left : left + size] = alpha
    return distance_transform_edt(~binary_fill_holes(gaussian_filter(field, 2) > 0.4)) * STUDY


class Plume:
    def __init__(self, degrees, back):
        self.turn = math.radians(degrees)
        share = abs(degrees) / FAN
        self.tip = REACH - 3000 * max(0.0, (share - 0.30) / 0.70) ** 1.7 - (0 if not back else -420)
        self.half = math.tan(math.radians(EACH / 2)) * (0.955 if not back else 0.80)
        self.round = 1500.0

    def edge(self, r):
        """Half the plume's width at r from the centre: as wide as its share of the circle, then rounded off."""
        past = np.clip((r - (self.tip - self.round)) / self.round, 0, 1)
        return self.half * r * np.sqrt(np.clip(1 - past ** 2.3, 0, 1)) * (r < self.tip)

    def place(self, r, v):
        """r along the quill and v across it, on the plate."""
        sin, cos = math.sin(self.turn), math.cos(self.turn)
        return CENTRE[0] + r * sin + v * cos, CENTRE[1] - r * cos + v * sin

    def holds(self, x, y, margin):
        dx, dy = x - CENTRE[0], CENTRE[1] - y
        r = dx * math.sin(self.turn) + dy * math.cos(self.turn)
        v = dx * math.cos(self.turn) - dy * math.sin(self.turn)
        return (r > 0) & (np.abs(v) < self.edge(r - margin) + margin)

    def barbs(self):
        roots = np.arange(4300, self.tip - 150, PITCH)
        for index, root in enumerate(roots):
            q = (root - 4300) / (self.tip - 150 - 4300)
            end = root + 980 - 780 * q ** 2.2
            end = min(end, self.tip - 22)
            width = float(self.edge(np.array(end)))
            for side in (-1, 1):
                swell = (15.5 + 5.5 * math.sin(root / 620 + side * 0.5)) * (1 - 0.45 * q ** 8)
                yield (root, side * 10.0), (root + (end - root) * 0.34, side * width * 0.66), (end, side * width), swell


def curve(a, c, b, t):
    t = t[:, None]
    return (1 - t) ** 2 * np.array(a) + 2 * t * (1 - t) * np.array(c) + t ** 2 * np.array(b)


def lens(a, c, b, swell):
    """A barb: one curve out and one back, so it is fullest a third of the way and ends in a point."""
    a, c, b = map(np.array, (a, c, b))
    along = (b - a) / max(np.linalg.norm(b - a), 1e-6)
    across = np.array([-along[1], along[0]]) * swell
    points = [a, c + across, b, c - across, a]
    out, at = "", None
    for mark, point in zip("Mq q ", points):
        p = (round(point[0]), round(point[1]))
        out += f"{mark.strip()}{p[0] if at is None else p[0] - at[0]} {p[1] if at is None else p[1] - at[1]} "
        if mark != "q":
            at = p
    return re.sub(r" (?=[-qMz]|$)", "", out) + "z"


def draw(gap):
    count = int(FAN // EACH)
    front = [Plume(EACH * k, False) for k in range(-count, count + 1)]
    back = [Plume(EACH * (k + 0.5), True) for k in range(-count, count)]
    fine = np.linspace(0, 1, 90)
    out, kept = "", 0

    def free(x, y, row):
        i, j = np.clip((y / STUDY).astype(int), 0, gap.shape[0] - 1), np.clip((x / STUDY).astype(int), 0, gap.shape[1] - 1)
        clear = gap[i, j] > CLEAR
        if row is back:
            for plume in near:
                clear &= ~plume.holds(x, y, 34)
        return clear

    for row in (front, back):
        for plume in row:
            near = [other for other in front if abs(other.turn - plume.turn) < math.radians(EACH * 1.1)]
            for a, c, b, swell in plume.barbs():
                a, c, b = (plume.place(*p) for p in (a, c, b))
                points = curve(a, c, b, fine)
                clear = free(points[:, 0], points[:, 1], row)
                if not clear.any():
                    continue
                # The longest clear stretch of the barb, cut out of it as a curve of its own.
                edges = np.nonzero(np.diff(np.concatenate([[0], clear.astype(int), [0]])))[0].reshape(-1, 2)
                first, last = max(edges, key=lambda e: e[1] - e[0])
                if last - first < 14:
                    continue
                t0, t1 = fine[first], fine[last - 1]
                p0, p2 = curve(a, c, b, np.array([t0, t1]))
                slope = 2 * (1 - t0) * (np.array(c) - a) + 2 * t0 * (np.array(b) - c)
                out += lens(p0, p0 + slope * (t1 - t0) / 2, p2, swell * (0.55 + 0.45 * (t1 - t0)))
                kept += 1
            # The quill, drawn out to a point at the tip. In the back row it starts where its barbs do.
            r = np.linspace(4300 if row is front else plume.tip - 1050, plume.tip - 60, 400)
            x, y = plume.place(r, np.zeros_like(r))
            for first, last in np.nonzero(np.diff(np.concatenate([[0], free(x, y, row).astype(int), [0]])))[0].reshape(-1, 2):
                if last - first < 12:
                    continue
                r0, r1 = r[first], r[last - 1]
                foot = 17 * (1 - (r0 - 4300) / 6500)
                corners = [plume.place(r0, -foot), plume.place(r1, 0), plume.place(r0, foot)]
                out += "M" + "L".join(f"{round(px)} {round(py)}" for px, py in corners) + "z"
    print(f"{kept} barbs")
    return out


if __name__ == "__main__":
    mark, original, target = sys.argv[1:4]
    bird = re.search(r'<path fill="(#[0-9a-f]{6})" d="([^"]+)"', open(mark, encoding="utf-8").read())
    plumes = draw(silhouette(original))
    with open(target, "w", encoding="utf-8", newline="") as file:
        file.write(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDE} {HIGH}">'
            f'<path fill="{PLUME}" d="{plumes}"/>'
            f'<path fill="{bird[1]}" transform="translate({LEFT:g} {ABOVE:g})" d="{bird[2]}"/></svg>'
        )
    print(f"{len(plumes) // 1024} KB of plumes")
