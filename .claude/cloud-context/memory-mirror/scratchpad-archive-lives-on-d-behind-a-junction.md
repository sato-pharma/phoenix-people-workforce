---
name: scratchpad-archive-lives-on-d-behind-a-junction
description: "Since 15 Dec 2026 the Claude Scratchpad Archive's real folder is D:\\Claude Scratchpad Archive; F:\\Claude Scratchpad Archive is a junction to it — never replace or delete the junction"
metadata:
  node_type: memory
  type: project
  originSessionId: 2894621e-dbd8-4897-b496-ef3097ab247b
  modified: 2026-12-14T23:52:25.182Z
---

Since 15 Dec 2026 (00:39 Cairo) the Claude Scratchpad Archive (16.4 GB, 34,948 files) lives in
`D:\Claude Scratchpad Archive`. `F:\Claude Scratchpad Archive` is a directory JUNCTION to it, so every script
(`scratchpad-archive.mjs`, `repo-archive.mjs`, `archive-flatten.mjs`), the hourly task, `scratchpad-guard.mjs`,
`spare-archive-copy.ps1` (rclone) and every rule naming the F: path work unchanged. The guard's name-based
match covers the D: path too (7 of 7 delete cases denied, self-test 0 failed).

**Why:** F: had 3.67 GB free, under the 6 GB the app needs to create a worktree; the owner picked "Move
archive to D:" (an MCQ, 15 Dec 2026). Every file was SHA-256-checked before and after: 34,948 identical.

**How to apply:**
- Never replace the junction with a real folder, and never let a sweep recreate `F:\Claude Scratchpad Archive`
  as a directory — if it is ever a real folder again, files are splitting between two drives.
- Free space on F: is read with this in mind: F: folder sizes dropped 16.2 GB but free rose only 8.9 GB at
  the time. It is NOT System Restore: an elevated `vssadmin list shadowstorage /for=F:` and `list shadows
  /for=F:` (15 Dec 2026, ~01:50 Cairo) both returned "No items found" — 0 bytes. The hidden part is the
  NTFS file table: `$MFT` = 2.79 GB (elevated `diskusage /a:15 /s /h F:\`, 15 Dec ~02:00). It never shrinks
  short of a reformat; freed records are reused. Files 27.2 GB + system files 2.9 GB = all 30.1 GB in use.
  `diskusage.exe` (built into Windows 11, admin only) counts hard links once, so it is the right tool for F:.
- Moving it back needs his word (the guard protects the junction too); the route is in
  `D:\Claude Scratchpad Archive\_MOVED-FROM-F-2026-12-15.txt`.
- Related: [[aegis-backup-buttons-and-laptop-copy]] (another D: copy), the earlier C:→D: offload in
  `D:\C-Offload\claude-leftovers-2026-12-14\MANIFEST.txt`.
