"""Workbook: the Rx per customer and product that lands on 60 to 66%, by line and rep."""
import json, re, sys
from collections import defaultdict
import xlsxwriter
from xlsxwriter.utility import xl_col_to_name
live, solved, puts, ver, out = [json.load(open(p, encoding="utf-8")) for p in sys.argv[1:5]] + [sys.argv[5]]
MS = live["months"][:5]
LINES = [("cns", "CNS"), ("pedia", "Pedia"), ("anti_infective", "Anti Infective")]
clean = lambda s: re.sub(r"\s+", " ", re.sub(r"[\x00-\x1f\u200e\u200f\u202a-\u202e]", " ", s or "")).strip()
seat = {t["seatId"]: t for t in live["territories"]}
cust = {c["id"]: c for c in live["customers"]}
now = {x["id"]: x["p"] for x in ver["now"]}; then = {x["id"]: x["p"] for x in ver["put"]}
rep = lambda c: clean(seat[c["seat"]]["repName"]) or "Vacant"
LO, HI = 0.6 - 1e-6, 0.66 + 1e-6

def sold(line, f, k):
    o = live["shops"][k]["on" if line == "cns" else "off"].get(line) or {}
    v = [o.get(m, {}).get(f, 0) for m in MS]
    return sum(v) / 5, [x > 1e-9 for x in v]

at = defaultdict(list)
for cid, fs in puts.items():
    for f in fs:
        for k in {s["key"] for s in cust[cid]["shops"]}: at[(f, k)].append(cid)
# who moves together: doctors joined by a pharmacy that carries a proposed figure
total = defaultdict(int)
for cid, fs in puts.items():
    for f, p in fs.items():
        for k in {s["key"] for s in cust[cid]["shops"]}: total[(f, k)] += p["put"]
parent = {}
def find(x):
    while parent[x] != x: x = parent[x]
    return x
for (f, k), t in total.items(): parent.setdefault((f, k), (f, k))
for c in live["customers"]:
    for f in live["lineFamilies"][c["line"]]:
        if not (puts.get(c["id"], {}).get(f)): continue
        ks = [(f, k) for k in {s["key"] for s in c["shops"]} if sold(c["line"], f, k)[0] > 1e-9]
        for b in ks[1:]:
            x, y = find(ks[0]), find(b)
            if x != y: parent[x] = y
rows, rest = [], []
for c in live["customers"]:
    line = c["line"]
    for f in live["lineFamilies"][line]:
        rx = c["potential"].get(f) or 0; p = puts.get(c["id"], {}).get(f)
        keys = {s["key"]: clean(s["name"]) for s in c["shops"]}
        sell = [(k, n, *sold(line, f, k)) for k, n in keys.items()]; good = sorted([x for x in sell if x[2] > 1e-9], key=lambda x: -x[2])
        cur = (now.get(c["id"], {}).get(f) or {}).get("boxes", 0) / rx if rx else None
        base = dict(c=c, line=line, rep=rep(c), area=clean(seat[c["seat"]]["areaName"]), name=clean(c["name"]), f=f, rx=rx, cur=cur, shops=[x[1] for x in good], boxes=sum(x[2] for x in good), months=sum(any(x[3][i] for x in good) for i in range(5)))
        live_here = [x for x in good if total.get((f, x[0]), 0) > 0]
        if p:
            v = then[c["id"]][f]; assert v["rx"] == p["put"]
            rows.append({**base, "put": p["put"], "acc": v["boxes"] / v["rx"], "g": (line, find((f, good[0][0])))})
        elif rx > 0:
            must0 = bool(live_here)
            if not c["shops"]: why = "No pharmacy linked"
            elif not any(s["hasCode"] for s in c["shops"]): why = "The linked pharmacies have no distributor code"
            elif not good: why = "None of the linked pharmacies bought it, July to November"
            elif must0: 
                sharing = any(set(k for k, *_ in good) == set(k["key"] for k in cust[o]["shops"] if sold(line, f, k["key"])[0] > 1e-9) for o in at[(f, live_here[0][0])])
                reach = sum(x[2] / (total[(f, x[0])] or 1) for x in good)
                why = "One of its pharmacies returned more than it bought, so put 0" if any(x[2] < -1e-9 for x in sell) else "Too few boxes there for everyone, so put 0" if sharing else "Its several pharmacies together pass 66%, so put 0" if reach > 0.66 else "Stays under 60% beside the others there, so put 0"
            elif base["boxes"] < 0.6: why = "Under 0.6 of a box a month, too little for 1 Rx"
            elif base["boxes"] / 200 > 0.66 and base["boxes"] / 0.66 > 200 * sum(1 for d in live["customers"] if d["line"] == line and any(s["key"] == good[0][0] for s in d["shops"])): why = "Needs more than 200 Rx a month from one customer"
            else: why = "No whole number of Rx lands between 60 and 66%"
            rest.append({**base, "must0": must0, "why": why, "g": (line, find((f, live_here[0][0]))) if must0 else None})
