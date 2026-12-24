import json,glob,re
from collections import Counter,defaultdict
f=json.load(open('fin.json',encoding='utf8')); C={c['id']:c for c in f['customers']}
new=[x for x in f['links'] if x['linked_by_hr_id']=='B-10' and x['linked_at']>='2026-12-24T18:20']
P=defaultdict(list)
for g in ['plan.json','plan2a.json','plan3.json','plan4.json','plan5.json','plan6.json','plan6all.json']:
    for p in json.load(open(g,encoding='utf8')): P[p['c']].append(p)
pin=set()
for g in ['pins.json','pins2.json','pins3.json']:
    d=json.load(open(g,encoding='utf8')); d=d if isinstance(d,list) else d.get('pins') or list(d.values())
    for x in d:
        for s in x.get('shops',[]) if isinstance(x,dict) else []: pin.add((s['book'],str(s['code'])))
print('pinned codes',len(pin))
K=Counter(); un=[]
for x in new:
    a=[p for p in P[x['customer_id']] if x['pharmacy_key'].replace('manual:','distributor_address:')==p['key']] or [p for p in P[x['customer_id']] if p['name'].strip()==x['pharmacy_name'].strip() and abs(p['m']-(x['distance_meters'] or 0))<=2] or [p for p in P[x['customer_id']] if abs(p['m']-(x['distance_meters'] or 0))<=1]
    if not a: un.append(x); continue
    p=a[0]; cs=[(b,str(p['codes'][k])) for b,k in (('ibn_sina','ibnSina'),('pharma_overseas','pharmaOverseas')) if p.get('codes') and p['codes'].get(k)]
    K[(p['kind'],any(c in pin for c in cs),bool(cs),bool(x['sato_code']),x['pharmacy_key'].split(':')[0])]+=1
for k,v in K.most_common(): print(k,v)
print('unmatched',len(un),[(x['pharmacy_name'],x['pharmacy_key'],x['distance_meters']) for x in un[:6]])
by=defaultdict(list)
for x in f['links']: by[x['customer_id']].append(x)
pool={c['id']:c for c in json.load(open('pool5.json',encoding='utf8'))['customers']}
S={s['seatId']:s for s in json.load(open('../pend/pend.json',encoding='utf8'))['seats']}
for c in C.values():
    ds=[x['distance_meters'] for x in by[c['id']]]
    if ds and min(d for d in ds if d is not None)<=500: continue
    q=pool.get(c['id'],{}); s=S.get(c['seat_id'],{})
    print(c['line_code'],'|',s.get('rep'),'|',s.get('area'),'|',c['name'],'|',sorted(ds),'|',[y.get('address') for y in q.get('spots',[])][:3])
