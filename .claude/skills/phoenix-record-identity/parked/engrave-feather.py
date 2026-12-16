"""Cut the opening feather: one flight feather, in the same line engraving as the emblem.

The page's spine is its quill, so the drawing is made round a fixed point: the foot of the quill stands
at x = QUILL, and the page sets it on the spine. A real flight feather is uneven, with a broad vane on one
side and a narrow one on the other, which is what lets it stand between the margin and the column.

    python engrave-feather.py <out.svg>

Needs numpy. It always gives the same drawing. Units are millimetres on the page.
"""
import math
import sys

import numpy as np

WIDTH, HEIGHT = 22.0, 82.0
QUILL = 16.0  # where the foot of the quill stands, from the left of the drawing
LEAN = 6.6  # how far the tip bends away from the column
BARE = 10.0  # the bare quill below the first barbs
TIP = 78.0  # where the quill ends; the last barbs run on past it
ROUND = 81.4  # the rounded end of the feather
PITCH = 0.56  # between two barbs, along the quill
BROAD, NARROW = 10.6, 4.3
INK = "#b4480f"


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


def quill(s):
    """The quill at s millimetres above its foot: straight where it leaves the spine, bending to the tip."""
    t = np.asarray(s, dtype=float) / HEIGHT
    return np.stack([QUILL - LEAN * t ** 2.1, HEIGHT - np.asarray(s, dtype=float)], axis=-1)


def frame(s):
    a, b = quill(s - 0.05), quill(s + 0.05)
    up = (b - a) / np.linalg.norm(b - a)
    return quill(s), up, np.array([up[1], -up[0]])  # the last one points to the left of the page


def noise(x, seed):
    rng = np.random.default_rng(seed)
    grid = rng.uniform(-1, 1, 400)
    i = np.floor(x).astype(int)
    f = ease(x - i)
    return grid[i % 400] * (1 - f) + grid[(i + 1) % 400] * f


def stroke(points, half):
    turn = np.gradient(points, axis=0)
    turn /= np.maximum(np.linalg.norm(turn, axis=1), 1e-9)[:, None]
    side = np.column_stack([-turn[:, 1], turn[:, 0]]) * half[:, None]
    return np.vstack([points + side, (points - side)[::-1]])


