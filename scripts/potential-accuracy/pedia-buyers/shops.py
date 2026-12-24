"""One row per pharmacy that bought Pedia, with who holds it and who could link it."""
import json, sys
from collections import defaultdict, Counter
def load(path):
    d = json.load(open(path, encoding="utf-8")); parent = {}
    def find(x):
        while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
        return x
    def add(x): parent.setdefault(x, x)
    def join(a, b):
        add(a); add(b); a, b = find(a), find(b)
        if a != b: parent[a] = b
    # the real links and the buyers' codes make the shops; an offer joins the shop its codes name
    for l in d["links"]:
        add("k:" + l["key"])
        for p in l["pairs"]: join("k:" + l["key"], p)
    for b in d["buyers"]:
        add("b:" + b["id"])
        for p in b["pairs"]: join("b:" + b["id"], p)
    for c in d["cands"]:
        add("k:" + c["linkKey"])
        for p in c["pairs"]: join("k:" + c["linkKey"], p)
    code = {c["id"]: c for c in d["codes"]}; shops = defaultdict(lambda: dict(codes=[], rows=[], links=[], cands=[]))
    rowsby = defaultdict(list)
    for r in d["rows"]: rowsby[f'{r["d"]}|{r["k"]}|{(r["b"] or "") if r["d"]=="EP-PHS" else ""}'].append(r)
    for b in d["buyers"]: s = shops[find("b:" + b["id"])]; s["codes"].append(code[b["id"]]); s["rows"] += rowsby[b["id"]]
    for l in d["links"]:
        r = find("k:" + l["key"])
        if r in shops: shops[r]["links"].append(l)
    ck = {}
    for c in d["cands"]:
        r = find("k:" + c["linkKey"]); ck[c["key"]] = r
        if r in shops: shops[r]["cands"].append(c)
    return d, dict(shops), ck
if __name__ == "__main__":
    d, shops, ck = load(sys.argv[1]); print("shops", len(shops)); print("codes per shop", Counter(len(s["codes"]) for s in shops.values()).most_common(12))
    print("distributors", Counter(c["d"] for c in d["codes"])); print("channel", Counter((c["channel"], c["certain"], c["suspected"]) for c in d["codes"]))
    reps = [s for s in d["seats"] if s["rep"]]; print("seats with a rep", len(reps), "| without", [(s["seatId"], s["area"]) for s in d["seats"] if not s["rep"]])
    print("reps with no area", [s["rep"] for s in reps if not s["areas"]]); print("two areas", [(s["rep"], s["areas"]) for s in d["seats"] if len(s["areas"]) > 1])
    big = sorted(shops.values(), key=lambda s: -len(s["codes"]))[:12]
    for s in big: print(len(s["codes"]), len(s["links"]), len(s["cands"]), [(c["d"], c["code"], c["name"]) for c in s["codes"]][:7])
    many = [s for s in shops.values() if len({r["a"] for r in s["rows"]}) > 1]; print("in two areas", len(many)); 
    for s in many[:8]: print("  ", {r["a"] for r in s["rows"]}, [(c["d"], c["code"], c["name"]) for c in s["codes"]][:4])
    print("rows with an area no Pedia rep holds", Counter(r["a"] for r in d["rows"] if r["a"] not in d["areaSeat"]).most_common(20))
    st = [c for c in d["codes"] if c["channel"] == "store" or c["certain"]]; print("stores", len(st), [(c["d"], c["name"]) for c in st[:25]]); print("suspected not store", [(c["d"], c["name"]) for c in d["codes"] if c["suspected"] and c["channel"] != "store"][:10]); print("no name", Counter(c["d"] for c in d["codes"] if not c["name"]))
