---
name: robocopy-move-follows-junctions
description: "robocopy /MOVE without /XJ follows a directory junction and MOVES the target's files — it emptied F:\\SOS\\node_modules on 15 Dec 2026"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 2894621e-dbd8-4897-b496-ef3097ab247b
  modified: 2026-12-15T00:15:41.033Z
---

**robocopy without `/XJ` follows directory junctions, and with `/MOVE` it deletes the TARGET's files after
copying them.** On 15 Dec 2026 (~02:03 Cairo) `robocopy F:\SOS\screens D:\SOS\screens /E /MOVE` followed
`film-kit\sosfilm\node_modules` (a junction to `F:\SOS\node_modules`) and moved 25,715 files out of the SOS
app's node_modules, leaving it empty. Repaired the same night with `pnpm install --frozen-lockfile` in F:\SOS
from `F:\.pnpm-store` (one package, esbuild 0.28.2, came from the registry); a second offline install said
"Already up to date". Every film file (747) arrived identical; record in `D:\SOS\screens\_MOVED-FROM-F-2026-12-15.txt`.

The tell: robocopy's Files total far above the pre-move count (26,462 against 747). PowerShell 5.1
`Get-ChildItem -Recurse` does NOT follow junctions, so a pre-hash made with it cannot warn you.

**Why:** pnpm projects and Phoenix worktrees are full of junctions (`node_modules`), so any folder that once
held a copy of an app can carry one.

**How to apply:**
- Every robocopy copy or move carries `/XJ`. Before a `/MOVE`, list reparse points in the source
  (`Get-ChildItem -Recurse -Force | ? { $_.Attributes -band 'ReparsePoint' }`) and name each target.
- Compare robocopy's Files total with the pre-move count the moment it ends; a larger total means it
  followed a link — check the link target first.
- Do not leave a junction at a moved folder's old path unless something reads that path (the scratchpad
  archive needs one; `F:\SOS\screens` was left without one). See [[scratchpad-archive-lives-on-d-behind-a-junction]].
