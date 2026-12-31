# Performance Engineering Standards

These rules are mandatory. They exist because every one of them was violated at least once and
directly caused or worsened the 2026-07-02→04 production incident (Source-of-Sales dashboard
queries spilling ~161GB of temp files under an undersized `work_mem`, degrading the entire
platform for roughly two days). See `docs/production-audits/` for module-level audit tracking;
this file is the durable, repo-wide checklist that should prevent a repeat of that incident's
shape, not just its two specific symptoms.

## Query design

1. **Never query a raw analytics/import table directly from a request-facing RPC once a
   rollup or fact table exists for that data.** Read the rollup. If no rollup exists yet for a
   large table (roughly >50MB or >50k rows), that's a signal one is needed before shipping,
   not after.
2. **Never ship a new analytics feature before its rollup/fact path is wired in and its
   output verified to match the raw-table path.** "The rollup exists but isn't wired in yet"
   is not a safe interim state — it was the exact gap that caused the incident.
3. **Never use `count: "exact"` (or raw `COUNT(*)`) over a large or joined result set**
   without an index-backed fast path or explicit sign-off. Exact counts force materializing or
   re-scanning the matching set.
4. **Never add `ORDER BY` over an unbounded result set** without confirming an index covers
   it, or that the set is already capped to a small page size.
5. **Never write a new SQL function with an internal `GROUP BY`/`DISTINCT`/`ORDER BY` over a
   large joined result** without either a function-level `work_mem` override
   (`ALTER FUNCTION ... SET work_mem = '...'`) or a rollup-based rewrite that avoids the sort
   entirely.
6. **Never expose a heavy aggregation RPC to `anon` or `authenticated`** if it's only ever
   called server-side. Grant `service_role`-only execute in that case.

## Shared data access

7. **Never fetch a full table (the employee directory or otherwise) inside a request path.**
   Use a shared, cached accessor. Reinventing a full-table fetch per domain is how the same
   "uncached full directory scan" pattern ended up independently in payroll, activity tracking,
   coaching, and the employee portal.
8. **Always add caching (`unstable_cache` for cross-request reuse, React `cache()` for
   per-request dedup) for any read that is expensive or used by more than one page/component.**

## Frontend

9. **Never add a client-side polling interval (`setInterval`, recursive `setTimeout`) without
   a max-attempts or max-duration ceiling.** A backend job stuck "running" must not be able to
   drive indefinite request volume.

## Before merging

10. **Always run `EXPLAIN ANALYZE` (or rely on `auto_explain` once it's enabled — see
    `docs/observability.md`) against a realistic data volume before merging a new heavy
    query** — not an empty local/dev database. An empty-table query plan hides exactly the
    problem this standard exists to catch.
11. **Always check for exact-duplicate indexes before adding a new one** — several tables in
    this database have carried 2-3 byte-identical indexes from repeated migrations.
12. **Always give a new cron job an explicit `maxDuration`, wrap its work in `withDeadMansSwitch`
    with a new slug, and add a matching Healthchecks.io check** (Cron Expression mode,
    `Africa/Cairo` timezone, grace >= 2x the job's max runtime — see the dead-man's-switch section
    in `docs/observability.md`).

## Data lifecycle

13. **Always decide a new high-write-volume table's retention/archival policy at creation
    time, not after.** The notifications domain already does this correctly (90-day cleanup);
    `audit_logs` and `attendance_raw_punches` do not, and both grow unbounded today.

## Working in this repo

14. **Always check `git worktree list` and diff against `origin/main` before starting
    frontend performance work.** This repo runs concurrent sessions/branches routinely; a
    caching fix has already nearly been duplicated once because it had already landed on
    `origin/main` from a parallel session before another session went looking for it.

## A filter argument is resolved once per call, never once per row

