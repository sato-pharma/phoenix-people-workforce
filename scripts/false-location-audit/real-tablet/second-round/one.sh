#!/bin/bash
# one.sh <pkg> <tag> <tap> [<tap> ...]: opens the app, presses in order, then reads Chrome; stops the app at the end unless KEEP=1
cd ~/phoenix/fake-gps-lab; . ./tl2.sh; p=$1; t=$2; shift 2
$A shell "input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; cmd statusbar collapse" </dev/null
app $p >/dev/null; sleep ${W:-8}
for x in "$@"; do dump; case "$x" in @*) $A shell "input ${x#@}" </dev/null;; *) tap "$x";; esac; sleep 3; done
dump; texts 80 | head -${L2:-12}; pic; cp tab.jpg shot-$t.jpg
bash ../chr.sh $t ${S2:-12}
[ -n "$KEEP" ] || $A shell "am force-stop --user $U $p; am force-stop --user $U com.android.chrome" </dev/null
