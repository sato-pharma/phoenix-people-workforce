---
name: laptop-battery-holds-half-and-dies-under-load
description: "The laptop's battery holds 49% of its design capacity and cuts out under load; unexplained \"crashes\" with no dump are power loss"
metadata:
  node_type: memory
  type: project
  originSessionId: 7e92d1f7-ecf1-4991-b6e5-b95a6ab56f5f
  modified: 2026-12-14T09:53:25.764Z
---

The battery report from 14 Dec 2026 shows the COMPAL pack holds 37,016 of its 76,004 mWh design (49%). On battery the laptop draws about 33–80 W: on 8 Dec it went from full to 2,177 mWh in 27 minutes. A Kernel-Power 41 with Bugcheck 0, no minidump and no WHEA entry is a power loss, not a software crash:
- **5 Dec 13:09:** the laptop slept on battery from 4 Dec 20:42 to 5 Dec 09:48 and woke at Critical Battery (event 524). It died before the shutdown finished, and the 41 was logged at the next power-on.
- **8 Dec ~21:45:** unplugged at 21:31 with 29,754 mWh, the power cut out at ~21:45 with ~10 Wh still on the gauge, and there was no Critical Battery warning. A worn pack can't hold its voltage under that load. Event 6008's "21:19:59" is a stale heartbeat, since events ran until 21:44:31.

**Why:** A future session will see "crashed, no dump" and blame RAM or software.
**How to apply:** Read Kernel-Power 105 (AcOnline, RemainingCapacity), 524 and 41 first, then run `powercfg /batteryreport /xml` (from PowerShell; MSYS mangles `/output`). Related: [[prompt-hook-exit-66-means-windows-was-shutting-down]].
