# Cluster audit — Phoenix CRM and field CRM analytics (prefix `CRM`)

Baseline: `origin/main` worktree `_wt-enterprise-audit`, 13 November 2026. Read-only. Rules files read: `phoenix-crm`, `crm`, `crm-unified-doors`, `crm-kpis`, `coaching`, `rep-ranks`, `weekly-planning` (headline pass over every bullet) and the headlines of every `phoenix-crm-*`, `crm-*` file. Only the web app is in scope.

## 1. Cluster summary

This cluster is the reps' own CRM inside the web portal (the visit form, the day, plans, place validation, list admission, approvals, silent integrity boards), the field analytics that grew out of the retired iReports360 feed (KPIs, reps list, CRM Master, double-visit analytics, field activity, plan verification), and the coaching, ranks, weekly-planning and visual-aid modules around them.

Size, measured from the tree:

| Item | Count |
| --- | --- |
| `src/lib/phoenix-crm/` | 316 files, about 104,000 lines (159 top-level files, 158 in `server/`) |
| `src/lib/crm/` | 142 files, about 48,500 lines |
| Other domain folders (`crm-integrity`, `double-visit-analytics`, `field-activity`, `weekly-planning`, `coaching`, `visual-aids`, `rep-ranks`, `place-review-deck`, `verified-captures`, `venues`, `evidence`, `visits-report`) | about 33,000 lines |
| `src/components/phoenix-crm/` | 111 `.tsx` files, 104 of them `"use client"` |
| Pages | admin shell about 40 (11 under `field-crm`, 11 under `phoenix-crm`, 9 under `(admin)/coaching`, the rest single pages); portal about 39 (training-manager 8, visits 8, kpis 5, field-crm 4, one `phoenix-crm`) |
| API handlers | `phoenix-crm` 128, `weekly-plans` 18, `coaching` 10, `crm` 8, `visual-aids` 5, `verified-captures` 2, `rep-ranks` 1, CRM crons 8 |
| Tables created by `phoenix_crm_*` migrations | about 70 in 192 migration files whose names carry `phoenix_crm` |

`phoenix-crm` handlers by sub-group: `list` 25, `manager-plans` 20, `validation-reviews` 8, `plans` 8, `recording` 6, `visit-report` 4, `visit-asks` 4, `double-visit-requests` 4, `voice` 3, `visits` 3, `photos` 3, `day-interviews` 3, `test-approvals` 2, `reports` 2, `place-notes` 2, `monthly-plans` 2, `forecast` 2, and 27 single-handler groups (`today`, `day-start`, `location`, `call-prep`, `settings`, `team`, `overview`, `admin-delete`, `administrator`, `master-list`, and others).

Condition: the module is unusually well documented and defended. Every one of the 128 `phoenix-crm` handlers calls `assertPermission` and `resolvePhoenixCrmViewer`; every mutating one calls `assertSameOriginMutation`; visits are idempotent on a client-minted id; the offline queue asks the server before it sends. The real weaknesses are structural: files of 2,000 to 4,800 lines, a vendor-era layer that the retirement of 6 November has not yet removed from the code, two or three places that restate the same figure, and a handful of reads that still go around the paging rules the module wrote for itself.

## 2. Module records

### CRM-01 · Phoenix CRM core (the reps' own CRM)
- **Location:** `src/lib/phoenix-crm/` (`server/` 158 files), `src/components/phoenix-crm/`, `app/api/phoenix-crm/` (128), `app/employee-portals/phoenix-crm`, `app/(admin)/admin/phoenix-crm` (11 pages).
- **Parent / submodules:** none / CRM-02 to CRM-12.
- **Purpose:** the rep's day, visits, lists, plans and validation on a phone browser, and the manager and SFE boards over them.
- **Primary users:** Medical Rep, District Manager (incl. acting), Product and Group Product Manager, Training Manager, NSM, SFE Manager, Super Admin; CEO and RSM for some boards.
- **Main features:** see section 3.
- **Database:** `phoenix_crm_visits`, `_customers`, `_places`, `_plans`, `_countable_visits` (view), `_location_integrity`, `_photo_uploads`, `_day_starts`, `_settings`, `_team_starts`, `_validation_reviews`, `_shared_places`, `_place_match_answers`, `_visit_companions`, `_rep_entry_days_cache`; function `phoenix_crm_territory_customers`, `phoenix_crm_planned_day`, `phoenix_crm_started_team_seats()`, `phoenix_crm_contact_truth_calc()`; storage bucket `phoenix-crm-photos` (private, 2 MiB, JPEG only, `supabase/migrations/20260916150000_phoenix_crm.sql:481`). Visit indexes seen: `(customer_id, visit_date)`, `(visit_date, is_test)`, `(seat_id, visit_date)`, unique `(photo_path)`.
- **API:** 128 handlers; one AI door (`src/lib/ai/openai-client`) used by `signboard-check.ts`, `schedule-check.ts`, `comment-reading.ts`.
- **Connected modules:** payroll deductions, probation, Employee 360, private calendar, outstation, notifications, org/organogram, sales closing (targets), business review.
- **Business rules:** `.claude/rules/phoenix-crm*.md` (26 files). Key: blind app and four exceptions, 02:00 day, AM · PM · Pharmacies, no email ever, live-team gate, GPS of the live photo is the primary trust.
- **Navigation:** portal hub `/employee-portals/phoenix-crm` and the rep's field-CRM pages; admin rail "Phoenix CRM" (11 pages).
- **Access:** `phoenix_crm` permission with read / create / update, then per-route viewer scope (`resolvePhoenixCrmViewer`); Super Admin-only routes narrowed again in the service (`admin-delete.ts:29`).
- **Problems:** F-CRM-004, 005, 007, 009, 010, 012, 013, 014.
- **Audit status:** Partial (route layer and the visit path read in full; domain bodies sampled). **Evidence:** `app/api/phoenix-crm/visits/route.ts:11-60`, `src/lib/phoenix-crm/server/visits.ts:1544-2100`.

