# The portal double-visit focus panel reads its people's days, not the company's year

`src/lib/double-visit-analytics/service.ts` (`getDoubleVisitPortalFocus`, `readFocusRows`,
`readWindowSharingSettledWeeks`, `visitsCountedFor`, `doubleVisitFocusTallies`) and `warm-weeks.ts` beside it · pinned by
`tests/private-calendar-double-visit-days.test.ts` and `tests/manager-cards-waits.test.ts` · module memory:
`.claude/rules/crm-double-visit-focus.md`

**How it reads today is the last section, "The days are picked, not searched for" (26 Dec 2026).** The sections before it
are the history: `findDoubleVisitFocusDays`, `readListedDaysSharingSettledWeeks`, `startFocusDayReaders` and
`readRecentFocusRows` are gone.

Owner's instruction, 28 Oct 2026: **"now fix the double-visit read"**.

## What was there

The double-visit focus panel on a District Manager's and a National Sales Manager's portal landing
shows three things: the viewer's own monthly double-visit trend since January, his scope, and the
double-visit count of up to eight medical reps on probation (the ones closest to the end of
probation). To get those, it read **every double visit in the company since 1 January** — 17,535 rows,
a 7-day slice per request — on every landing, then threw away every row that did not name the viewer
or one of the eight.

## What it did from 28 Oct to 26 Dec 2026

1. **Settle the people first.** The probationers are sorted by days remaining (the same stable sort as
   before) and only the first eight are kept — they are the only counts the panel prints. With the
   viewer that is nine people at most (`DOUBLE_VISIT_FOCUS_MAX_PEOPLE`). Each hr id travels in up to
   five spellings, so nine keep the lookup's `in` lists at 45 values, inside the 50-value house limit.
2. **Find their days.** `findDoubleVisitFocusDays` is the private calendar's day lookup
   (`findDoubleVisitCalendarDays`, the shared core `findDoubleVisitDays`) with no cap on days: the
   days in the window on which any of the nine is a participant, by hr id and by every CRM id a saved
   mapping points at them.
3. **Read only those whole days, a week per request.** `readListedDayRuns` cuts the day list into runs
   of at most 7 days (`dayScanRuns`, `DOUBLE_VISIT_SLICE_DAYS`), reads four runs at a time, each bounded
   by its own first and last day, and puts the rows back in id order (`compareUuidText`) — the order
   the whole-window read returns and the order chain visits are resolved in. A day list travels in
   the URL, and past a few hundred values PostgREST answers an empty set with no error, so one request
   never carries more than its own run.
4. **Same panel.** Every figure the panel prints comes from a row naming one of the nine, or from the
   rest of that row's day (a chain visit), so whole days give every printed figure exactly what the
   whole-window read gives it. A tenth person — another rep's count — may be partial and is never shown.
   Nobody to show → no read at all. A lookup that fails → the whole window, as before (log event
   `portal_focus_double_visit_days_failed`).

## What it costs — measured on production, 28 Oct 2026

Read-only SELECTs only (no temporary objects, no `EXPLAIN ANALYZE`), each returning the same columns
and measured with `pg_stat_statements` as shared buffers touched:

| Read | Buffers | Change |
| --- | ---: | ---: |
| Old: every 7-day slice from 1 Jan to 28 Oct (43 slices) | 163,189 | — |
| New: a District Manager with no probationer (49 days, one lookup page) | 58,331 | about 64% less |
| New: the median nine-person set (131 days, two lookup pages) | about 136,100 | about 17% less |
| New: the busiest nine-person set (179 days) | about 158,900 | about 3% less |

The nine-person sets are a pessimistic upper bound: eight recently active reps stood in for the
probationers, who visit far less. The plain `EXPLAIN` shows `visit_date = ANY(listed days)` as an
Index Cond on both branches of the union door, so only the listed days are read. The new read is never
worse than the old one, and the common landing — a manager with few or no probationers — reads about a
third of what it did.

## What not to "fix" back

- **Do not send all listed days in one request** — the URL limit returns an empty set silently.
- **Do not drop the id sort** — chain visits are resolved in the whole-window read's order.
- **Do not count the probationers before the slice** — only the eight shown are counted, so a ninth
  probationer's count would be missing.

## The field set stays out of this read (2 Nov 2026, "fix the portal home slow opens")

The panel counts visits and prints none, yet each request still carried `PHOENIX_VISIT_DETAIL_COLUMNS`:
one week came back at 494 KB and 317 ms with those columns, 219 KB and 246 ms without. So
`getDoubleVisitPortalFocus` passes `withoutVisitDetail: true`. Half the bytes, but only about a fifth of the
time, so the panel is still the slowest card on a manager's landing (28 requests, four at a time). It streams
under its own boundary, so the page paints without it. The next step, if the `home.card.double_visit_focus`
timer says it is worth one, is a count on the database rather than rows.

