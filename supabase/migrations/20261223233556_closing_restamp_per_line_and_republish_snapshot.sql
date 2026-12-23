-- Two Monthly Closing repairs from the review of 23 December 2026.
--
-- 1. THE TERRITORY RE-STAMP STEPS AROUND A FILE THAT HOLDS A PUBLISHED LINE, NOT AROUND THE MONTH.
--    WHAT WAS WRONG. phx_sync_sos_run knew only periods, so its callers withheld a whole month from the
--    re-stamp as soon as ONE line of it was published. The owner's ruling of 2026-11-10 ("Unfreeze
--    Pedia + CNS only") is that a published closing freezes its own line, never the month: between the
--    first line's publication and the last one's, an open line went on showing old geography.
--    THE FIX. The function itself finds the sales files that hold a row of a line EVER published for
--    that month (withdrawn ones included: it was sent), or locked, and leaves each such file whole. A
--    file's totals are deleted and rebuilt together, so a file that mixes a published and an open line
--    cannot move in part (the rule of 20260918143000). Every other file of the month is re-stamped.
--    MEASURED on production, October and November 2026, with Anti Infective alone published: 13,105 of
--    19,586 and 13,759 of 21,562 CNS rows sit in files with no Anti Infective row, 569 of 2,175 and
--    571 of 2,123 Pedia rows.
--    The guard is inside the function on purpose: no caller can forget it, p_periods => null included.
--
-- 2. A WITHDRAWN MONTH PUBLISHED AGAIN TAKES A NEW SNAPSHOT.
--    WHAT WAS WRONG. Since 20260907140000 a withdrawal stamps the row instead of deleting it, and
--    trg_publication_take_snapshot is BEFORE INSERT only. So a month withdrawn, corrected and published
--    again kept the FIRST publication's snapshot, and phx_closing_publication_drift (which reads
--    the row's snapshot first) reported the correction itself as drift for good.
--    THE FIX. A second trigger, only for the step from withdrawn to published. A plain re-publish of a
--    live month never fires it, so the published baseline still cannot be restated by pressing the button
--    twice. The earlier figures stay in monthly_closing_locks, whose rows are never deleted.
--    No row is changed by this migration: on 23 December 2026 production holds 15 publications, none
--    withdrawn.
--
-- ROLLBACK. Re-run phx_sync_sos_run from 20260905003000, then
--   drop trigger trg_publication_retake_snapshot on public.monthly_closing_publications;
--   drop function public.phx_publication_retake_snapshot();

create or replace function public.phx_sync_sos_run(p_periods text[] default null)
returns table(restamped_rows integer, refreshed_batches integer)
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '300s'
as $function$
declare
  v_rows integer := 0;
  v_files uuid[] := '{}'::uuid[];
  v_frozen uuid[] := '{}'::uuid[];
  v_batches uuid[] := '{}'::uuid[];
  v_batch uuid;
  v_refreshed integer := 0;
