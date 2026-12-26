. ~/phoenix/fake-gps-lab/tl.sh
for p in "$@"; do
 $A shell pm path --user 0 $p </dev/null | grep -q package || { echo "$p not on user 0"; continue; }
 r=$($A shell "cmd package install-existing --user 10 $p" </dev/null | tail -1)
 echo "$r" | grep -q installed || { echo "$p: $r"; continue; }
 $A shell "pm uninstall --user 0 $p >/dev/null; for g in ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION POST_NOTIFICATIONS ACCESS_BACKGROUND_LOCATION; do pm grant --user 10 $p android.permission.\$g 2>/dev/null; done; appops set --user 10 $p android:mock_location allow; appops set --user 10 $p SYSTEM_ALERT_WINDOW allow" </dev/null
 echo "$p in Test, on his: $($A shell pm path --user 0 $p </dev/null | grep -c package)"
done; echo DONE
