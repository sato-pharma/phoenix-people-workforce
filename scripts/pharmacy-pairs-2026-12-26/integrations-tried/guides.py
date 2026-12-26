import re,html,unicodedata,json,collections
P='C:/Users/satoh/AppData/Local/Temp/claude/c303958639e1f41b/357602b4-ddfc-4837-bb7a-7f52b83d4623/scratchpad/'; K='C:/Users/satoh/.claude/scripts/pharmacy-pairs-2026-12-26/'
R=lambda f: json.load(open(f,encoding='utf-8'))
tr=str.maketrans({'أ':'ا','إ':'ا','آ':'ا','ى':'ي','ة':'ه','ؤ':'و','ئ':'ي'})
n=lambda s: re.sub(r'\s+',' ',re.sub(r'[^\u0621-\u064a0-9 ]',' ',unicodedata.normalize('NFKC',s or '').translate(tr))).strip()
txt=lambda y: re.sub(r'\s+',' ',html.unescape(re.sub('<[^>]+>',' ',y))).strip()
src={}
t=''.join(open(f,encoding='utf-8',errors='ignore').read() for f in('hc.htm','hc2.htm')); src['Help at Care']=list({txt(r) for r in re.findall(r'<tr.*?</tr>',t,re.S) if 'class="association"' in r})
b=open('mm.htm','rb').read(); m=max((b.decode(e,'ignore') for e in('utf-8','cp1256')),key=lambda s:s.count('صيدل')); src['MedMisr']=[txt(r) for r in re.findall(r'<tr.*?</tr>',m,re.S|re.I) if 'صيدل' in r]
src['Banque Misr']=[txt(r) for r in re.findall(r'<tr.*?</tr>',open('bm.htm',encoding='utf-8',errors='ignore').read(),re.S) if 'صيدل' in r]
src['EDS']=[l for l in open('eds.txt',encoding='utf-8') if 'صيدلي' in l]
u=re.sub('<[^>]+>','|',open('uhia.htm',encoding='utf-8',errors='ignore').read()); src['Universal Health Insurance']=[u[k.start():k.start()+200] for k in re.finditer(r'صيدلي',u)]
for k,f in(('Commerce syndicate','tog.json'),('Inaya','inaya.json')):
    if __import__('os').path.exists(f): src[k]=R(f)
one={p['id'] for f in('one-pharmacy.json','one-pharmacy-2.json') for p in R(K+f)}; said={p['id']:p['verdict'] for p in R(K+'all-verdicts.json')+R(K+'all-verdicts-2.json')}
seen=set(); un=[p for p in R(P+'pairs/pairs.json')+R(P+'pairs2/pairs.json') if p['id'] not in one and said.get(p['id'])=='L' and not(p['id'] in seen or seen.add(p['id']))]
gen=set('صيدليه صيدليات الجديده جديده دكتور الدكتور فرع مركز مدينه'.split()); tot=set()
for k,rows in src.items():
    W=[set(n(r).split()) for r in rows]; ix=collections.defaultdict(list)
    for w in W:
        for x in w: ix[x].append(w)
    hit=set(); ex=[]
    for p in un:
        if p['elsewhere'] is None: continue
        tt=[x for x in n(p['l'].get('title') or p['l']['name']).split() if len(x)>2 and x not in gen]; bb=[x for x in n(p['brick']).split() if len(x)>3 and x not in gen]
        if not tt or not bb or set(tt)<=set(bb): continue
        if any(all(x in w for x in tt) and any(x in w for x in bb) for w in ix.get(tt[0],[])): hit.add(p['id']); ex.append(p['l']['name'])
    tot|=hit; print(f'{k}: rows {len(rows)}, open pairs it can speak about {len(hit)}', ex[:5])
print('all together',len(tot),'of',len(un))
