---
name: spare-wifi-switch-moves-the-home-spare-to-this-network
description: "connect the home spare to this network" is one command on the main laptop — spare-wifi-switch.ps1; it hops the laptop's Wi-Fi for about a minute
metadata:
  type: reference
---

When the owner's laptop and the HOME spare (Ubuntu, `ssh phoenix-spare`) are on different Wi-Fi networks and he says
"connect the spare to this network" (his words, 7 Dec 2026 19:36 Cairo):

`& ~/.claude/scripts/spare-wifi-switch.ps1` — run from the laptop while it is on the network he wants.

- It reads that network's password from the laptop's own saved profile (never printed), hops the laptop to the Wi-Fi
  the spare is on, has the spare add the network and move, hops back, finds the spare and prints its Wi-Fi, internet
  and dev server. Every open session loses the internet for about a minute during the hop.
- Where it looks for the spare: `~/.claude/scripts/spare-wifi.txt` (the network it last moved the spare to), then
  `WE05FB65_EXT`, `WE05FB65_5G_EXT`, `WE05FB65`. `-Via <name>` names it outright.
- On the spare it installed `phoenix-wifi-prefer.service`: the Wi-Fi named in `/etc/phoenix-wifi-prefer` wins whenever
  it is in range (netplan has no such setting); the others stay known as the fallback. Log there:
  `/var/log/phoenix-wifi-switch.log`. Source of everything on the spare: `~/.claude/scripts/spare-wifi-switch.sh`.
- Run with the spare already on the laptop's network, it changes nothing and prints the same read.

State on 7 Dec 2026 20:00: the spare prefers `Orange-DrAnwarGawish` (signal -27 dBm where it sits; `WE05FB65_EXT` was
-84 dBm there, and its self-repair log showed the router dropping every few minutes). It knows 605, WE05FB65_EXT and
Orange-DrAnwarGawish. Both home networks number themselves 192.168.1.x, so the firewall's home rule covers both.

State on 8 Dec 2026 19:27: the spare prefers `WE05FB65_EXT` and is on it at 192.168.1.48, -37 dBm; Orange-DrAnwarGawish
was no longer in its scan at all (it had read -74 dBm at 19:22, then vanished), so the 7 Dec signal figures above no
longer describe where it sits. That evening he said "connect the home spare to the samentwork" with the laptop on
WE05FB65_EXT. Three things that run taught:

- **Read both ends first and again just before the hop.** The laptop changed network twice in four minutes (the
  extender dropped it at 19:22:08, he re-picked WE05FB65_EXT by hand at 19:23:44) and the spare moved ITSELF to
  WE05FB65_EXT at 19:23:57 when Orange faded. Both runs of the script found them already together and changed nothing.
  Who moved the laptop: `Microsoft-Windows-WLAN-AutoConfig/Operational`, events 8001/8003 ("user wants to establish a
  new connection" = a hand pick or `netsh wlan connect`; "disconnected by the driver" = the router dropped it).
- **Already together but the spare prefers the OTHER network = no hop needed**: over `ssh phoenix-spare`, write the
  name into `/etc/phoenix-wifi-prefer`, `wpa_cli set_network <id> priority 10` for it and `0` for the rest, and write
  the name into `spare-wifi.txt` here. Otherwise the next Wi-Fi restart pulls the spare back the moment the old one
  is in range. (The script itself does not do this in its "already answers" branch.)
- **localhost:3000 dead after the spare is back = look for a hung check.** `spare-tunnel.ps1`'s once-a-minute self-check
  (`ssh ... curl healthz`, no hard cap) hung from 7 Dec 23:03 to 8 Dec 19:26 on the old address and held the whole
  loop: no `-L` ssh, no log line, task still "Running". Stopping that one ssh (the one whose command line ends in
  `healthz` and names the old address) let the loop reconnect in 15 s. Same fault as 28 Nov; the keep-alives added
  then did not close it. **Closed 8 Dec 19:30 on his word** ("put a hard time limit on the self-check in
  spare-tunnel.ps1"): the check now runs through `AskCapped` (a child ssh ended after 45 s home / 60 s office, one log
  line when it fires). Proven on the file's own functions: 200 in 0.3 s; a 120 s call ended at 5 s, no ssh left. The
  office branch was rebuilt the same way but could NOT be exercised from home - first evening in the office, read
  `spare-tunnel.log` for it. Copy before the change: `spare-tunnel.ps1.bak-20261208-before-check-cap`. A changed
  tunnel script runs only after the task "Phoenix Spare Tunnel" is restarted AND the old `-L` ssh is ended (it
  survives the task stop and holds port 3000 against the new loop).

**How to apply:** he did not answer which route to take when asked (he answered "dr anwar", the network's name), so
the hop was my choice — say in one line that the internet drops for a minute before running it. Related:
[[when-he-says-do-it-claude-does-it-from-the-code]].

State on 21 Dec 2026 01:48 Cairo: he said "make spare back to home wifi" after moving the LAPTOP by hand from Omar's
iPhone to WE05FB65_EXT at 01:42 (WLAN event 8003, manual). The spare had already gone back to WE05FB65_EXT by itself
(192.168.1.48, -26 dBm) but still PREFERRED the iPhone (set 18 Dec). `spare-address.ps1` first printed the stale
172.20.10.2; on a second run it found .48 and rewrote ssh config. Fixed over ssh: /etc/phoenix-wifi-prefer =
WE05FB65_EXT (old copy `.bak-20261221-iphone`), wpa_cli priority 10 for it, 0 for 605 / iPhone / toka_EXT / Orange.
Spare internet 200, localhost:3000 healthz 200 in 0.22 s. The laptop's own Wi-Fi order (netsh wlan show profiles) read at 01:49:
WE05FB65_EXT first, then the iPhone. So both machines prefer home now. The iPhone's saved name has a curly apostrophe (Omar’s iPhone):
pass it to spare-wifi-switch.ps1 from a UTF-8-BOM wrapper, never through bash arguments.

State on 23 Dec 2026 04:07: both laptops moved to `WE05FB65_5G_EXT` (5 GHz, same box, same addresses .48 and .50) on his pick; the spare prefers it. See [[localhost-slow-was-the-wifi-band-and-the-tunnel-priority]].
