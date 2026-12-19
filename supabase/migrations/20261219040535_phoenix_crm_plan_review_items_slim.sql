-- phoenix_crm_plan_review_items_slim
--
-- WHAT THIS CHANGES: adds phoenix_crm_plan_review_items_slim(uuid[]). It answers the same items as
-- phoenix_crm_plan_review_items_json (20261130133020), but each item is a short array in a fixed order
-- instead of an object with named keys, without the item's own id (which no review reads), and unsorted
-- (both review lists count the items and test each day's spread, and neither depends on the order):
--   [plan_id, plan_date, customer_id, list_type, receives, customer status, place lat, place lon, place status]
-- A customer or a place that is not there comes back as nulls. Every one of those four columns is NOT NULL,
-- so the app reads a null status as "no customer" or "no place", exactly as the object form's null.
-- It is read-only and callable by service_role only. The json function stays in the database as the
-- app's fallback, so nothing is dropped.
-- WHY: owner, 19 Dec 2026: "Build it" (the slimmer Team tab plan-review read). Measured on production
-- that day for one 125-plan call of a wide viewer's month (8,248 items): the database work went from
-- 165–183 ms to 87–93 ms, and the answer from 2,654 KB to 1,234 KB. Production's server had waited
-- about 1.2 s (typical) and 1.8 s (slowest tenth) for each such call over the previous 24 hours.
-- ROLLBACK: drop function if exists public.phoenix_crm_plan_review_items_slim(uuid[]);
--   The app falls back to phoenix_crm_plan_review_items_json on PGRST202, so the drop is safe at any time.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;
set local lock_timeout = '5s';

create or replace function public.phoenix_crm_plan_review_items_slim(p_plan_ids uuid[])
returns json
language sql
stable
security definer
set search_path to 'public'
as $$
  select coalesce(
    json_agg(
      json_build_array(i.plan_id, i.plan_date, i.customer_id, i.list_type, i.receives, c.status, p.lat, p.lon, p.status)
    ),
    '[]'::json
  )
  from public.phoenix_crm_plan_items i
  left join public.phoenix_crm_customers c on c.id = i.customer_id
  left join public.phoenix_crm_places p on p.id = i.place_id
  where i.plan_id = any(p_plan_ids);
$$;

revoke execute on function public.phoenix_crm_plan_review_items_slim(uuid[]) from public, anon, authenticated;
grant execute on function public.phoenix_crm_plan_review_items_slim(uuid[]) to service_role;

notify pgrst, 'reload schema';

commit;