### CRM-02 · Visit recording (form, day start, outbox)
- **Location:** `src/components/phoenix-crm/visit-log-form.tsx` (1,452), `visit-outbox-*.ts(x)` (4 files, 355), `src/lib/phoenix-crm/visit-outbox.ts` (238), `visit-resend-rules.ts`, `server/visits.ts` (2,100), `app/api/phoenix-crm/{visits,visit-resend-report,day-start,day-activities,today,call-prep}`.
- **Purpose:** save one visit once, from a phone with poor signal.
- **Database:** `phoenix_crm_visits` (id is the client-minted visit id), `phoenix_crm_visit_companions`, `phoenix_crm_day_starts`, `phoenix_crm_photo_uploads`, view `phoenix_crm_countable_visits`.
- **Problems:** F-CRM-004, F-CRM-005. **Status:** Audited (outbox end to end). **Evidence:** `visit-outbox.ts:60-238`, `visit-outbox-engine.ts:1-105`.

### CRM-03 · Location and camera capture
- **Location:** `capture-location.tsx`, `location-receiver.ts`, `live-photo-capture.tsx`, `use-silent-fix.ts`, `speak.tsx`, `src/lib/phoenix-crm/server/photos.ts`, `capture-client.ts`, `location-integrity.ts`, `app/api/phoenix-crm/{location,photos/*,voice/*,recording/*}`.
- **Purpose:** timestamped live photo with the phone's own GPS, voice notes, recordings.
- **Database:** `phoenix_crm_photo_uploads` (slot row, issue time), `phoenix_crm_location_integrity`, bucket `phoenix-crm-photos`; photo reads are signed for 900 s and memoised (`photos.ts:34-36`).
- **Details:** high accuracy, `maximumAge: 0`, 30 s timeout (`live-photo-capture.tsx:423`, `location-receiver.ts:179`); slot allowance 90 an hour per rep (`photos.ts:31`); path scope check on every signed read (`photos.ts:213-222`); 2 MiB bucket cap.
- **Status:** Audited. **Problems:** F-CRM-015.

### CRM-04 · Plans (rep week and month, edit requests, off-plan)
- **Location:** `src/lib/phoenix-crm/{plan-*,monthly-plan-rules,plan-copy,plan-suggest}.ts`, `server/{plans,monthly-plans,unplanned}.ts`, `components/phoenix-crm/{plan-board,plan-day-panel}.tsx`, `app/api/phoenix-crm/{plans,monthly-plans,visits/unplanned,forecast}`.
- **Database:** `phoenix_crm_plans`, `phx_weekly_plan_decide` (rpc), `phoenix_crm_planned_day()`.
- **Rules:** a rep plans one week, a sent week changes only by request (DM then SFE), caps 15 PM / 5 AM re-checked on send. **Problems:** F-CRM-008.
- **Status:** Partial.

### CRM-05 · Manager plans, ride-alongs and training-manager plan
- **Location:** `server/manager-plans.ts` (1,682), `manager-plan-rules.ts` (1,709), `manager-plan-board.tsx` (2,424), `app/api/phoenix-crm/manager-plans/*` (20), `double-visit-plans`, portal `district-manager-plans`, `training-manager/*`.
- **Database:** `employee_plan_headers` (shared with CRM-13, read by `manager-plan-readers.ts`, `manager-plan-queue.ts`), plan items, conversation rows, single-visit-days. **Problems:** F-CRM-008. **Status:** Partial.

### CRM-06 · Place validation, signboard, place checks, merges
- **Location:** `server/{validation-reviews,signboard-check,signboard-holds,signboard-sweep,schedule-check,place-match-groups,place-move,photo-dupes}.ts`, `signboard-rules.ts` (1,838), `app/api/phoenix-crm/{validation-reviews(8),place-notes,shared-places,refused-readings,venue-caps}`, `list/places/*`, `src/lib/{venues,place-review-deck}`.
- **Database:** `phoenix_crm_validation_reviews` (unique on `place_id`), `phoenix_crm_place_match_answers`, `phoenix_crm_shared_places`, `phoenix_crm_places`. AI through the shared door only (verified: `signboard-check.ts:2,483,654`).
- **Problems:** F-CRM-009. **Status:** Partial.

### CRM-07 · Customer list, doctor lists, list-change requests
- **Location:** `server/list.ts` (3,859), `list-screens.tsx` (2,304), `list-tab.tsx`, `list-customer.tsx`, `app/api/phoenix-crm/list/*` (25), `src/lib/crm/{contact-lists,contact-master,rep-doctor-lists,doctor-list-*}.ts`, admin `doctor-list`, `doctor-list-changes`, `rep-doctor-lists`.
- **Database:** `crm_contacts`, `crm_contact_assignments` (master), `crm_contact_phoenix_truth` (cache table behind a view), `phoenix_crm_customers`, requests table. **Problems:** F-CRM-001, F-CRM-004. **Status:** Partial.

