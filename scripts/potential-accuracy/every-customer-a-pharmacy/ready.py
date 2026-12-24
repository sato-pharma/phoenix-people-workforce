import json,re,datetime,xlsxwriter
from collections import defaultdict,Counter
src=open('../pend/pend.py',encoding='utf8').read(); kit=src[src.index('wb=xlsxwriter'):src.index("sheet('By rep'")]
exec(kit.replace("'draft.xlsx'","'ready.xlsx'").replace('PM customers not validated yet','PM customers ready for a potential').replace('ws.set_row(h,34)','ws.set_row(h,36)'))
clean=lambda s:re.sub(r'\s+',' ',re.sub(r'[\x00-\x1f\u200e\u200f\u202a-\u202e]',' ',s or '')).strip()
d=json.load(open('ready.json',encoding='utf8')); T={t['seatId']:t for t in d['territories']}
info={r['id']:r for r in json.load(open('../pend/pend.json',encoding='utf8'))['rows']}
near=defaultdict(dict)
for x in json.load(open('../every/fin.json',encoding='utf8'))['links']: near[x['customer_id']][clean(x['pharmacy_name'])]=x['distance_meters']
G=defaultdict(list)
for c in d['customers']:
    if not c['potential'] and sum(not p['waitingForSatoCode'] for p in c['pharmacies'])>=2: G[c['seatId']].append(c)
want={t['seatId']:t['ready'] for t in d['territories'] if t['ready']}; got={k:len(v) for k,v in G.items()}
print('page',sum(want.values()),'list',sum(got.values()),'seats that differ',{k:(want.get(k),got.get(k)) for k in set(want)|set(got) if want.get(k)!=got.get(k)})
order={'CNS':0,'Pedia':1,'Anti Infective':2}
S=sorted((T[k] for k in G),key=lambda t:(order[t['lineName']],not t['repName'],-len(G[t['seatId']]),t['areaName']))
who=lambda t:clean(t['repName']) or 'No rep now'
rows=[(t['lineName'],who(t),clean(t['areaName']),clean(t['teamManager']),len(G[t['seatId']]),t['filled'] or None,t['customers']) for t in S]
norep=sum(r[4] for r in rows if r[1]=='No rep now')
sheet('By rep','PM customers with pharmacies but no potential yet, by rep',['Validated customers with at least two linked pharmacies, the number needed before a potential can be filled.',f'{sum(r[4] for r in rows)-norep} are with a rep now; {norep} are in areas with no rep. Read from Phoenix on 24 December 2026.'],
 [('Line',14,'t'),('Rep',26,'b'),('Area',30,'t'),('Manager',22,'t'),('No potential yet',12,'B'),('Potential filled',12,'n'),('Validated customers',12,'n')],rows,('Total',None,None,None,sum(r[4] for r in rows),sum(r[5] or 0 for r in rows),sum(r[6] for r in rows)))
miss=Counter()
for l in order:
    out=[]
    for t in S:
        if t['lineName']!=l: continue
        for c in sorted(G[t['seatId']],key=lambda c:clean(c['customerName'])):
            i=info.get(c['customerId'],{}); miss['info']+=not i; ps=[]
            for p in c['pharmacies']:
                if p['waitingForSatoCode']: continue
                m=near[c['customerId']].get(clean(p['name'])); miss['distance']+=m is None; ps.append((m if m is not None else 9e9,clean(p['name'])))
            ps.sort(); out.append((who(t),clean(t['areaName']),clean(c['customerName']),clean(i.get('speciality')),i.get('grade') or '',len(ps),'، '.join(n for _,n in ps),ps[0][0]))
    if out: sheet(l,f'{l}: customers ready for a potential',['Pharmacies are listed nearest first. Distance is from the clinic, in metres.'],[('Rep',24,'b'),('Area',30,'t'),('Customer',32,'a'),('Speciality',26,'t'),('Class',8,'d'),('Pharmacies',12,'n'),('Linked pharmacies',58,'a'),('Nearest, metres',11,'n')],out)
    print(l,len(out),'reps',len({r[1]+r[2] for r in rows if r[0]==l and r[1]!='No rep now'}),'no rep',sum(r[4] for r in rows if r[0]==l and r[1]=='No rep now'))
wb.close(); print(dict(miss),'no rep',norep)
for r in rows: print(r)