- **Do not pass `withoutVisitDetail` from anywhere else** — the report prints these columns, through this loader.

## Settled weeks come from one shared copy (3 Nov 2026, "fix the manager's double-visit panel on the home")

Tuesday 3 Nov's card timers put the panel at about 5.8 s and 28 requests in a typical minute, on Small compute.
Read from production that day: the company had 17,897 double-visit rows since January, and the typical manager had
double-visited on 62 days, in 28 different weeks, whose whole days hold about 6,200 rows. Every manager read
those rows again on every open, and most of them were the same rows.

**The owner chose the freshness** (multiple-choice answer, 3 Nov 2026): "Yes, one hour is fine". A correction to a
visit more than a week old may reach the panel up to an hour late. Everything else stays live.

`readListedDaysSharingSettledWeeks`:

- A week is settled when its Sunday is more than 7 days old. Listed days in any other week go through
  `readListedDayRuns`, live, on every open.
- A settled week is read whole, one Monday to Sunday request, into the `double-visit-settled-weeks` store for one
  hour (`SETTLED_WEEK_READ_LIMITS`). Each viewer cuts it to their own days, then the rows go back in id order.
- The identity overrides and the directory are still read on every open, and credit is decided from them, so an
  override applies at once.
- An empty week is never kept, because the door answers `[]` for a missing view. A failed read keeps nothing.
- If the day lookup fails, the panel reads the whole window live, as before.

**What it costs:** the first open after a deploy or an expired hour reads the weeks it needs, up to all of them,
four at a time. Concurrent opens share that load. The copy holds about 18,000 rows in the web process; the
budget is 40,000 and past it the oldest week goes first.

- **Do not widen the hour.** It is his word, and a longer one needs his word again.
- **Do not pass `shareSettledWeeks` from another reader.** The report, the private calendar and the scoring engine
  read this loader live.
- **Do not refresh this copy from a visit save.** A new visit is dated inside the last 7 days, which are live, and
  hundreds of saves a day would empty the copy all day.

## The first reads start together (30 Nov 2026, "make the employee portal home open fast")

Production's card timers for 29 Nov 06:36 to 30 Nov 11:01 Cairo put this panel at p50 6.3 s and max 32 s over
161 opens, the slowest card on the home. Its first four reads ran one after another although none needs
another's answer: the schema probe, then the directory, then the probation roster with the probation
double-visit progress. The visit reads then waited for the progress read, which only the watchlist uses.

`getDoubleVisitPortalFocus` now:

- starts the directory, the probation roster and the progress read before it awaits the probe;
- returns null on a "not ready" probe exactly as before, dropping its siblings' answers unread (each read
  started early carries a no-op catch, so an early return never leaves an unhandled rejection);
- awaits the progress read only where the watchlist is built.

The critical path went from five steps to three before the first visit read. Back to back on production, the
National Sales Manager's cold open fell from 11.6 s to 6.6 s and a warm one from about 2 s to about 1 s; a
district manager's warm open is inside the noise of production load. The answer is byte-identical to the old
code's for a national sales manager and two district managers.

- **Never put an `await` back between these reads.** `tests/portal-home-card-reads.test.ts`
  (`testTheFocusPanelsFirstReadsStartTogether`) delays the probe and the progress read and fails if the
  directory waits for the probe or the visit reads wait for the progress read.

## The visit reads start with the rest (25 Dec 2026, "fix the double visit card")

Production's card timers for the evening of 24 Dec put this panel at 3 to 16 s over 15 opens, on a server that had been up
for 11 minutes to an hour and a half, so most of those opens already had the settled weeks in memory. Replaying the same
managers from the spare laptop, an open with that copy took 1.2 to 2.3 s, in three steps of about the same length: the
probation roster, then the days its people had, then the visits of the recent ones. No step was slow by itself. Each
waited for the slowest answer of the one before, and beside the home's other cards every answer comes later.

`getDoubleVisitPortalFocus` now asks at once for what it knows without the roster:

- **the viewer's own days and the identity overrides** (`startFocusDayReaders`), from the session's id. The probationers'
  days are asked for when the roster names them, and the two answers together are the days one question gave;
- **every visit of the recent days** (`readRecentFocusRows`): the 8 to 14 newest days, the ones no settled week holds.
  They are read whole and live, and the listed days are kept once the list is known.

**What it costs:** a manager with few recent days now reads the others' too, one or two requests more an open.

