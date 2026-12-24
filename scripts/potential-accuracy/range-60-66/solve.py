import json, math, sys, time
from collections import defaultdict
from multiprocessing import Pool
import numpy as np
LO, HI, CAP, EPS = 0.60, 0.66, 200, 1e-9
MS = ["2026-07","2026-08","2026-09","2026-10","2026-11"]

def single(U, n, nnow):
    """One pharmacy: the total Rx that keeps most doctors in range, then the one nearest 63%."""
    best = None
    for T in range(max(1, math.ceil(U/HI - EPS)), math.floor(U/LO + EPS)+1):
        cnt = min(n, T)
        if T > CAP*cnt: continue
        key = (cnt, -abs(U/T-0.63))
        if best is None or key > best[0]: best = (key, T, cnt)
    return best

def solve(job):
    """job: shops {i:U}, types [(shop idx list, n, nnow)] -> [(X_t, count_t)] , status"""
    U, types, limit = job["U"], job["types"], job["limit"]
    if len(U) == 1 and len(types) == 1:
        b = single(U[0], types[0][1], types[0][2])
        return dict(id=job["id"], X=[b[1] if b else 0], C=[b[2] if b else 0], status="exact", bound=b[2] if b else 0)
    from scipy.optimize import milp, LinearConstraint, Bounds
    from scipy.sparse import lil_matrix
    ns, nt = len(U), len(types)
    n_at = [sum(t[1] for t in types if s in t[0]) for s in range(ns)]
    ks = []
    for s in range(ns):
        # everything a shop's doctors can carry: their pharmacies' boxes over 0.60
        reach = set(x for t in types if s in t[0] for x in t[0])
        K = min(CAP*n_at[s], math.floor(sum(U[x] for x in reach)/LO + EPS))
        ks.append(list(range(max(1, math.ceil(U[s]/HI - EPS)), K+1)))
    nz = sum(len(k) for k in ks)
    # vars: X_t, C_t, N_t (of them with a figure today), y_t, z_sk
    off = [0, nt, 2*nt, 3*nt, 4*nt]; nv = 4*nt + nz
    zi, p = [], 4*nt
    for s in range(ns): zi.append(p); p += len(ks[s])
    c = np.zeros(nv); ub = np.ones(nv); lb = np.zeros(nv)
    for i, t in enumerate(types):
        c[off[1]+i] = -1; c[off[2]+i] = -0.01
        ub[off[0]+i] = CAP*t[1]; ub[off[1]+i] = t[1]; ub[off[2]+i] = t[2]
    rows, lo, hi = [], [], []
    def add(d, l, h): rows.append(d); lo.append(l); hi.append(h)
    for i, t in enumerate(types):
        X, C, N, y = off[0]+i, off[1]+i, off[2]+i, off[3]+i
        add({X:1, C:-1}, 0, np.inf); add({X:1, C:-CAP}, -np.inf, 0)
        add({N:1, C:-1}, -np.inf, 0); add({C:1, y:-t[1]}, -np.inf, 0); add({C:1, y:-1}, 0, np.inf)
        a = {}
        for s in t[0]:
            for j, k in enumerate(ks[s]): a[zi[s]+j] = U[s]/k
        big = HI*len(t[0])
        d = dict(a); d[y] = -LO; add(d, -1e-8, np.inf)
        d = dict(a); d[y] = big; add(d, -np.inf, HI+big+1e-8)
    for s in range(ns):
        add({zi[s]+j:1 for j in range(len(ks[s]))}, 0, 1)
        d = {zi[s]+j:-k for j, k in enumerate(ks[s])}
        for i, t in enumerate(types):
            if s in t[0]: d[off[0]+i] = 1
        add(d, 0, 0)
    A = lil_matrix((len(rows), nv))
    for r, d in enumerate(rows):
        for k, v in d.items(): A[r, k] = v
    res = milp(c, constraints=LinearConstraint(A.tocsr(), lo, hi), integrality=np.ones(nv), bounds=Bounds(lb, ub), options=dict(time_limit=limit, mip_rel_gap=1e-4))
    if res.x is None: return dict(id=job["id"], X=[0]*nt, C=[0]*nt, status="none:"+res.message[:60], bound=None)
    x = np.rint(res.x).astype(int)
    return dict(id=job["id"], X=x[:nt].tolist(), C=x[nt:2*nt].tolist(), status="exact" if res.status == 0 else "limit", bound=float(-(res.mip_dual_bound if res.mip_dual_bound is not None else 0)))

