---
name: a-spare-that-pings-but-refuses-ssh-is-a-fail2ban-ban
description: "18 Dec 2026 - spare answered ping while SSH and :3000 timed out for 2h40; it was the spare's own fail2ban week-long \"recidive\" ban on the main laptop, not a freeze. Self-heal now auto-installed."
metadata:
  node_type: memory
  type: project
  originSessionId: 118411a5-1dc1-4ba6-8678-20bda5add9d7
  modified: 2026-12-18T16:24:31.684Z
---

On 18 Dec 2026 (15:31-18:12 Cairo), the spare laptop answered ping at 172.20.10.2 on his iPhone hotspot. Meanwhile SSH (22) and the dev server (3000) TIMED OUT from the main laptop. I first called it a memory freeze, and that was wrong.

**What it really was:** the spare's own fail2ban.
- It banned 172.20.10.4, the main laptop, at 12:30, 14:00 and 15:30.
- The third ban fired the `recidive` jail, which bans for **1 week**.
- The ban action is ufw. It drops TCP but lets ping through, so the spare looks frozen.
- The cause: `/etc/fail2ban/jail.d/phoenix.local` `ignoreip` did not list the hotspot subnet 172.20.10.0/28. Its jail runs `mode = aggressive`.
- Another session added the subnet and ran `unban --all` at 18:13.
- He had also restarted the spare at ~17:46. The ban survived the restart, because fail2ban restores bans from its database.

**Why:** that one wrong diagnosis cost him a power-button restart and a "go to its keyboard" request. He answered "you automate doing this."

**How to apply:**
- Ping answers but every TCP port times out: read `fail2ban.log` "Ban" lines before saying "frozen" or "off". Reach the spare from another address, or wait for the self-heal.
- The self-heal fixes it by itself now:
  - The installer is `~/.claude/scripts/spare-self-heal.sh`.
  - It is installed and kept current by `spare-self-heal-ensure.ps1`, called at the start of `spare-follow-production.ps1` every 10 minutes. Log: `~/.claude/logs/spare-self-heal.log`.
  - Every minute, on the spare (`phoenix-ssh-heal.timer`, log `/var/log/phoenix-ssh-heal.log`), it:
    - puts the current Wi-Fi subnet on fail2ban's never-ban list;
    - lifts any ban on an address in that subnet;
    - restarts ssh if it stops greeting on 127.0.0.1:22;
    - restarts the spare after 5 minutes without a greeting. That restart is at most once an hour, and the hourly stamp is shared with the Wi-Fi self-repair.
  - It also installed earlyoom (`--prefer` node), set OOMScoreAdjust=-1000 on ssh.service, and set kernel.panic=10 and softlockup_panic=1.
  - The spare has no hardware watchdog, so that step was skipped.
- Every action messages his Telegram (owner 18 Dec: "make the spare's self-heal ping my Telegram when it acts"): `/usr/local/lib/phoenix-self-heal/tell.sh KEY text`, the same KEY at most once in 30 min, chat found like spare-disk-health.sh. earlyoom runs sandboxed (no network), so the heal rung reads its journal for kills. Test message sent 18:30.
- `spare-netfix.sh` runs `phoenix/self-heal.sh` from the USB stick when the stick carries it.

Related: [[when-he-says-do-it-claude-does-it-from-the-code]]
