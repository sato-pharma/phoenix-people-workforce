#!/bin/bash
# phoenix-self-heal - the spare brings ITSELF back when it freezes, so nobody ever types at its keyboard.
# Owner, 18 Dec 2026 ~18:06 Cairo: "you automate doing this." (after the spare answered ping but refused SSH from 15:31).
# Source: ~/.claude/scripts/spare-self-heal.sh on the main laptop. Run as root ON THE SPARE; safe to run again at any time.
# Installed automatically: spare-self-heal-ensure.ps1 (called by the 10-minute "Phoenix Spare Dev Server Follows" task)
# sends this file whenever its copy on the spare differs, and runs it with sudo. By hand:
#     scp spare-self-heal.sh phoenix-spare:/tmp/ && ssh phoenix-spare 'sudo bash /tmp/spare-self-heal.sh'
#
# WHAT WENT WRONG (18 Dec, 15:31-18:12): the spare answered ping but every TCP port (22 SSH, 3000 the dev server) TIMED OUT.
# It was NOT frozen (first read as a memory freeze, and that was wrong): the spare's own fail2ban had banned the main
# laptop's address on the iPhone hotspot for a WEEK (its "recidive" jail, after three one-hour bans that day), and the
# hotspot was missing from its never-ban list. The heal rung below now puts whatever network the spare is on on that
# list every minute, and lifts any ban on an address in it. The Wi-Fi self-repair saw the router answering, so it never
# acted. The other layers guard against a real freeze, cheapest first:
#
#  1. earlyoom - stops the freeze BEFORE it happens: when free memory AND free swap both fall under their floor, it ends
#     the biggest node process (the dev server; systemd and the 10-minute follower start it again) instead of letting the
#     whole spare thrash. sshd, systemd and journald are never chosen.
#  2. sshd is protected - it takes -1000 for itself and gives every command back the score it was STARTED with, so its
#     unit must never carry OOMScoreAdjust=-1000: with it, every command sent over ssh was beyond the guard, and on
#     25 Dec 2026 a 22 GB test took the whole spare down while earlyoom found nothing to end. MemoryMin stays.
#  3. phoenix-ssh-heal, every minute - reads SSH's own greeting from 127.0.0.1:22. No greeting: restart ssh at once; still
#     none 5 minutes in a row: restart the spare, at most once an hour and never in its first 15 minutes (the hourly
#     limit is SHARED with the Wi-Fi self-repair's restart, so the two never restart it twice). Every miss logs the
#     memory, swap and the biggest processes to /var/log/phoenix-ssh-heal.log, so the next freeze names its cause.
#  4. The last floor, for a freeze so deep that nothing above can run: the hardware watchdog (systemd RuntimeWatchdogSec,
#     when the laptop has one) restarts it when systemd itself stops answering for 2 minutes, and the kernel restarts
#     10 s after a panic or a soft lockup.
# Never reboots while it installs. Never prints a password. Test the heal rung: DRY=1 FAKE_MISS=1 /usr/local/lib/phoenix-ssh-heal.sh
set -u
[ "$(id -u)" = 0 ] || { echo "Run it with sudo:  sudo bash $0"; exit 1; }
SELF=$(readlink -f "$0")
D=/usr/local/lib/phoenix-self-heal
mkdir -p "$D" /var/lib/phoenix-self-heal
say() { echo "self-heal: $*"; }

# 0. Keep a copy of this installer: its checksum is how the main laptop knows the spare is current.
[ "$SELF" != "$D/install.sh" ] && tr -d '\r' < "$SELF" > "$D/install.sh" && chmod 755 "$D/install.sh"

# 1. earlyoom
if ! command -v earlyoom >/dev/null 2>&1; then
  say "installing earlyoom"
  DEBIAN_FRONTEND=noninteractive timeout 300 apt-get install -y -q earlyoom >/dev/null 2>&1 \
    || { timeout 300 apt-get update -q >/dev/null 2>&1; DEBIAN_FRONTEND=noninteractive timeout 300 apt-get install -y -q earlyoom >/dev/null 2>&1; }
fi
if command -v earlyoom >/dev/null 2>&1; then
  WANT='EARLYOOM_ARGS="-m 6 -s 10 -r 3600 --prefer ^(node|MainThread|next-server.*)$ --avoid ^(sshd|sshd-session|systemd|systemd-.*|journald|init|earlyoom)$"'
  if [ "$(grep '^EARLYOOM_ARGS=' /etc/default/earlyoom 2>/dev/null)" != "$WANT" ]; then
    printf '# Phoenix self-heal (2026-12-18): end the biggest node process before the spare thrashes.\n%s\n' "$WANT" > /etc/default/earlyoom
    systemctl restart earlyoom
  fi
  systemctl enable --now earlyoom >/dev/null 2>&1
  say "earlyoom $(systemctl is-active earlyoom)"
