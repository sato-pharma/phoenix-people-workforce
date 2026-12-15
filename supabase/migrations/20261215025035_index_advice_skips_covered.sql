-- index_advice_skips_covered
--
-- WHAT THIS CHANGES: public.phx_capture_index_advice(int) no longer offers an index the table already has in
--   another form. A suggestion is "covered" when a valid, non-partial index of the same kind (btree, …) on the
--   same table already STARTS with exactly the suggested columns, in that order: Postgres uses that index's
--   leading part for the same lookups. Covered suggestions move to a new column, pg_index_advice.covered, as
--   "<statement> — covered by <existing index>", so nothing is dropped silently.
-- WHY: owner, 15 Dec 2026 ("make the index advice skip indexes production already has"). The first capture
--   suggested phoenix_crm_places (customer_id) and phoenix_crm_visits (customer_id) while production already
--   had phoenix_crm_places_customer_idx (customer_id, status) and phoenix_crm_visits_customer_idx
--   (customer_id, visit_date); the per-customer place count ran in 0.3 ms on the existing one. The advisor
--   plans with placeholder values, so a narrower copy can look slightly cheaper on paper.
-- ADDS: public.phx_index_suggestion_covered_by(text) — the name of the existing index that covers one
--   suggestion, or null. Read-only.
-- ACCESS: both functions service role only.
-- NOTHING HERE BUILDS AN INDEX OR CHANGES A BUSINESS ROW. Existing pg_index_advice rows keep their values;
--   the next capture writes the new shape.
-- ROLLBACK: re-run the function from 20261215023720_index_advice_plain_reads_only.sql, then
--   drop function public.phx_index_suggestion_covered_by(text); alter table public.pg_index_advice drop column covered;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

alter table public.pg_index_advice add column if not exists covered text[] not null default '{}';

comment on column public.pg_index_advice.covered is
  'Suggestions the advisor made that an existing index already covers (same table, same kind, the suggested columns are its leading columns), as "<statement> — covered by <index>". Kept for the record, never offered.';

-- ── THE COVERAGE CHECK ──────────────────────────────────────────────────────────────────────────
-- index_advisor writes every suggestion as "CREATE INDEX ON <schema>.<table> USING <method> (<col>, …)".
-- Anything that does not parse that way, names a table that cannot be found, or names an expression is
-- answered null (not covered), so an odd suggestion is shown rather than hidden.
create or replace function public.phx_index_suggestion_covered_by(p_statement text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with parsed as (
    select to_regclass(m[1]) as rel,
           m[2] as method,
           array(select btrim(c, ' "') from unnest(string_to_array(m[3], ',')) c) as cols
      from regexp_match(p_statement, '^CREATE INDEX ON (\S+) USING (\w+) \((.+)\)$') m
  )
  select ic.relname::text
    from parsed p
    join pg_catalog.pg_index i on i.indrelid = p.rel
    join pg_catalog.pg_class ic on ic.oid = i.indexrelid
    join pg_catalog.pg_am am on am.oid = ic.relam
   where p.rel is not null
     and i.indisvalid
     and i.indpred is null
     and am.amname = p.method
     and i.indnkeyatts >= cardinality(p.cols)
     and array(
           select a.attname::text
             from generate_series(0, cardinality(p.cols) - 1) k(n)
             join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[k.n]
            order by k.n
         ) = p.cols
   order by i.indnkeyatts, ic.relname
   limit 1
$$;

comment on function public.phx_index_suggestion_covered_by(text) is
  'The existing index that already covers one index_advisor suggestion (same table and method, suggested columns as its leading columns), or null. Used by phx_capture_index_advice.';

-- ── THE CAPTURE ─────────────────────────────────────────────────────────────────────────────────
-- Unchanged from 20261215023720 except that each answer is split: uncovered suggestions stay in
-- index_statements, covered ones go to covered. total_cost_after is still the advisor's figure WITH every
-- suggestion it made, covered ones included; scripts/index-advice.mjs says so when a row has both.
create or replace function public.phx_capture_index_advice(p_top integer default 15)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  q record;
  advice record;
  stmt text;
  covering text;
  fresh text[];
  already text[];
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
      fresh := '{}';
      already := '{}';
      foreach stmt in array advice.statements loop
        covering := public.phx_index_suggestion_covered_by(stmt);
        if covering is null then
          fresh := fresh || stmt;
        else
          already := already || (stmt || ' — covered by ' || covering);
        end if;
      end loop;
      insert into public.pg_index_advice (queryid, query_sample, calls, mean_exec_ms, total_cost_before, total_cost_after, index_statements, covered, errors)
      values (q.queryid, q.query_sample, q.calls, q.mean_exec_ms, advice.before, advice.after, fresh, already, advice.errs);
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
  'Asks index_advisor about the app''s slowest plain reads in pg_stat_statements (function calls and catalogue reads left out) and records the answer in pg_index_advice, with suggestions an existing index already covers moved to the covered column. Builds nothing. Called by the db-health-snapshot cron after its snapshot.';

-- Access: service role only, both functions.
revoke execute on function public.phx_index_suggestion_covered_by(text) from public, anon, authenticated;
grant execute on function public.phx_index_suggestion_covered_by(text) to service_role;
revoke execute on function public.phx_capture_index_advice(integer) from public, anon, authenticated;
grant execute on function public.phx_capture_index_advice(integer) to service_role;
