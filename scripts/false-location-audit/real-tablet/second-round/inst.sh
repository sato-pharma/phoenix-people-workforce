# usage: inst.sh pkg...   opens each Play page and presses Install, writes tab/inst.log
. ~/phoenix/fake-gps-lab/tl.sh
for p in "$@"; do
  if $A shell pm path $p </dev/null | grep -q package; then echo "$p already"; continue; fi
  $A shell "cmd statusbar collapse; am start -a android.intent.action.VIEW -d 'market://details?id=$p' com.android.vending" </dev/null >/dev/null 2>&1
  sleep 6; dump
  st=$(python3 -I ui.py tap $S "Install" 0)
  if echo "$st" | grep -q NOT; then sleep 4; dump; st=$(python3 -I ui.py tap $S "Install" 0); fi
  echo "$p $st"
  if echo "$st" | grep -q NOT; then texts 60 | head -14; continue; fi
  for i in $(seq 1 30); do sleep 4; $A shell pm path $p </dev/null | grep -q package && { echo "$p installed after $((i*4))s"; break; }; done
  $A shell pm path $p </dev/null | grep -q package || { dump; echo "$p NOT installed"; texts 80 | head -14; }
done
echo DONE
