# certificate fingerprints out of an APK's own v2/v3 signing block, and the old META-INF one
import sys,struct,hashlib,zipfile
b=open(sys.argv[1],'rb').read(); e=b.rfind(b'PK\x05\x06'); cd=struct.unpack('<I',b[e+16:e+20])[0]
out=set()
def lp(x,o): n=struct.unpack('<I',x[o:o+4])[0]; return x[o+4:o+4+n],o+4+n
if b[cd-16:cd]==b'APK Sig Block 42':
    size=struct.unpack('<Q',b[cd-24:cd-16])[0]; o=cd-size; end=cd-24
    while o<end:
        n=struct.unpack('<Q',b[o:o+8])[0]; i=struct.unpack('<I',b[o+8:o+12])[0]; v=b[o+12:o+8+n]; o+=8+n
        if i in (0x7109871a,0xf05368c0,0x1b93ad61):
            s,_=lp(v,0); q=0
            while q<len(s):
                signer,q=lp(s,q); sd,_=lp(signer,0); _,z=lp(sd,0); certs,_=lp(sd,z); c,_=lp(certs,0); out.add(({0x7109871a:'v2',0xf05368c0:'v3',0x1b93ad61:'v3.1'}[i],hashlib.sha1(c).hexdigest(),hashlib.md5(c).hexdigest()))
z=zipfile.ZipFile(sys.argv[1]); print(sorted(out), 'old-style:',[n for n in z.namelist() if n.startswith('META-INF/') and n.split('.')[-1] in('RSA','DSA','EC')], 'native:',sorted({n.split('/')[1] for n in z.namelist() if n.startswith('lib/')}))
