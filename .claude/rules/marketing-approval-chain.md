---
paths:
  - "src/lib/marketing-requests/{cancel,reopen-rule}*"
  - "src/lib/marketing-requests/product-watchers*"
  - "app/employee-portals/marketing-requests/watching/**"
  - "src/components/marketing-requests/marketing-watched-requests*"
  - "tests/*marketing-product-watchers*"
  - "tests/*{marketing-cancel-request,marketing-reject-terminalises,marketing-reopen-rejected-request,marketing-finance-requirement-on-approval,direct-orders-and-marketing-atomic}*"
  - "supabase/migrations/*{marketing_decide,marketing_reject_terminalises,marketing_reopen_rejected,marketing_resubmit_atomic,marketing_refuse_self_approval,marketing_finance_requirement_on_approval}*"
---

# Module memory — Marketing approval chain — deciding, cancelling, reopening and resubmitting a request

**Scope:** The database functions that move a marketing request through its approval rungs (phx_decide_marketing_request_step, phx_cancel_marketing_request, the reopen and the resubmit) and the locks and status guards that keep two of them from overwriting each other.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **A MARKETING DECISION LOCKS THE REQUEST AND REFUSES UNLESS IT IS STILL `pending_approval`; CANCEL CLOSES THE OPEN RUNGS IN THE SAME TRANSACTION** (enterprise audit F-MKT-006, 2026-11-13; migration `20261113161619`). `phx_decide_marketing_request_step` takes `marketing_requests … FOR UPDATE` first and both of its request UPDATEs carry `AND status = 'pending_approval'`; the refusal `marketing_request_not_pending` maps to the pre-check’s own 409. `cancelMarketingRequest` goes through `phx_cancel_marketing_request` (compare-and-set on the status read, then every `current`/`pending` non-CC rung → `skipped`, then — since 19 Nov 2026, the 5-argument form in `20261119145916` — its audit row, in the same transaction). A re-definition of the decide function copies the latest body and keeps both guards. Pinned by `tests/direct-orders-and-marketing-atomic.test.ts`.
- 🔒 **A PRODUCT WATCHER FOLLOWS EVERY REQUEST FOR HIS NAMED PRODUCTS WITH NO RUNG — HE READS, IS TOLD AND COMMENTS, AND NEVER DECIDES** (owner, 2026-11-19: Ahmed SharafEldeen, Guamusin and Ivyronc only — "he can not approve or reject but he can comment"). The list is `MARKETING_PRODUCT_WATCHERS` in `src/lib/marketing-requests/product-watchers.ts`, BY HR ID, never his product scope (that holds two more codes) and never a role. He gets the full Case File (arm `product_watcher`, conversation mounted), every assigned/returned/approved/rejected/completed move as an in-app, Telegram and push notice in watcher wording (never "needs your approval", never the due-date or overdue reminders, never email), every conversation message, and Watched Products (`/employee-portals/marketing-requests/watching`, drafts excluded, history included). Never give a watcher an approval step to "fix" his access. Pinned by `tests/marketing-product-watchers.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