15. **Never test a scalar against an array argument with a bare sublink — wrap it in `ARRAY( )`.**
    `v <> ALL (select … from unnest(p_codes) as c)` is planned as an uncorrelated `SubPlan`, and
    Postgres re-executes it for EVERY candidate row rather than once. `v <> ALL (ARRAY(select …))`
    is an uncorrelated scalar the planner lifts to an `InitPlan`. The edit is seven bytes per site.
    Measured on production 2026-10-23 against `phx_exec_customers` over one line-month, the
    `Function Scan on unnest` went from loops=295,418 and 1,322 ms to loops=1 and 357 ms — both read
    WARM at `shared hit=8,304` with zero disk reads, because the first old-form reading came off disk
    and would have overstated the gain. A cold reading must never be the "before". End to end the
    same call is 970 ms cold and **377 ms warm for 13,100 rows** at `shared hit=7,873`. The row counts
    are identical on both plans (61,875 kept per worker, 36,598 removed), which is the equivalence at
    plan level; the behavioural proof sits in each migration's header.

16. 🔴 **`array_agg` is NOT the same fix and must never be substituted for `ARRAY(subquery)`.**
    `ARRAY(subquery)` over an empty input yields an EMPTY array, so `v <> all ('{}')` is TRUE and
    nothing is filtered out. `array_agg` over an empty set yields NULL, `v <> all (NULL::text[])` is
    NULL rather than TRUE, and every row is dropped in silence. That is also why no `coalesce` is
    needed here, and why routing the hoist through an aggregate would reintroduce the need for one.
    A short-circuit guard in front of the test — `p_codes is null or …`, or `cardinality(p_codes) = 0
    or …` — is a cheap exit, not the correctness: a site carrying no guard at all is still correct.

## Guards and timing (performance phase 3, 23 Oct 2026)

17. **A rep's own page reads the CRM door with a person, customer or visit key — never the whole
    company.** `tests/performance-phase-3.test.ts` finds every `queryVisits`, `queryVisitsLimited`,
    `queryCheckins` and `queryPlanEntries` call in the four rep-page files and fails one that names
    none of `agentCrmIds`, `agentHrIds`, `agentCrmOrHrIds`, `agentHrIdILike`, `doubleHrIds`,
    `contactCrmIds` or `visitIds`.

18. **No new OFFSET walk over a unified CRM view, and no new direct reference-list read.** Both are
    ratchets with a per-file baseline taken 2026-10-23 that may only fall. Page a unified view with
    the keyset reader (`walkMasterExportPages`, `docs/crm-ordered-door-pages.md`); read `lines`,
    `areas` and `departments` through `src/lib/reference/reference-lists.ts`. A file that drops below
    its baseline fails too, so the gain is written down instead of silently spent.

19. **The portal shell is ONE parallel wave.** `employee-portal-server-shell.tsx` awaits exactly
    `assertPermission`, one `Promise.all` of four reads, the already-started module-lock promise,
    `headers()` and `cookies()`. A sixth sequential await in front of the page fails the test; add a
    read inside the wave, not beside it. Since 1 Nov 2026 the same test pins `getEmployeePortalShellData`'s
    first wave (`SHELL_DATA_FIRST_WAVE`: the viewer's row, the directory, the manager's name and the photo
    start together on the session's own id; the fingerprint device-mapping count is remembered ten minutes
    under a bare tag the one write busts) and the awaits of five portal pages — business review, employee
    360, fingerprint analytics, interview calendar, milestones — as `PAGE_AWAITS_BASELINE`: a page that
    grows a sequential await fails, and one that loses an await rewrites its line so the gain is kept.

