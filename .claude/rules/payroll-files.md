---
paths:
  - "src/lib/automated-payroll/{download-log,bank-file-downloads}.ts"
  - "src/components/automated-payroll/download-history-panel.tsx"
  - "app/api/automated-payroll/runs/*/{downloads,cancel}/**"
  - "tests/{payroll-download-log,automated-payroll-bank-file-download-guard}*"
---

# Module memory — Payroll — the files that leave, and their download record

**Scope:** The run sheet, the finance sheet and the FAB and CIB bank files: who may take them, the row each download writes, the hourly limit, the download history, and cancelling a run after a file left.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A FINANCE OR BANK FILE IS RECORDED BEFORE IT IS HANDED OUT, AND A RUN WITH A RECORDED DOWNLOAD IS NOT CANCELLED OR REOPENED WITHOUT A REASON** (2026-11-13, F-PAY-016, REC-035). `buildFabSheet`, `buildCibSheet` and `buildFinanceSheet` write a REQUIRED `bank_file_downloaded` row before returning the file — a failed write refuses the download. `cancelRun` and `unconfirmPart2` call `planUndoAfterDownloads` and `unconfirmPart1` calls `guardUndoAfterDownloads`, under their claim, before any write: refused (409) without `overrideDownloaded: true` and a 10+ character reason; a failed read refuses. Reopen Part 2 counts only files not recorded as `part1` (`part2`, `full`, a missing or unknown scope ask); cancel and Reopen Part 1 count all. A USED override is written on an `undo_after_download_overridden` row (who, why, files, times, move) — inside the one database call for cancel and Reopen Part 2 (19 Nov 2026), first and REQUIRED for Reopen Part 1; a failed write refuses and changes nothing. Never make either record best-effort. `bank-file-downloads.ts`, `tests/automated-payroll-bank-file-download-guard.test.ts`.
- 🔒 **EVERY PAYROLL FILE DOWNLOAD WRITES A ROW ON ITS RUN, AND A PERSON TAKES AT MOST 30 AN HOUR** (REC-054, 2026-11-13). `buildRunSheet`, `buildFinanceSheet`, `buildFabSheet` and `buildCibSheet` call `assertPayrollDownloadAllowed` after the role gate and before anything is built, and write ONE row after the workbook is built and before it is returned: the run sheet `file_downloaded` (`recordPayrollFileDownload`, best-effort), the finance sheet and the FAB and CIB files the REQUIRED `bank_file_downloaded` (`recordBankFileDownloaded`, F-PAY-016 — a failed write refuses the file; never make it best-effort), each naming who, the file, the part, the file name, the row count and the role. `listRunDownloads` reads both actions. Past the limit is a readable 429. The run's own "File downloads" panel in the wizard lists them (Super Admin). A new payroll file builder takes both calls. Pinned by `tests/payroll-download-log.test.ts`.
- 🔴 **SOMEONE HELD WHEN PART 1 WAS CONFIRMED WAS PAID NOTHING, AND NO SHEET MAY SAY "PART ONE WAS ALREADY PAID" ABOUT THEM** (30 Dec 2026, his "Fix the cover"). The Part 1 and full sheets' cover, the note on each held row and the finance cover said it of nine people in December while the Held tab beside them said 0 paid. The words come from `heldRowNote` and `heldOwedSentence` in `payroll-sheet-style.ts`, on the recorded `part1Withheld` stamp alone; a held row without it keeps the old sentence. Pinned by `tests/automated-payroll-held-tab.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
