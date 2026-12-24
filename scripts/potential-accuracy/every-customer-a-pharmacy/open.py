import json
from collections import defaultdict
S=json.load(open('spots.json',encoding='utf8')); N=json.load(open('near.json',encoding='utf8')); P=json.load(open('pool2.json',encoding='utf8'))
of=defaultdict(int)
for o in P['offers']:
    if o['m']<=500: of[o['c']]+=1
cu={c['id']:c for c in P['customers']}; out=[]
for i,s in enumerate(S):
    op=[c for c in s['c'] if c in cu and of[c]==0]
    if op: out.append(dict(i=i,at=s['at'],brick=s['brick'],area=s['area'],line=s['line'],none=s['none'],c=op,places=len(N['near'][i]['ids']),room=sum(len(cu[c]['links'])<4 for c in op)))
json.dump(out,open('open.json','w',encoding='utf8'),ensure_ascii=False)
print(len(out),'spots', sum(o['none'] for o in out),'none spots; far with room',sum(o['room']>0 and not o['none'] for o in out),'customers with room far',sum(o['room'] for o in out if not o['none']))
print([ (o['i'],[round(x,6) for x in o['at']],o['places']) for o in out if o['room']>0])
