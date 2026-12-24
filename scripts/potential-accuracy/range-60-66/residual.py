import json, sys
from solve import solve
g = json.load(open(sys.argv[1], encoding="utf8")); added = 0; checked = 0; left = 0
if __name__ == "__main__":
    for k, m in g.items():
        T = {s: 0 for s in m["shops"]}
        for x, ks in zip(m["X"], m["typeShops"]):
            for s in ks: T[s] += x
        free = [i for i, ks in enumerate(m["typeShops"]) if all(T[s] == 0 for s in ks)]
        if not free or (m["status"] == "exact" and len(m["shops"]) == 1): continue
        shops = sorted({s for i in free for s in m["typeShops"][i]}); ix = {s: j for j, s in enumerate(shops)}
        r = solve(dict(id=k, U=[m["U"][m["shops"].index(s)] for s in shops], limit=10, types=[([ix[s] for s in m["typeShops"][i]], len(m["types"][i]), sum(1 for c in m["types"][i] if c[1] > 0)) for i in free]))
        checked += 1
        if r["status"] != "exact": left += 1
        if sum(r["C"]):
            print(m["status"], k, "adds", sum(r["C"])); added += sum(r["C"])
            for i, x, c in zip(free, r["X"], r["C"]): m["X"][i] = x; m["C"][i] = c
    json.dump(g, open(sys.argv[1], "w", encoding="utf8")); print("checked", checked, "added", added, "not settled", left, "figures", sum(sum(m["C"]) for m in g.values()))
