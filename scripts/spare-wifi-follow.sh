#!/bin/bash
# INSTALLER, run ON THE SPARE as root, fed on stdin from the main laptop (Git Bash):
#   ssh phoenix-spare "tr -d '\r' | sudo bash -s" < ~/.claude/scripts/spare-wifi-follow.sh
# Owner, 2026-12-24: "Make it follow" - the home spare follows the main laptop's Wi-Fi by itself.
# Off:  ssh phoenix-spare "sudo systemctl disable --now phoenix-wifi-follow.timer"      Log: /var/log/phoenix-wifi-follow.log
#
# Once a minute the spare asks "can I still see the main laptop?". Yes -> nothing happens, whatever the Wi-Fi is called.
# Gone for about 2 minutes -> it tries the OTHER networks it already knows and that are in range, strongest first, a few
# seconds each, and stays where it finds the laptop. Not found anywhere -> back to where it was, and it looks again after
# 5, 10, 20, then every 30 minutes (laptop asleep or out of the house). The main laptop's own Wi-Fi is never touched.
# The laptop is recognised by its SSH HOST KEY, never by an address or a name.
# It cannot follow to a network the spare has never been given: that still takes spare-wifi-switch.ps1, once per network.
set -u
cat > /etc/phoenix-main-laptop.key <<'EOF'
AAAAC3NzaC1lZDI1NTE5AAAAIMeczjPzhiXYFekkUGv2KD98EjXBwX78xq0wD/jDGaRU
EOF

