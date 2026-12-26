# A SECOND, SEPARATE CALCULATION: the raw import rows, the links' codes and the saved potentials. None of Phoenix's own arithmetic is used.
import sys,json,re,gzip,base64,collections
S=sys.argv[1]
b=''.join(l.strip() for l in open(S+"/fresh/audit.b64",encoding="latin1") if re.fullmatch(r"[A-Za-z0-9+/]+=*",l.strip() or "!"))
D=json.loads(gzip.decompress(base64.b64decode(b))); json.dump(D,open(S+"/fresh/live.json","w"))
R=json.load(open(S+"/fresh/raw.json",encoding="utf-8")); M=["2026-07","2026-08","2026-09","2026-10","2026-11"]
LINE={"Royafloxacin":"anti infective","Saginko":"anti infective","Lacto Advanced":"pedia","Ivyronc":"pedia","Guamusin":"pedia"}
key=lambda c:re.sub(r"^0+(?=.)","",re.sub(r"\s+","",str(c or "")).lower())
sales=collections.defaultdict(float); wrongline=0
for r in R["rows"]:
    if (r["official_line"] or "").strip().lower()!=LINE.get(r["family"],"cns"): wrongline+=r["qty"] or 0; continue
    d=(r["distributor_code"] or "").strip().upper(); k=key(r["client_code"])
    if d=="QM" or not k: continue
    sales[(d,k,r["brick_id"] if d=="EP-PHS" else None,r["family"],r["invoice_period"])]+=float(r["qty"] or 0)
print("read",D["readAt"],"| boxes filed on another line:",wrongline)
links=D["audit"]["links"]; rx={c:{f:float(v) for f,v in p.items() if v and v>0} for c,p in D["audit"]["potentials"]}
P={}
def find(x):
    P.setdefault(x,x)
    while P[x]!=x: P[x]=P[P[x]]; x=P[x]
    return x
for c,k,ps in links:
    a=("p",k); find(a)
    for d,q,b in ps: P[find(("c",d,q,b))]=find(a)
codes=collections.defaultdict(set); folk=collections.defaultdict(set); shopsof=collections.defaultdict(set)
for c,k,ps in links:
    s=find(("p",k)); folk[s].add(c); shopsof[c].add(s)
    for d,q,b in ps: codes[s].add((d,q,b))
memo={}
def B(s,f,m):
    if (s,f,m) not in memo: memo[(s,f,m)]=sum(sales.get((d,q,b,f,m),0) for d,q,b in codes[s])
    return memo[(s,f,m)]
line={t["seatId"]:t["line"] for t in D["territories"]}
res=collections.Counter(); worst=[]; tot=collections.defaultdict(float); out={}
for c in D["customers"]:
    l=line.get(c["seatId"])
    if not l: continue
    for p in c["products"]:
        f=p["family"]; assert abs(rx[c["id"]][f]-p["rx"])<1e-9; ms=[]
        for m in c["closed"]:
            mine=sum(B(s,f,m)*p["rx"]/sum(rx.get(o,{}).get(f,0) for o in folk[s]) for s in shopsof[c["id"]]); theirs=p["months"].get(m,0); ms.append(mine)
            same=abs(mine-theirs)<1e-6; res[(l,"same" if same else "differs")]+=1; tot[(l,"mine")]+=mine; tot[(l,"phoenix")]+=theirs
            if not same: worst.append((abs(mine-theirs),l,c["name"],f,m,round(mine,3),round(theirs,3)))
        out[c["id"]+"|"+f]=dict(line=l,said=p["rx"],months=ms,judged=any(codes[s] for s in shopsof[c["id"]]))
for k,v in sorted(res.items()): print(k,v)
for k,v in sorted(tot.items()): print(k,round(v,2))
for w in sorted(worst,reverse=True)[:12]: print(w)
print("differing cells",len(worst),"shops with a code",len(codes),"shared",sum(len(folk[s])>1 for s in codes),"links",len(links))
for l in ("anti_infective","cns","pedia"):
    j=[v for v in out.values() if v["line"]==l and v["judged"]]; n=len(j)
    A=lambda g:100*sum(min(1,max(0,g(v["months"]))/v["said"]) for v in j)/n
    print(l,n,"accuracy last %.3f avg %.3f"%(A(lambda m:m[-1]),A(lambda m:sum(m)/5)),"reached",sum(max(0,sum(v["months"])/5)>=v["said"] for v in j))
json.dump(out,open(S+"/fresh/second.json","w"))