for r in rows: assert LO <= r["acc"] <= HI, r
gsize = defaultdict(int)
for r in rows + [x for x in rest if x["must0"]]: gsize[r["g"]] += 1
rows.sort(key=lambda r: (r["line"], r["rep"].lower(), r["f"], str(r["g"]), -r["put"], r["name"])); num, seq = {}, defaultdict(int)
for r in rows:
    if r["g"] not in num: seq[r["line"]] += 1; num[r["g"]] = seq[r["line"]]
for r in rest: r["no"] = num.get(r["g"]) if r["must0"] else None

wb = xlsxwriter.Workbook(out, {"strings_to_numbers": False, "strings_to_formulas": False, "strings_to_urls": False})
wb.set_properties({"title": "Potentials at 60 to 66%", "author": "Phoenix Workforce", "company": "Sato Pharma"})
NAVY, RULE = "#0B1F3A", "#C9D1DC"
def fmt(**k): return wb.add_format({"font_name": "Segoe UI", "font_size": 10, "valign": "top", **k})
rl = dict(bottom=1, bottom_color=RULE); title, sub = fmt(font_size=16, bold=True, font_color=NAVY), fmt(font_color="#5A6675")
hd = dict(bold=True, font_color=NAVY, bottom=2, bottom_color=NAVY, text_wrap=True, valign="vcenter"); R = dict(align="right", indent=1)
HEAD = {k: fmt(**hd, **(R if k in "anpPw" else {})) for k in "tbanpPw"}
KIND = {"t": fmt(**rl, text_wrap=True), "b": fmt(**rl, bold=True, font_color=NAVY, text_wrap=True), "a": fmt(**rl, text_wrap=True, reading_order=2, **R), "n": fmt(**rl, num_format="#,##0", **R),
        "w": fmt(**rl, num_format="#,##0.0", **R), "p": fmt(**rl, num_format="0%", **R), "P": fmt(**rl, bold=True, font_color=NAVY, num_format="#,##0", **R)}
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
def sheet(name, heading, notes, cols, data, freeze, foot=False):
    ws = wb.add_worksheet(name); ws.hide_gridlines(2)
    for i, c in enumerate(cols): ws.set_column(i, i, c[1])
    ws.set_row(0, 26); ws.write_string(0, 0, heading, title)
    for i, n in enumerate(notes): ws.set_row(1 + i, 17); ws.write_string(1 + i, 0, n, sub)
    h = len(notes) + 2; ws.set_row(h, 48)
    for i, c in enumerate(cols): ws.write_string(h, i, c[0], HEAD[c[2]])
    r = h + 1
    for row in data:
        ws.set_row(r, 15.5 * max([1] + [lines_of(v, cols[i][1], cols[i][2] == "a") for i, v in enumerate(row) if v and cols[i][2] in "tab"]) + 3)
        for i, v in enumerate(row):
            k = KIND[cols[i][2]]
            if v is None or v == "": ws.write_blank(r, i, None, k)
            elif cols[i][2] in "npPw": ws.write_number(r, i, v, k)
            else: ws.write_string(r, i, str(v), k)
        r += 1
    if foot:
        ws.set_row(r, 20); ws.write_string(r, 0, "Total", tot_t)
        for i, c in enumerate(cols[1:], 1):
            L = xl_col_to_name(i)
            if c[2] in "nP": ws.write_formula(r, i, f"=SUBTOTAL(109,{L}{h+2}:{L}{r})", tot_n, sum((x[i] or 0) for x in data))
            else: ws.write_blank(r, i, None, tot_t)
    ws.freeze_panes(h + 1, freeze)
    if data: ws.autofilter(h, 0, r - 1, len(cols) - 1)
    ws.set_landscape(); ws.set_paper(9); ws.fit_to_pages(1, 0); ws.repeat_rows(h); ws.set_margins(0.4, 0.4, 0.5, 0.5); ws.set_footer("&L&8&A&R&8Page &P of &N")
    return ws
