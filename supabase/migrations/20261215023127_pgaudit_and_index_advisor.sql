-- pgaudit_and_index_advisor
--
-- 🔴 THE CAPTURE BELOW IS ITS FIRST VERSION, AS PRODUCTION FIRST TOOK IT (ledger 20261215023127). It asked
--   about the slowest reads of the newest snapshot, which on production were nearly all function calls the
--   advisor cannot see into. The next migration, 20261215023720_index_advice_plain_reads_only, replaces it.
--
-- WHAT THIS CHANGES:
--   1. pgaudit (17.1) — every schema change (DDL) and every permission change (GRANT, REVOKE, CREATE/ALTER
--      ROLE) made by the `postgres` role is written to the database log as an `AUDIT:` line, with the
--      statement. That is the role every migration, every MCP apply and scripts/apply-sql-file.mjs uses.
--      Reads and row writes are NOT logged (pgaudit.log = 'ddl, role'): logging them would drown the log and
--      slow production for nothing. Read it with the Supabase MCP query_logs (docs/owner-operations-recipes.md).
--   2. hypopg (1.4.1) + index_advisor (0.2.0) — Supabase's index advisor. It tries hypothetical indexes
--      against a query's plan without building any, and names the CREATE INDEX that would make it cheaper.
--   3. public.pg_index_advice + public.phx_capture_index_advice(int) — the db-health-snapshot cron (every
--      6 hours) asks the advisor about the slowest reads and keeps each answer 90 days.
--      Read it with scripts/index-advice.mjs before adding an index by hand.
-- WHY: pg_stat_statements already says WHICH reads are slow (pg_stat_statements_snapshots, Aug 2026); nothing
--   said what would fix them, and nothing recorded who changed the schema or a grant outside a migration file.
-- ACCESS: the table is RLS on, no policy (the house pattern); the function is service role only.
-- NOTHING HERE BUILDS AN INDEX. The advisor only advises; an index is still a migration a person reviews.
-- ROLLBACK: drop function public.phx_capture_index_advice(integer); drop table public.pg_index_advice;
--           alter role postgres reset pgaudit.log; alter role postgres reset pgaudit.log_relation;
--           drop extension index_advisor; drop extension hypopg; drop extension pgaudit;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

create extension if not exists pgaudit;
create extension if not exists hypopg with schema extensions;
create extension if not exists index_advisor with schema extensions;

-- New sessions of `postgres` pick these up; a session already open keeps its old value until it reconnects.
alter role postgres set pgaudit.log to 'ddl, role';
alter role postgres set pgaudit.log_relation to 'off';

-- ── THE ADVICE ──────────────────────────────────────────────────────────────────────────────────

create table if not exists public.pg_index_advice (
  id                 bigint generated always as identity primary key,
  captured_at        timestamptz      not null default now(),
  queryid            bigint           not null,
  query_sample       text             not null,
  calls              bigint           not null,
  mean_exec_ms       double precision not null,
  total_cost_before  double precision,
  total_cost_after   double precision,
  index_statements   text[]           not null default '{}',
  errors             text[]           not null default '{}'
);

comment on table public.pg_index_advice is
  'What Supabase''s index_advisor would add for the slowest reads pg_stat_statements captured. Query text is the normalised form ($1 placeholders), so it carries no literals and no personal data. Advice only: nothing here is ever built automatically.';

create index if not exists pg_index_advice_captured_idx on public.pg_index_advice (captured_at desc);
create index if not exists pg_index_advice_query_idx on public.pg_index_advice (queryid, captured_at desc);

alter table public.pg_index_advice enable row level security;

-- ── THE CAPTURE ─────────────────────────────────────────────────────────────────────────────────
--
-- The slowest reads PER CALL in the newest snapshot (the snapshot already ranks three ways; the advisor is
-- asked about the mean-time ranking, because an index helps a slow call, not a frequent cheap one).
-- SELECT and WITH only — the advisor answers nothing else. Each query is asked inside its own block, so one
-- query it cannot plan never stops the rest (the advisor only PLANS, it never runs the query), and a hypothetical index never
-- outlives the call (hypopg keeps them per session; hypopg_reset clears them).

create or replace function public.phx_capture_index_advice(p_top integer default 15)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
-- The pool of object ids hypopg keeps is a few hundred wide and the advisor tries an index on every column a
-- query touches, so a PostgREST read across a dozen tables ran it dry ("hypopg: not more oid available",
-- staging, 15 Dec 2026). use_real_oids takes ordinary ids instead; a hypothetical index still exists only
-- in this session and hypopg_reset() drops it after every query.
set hypopg.use_real_oids = on
as $$
declare
  q record;
  advice record;
  n integer := 0;
begin
  for q in
    with latest as (
      select max(captured_at) as at from public.pg_stat_statements_snapshots
    )
    select s.queryid, s.calls, s.mean_exec_ms, st.query as full_query, s.query_sample
      from public.pg_stat_statements_snapshots s
      join latest on s.captured_at = latest.at
      join extensions.pg_stat_statements st on st.queryid = s.queryid
     where st.dbid = (select oid from pg_database where datname = current_database())
       and st.query ~* '^\s*(select|with)\s'
       and st.query !~* '(pg_catalog|information_schema|pg_stat_|index_advisor|hypopg)'
     group by s.queryid, s.calls, s.mean_exec_ms, st.query, s.query_sample
     order by s.mean_exec_ms desc
     limit greatest(1, least(coalesce(p_top, 15), 50))
  loop
    begin
      select a.total_cost_before::double precision as before,
             a.total_cost_after::double precision as after,
             coalesce(a.index_statements, '{}') as statements,
             coalesce(a.errors, '{}') as errs
        into advice
        from extensions.index_advisor(q.full_query) a;
      insert into public.pg_index_advice (queryid, query_sample, calls, mean_exec_ms, total_cost_before, total_cost_after, index_statements, errors)
      values (q.queryid, q.query_sample, q.calls, q.mean_exec_ms, advice.before, advice.after, advice.statements, advice.errs);
      n := n + 1;
    exception when others then
      insert into public.pg_index_advice (queryid, query_sample, calls, mean_exec_ms, errors)
      values (q.queryid, q.query_sample, q.calls, q.mean_exec_ms, array[left(sqlerrm, 300)]);
      n := n + 1;
    end;
    perform extensions.hypopg_reset();
  end loop;

  delete from public.pg_index_advice where captured_at < now() - interval '90 days';
  return n;
end;
$$;

comment on function public.phx_capture_index_advice(integer) is
  'Asks index_advisor about the slowest reads in the newest pg_stat_statements snapshot and records the answer in pg_index_advice. Builds nothing. Called by the db-health-snapshot cron after its snapshot.';

revoke execute on function public.phx_capture_index_advice(integer) from public, anon, authenticated;
grant execute on function public.phx_capture_index_advice(integer) to service_role;