else
  say "earlyoom could NOT be installed (no internet?) - the other three layers still apply; the next run tries again"
fi

# 2. Protect sshd
SSHU=ssh.service; systemctl cat ssh.service >/dev/null 2>&1 || SSHU=sshd.service
mkdir -p "/etc/systemd/system/$SSHU.d"
printf '# Phoenix self-heal (2026-12-18): the one door in is the last thing a memory squeeze takes.\n[Service]\nMemoryMin=64M\nRestart=always\nRestartSec=3\n' > "/etc/systemd/system/$SSHU.d/phoenix-protect.conf"

# 3a. Telegram (owner, 18 Dec 2026: "make the spare's self-heal ping my Telegram when it acts"). Found the way
# spare-disk-health.sh finds him: the standing admin email -> hr_id -> a CONNECTED telegram_connections row, with the
# bot token and Supabase settings from the dev server's own .env.local (production). Telegram only, never email.
#   tell.sh KEY "text"        - sends in the background; the same KEY is sent at most once in 30 minutes
#   tell.sh --now KEY "text"  - waits for the send (used just before a restart, which would cut it off)
#   DRY=1 tell.sh KEY "text"  - writes what it would send to the log and sends nothing
cat > "$D/tell.sh" <<'TELL'
#!/bin/bash
set -u
LOG=/var/log/phoenix-ssh-heal.log
L() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"; }
now=0; [ "${1:-}" = --now ] && { now=1; shift; }
KEY=$(printf '%s' "${1:-x}" | tr -c 'A-Za-z0-9._-' '_'); TEXT="Phoenix spare, self-heal ($(date '+%H:%M') Cairo): ${2:-}"
SEEN=/var/lib/phoenix-self-heal/told.$KEY
if [ -f "$SEEN" ] && [ $(( $(date +%s) - $(stat -c %Y "$SEEN") )) -lt 1800 ]; then exit 0; fi
if [ "${DRY:-}" = 1 ]; then L "DRY: would tell Telegram: $TEXT"; exit 0; fi
touch "$SEEN"
send() {
  ENVF=/home/phoenix/phoenix/phoenix-workforce/.env.local
  envv() { grep -E "^$1=" "$ENVF" | head -1 | cut -d= -f2- | sed -e 's/\r$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"; }
  TOKEN=$(envv TELEGRAM_BOT_TOKEN); URL=$(envv NEXT_PUBLIC_SUPABASE_URL); SKEY=$(envv SUPABASE_SERVICE_ROLE_KEY)
  [ -n "$TOKEN" ] && [ -n "$URL" ] && [ -n "$SKEY" ] || { L "Telegram NOT sent: settings missing in .env.local"; return; }
  sb() { curl -fsS -m 20 -A phoenix-watch/1.0 -H "apikey: $SKEY" -H "Authorization: Bearer $SKEY" "${URL%/}/rest/v1/$1"; }
  HR=$(sb 'employees?select=hr_id&work_email=ilike.omar.anwar@satopharma.com&limit=1' | grep -o '"hr_id":"[^"]*"' | head -1 | cut -d'"' -f4)
  [ -n "$HR" ] || { L "Telegram NOT sent: the standing admin email matched no employee (or production did not answer)"; return; }
  CHATS=$(sb "telegram_connections?select=telegram_chat_id&status=eq.connected&hr_id=ilike.$HR" | grep -oE '"telegram_chat_id":"?-?[0-9]+' | grep -oE -- '-?[0-9]+$')
  [ -n "$CHATS" ] || { L "Telegram NOT sent: no connected chat"; return; }
  sent=0; for c in $CHATS; do curl -fsS -m 20 -o /dev/null "https://api.telegram.org/bot$TOKEN/sendMessage" --data-urlencode "chat_id=$c" --data-urlencode "text=$TEXT" --data-urlencode disable_web_page_preview=true && sent=1; done
  L "Telegram $([ $sent = 1 ] && echo sent || echo FAILED): $TEXT"
}
( send ) >/dev/null 2>&1 & p=$!
if [ $now = 1 ]; then for _ in $(seq 1 45); do kill -0 "$p" 2>/dev/null || break; sleep 1; done; kill "$p" 2>/dev/null; fi
exit 0
TELL
chmod 755 "$D/tell.sh"
rm -f "$D/earlyoom-told.sh"   # earlyoom runs sandboxed (no network, no home): the heal rung reads its log instead

# 3b. The every-minute heal rung
cat > /usr/local/lib/phoenix-ssh-heal.sh <<'HEAL'
#!/bin/bash
# Every minute, root, timer phoenix-ssh-heal. Installed by /usr/local/lib/phoenix-self-heal/install.sh
# (source ~/.claude/scripts/spare-self-heal.sh on the main laptop). Reads SSH's greeting from 127.0.0.1:22.
set -u
LOG=/var/log/phoenix-ssh-heal.log
STATE=/run/phoenix-ssh-heal.misses
STAMP=/var/lib/phoenix-wifi-rejoin.last-reboot   # SHARED with the Wi-Fi self-repair: one restart an hour between them
L() { printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG"; }
T=/usr/local/lib/phoenix-self-heal/tell.sh
BACK=/var/lib/phoenix-self-heal/restarted-by-heal   # survives the restart, so the next boot can say it is back
greeting() { timeout 8 bash -c 'exec 3<>/dev/tcp/127.0.0.1/22 && head -c 8 <&3' 2>/dev/null; }
SSHU=ssh.service; systemctl cat ssh.service >/dev/null 2>&1 || SSHU=sshd.service

# THE NETWORK THE SPARE IS ON IS NEVER BANNED (18 Dec 2026). fail2ban banned the main laptop (172.20.10.4, the iPhone
# hotspot) at 12:30, 14:00 and 15:30; the third ban was its one-week "recidive" ban. A ban drops every connection but
# ping, so for 2 h 40 min it looked exactly like a frozen spare. The spare only ever joins the owner's own networks
# (home, the work Wi-Fi, his hotspot), so whichever Wi-Fi subnet it is on now goes on the never-ban list, and any ban
# already on an address in it is lifted.
J=/etc/fail2ban/jail.d/phoenix.local
ip2n() { local IFS=.; set -- $1; echo $(( ($1 << 24) + ($2 << 16) + ($3 << 8) + $4 )); }
if [ -f "$J" ] && command -v fail2ban-client >/dev/null 2>&1 && systemctl is-active -q fail2ban; then
  for net in $(ip -4 route show scope link proto kernel 2>/dev/null | awk '$1 ~ /\// && $3 ~ /^wl/ {print $1}'); do
    esc=$(printf '%s' "$net" | sed 's/[.]/\\./g')
    if ! grep -qE "^ignoreip.*[[:space:]]$esc([[:space:]]|$)" "$J"; then
      if [ "${DRY:-}" = 1 ]; then L "DRY: would add $net to fail2ban's never-ban list"
      else sed -i -E "0,/^ignoreip[[:space:]]*=/{s#^(ignoreip[[:space:]]*=.*)\$#\\1 $net#}" "$J"; fail2ban-client reload >/dev/null 2>&1
        L "the spare's own network $net added to fail2ban's never-ban list"
        "$T" "net-$net" "the network it is on now ($net) was not on its break-in guard's never-ban list, so it added it. Your laptops on this network can no longer be locked out."; fi
    fi
    base=$(ip2n "${net%/*}"); bits=${net#*/}; mask=$(( (0xFFFFFFFF << (32 - bits)) & 0xFFFFFFFF ))
    for jail in $(fail2ban-client status 2>/dev/null | sed -n 's/.*Jail list:[[:space:]]*//p' | tr -d ','); do
      for ip in $(fail2ban-client get "$jail" banip 2>/dev/null | tr ' ,' '\n\n' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$'); do
        if [ $(( $(ip2n "$ip") & mask )) -eq $(( base & mask )) ]; then
          if [ "${DRY:-}" = 1 ]; then L "DRY: would lift $jail's ban on $ip (on the spare's own network $net)"
          else fail2ban-client set "$jail" unbanip "$ip" >/dev/null 2>&1; L "lifted $jail's ban on $ip (on the spare's own network $net)"
            "$T" "ban-$ip" "its break-in guard had banned $ip, a machine on your own network ($net), so SSH and localhost:3000 were shut to it. The ban is lifted."; fi
        fi
      done
    done
  done
fi

# What earlyoom ended since the last minute (it runs sandboxed, so it cannot send anything itself).
killed=$(journalctl -u earlyoom -q --no-pager -o cat --cursor-file=/var/lib/phoenix-self-heal/earlyoom.cursor 2>/dev/null | grep -iE 'sending SIG(TERM|KILL)' | sed -nE 's/.*process ([0-9]+).*"([^"]+)".*/\2 (pid \1)/p' | sort -u | tr '\n' ' ')
[ -n "$killed" ] && { L "earlyoom ended: $killed"; "$T" "earlyoom" "memory ran out, so it ended $killed instead of letting the spare freeze. The dev server starts again by itself within 10 minutes."; }

if [ "${FAKE_MISS:-}" != 1 ] && greeting | grep -q '^SSH-'; then
  m=$(cat "$STATE" 2>/dev/null || echo 0); [ "$m" -gt 0 ] && { L "SSH greets again after $m missed minute(s)"; [ "$m" -gt 1 ] && "$T" ssh-back "SSH is answering again after $m minutes."; }
  if [ -f "$BACK" ] && [ "${DRY:-}" != 1 ]; then rm -f "$BACK"; "$T" back "it restarted itself and is back: SSH answers again (up $(( $(cut -d. -f1 /proc/uptime) / 60 )) minutes)."; fi
  echo 0 > "$STATE"; exit 0
fi
m=$(( $(cat "$STATE" 2>/dev/null || echo 0) + 1 )); echo "$m" > "$STATE"
L "SSH gave no greeting (miss $m): $(awk '/MemAvailable/{a=int($2/1024)} /SwapFree/{s=int($2/1024)} END{print a" MB available, "s" MB swap free"}' /proc/meminfo); load $(cut -d' ' -f1-3 /proc/loadavg); biggest: $(ps -eo comm,rss --sort=-rss --no-headers | head -3 | awk '{printf "%s %d MB; ", $1, $2/1024}')"
if [ "$m" -ge 5 ]; then
  last=$(cat "$STAMP" 2>/dev/null || echo 0); now=$(date +%s)
  if [ $((now - last)) -ge 3600 ] && [ "$(cut -d. -f1 /proc/uptime)" -ge 900 ]; then
    [ "${DRY:-}" = 1 ] && { L "DRY: would restart the spare"; exit 0; }
    L "$m minutes without an SSH greeting after restarting ssh: restarting the spare"
    "$T" --now reboot "SSH has not answered for $m minutes even after restarting it, so it is restarting the spare now. You will get a line when it is back."
    echo "$now" > "$STAMP"; touch "$BACK"; sync; systemctl reboot; exit 0
  fi
fi
[ "${DRY:-}" = 1 ] && { L "DRY: would restart $SSHU"; exit 0; }
systemctl restart ssh.socket 2>/dev/null; systemctl restart "$SSHU"; sleep 3
if greeting | grep -q '^SSH-'; then L "SSH greets again after restarting $SSHU"; "$T" ssh-fixed "SSH stopped answering, so it restarted SSH, and SSH answers again."
else L "still no greeting after restarting $SSHU"; [ "$m" -eq 1 ] && "$T" ssh-down "SSH stopped answering and a restart of SSH did not bring it back. It tries again every minute and restarts the spare after 5 minutes."; fi
exit 0
HEAL
chmod 755 /usr/local/lib/phoenix-ssh-heal.sh
cat > /etc/systemd/system/phoenix-ssh-heal.service <<'UNIT'
[Unit]
Description=Phoenix: restart SSH (then the spare) when SSH stops greeting
[Service]
Type=oneshot
ExecStart=/usr/local/lib/phoenix-ssh-heal.sh
Nice=-10
OOMScoreAdjust=-1000
TimeoutStartSec=90
UNIT
cat > /etc/systemd/system/phoenix-ssh-heal.timer <<'UNIT'
[Unit]
Description=Phoenix: check SSH every minute
[Timer]
OnBootSec=3min
OnUnitActiveSec=1min
AccuracySec=10s
[Install]
WantedBy=timers.target
UNIT

# 4. The last floor
if ls /dev/watchdog* >/dev/null 2>&1; then
  mkdir -p /etc/systemd/system.conf.d
  printf '# Phoenix self-heal (2026-12-18): the hardware restarts the spare if systemd stops answering for 2 minutes.\n[Manager]\nRuntimeWatchdogSec=120s\nRebootWatchdogSec=5min\n' > /etc/systemd/system.conf.d/phoenix-watchdog.conf
  WD="hardware watchdog on ($(ls /dev/watchdog* | tr '\n' ' '))"
else WD="no hardware watchdog on this laptop (skipped)"; fi
printf '# Phoenix self-heal (2026-12-18): restart 10 s after a panic or a soft lockup instead of hanging for ever.\nkernel.panic = 10\nkernel.softlockup_panic = 1\n' > /etc/sysctl.d/90-phoenix-self-heal.conf
sysctl -q -p /etc/sysctl.d/90-phoenix-self-heal.conf

systemctl daemon-reload
systemctl daemon-reexec   # picks up the watchdog setting without a restart
systemctl restart "$SSHU" 2>/dev/null
systemctl enable --now phoenix-ssh-heal.timer >/dev/null 2>&1
say "ssh protected ($SSHU, its own score $(cat "/proc/$(systemctl show -p MainPID --value "$SSHU")/oom_score_adj" 2>/dev/null))"
say "heal timer $(systemctl is-active phoenix-ssh-heal.timer); SSH greets: $(timeout 8 bash -c 'exec 3<>/dev/tcp/127.0.0.1/22 && head -c 7 <&3' 2>/dev/null || echo NO)"
say "$WD; kernel.panic=$(sysctl -n kernel.panic) softlockup_panic=$(sysctl -n kernel.softlockup_panic)"
say "INSTALLED $(sha256sum "$D/install.sh" | cut -d' ' -f1)"
