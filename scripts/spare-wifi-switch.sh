#!/bin/bash
# Runs ON THE SPARE as root, fed on stdin by ~/.claude/scripts/spare-wifi-switch.ps1 on the main laptop.
# Owner, 2026-12-07: "i am in home but on a different network i want to connect the home spare to this network".
# It teaches the spare one more Wi-Fi network and moves it there, keeping every network it already knew.
#  1. Looks for the new network from where the spare sits. Not in range -> RESULT not-visible, nothing changed.
#  2. Adds it to /etc/netplan/60-phoenix-wifi.yaml (a dated copy of the old file is kept beside it). No `netplan apply`
#     (23 Nov: it left the card unmanaged) - `netplan generate` only.
#  3. Installs two helpers:
#       /usr/local/lib/phoenix-wifi-prefer.sh  - run after every start of the Wi-Fi service: the network named in
#           /etc/phoenix-wifi-prefer is chosen whenever it is in range (netplan has no "preferred network" setting, and
#           with two known networks in range the spare would otherwise keep the stronger one). Out of range -> any
#           other known network, as before.
#       /usr/local/lib/phoenix-wifi-switch.sh "<name>" - the move itself, with its own way back: no router answering
#           on the new network after 90 s -> the spare returns to the network it was on. Log: /var/log/phoenix-wifi-switch.log
#  4. Starts the move 4 seconds later, detached - the SSH session that asked for it dies with the old network.
# The two __PLACEHOLDERS__ are filled by the caller. The password arrives base64 and is never printed.
set -u
SSID='__SSID__'
KEY_B64='__KEY_B64__'
W=$(ls /sys/class/net | grep '^wl' | head -n1)
[ -n "$W" ] || { echo "RESULT no-wifi-card"; exit 0; }
F=/etc/netplan/60-phoenix-wifi.yaml
cli() { wpa_cli -i "$W" "$@" 2>/dev/null; }
# wpa_cli writes a non-ASCII Wi-Fi name as \xNN escapes (18 Dec 2026: "Omar\xe2\x80\x99s iPhone" never matched the
# hotspot's curly apostrophe, so the spare called it not-visible). Every NAME comparison reads through cliu, which decodes them.
cliu() { wpa_cli -i "$W" "$@" 2>/dev/null | while IFS= read -r l; do printf '%b\n' "$l"; done; }

echo "HOST $(hostname) card=$W $(uptime -p)"
# Everything below talks to the Wi-Fi service through wpa_cli; without it nothing here can work, so say so and stop.
cli ping >/dev/null || { echo "RESULT no-wpa-control $(systemctl is-active "netplan-wpa-$W.service")"; exit 0; }
echo "NOW $(cli status | grep -E '^(ssid|wpa_state|ip_address)=' | tr '\n' ' ')"
echo "KNOWN $(cliu list_networks | awk -F'\t' 'NR>1{printf "%s; ", $2}')"
cli scan >/dev/null; sleep 6
echo "IN-RANGE $(cliu scan_results | awk -F'\t' 'NR>1 && $5!=""{print $5" ("$3")"}' | sort -u | tr '\n' ';')"
SEEN=$(cliu scan_results | awk -F'\t' -v s="$SSID" '$5==s{print $3}' | sort -n | tail -1)
if [ -z "$SEEN" ]; then echo "RESULT not-visible"; exit 0; fi
echo "SEEN $SSID at $SEEN dBm"

if [ "$(cliu status | sed -n 's/^ssid=//p')" = "$SSID" ]; then echo "RESULT already-there"; exit 0; fi

