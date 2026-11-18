# Cluster audit — Marketing requests and ROI, direct orders, marketing functions, market awareness, Report It (prefix MKT)

Baseline `origin/main` (13 November 2026). Read-only audit. Method and format: `modules/README.md`.
Depth note: this cluster is about 100,000 lines. Route guards, the report-it module, share links, crons, the decision and cancel paths and the collection path were read line by line. The two giant services (marketing 10,785 lines, direct orders 9,200 lines) were sampled by function, not read end to end. Anything not read is in section 9.

## 1. Cluster summary

- **What it is.** Marketing spend requests (raise, evidence and validation photos, approval ladder, Finance, settlement and ageing, ROI); direct orders (raise, approval ladder, Finance booking and invoice, debt and settlement, closing month); the Product Manager's monthly marketing functions sheet and field feedback; market awareness activities; Report It (the pharmacovigilance register, patient data); live Google Sheet feeds and share links.
- **Size.** Domain code `src/lib/marketing-requests` 104 files / 41,692 lines; `direct-orders` 60 files / 24,640; `market-awareness` 12 / 3,882; `marketing-functions` 11 / 2,010; `sales-marketing-intelligence` 2 / 1,057; `report-it` 2 / 373; `pv-training` 3 / 440. Components: marketing-requests 32 files, direct-orders 36 (23,102 lines across the two), market-awareness 3, marketing-functions 5, report-it 3 (2,059 lines), pv-training 1. API: 58 marketing-request routes, 39 direct-order routes, 12 market-awareness, 5 marketing-functions, 1 marketing-field-feedback, 1 marketing (roi-refresh), 3 report-it, 3 share groups (direct-orders, marketing-requests, cv-lifecycle is another cluster), 9 crons. Pages: about 17 marketing-request pages under admin and about 14 under the portal, direct orders (admin desks, portal, report, share), ROI pages, `report-it`, `pharmacovigilance`. Apps Script: `docs/marketing-request-live-sheet.gs` (1,713 lines), `docs/direct-orders-live-sheet.gs` (2,010).
- **Condition.** Mature and heavily hardened. The money-moving and approval writes go through Postgres RPCs with row locks or compare-and-set (decide a marketing step, resubmit, reopen, apply a direct-order decision, record an offset, merge customers). Every mutation route sampled calls CSRF and `resolveAccessContext`, and the authority check sits in the service function, not the route. Share links are well built (256-bit token, mandatory expiry, revoke, creator-frozen scope, files as a separate grant, rate limit on the human surface, dead-token alerting, safe rotation). The weak spots are: Report It (the thinnest and most sensitive module: no audit trail on reads, no create check on the route, no retention, no onward workflow); two read-modify-write paths in money handling; two services of 9–11 thousand lines; a state machine that lives in RPC bodies and status strings while the workflow registry covers only four actions.

## 2. Module records

**MKT-01 · Marketing requests (lifecycle, approvals, finance)** — Location: `src/lib/marketing-requests/{service,workflow,cancel,resubmit-rule,reopen-rule,finance-hold,finance-ageing*,invoice-*,case-file-*,approver-detail,inbox-waiting}.ts`, `src/components/marketing-requests/`, `app/api/marketing-requests/**`, `app/(admin)/admin/marketing-requests/**`, `app/employee-portals/marketing-requests/**`, `app/marketing-requests`. Parent: none. Submodules: MKT-02 to MKT-05. Purpose: raise a spend request for a customer's pharmacy targets, approve it through an assigned ladder (control steps in `marketing_workflow_steps`, instances in `marketing_request_approval_steps`), return, reject, reopen, cancel, hold, Finance evidence, execution. Users: medical reps, managers (district, regional, national sales), Product Managers, Marketing Manager, CEO, Finance Manager and advisor, Super Admin, SFE. Features: section 3. DB: `marketing_requests`, `marketing_request_approval_steps`, `marketing_workflow_steps`, `marketing_request_types`, `marketing_control_settings`, `marketing_request_events` (trigger-written), `marketing_request_finance`, `marketing_customers`, `marketing_customer_pharmacies`, `marketing_request_report_share_links`; RPCs `phx_decide_marketing_request_step`, `phx_resubmit_marketing_request`, `phx_reopen_rejected_marketing_request`, `phx_merge_marketing_customers`, `phx_resolve_marketing_pharmacy_codes`. API: 58 routes. Connected: approvals hub, notifications, direct orders, CRM, sales master, venues. Business rules: `.claude/rules/marketing.md` (area is per line; coded venues only; resubmit restarts chain if cost, customer or targets change; same-pharmacy flag never blocks; notices after the answer). Navigation: rail (Marketing Requests) and portal hub cards. Access: assigned approver per rung, self-decision refused at the database, Finance rungs by role, control by Super Admin. Problems: F-MKT-005, 006, 007, 008, 012, 016. Status: Partial (service sampled). Evidence: `service.ts:4480-4560`, `migrations/20260829180000_marketing_finance_requirement_on_approval.sql:95-125`, `cancel.ts:125-180`.

