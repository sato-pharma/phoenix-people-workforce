-- index_advice_runs_on_its_own_connection
--
-- WHAT THIS CHANGES:
--   1. pg_cron job `phoenix-index-advice` runs the index advice capture inside the database, on a connection pg_cron
--      opens for that one run and closes after it. It goes through a `_run()` wrapper that records success in the job
--      heartbeat register, like every other pg_cron job here (20261023223000).
--   2. service_role LOSES execute on public.phx_capture_index_advice(integer), and the new wrapper never gets it. The
--      app's API can no longer run the capture at all.
--   3. The capture stops asking about new queries after 60 seconds and keeps the answers it already has.
--   4. The job's command sets a 90 second statement limit.
--
-- WHY: extensions.index_advisor() runs `deallocate all`, twice per query it answers. The db-health-snapshot cron called
--   the capture through PostgREST, so that ran on one of PostgREST's pooled connections and dropped the prepared
--   statements PostgREST keeps there; later requests on that connection failed with 26000 "prepared statement "N" does
--   not exist". Production, 15 Dec 2026: /api/auth/pulse failed that way at 12:17:22 Cairo, six seconds after the
--   capture was abandoned at the app's 15 second limit. Reproduced on staging the same day through its own API: 120 of
--   120 reads fine before one capture, 26 of 120 refused with 26000 after it, and the capture's own call refused too.
--
--   The slow part: for EVERY query it is asked about, index_advisor() builds a hypothetical index on every column of every
--   table in the database. That was 15,218 of them on production (8,011 outside `public`, most in dated backup schemas)
--   and about 4 seconds a query; the dearest read took 7.5 seconds. The extension's function is not ours to edit, so the
--   run is bounded instead.
--
-- 🔴 WHY THE LIMIT IS IN THE COMMAND AND NOT ON THE FUNCTION: Postgres arms the statement timer when the outer statement
--   starts, so a `set statement_timeout` clause on a function does nothing over a direct connection, which is what
--   pg_cron uses (.claude/rules/database.md). In a command of two statements the timer is armed again for the second one
--   with the limit the first one set. `exception when others` does not catch a cancelled statement, so a run that
--   hits the limit fails as a whole.
--
-- WHEN: 04:33, 10:33, 16:33 and 22:33 UTC = 00:33, 06:33, 12:33 and 18:33 Cairo in winter, an hour later in summer;
--   declared in JOB_SCHEDULES at the earlier reading. Four times a day as before, 16 minutes after the snapshot, on a
--   minute no other pg_cron job holds.
--
-- A FAILED RUN STAYS VISIBLE: the wrapper does not catch. pg_cron runs the command in one transaction, so a caught
--   failure would read `succeeded`; uncaught, it is `failed` with its message in cron.job_run_details, and the register
--   calls the job stranded two hours after the run it missed.
--
-- NOTHING HERE BUILDS AN INDEX OR CHANGES A BUSINESS ROW. The capture's body is 20261215025035's plus the time budget.
--
-- BETWEEN THIS FILE AND THE DEPLOY: the route still calls the capture until the code ships. It is refused (42501), which
--   the route logs as index_advice_failed; the slow-query snapshot beside it is kept.
--
-- ROLLBACK: select cron.unschedule('phoenix-index-advice'); drop function public.phx_capture_index_advice_run(); then
--   re-run the capture function from 20261215025035. Do NOT grant it back to service_role: that is the fault.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

-- ── 1. THE CAPTURE, WITH A TIME BUDGET ──────────────────────────────────────────────────────────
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
  started timestamptz := clock_timestamp();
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
    -- A query costs 4 to 8 seconds whatever it reads (see the header), so a long list could pass the job's
    -- limit, and a run stopped by the limit keeps nothing. Stop in time and keep the slowest reads' answers.
    if clock_timestamp() - started > interval '60 seconds' then
      raise warning 'phx_capture_index_advice: stopped after % read(s), its 60 second budget is spent', n;
      exit;
    end if;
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
  'Asks index_advisor about the app''s slowest plain reads in pg_stat_statements and records the answer in pg_index_advice, with suggestions an existing index already covers moved to the covered column. Builds nothing. Stops asking after 60 seconds. Run ONLY by pg_cron job phoenix-index-advice: index_advisor runs DEALLOCATE ALL, which breaks any pooled connection it runs on, so service_role must never hold EXECUTE.';

-- 🔴 service_role is in this list on purpose. With it, PostgREST can run the capture again and break its own connection.
revoke execute on function public.phx_capture_index_advice(integer) from public, anon, authenticated, service_role;

-- ── 2. THE CAPTURE, REPORTING ───────────────────────────────────────────────────────────────────
create or replace function public.phx_capture_index_advice_run()
 returns integer
 language plpgsql volatile security definer set search_path to 'public'
as $function$
declare
  v_started timestamptz := clock_timestamp();
  v_asked integer;
  v_unplanned integer;
begin
  -- Uncaught on purpose: see the header. A raise here fails the run, and no success is recorded.
  v_asked := public.phx_capture_index_advice(15);

  -- One run writes its rows in one transaction, so they all carry this transaction's now().
  select count(*) into v_unplanned
    from public.pg_index_advice
   where captured_at = now() and errors <> '{}';

  perform public.phx_record_job_heartbeat(
    'phoenix-index-advice',
    'success',
    format(
      'asked about %s slow read(s) in %s s; the advisor could not plan %s of them',
      v_asked,
      round(extract(epoch from clock_timestamp() - v_started)::numeric, 1),
      v_unplanned
    )
  );

  return v_asked;
end
$function$;

comment on function public.phx_capture_index_advice_run() is
  'pg_cron job phoenix-index-advice: runs phx_capture_index_advice and records success in job_heartbeats. Never granted to service_role, for the reason on that function.';

-- A new function here is executable by service_role by default (20261113194017), so it is named too.
revoke execute on function public.phx_capture_index_advice_run() from public, anon, authenticated, service_role;

-- ── 3. THE SCHEDULE ─────────────────────────────────────────────────────────────────────────────
do $do$
declare
  v_named integer;
  v_command text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise warning 'pg_cron is not installed here - phoenix-index-advice was NOT scheduled';
    return;
  end if;

  perform cron.schedule(
    'phoenix-index-advice',
    '33 4,10,16,22 * * *',
    'set statement_timeout = ''90s''; select public.phx_capture_index_advice_run();'
  );

  select count(*), max(command) into v_named, v_command
    from cron.job where jobname = 'phoenix-index-advice';
  if v_named <> 1 then
    raise exception 'expected exactly one cron job named phoenix-index-advice, found %', v_named;
  end if;
  if v_command <> 'set statement_timeout = ''90s''; select public.phx_capture_index_advice_run();' then
    raise exception 'phoenix-index-advice runs %, not the limited reporting wrapper', v_command;
  end if;

  raise notice 'phoenix-index-advice scheduled at 04:33, 10:33, 16:33 and 22:33 UTC';
end
$do$;

commit;