[ -f "$F" ] || { echo "RESULT no-netplan-file"; exit 0; }
cp -p "$F" "$F.last-good"; cp -p "$F" "$F.before-$(date +%Y%m%d-%H%M%S)"
export SSID KEY_B64 W F
python3 - <<'PY' || { cp -p "$F.last-good" "$F"; echo "RESULT could-not-write-settings"; exit 0; }
import os, base64, yaml
f, w, s = os.environ["F"], os.environ["W"], os.environ["SSID"]
key = base64.b64decode(os.environ["KEY_B64"]).decode()
d = yaml.safe_load(open(f)) or {}
net = d.setdefault("network", {}); net.setdefault("version", 2)
card = net.setdefault("wifis", {}).setdefault(w, {}); card.setdefault("dhcp4", True)
ap = card.setdefault("access-points", {})
had = s in ap
ap[s] = {"password": key}
os.umask(0o077)
open(f, "w").write(yaml.safe_dump(d, default_flow_style=False, sort_keys=False))
print("NETPLAN " + ("updated " if had else "added ") + s + "; the spare knows: " + ", ".join(ap.keys()))
PY
chmod 600 "$F"
if ! netplan generate 2>/tmp/wifi-switch.err; then
  cp -p "$F.last-good" "$F"; netplan generate 2>/dev/null
  echo "RESULT netplan-refused $(sed -E 's/(password).*/\1 <hidden>/I' /tmp/wifi-switch.err | tail -2 | tr '\n' ' ')"; exit 0
fi

cat > /usr/local/lib/phoenix-wifi-prefer.sh <<'EOF'
#!/bin/bash
# Runs ON THE SPARE as root after every start of the Wi-Fi service (phoenix-wifi-prefer.service, wanted by netplan-wpa-<card>).
# Source: ~/.claude/scripts/spare-wifi-switch.sh on the main laptop (owner, 2026-12-07).
# The Wi-Fi named on the first line of /etc/phoenix-wifi-prefer is chosen whenever it is in range; when it is not, the
# spare uses any other network it knows, exactly as before. No file, or a name the spare does not know -> does nothing.
set -u
W=$(ls /sys/class/net | grep '^wl' | head -n1); [ -n "$W" ] || exit 0
S=$(head -n1 /etc/phoenix-wifi-prefer 2>/dev/null); [ -n "$S" ] || exit 0
cli() { wpa_cli -i "$W" "$@" 2>/dev/null; }
# wpa_cli writes a non-ASCII Wi-Fi name as \xNN escapes (18 Dec 2026: "Omar\xe2\x80\x99s iPhone" never matched the
# hotspot's curly apostrophe, so the spare called it not-visible). Every NAME comparison reads through cliu, which decodes them.
cliu() { wpa_cli -i "$W" "$@" 2>/dev/null | while IFS= read -r l; do printf '%b\n' "$l"; done; }
for _ in $(seq 1 20); do cli ping >/dev/null && break; sleep 1; done
id=$(cliu list_networks | awk -F'\t' -v s="$S" '$2==s{print $1; exit}')
[ -n "$id" ] || exit 0
cli set_network "$id" priority 10 >/dev/null
[ "$(cliu status | sed -n 's/^ssid=//p')" = "$S" ] || cli reassociate >/dev/null
exit 0
EOF
chmod 755 /usr/local/lib/phoenix-wifi-prefer.sh

cat > /usr/local/lib/phoenix-wifi-switch.sh <<'EOF'
#!/bin/bash
# Runs ON THE SPARE as root:  phoenix-wifi-switch.sh "<Wi-Fi name>"   (the network must already be in netplan).
# Source: ~/.claude/scripts/spare-wifi-switch.sh on the main laptop (owner, 2026-12-07).
# Moves the spare to that network and makes it the preferred one. No router answering there after 90 s -> the spare
# goes back to the network it was on and prefers that again. Log: /var/log/phoenix-wifi-switch.log
set -u
S="${1:?the Wi-Fi name}"
W=$(ls /sys/class/net | grep '^wl' | head -n1); [ -n "$W" ] || exit 1
LOG=/var/log/phoenix-wifi-switch.log
P=/etc/phoenix-wifi-prefer
L() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"; }
cli() { wpa_cli -i "$W" "$@" 2>/dev/null; }
# wpa_cli writes a non-ASCII Wi-Fi name as \xNN escapes (18 Dec 2026: "Omar\xe2\x80\x99s iPhone" never matched the
# hotspot's curly apostrophe, so the spare called it not-visible). Every NAME comparison reads through cliu, which decodes them.
cliu() { wpa_cli -i "$W" "$@" 2>/dev/null | while IFS= read -r l; do printf '%b\n' "$l"; done; }
now_on() { cliu status | sed -n 's/^ssid=//p'; }
joined() { [ "$(now_on)" = "$S" ] && cli status | grep -q '^wpa_state=COMPLETED'; }
old=$(head -n1 "$P" 2>/dev/null); was=$(now_on)
L "asked to move to \"$S\" (on \"${was:-nothing}\" now, preferring \"${old:-nothing}\")"
printf '%s\n' "$S" > "$P"
systemctl daemon-reload
systemctl restart "netplan-wpa-$W.service"
for _ in $(seq 1 20); do cli ping >/dev/null && break; sleep 1; done
id=$(cliu list_networks | awk -F'\t' -v s="$S" '$2==s{print $1; exit}')
if [ -z "$id" ]; then
  L "\"$S\" is not among the saved networks: nothing changed"
  if [ -n "$old" ]; then printf '%s\n' "$old" > "$P"; else rm -f "$P"; fi
  exit 1
