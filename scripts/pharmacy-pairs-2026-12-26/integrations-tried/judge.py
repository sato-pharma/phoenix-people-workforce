# A model taught by the readings of 26 Dec: how much of the next reading could it do alone, and which links does it doubt?
import json,re,numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import GroupKFold, cross_val_predict
P='C:/Users/satoh/AppData/Local/Temp/claude/c303958639e1f41b/357602b4-ddfc-4837-bb7a-7f52b83d4623/scratchpad/'; K='C:/Users/satoh/.claude/scripts/pharmacy-pairs-2026-12-26/'
R=lambda f: json.load(open(f,encoding='utf-8'))
pairs=R(P+'pairs/pairs.json')+R(P+'pairs2/pairs.json'); said={p['id']:p['verdict'] for p in R(K+'all-verdicts.json')+R(K+'all-verdicts-2.json')}; one={p['id'] for p in R(K+'one-pharmacy.json')+R(K+'one-pharmacy-2.json')}
import time; T0=time.time(); seen=set(); pairs=[p for p in pairs if p['id'] in said and not (p['id'] in seen or seen.add(p['id']))]
def n(s): return re.sub(r'\s+',' ',re.sub(r'[^\u0621-\u064a0-9a-zA-Z ]',' ',(s or '').translate(str.maketrans('أإآىةؤئ٠١٢٣٤٥٦٧٨٩','اااايهءء0123456789'[0:0] or 'اااي'+'ه'+'وي'+'0123456789')))).strip().lower()
def g(s,k=3): s=' '+n(s).replace(' ','')+' '; return {s[i:i+k] for i in range(len(s)-k+1)}
def J(a,b): return len(a&b)/len(a|b) if a|b else 0
def C(a,b): return len(a&b)/min(len(a),len(b)) if a and b else -1
stop=set('ش شارع من م قريه مركز بجوار امام طريق ملك بم مدينه'.split()); new=re.compile(r'جديد|حديث|كبر|\(\s*ج\s*\)|(^|[\s\-–])ج(?=[\s\-–]|$)')
def f(p):
    l,r=p['l'],p['r']; al=' '.join(l['addresses']+[' '.join(x.get('addresses') or [x.get('address') or '']) for x in l['group']]); ar=' '.join(r['addresses']+[' '.join(x.get('addresses') or [x.get('address') or '']) for x in r['group']])
    wl=set(n(al).split())-stop; wr=set(n(ar).split())-stop; nl=set(re.findall(r'\d+',n(al))); nr=set(re.findall(r'\d+',n(ar))); ln=set(n(l['name']).split()); rn=set(n(r['name']).split()); full=n(l['name']+' '+al).split(); fur=n(r['name']+' '+ar).split()
    return [p['likelihood'],p['elsewhere'],p.get('words') or 0,len(p['rivals']),J(g(l['name']),g(r['name'])),C(g(l['name']),g(r['name'])),J(g(al),g(ar)),C(g(al),g(ar)),len(wl&wr),C(wl,wr),len(nl&nr),len(nl),len(nr),len(al),len(ar),len(ln&rn),C(ln,rn),int(bool(new.search(l['name']))!=bool(new.search(r['name']))),int(l['brickId']!=r['brickId']),C(set(full)-stop,set(fur)-stop),J(g(' '.join(full)),g(' '.join(fur))),len(l['group'])+len(r['group']),int('same address' in p['reason']),int('no address' in p['reason']),int('differ' in p['reason']),max([C(g(l['name']+' '+al),g(x['name']+' '+(x.get('address') or ''))) for x in p['rivals']] or [-1])]
X=np.array([f(p) for p in pairs],float); y=np.array([1 if (p['id'] in one or said[p['id']]=='S') else 0 for p in pairs]); grp=np.array([p['brickId'] for p in pairs])
print("features",round(time.time()-T0,1),flush=True)
prob=cross_val_predict(HistGradientBoostingClassifier(max_iter=120,learning_rate=.06,l2_regularization=1,random_state=0),X,y,groups=grp,cv=GroupKFold(5),method='predict_proba')[:,1]
print('pairs',len(y),'one pharmacy',y.sum())
for t in (.5,.9,.95,.97,.98,.99): m=prob>=t; print(f'sure at {t}: ties {m.sum()}, agrees with the reading {y[m].mean()*100:.1f}%, finds {y[m].sum()/y.sum()*100:.0f}% of them')
for t in (.02,.05,.1): m=prob<=t; print(f'below {t}: {m.sum()} pairs, {100-y[m].mean()*100:.1f}% truly unproven')
lk=[(prob[i],pairs[i]) for i in range(len(pairs)) if pairs[i]['id'] in one]; lk.sort(key=lambda z:z[0]); print('linked and doubted (<0.10):',sum(a<.1 for a,_ in lk))
json.dump([{'p':float(a),'id':p['id'],'reason':p['reason'],'l':[p['l']['name'],p['l']['addresses'],[(x.get('name'),x.get('address') or x.get('addresses')) for x in p['l']['group']]],'r':[p['r']['name'],p['r']['addresses'],[(x.get('name'),x.get('address') or x.get('addresses')) for x in p['r']['group']]],'el':p['elsewhere']} for a,p in lk[:160]],open('doubt.json','w',encoding='utf-8'),ensure_ascii=False)