begin
  -- The files this run would touch, collected first and judged once each.
  select coalesce(array_agg(distinct r.batch_id), '{}'::uuid[])
    into v_files
  from public.source_of_sales_import_rows r
  join public.source_of_sales_customer_map m
    on m.distributor_code = r.distributor_code
   and m.customer_code = r.client_code
   and m.active
   and m.brick_id is not null
  join public.source_of_sales_bricks b on b.brick_id = m.brick_id
  where (   r.brick_id    is distinct from b.brick_id
         or r.area_code   is distinct from b.area_code
         or r.region_code is distinct from b.region_code )
    and (p_periods is null or r.invoice_period = any (p_periods));

  -- 🔒 A file holding a row of a line EVER published for its month, or locked, is left whole.
  -- Judged on the row's own month AND the file's, as sos_import_batch_touches_locked_closing does.
  with frozen_line as materialized (
    select p.normalized_line, p.period
    from public.monthly_closing_publications p
    union
    select l.normalized_line, l.period
    from public.monthly_closing_locks l
    where l.unlocked_at is null
  )
  select coalesce(array_agg(f.batch_id), '{}'::uuid[])
    into v_frozen
  from unnest(v_files) as f(batch_id)
  where exists (
    select 1
    from public.source_of_sales_import_rows r
    join public.source_of_sales_import_batches b on b.id = r.batch_id
    join frozen_line fl
      on fl.normalized_line = lower(btrim(regexp_replace(coalesce(r.official_line, ''), '\s+', ' ', 'g')))
     and fl.period in (r.invoice_period, b.period)
    where r.batch_id = f.batch_id
  );

  with target as (
    select
      m.distributor_code,
      m.customer_code,
      m.brick_id,
      b.area_code,
      b.region_code,
      a.area_name,
      g.region_name
    from public.source_of_sales_customer_map m
    join public.source_of_sales_bricks b on b.brick_id = m.brick_id
    left join public.source_of_sales_areas a on a.area_code = b.area_code
    left join public.source_of_sales_regions g on g.region_code = b.region_code
    where m.active
      and m.brick_id is not null
  ),
  updated as (
    update public.source_of_sales_import_rows r
    set brick_id = t.brick_id,
        area_code = t.area_code,
        area_name = coalesce(t.area_name, r.area_name),
        region_code = t.region_code,
        region_name = coalesce(t.region_name, r.region_name)
    from target t
    where r.distributor_code = t.distributor_code
      and r.client_code = t.customer_code
      -- Any of the three CODES, not brick alone: a re-parented brick keeps its id and changes area.
      and (   r.brick_id    is distinct from t.brick_id
           or r.area_code   is distinct from t.area_code
           or r.region_code is distinct from t.region_code )
      and (p_periods is null or r.invoice_period = any (p_periods))
      and r.batch_id = any (v_files)
      and not (r.batch_id = any (v_frozen))
    returning r.batch_id
  )
  select count(*), coalesce(array_agg(distinct batch_id), '{}'::uuid[])
    into v_rows, v_batches
  from updated;

  if array_length(v_batches, 1) is not null then
    foreach v_batch in array v_batches loop
      perform public.phx_refresh_sos_fact_rollup(v_batch);
      perform public.phx_refresh_sos_customer_directory_rollup(v_batch);
      perform public.phx_refresh_marketing_roi_facts(v_batch);
      perform public.phx_refresh_sos_channel_rollup(v_batch);
      perform public.phx_refresh_sos_distributor_product_rollup(v_batch);
      perform public.phx_refresh_monthly_attribution(v_batch);
      -- The dashboard's own aggregate, from the rows this run just re-stamped (20260905003000).
      perform public.phx_refresh_sos_import_summaries(v_batch);
      v_refreshed := v_refreshed + 1;
    end loop;
  end if;

  return query select v_rows, v_refreshed;
end;
$function$;

revoke execute on function public.phx_sync_sos_run(text[]) from public, anon, authenticated;
grant  execute on function public.phx_sync_sos_run(text[]) to service_role;

comment on function public.phx_sync_sos_run(text[]) is
  'Re-stamps source_of_sales_import_rows from the customer map + brick master, then rebuilds the '
  'seven rollups of every file touched. The UPDATE fires when the brick OR the area code OR the region '
  'code differs. A file holding a row of a line ever published for its month, or locked, is left whole: '
  'a published closing freezes its own line, never the month (owner, 2026-11-10), and a file''s totals '
  'can only be rebuilt together.';

create or replace function public.phx_publication_retake_snapshot()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_snap jsonb;
begin
  -- A caller that brought its own baseline with this very update keeps it.
  if new.snapshot_taken_at is distinct from old.snapshot_taken_at then
    return new;
  end if;

  v_snap := public.phx_closing_publication_snapshot(new.line, new.period);

  new.snapshot_units      := (v_snap->>'units')::numeric;
  new.snapshot_cells      := (v_snap->>'cells')::integer;
  new.snapshot_breakdown  := v_snap->'breakdown';
  new.snapshot_taken_at   := now();

  return new;
end;
$function$;

revoke execute on function public.phx_publication_retake_snapshot() from public, anon, authenticated;
grant  execute on function public.phx_publication_retake_snapshot() to service_role;

drop trigger if exists trg_publication_retake_snapshot on public.monthly_closing_publications;
create trigger trg_publication_retake_snapshot
before update on public.monthly_closing_publications
for each row
when (old.unpublished_at is not null and new.unpublished_at is null)
execute function public.phx_publication_retake_snapshot();

comment on function public.phx_publication_retake_snapshot() is
  'BEFORE UPDATE on monthly_closing_publications, ONLY when a withdrawn row is published again: the new '
  'publication records its own figures, so a correction made while it was withdrawn is never reported as '
  'drift. A re-publish of a live row never reaches it. Added 2026-12-23.';