| From the spare laptop, production data, middle of the opens | Before | After |
| --- | --- | --- |
| A usual open, three district managers and a national sales manager (12 each) | 1.8 s | 1.1 s |
| The first open after a release, one district manager (13 and 12) | 5.5 s | 5.5 s; both ran to 14 s on a slow minute |
| The answers, all four people | | byte-identical |

The first open is not what this changes: it reads the settled weeks, about fifty requests, four at a time.

- **Never move either read below the first `await`.** `tests/portal-home-card-reads.test.ts` delays the probe and the
  roster and fails if a visit read waits for either.
- **The recent days are never kept.** A visit saved a minute ago is on the next open, as before.

## The older weeks come back together, and no page waits (25 Dec 2026, "Fix Training Manager")

The Training Manager's page took 3.6 to 4.6 s on a first open, because it waited for this panel, and the panel alone
took 3.1 s. The Training Manager and the eight probationers it shows had double visits in most weeks of the year, so
about 24 settled weeks went to the database one request each, four at a time. The database itself needs 0.1 to 0.4 s
for a quarter of the year.

- `phx_crm_double_visit_rows` answers a stretch of days in one json array, so no row cap applies. It holds the visits
  door's own rows under the door's own filters; the app still collapses repeat saves and credits the visits.
- `settledWeekReader` gathers every week asked for in the same moment and reads them in stretches of 13 weeks. Each week
  is still kept for the hour, and shared, on its own. A week between two asked-for ones comes along and is dropped.
- `queryVisits` sends a read there only when `fitsOneDoubleVisitStatement` accepts every option it carries, and only the
  panel's settled weeks ask (`inOneStatement`). A database without the function gets the week-by-week read.
- The Training Manager's page streams the panel, as the landings do.

Measured on production data from the spare laptop: eight managers' panels were identical, their first opens went from
1.8 to 6.9 s to 1.4 to 3.4 s, and the Training Manager's page from 3.4 to 4.1 s to 1.6 to 2.0 s.

- **Do not raise `pageSize` instead.** A server with a row cap answers a short page with no error, and the read would end
  there.

## The days are picked, not searched for (26 Dec 2026, "speed up manager cards")

Forty managers opened their home between 09:50 and 14:50 on 26 Dec. This card took 3.6 s in the middle and 18.6 s at worst.

**Why it was slow.** Every open still asked the database which days its people had, a search of the year of about 1 s, waited
for the roster to ask it about the probationers, and only then asked for the weeks. A first open already brought nearly
every week of the year, so what the search saved was gone, and it cost a second on every open. And each release, about 40
a day, starts a server with an empty copy, so many a first open read the year again.

**What it does now.**

1. `readFocusRows` leaves before anything is known about anybody: the 8 to 14 newest days, live, and every settled week from
   the shared copy (`readWindowSharingSettledWeeks`).
2. When the roster, the directory and the identity overrides are in, `visitsCountedFor` finds the days that name one of the
   panel's people, resolves the chain visits of those days from all their rows, and credits only the visits that reach one
   of the figures. For a district manager who had visited on 111 days that is 708 visits credited instead of 6,454.
3. `warm-weeks.ts` reads the settled weeks once, 8 s after a production server starts and before anybody is moved to it
   (`src/lib/platform/start-up-hold.ts`). It is the panel's own read, kept for the same hour.

**What is kept.** The rows are frozen and shared, not copied: copying a year of them for each manager held the server up for
everybody. A week without a visit is kept as empty only when the request that brought it brought visits for another week.

| From this laptop, production data, read only, old and new alternating | Before | After |
| --- | --- | --- |
| Middle open, 23 managers | 1,480 ms | 811 ms |
| Middle open, 22 other managers | 1,463 ms | 839 ms |
| The answers, 45 managers, every manager role | | identical |

**What it costs.** The visits and the identity overrides are two reads, and if either fails the card fails and says so. (A
failed day search used to fall back to the whole window; there is no search left to fail.) The copy holds the whole year
from the first minute: about 22,000 rows, 430 more a week, of a budget of 60,000 rows and 120 weeks. The window starts in
January 2026 and only grows, so both limits are due a look before spring 2028.

**One memory for the whole server.** Next.js can give `instrumentation.ts` its own copy of a module, so the start-up read
would have filled a memory the pages never see. `src/lib/cache/shared-read.ts` now holds its memory on `globalThis`, as the
weekly sales rows do. The same change lets a write made in a route drop the copy a page reads, for every reader of it.

- **Never search the database for the panel's days again**, and never start a visit read behind the roster.
- **Never resolve a chain from the panel's own rows.** A chain visit joins two rows of one day, and only one names him.
