import json,re,glob
from collections import defaultdict,Counter
src=open('../pend/pend.py',encoding='utf8').read()
a=src.index('wb=xlsxwriter'); b=src.index("sheet('By rep'")
import datetime,xlsxwriter
kit=src[a:b].replace("'draft.xlsx'","'new-links.xlsx'").replace('PM customers not validated yet','Pharmacies linked to the PM customers'); kit=kit.replace('ws.set_row(h,34)','ws.set_row(h,52 if name=="By rep" else 34)'); exec(kit)
exec(open('left.py',encoding='utf8').read().split("K=Counter()")[0])
clean=lambda s:re.sub(r'\s+',' ',re.sub(r'[\x00-\x1f\u200e\u200f\u202a-\u202e]',' ',s or '')).strip()
d=json.load(open('../pend/pend.json',encoding='utf8')); S={s['seatId']:s for s in d['seats']}; T={t['seat_id']:t for t in d['tree']}
L={'cns':'CNS','pedia':'Pedia','anti_infective':'Anti Infective'}; order={'CNS':0,'Pedia':1,'Anti Infective':2}
def seat(k):
    s=S.get(k) or {}; return clean(s.get('rep')) or 'No rep now',clean(s.get('area') or (T.get(k) or {}).get('area_name')) or k,clean(s.get('manager'))
by=defaultdict(list)
for x in f['links']: by[x['customer_id']].append(x)
newids={x['id'] for x in new}
B={'ibn_sina':'Ibn Sina','pharma_overseas':'Pharma Overseas'}
def how(x):
    A=P[x['customer_id']]
    a=[p for p in A if x['pharmacy_key'].replace('manual:','distributor_address:')==p['key']] or [p for p in A if p['name'].strip()==x['pharmacy_name'].strip() and abs(p['m']-(x['distance_meters'] or 0))<=2] or [p for p in A if abs(p['m']-(x['distance_meters'] or 0))<=1]
    p=a[0]; cs=[(b,str(p['codes'][k])) for b,k in (('ibn_sina','ibnSina'),('pharma_overseas','pharmaOverseas')) if p.get('codes') and p['codes'].get(k)]
    t={'linked':'Already linked to another customer','distributor_address':"Its address in the distributor's list"}.get(p['kind'],"Phoenix's own pharmacy record")
    if any(c in pin for c in cs): t='Its own listing on Google Maps'
    q=x['pharmacy_key'].split(':')
    if not cs and q[0]=='manual' and len(q)==3 and q[1] in B: cs=[(q[1],q[2])]
    return t,', '.join(f'{B[b]} {c}' for b,c in cs) or (x['sato_code'] or '')
best=lambda c:min((x['distance_meters'] for x in by[c] if x['distance_meters'] is not None),default=None)
G=defaultdict(list)
for c in C.values(): G[c['seat_id']].append(c)
rows=[]
for k,cs in G.items():
    r,ar,m=seat(k); n=[x for c in cs for x in by[c['id']] if x['id'] in newids]; got={x['customer_id'] for x in n}
    before=sum(all(x['id'] in newids for x in by[c['id']]) for c in cs)
    ok=sum((best(c['id']) is not None and best(c['id'])<=500) for c in cs)
    rows.append((L[cs[0]['line_code']],r,ar,m,len(cs),before or None,len(got) or None,len(n) or None,ok,len(cs)-ok or None,k))
rows.sort(key=lambda r:(order[r[0]],r[1]=='No rep now',-(r[7] or 0),r[2]))
tot=lambda i:sum(r[i] or 0 for r in rows)
NOTE='Read from Phoenix on 24 December 2026, after the last link was saved.'
sheet('By rep','Pharmacies linked to the PM customers, by rep',['Validated PM customers only. A customer counts as done when a linked pharmacy is within 500 metres of the clinic.',NOTE],
 [('Line',14,'t'),('Rep',26,'b'),('Area',28,'t'),('Manager',22,'t'),('Validated customers',12,'n'),('Had no pharmacy before',14,'n'),('Customers given a pharmacy',16,'n'),('New links',10,'B'),('With one within 500 m now',15,'n'),('Still left',9,'n')],
 [r[:10] for r in rows],('Total',None,None,None)+tuple(tot(i) for i in range(4,10)))
stats=Counter()
for l in L.values():
    out=[]
    for r in rows:
        if r[0]!=l: continue
        for c in sorted(G[r[10]],key=lambda c:clean(c['name'])):
            for x in sorted((x for x in by[c['id']] if x['id'] in newids),key=lambda x:x['distance_meters']):
                t,code=how(x); stats[t]+=1; stats['nocode']+=not code; out.append((r[1],r[2],clean(c['name']),clean(c['speciality']),clean(x['pharmacy_name']),code,x['distance_meters'],t))
    notes=['One row for each new link. Distance is from the clinic, in metres.']
    w=[o for o in out if '1565737' in o[5]]
    if w: notes.append('Least certain match: '+w[0][4]+' (Pharma Overseas 1565737), taken as the Dr Wells branch in Obour. Please have the rep confirm it.')
    stats['rows '+l]=len(out); stats['wells '+l]=len(w)
    sheet(l,f'{l}: new pharmacy links',notes,[('Rep',24,'b'),('Area',30,'t'),('Customer',30,'a'),('Speciality',26,'t'),('Pharmacy',32,'a'),('Code',46,'t'),('Distance',10,'n'),('How the pharmacy was placed',42,'t')],out)
adr={}
for g in glob.glob('pool*.json'):
    for c in json.load(open(g,encoding='utf8')).get('customers',[]) if g!='poolone' else []:
        for y in c.get('spots') or []:
            if y.get('address'): adr.setdefault(c['id'],y['address'])
left=[]
for r in rows:
    for c in G[r[10]]:
        m=best(c['id'])
        if m is not None and m<=500: continue
        why='No pharmacy with a proven code was found within 500 metres' if m is not None else 'The clinic was captured about 60 km from its pin, so the rep must capture it again'
        left.append((r[0],r[1],r[2],clean(c['name']),clean(adr.get(c['id'])),len(by[c['id']]) or None,m,why))
left.sort(key=lambda x:(x[6] is not None,order[x[0]],x[1],x[6] or 0))
sheet('Still left','Customers still without a pharmacy within 500 metres',['24 have linked pharmacies, all of them farther than 500 metres. One has none.'],[('Line',14,'t'),('Rep',24,'b'),('Area',30,'t'),('Customer',30,'a'),('Clinic address on the map',58,'t'),('Pharmacies linked',14,'n'),('Nearest, metres',11,'n'),('Why',84,'t')],left)
wb.close(); print([tot(i) for i in range(4,10)],stats,len(left),'no address',sum(not x[4] for x in left),'seats',len(rows))
for r in rows: 
    if r[1]=='No rep now': print(r[:10])
