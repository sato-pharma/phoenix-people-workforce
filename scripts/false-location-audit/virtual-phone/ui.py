import re,os,sys,subprocess
L=os.path.expanduser('~/phoenix/fake-gps-lab/'); s=open(L+'u.xml',encoding='utf8',errors='ignore').read(); N=[]
for m in re.finditer(r'<node [^>]*>',s):
    n=m.group(0); g=lambda k:(re.search(' '+k+r'="([^"]*)"',n) or [0,''])[1]
    N.append((g('bounds'),g('class').split('.')[-1],g('resource-id').split('/')[-1],g('text') or g('content-desc'),g('checked'),g('clickable'),g('package')))
if sys.argv[1]=='list':
    for b,c,r,t,k,cl,p in N:
        if t or c=='EditText' or (cl=='true' and r): print(b,c,r,'|',t[:110],'[x]' if k=='true' else '')
else:
    w,k=sys.argv[2],int(sys.argv[3]); h=[n for n in N if w in (n[2],n[3])] or [n for n in N if w.lower() in n[3].lower()]
    if len(h)<=k: print('NOT FOUND',w); sys.exit(1)
    a=list(map(int,re.findall(r'\d+',h[k][0]))); x,y=(a[0]+a[2])//2,(a[1]+a[3])//2
    subprocess.run([L+'sdk/platform-tools/adb','-s','emulator-5580','shell','input','tap',str(x),str(y)],stdin=subprocess.DEVNULL); print('tapped',w,x,y)
