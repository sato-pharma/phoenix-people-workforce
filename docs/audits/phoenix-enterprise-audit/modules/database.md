# Database — live production schema (read-only)

**Prefix `DB`.** Read on 13 November 2026, 14:10–14:25 Cairo, from the production Supabase project
"Phoenix HR" (Frankfurt, Postgres 17.6) through catalog queries only: `pg_class`, `pg_policies`,
`pg_constraint`, `pg_stat_*`, `pg_stat_statements`, `cron.job`, `storage.buckets`, and the Supabase
advisors. **No business row was read and nothing was written.** The staging project was not
compared. Every figure below is VERIFIED against the live catalog unless marked otherwise.

Statistics counters (`pg_stat_*`, `pg_stat_statements`) were last reset on 1 November 2026, so every
"since reset" figure covers about twelve days of production use.

## 1. Summary

The database is far healthier on access control than a system of this size usually is, and weaker on
structural integrity than its access control would suggest.

- **Access control: strong.** 556 of 559 application tables have row-level security on; the role an
  anonymous browser would use holds no table privilege at all; no policy for signed-in users is an
  unconditional `true`; all 31 storage buckets are private; every one of the 482 `SECURITY DEFINER`
  functions pins its `search_path`. The security advisor returns one warning class and one
  information class, both already on the repository's accepted baseline
  (`docs/security/supabase-advisor-baseline.md`).
- **Integrity: by convention.** The employee key (`hr_id`) appears in 564 columns across 330 tables
  and only 81 of those columns carry a foreign key. 228 of 559 tables take part in no foreign key at
  all. Correctness there rests on application code and 1,535 check constraints.
- **Hygiene: accumulating.** 156 leftover snapshot schemas (755 tables, 228 MB) sit beside the live
  schema; 88 application tables are empty; 404 non-unique indexes have not been used since the
  counters were reset.
- **Performance: a few concentrated hot spots**, almost all in the CRM and the sales customer
  reads, not a general problem.

## 2. Inventory

| Object | Count |
| --- | --- |
| Database size | 3,833 MB |
| Application tables (`public`) | 559 — row-level security on for 556 |
| Organisation and seat tables (`au`) | 43 — row-level security on for 22 |
| Views (`public`) | 43, plus 26 reporting views in `analytics` |
| Functions (`public`) | 570, of which 432 `SECURITY DEFINER` (all with a pinned `search_path`) |
| Functions (`au`, `private`, `recovery`) | 26, 20 and 6 |
| Triggers on application tables | 155, on 82 tables |
| Row-level-security policies (`public`) | 526 — 319 are the service role's `ALL` |
| Tables with policies for signed-in users | 66 |
| Tables with row-level security on and no policy (service role only) | 190 |
| Primary keys | every application table has one |
| Foreign keys | 488 |
| Check constraints | 1,535 |
| Unique constraints | 178 |
| Indexes | 1,989 |
| Storage buckets | 31, all private; 26 restrict file types; 30 set a size limit |
| Scheduled database jobs (`pg_cron`) | 8 |
| Extensions | `pg_cron`, `pg_stat_statements`, `pg_trgm`, `pgcrypto`, `supabase_vault`, `uuid-ossp` |
| Migration ledger rows | 1,549 (the repository holds 1,194 migration files) |
| Edge functions | 1 — `summarize-thread`, active, version 25, requires a signed token (see F-DB-013) |

**Table families by name prefix** (tables · of which empty or never analysed): Phoenix CRM 69 · 24;
recruitment (`ats_`) 55 · 32; marketing 39 · 7; source of sales 27 · 4; employee 19 · 9; production
planning 16 · 11; probation 14 · 9; automated payroll 14 · 8; marketing requests v2 13 · 3; field
CRM 12 · 7; attendance 12 · 4; notification 12 · 3; market awareness 11 · 11; hiring 11 · 7; vendor
CRM mirror (`ireports360_`) 10 · 1; HR 10 · 8; direct orders 10 · 2.

**Largest tables:** source-of-sales import rows 721 MB (461 thousand rows); sales fact rollup
251 MB; vendor CRM visits mirror 230 MB; audit log 228 MB (565 thousand rows, oldest 2 May 2026);
customer directory rollup 191 MB; email delivery events 157 MB; activity events 155 MB; vendor plan
entries mirror 137 MB; vendor check-ins mirror 128 MB; notification deliveries 102 MB; Phoenix CRM
visits 85 MB (115 thousand rows).

**Scheduled database jobs:** Phoenix CRM rep entry days reconcile (every 5 minutes); CRM person
lookup reconcile and contact-truth reconcile (every 15 minutes); CRM agent ids reconcile (hourly);
marketing ROI refresh (hourly); recovery snapshot (hourly); data retention prune (daily 01:40 UTC);
analyse tables without statistics (daily 02:20 UTC).

