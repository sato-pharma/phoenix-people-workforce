---
name: cleaning-c-and-d-what-is-safe-and-what-is-his
description: "\"Clean C, D and F\": what fills C: between cleanups, what is safe to clear without asking, and what stays his call (14 and 23 Dec 2026)"
metadata:
  node_type: memory
  type: project
  originSessionId: 453ea57a-dd73-4add-b162-dfd4bcdd8216
  modified: 2026-12-23T03:41:11.969Z
---

Owner, 4 Dec and 14 Dec 2026: "clean local drive c and d". C: is 293 GB, D: ~91 GB, one physical disk.

- **Never touch the 64 GB `C:\pagefile.sys`** — fixed on purpose since September; it is the freeze fix
  ([[commit-limit-not-ram-is-the-freeze-ceiling-pagefile-now-16gb]]).
- **What refills C:** `AppData\Local\Temp\claude` — session scratch folders, ~11 GB in 3 days (Storage Sense
  empties Temp after ~3 days). C: fell from 56.5 GB free (5 Dec) to 14.8 GB (14 Dec).
- **Safe without asking:** scratch folders of sessions that are not live (transcript and folder untouched for
  3 h), keeping html/pdf/xlsx/docx/svg and video/audio; run `scratchpad-archive.mjs` first. Also temp files
  over a day old, GPU shader caches, `pip` cache, `npm cache clean --force` (cache is on D:), crash dumps,
  browser and Telegram caches when that app is closed, `.next/cache` in D:\Sato Pharma new.
- **Local Whisper models were removed 14 Dec** (3.8 GB) — transcription runs on the spare
  ([[transcribe-on-the-spare-never-locally]]).
- **His call, left alone:** the external-drive recovery (by 23 Dec only 0.6 GB in C:\Users\satoh\Documents\Codex\2026-11-29
  and 6.2 GB in `D:\Moved from C - 23 Dec 2026\Recovered External Drive`; `D:\C-Offload\Recovery-2026-11-29` is gone); Outlook stores; Claude app data; Docker's 5 GB
  disk; Clipchamp and WhatsApp data; OneDrive; Downloads; `D:\C-Offload\Local\npm-cache\_npx` (tools live
  sessions run). Windows update leftovers (WinSxS 14.7 GB, `$WinREAgent`) need his admin Yes.
- 14 Dec result: C: 14.8 → 25.6 GB free, D: 15.1 → 16.4 GB.
- **23 Dec 2026 run ("CLEAN DRIVE C AS MUCH AS U CAN"):** he approved, by multiple choice, deleting 10 named Downloads
  files, uninstalling Trae, Trae Solo, Void and both Google Cloud tools copies, and moving three old folders
  (Downloads archive of 7 Nov, Recovered External Drive, Recovered-C-Offload, 17.7 GB, 19,161 files) to
  `D:\Moved from C - 23 Dec 2026`, with a link left at each old path. 🔴 Never put new moves in `D:\C-Offload`: part of
  it was lost on 14 Dec. The 21 dead C: links into it were repaired the same night (below).
- **How to do it fast:** `du` times out here; use a .NET enumerator (4 threads, skip links). Write the clean-up script
  with the Write tool, dry run first, never touching a document extension even inside a cache. In idle scratch folders the
  weight is test-browser profiles, `.npz` arrays and `sym` folders. Docker he chose to keep.
- 23 Dec result: C: 11.9 → 45.8 GB free, D: 37.6 → 20.6 GB (every moved file matched its fingerprint). Admin steps
  (Void, Google Cloud, Windows update clean-up) went through ONE Windows prompt he pressed Yes on.
- 🔴 **AppData has TWO views.** A folder link this app makes under AppData lives in its private view
  (`AppData\Local\Packages\Claude_pzs8sxrjxfjjc\LocalCache\{Local,Roaming}`); his own Windows never sees it. 15 of the 21
  dead links were only there, while his Mailbird, Brave, Vivaldi, Telegram and Zoom folders were real and healthy. Judge an
  AppData folder, and any HKCU uninstall entry, from HIS terminal (`run_in_terminal`), never from Bash.
- An uninstaller started from this app leaves the program in his installed-apps list (its HKCU delete is private): run it
  from his terminal. Saved entries and shortcuts: `~/.claude/backups/uninstall-entries-20261223`.
