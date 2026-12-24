# The groups that hit the time limit: a guided random search, then the better of the two answers is kept.
import json, math, random, sys, time
from multiprocessing import Pool
LO, HI, CAP = 0.6, 0.66, 200
def score(m, X):
    T = [0.0]*len(m["U"])
    for x, ks in zip(X, m["ix"]):
        for k in ks: T[k] += x
    good = 0; bad = 0.0
    for x, ks, n in zip(X, m["ix"], m["n"]):
        if x <= 0: continue
        a = sum(m["U"][k]/T[k] for k in ks)
        if a < LO-1e-9: bad += (LO-a)*4+0.05
        elif a > HI+1e-9: bad += min(a-HI, 3)+0.05
        else: good += min(n, x)
        if x > CAP*n: bad += 1
    return good, bad
def run(arg):
    m, seed, secs = arg; rnd = random.Random(seed); nt = len(m["n"]); end = time.time()+secs; best = (sum(m["C"]), list(m["X"]))
    Umax = [sum(m["U"][k] for k in ks) for ks in m["ix"]]
    while time.time() < end:
        X = list(m["X"]) if rnd.random() < .5 else [0]*nt
        g, b = score(m, X); cur = g-6*b; t = 4.0
        for step in range(30000):
            Y = list(X); i = rnd.randrange(nt); r = rnd.random()
            if r < .25: Y[i] = 0
            elif r < .5: Y[i] = rnd.randint(1, max(1, min(CAP*m["n"][i], int(Umax[i]/LO)+1)))
            elif r < .8: Y[i] = max(0, Y[i]+rnd.choice([-3,-2,-1,1,2,3]))
            else:
                j = rnd.randrange(nt); d = rnd.randint(1, 5); d = min(d, Y[i]); Y[i] -= d; Y[j] += d
            g, b = score(m, Y); s = g-6*b
            if s >= cur or rnd.random() < math.exp((s-cur)/t): X, cur = Y, s
            if b == 0 and g > best[0]: best = (g, list(Y))
            t = max(.15, t*.9998)
            if step % 2000 == 0 and time.time() > end: break
    return best
if __name__ == "__main__":
    f = sys.argv[1]; secs = float(sys.argv[2]); g = json.load(open(f, encoding="utf8")); todo = [k for k, m in g.items() if m["status"] != "exact"]
    args = []
    for k in todo:
        m = g[k]; ix = [[m["shops"].index(s) for s in ts] for ts in m["typeShops"]]
        for seed in range(4): args.append((dict(U=m["U"], ix=ix, n=[len(t) for t in m["types"]], X=m["X"], C=m["C"]), seed, secs))
    with Pool(4) as p: res = p.map(run, args, chunksize=1)
    for i, k in enumerate(todo):
        b = max(res[i*4:i*4+4], key=lambda r: r[0]); m = g[k]; was = sum(m["C"])
        if b[0] > was: m["X"] = b[1]; m["C"] = [min(len(t), x) for t, x in zip(m["types"], b[1])]
        print(k[:32], "was", was, "now", sum(m["C"]), "ceiling", round((m["bound"] or 0)/1.01, 1))
    json.dump(g, open(f.replace(".json", "2.json"), "w", encoding="utf8")); print("figures", sum(sum(m["C"]) for m in g.values()))
