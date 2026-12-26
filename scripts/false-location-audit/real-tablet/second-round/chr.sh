# chr.sh <tag> <seconds>: opens Chrome in the Test space, allows the probe page the position and prints what it was handed
cd ~/phoenix/fake-gps-lab; . ./tl2.sh
$A forward tcp:9222 localabstract:chrome_devtools_remote >/dev/null; $A reverse tcp:5599 tcp:5599 >/dev/null
$A shell "am start --user $U -a android.intent.action.VIEW -d 'about:blank' com.android.chrome" </dev/null >/dev/null; sleep 3
python3 -I ../cdp.py $1 $2 2>&1 | tail -4 | cut -c1-330
$A shell dumpsys location </dev/null | grep "last mock location=L" | sort -u | cut -c1-240
