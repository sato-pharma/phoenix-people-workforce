"""Workbook: the pharmacies that really bought Pedia, July to November 2026, for every Pedia rep."""
import json, re, sys
from collections import defaultdict, Counter
import xlsxwriter
from xlsxwriter.utility import xl_col_to_name
from state import build
d, out, seat, cust = build("live.json"); dst = sys.argv[1]
clean = lambda s: re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\u200e\u200f\u202a-\u202e]", " ", s or "")).strip()
MON = ["July", "August", "September", "October", "November"]; FAMS = ["Guamusin", "Ivyronc", "Lacto Advanced"]
reps = sorted([s for s in d["seats"] if s["rep"]], key=lambda s: clean(s["rep"]).lower()); rid = {s["seatId"] for s in reps}
mine = [x for x in out if x["seat"] in rid]
BOOK = {"PS": "PO", "PS-T": "PO", "IS": "IS", "IS-S": "IS", "IS-L": "IS"}; OTHER = {"EP-PHS": "EPDA", "EZB": "El Ezaby", "DIRECTREQ": "Sato"}
def codes(x, b): return " / ".join(sorted({c["k"] for c in x["s"]["codes"] if BOOK.get(c["d"]) == b}))
def others(x): return "\n".join(sorted({f'{OTHER[c["d"]]} {c["k"].upper()}' for c in x["s"]["codes"] if c["d"] in OTHER}))
best = lambda x: max(x["s"]["codes"], key=lambda c: (c["d"] in ("PS", "IS-S", "IS-L"), len(clean(c["address"])) > 8, bool(c["name"])))
def name(x): return clean(best(x)["name"])
def addr(x): a = clean(best(x)["address"]); return "" if a == name(x) else a
nursery = lambda x: any("حضان" in (c["name"] or "") and "صيدلي" not in c["name"] for c in x["s"]["codes"])
def status(x):
    s = x["state"]
    if nursery(x) and s not in ("held", "can"): return 7, "A nursery: never offered"
    if s == "can": return 0, "Link it now"
    if s == "held": return 1, "Already linked"
    if s == "code-missing": return 2, f'Check: looks like {clean(x["twin"][1])}, {"already linked" if x["twinheld"] else "already recorded"} without this code'
    if s == "past-30": return 3, "Close, past the 30 the app shows"
    if s == "near-not-offered": return 3, "Close, not offered: add it by hand"
    if s == "no-place": return 4, "Not on the map: add it by hand"
    if s == "full": return 5, "Customers nearby are full (4 each)"
    if s == "far": return 6, f'Too far: {x["near"]/1000:.1f} km to the nearest customer' if x["near"] else "Too far from every customer"
    return 8, "EPDA or El Ezaby only: not for Pedia"
