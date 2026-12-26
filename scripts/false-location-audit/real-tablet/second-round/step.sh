#!/bin/bash
# step.sh <pkg|-> <press> ...: presses in the app that is open (or opens it), then shows the screen
cd ~/phoenix/fake-gps-lab; . ./tl2.sh; p=$1; shift
[ "$p" = - ] || { $A shell "input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard" </dev/null; app $p >/dev/null; sleep ${W:-6}; }
for x in "$@"; do case "$x" in @*) $A shell "input ${x#@}" </dev/null;; *) dump; tap "$x";; esac; sleep ${G:-2}; done
dump; texts 80 | head -${L2:-16}; pic