20. **Server-Timing is durations only; the browser beacon is a page shape, a kind, a device class
    and milliseconds — and, since 1 Nov 2026, it is kept by the hour.** Seven Phoenix CRM GET
    routes (overview, today, visits, plans, and since 1 Nov 2026 the List, its board and the Add Visit
    form) and badge-counts answer with `Server-Timing` (`total` plus the stage names `access`,
    `viewer`, `load`, or `cached`/`joined`/`ran` for badges), and the same stages are recorded as
    `route_<label>_<stage>` in the per-minute `process_health` line. `PageTimingBeacon` sends, once
    per hard load when the tab hides, the first byte, first content, largest content (Safari reports
    none), interactive and the first `/api/` answer. On a page that streams its cards, `interactive` is
    the browser's `domInteractive`, the moment the LAST card arrived, never the moment the page could be
    used; read `fcp` for when it showed. `RouteTransitionProvider` measures every tap
    inside the app from the tap to the new route rendering and queues it, ten taps to a beacon or
    when the tab hides. `/api/telemetry/page-timing` records each number under `page_<metric> <path>`
    in the `process_health` line and into the hour's in-process store; the `process_health` tick
    writes each ended hour to `page_timings` (count, median, 90th percentile, worst per page shape,
    kind, device class and metric; pruned at 30 days by `phx_prune_retention`; owner, 1 Nov 2026:
    "hourly medians per page, 30 days, no names"), and `/admin/system-audit?tab=slow-pages` shows the
    week, slowest first. No person is in any of it. A page cannot set `Server-Timing` on its own HTML
    except through `proxy.ts`. These are measurements to be taken after a deploy, not achieved figures.

21. **A CRM board read that grows with the field is ONE SQL function answering one jsonb array, never
    a wave of chunked requests.** A production read costs ~450 ms at Supabase's edge for 2–7 ms of SQL
    (measured 1 Nov 2026, below), so the request count is the lever. The Reps List's check-ins
    (`phx_crm_contact_checkins`) and brick names (`phx_crm_brick_meta`) and the KPI panel's open
    assignments (`phx_crm_open_assignments`) each come from one function, with the page walk kept only
    as the PGRST202 fallback for a database the migration has not reached; the ids a function filters
    on are its PARAMETER, never an `array_agg` sublink (that planned a 346 ms full scan of the view).
    Pinned by `tests/phoenix-crm-board-reads.test.ts`.

22. **A reference table a board reads whole is a shared copy with a namespace in
    `src/lib/crm/shared-windows.ts`, and every write that changes it bumps that namespace before it
    answers.** The region → brick map, the trade counterparties (six whole-table reads per board open
    before) and the KPI panel's open assignments joined the contact roster there on 1 Nov 2026; a
    decision or an audit never opts into the copy (`reuseRecentWindow` is for display boards). The
    same test pins the namespaces and the refresh calls in region-brick, direct orders and marketing.

23. **A screen mints the reference list through `ensureReferenceCustomersRecently`, never
    `ensureReferenceCustomers`, unless it looks for exactly what a mint would add.** The List and the
    Add Visit form joined the two planners behind the five-minute throttle on 1 Nov 2026; missed
    records still mints every time. The unvalidated-visit counts behind the form read their id chunks
    four at a time (`mapWithConcurrency`). Pinned by `tests/phoenix-crm-reference-mint-throttle.test.ts`.

## The speed root cause (measured 1 Nov 2026)

The owner's brief, 1 Nov 2026: measure every Phoenix CRM and employee-portal page as a signed-in rep,
record everything, find the root cause before any compute upgrade, and fix it. Measured in a rep's own
browser (hard loads, desktop, a quiet Sunday evening), with production HTTP logs, Supabase edge logs,
Postgres statement statistics and the database host sampler for the whole day.

### What the rep saw (milliseconds)