**MKT-02 · Customer validation, venues and pharmacy codes** — `venue*`, `pharmacy-code-match.ts`, `sales-code-sync.ts`, `master-resolution.ts`, `validated-customer-transfer.ts` (1,779), `customer-merge*.ts`, `direct-order-venue-sync.ts`, crons `marketing-pharmacy-code-sync` (02:47 Cairo), `marketing-assignment-backfill`. Purpose: tie a pharmacy or doctor on a request to a sales customer through the distributor code, GPS photo and licence. Rules: `marketing-pharmacy-codes.md`, `marketing.md` (photo GPS is primary trust; codeless venues never reach Marketing). Problems: F-MKT-011 (resolver runs once). Status: Partial.

**MKT-03 · Marketing ROI (fact rebuild, verdict, tracker, coverage, scorecard)** — `roi-*.ts` (roi-report-service 2,135; coverage-report-service 1,199), `manager-scorecard*.ts`, `src/components/marketing-requests/marketing-roi-*.tsx`, `src/components/sales-marketing-intelligence/`, `app/api/marketing/roi-refresh`, `app/api/marketing-requests/{roi-tracker,roi-tracking,roi-business-report,coverage-report,manager-scorecard}`, pg_cron job `phoenix-marketing-roi-refresh` (hourly `20 * * * *`). DB: fact tables, `marketing_roi_refresh_runs`; RPCs `phx_refresh_marketing_roi_facts` (advisory-lock protected), `phx_marketing_roi_customer_dashboard`, `phx_marketing_roi_fast`, `phx_marketing_roi_latest_validated_period`. Rules: `marketing-roi.md` (verdict computed in three places by design; empty status list means approved only). Locked carve-out: ROI is the one exception to the closing source of truth. Problems: F-MKT-010, 014. Status: Partial.

**MKT-04 · Finance ageing, finance hold, doctor-list check, invoice nudges** — `finance-ageing*.ts`, `finance-hold.ts`, `invoice-overdue-nudge.ts`, `crm-list-check*.ts`, crons `marketing-invoice-overdue-nudge`, `marketing-list-check` (hourly), `marketing-field-capture-nudge`. Rules: `marketing-list-check.md` (flags, never blocks; Ageing has no execute control). Status: Partial.

**MKT-05 · Live sheet and share links (marketing side)** — `sheet-webhook.ts`, `sheet-token-rotation.ts`, `report-share-links.ts`, `app/api/share/marketing-requests/[token]/{feed,file}`, `docs/marketing-request-live-sheet.gs`, cron `marketing-requests-rotate-sheet-token`. Status: Audited (token model); Apps Script not run.

**MKT-06 · Direct orders** — `src/lib/direct-orders` (service 9,200; pharmacy-validation 1,910; approval-fields 835; invoice-extraction 565), `src/components/direct-orders/` (submit form 1,624), `app/api/direct-orders/**` (39), admin `(desks)`, portal, `app/share/direct-orders/[token]`, `app/api/share/direct-orders/[token]/{feed,file,live}`, `docs/direct-orders-live-sheet.gs`, crons `direct-orders-expire-held`, `direct-orders-probation`, `direct-orders-rotate-sheet-token`. DB: `direct_order_requests`, items, steps, events, `direct_order_marketing_offsets`, `direct_order_report_share_links`, pharmacy and venue tables; RPCs `phx_apply_direct_order_decision` (row lock `for update`), `phx_record_direct_order_offset` (locks both rows), `phx_create_direct_order_pharmacy`, `phx_rebuild_direct_order_sos_batch`, `phx_search_direct_order_customers`, `phx_direct_sales_reconciliation`. Rules: `direct-orders.md`; locked: month rule, offset moves no cash, duplicate flag never blocks. Access: `direct_orders` create, approve, read; Finance duties only for one named HR id or Super Admin (`finance-authority.ts:30-60`). Problems: F-MKT-005, 008, 009. Status: Partial.

**MKT-07 · Monthly marketing functions and field feedback** — `src/lib/marketing-functions` (service 731), `src/components/marketing-functions/`, `app/api/marketing-functions/{carry-forward,export,items,review,submit}`, `app/api/marketing-field-feedback`, portal pages. Rules: `marketing-functions.md` (her wording and colours final; product managers fill; bell only). All six routes carry an `assertPermission`. Status: Partial.