### CRM-08 · Boards, reports and silent integrity
- **Location:** `server/{integrity-board,reports,insight-reports,daily-digest,far-visit-safeguards,exceptions,behaviour}.ts`, `reports-tab.tsx` (2,388), `team-tab.tsx` (1,663), `src/lib/crm-integrity/`, crons `phoenix-crm-{integrity-sweep,fraud-scan,visit-rollup,daily-digest,approval-nudge,plan-reminder}`.
- **Database:** `phoenix_crm_location_integrity` (read by 9 detectors and `rep-ranks`). **Status:** Partial.

### CRM-09 · Unified doors and the vendor layer (`src/lib/crm/`)
- **Location:** `src/lib/crm/` (142 files). Doors: views `crm_visits_unified`, `crm_checkins_unified`, `crm_plan_entries_unified`, `phoenix_crm_countable_visits`; vendor tables `ireports360_visits`, `_checkins`, `_plan_entries`, `_contacts`, sync run, parity and deletion tables (names in `tables.ts`).
- **Status:** Audited for the legacy question. **Problems:** F-CRM-001, 002, 006, 011.

### CRM-10 · KPIs and reps list (field analytics)
- **Location:** `kpis-board.ts` (1,882), `kpis-board-view.tsx` (4,152, server component), `phoenix-kpi-rules.ts`, `call-rate.ts`, `reps-list*.ts`, `reps-plans.ts`, pages `admin/kpis`, portal `kpis` (5), `reps-list`, `reps-plans`, `app/api/crm/{kpis-export,weekly-sheet,doctor-coverage}`.
- **Problems:** F-CRM-003, F-CRM-004. **Status:** Partial.

### CRM-11 · Double visits, field activity, plan verification, CRM Master
- **Location:** `src/lib/double-visit-analytics/service.ts` (3,497), `field-activity/`, `src/lib/crm/{master,plan-verification}.ts`, `crm-master-table.tsx` (1,403), admin `double-visit-analytics`, `double-visit-data-integrity`, `field-activity`, `plan-verification`, `crm`.
- **Status:** Partial.

### CRM-12 · Phoenix Ranks
- **Location:** `src/lib/rep-ranks/` (3,238), `app/api/cron/rep-ranks`, `app/api/rep-ranks/certificate`, admin `ranks`.
- **Database:** reads `phoenix_crm_countable_visits`, `phoenix_crm_location_integrity`, `_places`, `_customers`, `_day_starts`, team starts; writes `rep_rank_standings` (upsert then prune, `compute.ts:716`). Nightly only. **Status:** Audited.

### CRM-13 · Weekly planning (the older Plans tab)
- **Location:** `src/lib/weekly-planning/` (24 files, `service.ts` 4,799), `app/api/weekly-plans/*` (18), portal `plans`, admin `weekly-plans`.
- **Database:** `employee_plan_headers`, plan item tables, `phx_weekly_plan_decide`. **Problems:** F-CRM-008. **Status:** Partial.

### CRM-14 · Coaching, skills survey, visual aids, verified captures
- **Location:** `src/lib/coaching/` (17 files), `components/coaching/`, `app/api/coaching/*` (10), `src/lib/visual-aids`, `app/api/visual-aids/*` (5), `src/lib/verified-captures`, `app/api/verified-captures/*` (2), `evidence/`.
- **Rules:** the old coaching form takes no new reports (routes answer 410); the skills survey is never shown to the person rated. **Problems:** F-CRM-007. **Status:** Partial.

## 3. Feature list

