-- EGD Branch sales rows keep the brick of the pharmacy they name.
--
-- WHAT WAS WRONG. An EGD Branch (EG-BR) row names two places: the EGD branch that shipped (the customer
--   code) and the pharmacy the goods belong to. The import places the row by the PHARMACY, so one branch's
--   rows carry several bricks. The nightly territory re-stamp (phx_sync_sos_run) and the mapping
--   correction assume one brick per customer code, so until a line was published they moved every row of a
--   branch onto the single brick last saved for that branch. September 2026 CNS was published that way.
-- THE FIX. One rule, sos_row_keeps_its_own_brick, asked by the re-stamp, the mapping correction, its preview
--   and the brick move: an EG-BR row that already has a brick keeps it, unless the branch's mapping is an
--   owner ruling (confidence 100), which the import obeys first too (resolveBrick). A row with no brick is
--   still filled from the branch. Every other distributor behaves exactly as before.
-- NOT CHANGED. No sales row is touched by this file, and a published month stays as published. A brick
--   moved to another area is still followed: sos_relocate_brick gives it a new id and sos_move_brick_sales
--   now carries EG-BR's rows with it.
--
-- ROLLBACK. Re-run phx_sync_sos_run from 20261223233556, sos_reconcile_import_rows_from_customer_map from
--   20261026021700, sos_count_reconcilable_import_rows from 20260918143100 and sos_move_brick_sales from
--   20260918150100, then
--   drop function public.sos_row_keeps_its_own_brick(text, text, numeric);

-- It runs on every mapped row of the month. Measured on production, November 2026: 0.6 s for the whole search (45,635 rows).
create or replace function public.sos_row_keeps_its_own_brick(p_distributor text, p_row_brick text, p_map_confidence numeric)
returns boolean
language sql
immutable
set search_path to 'public'
as $function$
  select coalesce(upper(btrim(p_distributor)) = 'EG-BR', false)
     and coalesce(btrim(p_row_brick), '') <> ''
     and coalesce(p_map_confidence, 0) < 100
$function$;

revoke execute on function public.sos_row_keeps_its_own_brick(text, text, numeric) from public, anon, authenticated;
grant  execute on function public.sos_row_keeps_its_own_brick(text, text, numeric) to service_role;

comment on function public.sos_row_keeps_its_own_brick(text, text, numeric) is
  'True for an EGD Branch sales row placed by the pharmacy it names: the branch''s own mapping must not '
  're-stamp it, unless that mapping is an owner ruling (confidence 100).';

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
    and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, m.confidence)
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
      m.confidence,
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
      and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, t.confidence)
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

create or replace function public.sos_reconcile_import_rows_from_customer_map(p_distributor text, p_customer text)
returns table(updated_rows integer, affected_batch_ids uuid[])
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_rows integer := 0;
  v_batches uuid[] := '{}'::uuid[];
  v_files uuid[] := '{}'::uuid[];
  v_frozen uuid[] := '{}'::uuid[];
  v_brick text;
  v_area text;
  v_region text;
  v_area_name text;
  v_region_name text;
  v_confidence numeric;
