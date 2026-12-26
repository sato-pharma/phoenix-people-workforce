# Reads an app's code (dex) and prints every place that fills in an Android Location, with the constants near it. Read-only.
import sys,zipfile,struct,re
SET={'setAccuracy','setAltitude','setSpeed','setBearing','setLatitude','setLongitude','setVerticalAccuracyMeters','setSpeedAccuracyMetersPerSecond','setBearingAccuracyDegrees','setTestProviderLocation','setExtras','addTestProvider'}
L=[1]*256
for r,n in (((0x02,0x02),2),((0x03,0x03),3),((0x05,0x05),2),((0x06,0x06),3),((0x08,0x08),2),((0x09,0x09),3),((0x13,0x13),2),((0x14,0x14),3),((0x15,0x15),2),((0x16,0x16),2),((0x17,0x17),3),((0x18,0x18),5),((0x19,0x1a),2),((0x1b,0x1b),3),((0x1c,0x1c),2),((0x1f,0x20),2),((0x22,0x23),2),((0x24,0x26),3),((0x29,0x29),2),((0x2a,0x2c),3),((0x2d,0x3d),2),((0x44,0x72),2),((0x6e,0x72),3),((0x74,0x78),3),((0x90,0xaf),2),((0xd0,0xe2),2),((0xfa,0xfb),4),((0xfc,0xfd),3),((0xfe,0xff),2)):
    for o in range(r[0],r[1]+1): L[o]=n
def MN(o):
    n=['add','sub','mul','div','rem']; k=(o-0xa6) if o<0xb0 else (o-0xc6); return ('f' if k<5 else 'd')+n[k%5]
def uleb(b,p):
    r=s=0
    while 1:
        c=b[p];p+=1;r|=(c&127)<<s;s+=7
        if c<128: return r,p
def dex(b):
    h=struct.unpack_from('<20I',b,32); ss,so,ts,to,ps,po,fs,fo,ms,mo,cs,co=h[6:18]
    def st(i):
        o=struct.unpack_from('<I',b,so+4*i)[0]; _,p=uleb(b,o); e=b.index(b'\0',p); return b[p:e].decode('utf8','replace')
    T=[st(struct.unpack_from('<I',b,to+4*i)[0]) for i in range(ts)]
    M=[]
    for i in range(ms):
        c,p,n=struct.unpack_from('<HHI',b,mo+8*i); M.append((T[c],n))
    want={i for i,(c,n) in enumerate(M) if c in('Landroid/location/Location;','Landroid/location/LocationManager;','Lcom/google/android/gms/location/FusedLocationProviderClient;') and (st(n) in SET or st(n)=='setMockLocation')}
    ALL=len(sys.argv)>3
    F=[]
    for i in range(fs):
        c,t,n=struct.unpack_from('<HHI',b,fo+8*i); F.append((c,t,n))
    fl=lambda x: struct.unpack('<f',struct.pack('<I',x&0xffffffff))[0]
    db=lambda x: struct.unpack('<d',struct.pack('<Q',x&0xffffffffffffffff))[0]
    for i in range(cs):
        d=struct.unpack_from('<8I',b,co+32*i); 
        if not d[6]: continue
        p=d[6]; n=[]
        for _ in range(4): v,p=uleb(b,p); n.append(v)
        for _ in range(n[0]+n[1]): _,p=uleb(b,p); _,p=uleb(b,p)
        for k in (n[2],n[3]):
            m=0
            for _ in range(k):
                v,p=uleb(b,p); m+=v; _,p=uleb(b,p); off,p=uleb(b,p)
                if not off: continue
                size=struct.unpack_from('<I',b,off+12)[0]; W=struct.unpack_from('<%dH'%size,b,off+16); q=0; out=[]; hit=False
                while q<size:
                    w=W[q]; o=w&255; a=w>>8
                    if o==0 and a in(1,2,3) and w:
                        q+= W[q+1]*2+4 if a==1 else W[q+1]*4+2 if a==2 else (W[q+1]*(W[q+2]|W[q+3]<<16)+1)//2+4; continue
                    n_=L[o]
                    if o==0x12: v=a>>4; v=v-16 if v>7 else v; out.append(f'v{a&15}={v}')
                    elif o==0x13: v=struct.unpack('<h',struct.pack('<H',W[q+1]))[0]; out.append(f'v{a}={v}')
                    elif o==0x14: v=W[q+1]|W[q+2]<<16; out.append(f'v{a}={fl(v):.9g}f/{v}')
                    elif o==0x15: out.append(f'v{a}={fl(W[q+1]<<16):.9g}f')
                    elif o==0x16: out.append(f'v{a}={struct.unpack("<h",struct.pack("<H",W[q+1]))[0]}L')
                    elif o==0x18: v=W[q+1]|W[q+2]<<16|W[q+3]<<32|W[q+4]<<48; out.append(f'v{a}={db(v):.12g}d')
                    elif o==0x1a: out.append(f"v{a}='{st(W[q+1])}'")
                    elif o==0x19: out.append(f'v{a}={db(W[q+1]<<48):.12g}d')
                    elif 0x6e<=o<=0x78 and o!=0x73:
                        r=W[q+1]
                        if r in want: hit=True
                        c,nn=M[r]; g=W[q+2]
                        regs=[f'v{(g>>(4*z))&15}' for z in range(min(4,a>>4))] if o<0x73 else [f'v{g}..']
                        out.append(f"{'>>' if r in want else 'call'} {c.split('/')[-1].strip(';')}.{st(nn)}({','.join(regs)})")
                    elif 0x52<=o<=0x6d:
                        r=W[q+1]; r= r if o<0x60 else W[q+1]; f=F[r]; 
                        out.append(f"{'get' if (o<0x59 or 0x60<=o<0x67) else 'put'} v{a&15 if o<0x60 else a} {T[f[0]].split('/')[-1].strip(';')}.{st(f[2])}")
                    elif 0xa6<=o<=0xaf or 0xc6<=o<=0xcf or 0xab<=o<=0xaf: out.append(MN(o)+(f' v{a}=v{W[q+1]&255},v{W[q+1]>>8}' if o<0xb0 else f' v{a&15}=v{a&15},v{a>>4}'))
                    q+=n_
                if (hit and not ALL) or (ALL and re.search(sys.argv[3], T[d[0]]+'.'+st(M[m][1]))): print(f'## {T[d[0]]}.{st(M[m][1])}'); print('   '+' | '.join(out)[:int(sys.argv[2]) if len(sys.argv)>2 else 1500])
z=zipfile.ZipFile(sys.argv[1])
for n in sorted(z.namelist()):
    if re.fullmatch(r'classes\d*\.dex',n):
        try: dex(z.read(n))
        except Exception as e: print('!!',n,type(e).__name__,e)
