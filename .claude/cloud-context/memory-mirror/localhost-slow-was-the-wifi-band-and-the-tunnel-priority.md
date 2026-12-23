---
name: localhost-slow-was-the-wifi-band-and-the-tunnel-priority
description: Slow localhost:3000 pages (23 Dec 2026) had two causes outside the app - both laptops on crowded 2.4 GHz Wi-Fi, and the tunnel's ssh below normal priority on a full processor; how to tell them apart in a minute
metadata:
  type: project
---

"fix the slow localhost pages" (his words, 23 Dec 2026 03:46 Cairo). The dev server was never the slow part: on the
spare itself `/api/healthz` took 0.014-0.019 s while the laptop waited 1-3 s, and the 3.2 MB `main-app.js` (sent on
every full page load, dev scripts are no-cache) took 0.3 s there and 4.9-11.3 s here.

1. **The Wi-Fi band.** Laptop and spare both sat on `WE05FB65_EXT` (2.4 GHz, channel 3) with every download. The same box
   has `WE05FB65_5G_EXT` (5 GHz) at -24 dBm. He chose "Move both now". Both are there since 04:07; ping between them went
   from about 300 ms to 8 ms. The laptop's profile is now automatic and first in order, the spare prefers it
   (`/etc/phoenix-wifi-prefer`), `spare-wifi.txt` names it, and `WE05FB65_EXT` stays saved on both as the fallback.
2. **The tunnel's priority.** The task "Phoenix Spare Tunnel" ran at Task Scheduler's default 7 (below normal) and its ssh
   inherited it: 0.06 s of processor in 84 s with the laptop at 100%. Raised live: healthz 0.03 s, `main-app.js` 0.55 s.
   Permanent: task priority 5, and `spare-tunnel.ps1` raises itself to Normal and the forward to AboveNormal. Copies:
   `spare-tunnel.ps1.bak-20261223-before-priority`, `task-phoenix-spare-tunnel.bak-20261223.xml`.

**The Wi-Fi box holds a rejoining machine back about 67 s, sometimes** (spare 00:42 and 03:07; the laptop's first try at
04:00 got no address in 45 s, the second had internet in 8 s). Give a Wi-Fi move at least 100 s before going back.

**How to apply:** localhost slow again? Time `/api/healthz` on the spare (`ssh phoenix-spare`) and here. Both slow = the
dev server. Only here slow = read the band (`netsh wlan show interfaces`), ping the spare, then the priority of the ssh
holding 3000. Both fast but one page drags = its data: read that page's line in the spare's `~/phoenix/dev-server.log`
(`application-code` is the wait for the production database over the home internet; Organogram took 8.1 s once while a
download ran and the line lost 10% of its packets). Never judge by full-page timings from a HIDDEN browser pane: they read
4-14 s here with every script delivered in half a second. Not measured: a full page load in a visible browser after the fix.
Same family as [[a-backgrounded-spare-run-hangs-on-ssh-without-dev-null]]; the move tool is
[[spare-wifi-switch-moves-the-home-spare-to-this-network]].
