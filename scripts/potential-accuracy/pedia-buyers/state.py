import json, math, sys
from collections import defaultdict, Counter
from shops import load
def far(a, b):
    r = math.pi/180; x = math.sin((b[0]-a[0])*r/2)**2 + math.cos(a[0]*r)*math.cos(b[0]*r)*math.sin((b[1]-a[1])*r/2)**2
    return 6371000*2*math.asin(math.sqrt(x))
FAM = {"PS": "pharma_overseas", "PS-T": "pharma_overseas", "IS": "ibn_sina", "IS-S": "ibn_sina", "IS-L": "ibn_sina"}
def build(path):
    extra = json.load(open(path.replace("live", "extra"), encoding="utf-8"))
    pins = defaultdict(list)
    for b, k, la, lo, src, nm in extra["pins"]: pins[(b, k)].append((la, lo))
    d, shops, ck = load(path); seat = {s["seatId"]: s for s in d["seats"]}; cust = {c["id"]: c for c in d["customers"]}
    for c in d["codes"]:
        if not c["name"]: c["name"], c["address"] = extra["names"].get(c["d"] + "|" + c["k"], ["", ""])
    heldkeys = defaultdict(set)
    for l in d["links"]:
        if l["c"] in cust: heldkeys[l["key"]].add(l["c"])
    candpairs = {c["key"]: c["pairs"] for c in d["cands"]}
    candlink = {c["key"]: c["linkKey"] for c in d["cands"]}
    loc = {(b, k): (v, la, lo) for b, k, v, la, lo in d["locs"]}
    bys = defaultdict(list)
    for c in d["customers"]: bys[c["seat"]].append(c)
    off = defaultdict(list)
    for o in d["offers"]: off[(ck[o["key"]], o["seat"])].append(o)
    out = []
    for root, s in shops.items():
        # wholesalers and EPDA's bulk list are not pharmacies
        if any(c["channel"] == "store" or c["certain"] for c in s["codes"]) or all(c["d"] == "EP-BK" for c in s["codes"]): continue
        fam = defaultdict(lambda: [0]*5); area = defaultdict(float); brick = defaultdict(float)
        for r in s["rows"]:
            if r["d"] == "EP-BK": continue
            fam[r["f"]][d["months"].index(r["p"])] += r["u"]; area[r["a"]] += abs(r["v"]); brick[r["b"]] += abs(r["v"])
        if not fam: continue
        net = {f: sum(v) for f, v in fam.items()}
        if not any(v > 1e-9 for v in net.values()): continue
        home = max(area, key=area.get); sid = d["areaSeat"].get(home)
        months = sum(any(fam[f][i] > 1e-9 for f in fam) for i in range(5))
        x = dict(root=root, s=s, fam={k: list(v) for k, v in fam.items()}, net=net, area=home, seat=sid, brick=max(brick, key=brick.get), months=months, last=max((i for i in range(5) if any(fam[f][i] > 1e-9 for f in fam)), default=None))
        mine = {l["c"] for l in s["links"] if l["c"] in cust and cust[l["c"]]["seat"] == sid}; x["held"] = mine
        o = off.get((root, sid), []); best = {}
        for q in o: 
            if q["customer"] not in best or q["meters"] < best[q["customer"]]["meters"]: best[q["customer"]] = q
        best = {c: q for c, q in best.items() if c not in mine}
        x["can"] = sorted((q for q in best.values() if q["free"] > 0 and q["rank"] <= 30), key=lambda q: q["meters"]); x["full"] = [q for q in best.values() if q["free"] <= 0]; x["past"] = [q for q in best.values() if q["free"] > 0 and q["rank"] > 30]; x["value"] = sum(r["v"] for r in s["rows"] if r["d"] != "EP-BK")
        pts = [loc[(FAM[c["d"]], c["k"])] for c in s["codes"] if c["d"] in FAM and (FAM[c["d"]], c["k"]) in loc]; x["verdicts"] = [p[0] for p in pts]
        spots = [(p[1], p[2]) for p in pts if p[0] == "located"] + [(c["lat"], c["lon"]) for c in s["cands"] if c.get("lat")] + [q for c in s["codes"] for q in pins.get((FAM.get(c["d"], "direct" if c["d"] == "DIRECTREQ" else c["d"]), c["k"]), [])]
        clin = [k for c in bys.get(sid, []) for k in map(lambda p: (p["lat"], p["lon"]), c["clinics"])]
        x["near"] = min((far(p, q) for p in spots for q in clin), default=None); x["spot"] = bool(spots)
        tw = [q for c in s["codes"] for q in extra["twin"].get(c["id"], []) if not any(w.split("|")[1] in {z["k"] for z in s["codes"]} for w in candpairs.get(q[0], []))]; x["twin"] = min(tw, key=lambda q: q[2]) if tw else None
        x["twinheld"] = {c for q in tw for c in heldkeys.get(candlink.get(q[0], q[0]), ()) if cust[c]["seat"] == sid}
        x["books"] = sorted({c["d"] for c in s["codes"]})
        linkable = any(c["d"] in FAM or c["d"] == "DIRECTREQ" for c in s["codes"])
        x["state"] = "held" if mine else "can" if x["can"] else "past-30" if x["past"] else "full" if x["full"] else "code-missing" if x["twin"] else "far" if spots and (x["near"] or 0) > 1500 else "near-not-offered" if spots else "no-place" if linkable else "other-distributor"
        out.append(x)
    return d, out, seat, cust
if __name__ == "__main__":
    d, out, seat, cust = build(sys.argv[1]); reps = {s["seatId"] for s in d["seats"] if s["rep"]}
    print("buyers", len(out), "| in a rep's area", sum(x["seat"] in reps for x in out), "| vacant area", sum(x["seat"] in seat and x["seat"] not in reps for x in out), "| no Pedia seat", sum(x["seat"] is None for x in out))
    mine = [x for x in out if x["seat"] in reps]
    print("state", Counter(x["state"] for x in mine)); print("state, 2+ months", Counter(x["state"] for x in mine if x["months"] >= 2)); print("months", Counter(x["months"] for x in mine))
    print("why no place", Counter(tuple(sorted(set(x["verdicts"]))) for x in mine if x["state"] == "no-place").most_common(8)); print("near not offered", [(x["s"]["codes"][0]["name"], x["verdicts"], round(x["near"]), x["books"]) for x in mine if x["state"] == "near-not-offered"][:12])
    print("customers' pharmacies", Counter(c["links"] for c in d["customers"] if c["seat"] in reps))
    for s in sorted(d["seats"], key=lambda s: s["rep"] or "~"):
        m = [x for x in out if x["seat"] == s["seatId"]]; c = Counter(x["state"] for x in m); full = Counter(k["links"] for k in d["customers"] if k["seat"] == s["seatId"])
        print((s["rep"] or "(vacant)").ljust(22), s["area"].ljust(24), "buyers", len(m), "2+m", sum(x["months"] >= 2 for x in m), dict(c), "| links per customer", dict(sorted(full.items())))