- LibreOffice, HitPaw and Miniforge were lost on 14 Dec; he chose to clear them, not reinstall. VS Code (damaged since
  11 Oct 2026) was reinstalled on 23 Dec, version 1.151.1, from his terminal with winget. Its extensions folder was also
  lost on 14 Dec; the seven names came back from `AppData\Roaming\Code\logs` ("_doActivateExtension"). Settings backup:
  `~/.claude/backups/vscode-user-20261223`. MarsCode (Trae's helper) he had removed again the same night.
- 23 Dec, his word: the nine clean Codex worktrees in `C:\Users\satoh\.codex\worktrees` were removed with `git worktree
  remove`, every branch kept. 🔴 Their "2.9 GB" was mostly pnpm hard links counted once per copy: the disk gave back well
  under 1 GB, and only after `pnpm store prune`. Never quote a worktree's folder size as the space it will free. 🔴 A Phoenix copy there holds a `node_modules` junction into the PRIMARY: `rmdir` the
  junction first, and scan every copy for links that point outside it, before removing any.
- **23 Dec 2026, drive D ("Clean drive D too"), all by multiple choice:** cleared the npm cache, the `phoenix-agents`
  Linux disk (`wsl --unregister` from HIS terminal; its commit was on GitHub first), Google Drive's local copies (7.8 GB),
  the June project copies, old installers, and the website and film-kit packages. D: 7.7 → 25.9 GB free before the archive
  join. Every html/pdf/xlsx/docx/svg stayed (164 in the June copies). The film kit had no lock file: its installed
  versions were saved as `D:\SOS\screens\film-kit\sosfilm\pnpm-lock.yaml` first.
- **How the Google Drive cache was proven safe:** app closed, no pending operations, and every cached file matched a live,
  untrashed cloud item by size in the app's own database. A cache file with no such match is his only copy: leave it.
- **The archive's hard links broke in its 14 Dec move to D:** (a day-folder file is meant to be a hard link to its
  `_by-source` twin), so it held two full copies. Joined again on 23 Dec: 13,703 pairs, 6.2 GB, 36,143 names before and
  after, every one matching `_flat-index.json`. Final: D: 7.7 → 32.1 GB free. 🔴 10,824 were read-only and the delete guard
  stopped the job; he then said "Finish the join" as an exception for those duplicates ONLY. It is no standing permission:
  ask again before anything else in the archive. Moving the archive to another drive breaks the links again (copy with
  a tool that keeps hard links, or join after). The index's 2,550 missing names are images and CSV, no longer archived.
- Left alone on D: Docker (his choice), `Design Tools`, the two encrypted November database copies, `_npx`,
  `SatoPharma-Deploy`.
- **23 Dec 2026, drive F ("Clean drive F too"), by multiple choice:** ten older folders (6,724 files, 4.25 GB: Sales per Disrb,
  FTP 2026, TigoGrow, Osteosat, Jessy, Sato Historical Sales, and from F:\Phoenix Workforce Newcomers Training, _sfe-deck-build,
  Salma and Magdy Birthday Video) moved to `D:\Moved from F - 23 Dec 2026`, every file compared by SHA-256, a link left at each
  old path. 🔴 Those ten F: paths ARE links: deleting inside one deletes the only copy on D:.
- Drive F, removed: 14 finished Phoenix worktrees through `new-session.mjs --remove` (branches kept), and the packages of
  `F:\Source of Sales\.worktrees\codex-sos-03-targeted-corrections` (its unsaved work stays; `pnpm-lock.yaml` rebuilds them).
  He did NOT pick the AEGIS, SOS and website copies: leave them.
- **`F:\.pnpm-store` holds two stores:** `v10` = AEGIS (pnpm 10.33.2), `v11` = Phoenix and SOS (pnpm 11.13.1). The installed pnpm is
  neither, so prune each with its own version from `AppData\Local\node\corepack\v1\pnpm\<version>\bin\pnpm.cjs`, `--store-dir
  F:/.pnpm-store`, from an empty folder. In Git Bash `ls` is aliased to add `*` to a program name: never build a path from it.
- **23 Dec result, drive F:** 6.9 → 16.8 GB free, D: 27.8 GB free after receiving the ten folders; all 14 branches kept, and Phoenix and
  AEGIS miss no package. A file in the moved TigoGrow folder has a Hugging Face key as its NAME: never print it; he was told on 23 Dec to
  replace the key.