| Page | First byte | First paint | Usable | What held it |
| --- | --- | --- | --- | --- |
| Phoenix CRM · Visits | 969 | 1,156 | ≈5,800 | the client booted until ~2.6 s, THEN `visits` 1,233 · `visits/form` 1,368 · `commitments` 1,237 · `call-prep` 1,231 |
| Phoenix CRM · List | 1,072 | 1,204 | 5,078 | `list` 2,848 · `list/board` 3,124 |
| Phoenix CRM · Plan | 619 | 720 | 2,814 | `monthly-plans` 1,491 |
| Phoenix CRM · Calendar, Directory, Day, Reports | 540–1,010 | 640–1,470 | 1,680–2,430 | shell chatter only |
| Phoenix CRM · My Map | 673 | 996 | 2,243 | Google Maps JS |
| Home | 1,112 (4,422 at 20:30) | 1,476 | 3,182 | `pulse` 1,463, settings 469 |
| Weekly Stock | 1,018 | 1,680 | 13,312 | server render 12.9 s, 428 KB HTML |
| Business Review | 1,545 | 2,260 | 10,605 | server render 10.5 s |
| Ranks | 1,649 | 2,204 | 8,971 | 2,799 KB HTML |
| Source of Sales | 563 | 1,144 | 8,760 | server action 7,044 |
| Territory Drilldown | 1,069 | 1,348 | 6,023 | `/area/D12` 3,349 · `/totals` 3,353 |
| ROI Tracker | 1,466 | 1,824 | 6,783 | `roi-tracker` 3,167 |
| KPIs · Coverage | 1,305 | 2,172 | 4,622 | |
| Employee 360 | 1,071 | 1,720 | 4,119 | sequential awaits |
| Targets / My Visits | 2,636 / 3,278 | 3,280 / 4,228 | 4,130 / 3,963 | server render |
| Every other portal page | 450–1,540 | 760–2,080 | 1,500–3,900 | shell chatter: `pulse` 600–1,900 · `messages` 300–960 · `mailbox/unread` 400–1,580 · `push/context` 180–920 · `push/register` 240–860 |

Taps inside the app: Visits → chooser 2.3 s to content; chooser → List 3.1 s (`list` 2,322 and
`list/board` 2,648, both starting only at 0.5 s); Home → Visits 4.4 s settled.

### Where the time went

1. **Each CRM read cost ~450 ms at Supabase's edge for 2–7 ms of SQL.** Peak half hour (10:30–11:00
   Cairo): 36,104 requests, 1,203 a minute. `phoenix_crm_places` 1,973 reads at a median of 453 ms,
   `phoenix_crm_visits` 1,944 at 495, `phoenix_crm_customers` 1,743 at 473, `validation_reviews`
   1,236 at 489; `pg_stat_statements` for the same statements: 0.8–6 ms mean. About 90 % of every read
   is request handling on a saturated 2-core Small host, not the database — so the request COUNT is the
   lever, not the statement.
2. **A CRM tab open fired 40–60 Supabase requests.** `/list` 15–20 in 4 waves; `/list/board` 20–30 in
   5–6 (each contact's whole check-in history in 50-id chunks, six uncached whole-table reads of the
   trade counterparties, the brick map → names → areas in chunks); `/visits/form` 22–28 with an
   unthrottled reference mint in front; `/monthly-plans` 25–30; `/call-prep` 8–12 in 4–6 sequential
   waves. Each request paid the session RPC first, and every wave waited ~450 ms.
3. **The shell talked on every page view, for every role, and kept talking.** About 15 requests
   before any data — the pulse (session plus three waves of notices), the messages list, the mailbox
   probe (five sequential reads to answer "not connected"), the push context and a register upsert, the
   activity track, the touch trail — plus the pulse every 30 s per open tab (3,495 session-bundle calls
   in the peak half hour, 9.7 % of all requests). The touch trail alone was 2,833,242 rows and 1,224 MB,
   26 % of the database.
4. **Data was fetched in series across two network boundaries.** The server rendered the shell
   (0.6–1.0 s, 2.4–4.4 s with the host busy), the browser downloaded and ran ~2 MB of JavaScript, and
   only then did the tab's data requests start.
5. **Eight pages do seconds of work per request with no cache** (the table above).
6. **Not the cause, recorded so nobody chases it:** the `_rsc` prefetches (a median of 36 ms each on
   Railway; two per link is Next 16's segment cache, and the loading-skeleton prefetch is the owner's
   2026-10-23 rule); Postgres itself (mean statement 4.3 ms, cache hit 98.84 %, 4.7 GB). Also that day:
   production Postgres restarted uncleanly at 14:03 Cairo with the host this short of memory (582 5xx),
   and four hand-run `create temp table … as execute` analyses of 40–125 s ran on production after it.

A correction of record: PR 6714's description said "each query runs in milliseconds" — true of the
statement, not of the request, which cost ~450 ms at the peak.

### What changed, and when