## 4. Findings

### F-DB-001 — The employee key is not protected by the database

- **Severity:** High · **Class:** Database · **Confidence:** VERIFIED
- **Evidence:** 564 columns named `hr_id` or ending `_hr_id` in 330 application tables; 81 carry a
  foreign key. 228 of 559 application tables have no foreign key in either direction. A dated
  snapshot schema named for an `hr_id` casing repair (5 September 2026) shows the convention has
  already failed once.
- **Root cause:** `hr_id` is a text business key the application normalises in code
  (`src/lib/hr-id.ts`); tables were added module by module without a constraint to the employee
  master.
- **Business impact:** a row can name an employee who does not exist, or name the same employee in
  two casings, and nothing refuses it. Every report that joins on the key silently drops or
  double-counts such a row. Payroll, deductions, CRM visits and approvals all key on it.
- **Recommended fix:** in stages, never one migration — (1) a read-only detector that lists, per
  table and column, values with no matching employee and values that differ from the master only by
  case or spacing; (2) repair what it finds; (3) add `NOT VALID` foreign keys table by table,
  starting with money tables, then `VALIDATE`; historical and snapshot tables that must keep a
  leaver's key reference the master too, since employees are never deleted.
- **Possible side effects:** inserts that today succeed with a malformed key will start to fail —
  which is the point, but each writing route must be checked first.
- **Complexity:** High · **Acceptance:** the detector returns zero for every constrained column; the
  count of constrained `hr_id` columns is reported in CI and only rises.

### F-DB-002 — 156 snapshot schemas, and the first reach their 90-day limit on 24 November

- **Severity:** Medium · **Class:** Database / Reliability · **Confidence:** VERIFIED
- **Evidence:** 156 non-standard schemas holding 755 tables and 228 MB. On 29 September the
  repository measured 99 schemas and 77 MB (`docs/security/backup-schema-retention.md`), so the
  population grew by more than half in six weeks. The rule there is "kept 90 days from the date in
  its name, then proposed for dropping; nothing is dropped automatically." The oldest,
  dated 26 August, reaches 90 days on 24 November. None is reachable by a browser role (no `USAGE`
  for the anonymous or signed-in roles on any of them — checked).
- **Business impact:** not storage. The list is too long for a person to read, so a snapshot with a
  live dependency is indistinguishable from an inert one, and 745 of these tables have no primary
  key (advisor), which makes each a poor recovery source anyway.
- **Recommended fix:** run the existing `scripts/audit-backup-schemas.mjs` on a schedule and put its
  result on the Needs You board, so the expiry list reaches the owner weekly instead of waiting for
  someone to remember the command.
- **Complexity:** Low · **Acceptance:** the count of schemas older than 90 days is zero or each is a
  named, dated exception.

### F-DB-003 — Sequential scans dominate four hot tables

- **Severity:** High · **Class:** Performance · **Confidence:** VERIFIED (counters); cause LIKELY
- **Evidence (since 1 November):** Phoenix CRM visits — 18,309 sequential scans reading 1.89 billion
  rows on a 116 thousand-row table; Phoenix CRM customers — 46,429 scans, 1.17 billion rows on 28
  thousand rows; sales customer map — 11,972 scans, 884 million rows on 106 thousand rows; sales
  fact rollup — 14,031 scans, 253 million rows on 338 thousand rows.
- **Root cause (LIKELY):** predicates that cannot use an index — an `OR` of two equalities, a
  function over the column, or a filter by a non-leading index column. The database rules file
  already records these shapes (`.claude/rules/database.md`).
- **Business impact:** these are the reads behind the reps' daily CRM screens and the sales customer
  pages; they are the largest avoidable load on the database and scale with every visit recorded.
- **Recommended fix:** take the top statements per table from `pg_stat_statements`, `EXPLAIN` each
  under a generic plan, and fix the predicate or add the missing index — one measured statement at
  a time.
- **Complexity:** Medium · **Acceptance:** rows read by sequential scan on each of the four tables
  fall by at least 90% over a comparable twelve-day window.
