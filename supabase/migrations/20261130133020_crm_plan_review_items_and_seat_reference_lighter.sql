-- crm_plan_review_items_and_seat_reference_lighter
--
-- WHAT THIS CHANGES: adds phoenix_crm_plan_review_items_json(uuid[]) — the body of
-- phoenix_crm_plan_review_items (20261123204236) built as json instead of jsonb, returning json. Same
-- objects, same keys, same order: compared on production 30 Nov 2026 over the newest 300 plans, 19,913
-- items, (json)::jsonb = the jsonb answer exactly. Read-only, service_role only. A new name rather than a
-- changed return type, so nothing is dropped: the jsonb function stays (the app stops calling it).
-- WHY: on 30 Nov 2026 13:19–13:26 Cairo it was the heaviest database read — 533 ms a call, 21% of all SQL
-- time — while the 2-core database had reached 98% busy at 13:06. Measured on production for 125 plans:
-- 490 → 184 ms. Building jsonb and its binary form was the cost; PostgREST returns either as the same array.
-- NOTE: as applied on 30 Nov 2026 this migration also rewrote phoenix_crm_seat_reference (two-column joins,
-- narrowed rep spells). That rewrite broke the one-key join 20261024003000 pinned, so
-- 20261130133714_crm_seat_reference_back_to_its_one_key.sql put the function back word for word minutes
-- later, and the rewrite is left out of this file. The ledger row under this name holds the longer text.
-- ROLLBACK: drop function if exists public.phoenix_crm_plan_review_items_json(uuid[]);
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;
set local lock_timeout = '5s';

create or replace function public.phoenix_crm_plan_review_items_json(p_plan_ids uuid[])
returns json
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    json_agg(
      json_build_object(
        'id', i.id,
        'plan_id', i.plan_id,
        'plan_date', i.plan_date,
        'customer_id', i.customer_id,
        'list_type', i.list_type,
        'receives', i.receives,
        'customer', case when c.id is null then null else json_build_object('status', c.status) end,
        'place', case when p.id is null then null else json_build_object('lat', p.lat, 'lon', p.lon, 'status', p.status) end
      )
      order by i.id
    ),
    '[]'::json
  )
  from public.phoenix_crm_plan_items i
  left join public.phoenix_crm_customers c on c.id = i.customer_id
  left join public.phoenix_crm_places p on p.id = i.place_id
  where i.plan_id = any(p_plan_ids);
$$;

revoke execute on function public.phoenix_crm_plan_review_items_json(uuid[]) from public, anon, authenticated;
grant execute on function public.phoenix_crm_plan_review_items_json(uuid[]) to service_role;

notify pgrst, 'reload schema';

commit;