begin
  select m.brick_id, b.area_code, b.region_code, a.area_name, g.region_name
    into v_brick, v_area, v_region, v_area_name, v_region_name
  from public.source_of_sales_customer_map m
  join public.source_of_sales_bricks b on b.brick_id = m.brick_id
  left join public.source_of_sales_areas a on a.area_code = b.area_code
  left join public.source_of_sales_regions g on g.region_code = b.region_code
  where m.distributor_code = p_distributor
    and m.customer_code = p_customer
    and m.active
    and m.brick_id is not null
  limit 1;

  if v_brick is null then
    return query select 0, '{}'::uuid[];
    return;
  end if;

  select m.confidence into v_confidence
  from public.source_of_sales_customer_map m
  where m.distributor_code = p_distributor
    and m.customer_code = p_customer
    and m.active
    and m.brick_id is not null
  limit 1;

  -- Files this correction would touch that hold a locked row. They stay whole (see 20260918143000).
  -- Collected first, then judged once per file (see 20260918143100).
  select coalesce(array_agg(distinct r.batch_id), '{}'::uuid[])
    into v_files
  from public.source_of_sales_import_rows r
  where r.distributor_code = p_distributor
    and r.client_code = p_customer
    and (   r.brick_id    is distinct from v_brick
         or r.area_code   is distinct from v_area
         or r.region_code is distinct from v_region )
    and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, v_confidence);

  select coalesce(array_agg(f.batch_id), '{}'::uuid[])
    into v_frozen
  from unnest(v_files) as f(batch_id)
  where public.sos_import_batch_touches_locked_closing(f.batch_id);

  with updated as (
    update public.source_of_sales_import_rows r
    set brick_id = v_brick,
        area_code = v_area,
        area_name = coalesce(v_area_name, r.area_name),
        region_code = v_region,
        region_name = coalesce(v_region_name, r.region_name)
    -- The same row as the statement found it, so the brick each row LEFT can be returned.
    from public.source_of_sales_import_rows pre
    where pre.id = r.id
      and r.distributor_code = p_distributor
      and r.client_code = p_customer
      and (   r.brick_id    is distinct from v_brick
           or r.area_code   is distinct from v_area
           or r.region_code is distinct from v_region )
      and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, v_confidence)
      -- A file that touches a locked month is never changed, so its totals never need a rebuild.
      and not (r.batch_id = any (v_frozen))
    returning r.batch_id, pre.brick_id as left_brick_id
  ),
  per_file as (
    select u.batch_id, count(*)::integer as moved_rows
    from updated u
    group by u.batch_id
  ),
  -- The brick most of a file's moved rows left, when the brick master holds it (the queue's key
  -- references the master; an empty or unknown brick cannot key a row).
  left_brick as (
    select distinct on (u.batch_id) u.batch_id, u.left_brick_id
    from updated u
    join public.source_of_sales_bricks b on b.brick_id = u.left_brick_id
    group by u.batch_id, u.left_brick_id
    order by u.batch_id, count(*) desc, u.left_brick_id
  ),
  -- A file already waiting for a rebuild keeps its row: re-stamped below, never queued twice.
  waiting as (
    select distinct on (q.batch_id) q.batch_id, q.old_brick_id
    from public.source_of_sales_brick_move_files q
    join per_file pf on pf.batch_id = q.batch_id
    where q.refreshed_at is null
    order by q.batch_id, q.moved_at desc, q.old_brick_id
  ),
  -- One key per file: the waiting row's, else the brick the rows left, else the brick they joined.
  keyed as (
    select coalesce(w.old_brick_id, lb.left_brick_id, v_brick) as old_brick_id, pf.batch_id, pf.moved_rows
    from per_file pf
    left join waiting w on w.batch_id = pf.batch_id
    left join left_brick lb on lb.batch_id = pf.batch_id
  ),
  -- Runs to completion with the update above, as one statement: a moved row's file is always queued.
  queued as (
    insert into public.source_of_sales_brick_move_files as f (old_brick_id, batch_id, moved_rows)
    select k.old_brick_id, k.batch_id, k.moved_rows
    from keyed k
    on conflict (old_brick_id, batch_id) do update
      set moved_rows   = f.moved_rows + excluded.moved_rows,
          moved_at     = now(),
          refreshed_at = null
    returning f.batch_id
  )
  select coalesce((select sum(pf.moved_rows) from per_file pf), 0)::integer,
         coalesce((select array_agg(q.batch_id order by q.batch_id) from queued q), '{}'::uuid[])
    into v_rows, v_batches;

  return query select v_rows, v_batches;
end;
$function$;

create or replace function public.sos_count_reconcilable_import_rows(p_distributor text, p_customer text)
returns table(affected_rows integer, affected_batch_ids uuid[], current_bricks jsonb, target_brick_id text)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_target_brick text;
  v_confidence numeric;
  v_rows integer;
  v_batches uuid[];
  v_current jsonb;
  v_files uuid[] := '{}'::uuid[];
  v_frozen uuid[] := '{}'::uuid[];
