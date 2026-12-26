import re,sys,subprocess,html
s=open('u.xml',encoding='utf8',errors='ignore').read(); N=[]
for m in re.finditer(r'<node [^>]*>',s):
    n=m.group(0); g=lambda k:html.unescape((re.search(' '+k+r'="([^"]*)"',n) or [0,''])[1])
    N.append((g('bounds'),g('class').split('.')[-1],g('resource-id').split('/')[-1],g('text') or g('content-desc'),g('checked'),g('clickable'),g('enabled')))
if sys.argv[1]=='list':
    for b,c,r,t,k,cl,e in N:
        if t or c=='EditText' or (cl=='true' and r): print(b,c,r,'|',t[:int(sys.argv[2]) if len(sys.argv)>2 else 100].replace('\n',' '),'[x]' if k=='true' else '')
else:
    dev,w=sys.argv[2],sys.argv[3]; k=int(sys.argv[4]) if len(sys.argv)>4 else 0
    h=[n for n in N if w in (n[2],n[3])] or [n for n in N if w.lower() in n[3].lower()]
    if len(h)<=k: print('NOT FOUND',w); sys.exit(1)
    a=list(map(int,re.findall(r'\d+',h[k][0]))); x,y=(a[0]+a[2])//2,(a[1]+a[3])//2
    subprocess.run(['adb','-s',dev,'shell','input','tap',str(x),str(y)],stdin=subprocess.DEVNULL); print('tapped',w,x,y)
