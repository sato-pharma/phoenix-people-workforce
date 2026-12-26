import sys,struct,hashlib,subprocess,zipfile
for f in sys.argv[1:]:
    b=open(f,'rb').read(); e=b.rfind(b'PK\x05\x06'); cd=struct.unpack('<I',b[e+16:e+20])[0]
    print('==',f)
    if b[cd-16:cd]==b'APK Sig Block 42':
        n=struct.unpack('<Q',b[cd-24:cd-16])[0]; p=cd-n; seen=set()
        while p<cd-24:
            l,i=struct.unpack('<QI',b[p:p+12]); v=b[p+12:p+8+l]; p+=8+l
            if i in(0x7109871a,0xf05368c0):
                def lp(x): n=struct.unpack('<I',x[:4])[0]; return x[4:4+n],x[4+n:]
                s,_=lp(v); one,_=lp(s); sd,_=lp(one); dg,r=lp(sd); ce,_=lp(r); c,_=lp(ce)
                h=hashlib.sha256(c).hexdigest(); print('v2' if i==0x7109871a else 'v3',h)
                if h not in seen: seen.add(h); print(subprocess.run(['openssl','x509','-inform','DER','-noout','-subject','-issuer','-dates'],input=c,capture_output=True).stdout.decode())
    z=zipfile.ZipFile(f)
    m=[n for n in z.namelist() if n.startswith('META-INF/') and n.rsplit('.')[-1] in('RSA','DSA','EC','SF')]; print('v1 files',m)
    print('stamp','stamp-cert-sha256' in z.namelist(), 'dex',[n for n in z.namelist() if n.endswith('.dex')], 'odd',[n for n in z.namelist() if any(k in n.lower() for k in('mod','happy','lsp','patch','origin'))][:12])