for x in mine: x["st"] = status(x)
wb = xlsxwriter.Workbook(dst, {"strings_to_numbers": False, "strings_to_formulas": False, "strings_to_urls": False}); wb.set_properties({"title": "Pharmacies that really buy Pedia, by rep", "author": "Phoenix Workforce", "company": "Sato Pharma"})
NAVY, RULE = "#0B1F3A", "#C9D1DC"
def fmt(**k): return wb.add_format({"font_name": "Segoe UI", "font_size": 10, "valign": "top", **k})
rl = dict(bottom=1, bottom_color=RULE); title, sub = fmt(font_size=16, bold=True, font_color=NAVY), fmt(font_color="#5A6675")
hd = dict(bold=True, font_color=NAVY, bottom=2, bottom_color=NAVY, text_wrap=True, valign="vcenter"); R = dict(align="right", indent=1)
HEAD = {k: fmt(**hd, **(R if k in "anP" else {})) for k in "tbanP"}
KIND = {"t": fmt(**rl, text_wrap=True), "b": fmt(**rl, bold=True, font_color=NAVY, text_wrap=True), "a": fmt(**rl, text_wrap=True, reading_order=2, **R), "n": fmt(**rl, num_format="#,##0", **R), "P": fmt(**rl, bold=True, font_color=NAVY, num_format="#,##0", **R)}
tot_t, tot_n = fmt(bold=True, font_color=NAVY, top=2, top_color=NAVY), fmt(bold=True, font_color=NAVY, top=2, top_color=NAVY, num_format="#,##0", **R)
def lines_of(text, width, arabic):
    room, count = (width - (3 if arabic else 1.5)) * (1.05 if arabic else 0.95), 0
    for part in str(text).split("\n"):
        used, count = 0, count + 1
        for w in part.split(" "):
            if used and used + 1 + len(w) > room: count, used = count + 1, len(w)
            else: used += len(w) + (1 if used else 0)
            if used > room: count, used = count + int(used // room), used % room
    return count
def sheet(nm, heading, notes, cols, data, freeze, foot=False):
    ws = wb.add_worksheet(nm); ws.hide_gridlines(2)
    for i, c in enumerate(cols): ws.set_column(i, i, c[1])
    ws.set_row(0, 26); ws.write_string(0, 0, heading, title)
    for i, n in enumerate(notes): ws.set_row(1 + i, 17); ws.write_string(1 + i, 0, n, sub)
    h = len(notes) + 2; ws.set_row(h, 62)
    for i, c in enumerate(cols): ws.write_string(h, i, c[0], HEAD[c[2]])
    r = h + 1
    for row in data:
        ws.set_row(r, 15.5 * max([1] + [lines_of(v, cols[i][1], cols[i][2] == "a") for i, v in enumerate(row) if v and cols[i][2] in "tab"]) + 3)
        for i, v in enumerate(row):
            k = KIND[cols[i][2]]
            if v is None or v == "" or (v == 0 and cols[i][2] in "nP"): ws.write_blank(r, i, None, k)
            elif cols[i][2] in "nP": ws.write_number(r, i, v, k)
            else: ws.write_string(r, i, str(v), k)
        r += 1
    if foot:
        ws.set_row(r, 20); ws.write_string(r, 0, "Total", tot_t)
        for i, c in enumerate(cols[1:], 1):
            L = xl_col_to_name(i)
            if c[2] in "nP": ws.write_formula(r, i, f"=SUBTOTAL(109,{L}{h+2}:{L}{r})", tot_n, sum((x[i] or 0) for x in data))
            else: ws.write_blank(r, i, None, tot_t)
    ws.freeze_panes(h + 1, freeze); ws.autofilter(h, 0, r - 1, len(cols) - 1)
    codecols = [i for i, c in enumerate(cols) if "code" in c[0].lower()]
    if codecols: ws.ignore_errors({"number_stored_as_text": f"{xl_col_to_name(codecols[0])}{h+2}:{xl_col_to_name(codecols[-1])}{r}"})
    ws.set_landscape(); ws.set_paper(9); ws.fit_to_pages(1, 0); ws.repeat_rows(h); ws.set_margins(0.4, 0.4, 0.5, 0.5); ws.set_footer("&L&8&A&R&8Page &P of &N")
holds = Counter()
for x in out:
    for c in {l["c"] for l in x["s"]["links"]}: holds[c] += 1
strength = lambda x: (-x["months"], -x["value"])
# each customer's best pharmacies, as many as the places left
offers = defaultdict(list)
for x in mine:
    for q in x["can"]: offers[q["customer"]].append((x, q))
picks = []
for c, L in offers.items():
    L.sort(key=lambda p: strength(p[0]) + (p[1]["meters"],)); k = cust[c]
    for x, q in L[:q["free"] if (q := L[0][1]) else 0]: picks.append((k, x, q, len(L)))
S = []
for s in reps:
    m = [x for x in mine if x["seat"] == s["seatId"]]; own = [c for c in d["customers"] if c["seat"] == s["seatId"]]; none = [c for c in own if not holds[c["id"]]]; n = Counter(x["st"][0] for x in m)
    S.append([clean(s["rep"]), clean(s["area"]), clean(s["manager"]), len(m), sum(x["months"] >= 2 for x in m), n[1], n[0], n[4] + n[3], n[2], n[5] + n[6] + n[7] + n[8], len(own), len(none), sum(c["id"] in offers for c in none)])
sheet("By rep", "Pharmacies that really buy Pedia, by rep", ["Every pharmacy in the rep's area with Guamusin, Ivyronc or Lacto Advanced sales in the July to November closings, returns taken off.", "Wholesalers and areas with no rep are left out. 24 December 2026, after the 11 pharmacy codes were corrected. No figure in Phoenix has been changed."],
      [("Rep", 24, "b"), ("Area", 28, "t"), ("Manager", 22, "t"), ("Pharmacies that bought", 12, "n"), ("Bought in 2 months or more", 12, "n"), ("Already linked", 10, "n"), ("New ones to link now", 11, "P"), ("Add by hand", 9, "n"), ("Check the code", 9, "n"), ("Too far, full or cannot be linked", 13, "n"), ("PM customers", 11, "n"), ("Customers with no buyer linked", 14, "n"), ("Of them, can link one now", 12, "P")], S, 1, True)
order = {s["seatId"]: i for i, s in enumerate(reps)}
picks.sort(key=lambda p: (order[p[0]["seat"]], holds[p[0]["id"]] > 0, clean(p[0]["name"]), p[0]["id"], strength(p[1])))
bx = lambda x: [round(x["net"].get(f, 0)) for f in FAMS]
sheet("Link now", "The best buyers each customer can link now", ["For each customer with a free place: the nearby pharmacies that bought Pedia in the most months, as many as the places left. The app offers each one today.", "Customers with no buyer linked come first under each rep. Link a pharmacy only where the customer's patients really buy. A saved link cannot be changed by the rep."],
      [("Rep", 23, "b"), ("Customer", 30, "a"), ("Buyers linked now", 9, "n"), ("Free places", 8, "n"), ("Pharmacy to link", 32, "a"), ("Metres away", 9, "n"), ("Months it bought", 10, "t"), ("Guamusin boxes", 13, "n"), ("Ivyronc boxes", 11, "n"), ("Lacto Advanced boxes", 13, "n"), ("Pharma Overseas code", 13, "t"), ("Ibn Sina code", 11, "t"), ("Address", 46, "a")],
      [[clean(seat[k["seat"]]["rep"]), clean(k["name"]), holds[k["id"]], q["free"], name(x), q["meters"], f'{x["months"]} of 5', *bx(x), codes(x, "PO"), codes(x, "IS"), addr(x)] for k, x, q, n in picks], 2)
mine.sort(key=lambda x: (order[x["seat"]], x["st"][0], *strength(x)))
sheet("All buyers", "Every pharmacy that bought Pedia, July to November", ["Boxes are the five months together. Strongest first under each rep and status: the most months, then the highest sales value."],
      [("Rep", 23, "b"), ("Status", 39, "t"), ("Pharmacy", 32, "a"), ("Brick", 22, "a"), ("Months it bought", 9, "t"), ("Last bought", 11, "t"), ("Guamusin boxes", 13, "n"), ("Ivyronc boxes", 11, "n"), ("Lacto Advanced boxes", 13, "n"), ("Customers linked", 13, "n"), ("More who can link it now", 13, "n"), ("Pharma Overseas code", 13, "t"), ("Ibn Sina code", 11, "t"), ("Other code", 16, "t"), ("Address", 46, "a")],
      [[clean(seat[x["seat"]]["rep"]), x["st"][1], name(x), clean((d["bricks"].get(x["brick"]) or [""])[0]), f'{x["months"]} of 5', MON[x["last"]], *bx(x), len(x["held"]), len(x["can"]), codes(x, "PO"), codes(x, "IS"), others(x), addr(x)] for x in mine], 3)
wb.close()
print("pharmacies", len(mine), Counter(x["st"][0] for x in mine)); print("picks", len(picks), "customers", len(offers)); T = [sum(r[i] for r in S) for i in range(3, 13)]; print(T)
for r in S: print(r)
print("nameless", sum(not name(x) for x in mine), "| zero boxes shown", sum(not any(bx(x)) for x in mine), "| negative", sum(any(b < 0 for b in bx(x)) for x in mine)); json.dump(dict(T=T, S=S), open("sum.json", "w", encoding="utf-8"), ensure_ascii=False)
