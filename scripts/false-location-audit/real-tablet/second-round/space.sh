#!/bin/bash
# space.sh: make the Test space and Chrome ready in it.  put.sh <pkg>...: Play installs, moved into the space only.
cd ~/phoenix/fake-gps-lab
. ./env.sh; S=YLL77LSO7PVWBQCE; A="adb -s $S"
U=$($A shell pm list users </dev/null | grep -o "{[0-9]*:Test" | tr -dc 0-9)
[ -n "$U" ] || { $A shell "pm create-user Test" </dev/null; U=$($A shell pm list users </dev/null | grep -o "{[0-9]*:Test" | tr -dc 0-9); }
echo "$U" > user.id
sed "s/--user 10/--user $U/g; s#^S=YLL.*#S=YLL77LSO7PVWBQCE; U=$U#" tl.sh > tl2.sh
$A shell "am start-user $U; settings put --user $U secure user_setup_complete 1; settings put --user $U secure tv_user_setup_complete 1; settings put --user $U secure location_mode 3; for g in FINE COARSE; do pm grant --user $U com.android.chrome android.permission.ACCESS_\${g}_LOCATION; done; echo '_ --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line; settings put global debug_app com.android.chrome; settings get system screen_off_timeout" </dev/null
pgrep -f "probe.py" >/dev/null || (setsid nohup python3 -I probe.py >/dev/null 2>&1 </dev/null &)
touch readings.jsonl; $A reverse tcp:5599 tcp:5599; $A forward tcp:9222 localabstract:chrome_devtools_remote
sleep 1; ss -ltn | grep -c 5599
