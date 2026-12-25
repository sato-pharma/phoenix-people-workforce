import json,base64,sys,struct
sys.stdout.reconfigure(encoding="utf-8")
j=json.load(open(sys.argv[1],encoding="utf-8-sig"))
print("when",j["when"],"| how",j["how"],"| note",j["note"] or "-")
g=lambda k: base64.b64decode(j[k]) if j.get(k) else b""
i=g("identify")
if i:
    s=lambda a,b: b"".join(i[k+1:k+2]+i[k:k+1] for k in range(a*2,b*2,2)).decode("ascii","replace").strip()
    w=lambda n: struct.unpack_from("<H",i,n*2)[0]
    print("model",s(27,47),"| firmware",s(23,27),"| spin",w(217),"| SMART supported",bool(w(82)&1),"on",bool(w(85)&1))
N={1:"read error rate",3:"spin-up time",4:"starts/stops",5:"MOVED BAD SPOTS",7:"seek errors",9:"hours on",10:"spin retries",12:"power cycles",183:"link downshifts",184:"end-to-end errors",187:"reported unreadable",188:"command timeouts",190:"temperature",191:"shocks",192:"sudden power-offs",193:"head parks",194:"temperature",195:"corrected reads",196:"move events",197:"WAITING BAD SPOTS",198:"UNREADABLE SPOTS",199:"cable errors",240:"head hours",241:"written",242:"read"}
d=g("smart"); t=g("limits")
if d:
    print("checksum good",sum(d)%256==0)
    lim={t[2+12*k]:t[3+12*k] for k in range(30)} if t else {}
    for k in range(30):
        p=2+12*k; a=d[p]
        if a:
            raw=int.from_bytes(d[p+5:p+11],"little"); l=lim.get(a,0)
            print(f"  {a:3} {N.get(a,'?'):20} now {d[p+3]:3} worst {d[p+4]:3} limit {l:3} raw {raw} (low {raw&0xffffffff})",'<<< FAILED' if l and d[p+3]<=l else '')
e=g("errors")
if e: print("errors the drive logged",struct.unpack_from("<H",e,452)[0])