**MKT-08 · Market awareness** — `src/lib/market-awareness` (service 1,732; notifications 543; workflow 279; approvers 276), 12 API routes, admin and portal inbox. Approval chain with hold, finance and close steps. Guard: `assertPermission(access, "market_awareness", "read")` plus per-step `canDecideStep` in the service (`service.ts:473,589,637,699`). Status: Partial.

**MKT-09 · Report It (pharmacovigilance — patient data)** — `src/lib/report-it/{service,types}.ts` (373 lines), `src/components/report-it/` (form 897, employee dashboard 676, admin dashboard 486), `app/api/report-it/{submit,list,[id]}`, pages `(admin)/admin/report-it`, `report-it/new`, `(admin)/admin/pharmacovigilance` (hub), `employee-portals/report-it`. DB: `report_it_reports` (patient initials, sex, country, seriousness, outcome, suspected medicines, whole payload as jsonb, submitter identity), `report_it_dashboard_access` (per-person read-all grants, RLS `deny_all`), `report_it_audit_logs` (no code reads or writes it). Access: submit any authenticated user; read-all by `report_it:export` (three roles: Super Admin, and two others per `permissions.ts:1153,1267,1409`) or a row in `report_it_dashboard_access`; everyone else sees only their own rows. Problems: F-MKT-001 to 004. Status: Audited.