- **Stage 0 (1 Nov 2026):** the touch trail retired on the owner's word and its table dropped.
- **Stage 1 (2 Nov 2026):** the shell's chatter — the bell's notices, the unread count and the
  internal-messages badge from one statement (`phx_in_app_notices`) after the session, the messages
  list fetched when the menu opens, the mailbox hook silent when the shell says no mailbox is
  connected, the push viewer in the shell HTML with a registration skipped inside the week, page views
  batched every 30 s; the shell's data one wave and five pages' awaits pinned (item 19); every page's
  timing kept by the hour (item 20); the List, its board and the Add Visit form (items 21–23).
- **Stage 2 (2 Nov 2026):** a seat's customers, places and venues from one function
  (`phoenix_crm_territory_customers`, with the List's status filter and a day's customer-id filter), so
  the List, Add Visit, both planners and the call prep read one request where they read three; the call
  prep's whole day from another (`phoenix_crm_planned_day`: the week's plan row, the day's items, the
  edit requests, the returns and the stops) where it stood on five sequential waves; the month
  planner's first wave two reads, not four, and the sends read four chunks at a time; the venue names
  taken from the territory read instead of a second read of the same rows; the Ranks board drawing each
  insignia once (a sprite the badges `<use>`: 64 copies of a 21 KB eagle were the 2.8 MB) and
  remembered per window and audience for an hour under a tag the nightly compute drops; Weekly Stock
  remembered per scope and filters for five minutes under a tag every weekly write and a price edit
  drop, stored gzipped like the Sales vs Target rows. Both planners' routes answer with
  `Server-Timing`. Measured before, on production at 02:25 Cairo: Weekly Stock 10.7 s to the response
  end (429 KB), Ranks 8.4 s (2.8 MB, 300 inline SVGs), call prep 1,150 ms; the after figures are read
  the same way once it serves. They are below.
- **Deliberately not remembered:** the Business Review (it reads the LIVE engine, AGENTS.md §4, and
  its bundle is already cached), Source of Sales (a whole-line read is a sales-rules change), ROI
  Tracker and Coverage (KPI rules, 1.8 s and 4.6 s), Territory Drilldown. Still open from Stage 1, on
  purpose: `readOpenList` pages by OFFSET; the shell does not yet embed its stage durations.

### The after figures (2 Nov 2026, production revision 229ff7f8f)

A rep's own hard loads, desktop, in a rep's session, about 03:45 to 03:58 Cairo on Monday, against the Sunday table
above. Quiet hours both, so trust the direction. The database host was still Small throughout.

| Page | Sunday, usable (ms) | Monday, usable (ms) |
| --- | --- | --- |
| Phoenix CRM · Visits | ≈5,800 | 4,771 first, 2,440 second |
| Phoenix CRM · List | 5,078 | 3,007 |
| Phoenix CRM · Plan | 2,814 | 1,560 (no request of its own: the first read arrives in the render) |
| Weekly Stock | 13,312 | about 10,900 with the cache empty, about 1,100 inside its five minutes |
| Ranks | 8,971, 2,799 KB, 10,520 elements | about 2,200 first, about 2,000 second, 1,493 KB, 8,179 elements |

The peak, from the edge logs and `activity_events`:

| Window (Cairo) | Requests | A minute | People | Page views | Requests a page view |
| --- | --- | --- | --- | --- | --- |
| Sun 10:30–11:00 | 36,104 | 1,203 | 47 | 300 | 120 |
| Mon 10:30–11:00 | 15,063 | 502 | 37 | 136 | 111 |
| Mon 11:00–11:30 | 28,666 | 955 | 46 | 294 | 98 |
| Mon 13:30–14:00 | 14,307 | 477 | 32 | 153 | 94 |

- **The 502 is not all saving.** Monday's 10:30 was quieter by people and page views, so the fair figure is requests a
  page view, down about 20 to 30%. The rep CRM's own reads fell 67 to 91%, and the rest of the volume is other surfaces:
  `employees`, `phoenix_crm_visits`, direct orders, vacation approvals, notifications, the 30-second pulse.
- **Each read's median about halved at the same hour:** `phoenix_crm_places` 451 → 147 ms, `phoenix_crm_customers` 473 →
  182, `phoenix_crm_visits` 492 → 269, `employees` 312 → 214, the session bundle 97 → 61.
