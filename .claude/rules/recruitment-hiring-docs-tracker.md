---
paths:
  - "src/lib/offers/hiring-docs-tracker*.ts"
  - "src/components/offers/hiring-docs-tracker.tsx"
  - "app/**/hiring-docs-tracker/**"
  - "tests/hiring-docs-tracker*"
---

# Module memory — Recruitment — the Hiring Docs Tracker

**Scope:** The page Talent Acquisition reads to follow everyone sent an offer from December 2026: where each person stands and which joining papers are still owed.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **THE HIRING DOCS TRACKER (`/recruitment/hiring-docs-tracker`, her `/hr` "Offers & Joining") FOLLOWS EVERY OFFER SENT FROM 1 DECEMBER 2026 — ONE ROW PER PERSON, MATCHED BY NAME AND NEVER BY EMAIL, AND IT SHOWS STATUS ONLY** (owner, 17 Dec 2026: "build a page for talent acquisition for tracking … hiring docs completion", then "show only for her starting from Dec sent offers"). `TRACKER_FIRST_SENT_DAY` is a fixed first day, judged on the Cairo day. One mailbox held 11 letters, so email never joins people, and two employee records are never merged. A person at work is "hired" whatever the letter says; a file HR has not ticked is "partial" (the one photo against the six prints); papers wanted "if they have one" are shown and never counted. Gated on `offers: read`; it returns no file, path, ID number or pay, because her seat has no `employee_documents` (8 Oct 2026). A failed read says so, never a list of missing papers. The reminder is a prepared WhatsApp chat, never a send. Pinned by `tests/hiring-docs-tracker.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