def jobs_of(d, limit):
    jobs, meta = [], {}
    for line, fams in d["lineFamilies"].items():
        which = "on" if line == "cns" else "off"
        cs = [c for c in d["customers"] if c["line"] == line]
        for f in fams:
            U, back = {}, set()
            for k, s in d["shops"].items():
                o = s[which].get(line)
                if not o: continue
                u = sum(o.get(m, {}).get(f, 0) for m in MS)/5
                if u > 1e-9: U[k] = u
                elif u < -1e-9: back.add(k)
            parent = {}
            def find(x):
                while parent[x] != x: parent[x] = parent[parent[x]]; x = parent[x]
                return x
            held = {}
            for c in cs:
                if any(s["key"] in back for s in c["shops"]): continue  # a pharmacy in net return would pull this doctor below the range
                ks = sorted({s["key"] for s in c["shops"] if s["key"] in U})
                if not ks: continue
                held[c["id"]] = (c, ks)
                for k in ks: parent.setdefault(k, k)
                for k in ks[1:]:
                    a, b = find(ks[0]), find(k)
                    if a != b: parent[a] = b
            groups = defaultdict(lambda: defaultdict(list))
            for cid, (c, ks) in held.items(): groups[find(ks[0])][tuple(ks)].append(c)
            for root, types in groups.items():
                shops = sorted({k for t in types for k in t}); ix = {k:i for i,k in enumerate(shops)}
                tl = sorted(types)
                jid = f"{line}|{f}|{root}"
                jobs.append(dict(id=jid, U=[U[k] for k in shops], limit=limit, types=[([ix[k] for k in t], len(types[t]), sum(1 for c in types[t] if (c["potential"].get(f) or 0) > 0)) for t in tl]))
                meta[jid] = dict(line=line, f=f, shops=shops, U=[U[k] for k in shops], types=[[ [c["id"], c["potential"].get(f) or 0] for c in types[t]] for t in tl], typeShops=[list(t) for t in tl])
    return jobs, meta

if __name__ == "__main__":
    src, out, limit = sys.argv[1], sys.argv[2], float(sys.argv[3])
    d = json.load(open(src, encoding="utf8"))
    jobs, meta = jobs_of(d, limit)
    jobs.sort(key=lambda j: -len(j["types"])*sum(j["U"]))
    t0 = time.time()
    with Pool(4) as pool: res = pool.map(solve, jobs, chunksize=1)
    by = {r["id"]: r for r in res}
    for j in jobs: meta[j["id"]].update(X=by[j["id"]]["X"], C=by[j["id"]]["C"], status=by[j["id"]]["status"], bound=by[j["id"]]["bound"])
    json.dump(meta, open(out, "w", encoding="utf8"))
    st = defaultdict(int); tot = defaultdict(lambda: [0, 0])
    for m in meta.values():
        st[m["status"]] += 1; k = m["line"]+" "+m["f"]; tot[k][0] += sum(m["C"]); tot[k][1] += (m["bound"] or 0)/(1.01 if m["status"]!="exact" else 1)
    print("groups", len(jobs), dict(st), "seconds", round(time.time()-t0))
    for k, v in tot.items(): print(k, "in range", v[0], "ceiling about", round(v[1]))
    for m in meta.values():
        if m["status"] != "exact": print(m["status"], m["line"], m["f"], "shops", len(m["shops"]), "types", len(m["types"]), "U", [round(u,1) for u in m["U"]], "got", sum(m["C"]), "bound", m["bound"])
