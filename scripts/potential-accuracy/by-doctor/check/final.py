import sys,json,re,gzip,base64,collections
S=sys.argv[1]; D=json.load(open(S+"/fresh/live.json")); R=json.load(open(S+"/fresh/raw.json",encoding="utf-8")); M=["2026-07","2026-08","2026-09","2026-10","2026-11"]
b=''.join(l.strip() for l in open(S+"/fresh/office.b64",encoding="latin1") if re.fullmatch(r"[A-Za-z0-9+/]+=*",l.strip() or "!")); O=json.loads(gzip.decompress(base64.b64decode(b)))
CNS={"Tebofortin","Conviban","Rispadex","Dolabactin","Dopaminict"}
key=lambda c:re.sub(r"^0+(?=.)","",re.sub(r"\s+","",str(c or "")).lower())
cells={}; 
for m,l in O.items():
    for k,v in l: cells[k]=v
print("sample",next(iter(cells.items())))
rawO=collections.defaultdict(float); rawN=collections.defaultdict(float); fam={}
for r in R["rows"]:
    fam[r["product_code"]]=r["family"]
    if r["family"] in CNS: (rawO if r["distributor_code"]=="Office" else rawN)[(r["product_code"],r["invoice_period"])]+=float(r["qty"] or 0)
cO=collections.defaultdict(float); cN=collections.defaultdict(float); areas=collections.defaultdict(set)
for k,v in cells.items():
    m,a,p=k.split("|"); cO[(p,m)]+=v["officeUnits"]; cN[(p,m)]+=v["baseUnits"]; areas[m].add(a)
ks=[k for k in rawO if k[0] in fam]; print("Office boxes, closing vs files:",round(sum(cO[k] for k in ks)),round(sum(rawO.values())),"| widest gap in a pack-month",max(abs(cO[k]-rawO[k]) for k in ks))
print("other boxes, closing vs files:",round(sum(cN[k] for k in rawN)),round(sum(rawN.values())),"| widest gap",round(max(abs(cN[k]-rawN[k]) for k in rawN),2))
print("areas by month",{m:len(a) for m,a in areas.items()},[a for a in areas["2026-11"] if a.startswith("UE")])
# my own sales per code with the Office share added row by row
sales=collections.defaultdict(float); grp=collections.defaultdict(float); LINE={"Royafloxacin":"ai","Saginko":"ai","Lacto Advanced":"p","Ivyronc":"p","Guamusin":"p"}
for r in R["rows"]:
    d=(r["distributor_code"] or "").strip().upper(); k=key(r["client_code"])
    if d in("QM","OFFICE") or not k: continue
    grp[(r["invoice_period"],d,k,r["area_code"],r["brick_id"],r["product_code"])]+=float(r["qty"] or 0)
nof=0
for (m,d,k,a,br,p),q in grp.items():
    f=fam[p]; u=q
    if f in CNS and d!="DIRECTREQ" and q>0:
        c=cells.get(f"{m}|{a}|{p}")
        if c is None and a in("UE7","UE8"): c=cells.get(f"{m}|UE7|{p}") or cells.get(f"{m}|UE8|{p}")
        if c is None: nof+=1
        elif c["baseUnits"]>0 and c["officeUnits"]>0: u=q+c["officeUnits"]*min(1,q/c["baseUnits"])
    sales[(d,k,br if d=="EP-PHS" else None,f,m)]+=u
print("rows with no Office cell",nof)
P={}
def find(x):
    P.setdefault(x,x)
    while P[x]!=x: P[x]=P[P[x]]; x=P[x]
    return x
L=D["audit"]["links"]; rx={c:{f:float(v) for f,v in p.items() if v and v>0} for c,p in D["audit"]["potentials"]}
for c,k,ps in L:
    find(("p",k))
    for d,q,br in ps: P[find(("c",d,q,br))]=find(("p",k))
