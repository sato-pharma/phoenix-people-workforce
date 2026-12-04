---
paths:
  - "src/lib/recruitment/cv-*"
  - "src/lib/recruitment/whatsapp-application-pdf.ts"
  - "tests/*{cv-extraction,cv-text,rule-extraction}*"
---

# Module memory — Recruitment — reading a CV file: its text, OCR, the rule pass and the model read

**Scope:** How a CV file becomes fields: text extraction and its isolated worker thread, scanned-CV OCR, the free rule pass, the paid model read and its limits — and the size limits on a CV the application PDF opens.

This file is loaded because this session opened a file of this module (or the module-memory hook matched the work to it). **It binds exactly like AGENTS.md.** First the module's rules, then every memory note filed under it: each note line is the cue, and the whole note is `.claude/cloud-context/memory-mirror/<name>.md` (identical to the laptop memory folder). **Before acting on a line that bears on your change, open its note.**

**Keeping it current:** a rule or fact you learn while working in this module goes into **Rules** below, in the same PR as the work. If a rule changed, EDIT its line — never add a second line that contradicts it. The notes block is generated (`node scripts/module-memory/build.mjs`); a new note reaches it through the fold, which runs three times a day — 09:00, 15:00 and 21:00 Cairo (docs/module-memory.md).

🔴 **A RULE BULLET OVER 1,200 BYTES MUST NAME ITS `docs/` ACCOUNT, or the required `validate` job goes RED** — `tests/agents-long-hooks-cite-docs.test.ts` measures every line starting `- ` inside the Rules block below, and this module file can sit far under its size cap while one bullet is over this limit. **Relocate FIRST, trim second:** write the evidence into a `docs/` file, then cut the bullet to the cue plus that pointer. Trimming first destroys the account while reading as a tidy-up. 🔴 **AND CITING docs/ IS NOT ENOUGH — the same test caps HOW MANY bullets may be over 1,200 at a tenth of all of them, which has about ONE bullet of slack**, so a long bullet reddens `validate` with its pointer in place (2026-10-04: 26 of 263 against a limit of 26.3). The fix is to shorten YOUR OWN long bullet, never to delete anyone's rule.

🔴 **PUT THE OPERATIVE CLAIM IN THE BULLET'S FIRST `**bold**` SPAN.** A session that never opens this file sees only that one span: `ruleHeadlines()` in `.claude/hooks/module-memory-injector.mjs` takes the FIRST `**…**` match per bullet (`/\*\*(.+?)\*\*/`) and nothing else, so a boundary, an exception or a date written in a later bold clause of the same bullet does not travel. A first span that states an absolute the rest of the bullet then qualifies is the worst case — it is read as the whole rule. 🔴 **Those spans are also the only thing that grows the pointer, which `tests/module-memory.test.ts` caps at 4,000 bytes (hard cliff 4,500) — a module that passes it is SPLIT, never trimmed** (`phoenix-crm` → `phoenix-crm-approvals`, 2026-10-03).

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **CV TEXT AND THE SCANNED-CV OCR PAGE IMAGES ARE READ IN A WORKER THREAD WITH A 384 MB HEAP CEILING AND A 30 s DEADLINE (`cv-text-isolation.ts`), AND FREE OCR HAS A 60 s WHOLE-READ DEADLINE** (23 Oct 2026 audit, P5-04). A file past either limit is refused as `unsupported_file`, never retried in-process. A thread that cannot LOAD its library is refused too — `ai_failed`, logged once as `cv_parse_isolation_unavailable`; the in-process fallback is gone (2026-10-26). The thread requires `pdf-parse`, `mammoth` and `word-extractor` BY BARE NAME, so each MUST be in `next.config.ts` `serverExternalPackages` AND `outputFileTracingIncludes` as `./node_modules/<name>/**` — that is what links `/app/node_modules/<name>`; without it every PDF and `.doc` is now REFUSED (it used to take the unlimited fallback). Prove it with `railway ssh` and `require.resolve` from `/app`. Keep `extractRawTextInProcess` in step with the thread. Pinned by `tests/cv-text-isolation.test.ts`, `tests/integration-deadlines.test.ts`.
- 🔴 **THE APPLICATION PDF SIZES A CV BEFORE OPENING IT** (audit, 2026-10-26, point 34). `whatsapp-application-pdf.ts` opens a stranger's CV with pdf-lib, mammoth and sharp in the web process, so `cvRefusedBeforeOpening` leaves out a file over `maxInboundCvBytes()` (the intake's 15 MB knob, never a second number) or a PDF whose plain page objects pass `MAX_APPLICATION_CV_PAGES` (50); pdf-lib's own count, and Chromium's count of a Word file, catch the rest before a page is copied. The sheet is still made, and its footer says why. Pinned by `runWhatsAppApplicationCvCapTests` in `tests/whatsapp-application-print.test.ts`.
- 🔴 **EVERY CV READ IS SCRUBBED OF NUL BYTES AND LONE SURROGATES ONCE, IN `finishCvRead` AT THE ONE EXIT — NEVER AT A SINGLE WRITE** (4 Dec 2026). Production 21 Nov and 3 Dec: one NUL in an ordinary field made intake's auto-apply raise 22P05 and lose every high-confidence field, because the 2026-09-04 scrub sat only on the extraction INSERT and the re-read. `extractCvFieldsFromBytes` returns `finishCvRead(...)`: `withoutUnstorableCharacters` (`cv-extraction-fields.ts`) first, then the webmail-ending fix, so identity, the row and the gap-fill all get clean text; the INSERT keeps its idempotent guard. A paired surrogate, Arabic, tab and newline are kept. Pinned by `tests/cv-auto-apply-unstorable-characters.test.ts`.
<!-- module-memory:rules:end -->

<!-- module-memory:notes:begin — generated by scripts/module-memory/build.mjs; do not edit -->
## Memory notes (0)

_No notes filed under this module yet._
<!-- module-memory:notes:end -->