| Feature | Module | Who | Reached | Notes |
| --- | --- | --- | --- | --- |
| Confirm start of day | CRM-02 | Rep | `POST /api/phoenix-crm/day-start` | button only before first AM visit |
| Today and call prep | CRM-02 | Rep | `/api/phoenix-crm/today`, `call-prep` | tomorrow's prep is read-only |
| Record a visit (list and add) | CRM-02 | Rep, manager (own) | `POST /api/phoenix-crm/visits`, `visits/form` | idempotent on visit id |
| Off-plan and unplanned visit | CRM-04 | Rep | `visits/unplanned` | SFE approves |
| Offline queue and resend report | CRM-02 | Rep | local storage, `visit-resend-report` | 2 h cap, 40 entries |
| Live photo, GPS, voice note, recording | CRM-03 | Rep | `photos/*`, `voice/*`, `recording/*` | recording admin review and download for Super Admin |
| Visit detail, edit (Super Admin), asks | CRM-02 | Rep, SA | `visit-detail`, `visit-edit`, `visit-asks/*` | |
| Day activities, day interviews | CRM-02 | Rep, manager | `day-activities`, `day-interviews/*` | interviews incl. CV |
| Rep weekly plan, history, copy, edit request | CRM-04 | Rep, DM, SFE | `plans/*` (8) | |
| Monthly plan and reviews | CRM-04 | Rep, DM | `monthly-plans/*` | |
| Forecast board | CRM-04 | Managers | `forecast`, `forecast/board` | |
| Manager plan, queue, conversation, ride-along, visit times, customer marks | CRM-05 | DM, NSM, SFE, TM | `manager-plans/*` (20) | export |
| Double-visit plans and requests | CRM-05 | Rep, DM | `double-visit-plans`, `double-visit-requests/*` | no cancel route by rule |
| My list, add doctor or pharmacy, validate | CRM-07 | Rep | `list/*` (25) | |
| List template download and import | CRM-07 | SFE | `list/template`, `list/template/import` | |
| Out-of-list requests and decisions | CRM-07 | Rep, DM, SFE | `list/requests/*` | |
| Place checks (6 tabs), approve, refuse, restore, merge | CRM-06 | SA, SFE, DM read | `validation-reviews/*` (8) | |
| Place notes and recommendation | CRM-06 | SA, SFE | `place-notes/*` | |
| Master list decision | CRM-06 | SA, CEO | `master-list/decision` | |
| Venue caps, shared places | CRM-06 | SA | `venue-caps`, `shared-places` | |
| Refused readings board | CRM-06 | SA | `refused-readings` | |
| Reports and export (place-vs-actual etc.) | CRM-08 | DM, SFE, NSM, SA | `reports`, `reports/export`, `visit-report/*` | export XLSX |
| Integrity board, settle, bulk settle | CRM-08 | SA, SFE | admin page, `integrity-board.ts` | silent by rule |
| Far-visit holds decision | CRM-08 | SFE | `far-visit-holds/decide` | |
| Missed records, rep exceptions | CRM-08 | SA | `missed-records`, `rep-exceptions` | |
| Notices seen | CRM-08 | All | `notices/seen` | in-app, never email |
| Settings, test approvals, administrator reverse | CRM-01 | SA | `settings`, `test-approvals/*`, `administrator/reverse` | |
| Delete a record (Super Admin) | CRM-01 | SA | `admin-delete` | database keeps a copy |
| Team and overview | CRM-01 | Managers | `team`, `overview` | |
| 06:55 daily digest, approval nudge, plan reminder, visit rollup, fraud scan, integrity sweep | CRM-08 | system | `app/api/cron/phoenix-crm-*` | Telegram, push, in-app only |
| Marketing field capture nudge | CRM-14 | Marketing | `cron/marketing-field-capture-nudge` | |
| KPIs board (7 tabs admin, summary + 3 reports portal) | CRM-10 | Managers, reps | `/admin/kpis`, `/employee-portals/kpis` | filter by any column |
| KPIs export XLSX | CRM-10 | Managers | `GET /api/crm/kpis-export` | |
| Reps list with validated status, export | CRM-10 | Managers | `/employee-portals/reps-list` | |
| Reps plans, plan verification, weekly sheet export | CRM-10 | Managers | `reps-plans`, `plan-verification`, `/api/crm/weekly-sheet` | |
| Doctor coverage and settings | CRM-10 | SFE | `/api/crm/doctor-coverage/config` | |
| CRM Master, contact lists | CRM-09 | SA, SFE | `/admin/crm`, `/api/crm/contact-lists` | |
| Team-visits export, DM plans export | CRM-09 | Managers | `/api/crm/team-visits/export`, `/api/crm/district-manager-plans/export` | |
| Phoenix team starts | CRM-09 | SA | `/api/crm/phoenix-team-starts` | |
| Vacation day requests (native visits) | CRM-09 | Rep | `/api/crm/native-visits/vacation-day-requests` | |
| Double Visit Analytics, integrity report | CRM-11 | SFE, SA, managers | admin and portal pages | |
| Field activity report | CRM-11 | Managers | `/admin/field-activity` | Cairo wall clock |
| Phoenix Ranks board, profile, certificate | CRM-12 | All reps | `/admin/ranks`, `/api/rep-ranks/certificate` | nightly, one-hour cache |
| Nightly rank rebuild | CRM-12 | system | `/api/cron/rep-ranks` | 300 s |
| Weekly and monthly plan (older Plans tab), approvals, move, reassign, export, calendar | CRM-13 | Employees, managers | `/api/weekly-plans/*` | |
| Planning calendar, same-line conflicts | CRM-13 | Managers | `weekly-plans/calendar`, `conflicts` | 42-day cap |
| Coaching reports (archive, acknowledge), analytics, Stars of the month | CRM-14 | TM, managers | `/api/coaching/*` | create is 410 |
| Team Coaching Skills Survey | CRM-14 | TM | `/api/coaching/skills-survey` | never shown to the rated person |
| Visual aids upload, replace, retire, file | CRM-14 | TM, SFE | `/api/visual-aids/*` | |
| Verified captures (direct orders, marketing) | CRM-14 | Sales, Marketing | `/api/verified-captures/*` | |

## 4. Findings

