#!/bin/bash
# ONE NIGHT'S TEST of the home extender's link to the router, run ON THE SPARE as root (owner, 2026-12-24: "Test it overnight").
# Started once by phoenix-extender-night.timer (Fri 25 Dec 2026, 05:00 Cairo). It joins the extender, asks the router for a
# reply every second until 08:00, joins the router's own Wi-Fi for 10 minutes to compare, then goes back to the network it was on.
# It may START on either one: at 22:30 on the 24th the spare was moved onto the extender, and the first version would then have
# measured the extender twice and called the second one "straight from the router".
# Raw: /var/log/phoenix-extender-night/   Report: .../report.txt (its last line is "DONE").
# Rehearsal, moves nothing, both parts on the network it is on: SECS=40 CONTROL=20 D=/tmp/ext-rehearsal bash phoenix-extender-night.sh
set -u
X="${X:-WE05FB65_5G_EXT}"; DIRECT="${DIRECT:-WE05FB65}"; CONTROL="${CONTROL:-600}"; D="${D:-/var/log/phoenix-extender-night}"
END=$([ -n "${SECS:-}" ] && echo $(( $(date +%s) + SECS )) || date -d '08:00' +%s)
mkdir -p "$D"; chmod 755 "$D"; R="$D/report.txt"; : > "$R"; rm -f "$D"/ping.*.txt "$D"/link.*.txt
W=$(ls /sys/class/net | grep '^wl' | head -n1)
T() { printf '%s %s\n' "$(date '+%H:%M:%S')" "$*" >> "$R"; }
on() { wpa_cli -i "$W" status | sed -n 's/^ssid=//p'; }
gw() { ip -4 route show default dev "$W" | awk '{print $3; exit}'; }
WAS=$(on); MOVED=
finish() {
  if [ -n "$MOVED" ] && [ "$(on)" != "$WAS" ]; then /usr/local/lib/phoenix-wifi-switch.sh "$WAS"; T "back on \"$(on)\""; fi
  systemctl start phoenix-wifi-follow.timer phoenix-wifi-rejoin.timer
}
trap finish EXIT; trap 'exit 1' TERM INT

watch_router() {   # watch_router <until epoch> <tag>
  local g; g=$(gw)
  ( while [ "$(date +%s)" -lt "$1" ]; do
      printf '%s %s\n' "$(date +%s)" "$(iw dev "$W" link | awk '/^Connected/{c=$3} /freq/{f=$2} /signal/{s=$2} END{print (c?c:"none"), f, s}')"; sleep 5
    done > "$D/link.$2.txt" ) &
  local side=$!
  while [ "$(date +%s)" -lt "$1" ]; do
    ping -D -O -i 1 -W 2 -w $(( $1 - $(date +%s) )) -I "$W" "$g" >> "$D/ping.$2.txt" 2>&1 || sleep 1
  done
  wait $side
}

if [ -z "${SECS:-}" ]; then
  # Not under a test run, nor while pages are being opened on the spare (at most until 06:30).
  while :; do
    [ "$(date +%s)" -lt "$(date -d '06:30' +%s)" ] || { T "NOT RUN: the spare was in use until 06:30"; T DONE; exit 0; }
    a=$(cat /home/phoenix/phoenix/dev-server.log /home/phxpreview/preview.log 2>/dev/null | grep -aE '^ GET ' | grep -avcE '/api/')
    sleep 300
    b=$(cat /home/phoenix/phoenix/dev-server.log /home/phxpreview/preview.log 2>/dev/null | grep -aE '^ GET ' | grep -avcE '/api/')
    [ "$a" = "$b" ] && flock -n /home/phoenix/phoenix/test.lock true && break
    T "the spare is in use; waiting"
  done
  systemctl stop phoenix-wifi-follow.timer phoenix-wifi-rejoin.timer   # both would pull it off the extender; finish() starts them
  MOVED=1
  while [ "$(on)" != "$X" ] && [ "$(date +%s)" -lt "$END" ]; do
    /usr/local/lib/phoenix-wifi-switch.sh "$X"; [ "$(on)" = "$X" ] && break
    T "could not reach the router through \"$X\"; trying again in 5 minutes"; sleep 300
  done
  if [ "$(on)" != "$X" ]; then T "never got through on \"$X\""; T DONE; exit 0; fi
fi
T "watching the router through \"$(on)\" until $(date -d "@$END" +%H:%M:%S)"
watch_router "$END" extender
[ -z "$MOVED" ] || /usr/local/lib/phoenix-wifi-switch.sh "$DIRECT"
if [ -z "$MOVED" ] || [ "$(on)" = "$DIRECT" ]; then
  T "watching the router through \"$(on)\" for $CONTROL seconds"
  watch_router $(( $(date +%s) + CONTROL )) direct
else T "could not join \"$DIRECT\": no comparison"; fi
[ -z "$MOVED" ] || { [ "$(on)" = "$WAS" ] || /usr/local/lib/phoenix-wifi-switch.sh "$WAS"; T "back on \"$(on)\""; }

python3 - "$D" >> "$R" <<'PY'
import re, sys, time, os
D = sys.argv[1]
hm = lambda t: time.strftime("%H:%M:%S", time.localtime(t))
for tag, name in (("extender", "THROUGH THE EXTENDER"), ("direct", "STRAIGHT FROM THE ROUTER")):
    ok, miss, dup = [], [], 0
    if not os.path.exists(f"{D}/ping.{tag}.txt"): print(name, ": not measured"); continue
    for l in open(f"{D}/ping.{tag}.txt", errors="replace"):
        m = re.match(r"\[(\d+\.\d+)\]", l)
        if not m: continue
        t = float(m[1])
        if "DUP!" in l: dup += 1
        elif "time=" in l: ok.append((t, float(re.search(r"time=([\d.]+)", l)[1])))
        elif "no answer yet" in l or "nreachable" in l: miss.append(t)
    if not ok: print(name, ": the router never answered"); continue
    ms = sorted(v for _, v in ok); q = lambda p: ms[min(len(ms) - 1, int(len(ms) * p))]
    # A drop = 10 seconds or more with no reply at all.
    link = [l.split() for l in open(f"{D}/link.{tag}.txt")] if os.path.exists(f"{D}/link.{tag}.txt") else []
    ts = [t for t, _ in ok]
    if link: ts = [min(ts[0], float(link[0][0]))] + ts + [max(ts[-1], float(link[-1][0]))]   # a drop at either end counts too
    gaps = [(a, b) for a, b in zip(ts, ts[1:]) if b - a >= 10]
    print(f"{name}: {len(ok)} replies, {len(miss)} missed, {dup} arrived twice; typical {q(.5):.0f} ms, 95% under {q(.95):.0f} ms, slowest {ms[-1]:.0f} ms, over 500 ms: {sum(v > 500 for v in ms)}")
    print(f"  drops of 10 s or more: {len(gaps)}, total {sum(b - a for a, b in gaps):.0f} s")
    for a, b in gaps:
        s = [x for x in link if a <= float(x[0]) <= b]; j = sum(len(x) > 1 and x[1] != "none" for x in s)
        print(f"    {hm(a)} to {hm(b)} ({b - a:.0f} s): the spare was still joined to the Wi-Fi in {j} of {len(s)} looks")
    sig = [float(x[3]) for x in link if len(x) > 3]
    if sig: print(f"  Wi-Fi signal at the spare: {min(sig):.0f} to {max(sig):.0f} dBm")
PY
T DONE