- **Memory is still the binding limit.** At 955 a minute the host swapped hard (swap 193 → 772 MB, up to 6,360 swap-ins a
  minute at 11:31–11:35 Cairo, free 227 MB) with CPU idle at 32 to 88%, and again at 14:00–14:10 Cairo. No out-of-memory
  kill and no restart that day.
- **Reps' own hard loads since 08:00 Cairo,** from the page timings: Visits ready at a median of 2,032 ms (33 samples),
  Home 2,669 ms (24).
- **Not read:** Railway's HTTP medians for the window, because the logs command returned no rows for a past range.

### The compute question

Postgres is fast; the HOST is saturated by request handling on 2 shared cores with 1,932 MB and swap in
use, and it restarted uncleanly 14 times between 7 and 25 Oct and again on 1 Nov at 14:03 Cairo. Stages
0–2 cut the request count, which is the root cause. A larger tier does not change the request count and
is the only lever on the restarts and the swap; it is decided on the Supabase dashboard (Project →
Settings → Compute and Disk), never in chat. Measure after each stage, same hour against the same
figures: requests per minute at the Monday 10:30–11:00 peak against 1,203; the `phoenix_crm_places`
median against 453 ms; session-bundle calls against 3,495 per half hour; CPU idle and swap against
20–57 % and 191–483 MB (`docs/environment.md`, the host bullet).

## Related documentation

- [Database](database.md) - schema and migration conventions
- [Migrations](migrations.md) - migration policy
- [Observability](observability.md) - error capture, alerting, cron dead-man's-switch
- [Editing Guide](editing-guide.md) - where to make edits, quality gate workflow

## The portal home's cards (2 Nov 2026, "fix the portal home slow opens")

**Who opens it**, 08:00 to 11:40 Cairo on Monday 2 Nov, from `activity_events`: 130 opens. Medical Rep 95 (37 people),
District Manager 21 (9), National Sales Manager 6, Manager 5, Product Manager 2, Regional Manager 1. So the rep's
landing is the one to fix first.

**What a real open costs**, Railway's HTTP rows, the same hours, Sunday 1 Nov against Monday 2 Nov, after the speed
Stages 1 and 2. A real open is one of 30 KB or more: the log's path carries no query string, so a prefetch reads
like an open. 150 → 115 opens; median 3.8 → 3.2 s; p90 8.0 → 6.4 s; over 3 s 71% → 59%. Real browsers, about 30 of
the 115: first byte 1.7 s, first paint 2.2 s, main content 2.8 s. On the visits page the server total was 743 ms
against the browser's first byte of 1,718 ms, so **about 1 s of first byte looks to be outside the server** (the
road from Egypt to Europe), and no change here reaches it.

**What each card costs**, a trace on the laptop with the caches working, off-peak. Trust the order, never the times.

| Open | Before | After |
| --- | --- | --- |
| Rep: all cards | 2,456 to 2,877 ms, 35 to 40 reads, 255 KB | 1,374 to 1,427 ms, 26 to 31 reads, 163 KB |
| Rep: plan rows read | 6 in turn | 2 side by side |
| Manager: repeat open, all cards | 5,265 to 5,508 ms, 83 to 96 reads, 11.3 MB | 4,749 ms, 80 reads, 6.1 MB |

**Why it was slow.** A rep's KPI tile did its work twice in turn: discovery, then the doctor lists and call rate, then
a Phoenix half that repeated the discovery and read the same plan rows. The interview card walked three reads in turn
for a person with no interview. A manager's double-visit panel carried a field set it never prints.

**Still open, on purpose.** A manager's plan adherence (four `computeManagerReports`) and the double-visit panel's 28
requests are left for the `home.card.<name>` timers in `process_health` to rank on production. The Medium compute
upgrade is the owner's, on the Supabase dashboard; the database host's memory did not improve with fewer requests
(lowest free 229 MB of 1,932, swap 871 MB). `domInteractive` tracks a streamed page arriving, not tapping, so the
beacon's "ready to tap" reads later than a person could really tap (reasoned from the code, not tested).

