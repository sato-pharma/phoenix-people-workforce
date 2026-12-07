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

**How to apply:** he did not answer which route to take when asked (he answered "dr anwar", the network's name), so
the hop was my choice — say in one line that the internet drops for a minute before running it. Related:
[[when-he-says-do-it-claude-does-it-from-the-code]].
