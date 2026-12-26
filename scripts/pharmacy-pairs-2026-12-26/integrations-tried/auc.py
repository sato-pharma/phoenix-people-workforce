import json,numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier as H
from sklearn.model_selection import GroupKFold,cross_val_predict
from sklearn.metrics import roc_auc_score,log_loss
rows=json.load(open('rows.json',encoding='utf-8')); X=np.array([r['features'] for r in rows],float); y=np.array([r['one'] for r in rows],int); b=np.array([r['brickId'] for r in rows])
m=lambda: H(max_iter=140,learning_rate=.06,max_leaf_nodes=16,min_samples_leaf=25,l2_regularization=2,random_state=0)
for n,Z in(('with google',X),('without',X[:,:-1])):
    p=cross_val_predict(m(),Z,y,groups=b,cv=GroupKFold(5),method='predict_proba')[:,1]; print(n,round(roc_auc_score(y,p),4),round(log_loss(y,p),4))
    if n=='with google': json.dump(p.tolist(),open('oof.json','w'))
    k=(p>.1)&(p<.97)
    if n=='without':
        for s,w in((2,'same'),(1,'near'),(0,'apart')): j=k&(X[:,-1]==s); print('  unclear,',w,int(y[j].sum()),'of',int(j.sum()),f'{y[j].mean():.0%}')
