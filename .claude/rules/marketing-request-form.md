---
paths:
  - "src/components/employee-portal/marketing-request-drafts*"
  - "src/lib/marketing-requests/draft-blockers*"
  - "app/api/marketing-requests/drafts/**"
  - "tests/e2e/marketing-request-drafts*"
---

# Module memory — Marketing request Create form — submitting a new request

**Scope:** The portal form a manager fills to raise a marketing request: its fields and their blockers, the submit button and what it tells the person, the offline queue, and where the new request shows afterwards.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE CREATE FORM SUBMITS; IT NEVER SAVES A DRAFT** (owner, 7 Dec 2026). `createMarketingRequestDraft` writes `pending_approval` and opens the first rung in one call (a failed step deletes the row), and production held no `draft` row that day. So the button reads "Submit Request", the success line says it went to its first approver, and the new request is read back into In approval, never pushed into the Drafts list. Never rename it back to "Save Draft": the Phoenix Support page `marketing_request` quotes the label, and `tests/support-bot-guides.test.ts` fails when the form stops printing it.
- 🔴 **THE PAGE SHOWS NO ALWAYS-EMPTY DRAFTS PARTS** (owner, 7 Dec 2026: "Remove the empty Drafts parts"). The first metric tile counts In approval, not Drafts; the Draft ROI Health bar, the Draft Rows card and the Create tab's drafts badge are gone. The Tracking tab's Drafts list stays, shown only when a draft exists, because the ROI sheet import still maps a blank status to `draft`; it offers no "Continue editing", since the form cannot reopen one. Pinned by `tests/marketing-request-no-empty-drafts.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
