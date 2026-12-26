"""Reads the pharmacies out of the two guides that are PDFs (docs/pharmacy-register-witnesses.md).

    python scripts/pharmacy-register/read-pdf-directories.py eds <medcal.pdf> <out.json>
    python scripts/pharmacy-register/read-pdf-directories.py commerce_syndicate <Healthcare_Providers.pdf> <out.json>

Then `load-directory.ts` puts the file in the database. Both guides write a word's letters from left to right, so every
line is turned round here, its numbers left as they are. Needs PyMuPDF (free).
"""
import json
import re
import sys
import unicodedata
from concurrent.futures import ProcessPoolExecutor

import pymupdf

PHARMACY = re.compile("صيدلي|صیدلی|يلديص")
# One font of the syndicate's guide names its joined letters with signs of another alphabet.
JOINED = {"\u18c2": "ي", "\u18cc": "ي", "\u18ce": "ي", "\u18da": "ي", "\u18db": "ف", "\u18cd": "ي", "\u1844": "ر"}


def clean(text):
    text = "".join(JOINED.get(letter, letter) for letter in unicodedata.normalize("NFKC", text or ""))
    text = re.sub("[\u1800-\u18ff\u200e\u200f\u202a-\u202e]", "", text)
    # Both fonts write a lam before the alef it follows, and "صر" as "رص".
    text = re.sub("ا([أإآا])ل", r"ال\1", text)
    text = re.sub("(^|[ -])إال", r"\1الإ", text)
    text = re.sub("(^| )(م|ن)رص(?= |$)", r"\1\2صر", text)
    return re.sub(r"\s+", " ", text).strip()


def turned(text):
    """A cell as it is read: each line from its end, a run of digits or Latin letters kept as it stands."""
    lines = []
    for line in (text or "").split("\n"):
        back = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", line))[::-1]
        lines.append(re.sub(r"[0-9A-Za-z][0-9A-Za-z./+-]*[0-9A-Za-z]|[0-9A-Za-z]+", lambda run: run.group()[::-1], back))
    return clean(" ".join(lines))


# The first guide's font writes "ين" as three letters, sets some letters apart from their word, and leaves some out.
SET_APART = [
    (" ?ر ز ي(?= |$)", "ين"), (" يب(?= |$)", "بي"), ("(^| )(?:[زري]|ىف)(?= |$)", " "), ("(^| )(?:[زري]|ىف)(?= |$)", " "), ("ىل(?= |$)", "لي"),
    ("مستشف(?= |$)", "مستشفى"), ("(^| )بن سويف", r"\1بني سويف"), ("ال([أا])قرص", r"ال\1قصر"), ("البحر تة", "البحيرة"), ("ارل سقية", "الشرقية"),
    ("ابلزا", "بلازا"), ("المنتة", "المنتزه"), ("الدق(?= |$)", "الدقي"), ("أ شف", "أشرف"), ("المرصي", "المصري"), ("نرص(?= |$)", "نصر"), ("(^| )عل(?= |$)", r"\1علي"),
]


def whole(text):
    for apart, said in SET_APART:
        text = re.sub(apart, said, text)
    return clean(text)


def eds_page(job):
    """phone, address, provider, two columns of kind, kind of provider, area, governorate, number"""
    path, number = job
    out = []
    for table in pymupdf.open(path)[number].find_tables().tables:
        for row in table.extract():
            cells = [turned(cell) for cell in row]
            if len(cells) == 9 and PHARMACY.search(cells[5]):
                out.append({"name": whole(cells[2]), "place": " - ".join(dict.fromkeys(whole(cell) for cell in cells[6:8] if cell)), "address": whole(cells[1])})
    return out


def syndicate_page(job):
    """Its rules are drawn as pictures, so a word goes to the column it stands in and a row starts at its area."""
    path, number = job
    words = [(x0, (y0 + y1) / 2, x1, clean(word)) for x0, y0, x1, y1, word, *_ in pymupdf.open(path)[number].get_text("words")]
    # The heading above the columns: name, area, address, phone, prices.
    heads = {}
    for x0, y, x1, word in words:
        for key, said in (("name", "مقدم"), ("place", "املنطقة"), ("place", "المنطقة"), ("address", "العنوان"), ("phone", "الخط")):
            if word == said and key not in heads:
                heads[key] = (x0, x1, y)
    if len(heads) < 4:
        return []
    top = heads["address"][2] + 6
    # A column ends half way to the next one's heading, by the widths the guide keeps on every page.
    edges = {"name": (505, 640), "place": (450, 505), "address": (177, 450)}
    column = lambda key: sorted((w for w in words if w[1] > top and edges[key][0] <= (w[0] + w[2]) / 2 < edges[key][1] and w[1] < 405), key=lambda w: (w[1], -w[2]))
    rows = []
    for x0, y, x1, word in column("place"):
        if rows and abs(rows[-1] - y) < 6:
            continue
        rows.append(y)
    def of(key, y):
        near = [w for w in column(key) if min(rows, key=lambda other: abs(other - w[1])) == y]
        lines = {}
        for w in near:
            line = next((k for k in lines if abs(k - w[1]) < 5), w[1])
            lines.setdefault(line, []).append(w)
        said = []
        for line in sorted(lines):
            text, last = "", None
            for w in sorted(lines[line], key=lambda w: -w[2]):
                text += ("" if last is None or last - w[2] < 1.2 else " ") + w[3]
                last = w[0]
            said.append(text)
        return clean(" ".join(said))
    out = [{"name": of("name", y), "place": of("place", y), "address": of("address", y)} for y in rows]
    return [row for row in out if PHARMACY.search(row["name"])]


if __name__ == "__main__":
    source, path, target = sys.argv[1:4]
    document = pymupdf.open(path)
    pages = [(path, number) for number, page in enumerate(document) if PHARMACY.search(unicodedata.normalize("NFKC", page.get_text()))]
    with ProcessPoolExecutor(4) as pool:
        rows = [row for found in pool.map({"eds": eds_page, "commerce_syndicate": syndicate_page}[source], pages) for row in found]
    with open(target, "w", encoding="utf-8") as file:
        json.dump(rows, file, ensure_ascii=False, indent=0)
    print(f"{len(document)} pages, {len(pages)} with pharmacies, {len(rows)} pharmacies")
