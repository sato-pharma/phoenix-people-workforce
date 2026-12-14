---
name: cleaning-c-and-d-what-is-safe-and-what-is-his
description: "\"Clean C and D\": what fills C: between cleanups, what is safe to clear without asking, and what stays his call (14 Dec 2026)"
metadata:
  node_type: memory
  type: project
  originSessionId: 453ea57a-dd73-4add-b162-dfd4bcdd8216
  modified: 2026-12-13T22:35:04.066Z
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
- **His call, left alone:** the external-drive recovery workspace (C:\Users\satoh\Documents\Codex\2026-11-29
  13 GB + D:\C-Offload\Recovery-2026-11-29 13 GB, on hold); Outlook stores; Claude app data; Docker's 5 GB
  disk; Clipchamp and WhatsApp data; OneDrive; Downloads; `D:\C-Offload\Local\npm-cache\_npx` (tools live
  sessions run). Windows update leftovers (WinSxS 14.7 GB, `$WinREAgent`) need his admin Yes.
- 14 Dec result: C: 14.8 → 25.6 GB free, D: 15.1 → 16.4 GB.