begin
  select m.brick_id into v_target_brick
  from public.source_of_sales_customer_map m
  where upper(btrim(m.distributor_code)) = upper(btrim(p_distributor))
    and m.customer_code = p_customer
    and m.active
    and m.brick_id is not null
  limit 1;

  if v_target_brick is null then
    return query select 0, '{}'::uuid[], '{}'::jsonb, null::text;
    return;
  end if;

  select m.confidence into v_confidence
  from public.source_of_sales_customer_map m
  where upper(btrim(m.distributor_code)) = upper(btrim(p_distributor))
    and m.customer_code = p_customer
    and m.active
    and m.brick_id is not null
  limit 1;

  -- Files that touch a locked month are left out of the preview because the correction leaves them out.
  -- Collected first, then judged once per file (see the header).
  select coalesce(array_agg(distinct r.batch_id), '{}'::uuid[])
    into v_files
  from public.source_of_sales_import_rows r
  where upper(btrim(r.distributor_code)) = upper(btrim(p_distributor))
    and r.client_code = p_customer
    and r.brick_id is distinct from v_target_brick
    and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, v_confidence);

  select coalesce(array_agg(f.batch_id), '{}'::uuid[])
    into v_frozen
  from unnest(v_files) as f(batch_id)
  where public.sos_import_batch_touches_locked_closing(f.batch_id);

  select count(*), coalesce(array_agg(distinct r.batch_id), '{}'::uuid[])
    into v_rows, v_batches
  from public.source_of_sales_import_rows r
  where upper(btrim(r.distributor_code)) = upper(btrim(p_distributor))
    and r.client_code = p_customer
    and r.brick_id is distinct from v_target_brick
    and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, v_confidence)
    and not (r.batch_id = any (v_frozen));

  select coalesce(jsonb_object_agg(brick_id, cnt), '{}'::jsonb) into v_current
  from (
    select coalesce(nullif(r.brick_id, ''), '(none)') as brick_id, count(*) as cnt
    from public.source_of_sales_import_rows r
    where upper(btrim(r.distributor_code)) = upper(btrim(p_distributor))
      and r.client_code = p_customer
      and r.brick_id is distinct from v_target_brick
      and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, v_confidence)
      and not (r.batch_id = any (v_frozen))
    group by 1
  ) g;

  return query select v_rows, v_batches, v_current, v_target_brick;
end;
$function$;