cat > /usr/local/lib/phoenix-wifi-follow.sh <<'EOF'
#!/bin/bash
# Runs ON THE SPARE as root, once a minute (phoenix-wifi-follow.timer). Source and the full account:
# ~/.claude/scripts/spare-wifi-follow.sh on the main laptop (owner, 2026-12-24).
# Test: DRY=1 FAKE_ABSENT=1  -> prints what a round would do, changes nothing.
#       FAKE_ABSENT=1        -> a REAL round now, as if the laptop were not on this network.
set -u
W=$(ls /sys/class/net | grep '^wl' | head -n1); [ -n "$W" ] || exit 0
LOG=/var/log/phoenix-wifi-follow.log
S=/run/phoenix-wifi-follow; mkdir -p "$S"
P=/etc/phoenix-wifi-prefer
KEY=$(head -n1 /etc/phoenix-main-laptop.key 2>/dev/null); [ -n "$KEY" ] || exit 0
exec 9>"$S/lock"; flock -n 9 || exit 0
L() { if [ -n "${DRY:-}" ]; then echo "DRY: $*"; else printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"; fi; }
cli() { wpa_cli -i "$W" "$@" 2>/dev/null; }
cliu() { wpa_cli -i "$W" "$@" 2>/dev/null | while IFS= read -r l; do printf '%b\n' "$l"; done; }   # decodes \xNN in names
now_on() { cliu status | sed -n 's/^ssid=//p'; }
addr() { ip -4 -o addr show "$W" 2>/dev/null | awk '{print $4; exit}'; }

in_use() {   # someone is talking to the spare over SSH on the address it has NOW (the tunnel speaks every 15 s)
  local a; a=$(addr); a=${a%/*}; [ -n "$a" ] || return 1
  ss -tnio state established "( sport = :22 )" 2>/dev/null | tr '\n' ' ' | sed 's/ \([0-9.]*:22 \)/\n\1/g' |
    awk -v a="$a:22" 'index($0,a)==1 && match($0,/lastrcv:[0-9]+/) && substr($0,RSTART+8,RLENGTH-8)+0<70000 {f=1} END{exit !f}'
}
laptop_here() {   # the laptop's own host key answers somewhere on this network
  local a hit; a=$(addr); [ -n "$a" ] || return 1
  if [ -s "$S/last-ip" ]; then
    timeout 5 ssh-keyscan -T 3 -t ed25519 "$(cat "$S/last-ip")" 2>/dev/null | grep -qF "$KEY" && return 0
  fi
  hit=$(python3 -c 'import ipaddress,sys
i=ipaddress.ip_interface(sys.argv[1]); n=i.network if i.network.prefixlen>=24 else ipaddress.ip_network(str(i.ip)+"/24",strict=False)
print("\n".join(str(h) for h in n.hosts() if h!=i.ip))' "$a" | timeout 15 ssh-keyscan -T 3 -t ed25519 -f - 2>/dev/null | grep -F "$KEY" | awk '{print $1; exit}')
  [ -n "$hit" ] || return 1
  echo "$hit" > "$S/last-ip"; return 0
}
join() {   # join <id> <name>: 0 once on it with an address and a router that answers
  local gw
  cli select_network "$1" >/dev/null
  for _ in $(seq 1 20); do [ "$(now_on)" = "$2" ] && cli status | grep -q '^wpa_state=COMPLETED' && break; sleep 1; done
  [ "$(now_on)" = "$2" ] || return 1
  networkctl reconfigure "$W"; sleep 3
  for _ in $(seq 1 12); do
    gw=$(ip -4 route show default dev "$W" 2>/dev/null | awk '{print $3; exit}')
    [ -n "$gw" ] && ping -c 1 -W 2 -I "$W" "$gw" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

if [ -z "${FAKE_ABSENT:-}" ]; then
  if in_use || laptop_here; then
    [ -s "$S/absent-since" ] && [ -s "$S/rounds" ] && L "the laptop is back within reach on \"$(now_on)\""
    rm -f "$S/absent-since" "$S/rounds" "$S/next"; exit 0
  fi
  now=$(date +%s)
  [ -s "$S/absent-since" ] || { echo "$now" > "$S/absent-since"; exit 0; }
  [ $((now - $(cat "$S/absent-since"))) -ge 100 ] || exit 0
  [ "$now" -ge "$(cat "$S/next" 2>/dev/null || echo 0)" ] || exit 0
fi
# Never under the night jobs, nor while the hand switch is moving the spare.
for u in phoenix-page-check phoenix-role-check phoenix-dev-nightly phoenix-clean-up phoenix-disk-health; do
  case "$(systemctl is-active "$u.service")" in active|activating) exit 0;; esac
done
pgrep -f /usr/local/lib/phoenix-wifi-switch.sh >/dev/null && exit 0
cli ping >/dev/null || exit 0

was=$(now_on)
cli scan >/dev/null; sleep 5
cliu scan_results | awk -F'\t' 'NR>1 && $5!=""{print $5"\t"$3}' > "$S/seen"
cliu list_networks | awk -F'\t' 'NR>1{print $2"\t"$1}' > "$S/known"
was_id=$(awk -F'\t' -v s="$was" '$1==s{print $2; exit}' "$S/known")
awk -F'\t' -v was="$was" 'NR==FNR{if(!($1 in b)||$2+0>b[$1])b[$1]=$2+0; next} ($1 in b)&&$1!=was{print b[$1]"\t"$2"\t"$1}' "$S/seen" "$S/known" | sort -rn > "$S/try"
rounds=$(( $(cat "$S/rounds" 2>/dev/null || echo 0) + 1 ))
case $rounds in 1) w=5;; 2) w=10;; 3) w=20;; *) w=30;; esac
if [ -n "${DRY:-}" ]; then
  L "on \"$was\" (network $was_id), would try: $(awk -F'\t' '{printf "%s (%s dBm); ",$3,$1}' "$S/try")"; exit 0
fi
[ -n "${FAKE_ABSENT:-}" ] || { echo "$rounds" > "$S/rounds"; echo $(( $(date +%s) + w * 60 )) > "$S/next"; }
if [ ! -s "$S/try" ]; then L "the laptop is not on \"$was\" and no other known network is in range; next look in $w minutes"; exit 0; fi

# The once-a-minute router repair would restart the Wi-Fi under this; it comes back whatever ends this script
# (also ExecStopPost in the service).
trap 'systemctl start phoenix-wifi-rejoin.timer' EXIT
systemctl stop phoenix-wifi-rejoin.timer
L "the laptop is not on \"$was\": looking on $(awk -F'\t' '{printf "\"%s\" (%s dBm) ",$3,$1}' "$S/try")"
while IFS=$'\t' read -r dbm id name <&3; do
  if ! join "$id" "$name"; then L "  \"$name\": could not join it"; continue; fi
  for _ in 1 2; do
    if laptop_here; then
      printf '%s\n' "$name" > "$P"
      cut -f2 "$S/known" | while read -r n; do cli set_network "$n" priority 0 >/dev/null; done
      cli set_network "$id" priority 10 >/dev/null
      cli enable_network all >/dev/null
      iw dev "$W" set power_save off 2>/dev/null
      L "FOUND the laptop on \"$name\": staying here at $(addr) (was on \"$was\")"
      rm -f "$S/absent-since" "$S/rounds" "$S/next"; exit 0
    fi
    sleep 2
  done
  L "  \"$name\": the laptop is not there"
done 3< "$S/try"
[ -n "$was_id" ] && { join "$was_id" "$was" || L "  going back to \"$was\": it did not answer yet; the self-repair takes it from here"; }
cli enable_network all >/dev/null
iw dev "$W" set power_save off 2>/dev/null
L "not found on any known network; back on \"$(now_on)\" at $(addr), next look in $w minutes"
exit 0
EOF
chmod 755 /usr/local/lib/phoenix-wifi-follow.sh

cat > /etc/systemd/system/phoenix-wifi-follow.service <<'EOF'
[Unit]
Description=Phoenix: the spare follows the main laptop's Wi-Fi (owner, 2026-12-24)
[Service]
Type=oneshot
ExecStart=/bin/bash /usr/local/lib/phoenix-wifi-follow.sh
ExecStopPost=/bin/systemctl start phoenix-wifi-rejoin.timer
TimeoutStartSec=600
EOF
cat > /etc/systemd/system/phoenix-wifi-follow.timer <<'EOF'
[Unit]
Description=Phoenix: look for the main laptop once a minute
[Timer]
OnBootSec=4min
OnUnitActiveSec=1min
AccuracySec=5s
[Install]
WantedBy=timers.target
EOF
bash -n /usr/local/lib/phoenix-wifi-follow.sh && systemctl daemon-reload && echo "INSTALLED (timer not started: systemctl enable --now phoenix-wifi-follow.timer)"
