---
name: aegis-backup-buttons-and-laptop-copy
description: "AEGIS Backup screen (3 buttons, BR-06, aegis#13, 1.4.0, live) and the laptop copy away from Railway; task installed, script in ~/.aegis because AppData\\Local is virtualized"
metadata:
  node_type: memory
  type: project
  originSessionId: 37246e6b-17cd-4bc2-9dec-4a3b66dabd52
  modified: 2026-12-14T13:55:00.000Z
---

Owner asked 14 Dec 2026 for three backup buttons in every AEGIS account (his picks: AEGIS; Google Drive "separate than
phoenix"; Admin = whole system, others = own record; local folder by click AND automatic on the laptop).

Shipped: PR Omar-3-xx/aegis#13 (release 1.4.0) merged 14 Dec 15:42 Cairo and deployed (revision 8b53831d88e9).
- `/backup` for everyone; the three buttons save one ZIP into a folder picked once (File System Access; phone/Firefox download).
- Laptop copy: `scripts/off-host/copy-off-host.ps1` pulls over the same ssh as `aegis-live.sh` (base64), checks the
  manifest, keeps it in `F:\AEGIS Backups`, copies to `H:\My Drive\AEGIS Backups` (Drive found by volume label
  "Google Drive" via Win32_LogicalDisk; Get-Volume misses it) and to any USB disk that HAS an `AEGIS Backups` folder,
  then records it via `node scripts/backup-out.ts --checked`.
- Task "AEGIS Backup - Copy Away From Host" is INSTALLED (every 2 h from 08:00 + logon), running
  `C:\Users\satoh\.aegis\copy-off-host.ps1`. Log: `F:\AEGIS Backups\copy-log.txt`.
- External disk = his SanDisk 32 GB stick "ESD-USB" (G: when plugged; also his work files + the spare rescue scripts); `G:\AEGIS Backups` created 14 Dec 16:00 on his pick "Use this stick"; first copy checksum-matched. PRs #13 and #16 merged, worktree and branches retired.

**Trap (cost an hour):** a file a Claude-app session writes under `AppData\Local` lands in the app's private (MSIX)
copy — the Task Scheduler cannot see it, so the task ends in 1 s with result 0 and runs nothing. Install anything a
scheduled task runs under `$HOME` (e.g. `~/.aegis`, `~/.claude`), never AppData\Local. Fixes in PR aegis#16.
Related: [[aegis-lives-in-f-aegis]], [[the-desktop-apps-session-list-is-account-scoped-and-msix-virtualized]].

**ITS001 AEGIS Backup and Restore** (Issue 01 draft, 14 Dec 2026, his pick "ITS001, own SOP"): `QMS\Stage 0 - Paper\6 - New
company SOPs\` (PDF + Word copy), content `_build\its001-backup.mjs`, built with the series' `aegis-docs-build.mjs` and
`its001-*` copies of the Word scripts (the shared ones hard-code one paper). QAS006-009 belong to the other SOP session.
It follows QAS004's 6-monthly restore drill (BR-04/QAS005 say yearly: a review point). Word/Chrome cannot write into
the app's private AppData\Local\Temp: export to a real folder.
Loading ITS001 is WAITING on the IT department: AEGIS seeds only Quality's 12 QAS001 codes (WH, IT, MD are HR's
unaccepted tracked changes); only the Quality Approver (Dr. Noureldin Mostafa) may add one (System screen,
"Department codes · QAS001", "Add a department"), and AEGIS refuses System Administrator + Quality Approver on one
account. Owner's pick 14 Dec: "Dr. Noureldin adds IT". Script `_load into AEGIS\load-ITS001-14-Dec-2026.ts`, staged in
/tmp/aegis-load-its001 on web (lost on redeploy: re-stage), dry-run stops cleanly until IT exists.
