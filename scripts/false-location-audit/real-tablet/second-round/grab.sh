. ~/phoenix/fake-gps-lab/tl.sh; S=YLL77LSO7PVWBQCE; A="adb -s $S"
for p in "$@"; do
  if grep -q "package:$p$" before2.txt; then echo "$p IS HIS, left alone"; continue; fi
  [ -s $L/new/$p/base.apk ] && { echo "$p have"; continue; }
  $A shell "input keyevent KEYCODE_WAKEUP; cmd statusbar collapse; am start -a android.intent.action.VIEW -d 'market://details?id=$p' com.android.vending" </dev/null >/dev/null 2>&1; sleep 5; dump
  st=$(python3 -I ui.py tap $S "Install" 0); case "$st" in *NOT*) sleep 3; dump; st=$(python3 -I ui.py tap $S "Install" 0);; esac
  case "$st" in *NOT*) echo "$p NO INSTALL: $(texts 60 | grep -iE "avail|compat|buy|EGP|device|open|age|update" | head -2 | cut -d'|' -f2 | tr '\n' ';')"; continue;; esac
  ok=0; for i in $(seq 1 25); do sleep 3; $A shell pm path $p </dev/null | grep -q package && { ok=1; break; }; done
  [ $ok = 1 ] || { dump; echo "$p TIMEOUT $(texts 60 | tail -4 | cut -d'|' -f2 | tr '\n' ';')"; continue; }
  mkdir -p $L/new/$p; $A shell pm path $p </dev/null | sed 's/package://' | tr -d '\r' | grep -E "base.apk" | while read f; do $A pull "$f" $L/new/$p/base.apk </dev/null >/dev/null 2>&1; done
  $A shell pm uninstall $p </dev/null | tr -d '\r' | sed "s/^/$p $(stat -c %s $L/new/$p/base.apk) removed: /"
done; echo BATCH DONE
