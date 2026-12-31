---
paths:
  - "src/lib/approvals/fake-location-hold*.ts"
  - "src/lib/finance/requests-on-hold.ts"
  - "src/components/approvals-hub/fake-location-hold-band.tsx"
  - "app/**/approvals/on-hold/**"
  - "supabase/migrations/*fake_location_request_holds*"
  - "tests/fake-location-holds*"
---

# Module memory — Requests on hold for a fake location

**Scope:** The marketing requests and direct orders the administrator holds because a rep used a fake location on their customer: what holds one, who is told why, Release and Cancel, and every queue that leaves a held one out.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **A MARKETING REQUEST OR A DIRECT ORDER WHOSE CUSTOMER A REP USED A FAKE LOCATION ON WAITS FOR THE ADMINISTRATOR, WHO RELEASES IT OR CANCELS IT** (owner, 26 Dec 2026: *"if any marketing request or direct order have a customer which is used by fake app by rep held this marketing request to admin he can release or cancel"*). On record = a visit in `phoenix_crm_visits_left_out` whose reason starts "Fake location", or a refused try (`fake_location`), by ANY rep, on any list the doctor stands on. Only a request in approval is held, never a reversal and never one already approved. 🔴 **THE REQUEST NEVER MOVES**: it stays `pending_approval` with its steps, so a release puts it back exactly where it was. Never use the direct-order status `held` for this: that lane expires in 14 days and leaving it deletes the approvals. A release answers for the customers and the facts of that day; a NEW fake location holds it again. Pinned by `tests/fake-location-holds.test.ts`. Account: `docs/phoenix-crm-fake-location.md`, "The requests about that customer".
- 🔒 **WHY IT IS HELD IS SHOWN TO THE SUPER ADMIN ALONE** (owner, 26 Dec 2026: *"but of course show why held to admin"*). Everybody else reads `ON_HOLD_SENTENCE` (`loadRequestHold` answers `reasons: null`), the order's timeline says who and never why, and the requester of a cancelled one is told that the administrator cancelled it, never the reason. His written reason goes to the audit log and the hold row.
- 🔴 **THE DATABASE REFUSES EVERY DECISION WHILE A HOLD IS OPEN, WHOEVER SENDS IT, THE SUPER ADMIN INCLUDED** (`fake_location_hold_guard` on both request tables and both step tables). The app asks first (`assertNotOnHold`, which fails closed) so the person reads a sentence and not an error. The sweep and the ask triggers never fail the row they follow.
- 🔴 **A NEW LIST, COUNT, REMINDER OR MONEY FIGURE THAT ASKS AN APPROVER TO ACT LEAVES THE HELD ONES OUT WITH `requestsOnHold(kind)`**, because to every reader the request still stands at its step. Today: the marketing inbox, badge, hub line, daily backfill and SLA pass, the direct-order queue and badge, the WhatsApp reminders, finance ageing, the finance desk and the bell. He finds them on `/admin/approvals/on-hold` (Super Admin only), its count in the sidebar and the Needs You board; he is told once a hold, in-app, on Telegram and on the phone, never by email.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