- **19 November 2026 — still holds; nothing has fallen.** The counters were read again in production.
  The server last restarted cleanly on 12 November at 20:23 Cairo, before the audit's read, and the
  statement counters still run from 1 November, so no counter was reset between the two reads. In the
  six days since the audit: CRM visits, 14,234 more full-table reads and 1.67 billion more rows read
  (about 279 million a day; the audit's total was 1.89 billion); CRM customers, 27,145 more and
  754 million rows; sales customer map, 3,355 more and 188 million rows; sales fact rollup, 6,376 more
  and 90 million rows. Full-table reads are a small share of all scans on the two CRM tables (0.42% and
  0.07%) only because their index reads run to millions, but each full-table read still reads the
  whole table. The rollup has the highest share (18.45%). No commit since the audit targets these
  predicates. The six-day figures above are the baseline the acceptance should be measured against.

### F-DB-004 — Slow and time-limit-breaching functions

- **Severity:** Medium · **Class:** Performance / Reliability · **Confidence:** VERIFIED
- **Evidence (since 1 November):** ten API-called statements have a worst case above the 8-second
  API statement limit. By total time: closing customers read (3,111 calls, mean 614 ms); CRM
  territory customers (42,840 calls, mean 44 ms); sales-versus-target range (6,870 calls, mean
  258 ms); CRM contact master refresh (1,166 calls, mean 1.4 s, worst 9.1 s); CRM seat readiness
  (17,767 calls). By mean: customer directory export (mean 5.6 s, worst 27.7 s); source-of-sales
  sync run (mean 1.5 s, worst 23.1 s); the notification deliveries read (1,375 calls, mean 703 ms).
  The session check runs 558 thousand times at well under a millisecond — healthy.
- **Business impact:** the contact master refresh and the customer directory read sit at or beyond
  the limit, so they fail intermittently rather than slowly; the closing customers read is the
  single most expensive thing users trigger.
- **Recommended fix:** treat the five by-total and three by-mean statements as a named performance
  list; each gets a measured plan and a fix or a cache with a stated freshness.
- **Complexity:** Medium · **Acceptance:** no API-called statement with a worst case over 8 s in a
  twelve-day window; closing customers mean under 250 ms.

### F-DB-005 — 404 unused indexes and 12 duplicate index definitions

- **Severity:** Low · **Class:** Database · **Confidence:** VERIFIED (twelve-day window only)
- **Evidence:** 404 non-unique, non-primary indexes on application tables with zero scans since
  1 November (121 MB); 12 groups of indexes with identical definitions. The advisor reports 433
  across all schemas.
- **Caveat:** twelve days does not cover a monthly closing or a payroll run. An index used once a
  month reads as unused here.
- **Recommended fix:** re-read after a full month-end cycle; drop only indexes unused across it,
  duplicates first.
- **Complexity:** Low · **Acceptance:** duplicates zero; unused list re-measured over 45 days.

### F-DB-006 — 41 foreign keys without a supporting index

- **Severity:** Low · **Class:** Performance · **Confidence:** VERIFIED
- **Evidence:** advisor `unindexed_foreign_keys` count 41, including the sales customer map's brick
  hierarchy key, the deductions publication lines' superseded-by key and the offers template key.
- **Recommended fix:** index the ones on tables above a few thousand rows; leave the rest.
- **Complexity:** Low.

### F-DB-007 — 88 empty application tables

- **Severity:** Medium · **Class:** Architecture / Technical debt · **Confidence:** VERIFIED (88 of
  559 hold no row); which are dead versus not-yet-used is UNVERIFIED
- **Evidence:** an existence check on every application table. Families that are entirely or mostly
  empty: market awareness (11 of 11 empty or never analysed), HR (8 of 10), production planning
  (11 of 16), recruitment (32 of 55), probation (9 of 14).
- **Business impact:** each empty table is either a feature that was built and never used, a feature
  replaced by another, or a table awaiting its first use. Nobody can tell which from the schema, and
  each still carries policies, grants and code paths to maintain.
- **Recommended fix:** a one-page register — table, owning module, last migration touching it,
  whether any code reads or writes it — and a decision per table: keep, or retire with its code.
  Nothing is dropped without that decision.
- **Complexity:** Medium.

### F-DB-008 — Three application tables without row-level security

- **Severity:** Low · **Class:** Security (defence in depth) · **Confidence:** VERIFIED
- **Evidence:** the WhatsApp message templates table, the WhatsApp template sends table and the
  business card requests table have row-level security off. Neither browser role holds any
  privilege on them (checked), so they are not exposed today.
- **Recommended fix:** enable row-level security with the same service-role-only posture the other
  556 tables have, so a future grant cannot open them by accident.
- **Complexity:** Low.

### F-DB-009 — 40 functions executable by the anonymous role

- **Severity:** Low · **Class:** Security (hygiene) · **Confidence:** VERIFIED
- **Evidence:** 40 functions in the application schema are executable by the anonymous role. None
  is `SECURITY DEFINER`, and that role holds no table privilege, so a call fails on its first table
  read. Most are trigger functions; four are data readers by name (an employee directory page, an
  employee hierarchy, an audit module count, a broken-accounts list).
- **Recommended fix:** revoke `EXECUTE` from the anonymous and public roles on all 40, and set the
  schema's default privileges so new functions are not executable by them.
- **Complexity:** Low.

### F-DB-010 — The repository cannot reproduce the production schema

- **Severity:** Medium · **Class:** Reliability · **Confidence:** VERIFIED (counts); impact LIKELY
- **Evidence:** 1,549 ledger rows against 1,194 migration files; two reconciliation exercises in
  October (`docs/security/migration-ledger-reconciliation-2026-10-08.md` and `-10-13.md`) found
  migrations applied without a ledger row and functions superseded such that re-applying a file
  would revert production.
- **Business impact:** production has no point-in-time recovery — seven daily backups are the whole
  recovery story (`AGENTS.md` §2.3). If a rebuild were ever needed, replaying the repository's
  migrations would not produce today's schema.
- **Recommended fix:** a scheduled schema-only dump of production committed (or stored) as the
  reference baseline, and a drift check that compares live function bodies and table definitions
  to it.
- **Complexity:** Medium · **Acceptance:** a fresh database built from baseline plus later
  migrations matches production's catalog on tables, columns, constraints and function digests.

### F-DB-011 — No point-in-time recovery on a database that pays people

- **Severity:** High · **Class:** Reliability · **Confidence:** VERIFIED from `AGENTS.md` §2.3; the
  plan setting itself was not read from the Supabase dashboard
- **Evidence:** the standing rule states production has no point-in-time recovery and seven daily
  backups; an hourly recovery-snapshot job exists for a named set of tables (its store is the
  `recovery` schema, 58 MB; which tables it covers is set in `docs/security/recovery-snapshots.md`).
- **Business impact:** a bad bulk write at 17:00 can lose up to a day of every module's work except
  the tables the hourly snapshot covers.
- **Recommended fix:** an owner decision, not an engineering one — either enable point-in-time
  recovery, or write down which tables the hourly snapshot covers, which it does not, and accept
  the gap in writing.
- **Complexity:** Low to decide.

### F-DB-012 — Two storage buckets accept any file type; one has no size limit

- **Severity:** Low · **Class:** Security · **Confidence:** VERIFIED (bucket settings); the
  application-side checks were not read here (see the platform record)
- **Evidence:** the job exports bucket has neither a size limit nor a type restriction; the sales
  imports, employee photos, WhatsApp inbox media and held notification attachments buckets have no
  type restriction.
- **Recommended fix:** set the bucket-level type list and size limit to match what each upload
  route already validates, so the bucket refuses what the route would.
- **Complexity:** Low.

### F-DB-013 — An active edge function with no source in the repository

- **Severity:** Medium · **Class:** Security / Architecture · **Confidence:** VERIFIED
- **Evidence:** the production project runs one edge function, `summarize-thread` — active, at
  version 25, created 9 May 2026 and last changed 13 May 2026, requiring a signed token. The
  repository has no `supabase/functions/` folder, and the only mention of the name anywhere under
  `src/`, `app/`, `supabase/`, `docs/` or `scripts/` is a comment in an archived July migration
  calling it "unrelated". No application code calls it.
- **Business impact:** code is deployed in the production project that nobody can read from the
  repository, review, or redeploy. What it does, what secrets it holds and what it can reach are
  unknown from here. It has not changed in six months, which suggests it is abandoned.
- **Recommended fix:** read the deployed source from the Supabase dashboard; if nothing uses it,
  the owner decides to remove it; if something does, commit its source and document its caller.
- **Complexity:** Low · **Acceptance:** either the function is gone, or its source is in the
  repository with a named owner and caller.

## 5. Cross-module observations from the schema

- **Notifications are the densest writer after sales imports:** notification events, deliveries and
  send reviews together hold about 257 MB; email delivery events another 157 MB.
- **The vendor CRM mirror is still the largest CRM data set** (visits 230 MB, plan entries 137 MB,
  check-ins 128 MB) a week after the vendor was retired, against 85 MB of the reps' own visits. The
  union views read both.
- **The audit log is large and append-only** (565 thousand rows since May) with a 12-month prune.

## 8. Owner-locked — decision records

- Retention periods (audit log 12 months, email delivery events 6 months, raw punches 12 months,
  page timings 30 days) are the owner's decision of 4 October and 1 November 2026 and are not
  questioned here.
- The 190 tables with row-level security on and no policy are deliberate: the application reads
  through the service role, and visibility is application-scoped (`AGENTS.md` §8).

## 9. Not inspected, and why

- **Staging** was not compared with production.
- **Row-level-security policy bodies** were counted and classified, not read one by one; the 207
  policies for signed-in users were not individually verified against the application's scope rules.
- **Function bodies** were not read; only their security attributes.
- **Data quality inside tables** (orphaned keys, duplicates, nulls) was not measured — that needs
  reading business rows and is the detector proposed in F-DB-001.
- **Backup and point-in-time settings** in the Supabase dashboard were not read; the statement
  about them comes from the repository's standing rules.
- **Index usage over a full monthly cycle** — the counters cover twelve days only.