codes=collections.defaultdict(set); folk=collections.defaultdict(set); shops=collections.defaultdict(set)
for c,k,ps in L:
    s=find(("p",k)); folk[s].add(c); shops[c].add(s)
    for x in ps: codes[s].add(tuple(x))
memo={}
def B(s,f,m):
    if (s,f,m) not in memo: memo[(s,f,m)]=sum(sales.get((d,q,br,f,m),0) for d,q,br in codes[s])
    return memo[(s,f,m)]
T={t["seatId"]:t for t in D["territories"]}; rows=[]; diff=0; n=0
for c in D["customers"]:
    t=T.get(c["seatId"])
    if not t: continue
    th={p["family"]:p["months"] for p in (c["office"] if t["line"]=="cns" else c["products"])}
    for f,said in rx[c["id"]].items():
        ms=[sum(B(s,f,m)*said/sum(rx.get(o,{}).get(f,0) for o in folk[s]) for s in shops[c["id"]]) for m in M]
        for m,v in zip(M,ms): n+=1; diff+=abs(v-th[f].get(m,0))>1e-4
        if any(codes[s] for s in shops[c["id"]]):
            none=sum(B(s,f,m) for s in shops[c["id"]] for m in M)<=0
            rows.append((t["line"],t["repName"],t["areaName"],t["teamName"],f,said,max(0,ms[-1]),max(0,sum(ms)/5),none))
print("MONTHLY FIGURES, mine against Phoenix, Office share included:",n,"different:",diff)
shown=json.load(open(S+"/fresh/shape-shown.json",encoding="utf-8")); LAB={"Saginkgo":"Saginko","Dopaminect":"Dopaminict"}
A=lambda l,i:100*sum(min(1,r[i]/r[5]) for r in l)/len(l)
def p(v): return ("0" if v==0 else "<0.1" if v<.05 else f"{v+1e-12:.1f}")+"%"
bad=0; seen=0
def chk(what,a,b):
    global bad,seen; seen+=1
    if a!=b: bad+=1; print("  DIFFERENT",what,"picture",a,"mine",b)
norm=lambda s:re.sub(r"\W+","",s.lower())
for l,s in shown.items():
    x=[r for r in rows if r[0]==l]; chk(l+" last",s["last"],p(A(x,6))); chk(l+" avg",s["avg"],p(A(x,7)))
    re_=sum(r[7]>=r[5] for r in x); no=sum(r[8] for r in x); chk(l+" key",[k.replace(",","") for k in s["key"]],[str(re_),str(len(x)-re_-no),str(no)])
    for name,inp,rea,a,b_ in s["products"]:
        y=[r for r in x if r[4]==LAB.get(name,name)]; chk(l+" "+name,[inp.replace(",",""),rea,a,b_],[str(len(y)),str(sum(r[7]>=r[5] for r in y)),p(A(y,6)),p(A(y,7))])
    reps=collections.defaultdict(list); teams=collections.defaultdict(list)
    for r in x: reps[r[1]].append(r); teams[r[3]].append(r)
    got=sorted([[str(len({r[1] for r in y})),f"{len(y)}",p(A(y,6)),p(A(y,7))] for y in teams.values()]); chk(l+" managers",sorted([[a,b_.replace(",",""),c,d] for _,a,b_,c,d in s["teams"]]),got)
    rank=sorted(reps,key=lambda k:-A(reps[k],7)); 
    for (name,a,b_),me in zip(s["reps"],rank[:5]+rank[-5:][::-1]):
        y=reps[me]; chk(l+" rep "+name,[a,b_],[p(A(y,6)),p(A(y,7))])
        if norm(name)!=norm(me): print("  name on the picture",name,"| on the board",me)
print("printed groups checked",seen,"different",bad)
qm=collections.defaultdict(float)
for r in R["rows"]:
    if r["distributor_code"]=="QM": qm[r["family"]]+=float(r["qty"] or 0)/5
print("El Qema a month",{k:round(v) for k,v in qm.items()})
