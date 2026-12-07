---
name: slow-network-is-the-sessions-filling-the-home-upload
description: "\"Why is the network slow\" at home — measured 7 Dec 2026: working Claude Code sessions re-send their whole conversation each step and fill the ~1 Mbit/s upload of the Orange-DrAnwarGawish line; how to prove it in two minutes"
metadata:
  node_type: memory
  type: reference
  originSessionId: 91321a16-8ac1-4bc3-a037-8f027e621bef
  modified: 2026-12-07T21:09:43.858Z
---

Measured 7 Dec 2026, 23:00–23:10 Cairo, on Wi-Fi `Orange-DrAnwarGawish` (ZTE ZXHN H168N VDSL router, 2.4 GHz only,
gateway 192.168.1.1, first Orange hop 197.160.136.1):

- The line carries about **1 Mbit/s of upload (~120 KB/s)**. Above that the first Orange hop lost 57% of pings and
  the rest took 135 ms+; below it, 27 ms. A 2 MB download ran under 1 Mbit/s while the upload was full.
- Claude Code (`claude.exe` under `Claude-Data\...\claude-code\`) sent **164 MB in 20 minutes, 702 MB in 3 hours**;
  Chrome 8 MB. Four working sessions of 180k–300k tokens explained it (each step re-sends the whole conversation;
  prompt caching does not shrink what is uploaded).
- Wi-Fi signal, the router, RAM and the charger were all fine, and the idle spare saw the same loss — so it is the
  line, shared by every device in the house.

**How to prove it again (no admin needed):**
1. Per-program bytes: WinRT `ConnectionProfile.GetAttributedNetworkUsageAsync` (read `AttributionId`, the name is
   empty). `Win32_Process` IO counters do NOT show socket traffic for the sessions.
2. Ping the FIRST provider hop (from `tracert -d`) twice a second beside `Get-NetAdapterStatistics` sent bytes, and
   bucket by the upload of the previous 2 seconds.
3. Trap: one-second samples of loss to 1.1.1.1 showed NO link to the upload (that route loses packets further out
   and the queue lags the burst) — I nearly ruled the real cause out on it.

**The fix he was offered and declined** (7 Dec, his pick "Leave it as it is"): a Windows QoS rule capping
`claude.exe` at ~0.7 Mbit/s (`New-NetQosPolicy ... -ThrottleRateActionBitsPerSecond`, needs his UAC Yes; untested on
Windows 11 Home). Do not apply it or raise it again unless he brings the slow network up. My reading, not his words:
a cloud session uses none of this line. Related: [[spare-wifi-switch-moves-the-home-spare-to-this-network]].