### F-CRM-001 · Medium · Architecture · VERIFIED
**Files:** `src/lib/crm/tables.ts:12-49`; `src/lib/crm/phoenix-vendor-leftovers.ts:144`; `src/lib/crm/plan-board.ts:747`; `src/lib/crm/reads.ts:231,2537`; `src/lib/direct-orders/venue-contact-options.ts:275`; `src/components/crm/crm-sync-status-panel.tsx`; `app/(admin)/admin/crm/page.tsx`; `app/employee-portals/crm/page.tsx`.
**Description:** since 6 November the vendor is retired and the read side left it on 7 November, but the code still carries its whole layer. Legacy and now only archive: sync-run, parity, deletion and scraper tables, the sync status panel on two pages, the `CRM_SYNC_RUNS_TABLE` reader in `admin.ts:32`, the system-audit detector that now only fires if "something is still pulling" (`sync-runs.ts:40-42,175`), the Team tab's old-app leftover count (`phoenix-vendor-leftovers.ts`). Raw vendor-table readers that go around the doors: `plan-board.ts:747` (`ireports360_plan_entries`, documented on purpose because the door anti-joins started teams), `reads.ts:231` and `:2537` (departed-agent ids and identity pairs from `ireports360_visits`), and `venue-contact-options.ts:275`, which falls back to the vendor contact mirror when the master read fails with a missing schema, a branch that cannot fire on production. Everything else that serves live reads through the unified doors.
**Impact:** extra read paths a future change must keep correct, and a retired feed that still looks live on the CRM page. **Fix:** write a retirement inventory (keep the archive reads, delete dead fallbacks, hide the sync panel behind the retired flag). **Side effects:** the departed-agent and identity readers feed deductions; change only with their tests. **Complexity:** Medium. **Acceptance:** no `from(CRM_*_TABLE)` outside an explicit allow-list file; sync panel absent after retirement. **Tests:** guardrail test listing the allowed raw readers.

### F-CRM-002 · Medium · Performance · LIKELY
**Files:** `src/lib/crm/reads.ts:1930-1940, 2124, 1987`.
**Description:** the Visits report and a paged visit reader page `crm_visits_unified` with `.range()` and `count: "exact"`, ordered by four columns, and the export takes up to 20,000 rows the same way (`MAX_EXPORT_ROWS`, line 1650). The module's own rule says an ordered read of a door cannot stop early, so it must be keyset or day by day, "never `.range()`" (`crm-unified-doors.md`; `reads.ts:1188` itself says the scans switched off `.range()`).
**Evidence:** the three call sites above. **Root cause:** report predates the rule. **Impact:** the report build sorts the whole window and counts it at every page. **Fix:** keyset the report; count from the day-by-day scan. **Complexity:** Medium. **Confirm:** `explain analyze` of the report on production for a month window. **Tests:** a page-boundary test with equal `visit_date_time`.

### F-CRM-003 · Low · Architecture · VERIFIED
**Files:** `src/lib/crm/call-rate.ts:114,116`; `src/lib/phoenix-crm/types.ts:163-164`; `src/lib/phoenix-crm/server/settings.ts:100-105`; `src/lib/crm/phoenix-kpi-rules.ts:540-541`.
**Description:** the locked call-rate targets (AM 2, PM 10) are written as separate literals in `call-rate.ts` and in `PHOENIX_CRM_DEFAULT_SETTINGS`, and the KPI rules may take a third value from `standards.AM.callRatePerDay`. `settings.ts` reads the target from the second literal and says it "cannot drift", but nothing visible ties the two together. The locked rule itself is not in question. **Fix:** one exported constant. **Complexity:** Low. **Tests:** assert equality, or import one from the other.

