---
name: the-spare-no-longer-joins-the-tcl-tablet
description: "20 Dec 2026 23:42 Cairo, his \"Stop it joining TCL\" - \"TCL TAB10 LTE Gen2\" removed from the spare's saved Wi-Fi (netplan + live wpa_supplicant, no reconnect); 23:03-23:36 the spare had hidden on TCL while the laptop sat on the iPhone."
metadata:
  node_type: memory
  type: project
  originSessionId: a3b18768-43a2-4a48-8f62-eca503cce880
  modified: 2026-12-20T21:45:10.762Z
---

**What happened (20 Dec 2026):** at 23:02 the spare lost "Omar’s iPhone" hotspot, failed 3 rejoins, and at 23:03:49
joined "TCL TAB10 LTE Gen2" (the tablet's hotspot), which it had saved since 22:03. The laptop stayed on the iPhone,
so for 33 minutes nothing could reach the spare. The AEGIS session guessed "back on the home Wi-Fi" — wrong; the
spare's journal (`journalctl -b | grep "Trying to associate"`) showed TCL. At 23:36 TCL's beacon dropped and the spare
returned to the iPhone. wpa_supplicant never moves back to a better network on its own.

**The change (his words: "Stop it joining TCL"):**
- Removed TCL from `/etc/netplan/60-phoenix-wifi.yaml` (backup beside it: `.before-20261220-no-tcl`), ran
  `netplan generate`, and `wpa_cli -i wlo1 remove_network <id>` on the live supplicant — no Wi-Fi restart, the spare
  never dropped. `netplan apply` is avoided on purpose (wifi-join v3: it left the card unmanaged on 23 Nov).
- Saved networks now: 605, WE05FB65_EXT, Omar’s iPhone, toka_EXT, Orange-DrAnwarGawish.
- The laptop already stopped auto-joining TCL earlier that evening (session b733b478, "Keep it on the iPhone").
- Netplan's networkd renderer holds no Wi-Fi priority, so the iPhone is not "first" — only TCL is gone. A drop to the
  home Wi-Fi is still possible; `spare-wifi-switch` and the tunnel's finder look for it there.

**Loose end, not touched:** ufw allows SSH from `100.96.236.0/24` (no comment), while TCL gave the spare `10.96.236.x`
(the self-heal put 10.96.236.0/24 on fail2ban's never-ban list at 22:13). Likely a typo for the TCL subnet; moot now.

**How to apply:** spare unreachable while ping to its last address fails → read its Wi-Fi journal for the SSID it
joined before guessing. To join TCL again on purpose: `sudo wifi-join` on the spare with that name.

Related: [[a-spare-that-pings-but-refuses-ssh-is-a-fail2ban-ban]]
