# tablet helpers, over the cable while it is there, else over Wi-Fi
. ~/phoenix/fake-gps-lab/env.sh; mkdir -p $L/tab; cd $L/tab
S=YLL77LSO7PVWBQCE; adb -s $S get-state >/dev/null 2>&1 || S=192.168.1.25:5555
A="adb -s $S"
dump(){ $A shell uiautomator dump /data/local/tmp/u.xml </dev/null >/dev/null 2>&1; $A exec-out cat /data/local/tmp/u.xml </dev/null > u.xml; }
cat > ui.py <<'P'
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
P
texts(){ python3 -I ui.py list "$@"; }
tap(){ python3 -I ui.py tap $S "$1" "${2:-0}"; }
# run an app in the Test space / read one tag of the probe
app(){ $A shell "monkey --pct-syskeys 0 -p $1 --user 10 -c android.intent.category.LAUNCHER 1" </dev/null 2>&1 | grep -iE "error|abort" | head -2; [ -n "$($A shell pidof $1 </dev/null)" ] || { c=$($A shell "cmd package resolve-activity --user 10 --brief -c android.intent.category.LAUNCHER $1" </dev/null | tail -1 | tr -d '\r'); $A shell "am start --user 10 -n $c" </dev/null | tail -1; }; }
pic(){ $A exec-out screencap -p </dev/null > tab.png; python3 -c "
from PIL import Image; i=Image.open('tab.png').convert('RGB'); i.thumbnail((900,900)); i.save('tab.jpg',quality=60)"; }
probe(){ $A shell "am start --user 10 -a android.intent.action.VIEW -d 'http://localhost:5599/?t=$1' com.android.chrome" </dev/null >/dev/null 2>&1; sleep ${2:-14}; $A shell dumpsys location </dev/null | grep "last mock location" | sort -u | head -3 | cut -c1-230; grep "\"t\":\"$1\"" $L/readings.jsonl | python3 -I -c "
import sys,json
r=[json.loads(l) for l in sys.stdin]; e=[x for x in r if 'err' in x]; r=[x for x in r if 'err' not in x][-14:]; print('readings',len(r),'errors',e[:1])
if r:
    f=lambda k:list(dict.fromkeys(x[k] for x in r))[:6]
    print('acc',f('acc'),'\nalt',f('alt'),'\nspeed',f('speed'),'\nhead',f('head'),'\naltAcc',f('altAcc'),'\npoints',len({(x['lat'],x['lon']) for x in r}),[(x['lat'],x['lon']) for x in r][:2])"; }
clean(){ $A shell "am force-stop --user 10 $1; for p in gps network fused; do cmd location providers remove-test-provider \$p >/dev/null 2>&1; done; am force-stop --user 10 com.android.chrome; settings put --user 10 secure location_mode 0; sleep 1; settings put --user 10 secure location_mode 3" </dev/null; }
mock(){ $A shell dumpsys location </dev/null | grep "last mock location=L" | sort -u | head -3 | cut -c1-200; }
app(){ c=$($A shell "cmd package resolve-activity --user 10 --brief -c android.intent.category.LAUNCHER $1" </dev/null | tail -1 | tr -d "\r"); $A shell "am start --user 10 -n $c" </dev/null 2>&1 | tail -1; }
clean(){ $A shell "am force-stop --user 10 $1; am force-stop --user 10 com.android.chrome; am crash --user 10 com.google.android.gms" </dev/null >/dev/null 2>&1; }
