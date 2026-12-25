. ~/phoenix/fake-gps-lab/env.sh; A="adb -s emulator-5580"
dump(){ $A shell uiautomator dump /sdcard/u.xml </dev/null >/dev/null 2>&1; $A exec-out cat /sdcard/u.xml </dev/null > $L/u.xml; }
texts(){ python3 -I $L/ui.py list; }
tap(){ python3 -I $L/ui.py tap "$1" "${2:-0}"; }