**MKT-10 · PV training evidence** — `src/lib/pv-training` (access 21, server 13, training-sheets 406), `app/employee-portals/pv-training-evidence`. Gate is one HR id (the QPPV's own account), by the owner's word. No API route. Status: Partial.

## 3. Feature list

| Feature | Module | Who | Where | Notes |
|---|---|---|---|---|
| Raise, save draft, submit marketing request | MKT-01 | Reps, managers | `/employee-portals/marketing-requests`, `/api/marketing-requests` | targets must be the customer's validated links |
| Approve / reject / return a rung | MKT-01 | Assigned approver | `/api/marketing-requests/[id]/decision` | RPC atomic; self-decision refused in DB |
| Resubmit a returned request | MKT-01 | Requester | `[id]/resubmit` | one RPC; restart rule in `resubmit-rule.ts` |
| Reopen a rejected request | MKT-01 | Admin | `[id]/reopen` | RPC |
| Cancel | MKT-01 | Role-gated (`cancel.ts`) | `[id]/cancel` | compare-and-set on status |
| Comment and conversation | MKT-01 | Participants | `[id]/comment`, `[id]/conversation` | |
| Case file, approver detail, customer dossier | MKT-01 | Approvers | `[id]/case-file`, `approver-detail`, `customer-dossier` | same-pharmacy flag shown, never blocks |
| Inbox and history | MKT-01 | Approvers | `inbox`, `inbox/history` | own inbox, not the hub |
| CEO approvals list and email | MKT-01 | Marketing Manager, CEO, Super Admin | `ceo-approvals`, `ceo-approvals/email` | an email path |
| Finance evidence upload, finance hold, ageing | MKT-04 | Finance | `finance-evidence`, `finance-hold`, `finance-ageing` | Ageing has no execute control |
| Settle request against direct-order debt | MKT-06 | Finance officer, Super Admin | `direct-order-offset` POST/DELETE | no cash moves (locked) |
| Control: steps, request types, settings | MKT-01 | Super Admin | `control` | writes `marketing_control` audit row |
| Customer validation, drafts, GPS photo | MKT-02 | Reps, SFE | `validation` | |
| Validated customers, transfer, revert transfer | MKT-02 | Admin | `validated-customers/**` | |
| Customer merge, venue merge | MKT-02 | Super Admin | `customer-merge`, `venue-merge` | one transaction |
| Vendors allow / hide | MKT-02 | Super Admin | `vendors` | cannot hide a vendor with live customers |
| Pharmacy code lookup, place search, reverse geocode | MKT-02 | Reps | `pharmacy-code-lookup`, `place-search`, `reverse-geocode` | |
| Nightly pharmacy code sync | MKT-02 | System | cron `marketing-pharmacy-code-sync` | refuses to retire over 500 codes |
| Assignment backfill | MKT-02 | System | cron `marketing-assignment-backfill` | |
| Doctor-list check and board | MKT-04 | Managers | `list-check`, cron hourly | flags only |
| Bulk upload of requests | MKT-01 | Admin | `bulk-upload` | |
| ROI tracking, tracker, business report, coverage, scorecard, explain, view sales, workbook exports | MKT-03 | Marketing roles, CEO, managers by scope | `roi-tracking*`, `roi-tracker`, `roi-business-report`, `coverage-report*`, `manager-scorecard`, `[id]/roi-explain`, `[id]/view-sales/export` | exports repeat the screen |
| ROI refresh status and manual run | MKT-03 | Super Admin, CEO | `/api/marketing/roi-refresh` | hourly pg_cron otherwise |
| Track-direct-sales switch | MKT-03 | Super Admin | `[id]/track-direct-sales` | default true |
| Marketing live Google Sheet feed and photo files | MKT-05 | Owner's sheet | `/api/share/marketing-requests/[token]/{feed,file}` | bearer token |
| Rotate sheet token | MKT-05 | System | cron `marketing-requests-rotate-sheet-token` | observe-then-revoke |
| Sheet refresh ping | MKT-05 | System | `sheet-webhook.ts` | fire-and-forget |
| Raise direct order, revise a returned one | MKT-06 | Reps, DMs | `/api/direct-orders/submit`, `[id]/revise` | |
| Approve direct order | MKT-06 | Ladder | `[id]/decision` | RPC with row lock |
| Book sales month, record collection, service fee, invoice, reverse | MKT-06 | Finance officer, Super Admin | `[id]/sales-month`, `collection`, `service-fee`, `invoice`, `reverse` | one HR id |
| Invoice extraction (AI) | MKT-06 | Finance | `invoice-extract` | through the one AI door |
| Held orders: list, decide, notify, expire | MKT-06 | Desk, cron | `held/*`, cron `direct-orders-expire-held` | |
| Pharmacy validation, registry, directory, acknowledge, reject | MKT-06 | Reps, SFE | `pharmacies/**`, `pharmacy-validations/**` | |
| Probation of unpaid pharmacies | MKT-06 | System | cron `direct-orders-probation` | |
| Variances, caps, counters, needs-action count | MKT-06 | Various | `variances`, `caps`, `rep-counters` | |
| Direct-order report, export, share links (feed, live with passcode, file) | MKT-06 | Managers, outside recipients | `report/export`, `/share/direct-orders/[token]`, `/api/share/direct-orders/[token]/*` | passcode on human view |
| Cleanup, close orphaned, repair rung | MKT-06 | Super Admin, SFE | `cleanup`, `[id]/close-orphaned`, `[id]/repair-rung` | |
| Rotate direct-order sheet token | MKT-06 | System | cron `direct-orders-rotate-sheet-token` | |
| Monthly marketing functions sheet: items, submit, review, carry forward, Excel export | MKT-07 | Product Managers, Marketing Manager | `/api/marketing-functions/*` | bell only |
| Field visit feedback | MKT-07 | Product Managers, NSM read | `/api/marketing-field-feedback` | rate limited |
| Market awareness: create, submit, withdraw, decide, finance, close, tracking, comment, inbox | MKT-08 | Reps, ladder, Finance | `/api/market-awareness/**` | |
| Submit adverse-event report | MKT-09 | Any signed-in employee | `/employee-portals/report-it`, `/admin/report-it/new`, `/api/report-it/submit` | |
| List and open reports, KPIs, Excel export | MKT-09 | Read-all holders; own rows for others | `/admin/report-it`, `/api/report-it/list`, `[id]` | export is client-side from the list |
| PV training evidence sheet | MKT-10 | QPPV only | `/employee-portals/pv-training-evidence` | |

## 4. Findings

**F-MKT-001 · Medium · Security · VERIFIED.** `app/api/report-it/submit/route.ts:27-37`, `src/lib/report-it/service.ts:42-85`. The submit route checks only that the caller is signed in. It does not call `assertPermission(access, "report_it", "create")`, although the admin page does (`app/(admin)/admin/report-it/new/page.tsx` line 20). The payload is cast and stored as raw jsonb with no schema check, size limit or rate limit; a payload missing `reactions` or `medicines` throws a TypeError at `service.ts:46,51`, returned as a generic 400. Impact: a role that was denied `create` can still post; arbitrary content and size land in a patient-data table. Fix: add the permission check, a schema, a body limit and `assertApiRateLimit`. Complexity Low. Acceptance: a role without `report_it:create` gets 403; oversize body 413. Tests: route test for denied role and bad payload.

**F-MKT-002 · High · Security · VERIFIED.** `src/lib/report-it/service.ts:103-177`; `report_it_audit_logs` has no reader or writer in `src/` or `app/` (grep of the table name found nothing). Reading any patient report, by a read-all holder, is not logged. The table exists (baseline migration, FK to `report_it_reports`) but nothing uses it. Impact: for patient data there is no answer to who opened which report and when; a regulator or a breach review cannot be served. Fix: write a required audit row on `getReport` and on list when more than one row is returned, via `writeRequiredAuditLog`. Complexity Low-Medium. Acceptance: each open of `/api/report-it/[id]` by a read-all holder leaves one row naming the viewer and report number. Tests: service test counting audit rows.

**F-MKT-003 · Medium · Security / Performance · VERIFIED.** `app/api/report-it/list/route.ts:30-31`, `service.ts:109-111,151`. `limit` and `offset` come from the query string without a cap or a number check, and the query is `select("*")`, so one read-all holder can pull every report, full payload and submitter identity, in one call. The admin screen needs the summary columns only. Fix: cap `limit` (for example 100), validate numbers, select summary columns for the list and the payload only for one report. Complexity Low.

**F-MKT-004 · Medium · Functional · LIKELY.** `service.ts:73` sets `status: "submitted"` and nothing later changes it; no notification references Report It (no match in `src/lib/notifications`, `src/lib/email`). A serious adverse event is stored and waits for someone to open the dashboard. Business impact: pharmacovigilance reporting normally runs on a clock. Confirm by asking whether the QPPV is told another way. Fix: notify the safety desk on submit (bell, never email with patient data), add statuses and an assigned reviewer. Complexity Medium.

**F-MKT-005 · Medium · Database · VERIFIED code path, effect LIKELY.** `src/lib/direct-orders/service.ts:7973-8060` (`recordDirectOrderCollection`). It reads the order and the offset total, computes the remainder in application code, then updates with `.eq("id", ...)` and no lock or compare-and-set. `phx_record_direct_order_offset` locks the order and rewrites the same remainder. A collection and a settlement landing together, or two collections, can overwrite each other, leaving `remaining_amount` out of step with value, cash and offsets. The 04:40 reconciliation check may catch it later. Fix: move the collection into an RPC that locks the row (as the offset does), or add a version guard. Complexity Medium. Acceptance: two parallel writes leave remainder equal to value minus cash minus offsets. Tests: concurrency test.

**F-MKT-006 · Medium · Reliability · LIKELY.** `src/lib/marketing-requests/service.ts:4500-4527` and the reject/return branch of the RPC (`migrations/20260829180000_…sql:142-152`); `cancel.ts:160-175`. Decide pre-checks `status = pending_approval` in application code, then the RPC locks only the step (`status = 'current'`) and updates the request with `WHERE id = …` and no status condition. Cancel flips the request by compare-and-set but does not close the current step (no step handling in `cancel.ts`). A cancel landing between the pre-check and the RPC can be overwritten to rejected or returned. Narrow window, rare. Fix: add `AND status = 'pending_approval'` in the RPC and raise on no row; have cancel close open steps. Complexity Low-Medium. Confirm: a test that cancels between the two calls.

**F-MKT-007 · Medium · Architecture · VERIFIED.** `src/lib/marketing-requests/workflow.ts:12-17`. The workflow registry guards only four marketing actions (create draft, create validation record, update control step, upload finance evidence). Approve, reject, return, resubmit, reopen, cancel, hold and execute are enforced in RPC bodies and status strings, so the registry's view of legal transitions and the real one can diverge, and "which transitions are legal" has no single place. Direct orders use the registry in `direct-orders/workflow.ts`; market awareness has its own `workflow.ts`. Three state machines, three styles. Fix: a transition table (status, action, from, to, role) shared by RPC checks and UI. Complexity High.

**F-MKT-008 · High · Code quality · VERIFIED.** `src/lib/marketing-requests/service.ts` 10,785 lines; `src/lib/direct-orders/service.ts` 9,200; also `roi-report-service.ts` 2,135, `pharmacy-validation.ts` 1,910, `validated-customer-transfer.ts` 1,779, `direct-order-submit-form.tsx` 1,624, `marketing-coverage-report-workspace.tsx` 1,609, `roi-tracker` 1,267, `market-awareness/service.ts` 1,732. Impact: review and change risk on the money and approval paths; every defect above sits in a file nobody can hold in mind. Fix: split by lifecycle stage along the existing function groups, no behaviour change. Complexity High.

**F-MKT-009 · Medium · Security · VERIFIED.** `report_it_dashboard_access` is read in `service.ts:22-26` but nothing in the code writes it. The per-person read-all grant is therefore handed out by hand in SQL, with no screen, no audit row and no review list. Same gap as F-MKT-002 for who may read patient data. Fix: a Super Admin screen to grant, revoke and list, with required audit rows. Complexity Medium.

**F-MKT-010 · Low · Security / Architecture · VERIFIED.** `app/api/marketing/roi-refresh/route.ts:11` hard-codes `new Set(["Super Admin","CEO"])` instead of a permission resource. Not wrong, but outside the matrix and the access registry's usual shape. Fix: a permission resource. Complexity Low.

**F-MKT-011 · Medium · Architecture · LIKELY (documented rule).** `.claude/rules/marketing-pharmacy-codes.md`: `phx_resolve_marketing_pharmacy_codes` runs once at capture and never again, so a code entered before the sales master knew its pharmacy stays `unresolved` for good; counts of untraceable codes are inflated. Matching is by distributor code and GPS, not by name, which is sound, but the one-shot resolver leaves stale verdicts. Fix: a re-resolve job that never overwrites a signed human verdict (`validation_notes`). Not recorded as reversal of a locked rule: it is a documented gap.

**F-MKT-012 · Low · Security · LIKELY.** `src/lib/direct-orders/report-share-links.ts:107-120,214-224`; marketing equivalent. The share token is stored in clear in the `token` column and looked up by equality; only the passcode is hashed. History shows the table was once readable by `anon` (header of `sheet-token-rotation.ts`), fixed since. If any grant regresses, the whole credential is readable. Also the feed surface has no per-IP rate limit (only `live` has, `live/route.ts:44-45`); a 256-bit token makes guessing impractical. Fix: store a hash of the token and compare the hash; rate limit the feed. Complexity Medium (the Apps Script holds the token, so it needs a rotation).

**F-MKT-013 · Low · Reliability · UNVERIFIED.** `docs/marketing-request-live-sheet.gs` and `docs/direct-orders-live-sheet.gs` are 1,713 and 2,010 lines of Apps Script kept as documentation. Whether the deployed script equals the file, and who can edit it, needs a look inside Google. A rotated token that the script fails to store is covered by the observe-then-revoke design.
- **19 November 2026 — Still unverified.** Both sheet links are live (each read within the 10 minutes before 01:10 Cairo), but neither script sends its version, so Phoenix cannot tell which copy is deployed. Only the owner of the two Google Sheets can settle it: compare Extensions → Apps Script with `docs/marketing-request-live-sheet.gs` and `docs/direct-orders-live-sheet.gs` (both last changed on 31 October), and read the editor list under Share.

**F-MKT-014 · Low · UX · REFUTED on 19 November (UNVERIFIED at the audit).** ROI figures come from fact tables refreshed hourly. A status read exists (`roi-refresh` GET, `roi-refresh-panel.tsx`), but whether the Tracker, Coverage and Scorecard pages show the age of the data to every reader was not confirmed in code. Confirm in the browser.
- **19 November 2026 — Refuted.** Each page states how far its data reaches: the tracker (“Validated sales through” a month, `marketing-roi-live-tracker.tsx:1033-1034`), coverage (“Sales data current through” a month, `marketing-coverage-report-workspace.tsx:771-800`) and the scorecard (loaded to a month, read as of a Cairo time, `marketing-manager-scorecard.tsx:185-187`). The hourly ROI rebuild ran 168 of 168 times in the last 7 days. One small gap remains: no page shows the rebuild time, so a stopped rebuild would not show on screen.

**F-MKT-015 · Low · UX · LIKELY.** The direct-order submit form is a single 1,624-line client component and the Report It form 897 lines, both filled on a phone. Not measured at 375px. Confirm with a mobile look.

**F-MKT-016 · Low · Architecture · VERIFIED.** All 97 marketing and direct-order mutation handlers delegate authorisation to the service function; the route itself carries only CSRF and `resolveAccessContext`. A new route that forgets the service call would be open to any signed-in user. The access registry (`src/lib/security/access-registry.ts`) lists routes, but a test that every mutating route reaches an assert was not seen. Fix: a lint or test that fails a mutating route with no permission call in its call chain.

## 5. Cross-module integrations

| Source → Destination | Shared | Trigger | Implementation | Failure / risk | Authorization |
|---|---|---|---|---|---|
| Marketing request → Notifications | approver assignment, decision, return, finance, overdue invoice, CEO approvals email | each step | `service.ts` ~3341-3530 with unique `idempotency_key`; inside `afterResponse` | duplicate-send prevented by key; failure never fails the answer (locked) | per step role |
| Direct order → Notifications | approvals, held notices, approved email, probation | submit, decide, cron | `service.ts:7544 dispatchDirectOrderApprovedEmail`, `sendHeldDirectOrderNotices` | email on approval is a real outbound path | |
| Marketing functions → Notifications | bell to the author's manager, reviewer to author | submit, review | `marketing-functions/notify.ts` | bell only (locked) | |
| Market awareness → Notifications | each stage | decide | `market-awareness/notifications.ts` (543 lines) | | |
| Report It → Notifications | none found | | | F-MKT-004 | |
| Marketing request → Direct orders | settlement offset, same-pharmacy flag, campaign picker, ROI direct tracking | Finance action, request view | `marketing-offset-service.ts`, `loadSamePharmacyFlagForMarketingRequest`, `listDirectOrderCampaignOptions` | offset vs collection race (F-MKT-005) | Finance officer |
| Marketing customer → Direct-order venue | each validated pharmacy crosses | after validation save | `direct-order-venue-sync.ts` (716) | one venue per marketing pharmacy | |
| Marketing → Sales master | distributor codes, bricks | capture and nightly | `sales-code-sync.ts`, resolver RPC | F-MKT-011 | cron secret |
| Marketing / direct orders → Closing | direct orders in `phx_monthly_closing_direct`; ROI reads attribution ledger | closing, hourly rebuild | RPCs | month rule locked | |
| Marketing → CRM | doctor list pick, list check | request create, hourly | `crm-doctor-pick*.ts`, `crm-list-check.ts` | flags only | |
| Both → Google Sheets | CSV feed, refresh ping | change, 60 s timer | `sheet-webhook.ts`, share routes | ping failure swallowed, sheet self-refreshes | bearer token |
| Direct orders → AI | invoice extraction | upload | `invoice-extraction.ts` via the one AI door | | Finance |

## 6. End-to-end workflows

**Marketing request.** Rep opens the portal and picks a validated customer and its coded pharmacies (target must be one of the customer's validated links, `target_not_linked_to_customer`). Draft saved, evidence and validation photos stored (`evidence-photo-storage.ts`, upload after the row is written, removed if the index write fails). Submit builds the approval steps from `marketing_workflow_steps` and notifies the first approver. Each approver decides at `/decision`: the service checks the step is assigned to the actor, the actor is not the requester, status is pending, and reject/return are allowed on that rung, then `phx_decide_marketing_request_step` stamps the step with a status guard and moves the request (reject closes later rungs; return sets the returned step; approve opens the next, the final one arms Finance). A return restarts the chain only if cost, customer or targets changed. Finance: CEO approval, execution rung, finance evidence, invoice status, hold and release, ageing and the overdue-invoice nudge. Settlement against a direct order's debt (locked rule) is Finance-only. ROI: hourly rebuild of fact tables, verdict by `resolveRoiResultStatus` (also in two SQL functions), tracker, coverage and scorecard read the facts. Tables written: `marketing_requests`, steps, events, finance rows, notifications and deliveries, audit.

**Direct order.** Rep validates the venue (GPS photo, code or licence), raises the order (lines, deal, optional campaign), submit checks `direct_orders:create`. Ladder decisions call `phx_apply_direct_order_decision` (row lock). On final approval Finance books the sales month (counts in the booked month at the pharmacy's brick and area, locked), uploads the invoice, records collections and service fees; a settlement from a marketing request lowers the debt without cash. Returned orders go back to the requester only; an order whose requester left is closed by Super Admin. Held orders (pharmacy not validated) expire by cron. Nightly 04:40 reconciliation compares order value with sums.

**Report It.** Employee fills the form on the portal or admin shell, `POST /api/report-it/submit` stores one row with the full payload. Read-all holders see the dashboard and export to Excel in the browser; others see only their own rows. No status change, no notice, no audit of reads (F-MKT-002, 004).

**Live sheet.** Owner mints a link with an allow-files flag and an expiry; the Apps Script holds the token and imports the CSV bundle every 60 seconds (hourly 23:00 to 08:00); a change pings the script's web app with a separate secret; rotation mints, pushes, observes use, then revokes.

## 7. Duplicated or conflicting business rules

- ROI verdict computed in three places (`resolveRoiResultStatus` plus two SQL functions); documented in `marketing-roi.md`, pinned by tests. Intended, a risk if one changes alone.
- Three state machines (registry for direct orders, RPC-only for marketing, own file for market awareness) — F-MKT-007.
- "Finance duty" defined once (`finance-authority.ts`) but marketing ageing and finance rungs use roles; two authority models in one flow.
- Remainder of a direct order derived in app code (`collection-rules.ts`, `offset-rules.ts` with its own `round2`) and in the offset RPC.
- Area identity: `areas.line_id` is null so an area alone does not identify a line (rule in `marketing.md`).

## 8. Owner-locked — decision records

- **Finance's direct-order duties belong to one HR id** (`finance-authority.ts:30`, "deliberate and is NOT relaxed here"). Risk noted: if that person is absent or leaves, booking a month and recording cash stops except for Super Admin. Single point of reassignment exists.
- **PV training evidence only in the QPPV's account** (`pv-training/access.ts`, owner 2026-11-09). Risk noted: one person, no deputy.
- **A settlement against a direct order's debt moves no cash; paid amount stays cash only.** Risk noted: the two writers of the remainder (F-MKT-005) are where this rule can drift.
- **A resubmit that changes cost, customer or targets restarts the chain; a hand edit of a request leaves no history unless status or cost changed** (`marketing-roi.md`). Noted, not a finding.

## 9. Not inspected, and why

- The bodies of `marketing-requests/service.ts` and `direct-orders/service.ts` beyond the decide, cancel, collection and guard paths (about 18,000 lines): too large for this pass.
- SQL bodies of the ROI functions and the hourly rebuild, and live row counts: needs a database read, which is forbidden here.
- The Apps Script as deployed in Google: not reachable.
- Which three roles hold `report_it:export` was read from `permissions.ts` line numbers only; the two roles besides Super Admin were not named from the matrix.
- Per-route guards for the 35 marketing routes not sampled (coverage-report, validated-customers, bulk-upload and others): the pattern held in the 28 read, not proven for all.
- Role matrix overrides in `role_permission_overrides` (could widen or narrow access at runtime).
- UI behaviour at 375px, ROI staleness banners, notification templates and recipients per step: need a browser or the notification module's records.
- Handler guard table (sampled, line numbers are of `resolveAccessContext` in the route and the service guard):

| Route | Method | Guard | Line |
|---|---|---|---|
| marketing-requests/[id]/decision | POST | CSRF, access, assigned-step and self-decision checks, DB self-refusal | route 19-23; service 4509-4511 |
| marketing-requests/[id]/cancel | POST | CSRF, access, role gate | 23-27 |
| marketing-requests/control | PATCH | CSRF, access, Super Admin in service | 62-65 |
| marketing-requests/finance-hold | POST | CSRF, access, `assertMarketingFinanceHoldAccess` | route 58-61; `finance-hold.ts:97` |
| marketing-requests/direct-order-offset | POST, DELETE | CSRF, access, `canRecordDirectOrderCollection` | route 34-37, 57; `marketing-offset-service.ts:64` |
| marketing-requests/customer-merge | POST | CSRF, access, Super Admin | 29 |
| marketing-requests/validated-customers/[id]/transfer | POST | CSRF, access | 20-24 |
| direct-orders/submit | POST | CSRF, access, `direct_orders:create` | route 13-15; service 4344 |
| direct-orders/[id]/decision | POST | CSRF, access, `direct_orders:approve` | route 15-18; service 4928 |
| direct-orders/[id]/invoice | POST | CSRF, access, service guard | 19-21 |
| direct-orders/[id]/collection | POST | CSRF, access, `read` then Finance officer | route 22-24; service 7977 |
| direct-orders/[id]/service-fee | POST | CSRF, access | 21-23 |
| direct-orders/[id]/reverse | POST | CSRF, access | 13-16 |
| direct-orders/cleanup | POST | CSRF, access, Super Admin or SFE in service | 24-26 |
| direct-orders/invoice-extract | POST | CSRF, access | 27-29 |
| direct-orders/[id]/close-orphaned | POST | held-desk access | service 2884 |
| marketing/roi-refresh | GET, POST | CSRF, role set | 17-19, 52-56 |
| market-awareness | POST | CSRF, access, `market_awareness` | 27-29 |
| market-awareness/[activityId]/decision | POST | CSRF, access, `canDecideStep` | 34-37 |
| market-awareness/[activityId]/finance | POST | CSRF, access | 13-16 |
| marketing-field-feedback | POST | CSRF, `assertPermission create`, rate limit | 17-22 |
| marketing-functions (5 routes) | POST/GET | `assertPermission` in each | counted 4-6 guard hits each |
| report-it/submit | POST | authentication only | 27-31 (F-MKT-001) |
| report-it/list | GET | authentication; read-all or own rows in service | 16-35 |
| report-it/[id] | GET | authentication; read-all or own row | 22-34 |
| cron marketing-list-check, pharmacy-code-sync | GET | `assertCronAuthorized` | 18, 26 |
| share direct-orders feed | GET | token, expiry, revoke, creator scope | 28-31 |
| share direct-orders live | POST | token, passcode, two rate limits | 44-45 |

No unguarded mutation was found in the 28 handlers read, other than the missing permission check on Report It submit.