### The frame before the cards (25 Dec 2026, "fix the portal home page")

**What production read**, `page_timings`, 18 to 24 Dec: from the request to the first byte the home waited 2.4 s at the
median (1,354 loads) and the other portal pages 1.4 s (3,790), nearly the same on 3G and 4G and at every hour.

**Why it was slow.** Nothing reaches the phone until the layout (sidebar and topbar) has its data, and Next.js renders
the page beside the layout, so the cards' reads started at the same instant and the layout's reads waited among them.
One rep, production data, from the spare laptop, alternating: the frame alone took 1.1 to 1.8 s, with the cards beside
it 2.0 to 3.5 s. Answering the largest read, 2.3 MB of leave requests, from memory did not help: it was all of them together.

**What changed.** Each streamed card starts once the layout has its data (`src/lib/employee-portal/frame-first.ts`), or
after 2 s at most. The page body's own light reads still start at once, and a tap from another portal page, which draws
no layout, waits for nothing.

| From the spare laptop, production data, middle of alternating opens | Before | After |
| --- | --- | --- |
| A rep: the frame has its data (6 each) | 2.8 s | 1.1 s |
| A rep: the last card | 3.0 s | 3.5 s |
| A District Manager: the frame has its data (9 each, two runs) | 2.9 and 3.5 s | 1.0 and 0.9 s |
| A District Manager: the last card | 3.6 and 3.9 s | 4.6 and 4.0 s |
| The figures, both people | | identical, but for the "last read" clock stamp, which changes on every open |

**The price, on purpose:** the last card lands up to a second later, so that the page shows over a second sooner. The live
gain is read from `page_timings`, metric `wait`, path `/employee-portals`.

### The frame's questions, asked together (26 Dec 2026, "speed up portal home")

**What production read**, `page_timings`, path `/employee-portals`, the two days after "the frame before the cards": the
server's wait fell from 2.4 s to 1.3 s at the median (106 loads). One database read from Railway takes about 130 ms.

**What was left.** The frame's reads were small but stood in a queue: the sign-in check, the permission matrix (kept
30 s), the module locks (kept 10 s), then the frame's own reads, two of which had a queue of their own:

- `resolvePortalCurrentUser` asked `app_auth_users` for the person twice, by a login and an HR id folded to small
  letters. All 281 accounts are stored in capitals, so neither could ever match, on any portal page, since May.
- The sidebar's interview calendar row asked for the shares, then the bookings, then the person (kept 2 minutes).

**What changed.** The matrix and the locks start beside the sign-in check, for a browser that holds a session
(`warmAccessChecks`), and `canAccess` joins them. The two account reads are gone; the person comes from the session and
the directory, as he always did. The calendar's three reads start together. No answer, refusal or lock is different.

| The frame, from this laptop, production's data, read only | Before | After |
| --- | --- | --- |
| Five people 10.5 s apart, so the locks are read again each time: waits in a row | 6 | 2 |
| The same five: middle time | 1,606 ms | 913 ms |
| 25 people one after another, everything warm: waits in a row | 4 | 2 |
| The same 25: middle time | 616 ms | 418 ms |
| What the frame was given, 26 people, every role in use | | identical |

**Not changed.** A directory older than 90 s is still loaded whole before the frame can go (about 1.3 s). On a working
morning it is always in memory: it was read 719 times in 4 h 42 min.

### The managers' three slow cards (26 Dec 2026, "speed up manager cards")

**What production read**, the `home.card.*` timers of 40 managers' opens, 26 Dec 09:50 to 14:50 Cairo:

| Card | Middle | Worst |
| --- | --- | --- |
| Double visits | 3,553 ms | 18.6 s |
| Early Birds | 2,706 ms | 9.5 s |
| CV folders | 1,682 ms | 7.3 s |

**Why they were slow.** Each asked its questions one after another, although most needed nobody's answer. The folders
asked for the seats, his sends, every CV in them and his opens; the Early Birds for the fortnights, the winners, their
employee rows and the areas; the double visits for the roster, its people's days and the visits.

