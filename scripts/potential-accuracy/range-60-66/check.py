import openpyxl, json, sys
from collections import defaultdict
S=sys.argv[1]; wb=openpyxl.load_workbook(S+"/copy.xlsx",read_only=True,data_only=True); live=json.load(open(S+"/live.json",encoding="utf8"))
seat={t["seatId"]:t for t in live["territories"]}
j=json.load(open(S+"/draft.xlsx.json",encoding="utf8"))["rows"]
MS=live["months"][:5]; tot=0; bad=0
for code,label in (("cns","CNS"),("pedia","Pedia"),("anti_infective","Anti Infective")):
    rows=[r for r in wb[label].iter_rows(min_row=6,values_only=True) if r[0]]
    hdr=[c for c in next(wb[label].iter_rows(min_row=5,max_row=5,values_only=True))]
    mine=[r for r in j if r["line"]==code]; assert len(rows)==len(mine),(len(rows),len(mine))
    # by shop key, from the figures written in the sheet (same order as the rows file)
    put=defaultdict(int); cust={c["id"]:c for c in live["customers"]}
    for x,r in zip(rows,mine):
        assert (x[0],x[3],x[6])==(r["rep"],r["f"],r["put"]),(x,r)
        for k in {s["key"] for s in cust[r["id"]]["shops"]}: put[(r["f"],k)]+=x[6]
    lo,hi=9,0
    for x,r in zip(rows,mine):
        a=0
        for k in {s["key"] for s in cust[r["id"]]["shops"]}:
            o=(live["shops"][k]["on" if code=="cns" else "off"].get(code) or {}); u=sum(o.get(m,{}).get(r["f"],0) for m in MS)/5
            if abs(u)>1e-9: a+=u/put[(r["f"],k)]
        lo,hi=min(lo,a),max(hi,a); tot+=1; bad+= not(.6-1e-6<=a<=.66+1e-6) or abs(a-x[7])>1e-6
    dup=len(rows)-len({(r["id"],r["f"]) for r in mine})
    print(label,"rows",len(rows),"min",round(lo,4),"max",round(hi,4),"twice",dup,"header",hdr[4:8])
c=[r for r in wb["Cannot reach it"].iter_rows(min_row=5,values_only=True) if r[0]]
print("figures",tot,"wrong",bad,"| cannot reach rows",len(c)); w=defaultdict(int)
for r in c: w[(r[0],r[7])]+=1
for k,v in sorted(w.items()): print(" ",k[0],"|",k[1],"|",v)
br=[r for r in wb["By rep"].iter_rows(min_row=5,values_only=True) if r[0]]; print("reps",len(br)-1,"last row",br[-1])
