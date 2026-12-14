---
paths:
  - "src/lib/phoenix-crm/manager-plan-rules.ts"
  - "src/lib/phoenix-crm/server/manager-admin-work-cap.ts"
  - "src/lib/phoenix-crm/server/manager-plans.ts"
  - "src/components/phoenix-crm/manager-plan-board.tsx"
  - "tests/phoenix-crm-manager-admin-work*"
---

# Module memory — Phoenix CRM — a district manager's admin work days

**Scope:** A district manager's Admin work days on his weekly plan: one a week and two a calendar month at most, each with a written paragraph of what he will do, checked at the half-day save and again at the send.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Moved out of `phoenix-crm-manager-plan` on 2026-12-09 so its injected pointer stays under the 4,000-byte margin.

- 🔴 **A DISTRICT MANAGER PLANS ONE ADMIN WORK DAY A WEEK AND TWO A CALENDAR MONTH AT MOST, EACH WITH A PARAGRAPH OF AT LEAST 150 CHARACTERS SAYING EXACTLY WHAT HE WILL DO** (*"maximum … 1 admin work day and in the month maximum 2 … must put in a paragraph"*). The `'dm'` kind only (an acting DM included); a date holding an Admin half-day with the Admin work activity is one day, halves included; every week counts, any state; a straddling week counts each day in its own month. The paragraph is the half-day's own `note` (500 cap), not a placeholder. `dmAdminWorkCapError` / `dmAdminWorkSendError` / `adminWorkParagraphError`, asked through `server/manager-admin-work-cap.ts` at the save AND the send; old weeks are never rewritten. Pinned by `tests/phoenix-crm-manager-admin-work.test.ts`. Account: `docs/phoenix-crm-manager-plan.md`, "Admin work days".

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
