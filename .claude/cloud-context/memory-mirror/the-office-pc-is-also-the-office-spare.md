---
name: the-office-pc-is-also-the-office-spare
description: "6 Dec 2026: the always-on office PC (Windows, runs the fingerprint sync) becomes a second spare for the office - set up from the ESD-USB stick with ONE double-click; in the office localhost:3000 and spare-test.ps1 fall over to it by themselves"
metadata:
  node_type: memory
  type: project
  originSessionId: 767bf08d-059e-4182-bc6d-b2da5e71c559
  modified: 2026-12-06T06:36:42.636Z
---

Owner, 6 Dec 2026 ~07:35 Cairo: the office PC that runs the fingerprint agent stays on Windows ("this is usable") and is
"used as a spare in the office". ~07:42: "I will connect the flash memory that you used for the home spare ... and you
automate everything" - he rejected copy-paste from a page. Windows blocks AutoRun from USB, so the floor is ONE
double-click of `SETUP OFFICE SPARE.cmd` at the stick's root plus ONE UAC "Yes" on the office PC.

**DONE 08:28 Cairo, 6 Dec** (log: "setup: DONE"): DESKTOP-07C63NB, user `pc10`, 192.168.100.91 on Wi-Fi "605" (its
Ethernet has no link — Wi-Fi only; a Wi-Fi drop there takes the fingerprint sync AND the spare down), 7.5 GB, root
`C:\PhoenixSpare`. localhost:3000 here = its production dev server; laptop task "Phoenix Office Spare Follows" keeps it on
production's revision; the setup task removed itself. First `pnpm install` there took ~4 min over Wi-Fi. Two script bugs
fixed on the way: Windows PowerShell 5.1 truncates a command nested as `"$(OS "... `"...`" ...")"` to its first escaped
quote (build the command in a variable first), and the follow step now holds mutex `Local\PhoenixOfficeSpareFollow`.
🔴 From bash, call these scripts with `powershell -File 'C:\Users\satoh\.claude\scripts\...'` — `$HOME` becomes
`/c/Users/satoh`, which PowerShell cannot load (a spare-test run silently did nothing that way, exit 0).

**History — 07:56 Cairo, 6 Dec:** NOT set up yet. The office PC accepted no inbound connection (office LAN 192.168.100.x:
router .1, two printers, the ZKTeco at .52:4370, a silent .5). The stick writer (`office-spare-usb-writer.ps1 -Hours 12`)
was waiting for the stick on the owner's laptop.

**08:0x, 6 Dec: v1 stopped on the office PC (DESKTOP-07C63NB)** with "The remote name could not be resolved:
'api.github.com'"; Windows Update failed there at once too. That PC's own name lookups fail even though it posted punches
to production at 07:32, while the laptop on Wi-Fi "605" resolves everything. **v2 carries every installer on the stick**
(`phoenix\offline`: OpenSSH 10.4 MSI, Git 2.56.1.2, Node 24.23.0 MSI, pnpm-11.13.1.tgz, `manifest.txt` SHA-256),
fetched by `office-spare-offline-fetch.ps1` into `~/.claude/office-spare-offline`, and writes the PC's DNS and lookups
(`NET ...`) to the result file. Stick written 08:06:20 (all verified), ejected. Expect `pnpm install` THERE to need
registry.npmjs.org: read the `NET` line first.

**The pieces, all in `~/.claude/scripts` (not in git):**
- `office-spare-setup.ps1` + `.cmd` (on the stick as `phoenix\office-spare-setup.ps1`): OpenSSH key-only
  (`phoenix_spare_ed25519.pub`), port 22 from the local subnet only (rule `PhoenixOfficeSpareSSH`), banner
  `phx-spare=office`, Git + Node 24 + pnpm 11.13.1, no sleep on mains, root `C:\PhoenixSpare` (another disk if C: has
  under 15 GB). Writes its result to `phoenix\office-spare-result.txt` on the stick. No restart.
- `office-spare-finish.ps1` = laptop task **"Phoenix Office Spare Setup"** (every 5 min, windowless): finds the PC by its
  banner, records its keys under alias `phoenix-office-spare` (office-spare-address/user/root.txt), sizes the heap from its
  memory (under 5.8 GB = tests only), sends the code and `.env.local` (production), registers its **"Phoenix Spare Dev
  Server"** task, then registers laptop task **"Phoenix Office Spare Follows"** (every 10 min, follows production's
  `/api/healthz` revision), Telegrams the owner and removes itself. Stuck an hour after the PC was found = one Telegram.
- `office-spare.ps1 '<powershell>'` runs a command there (`$PHX` = its root). `office-spare-test.ps1` runs the tests
  there (PowerShell; Windows twin of the home runner, below-normal priority).
- `spare-tunnel.ps1` and `spare-test.ps1` try the HOME spare first, then the office spare once `office-spare-user.txt`
  exists. A custom `spare-test.ps1` command must then be PowerShell; spare-test-one's bash shape is translated.
- Log: `~/.claude/logs/office-spare.log`. Backups: `*.bak-20261206-before-office` (spare-address, spare-tunnel,
  spare-test, ~/.ssh/config, known_hosts).

🔴 **Never touch the fingerprint agent on that PC** (`C:\Phoenix-Attendance-Agent\Phoenix-Attendance-Agent`, port 8787,
the "Phoenix Attendance ..." tasks) - see [[attendance-agent-needs-the-office-lan]]. Dev-server node runs BelowNormal.

**Why:** in the office the home spare is out of reach, so localhost:3000 and the spare tests were dead there.
**How to apply:** "is the office spare up?" = read office-spare.log and `Get-ScheduledTask 'Phoenix Office Spare*'`; if
the setup task is still there, the PC has not run the stick (or the laptop is not in the office). Related:
[[the-spare-laptop-was-reinstalled-2026-11-20]], [[ci-runs-on-the-spare-laptop-until-money-returns]].
