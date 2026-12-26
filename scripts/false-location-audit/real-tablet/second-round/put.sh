#!/bin/bash
cd ~/phoenix/fake-gps-lab; . ./tl2.sh
for p in "$@"; do
  grep -q "package:$p$" before2.txt && { echo "$p IS HIS, left alone"; continue; }
  $A shell "pm path --user $U $p" </dev/null | grep -q package && { echo "$p in the space already"; } || {
  $A shell "input keyevent KEYCODE_WAKEUP; cmd statusbar collapse; am start --user 0 -a android.intent.action.VIEW -d 'market://details?id=$p' com.android.vending" </dev/null >/dev/null 2>&1; sleep 5; dump
  st=$(python3 -I ui.py tap $S "Install" 0); case "$st" in *NOT*) sleep 3; dump; st=$(python3 -I ui.py tap $S "Install" 0);; esac
  ok=0; for i in $(seq 1 30); do sleep 2; $A shell pm path $p </dev/null | grep -q package && { ok=1; break; }; done
  [ $ok = 1 ] || { echo "$p NOT installed"; continue; }
  $A shell "cmd package install-existing --user $U $p; pm uninstall --user 0 $p" </dev/null | tr -d '\r' | tail -2; }
  $A shell "for g in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS ACCESS_BACKGROUND_LOCATION; do pm grant --user $U $p android.permission.\$g 2>/dev/null; done; appops set --user $U $p android:mock_location allow; appops set --user $U $p SYSTEM_ALERT_WINDOW allow; am force-stop --user $U $p" </dev/null
  echo "$p ready"
done
