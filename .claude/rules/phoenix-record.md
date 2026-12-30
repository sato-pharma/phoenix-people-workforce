---
paths:
  - "src/lib/pdf/phoenix-record/**"
  - "tests/phoenix-record*"
  - ".claude/skills/phoenix-record-identity/**"
---

# Module memory — The Phoenix record — the look of a PDF report Phoenix issues

**Scope:** The design of a PDF report that Phoenix itself issues: its colours, page furniture, blocks and paginator, and which documents may wear it.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **A REPORT PHOENIX ITSELF ISSUES HAS ITS OWN LOOK, "THE PHOENIX RECORD" (`src/lib/pdf/phoenix-record/`) — WITH NO COVER PAGE, AND NO EXISTING DOCUMENT MOVES ONTO IT UNTIL HE NAMES THAT DOCUMENT** (owner, 2026-12-16, about the AEGIS paper: "get it to Phoenix, remove the cover photo … premium polish it, make it for Phoenix"). It keeps the AEGIS anatomy (gauge, spine, title block) in Phoenix's emblem, orange and typefaces, and never its name, its stamp or a `SATO-DIS` reference. Company papers stay on the house and HR premium identities; the Performance Record, the outstation review, offers, contracts, government forms and the Business Review pack keep theirs. Build one with `renderPhoenixRecordPdf(record)`, never by copying its CSS; a block taller than a page is refused, never cut. Skill `phoenix-record-identity`; pinned by `tests/phoenix-record.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (1):** `.claude/module-notes/phoenix-record.md` — open it before acting on anything this module's notes may cover.
