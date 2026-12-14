---
paths:
  - "src/lib/phoenix-crm/manager-customer-marks-rules.ts"
  - "src/lib/phoenix-crm/server/manager-customer-marks.ts"
  - "src/components/phoenix-crm/manager-customer-marks.tsx"
  - "app/api/phoenix-crm/manager-plans/customers/insight/**"
  - "tests/phoenix-crm-manager-customer-marks*"
  - "src/lib/phoenix-crm/visit-times-rules.ts"
  - "src/lib/phoenix-crm/server/manager-visit-times.ts"
  - "src/components/phoenix-crm/visit-times.tsx"
  - "app/api/phoenix-crm/manager-plans/customers/visit-times/**"
  - "tests/phoenix-crm-visit-times*"
---

# Module memory — Phoenix CRM — the marks on each customer of a manager's plan board

**Scope:** What a manager sees on each customer while he plans his week: the grade edge, the rep's visits this month against the grade's number, his own visits, a live marketing request, the groups the shown customers share, and Go first.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

Moved out of `phoenix-crm-manager-plan` on 2026-10-23 so its injected pointer stays under the 4,000-byte margin. Every ruling below is the owner's of 2026-10-23. Account: `docs/phoenix-crm-manager-plan.md`, "The marks on each customer while he plans".

- 🔴 **EVERY CUSTOMER ON HIS PLAN BOARD WEARS ITS MARKS — GRADE EDGE, THE REP'S VISITS AS PIPS, HIS OWN VISITS, A LIVE MARKETING REQUEST, AND THE GROUPS THEY SHARE.** `server/manager-customer-marks.ts` (his own territories only) and the pure `manager-customer-marks-rules.ts`. The visits are `phoenix_crm_countable_visits`, the rep List's own count; over the number is drawn apart, never a bonus; "Go first" never names a customer for his grade alone. A marketing request matches by the stored link, else by a name UNIQUE on the requester's own list — never an ambiguous one. The rep never sees any of it. Account: `docs/phoenix-crm-manager-plan.md`, "The marks on each customer while he plans". Pinned by `tests/phoenix-crm-manager-customer-marks.test.ts`.
- 🔴 **"SHOW VISIT TIMES" IS A SWITCH, OFF BY DEFAULT — OFF, THE BOARD IS EXACTLY AS IT WAS AND NOTHING IS READ** (owner, 2026-11-05). On: each customer shows the place's saved days and hours, the rep's last visit with its time and whether he was on it, and his own last visit. One switch (`visit-times.tsx`, this browser) for the manager board and the rep's day. An iReports360 copy has no clock — its day only. 🔴 **The rep's time is labelled as SAVED — "Tue 3 Nov, saved 11:31 AM"** (owner, 2026-11-07: *"label the rep's last visit time as saved on the plan boards"*): it is `captured_at`, when he saved the visit, never when he was at the door (`phoenix-crm-boards`); `visitMomentText(…, { saved: true })` on the board's rep line only. His own visits are read in TypeScript, never in `phoenix_crm_customer_last_visits`. Pinned by `tests/phoenix-crm-visit-times.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
