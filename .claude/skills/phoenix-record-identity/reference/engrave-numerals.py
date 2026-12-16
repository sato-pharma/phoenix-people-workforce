"""Cuts the Phoenix record's numerals: figures engraved the way a banknote carries its denomination.

Each character keeps a fine outline, a hair of white inside it, and a heart of level lines that grow
heavier toward the foot. The result is a typeface, so a figure stays real text: it can be selected,
searched and coloured like any other.

    python engrave-numerals.py <source-serif-4-latin-opsz-normal.woff2> <out.woff2>

The source is the variable Source Serif 4 from the npm package @fontsource-variable/source-serif-4
(SIL Open Font License). The licence keeps the name "Source" for the original, so the cut has its own.
Needs fonttools, brotli, Pillow, numpy, scipy and scikit-image.
"""

import sys
import tempfile
from pathlib import Path

import numpy as np
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt
from skimage.measure import approximate_polygon, find_contours

NAME = "Phoenix Numeral"
KEPT = "0123456789%,.:+-/ ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz\u2013\u00d7"
WEIGHT = 720
OPTICAL = 60
FINE = 4  # pixels to a font unit's side while a character is being cut
OUTLINE = 13.0  # font units, 1000 to the em
WHITE = 11.0  # between the outline and the heart
PITCH = 27.0  # from one level line to the next
LIGHT, HEAVY = 0.42, 0.78  # share of the pitch that is inked, at the head and at the foot
CAP = 670.0  # height of a figure


def cut(font, character):
    """One character as closed contours, in font units."""
    em = 1000 * FINE
    left, floor = 120 * FINE, 300 * FINE  # room round the character
    width = int(font.getlength(character)) + 2 * left
    image = Image.new("L", (width, em + 2 * floor), 0)
    baseline = em + floor
    ImageDraw.Draw(image).text((left, baseline), character, font=font, fill=255, anchor="ls")
    solid = np.asarray(image) > 127
    if not solid.any():
        return []
    depth = distance_transform_edt(solid) / FINE
    rise = (baseline - np.arange(solid.shape[0]) - 0.5) / FINE
    share = LIGHT + (HEAVY - LIGHT) * np.clip(1 - rise / CAP, 0, 1)
    off = np.abs((rise / PITCH) % 1 - 0.5) * PITCH
    level = (share * PITCH / 2 - off)[:, None]
    ink = np.maximum(np.minimum(depth - 0.25, OUTLINE - depth), np.minimum(depth - OUTLINE - WHITE, level))
    shapes = []
    for contour in find_contours(np.clip(ink, -2, 2), 0.0):
        points = np.column_stack([(contour[:, 1] + 0.5 - left) / FINE, (baseline - contour[:, 0] - 0.5) / FINE])
        points = approximate_polygon(points, 0.35)[:-1]
        x, y = points[:, 0], points[:, 1]
        if len(points) > 2 and abs(np.sum(x * np.roll(y, -1) - y * np.roll(x, -1))) / 2 > 40:
            shapes.append(points)
    return shapes


def main(source, target):
    plain = instantiateVariableFont(TTFont(source), {"wght": WEIGHT, "opsz": OPTICAL})
    options = subset.Options(layout_features=["kern"], name_IDs=["*"], notdef_outline=True)
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=KEPT)
    subsetter.subset(plain)
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "plain.ttf"
        plain.flavor = None
        plain.save(file)
        face = ImageFont.truetype(str(file), 1000 * FINE)
        for code, glyph in plain.getBestCmap().items():
            pen = TTGlyphPen(None)
            for shape in cut(face, chr(code)):
                points = [(round(x * 2), round(y * 2)) for x, y in shape]
                pen.moveTo(points[0])
                for point in points[1:]:
                    pen.lineTo(point)
                pen.closePath()
            plain["glyf"][glyph] = pen.glyph()
        del face
    return plain, target


if __name__ == "__main__":
    font, out = main(sys.argv[1], sys.argv[2])
    # The cut is drawn at 2000 units to the em, so a hairline keeps its exact weight.
    from fontTools.ttLib.scaleUpem import scale_upem

    drawn = {name: font["glyf"][name] for name in font.getBestCmap().values()}
    blank = TTGlyphPen(None).glyph()
    for name in drawn:
        font["glyf"][name] = blank
    scale_upem(font, 2000)
    for name, glyph in drawn.items():
        font["glyf"][name] = glyph
        glyph.recalcBounds(font["glyf"])
        advance, _ = font["hmtx"][name]
        font["hmtx"][name] = (advance, getattr(glyph, "xMin", 0) or 0)
    for table in ("fpgm", "prep", "cvt ", "gasp", "STAT"):
        if table in font:
            del font[table]
    for record in font["name"].names:
        if record.nameID in (1, 4, 16):
            record.string = NAME
        elif record.nameID == 6:
            record.string = NAME.replace(" ", "") + "-Regular"
        elif record.nameID == 3:
            record.string = NAME + " 1.0"
    font.flavor = "woff2"
    font.save(out)
    print(f"{len(drawn)} characters, {Path(out).stat().st_size // 1024} KB")
