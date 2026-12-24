"""The links for each customer. No pharmacy at all: two, the closest and one that really buys the line. Has far ones only: the closest one."""
import json,math,re,sys
from collections import Counter,defaultdict
src=sys.argv[1] if len(sys.argv)>1 else 'pool.json'; sfile=sys.argv[2] if len(sys.argv)>2 else 'sold.json'; out=sys.argv[3] if len(sys.argv)>3 else 'plan.json'
d=json.load(open(src,encoding='utf8')); sold=json.load(open(sfile,encoding='utf8')); C=d['cand']
MS=["2026-07","2026-08","2026-09","2026-10","2026-11"]
months=lambda k:sum(any((f.get(m) or 0)>0 for f in (sold.get(k) or {}).values()) for m in MS)
weak=lambda k:not C[k]['pairs'] or bool(re.match(r'\s*(مستشف|مركز|عياد|شركة|مخزن)',C[k]['name'])) or 'مش بيكتب' in C[k]['name']
def dist(a,b):
    r=math.pi/180; h=math.sin((b['lat']-a['lat'])*r/2)**2+math.cos(a['lat']*r)*math.cos(b['lat']*r)*math.sin((b['lon']-a['lon'])*r/2)**2; return 12742000*math.asin(math.sqrt(h))
def twin(a,b):
    """Whether two offered shops may be one: a shared code, or so near that only two different codes of one distributor tell them apart."""
    A,B=C[a],C[b]
    if set(A['pairs'])&set(B['pairs']) or set(A['keys'])&set(B['keys']): return True
    m=dist(A,B)
    if m>=60: return False
    book=lambda p:{'IS-S':'IS','IS-L':'IS','PS-T':'PS'}.get(p.split('|')[0],p.split('|')[0])
    return m<15 or not ({book(p) for p in A['pairs']}&{book(p) for p in B['pairs']})
of=defaultdict(list)
for o in d['offers']:
    if o['m']<=500: of[o['c']].append(o)
plan=[]; full=[]; R=Counter()
for c in d['customers']:
    o=of[c['id']]
    if not o: R['nothing within 500 m']+=1; continue
    strong=[x for x in o if not weak(x['k'])]; o=strong or o
    near=[x for x in o if x['m']<=100]
    first=min(near,key=lambda x:(-min(months(x['k']),1),x['m'])) if near else min(o,key=lambda x:x['m'])
    picks=[first]
    if not c['links']:
        rest=[x for x in o if not twin(first['k'],x['k'])]; buy=[x for x in rest if months(x['k'])]
        if buy and not months(first['k']): picks.append(min(buy,key=lambda x:(x['m']>100,-months(x['k']),x['m'])))
        elif rest: picks.append(min(rest,key=lambda x:(x['m']>100,-min(months(x['k']),1),x['m'])))
    elif len(c['links'])>=5: full.append(c['id']); R['full at 4']+=1; continue
    for x in picks:
        s=C[x['k']]; plan.append(dict(c=c['id'],customer=c['name'],seat=c['seat'],line=c['line'],had=len(c['links']),key=s['key'],k=x['k'],name=s['name'],kind=s['kind'],m=x['m'],months=months(x['k']),codes=s.get('codes'),address=s.get('address'),pairs=len(s['pairs']),lat=s['lat'],lon=s['lon']))
json.dump(plan,open(out,'w',encoding='utf8'),ensure_ascii=False); json.dump(full,open('full.json','w'))
by=defaultdict(list)
for p in plan: by[p['c']].append(p)
none=[v for v in by.values() if not v[0]['had']]; far=[v for v in by.values() if v[0]['had']]
print(dict(R),'customers',len(by),'links',len(plan),'| none',len(none),'with two',sum(len(v)==2 for v in none),'| far',len(far))
print('nearest within 100 m',sum(min(p['m'] for p in v)<=100 for v in by.values()),'| with a shop that buys the line',sum(any(p['months'] for p in v) for v in by.values()),'| weak shops used',sum(weak(p['k']) for p in plan),[(p['name'],p['customer']) for p in plan if weak(p['k'])][:8])
print('closer than 60 m',sum(len(v)==2 and dist(*v)<60 for v in by.values()),'| farthest',max(p['m'] for p in plan))
