#!/bin/bash
# REAL TEST of phoenix-wifi-follow, run ON THE SPARE as root, detached (the SSH session dies with the network):
#   ssh phoenix-spare "tr -d '\r' | sudo tee /usr/local/lib/phoenix-wifi-follow-test.sh >/dev/null; sudo systemd-run --unit=phoenix-wifi-follow-test /bin/bash /usr/local/lib/phoenix-wifi-follow-test.sh"
# Waits until nobody is using the spare (no preview page opened for 10 minutes, or no preview; no test run), puts the
# spare on the WRONG network, lets the follow find the laptop, and always ends on the network it started from.
# NOW=1 in front of /bin/bash (systemd-run --setenv=NOW=1) skips the wait.
# Result: /var/log/phoenix-wifi-follow-test.log (last line starts with RESULT). Links drop for about 2 minutes.
set -u
R=/var/log/phoenix-wifi-follow-test.log; : > "$R"; chmod 644 "$R"
WRONG="${1:-WE05FB65_5G_EXT}"
T() { printf '%s %s\n' "$(date '+%H:%M:%S')" "$*" >> "$R"; }
W=$(ls /sys/class/net | grep '^wl' | head -n1)
on() { wpa_cli -i "$W" status | sed -n 's/^ssid=//p'; }
pages() { grep -aE '^ (GET|POST) ' /home/phxpreview/preview.log 2>/dev/null | grep -avcE '/api/auth/pulse|/api/notifications'; }
T "waiting for a quiet moment"
last=$(pages); quiet=0; end=$(( $(date +%s) + 6 * 3600 ))
while [ -z "${NOW:-}" ]; do
  [ "$(date +%s)" -lt "$end" ] || { T "RESULT not-run: no quiet moment in 6 hours"; exit 0; }
  sleep 30
  n=$(pages); if [ "$n" = "$last" ]; then quiet=$((quiet + 30)); else quiet=0; last=$n; fi
  flock -n /home/phoenix/phoenix/test.lock true || continue          # a test run is on the spare
  if ! systemctl is-active -q phoenix-preview || [ "$quiet" -ge 600 ]; then break; fi
done
WAS=$(on)
[ "$WAS" != "$WRONG" ] || { T "RESULT not-run: the spare is already on $WRONG"; exit 0; }
F=/usr/local/lib/phoenix-wifi-follow.sh; S=/run/phoenix-wifi-follow
trap 'systemctl start phoenix-wifi-follow.timer phoenix-wifi-rejoin.timer' EXIT
systemctl stop phoenix-wifi-follow.timer
T "on \"$WAS\"; moving to the wrong network \"$WRONG\""
/usr/local/lib/phoenix-wifi-switch.sh "$WRONG"; T "now on \"$(on)\""
mkdir -p "$S"; rm -f "$S/rounds" "$S/next"; echo $(( $(date +%s) - 200 )) > "$S/absent-since"
sleep 3; bash "$F"; T "after a normal look: on \"$(on)\""
if [ "$(on)" = "$WRONG" ]; then
  T "the laptop could be seen from \"$WRONG\" too, so staying was right; forcing one round"
  FAKE_ABSENT=1 bash "$F"; T "after the forced round: on \"$(on)\""
fi
got=$(on); tail -6 /var/log/phoenix-wifi-follow.log >> "$R"
if [ "$got" != "$WAS" ]; then /usr/local/lib/phoenix-wifi-switch.sh "$WAS"; T "put back by hand on \"$(on)\""; fi
if [ "$got" != "$WRONG" ] && tail -3 /var/log/phoenix-wifi-follow.log | grep -q FOUND; then T "RESULT pass: it left \"$WRONG\" and found the laptop on \"$got\""; else T "RESULT FAIL: ended on \"$got\""; fi