**What changed.**

- **CV folders:** the seats, his sends and his opens leave together (`listManagerFolderCounts`). The card prints counts, so
  the CVs are not read at all.
- **Early Birds:** one read brings the winners of the two newest closed fortnights with their employee row on a join.
- **Double visits:** the days are picked out of the shared copy. Its own account: `docs/crm-double-visit-focus-read.md`,
  "The days are picked, not searched for".

| From the laptop, production data, read only, old and new alternating | Waits in a row | Middle time, 23 managers | Middle time, 22 others |
| --- | --- | --- | --- |
| Double visits | 3 to 1 | 1,480 to 811 ms | 1,463 to 839 ms |
| CV folders | 4 to 1 | 354 to 216 ms | 319 to 250 ms |
| Early Birds (the same card for everybody, one read each) | 4 to 1 | 1,129 to 307 ms | 1,261 to 707 ms |
| The answers, 45 managers, every manager role | | identical | identical |

The live gain is read from the same timers. `tests/manager-cards-waits.test.ts` counts the waits and fails when one comes back.

### The rep's KPI tile, again (30 Nov 2026, "speed up the field KPIs card on the portal home")

**What production read**, the `home.card.field_kpis` timer, 29 to 30 Nov: a median of 2.5 s and a worst of 25 s.

**Why it was slow.** A cold trace of one rep's tile found three waits in a row before any of his own CRM rows. The scope
step built the whole company directory, salaries and places included (about 1.3 s), only to learn that a rep's reach is
himself. The Phoenix half then waited for that directory again, and for the month's holidays, which ask Google's
calendar first (about 2 s cold), although only its fold reads either. And the month's confirmed holidays were read three
times at once. A self role's scope is now answered from his own HR id, the Phoenix half awaits the directory and the
holidays only where it folds, and the three asks share one read.

| One rep's tile, production data, from the laptop | Before | After |
| --- | --- | --- |
| Directory cold, the rest warm, production's usual open (18 alternating opens each) | median 1,627 ms | median 1,301 ms |
| Everything cold (4 alternating opens each) | 2,944 to 3,373 ms, 39 to 40 requests | 2,507 to 3,293 ms, 31 to 36 requests |
| The figures, 18 cases: 7 reps, a District Manager and a National Sales Manager, November and October | | byte-identical |

**Still open, on purpose.** A cold month still asks Google's calendar for about 1.6 s, and the superseded-names check
asks two more months; the configured calendar answers nothing on every cold read before the next one does. The
departed-rep list still builds the whole directory when its 15-minute copy runs out. Both are shared by every holiday or
CRM reader, not the tile's own.

### The board of somebody who sees every line (31 Dec 2026, "fix the slow team visit frequency answer in Fino")

**What production read.** The Marketing Manager asked Fino which customers are short of visits: 13.3 s at 10:16 Cairo.

**Why it was slow.** The answer is the KPIs board. On 25 Dec a named line stopped being read a day per request, because
its people travel as a parameter; a viewer of every line has nobody to name, so his board still walked the month: one
request a day, the visits three times over, and the Phoenix half only once the first half had come back.

**What changed.** `phx_crm_company_visits` and `phx_crm_company_plans` answer the company's window in one request each,
the same rows under the same filters. The two halves run side by side, and the reports take the Phoenix half's copy of
the visits, since both now name the same columns. A window past 62 days keeps the day walk.

| The Marketing Manager's reads, production data, from the laptop | Before | After |
| --- | --- | --- |
| Fino's answer, everything cold | 175 requests, 34 MB, 16.9 s | 31 requests, 20 MB, 11.8 s |
| The board, November | 188 requests | 24 requests |
| The board, December, with every rep's customers | 127 requests | 30 requests |
| The board, one week | 124 requests | 16 requests |
| The figures: the answer and the three boards, 86 to 88 reps each | | byte-identical |

The laptop's line is most of its time (15 MB of visits take 8 s to arrive); in the database a visits read takes about
1 s alone and 2 s beside the others, and the plans 1.3 s.