def vane(side):
    """One side of the feather. Barbs lie in locks: inside a lock they close up, between two a gap opens."""
    broad = side > 0
    reach = BROAD if broad else NARROW
    # Where one lock ends and the next begins, in millimetres up the quill.
    locks = [BARE, 18.0, 31.0, 50.0, TIP] if broad else [BARE, 22.0, 41.0, TIP]
    u = np.linspace(0, 1, 60)
    cut = []
    for root in np.arange(BARE, TIP - 0.2, PITCH):
        lock = max(i for i, edge in enumerate(locks) if edge <= root + 1e-9)
        low, high = locks[lock], locks[lock + 1]
        place = (root - low) / (high - low) * 2 - 1  # -1 at the foot of the lock, 1 at its head
        t = (root - BARE) / (TIP - BARE)
        # Narrow at the down, full by a third of the way, then drawn in to a rounded tip.
        full = (0.50 + 0.50 * ease(t / 0.34)) * (1 - 0.93 * np.clip((t - 0.42) / 0.58, 0, 1) ** 2.1)
        wide = reach * full * (1 - 0.05 * place ** 2) * (1 + 0.012 * noise(root * 0.9, 3 if broad else 5))
        if wide < (1.5 if broad else 0.95):
            break  # the last few would only curl up against the quill
        down = 1 - ease((root - BARE) / 11.0)  # the loose, soft barbs at the foot
        steep = 1 + 0.5 * ease((t - 0.55) / 0.45)  # toward the tip they lie nearer to the quill
        rise = wide * steep * (0.62 * u + (0.92 if broad else 1.30) * u ** 2)
        # No barb runs past the rounded end of the feather, so the last ones lie close along the quill.
        limit = max(ROUND - 0.42 * wide ** 1.45 - root, 0.6)
        rise = rise * limit / (limit ** 4 + rise[-1] ** 4) ** 0.25
        rise = rise * (1 - 0.42 * down) - down * 3.0 * u ** 2.8
        # The lock closes on itself toward its end, which is what opens the gap beside it.
        rise -= place * (0.62 if broad else 0.40) * (high - low) / 12 * u ** 3
        wave = (0.05 + 0.26 * down) * np.sin(u * 5.2 + root * 0.35) * u
        at, up, out = frame(root)
        points = at + np.outer(wide * u, out * side) + np.outer(rise + wave, up)
        cut.append((root, place, rise, down, points))

    shapes = []
    for index, (root, place, rise, down, points) in enumerate(cut):
        # How much room this barb has, so that no two ever run together into a solid.
        near = cut[index + 1][4] if index + 1 < len(cut) else cut[index - 1][4]
        room = np.array([np.min(np.linalg.norm(near - point, axis=1)) for point in points])
        if index:
            before = cut[index - 1][4]
            room = np.minimum(room, [np.min(np.linalg.norm(before - point, axis=1)) for point in points])
        # Light and shade, told by thickness alone.
        shade = 0.46 + 0.40 * np.exp(-((u - 0.02) / 0.12) ** 2) - 0.36 * np.exp(-((u - 0.34) / 0.17) ** 2)
        shade += 0.20 * np.exp(-((u - 0.72) / 0.2) ** 2)
        shade += (0.22 if broad else 0.14) * np.sin((root + rise * 0.30) * 2 * math.pi / 10.4 + 0.7) * ease((u - 0.08) / 0.3) * (1 - down)
        half = np.clip(0.030 + 0.100 * shade, 0.024, 0.14) * (1 - 0.40 * down)
        half = np.minimum(half, room * 0.335)
        # Every second barb stops short where the lock closes, as a graver lifts when the lines crowd.
        end = 1.0
        if index % 2 and down < 0.3:
            tight = np.nonzero(room < 0.235)[0]
            if len(tight):
                end = max(0.45, u[tight[0]] + 0.05)
        half *= np.clip((end - u) / 0.15, 0, 1) ** 0.65 * np.clip(u / 0.02 + 0.5, 0, 1)
        keep = u <= end
        if keep.sum() > 3:
            shapes.append(stroke(points[keep], np.maximum(half[keep], 0.006)))
    return shapes


def shaft():
    """The quill: two lines with light between them, closing to one at the tip and to a hair at the foot."""
    s = np.linspace(0, TIP + 1.2, 260)
    half = 0.40 * (1 - (s / (TIP + 1.6)) ** 1.15) + 0.03
    half *= 0.20 + 0.80 * ease(s / 7.0)
    outline = stroke(quill(s), half)
    inside = (s > 3.2) & (s < 56)
    run = s[inside]
    light = np.clip(half[inside] - 0.10, 0.0, None) * np.clip(np.minimum(run - 3.2, 56 - run) / 5.0, 0, 1) ** 0.5
    return outline, stroke(quill(run), np.maximum(light, 0.004))[::-1]


def closed(shape):
    points = [(round(x * 100), round(y * 100)) for x, y in shape]
    out, at = f"M{points[0][0]} {points[0][1]}l", points[0]
    for point in points[1:]:
        if point != at:
            out += f"{point[0] - at[0]} {point[1] - at[1]} "
            at = point
    return (out.strip() + "z").replace(" -", "-")


if __name__ == "__main__":
    outline, hollow = shaft()
    barbs = vane(1) + vane(-1)
    ink = "".join(closed(shape) for shape in barbs)
    with open(sys.argv[1], "w", encoding="utf-8", newline="") as file:
        file.write(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {round(WIDTH * 100)} {round(HEIGHT * 100)}">'
            f'<path fill="{INK}" d="{ink}"/><path fill="#fff" d="{closed(outline)}"/>'
            f'<path fill="{INK}" fill-rule="evenodd" d="{closed(outline)}{closed(hollow)}"/></svg>'
        )
    print(f"{len(barbs)} barbs, {len(ink) // 1024} KB")
