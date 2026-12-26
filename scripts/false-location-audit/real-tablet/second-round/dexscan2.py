# Finds, in an app's code, every method that writes the number 100 beside a random draw (or a -1 to 1 range). Read-only, a few seconds an app.
import sys,zipfile,struct,re,bisect,io,contextlib
here=sys.argv[1]; src=open(here+'/dexmath.py').read().split("z=zipfile.ZipFile")[0]
g={'__name__':'x'}; keep=sys.argv; sys.argv=['x','x','5000']; exec(compile(src,'dexmath','exec'),g); sys.argv=keep
uleb=g['uleb']
PAT=re.compile(rb'(?s)\x19.\x59\x40|\x15.\xc8\x42|\x13.[\x62-\x65]\x00|\x16.[\x62-\x65]\x00|\x18.\x00\x00\x00\x00\x00.\x58\x40|\x18.\x00\x00\x00\x00\x00.\x59\x40|\x15.[\xc4-\xcb]\x42')
RND=re.compile(r'(?i)random|nextDouble|nextFloat|nextInt|nextGaussian')
def methods(b):
    h=struct.unpack_from('<20I',b,32); ss,so,ts,to,ps,po,fs,fo,ms,mo,cs,co=h[6:18]
    def st(i):
        o=struct.unpack_from('<I',b,so+4*i)[0]; _,p=uleb(b,o); e=b.index(b'\0',p); return b[p:e].decode('utf8','replace')
    T=[st(struct.unpack_from('<I',b,to+4*i)[0]) for i in range(ts)]
    M=[struct.unpack_from('<HHI',b,mo+8*i) for i in range(ms)]
    out=[]
    for i in range(cs):
        d=struct.unpack_from('<8I',b,co+32*i)
        if not d[6]: continue
        p=d[6]; n=[]
        for _ in range(4): v,p=uleb(b,p); n.append(v)
        for _ in range(n[0]+n[1]): _,p=uleb(b,p); _,p=uleb(b,p)
        for k in (n[2],n[3]):
            m=0
            for _ in range(k):
                v,p=uleb(b,p); m+=v; _,p=uleb(b,p); off,p=uleb(b,p)
                if off: out.append((off,d[0],m))
    return out,T,M,st
for a in sys.argv[2:]:
    z=zipfile.ZipFile(f'{here}/new/{a}/base.apk'); found=[]
    for n in sorted(z.namelist()):
        if not re.fullmatch(r'classes\d*\.dex',n): continue
        b=z.read(n)
        try:
            ml,T,M,st=methods(b); ml.sort(); offs=[x[0] for x in ml]; hit=set()
            for m in PAT.finditer(b):
                if m.start()%2: continue
                k=bisect.bisect_right(offs,m.start())-1
                if k<0: continue
                size=struct.unpack_from('<I',b,offs[k]+12)[0]
                if offs[k]+16<=m.start()<offs[k]+16+2*size and size<4000: hit.add(k)
            for k in hit:
                off,c,m=ml[k]; size=struct.unpack_from('<I',b,off+12)[0]; W=struct.unpack_from('<%dH'%size,b,off+16)
                names=set(); q=0
                while q<size:
                    w=W[q]; o=w&255; x=w>>8
                    if o==0 and x in(1,2,3) and w:
                        q+= W[q+1]*2+4 if x==1 else W[q+1]*4+2 if x==2 else (W[q+1]*(W[q+2]|W[q+3]<<16)+1)//2+4; continue
                    if 0x6e<=o<=0x78 and o!=0x73 and q+1<size and W[q+1]<len(M): names.add(st(M[W[q+1]][2]))
                    q+=g['L'][o]
                neg=re.search(rb'(?s)\x19.\xf0\xbf',b[off+16:off+16+2*size]) is not None
                loc=any(x in('setAltitude','setAccuracy','setBearing','setLatitude') for x in names)
                if any(RND.search(x) for x in names) or loc: found.append((T[c],st(M[m][2]),'random' if any(RND.search(x) for x in names) else '','-1' if neg else '','LOC' if loc else ''))
        except Exception as e: print('!!',a,n,type(e).__name__,e)
    print('==',a,len(found))
    for f in sorted(set(found),key=lambda f:(f[4]=='',f[2]=='',f[3]==''))[:40]: print('  ',*f)