inr = lambda x: x is not None and LO <= x <= HI
ent = [r for r in rows if r["rx"] > 0] + rest
# by rep
S = []
for code, label in LINES:
    for t in sorted([t for t in live["territories"] if t["line"] == code and t["repName"]], key=lambda t: clean(t["repName"]).lower()):
        mine = [r for r in rows if r["c"]["seat"] == t["seatId"]]; e = [r for r in ent if r["c"]["seat"] == t["seatId"]]
        custs = sum(1 for c in live["customers"] if c["seat"] == t["seatId"] and any((v or 0) > 0 for v in c["potential"].values()))
        S.append([label, clean(t["teamManager"]), clean(t["repName"]), clean(t["areaName"]), custs, len(e), sum(inr(r["cur"]) for r in e) or None, len(mine) or None, len({r["c"]["id"] for r in mine}) or None])
PR = []
for code, label in LINES:
    for f in live["lineFamilies"][code]:
        e = [r for r in ent if r["line"] == code and r["f"] == f]; m = [r for r in rows if r["line"] == code and r["f"] == f]
        PR.append([label, f, len(e), sum(inr(r["cur"]) for r in e) or None, len(m), len({r["rep"] for r in m}), sum(1 for r in rest if r["line"] == code and r["f"] == f and r["must0"]) or None])
sheet("By product", "Potentials that can land on 60 to 66%", ["Accuracy: the boxes a month the customer's pharmacies bought, July to November, over the Rx entered.", "A shared pharmacy is split by Rx. CNS counts the Office share. No figure goes above 200 Rx.", "24 December 2026, after the 11 pharmacy codes were corrected. No figure in Phoenix has been changed."],
      [("Line", 19, "t"), ("Product", 21, "b"), ("Potentials entered now", 15, "n"), ("At 60 to 66% now", 13, "n"), ("Can be at 60 to 66%", 15, "P"), ("Reps", 10, "n"), ("Must go to 0 with them", 15, "n")], PR, 2)
sheet("By rep", "By rep", ["What each rep has entered now, and how many of the rep's customer and product figures can land on 60 to 66%."],
      [("Line", 17, "t"), ("Manager", 25, "t"), ("Rep", 27, "b"), ("Area", 25, "t"), ("Customers with a potential", 13, "n"), ("Potentials entered now", 13, "n"), ("At 60 to 66% now", 12, "n"), ("Can be at 60 to 66%", 13, "P"), ("Customers covered", 12, "n")], S, 3, True)
for code, label in LINES:
    data = [[r["rep"], r["area"], r["name"], r["f"], r["rx"], r["cur"], r["put"], r["acc"], "\n".join(r["shops"]), r["boxes"], f'{r["months"]} of 5', num[r["g"]], gsize[r["g"]]] for r in rows if r["line"] == code]
    sheet(label, f"{label}: the Rx to put", ["Figures with the same group number work only when they are changed together, because their customers share pharmacies.", "Months it sold: 1 of 5 means a single month's purchase, so the figure rests on one order."],
          [("Rep", 26, "b"), ("Area", 24, "t"), ("Customer", 30, "a"), ("Product", 18, "t"), ("Rx now", 8, "n"), ("Accuracy now", 10, "p"), ("Put", 8, "P"), ("Accuracy then", 10, "p"), ("Pharmacies that bought it", 34, "a"), ("Boxes a month there", 10, "w"), ("Months it sold", 10, "t"), ("Group", 8, "n"), ("Customers in the group", 13, "n")], data, 3)
rest.sort(key=lambda r: ([c for c, _ in LINES].index(r["line"]), r["rep"].lower(), not r["must0"], r["no"] or 0, r["f"], r["name"])); lab = dict(LINES)
sheet("Cannot reach it", "Potentials that cannot land on 60 to 66%", ["Every other potential entered now, and why. A row with a group number must go to 0 for that group's figures to hold."],
      [("Line", 17, "t"), ("Rep", 27, "b"), ("Area", 25, "t"), ("Customer", 32, "a"), ("Product", 18, "t"), ("Rx now", 8, "n"), ("Accuracy now", 10, "p"), ("Why", 60, "t"), ("Group", 8, "n")],
      [[lab[r["line"]], r["rep"], r["area"], r["name"], r["f"], r["rx"], r["cur"], r["why"], r["no"]] for r in rest], 4)
wb.close()
why = defaultdict(int)
for r in rest: why[(r["line"], r["why"])] += 1
print("rows", len(rows), "rest", len(rest), "groups", len(num))
for p in PR: print(p)
for k, v in sorted(why.items()): print(k, v)
json.dump(dict(rows=[{k: v for k, v in r.items() if k not in ("c", "g")} | dict(id=r["c"]["id"], seat=r["c"]["seat"], group=num[r["g"]]) for r in rows], S=S, PR=PR), open(out + ".json", "w", encoding="utf-8"), ensure_ascii=False)
