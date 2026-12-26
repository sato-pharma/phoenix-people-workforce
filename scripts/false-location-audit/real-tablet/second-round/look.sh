#!/bin/bash
# look.sh <pkg>...: opens each app once and keeps its first screen as text and picture
cd ~/phoenix/fake-gps-lab; . ./tl2.sh; mkdir -p shots
[ "$($A shell am get-current-user </dev/null | tr -d '\r')" = "$U" ] || $A shell "am switch-user $U; sleep 4" </dev/null
$A shell "input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard; cmd statusbar collapse" </dev/null
for p in "$@"; do
  app $p >/dev/null; sleep 9; dump; echo "##### $p $($A shell 'dumpsys window | grep mCurrentFocus' </dev/null | grep -o ' [a-zA-Z0-9_.]*/[^ }]*')"; texts 70 | head -22
  pic; cp tab.jpg ../shots/$p.jpg; $A shell "am force-stop --user $U $p" </dev/null
done
