---
paths:
  - "src/lib/phoenix-crm/{call-prep,commitments,best-order-rules}.ts"
  - "src/lib/phoenix-crm/server/{call-prep,commitments,best-order}.ts"
  - "src/components/phoenix-crm/{call-prep-panel,commitments-panel,best-order-list,manager-best-order}.tsx"
  - "src/components/employee-portal/{rep-best-order,rep-best-order-view}.tsx"
  - "src/lib/routing/visit-order.ts"
  - "app/api/phoenix-crm/{call-prep,commitments}/**"
  - "app/api/phoenix-crm/{today,manager-day}/best-order/**"
  - "tests/{phoenix-crm-call-prep,phoenix-crm-commitments,visit-order}*"
---

# Module memory — Phoenix CRM — the call prep, the next steps that come back, Best order

**Scope:** What the rep reads before and after his calls: every next step he records coming back to him, tomorrow's read-only call prep and which day counts as tomorrow, and the press-only Best order suggestion on the rep's and the manager's day.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

### Moved out of `phoenix-crm-visits` on 2026-12-19 (the call prep and what comes back — the file split, see scripts/module-memory/modules.mjs)

- 🔴 **EVERY NEXT STEP A REP RECORDS NOW COMES BACK TO HIM, NOT JUST `follow_up`** (2026-10-03). `send_data`, `arrange_double`, `invite_event` and `pharmacy_stock` had no home at all — only `follow_up` ever resurfaced, and only as a next-week plan suggestion (`followUpInWeek`). `src/lib/phoenix-crm/commitments.ts` groups his OPEN ones on the Visits tab: the day he set has passed · today · later this week · no day (undated only inside `UNDATED_COMMITMENT_WINDOW_DAYS`, and what is not listed is said in a sentence). 🔴 **Open or closed is DERIVED through `pickLastNextStep` and nothing new is stored** — a LATER visit to the same customer addresses it, the newest visit's answer stands, and there is NO tick and no dismiss, because a completion input would be a step added to his day. The gate is his OWN seat (`territoryForRepWrite`) on the RAW visits table, the route has no POST, and the view carries NO aggregate figure: "overdue" is said of the day HE chose, never of him. Pinned by `tests/phoenix-crm-commitments.test.ts`.
- 🔴 **TOMORROW'S CALL PREP IS READ-ONLY, AND ITS "TOMORROW" IS THE NEXT DAY A PLAN CAN HOLD** (2026-10-03). `src/lib/phoenix-crm/call-prep.ts` gives the rep four facts per planned stop that were reachable only from INSIDE the visit form — last seen, the last objection, his own open next step, the last products — and `nextFieldDayAfter` resolves the day through `planDayListTypes`, so a Thursday evening prepares the SATURDAY while `today + 1` would prepare a Friday that holds no plan at all; it also steps over a public holiday and his own full day of approved leave (`loadPlanHolidays`, `loadSeatDaysOff`), the days the board greys. The objection is the NEWEST visit's answer (`pickLastObjection`), so a stored "No objection" closes an older one and prints nothing. 🔴 **Nothing on this path writes** — a sent week changes only through "Ask to edit this week", and a prep list is exactly where a second door into that one path gets built by accident. Pinned by `tests/phoenix-crm-call-prep.test.ts`.
- 🔒 **"BEST ORDER" IS A PRESS-ONLY SUGGESTION — EACH LIST APART, IDS BACK, NEVER A POINT OR THE PHONE'S LOCATION** (owner, 15 Dec 2026: "VROOM", "Both plans"). The rep's day panel and the manager's day page carry one optional button, shown only when `OPENROUTESERVICE_API_KEY` is set, that orders AM, PM and Pharmacies (a manager's AM and PM halves) apart through VROOM (`src/lib/routing/visit-order.ts`, `api.heigit.org/vroom/v0`: 50 jobs a call, ~500 a day, 12 presses an hour each). It starts at the list's first visit in his own order, never `navigator.geolocation`; done visits stay out; it saves nothing and says only the order and "about N min of driving". `today/best-order` takes the Today route's gate on his own territory, `manager-day/best-order` the page's own `openManagerDay`; both answer ids, never a coordinate. Never auto-run it. Pinned by `tests/visit-order.test.ts`.
- 🔴 **A NEXT STEP IS THE PROMISE OF WHOEVER MADE THE VISIT, NEVER THE SEAT'S.** A seat can hold two people and changes hands, and a manager's own single visit sits on it with no rep. `ownVisitsOf` (`visit-outcome.ts`) narrows the seat's rows to the visits the reader is the rep on BEFORE `pickLastNextStep`: in the commitments list (its comment follow-ups too), the call prep's next step, Add visit's "last next step" on the rep's own form, and the plan's follow-up due (`readerHrId`; "last seen" stays seat-wide). Only his own visit makes a promise his, and only his own later visit answers it; the products and the objection stay the customer's, seat-wide. Pinned by `tests/phoenix-crm-commitments.test.ts` §8.

<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
