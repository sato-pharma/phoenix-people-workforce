#!/bin/bash
# Measures the home extender's link TO THE ROUTER from the spare, then puts the spare back where it was (owner, 2026-12-24).
# Run ON THE SPARE as root, detached; links to the spare drop for about 2 minutes:
#   ssh phoenix-spare "tr -d '\r' > /tmp/ext.sh; sudo systemd-run --unit=phoenix-extender-check /bin/bash /tmp/ext.sh" < ~/.claude/scripts/spare-extender-check.sh
# Result: /var/log/phoenix-extender-check.log (ends with a line "DONE").
set -u
X="${1:-WE05FB65_5G_EXT}"; R=/var/log/phoenix-extender-check.log; : > "$R"; chmod 644 "$R"
W=$(ls /sys/class/net | grep '^wl' | head -n1)
T() { printf '%s %s\n' "$(date '+%H:%M:%S')" "$*" >> "$R"; }
on() { wpa_cli -i "$W" status | sed -n 's/^ssid=//p'; }
measure() {   # measure <seconds>: router pings 5 a second, then a 10 MB download
  local gw; gw=$(ip -4 route show default dev "$W" | awk '{print $3; exit}')
  T "  on \"$(on)\", $(iw dev "$W" link | awk '/freq/{f=$2} /signal/{s=$2} END{print f" MHz, "s" dBm"}')"
  T "  router: $(ping -i 0.2 -w "$1" -I "$W" "$gw" | tail -2 | tr '\n' ' ')"
  T "  internet: $(ping -i 0.5 -w 10 -I "$W" 1.1.1.1 | tail -2 | tr '\n' ' ')"
  T "  download: $(curl -s -o /dev/null -m 20 --interface "$W" -w '%{speed_download} bytes/s, %{size_download} bytes, http %{http_code}' 'https://speed.cloudflare.com/__down?bytes=10000000')"
}
WAS=$(on)
trap 'systemctl start phoenix-wifi-follow.timer phoenix-wifi-rejoin.timer; T DONE' EXIT
if [ "$WAS" = "$X" ]; then T "already on the extender"; measure 60; exit 0; fi
T "DIRECT from the router"; measure 20
seen=; for _ in 1 2 3 4 5; do iw dev "$W" scan 2>/dev/null | grep -qF "SSID: $X" && { seen=1; break; }; sleep 3; done
[ -n "$seen" ] || { T "the extender \"$X\" is not visible from the spare"; exit 0; }
systemctl stop phoenix-wifi-follow.timer
/usr/local/lib/phoenix-wifi-switch.sh "$X"
if [ "$(on)" = "$X" ]; then T "THROUGH the extender"; measure 60; else T "could not join \"$X\" (on \"$(on)\")"; fi
/usr/local/lib/phoenix-wifi-switch.sh "$WAS"; T "back on \"$(on)\""
