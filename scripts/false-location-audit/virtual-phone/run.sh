. ~/phoenix/fake-gps-lab/lib.sh; cd $L
# $1 tag: opens the probe under this tag, samples it and Android's own view of the app's position
T=$1; $A shell am start -a android.intent.action.VIEW -d "'http://localhost:5599/?t=$T'" com.android.chrome </dev/null >/dev/null; sleep ${2:-22}
echo "--- Android:"; $A shell dumpsys location </dev/null | grep "last mock location" | cut -c1-200
grep "\"t\":\"$T\"" readings.jsonl | python3 -I -c "
import sys,json
r=[json.loads(l) for l in sys.stdin]; e=[x for x in r if 'err' in x]; r=[x for x in r if 'err' not in x]; print('--- Chrome: readings',len(r),'errors',e[:2])
if r:
    print('accuracy',[round(x['acc'],3) for x in r]); print('altitude',[x['alt'] for x in r][:6],'altAcc',[x['altAcc'] for x in r][:3]); print('speed',[x['speed'] for x in r][:6],'heading',[x['head'] for x in r][:4]); print('different points',len({(x['lat'],x['lon']) for x in r}),[(x['lat'],x['lon']) for x in r][:3])"
