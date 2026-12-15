---
paths:
  - "src/lib/recruitment/cv-*"
  - "src/lib/recruitment/whatsapp-application-pdf.ts"
  - "tests/*{cv-extraction,cv-text,rule-extraction}*"
---

# Module memory — Recruitment — reading a CV file: its text, OCR, the rule pass and the model read

**Scope:** How a CV file becomes fields: text extraction and its isolated worker thread, scanned-CV OCR, the free rule pass, the paid model read and its limits — and the size limits on a CV the application PDF opens.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **CV TEXT AND THE SCANNED-CV OCR PAGE IMAGES ARE READ IN A WORKER THREAD WITH A 384 MB HEAP CEILING AND A 30 s DEADLINE (`cv-text-isolation.ts`), AND FREE OCR HAS A 60 s WHOLE-READ DEADLINE** (23 Oct 2026 audit, P5-04). A file past either limit is refused as `unsupported_file`, never retried in-process. A thread that cannot LOAD its library is refused too — `ai_failed`, logged once as `cv_parse_isolation_unavailable`; the in-process fallback is gone (2026-10-26). The thread requires `pdf-parse`, `mammoth` and `word-extractor` BY BARE NAME, so each MUST be in `next.config.ts` `serverExternalPackages` AND `outputFileTracingIncludes` as `./node_modules/<name>/**` — that is what links `/app/node_modules/<name>`; without it every PDF and `.doc` is now REFUSED (it used to take the unlimited fallback). Prove it with `railway ssh` and `require.resolve` from `/app`. Keep `extractRawTextInProcess` in step with the thread. Pinned by `tests/cv-text-isolation.test.ts`, `tests/integration-deadlines.test.ts`.
- 🔴 **THE APPLICATION PDF SIZES A CV BEFORE OPENING IT** (audit, 2026-10-26, point 34). `whatsapp-application-pdf.ts` opens a stranger's CV with pdf-lib, mammoth and sharp in the web process, so `cvRefusedBeforeOpening` leaves out a file over `maxInboundCvBytes()` (the intake's 15 MB knob, never a second number) or a PDF whose plain page objects pass `MAX_APPLICATION_CV_PAGES` (50); pdf-lib's own count, and Chromium's count of a Word file, catch the rest before a page is copied. The sheet is still made, and its footer says why. Pinned by `runWhatsAppApplicationCvCapTests` in `tests/whatsapp-application-print.test.ts`.
- 🔴 **EVERY CV READ IS SCRUBBED OF NUL BYTES AND LONE SURROGATES ONCE, IN `finishCvRead` AT THE ONE EXIT — NEVER AT A SINGLE WRITE** (4 Dec 2026). Production 21 Nov and 3 Dec: one NUL in an ordinary field made intake's auto-apply raise 22P05 and lose every high-confidence field, because the 2026-09-04 scrub sat only on the extraction INSERT and the re-read. `extractCvFieldsFromBytes` returns `finishCvRead(...)`: `withoutUnstorableCharacters` (`cv-extraction-fields.ts`) first, then the webmail-ending fix, so identity, the row and the gap-fill all get clean text; the INSERT keeps its idempotent guard. A paired surrogate, Arabic, tab and newline are kept. Pinned by `tests/cv-auto-apply-unstorable-characters.test.ts`.
- 🔴 **DOCLING READS A PDF OR WORD CV FIRST ONLY WHEN `DOCLING_URL` NAMES A CONTAINER THIS COMPANY RUNS, AND ANY FAILURE FALLS BACK TO THE BOUNDED LOCAL READER** (owner, 15 Dec 2026). `readCvTextWithDocling` (`cv-docling.ts`) is dormant when the address is blank, refuses plain http off this machine (a CV is personal data), sends `X-Api-Key` from `DOCLING_API_KEY`, and answers null for a refusal, a timeout or text too short to be a CV. Never a public demo instance. Pinned by `tests/cv-docling.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