### F-CRM-004 · Medium · Code quality · VERIFIED
**Files and sizes:** `weekly-planning/service.ts` 4,799; `components/crm/kpis-board-view.tsx` 4,152; `phoenix-crm/server/list.ts` 3,859; `double-visit-analytics/service.ts` 3,497; `crm/reads.ts` 2,785; `crm/master.ts` 2,563; `manager-plan-board.tsx` 2,424; `reports-tab.tsx` 2,388; `server/notifications.ts` 2,328; `list-screens.tsx` 2,304; `reps-list-tables.tsx` 2,286; `server/visits.ts` 2,100. `saveVisit` alone runs `visits.ts:1544` to the end of the file, about 556 lines doing validation, location, duplicates, caps, the save, evidence, notices, visit asks and double-visit requests.
**Impact:** review and regression risk on the most sensitive path (the rep's visit); a defect hides in a function nobody can hold in view. **Fix:** split `saveVisit` into gate, write and after-save steps with the same behaviour pinned first. **Complexity:** High. **Tests:** existing visit tests plus a step-order test.

### F-CRM-005 · Medium · Reliability · LIKELY
**Files:** `src/components/phoenix-crm/visit-outbox-engine.ts:1-20,92`; `src/lib/phoenix-crm/visit-resend-rules.ts:21-32`; `visit-log-form.tsx:755-758`.
**Description:** the offline queue is sound (client visit id, status read before send, resend only after the id is not on file, `already_saved` and `landed_late` outcomes). Limits to note: there is deliberately no service worker, so a visit sends only while a Phoenix page is open; entries older than 7,200 seconds become "Not sent in time" and the rep must log again; at most 40 entries; the queue exists only for a rep with the switch on (`visitQueueOwnerHrId` is null for a manager, a test login or switch off), so a manager's own visit, a place validation and a day interview that fail offline have no queue. The photo must already be uploaded before the visit body can queue. **Impact:** a rep out of signal for over two hours, or a manager in the field, can lose the entry. **Confirm:** whether the two-hour cap is a ruling (it sits beside the 02:00 day rule) and how a validation capture behaves offline. **Complexity:** Medium.

### F-CRM-006 · Medium · Performance · LIKELY
**Files:** `src/lib/crm/plan-board.ts:741-753`.
**Description:** the old-CRM week read builds `.or(...)` of one `ilike` clause per hr id over the raw plan mirror, chunk by chunk. `ilike` without a wildcard defeats a plain btree on `agent_hr_id`. Serves only a manager's old-CRM weeks, which is archive after 6 November. **Fix:** upper-case key column or `in()` on the canonical ids. **Confirm:** index list of `ireports360_plan_entries` and `explain`.

### F-CRM-007 · Low · Architecture · VERIFIED
**Files:** `app/api/coaching/_lib/route-utils.ts:31-60`; `app/api/coaching/reports/route.ts`; `src/lib/phoenix-crm/server/http.ts:18-43`.
**Description:** three error shapes in one cluster: `phoenixCrmFailure` (`{error, message, success:false}` with 401 `signed_out`, 429 `rate_limited`), coaching's `CoachingApiError` / `jsonError`, and per-route shapes in `weekly-plans`. The coaching routes do not call `assertSameOriginMutation`; the proxy blocks cross-site mutations globally (`proxy.ts:364`), so this is defence in depth only. Authorisation on every coaching route is present (`requireCoachingPermission` / `requireCoachingManagementPermission`). **Fix:** one failure helper for the cluster. **Complexity:** Low.

### F-CRM-008 · Medium · Architecture · VERIFIED
**Files:** `src/lib/weekly-planning/*`, `src/lib/phoenix-crm/server/manager-plan-readers.ts`, `manager-plan-queue.ts`, `src/lib/daily-deductions/no-weekly-plan(-select).ts`, `src/lib/employee-360/team-plan-compliance.ts`, `src/lib/approvals-hub/service.ts`.
**Description:** two plan stores run side by side. The rep's week and month live in `phoenix_crm_plans`; DM, NSM and other staff plans live in `employee_plan_headers` (older Plans tab) and Phoenix CRM's manager plans read and write the same headers. Eight or more modules read one or both (deduction for no weekly plan, team compliance, approvals hub, private calendar). The week-key convention is shared via `buildWeekKey` (rule note), and approver flows are re-implemented in `weekly-planning/workflow.ts` and the manager-plan service. **Impact:** a status or deadline rule fixed in one store silently differs in the other. **Fix:** one plan-status vocabulary module consumed by both; contract test that both deduction readers agree on a sample week. **Complexity:** High.

### F-CRM-009 · Low · Performance · VERIFIED
**Files:** `place-move.ts:235-244`, `manager-plan-conversation.ts:79-80`, `notifications.ts:2308-2309`, `place-match-groups.ts:275-277`, `behaviour.ts:378-379`.
**Description:** awaits inside `for` loops: one restamp per seated customer, one notice per recipient, one delete per place pair on "forget". Sizes are small (people in a building, recipients of a plan), so the cost is latency, not load. The bulk settle on the integrity board is one `.update()` per row on purpose (rule). **Fix:** `Promise.all` in chunks or one `in()` delete. **Complexity:** Low.

### F-CRM-010 · Medium · Architecture · LIKELY
**Files:** `supabase/migrations/` (18 files containing `create or replace view crm_visits_unified`; latest `20261024005000_crm_visits_unified_one_scan.sql`); doors rule list of five cache tables with `_calc()` bodies.
**Description:** the counting door was rewritten 18 times and now leans on five cache tables (entry days, contact truth, person by hr key, departed-agent ids, plus statistics on `phoenix_crm_team_starts`) each with a rebuild, touch and reconcile. The reasoning is documented, but the live definition cannot be read from one migration. **Confirm:** `pg_get_viewdef` on production against the last migration. **Fix:** a current-state SQL snapshot kept in `docs/`. **Complexity:** Low.

### F-CRM-011 · Low · Code quality · VERIFIED
**Files:** `src/lib/field-workforce-compliance/ireports360-source.ts:1-12`.
**Description:** the header says the matrix is sourced from the `ireports360_visits` mirror "kept in sync by visits-report's cron"; the file in fact imports `scanVisitsForRangeCreditingPartners` and `loadPhoenixWorkEvidenceDays`, i.e. the unified door and Phoenix evidence. File name and comment mislead. **Fix:** rename and rewrite the header. **Complexity:** Low.

### F-CRM-012 · Medium · Performance · LIKELY
**Files:** `src/components/phoenix-crm/` (111 files, 104 `"use client"`), `visit-log-form.tsx` 1,452, `plan-board.tsx` 1,749.
**Description:** the whole Phoenix CRM component folder is client code; the rep's screens (form, plan, list) are large client modules sent to a phone browser. The outbox engine is already lazy-loaded (`visit-outbox-runner.tsx`), which shows the intent. **Confirm:** a production build's per-route first-load size for `/employee-portals/phoenix-crm` and `/field-crm`. **Fix:** split manager-only tabs out of the rep's bundle. **Complexity:** Medium.
**19 November 2026 — page times measured; script size still not.** Production's own record of page times (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 15) gives the rep's Field CRM pages a median page-ready time of 2.7 to 3.6 seconds on a full load and 0.12 to 0.29 seconds on a tap. Most of a full load is the server's first byte, not the download (F-PLT-014). The public sign-in page sends 237 KB of compressed script (751 KB raw), the shared part every page carries. The size of the rep's own pages still needs a signed-in reading or a size report from the build, so this stays LIKELY.

### F-CRM-013 · Low · Code quality · VERIFIED
**Files:** `src/lib/phoenix-crm/` (159 top-level files, 158 in `server/`).
**Description:** two flat folders of 150+ files each; related files (`signboard-*`, `plan-*`, `place-*`, `manager-plan-*`) are only discoverable by name prefix. **Fix:** subfolders by sub-module with barrel-free imports. **Complexity:** Medium.

### F-CRM-014 · Low · Architecture · VERIFIED
**Files:** `app/api/phoenix-crm/list/` (25 handlers), `manager-plans/` (20), `validation-reviews/` (8).
**Description:** families of one-verb handlers that share a body shape: `list/requests/{answer,withdraw,return,decide}`, `validation-reviews/{approve,refuse,restore,same-place,same-customer,shared-place,shared-place/restore}`, `list/curate/{drop,move}`, `manager-plans/customers/*` (10). Each repeats the CSRF, permission, viewer and failure boilerplate (six lines). One `decide` route taking an action would halve them; they are however each separately permission-tested today. **Complexity:** Medium. No behaviour change recommended unless the boilerplate is moved into a shared wrapper.

### F-CRM-015 · Low · Integration · REFUTED on 19 November (UNVERIFIED at the audit)
**Files:** `app/api/phoenix-crm/photos/upload/route.ts`; `src/lib/security/access-registry.ts`.
**Description:** a base64 photo upload route is registered but no browser caller exists in `src/`. It is size-capped (`photos.ts:162`) and gated like the slot route. Confirm which client calls it; remove if none. **Complexity:** Low.
- **19 November 2026 — Refuted: not an orphan.** The route's header (`app/api/phoenix-crm/photos/upload/route.ts:13-18`) names its client, which lives outside the web application and outside this audit's scope. The route is registered (`access-registry.ts:1292`), covered by the boundary test (`tests/phoenix-crm-boundary.test.ts:447`), size-capped and behind the same slot check. The “remove if no caller” fix does not apply.

### F-CRM-016 · Medium · Security · VERIFIED
*Found 19 November 2026, in the guard census of the continuation (`PHOENIX_AUDIT_CONTINUATION_2026-11-19.md`, section 6).*
**Files:** `app/api/approvals/early-bird/[id]/decision/route.ts:16-49`; `src/lib/early-birds/decisions.ts:259-315`; `src/lib/early-birds/permissions.ts:33-44, 193-202, 261-276`; `src/lib/auth/permissions.ts:1120, 1522`; `src/lib/security/access-registry.ts:1354`.
**Description:** the Early Birds decision route declares `early_birds:approve` in the access registry, and only Super Admin and District Manager hold that permission. Neither the route nor `decideEarlyBirdsCandidate` asserts it. The service accepts anyone whose Early Birds scope contains the district (`decisions.ts:279-297`):
- **Every district:** the eight company-wide roles of `COMPANY_WIDE_ROLES` — Super Admin, CEO, SFE Manager, Marketing Manager, Product Manager, Group Product Manager, Training Manager and HR Resourcing.
- **Their own manager's district:** a Medical Rep (`permissions.ts:261-276`).
- **Their line or subtree:** a National Sales Manager or a Regional Manager.

A Medical Rep can therefore approve or reject the fortnight's recommendation in the district they compete in, which may name them. The database function records the actor's role (`p_actor_role`) but refuses no one. The service comment says a Regional Manager acting for a district under him is intended, for the five-day escalation, so the fix is not the bare permission.
**Business impact:** the integrity of a company recognition: a rep, or a marketing, product, training or resourcing manager, can decide a district's Early Birds winner. No money moves.
**Fix:** allow Super Admin, the district's own manager and a manager whose subtree holds the district. Refuse Medical Reps and the read-only company-wide roles. Refuse a decision whose candidate is the person deciding. Correct the registry entry to match.
**Tests:** a Medical Rep and a Marketing Manager each get 403, with no row written; the District Manager and a Regional Manager over the district get 200.
**Complexity:** Low. **Answered by:** REC-057.

## 5. Cross-module integrations

| Source → Destination | Shared information | Trigger | Actual implementation | Failure scenario / consistency risk | Authorization |
| --- | --- | --- | --- | --- | --- |
| Phoenix CRM visit → KPIs | countable visits | save and nightly | view `phoenix_crm_countable_visits` read by `kpis-board.ts`, `phoenix-kpi-rules.ts` | `counts_in_kpi` and validated filter must be repeated by every reader (`applyVisitFilter kpiOnly`) | page-scoped by viewer |
| Visit → Ranks | countable visits, integrity cases | nightly cron | `rep-ranks/server/compute.ts:139,204,387,537` | own arithmetic by rule; stale until night | rank board all reps, metrics server-side |
| Visit → deductions | worked-day evidence | daily deduction run | `src/lib/crm/phoenix-work-evidence.ts`, `scanVisitsForRangeCreditingPartners` | counting door is not evidence door (rule) | system |
| Visit → Employee 360, probation DV, private calendar, outstation, business review | partners, days | on read | unified doors, `visitPartnerHrIds` | several readers each interpret partner slots; one sweep done | per module |
| Plan → no-weekly-plan deduction | plan sent time | daily | `daily-deductions/no-weekly-plan.ts` reads `employee_plan_headers` and `phoenix_crm_plans` | F-CRM-008 | system |
| Place validation → KPI brick | brick from validated photo | validation | `kpis-doctor-bricks.ts` reads `phoenix_crm_places.brick_name` | failed read stamps nothing (rule) | scope of viewer |
| Photo → signboard AI | photo bytes | capture and nightly | `signboard-check.ts` via `openai-client` | reader down: stops asking (`signboard-holds.ts:272`) | server only |
| CRM → notifications | in-app, Telegram, push | save, approvals, digest | `server/notifications.ts` | never email (locked); live-team gate | per recipient role |
| CRM → org | seats, occupants | every read | `loadPhoenixCrmOrg`, `seatPeople` | two occupants per seat | n/a |

## 6. End-to-end workflows

**A rep's visit.** Rep opens Today (`GET /api/phoenix-crm/today`, planned day via `phoenix_crm_planned_day`). He presses the customer; the form mints a visit id and checks the phone's own outbox for an entry on the same customer, seat and day (`visit-log-form.tsx:757`, `findHeldVisit`). The live camera opens on the rear lens, warms the location receiver (30 s, no cache), asks `photos/upload-slot` for a one-time slot (`photos.ts:99`, 90 an hour), PUTs the JPEG (max 2 MiB) to the private bucket. The body posts to `POST /api/phoenix-crm/visits` with a 30 s timeout. On failure the body stays in local storage keyed to the rep; the engine retries each minute while a page is open, first reading `visit-resend-report` to see whether the id already landed, then POSTing. Server: CSRF check, `phoenix_crm create`, viewer resolve, `saveVisit` (day ends 02:00, 300 m / 500 m rule, third-unvalidated rule, caps, duplicate by id), then after the response `judgeCapture` and provenance, silent detectors, first-visit notice, visit ask or double-visit request, shared-window refresh. It then flows to `phoenix_crm_countable_visits`, KPI board, rank pillars (nightly), deduction evidence, the manager's team tab and integrity boards.

**Place validation.** Rep opens a customer, a six-step form, takes the live photo and pin; the server reads the signboard through the AI door, refuses with one of nine reasons or saves and holds; the place goes to Place checks where the Super Admin or SFE Manager approves; DMs read only. Unique review row per place.

**A rep's week plan.** Rep drafts days (caps re-checked on send), sends; DM then SFE decide; a sent week changes only by edit request; plan data feeds the no-weekly-plan deduction and plan verification.

**A manager plan.** DM, NSM or Training Manager drafts, submits to the chain, ride-alongs and double-visit days are recorded; reuses `employee_plan_headers`.

**List change.** Rep or manager files an out-of-list customer request with a grade, DM or SFE answers, the contact master refreshes via the housekeeping timer (`housekeeping-scheduler.ts`, one lease across processes).

**Nightly ranks.** Cron `rep-ranks` rebuilds every window holding yesterday, upserts, prunes, drops the one-hour cache.

## 7. Duplicated or conflicting business rules

1. Call-rate targets 2 and 10 in three places (F-CRM-003).
2. Plan status, week key and deadline logic across two plan stores (F-CRM-008).
3. Rank pillars restate countable-visit and plan arithmetic from Phoenix CRM tables and share only the working-day and holiday helpers with KPIs. This is the owner's rule ("reads Phoenix CRM only, never the KPIs board") and is recorded in section 8, not as a defect; the consistency risk is that a change to a KPI counting rule does not reach the ranks.
4. The weekly fraud scan keeps a hand-written copy of `INTEGRITY_SOURCES` that cannot import the real list (`phoenix-crm-boards.md`); another file fingerprints the board's source.
5. Visit partner slots are read by `visitPartnerHrIds` (`reads.ts`) and by SQL `coalesce(manager, product_manager, senior)` in the door; every credit reader must use the helper.
6. Error shapes (F-CRM-007).

## 8. Owner-locked — decision records

- **Ranks read Phoenix CRM only, never the KPIs board** (`rep-ranks.md`): produces the separate arithmetic in section 7 item 3; consistent with the locked source-of-truth design.
- **Notices never go by email; integrity boards silent; spoofed capture saves without telling the rep:** a rep with a replaced location reader is never told. Locked and not recommended for change.
- **Two-hour resend cap beside the 02:00 day:** if a ruling, then locked; see F-CRM-005 for the unanswered part.
- **No service worker for the outbox** (comment in `visit-outbox-engine.ts:10`): decision stated in code, because the push provider holds that scope.
- **Departed agents' ids and the two old vendor-visit indexes stay** (owner declined dropping them on 2026-10-28).

## 9. Not inspected, and why

- Runtime behaviour: no query, dev server or browser was allowed, so phone-width layout, bundle sizes, `explain` plans and live view definitions are code-based or UNVERIFIED.
- Domain bodies of `list.ts`, `notifications.ts`, `integrity-board.ts`, `signboard-rules.ts`, `entry-rules.ts`, `double-visit-analytics/service.ts`, `weekly-planning/service.ts` were sampled, not read.
- Page-level access fences for the roughly 79 pages were not read one by one; route-level checks were confirmed for all 128 `phoenix-crm` handlers, all `crm`, `weekly-plans`, `visual-aids`, `verified-captures` handlers and the eight crons (each calls `assertCronAuthorized`).
- `src/lib/venues`, `evidence`, `place-review-deck`, `verified-captures`, `visual-aids` and the training-manager portal pages were located and sized but not read in depth.
- Migration RLS and grants for the `phoenix_crm_*` tables were not reviewed.
- The visual-aids upload size limits and the skills-survey scoring were not examined.
