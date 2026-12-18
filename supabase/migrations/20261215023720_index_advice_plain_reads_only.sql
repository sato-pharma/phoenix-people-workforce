-- index_advice_plain_reads_only
--
-- WHAT THIS CHANGES: public.phx_capture_index_advice(int) (from 20261215023127_pgaudit_and_index_advisor) now
--   asks index_advisor about the app's own slowest PLAIN reads, taken straight from pg_stat_statements, instead
--   of the slowest rows of the newest snapshot.
-- WHY: on production 12 of the snapshot's 15 slowest were function calls (an RPC, or PostgREST's pgrst_call
--   wrapper). The work is inside the function and production tracks top-level statements only
--   (pg_stat_statements.track = top), so the advisor could only answer "no index" or an error for them.
-- ACCESS: unchanged — service role only (create or replace keeps the existing grants).
-- NOTHING HERE BUILDS AN INDEX OR CHANGES A ROW.
-- ROLLBACK: re-run the function from 20261215023127_pgaudit_and_index_advisor.sql.
-- ALSO: hypopg.use_real_oids moves from a clause on the function into its body (see the comment inside).
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

-- ── THE CAPTURE ─────────────────────────────────────────────────────────────────────────────────
--
-- WHICH READS: the app's own plain reads, straight from pg_stat_statements, slowest per call first (an index
-- helps a slow call, not a frequent cheap one), at least 3 calls and 20 ms on average. Left out, because the
-- advisor can say nothing useful about them (all measured on production, 15 Dec 2026):
--   * a call of a database function ("select public.fn(...)" and PostgREST's pgrst_call wrappers): the work is
--     inside the function, and production tracks top-level statements only (pg_stat_statements.track = top),
--     so the statements inside are not there to ask about. 12 of the 15 slowest were these;
--   * anything naming a pg_ object (pg_proc, pg_class, pg_timezone_names, pg_backup_start ...): the platform's
--     own catalogue and admin reads, which no index fixes.
-- SELECT and WITH only, the only statements the advisor answers. Each query is asked inside its own block, so
-- one query it cannot plan is recorded with its error and never stops the rest. The advisor only PLANS: it
-- never runs the query, and a hypothetical index never outlives the call (hypopg_reset after every query).

create or replace function public.phx_capture_index_advice(p_top integer default 15)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  q record;
  advice record;
  n integer := 0;
begin
  -- hypopg keeps its own pool of object ids, and on this Postgres it is dry before the first index ("hypopg:
  -- not more oid available" on a one-table read, production and staging, 15 Dec 2026). use_real_oids takes
  -- ordinary ids; a hypothetical index still lives only in this session and hypopg_reset() drops it after
  -- every query. 🔴 SET HERE, IN THE BODY, NEVER AS A `set hypopg.use_real_oids = on` CLAUSE ON THE FUNCTION:
  -- CREATE FUNCTION checks that clause against the creating role, and production refuses it to postgres
  -- (42501) whenever hypopg is already loaded in the connection — while set_config at run time is accepted.
  -- Refused anyway, the advisor answers "not more oid available" per query and that is recorded, never raised.
  begin
    perform set_config('hypopg.use_real_oids', 'on', true);
  exception when others then
    null;
  end;
  for q in
    select st.queryid,
           sum(st.calls)::bigint as calls,
           max(st.mean_exec_time) as mean_exec_ms,
           min(st.query) as full_query,
           left(regexp_replace(min(st.query), '\s+', ' ', 'g'), 300) as query_sample
      from extensions.pg_stat_statements st
     where st.dbid = (select oid from pg_database where datname = current_database())
       and st.queryid is not null
       and st.calls >= 3
       and st.mean_exec_time >= 20
       and st.query ~* '^\s*(select|with)\s'
       and st.query !~* 'pgrst_call'
       and st.query !~* '^\s*select\s+([a-z_]+\.)?[a-z_0-9]+\s*\(.*\)\s*(as\s+\w+)?\s*;?\s*$'
       and st.query !~* '(\mpg_[a-z]|information_schema|index_advisor|hypopg)'
     group by st.queryid
     order by max(st.mean_exec_time) desc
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
  'Asks index_advisor about the app''s slowest plain reads in pg_stat_statements (function calls and catalogue reads left out) and records the answer in pg_index_advice. Builds nothing. Called by the db-health-snapshot cron after its snapshot.';


-- Access, restated so this file stands on its own: service role only (no change on a database that ran the
-- first migration).
revoke execute on function public.phx_capture_index_advice(integer) from public, anon, authenticated;
grant execute on function public.phx_capture_index_advice(integer) to service_role;
