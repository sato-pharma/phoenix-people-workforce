# The visits door's "CRM id OR hr id" read — the raw_payload split (30 Nov 2026)

The owner, 30 Nov 2026: "the system is deadly unacceptable slow".

## What was slow

A quiet 7-minute window on production (12:20–12:27 Cairo, `pg_stat_statements`) put three reads of
`crm_visits_unified` at **48.6% of all database time**: 47 calls each at about 300 ms. They are the KPI
board's and the portal KPI tile's visit reads — doctor lists (`rep-doctor-lists.ts`), the call rate
(`call-rate-service.ts`) and the KPIs (`phoenix-kpi-data.ts`) — and each one filters with
`CrmVisitFilter.agentCrmOrHrIds`, i.e. `agent_crm_id IN (…) OR agent_hr_id IN (…)`.

In the two Phoenix halves of the door, `agent_crm_id` is not a column. It is
`CASE WHEN agent.crm_id ~ '^[0-9]+$' THEN agent.crm_id::bigint END` over the
`crm_person_by_hr_key_cache` row that `upper(btrim(agent hr id))` finds. No index can answer an OR with
that arm in it, so Postgres read the whole company's month, looked every visit's agent up, and kept one
rep's. One rep's November: **15,471 rows read, 54,056 pages, 168 ms**
to return 358 rows.

## The split

`buildVisitAgentCrmOrHrIdOrFilter` (`src/lib/crm/reads.ts`) asks the same rows in three arms:

1. `agent_hr_id.in.(…)` — the hr ids the caller gave, unchanged.
2. `and(raw_payload.not.is.null,agent_crm_id.in.(…))` — the CRM-id arm, held to the old-CRM half.
3. `and(raw_payload.is.null,agent_hr_id.in.(…))` — the Phoenix halves, asked by the hr ids whose cache
   row carries one of those CRM ids (`phoenixAgentHrIdsOfCrmIds`: the key, the key in lower case and the
   stored hr id, numeric CRM ids only, compared as numbers — the door's own rule).

Why `raw_payload`: `ireports360_visits.raw_payload` is `jsonb default '{}' not null` (0 nulls among
144,511 rows), and both Phoenix halves select a literal `NULL::jsonb` there. The planner settles
`NULL IS NOT NULL` before it reads anything, so arm 2 disappears from the Phoenix halves and arm 3 from
the old-CRM half; each half keeps an index-friendly OR (the Phoenix halves a BitmapOr on
`phoenix_crm_visits_agent_day_idx`).

🔴 **Never `source.eq.phoenix` instead.** It reads the same, but PostgREST sends values as bound
parameters, and with `plan_cache_mode = auto` a generic plan cannot fold a bound value — the Phoenix
halves would scan the month again. A column that is a literal NULL in the view text folds; a parameter
does not.

`queryVisits` reads the cache (a few hundred rows) once per burst of reads — the KPI board starts three at
once and they share one request — and keeps nothing afterwards. If it cannot be read, the read falls back
to the plain expression: slower, the same rows. `queryVisitsLimited` and the check-in door keep the plain
expression (not measured).

## Proof (production, 30 Nov 2026)

- The same rep's November: **4,299 pages and 24 ms** (was 54,056 and 168), the same 358 rows.
- August 1 – November 30, 103 reps' CRM ids, hr ids given for only 51 of them: old 48,466 rows = new
  48,466 rows, md5-identical (29,274 of them old-CRM rows).
- Phoenix visit hr ids are stored canonical: 0 of 126,294 visits and 0 day activities otherwise.

## What breaks it

- A door body that fills `raw_payload` on a Phoenix row, or a migration that lets an old-CRM row hold
  NULL — the split would drop rows. Re-prove before either.
- A Phoenix agent expression that stops being the cache lookup by `upper(btrim(hr id))`.

`tests/crm-visits-agent-filter-index.test.ts` pins the emitted expression (compared with the plain one on
an in-memory door), the mapping rule, the wiring, and the door's `raw_payload` and `agent_crm_id` columns.
