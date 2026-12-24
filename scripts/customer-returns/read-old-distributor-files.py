import sys,re,zipfile,html,time
sys.stdout.reconfigure(encoding="utf-8")
def rows(p):
    if open(p,"rb").read(2)!=b"PK":
        import xlrd
        for ws in xlrd.open_workbook(p).sheets():
            for i in range(ws.nrows): yield [str(int(c)) if isinstance(c,float) and c==int(c) else str(c) for c in ws.row_values(i)]
        return
    z=zipfile.ZipFile(p); N=z.namelist()
    ss=[html.unescape("".join(re.findall(r"<t[^>]*>([^<]*)</t>",x))) for x in re.findall(r"<si>(.*?)</si>",z.read("xl/sharedStrings.xml").decode("utf8"),re.S)] if "xl/sharedStrings.xml" in N else []
    for n in N:
        if re.match(r"xl/worksheets/[^/]+\.xml$",n):
            for m in re.finditer(r"<row\b[^>]*>(.*?)</row>",z.read(n).decode("utf8"),re.S):
                out=[]
                for a,b in re.findall(r"<c\b([^>]*?)(?:/>|>(.*?)</c>)",m.group(1),re.S):
                    v=re.search(r"<v>([^<]*)</v>",b or ""); v=v.group(1) if v else html.unescape("".join(re.findall(r"<t[^>]*>([^<]*)</t>",b or "")))
                    out.append(ss[int(v)] if 't="s"' in a and v else v)
                yield out
for p in sys.argv[1:]:
    t0=time.time(); n=te=0; hit=[]
    for s in rows(p):
        n+=1; s=[x.strip() for x in s]; t="|".join(s)
        tb="TEBOF" in t.upper(); te+=tb
        if "402837" in s or (tb and any(x in ("1300","1365","-1300","-1365") for x in s)): hit.append(t[:230])
    print(f"== {p[-26:]} rows={n} tebofortin={te} hits={len(hit)} {time.time()-t0:.1f}s"); [print("  ",h) for h in hit]; sys.stdout.flush()