fi
cli set_network "$id" priority 10 >/dev/null
cli select_network "$id" >/dev/null
ok=0; fresh=0; gw=
for _ in $(seq 1 45); do
  if joined; then
    # one clean request for an address on the new network: both networks number themselves 192.168.1.x
    [ "$fresh" = 0 ] && { networkctl reconfigure "$W"; fresh=1; sleep 3; }
    gw=$(ip -4 route show default dev "$W" 2>/dev/null | awk '{print $3; exit}')
    if [ -n "$gw" ] && ping -c 1 -W 2 -I "$W" "$gw" >/dev/null 2>&1; then ok=1; break; fi
  fi
  sleep 2
done
cli enable_network all >/dev/null   # select_network switched the others off; they stay known as the fallback
iw dev "$W" set power_save off 2>/dev/null
if [ "$ok" = 1 ]; then
  echo 0 > /run/phoenix-wifi-rejoin.misses 2>/dev/null; echo 0 > /run/phoenix-wifi-rejoin.total 2>/dev/null
  L "on \"$S\" at $(ip -4 -br addr show "$W" | awk '{print $3}'), router $gw answers"
  exit 0
fi
L "no router on \"$S\" after 90 s ($(cli status | grep -E '^(wpa_state|ssid)=' | tr '\n' ' ')): going back to \"${was:-the other network}\""
if [ -n "$was" ] && [ "$was" != "$S" ]; then printf '%s\n' "$was" > "$P"; elif [ -n "$old" ]; then printf '%s\n' "$old" > "$P"; else rm -f "$P"; fi
systemctl restart "netplan-wpa-$W.service"; networkctl reconfigure "$W"
for _ in $(seq 1 30); do
  gw=$(ip -4 route show default dev "$W" 2>/dev/null | awk '{print $3; exit}')
  [ -n "$gw" ] && ping -c 1 -W 2 -I "$W" "$gw" >/dev/null 2>&1 && { L "back on \"$(now_on)\" at $(ip -4 -br addr show "$W" | awk '{print $3}')"; exit 1; }
  sleep 2
done
L "not back on any network yet; the once-a-minute self-repair takes it from here"
exit 1
EOF
chmod 755 /usr/local/lib/phoenix-wifi-switch.sh

cat > /etc/systemd/system/phoenix-wifi-prefer.service <<EOF
[Unit]
Description=Phoenix: the spare chooses the Wi-Fi named in /etc/phoenix-wifi-prefer whenever it is in range
After=netplan-wpa-$W.service

[Service]
Type=oneshot
ExecStart=/usr/local/lib/phoenix-wifi-prefer.sh

[Install]
WantedBy=netplan-wpa-$W.service
EOF
systemctl daemon-reload
systemctl enable phoenix-wifi-prefer.service >/dev/null 2>&1 && echo "PREFER installed (runs after every start of netplan-wpa-$W)"
echo "FIREWALL $(ufw status 2>/dev/null | grep -E '(^| )22(/tcp)? ' | sed 's/  */ /g' | tr '\n' ';')"

if systemd-run --quiet --unit="phoenix-wifi-switch-$(date +%s)" --on-active=4 /usr/local/lib/phoenix-wifi-switch.sh "$SSID"; then
  echo "RESULT switch-scheduled"
else
  echo "RESULT could-not-schedule"
fi
exit 0
