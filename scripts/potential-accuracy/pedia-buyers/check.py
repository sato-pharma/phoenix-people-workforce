import json, openpyxl, random, re
from collections import defaultdict, Counter
from state import build
d, out, seat, cust = build("live.json"); wb = openpyxl.load_workbook("draft.xlsx", read_only=True, data_only=True)
t = defaultdict(float)
for r in d["rows"]: t[(r["a"], r["f"])] += r["u"]
print("area totals", {k: t[k] for k in sorted(t) if k[0] in ("CA4", "D15", "GZ4", "UE5")})
A = [r for r in wb["All buyers"].iter_rows(min_row=5, values_only=True) if r[0]]; L = [r for r in wb["Link now"].iter_rows(min_row=6, values_only=True) if r[0]]; S = [r for r in wb["By rep"].iter_rows(min_row=6, values_only=True) if r[0]]
print("rows", len(A), len(L), len(S), "| total", S[-1]); by = Counter(r[0] for r in A)
print("by rep agrees", all(by[r[0]] == r[3] for r in S[:-1]), "| linked", all(sum(a[0] == r[0] and a[1] == "Already linked" for a in A) == (r[5] or 0) for r in S[:-1]), "| link now", all(sum(a[0] == r[0] and a[1] == "Link it now" for a in A) == (r[6] or 0) for r in S[:-1]))
print("every buyer has a positive box", all(any((a[i] or 0) > 0 for i in (6, 7, 8)) for a in A)); per = Counter((r[0], r[1]) for r in L)
print("a customer gets more than the free places", sum(1 for r in L if per[(r[0], r[1])] > r[3] and r[3] < 2)); print("farther than 1,500 m", sum((r[5] or 0) > 1500 for r in L), "| max", max(r[5] or 0 for r in L))
# reps' area boxes: all rows = listed + wholesalers and bulk + pharmacies netting nothing
reps = {s["seatId"] for s in d["seats"] if s["rep"]}; allv = sum(r["u"] for r in d["rows"] if d["areaSeat"].get(r["a"]) in reps and r["f"] == "Ivyronc"); lst = sum(x["net"].get("Ivyronc", 0) for x in out if x["seat"] in reps); print("Ivyronc in the reps' areas", allv, "listed", lst)
st = Counter(); 
for a in A: st[re.sub(r"[\d.]+ km.*", "", re.sub(r"like .*?,", "like X,", a[1]))] += 1
print(st)
ids = random.Random(7).sample(sorted({q["customer"] for x in out if x["seat"] in reps for q in x["can"]}), 12)
json.dump([dict(id=i, seat=cust[i]["seat"], clinics=cust[i]["clinics"], keys=sorted({q["key"] for x in out for q in x["can"] if q["customer"] == i})) for i in ids], open("sample.json", "w"))