create or replace function public.sos_move_brick_sales(p_old_brick text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $function$
declare
  v_old         public.source_of_sales_bricks;
  v_new         public.source_of_sales_bricks;
  v_hops        integer := 0;
  v_area_name   text;
  v_region_name text;
  v_batches     uuid[];
  v_frozen      uuid[];
  v_moved       integer := 0;
  v_files       integer := 0;
  v_published   integer := 0;
  v_waiting     integer := 0;
  v_pending     integer := 0;
begin
  select * into v_old from public.source_of_sales_bricks b where b.brick_id = btrim(p_old_brick);
  if not found then
    raise exception 'That brick is no longer in the brick master.';
  end if;
  if v_old.superseded_by_brick_id is null then
    raise exception '% has not been moved, so it has no sales to carry.', v_old.brick_name;
  end if;

  -- A brick moved twice carries its sales to where it is today, not to the stop in between.
  select * into v_new from public.source_of_sales_bricks b where b.brick_id = v_old.superseded_by_brick_id;
  while found and v_new.superseded_by_brick_id is not null loop
    v_hops := v_hops + 1;
    if v_hops > 50 then
      raise exception 'The move history of % does not end. Nothing was moved.', v_old.brick_name;
    end if;
    select * into v_new from public.source_of_sales_bricks b where b.brick_id = v_new.superseded_by_brick_id;
  end loop;
  if v_new.brick_id is null then
    raise exception 'The brick % moved to is no longer in the brick master. Nothing was moved.', v_old.brick_name;
  end if;
  if v_new.active is false then
    raise exception '% is switched off, so the sales of % cannot move onto it.', v_new.brick_name, v_old.brick_name;
  end if;

  select a.area_name into v_area_name from public.source_of_sales_areas a where a.area_code = v_new.area_code;
  select g.region_name into v_region_name from public.source_of_sales_regions g where g.region_code = v_new.region_code;

  -- A file touching a locked month is left whole: its published rows cannot change, and its totals
  -- could never be rebuilt if any other row in it moved (the rule of 20260918143000).
  -- The files are collected first and each is judged once (see the header).
  select coalesce(array_agg(distinct r.batch_id), '{}'::uuid[]) into v_batches
  from public.source_of_sales_import_rows r
  where r.brick_id = v_old.brick_id;

  select coalesce(array_agg(f.batch_id), '{}'::uuid[]) into v_frozen
  from unnest(v_batches) as f(batch_id)
  where public.sos_import_batch_touches_locked_closing(f.batch_id);

  -- A row follows the brick unless its pharmacy's live mapping points somewhere else: still on the
  -- old brick (held on the Mapping guard, or kept there by the owner's rejection) or on another
  -- brick altogether (which the history correction answers for, not a move).
  with moved as (
    update public.source_of_sales_import_rows r
    set brick_id    = v_new.brick_id,
        block_code  = case when nullif(btrim(r.block_code), '') is null then r.block_code else v_new.block_code end,
        area_code   = v_new.area_code,
        area_name   = coalesce(v_area_name, r.area_name),
        region_code = v_new.region_code,
        region_name = coalesce(v_region_name, r.region_name)
    where r.brick_id = v_old.brick_id
      and r.batch_id <> all (v_frozen)
      and not exists (
        select 1
        from public.source_of_sales_customer_map m
        where m.active
          and m.distributor_code = r.distributor_code
          and m.customer_code = r.client_code
          and m.brick_id is distinct from v_new.brick_id
          -- The branch's own mapping says nothing about a row placed by its pharmacy.
          and not public.sos_row_keeps_its_own_brick(r.distributor_code, r.brick_id, m.confidence)
      )
    returning r.batch_id
  ),
  per_file as (
    select mv.batch_id, count(*)::integer as n
    from moved mv
    group by mv.batch_id
  ),
  saved as (
    insert into public.source_of_sales_brick_move_files as f (old_brick_id, batch_id, moved_rows)
    select v_old.brick_id, pf.batch_id, pf.n
    from per_file pf
    on conflict (old_brick_id, batch_id) do update
      set moved_rows   = f.moved_rows + excluded.moved_rows,
          moved_at     = now(),
          refreshed_at = null
    returning 1
  )
  select coalesce((select sum(pf.n) from per_file pf), 0)::integer,
         (select count(*) from saved)::integer
    into v_moved, v_files;

  select count(*)::integer into v_published
  from public.source_of_sales_import_rows r
  where r.brick_id = v_old.brick_id
    and r.batch_id = any (v_frozen);

  select count(*)::integer into v_waiting
  from public.source_of_sales_import_rows r
  join (
    select distinct h.before_json->>'distributor_code' as distributor_code,
                    h.before_json->>'customer_code'    as customer_code
    from public.sos_map_change_holds h
    where h.status = 'pending'
      and h.table_name = 'source_of_sales_customer_map'
      and h.before_json->>'brick_id' = v_old.brick_id
  ) w on w.distributor_code = r.distributor_code and w.customer_code = r.client_code
  where r.brick_id = v_old.brick_id
    and r.batch_id <> all (v_frozen);

  select count(*)::integer into v_pending
  from public.source_of_sales_brick_move_files f
  where f.old_brick_id = v_old.brick_id
    and f.refreshed_at is null;

  return jsonb_build_object(
    'toBrickId',     v_new.brick_id,
    'movedRows',     v_moved,
    'movedFiles',    v_files,
    'publishedRows', v_published,
    'waitingRows',   v_waiting,
    'pendingFiles',  v_pending
  );
end;
$function$;

revoke execute on function public.phx_sync_sos_run(text[]) from public, anon, authenticated;
grant  execute on function public.phx_sync_sos_run(text[]) to service_role;
revoke execute on function public.sos_reconcile_import_rows_from_customer_map(text, text) from public, anon, authenticated;
grant  execute on function public.sos_reconcile_import_rows_from_customer_map(text, text) to service_role;
revoke execute on function public.sos_count_reconcilable_import_rows(text, text) from public, anon, authenticated;
grant  execute on function public.sos_count_reconcilable_import_rows(text, text) to service_role;
revoke execute on function public.sos_move_brick_sales(text) from public, anon, authenticated;
grant  execute on function public.sos_move_brick_sales(text) to service_role;
