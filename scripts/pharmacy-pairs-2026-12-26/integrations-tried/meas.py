import json,re,unicodedata,collections,sys
P='C:/Users/satoh/AppData/Local/Temp/claude/c303958639e1f41b/357602b4-ddfc-4837-bb7a-7f52b83d4623/scratchpad/'; K='C:/Users/satoh/.claude/scripts/pharmacy-pairs-2026-12-26/'
R=lambda f: json.load(open(f,encoding='utf-8'))
one={p['id'] for f in('one-pharmacy.json','one-pharmacy-2.json') for p in R(K+f)}; said={p['id']:p['verdict'] for p in R(K+'all-verdicts.json')+R(K+'all-verdicts-2.json')}
seen=set(); pairs=[p for p in R(P+'pairs/pairs.json')+R(P+'pairs2/pairs.json') if not(p['id'] in seen or seen.add(p['id']))]; op=[p for p in pairs if p['id'] not in one and said.get(p['id'])!='S']; un=[p for p in op if said.get(p['id'])=='L']
tr=str.maketrans({'أ':'ا','إ':'ا','آ':'ا','ى':'ي','ة':'ه','ؤ':'و','ئ':'ي'})
def n(s): return re.sub(r'\s+',' ',re.sub(r'[^\u0621-\u064a0-9 ]',' ',(s or '').translate(tr))).strip()
txt=lambda s: n(s['name']+' '+' '.join(s['addresses']))
print('open',len(op),'unproven',len(un))
d=[p for p in un if p['l'].get('district') and p['r'].get('district')]; o=[p for p in un if p['l'].get('district') or p['r'].get('district')]; print('own district known: both',len(d),'one',len(o)); print([ (x['l']['district'],x['r']['district']) for x in d[:6]])
names={n(x) for x in R('osm-names.json')}; names={x for x in names if len(x)>=5}
def places(t): t=' '+t+' '; return {x for x in names if ' '+x+' ' in t}
c=0; rare=collections.Counter()
for p in un:
    a,b=places(txt(p['l'])),places(txt(p['r'])); br=n(p['brick'])
    if {x for x in a&b if x not in br and br not in x}: c+=1
print('open map place names',len(names),'| unproven pairs where both sides name the same village',c)
lat=lambda s: bool(re.search('[A-Za-z]{4,}',s['name']+' '.join(s['addresses']))); print('a side in English letters',sum(lat(p['l'])!=lat(p['r']) for p in un)); print('a side with a plus code',sum(bool(re.search(r'\b[2-9CFGHJMPQRVWX]{4,8}\+[2-9CFGHJMPQRVWX]{2,3}',' '.join(p['l']['addresses']+p['r']['addresses']))) for p in un))
def near(a,b):
    if a==b or min(len(a),len(b))<5 or abs(len(a)-len(b))>1: return False
    i=0
    while i<min(len(a),len(b)) and a[i]==b[i]: i+=1
    return a[i+1:]==b[i+1:] or a[i:]==b[i+1:] or a[i+1:]==b[i:]
sp=0; ex=[]
for p in un:
    a,b=set(n(' '.join(p['l']['addresses'])).split()),set(n(' '.join(p['r']['addresses'])).split()); m=[(x,y) for x in a-b for y in b-a if near(x,y)]
    if m: sp+=1; ex+=m[:1]
print('unproven pairs with an address word one letter apart',sp,ex[:14])
g=[]
for f in sys.argv[1:]:
    for l in open(f,encoding='utf-8'):
        w=n(l).split()
        if any(x in w for x in('صيدليه','صيدليات')): g.append(set(w))
print('guide rows',len(g)); idx=collections.defaultdict(list)
for w in g:
    for x in w: idx[x].append(w)
hit=0; exs=[]
for p in un:
    t=[x for x in n(p['l'].get('title') or p['l']['name']).split() if len(x)>2]; b=[x for x in n(p['brick']).split() if len(x)>3]
    if not t: continue
    h=[w for w in idx.get(t[0],[]) if all(x in w for x in t) and any(x in w for x in b)]
    if h: hit+=1; exs.append((p['l']['name'],p['brick']))
print('unproven pairs whose pharmacy a guide lists in the same town',hit,exs[:8])
