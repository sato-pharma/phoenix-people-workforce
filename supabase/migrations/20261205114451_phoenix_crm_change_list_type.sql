-- Phoenix CRM — the Super Admin moves a customer between the AM and PM lists (owner, 5 Dec 2026: "make this
-- account … pm polyclinic instead of am, make an option for the admin to change from am to pm or vice versa").
--
-- Until today nothing in the app changed phoenix_crm_customers.list_type after the customer was created, so a
-- mis-filed account was moved by hand in SQL. The value is COPIED, not joined, so one UPDATE is never enough:
-- the list entry, every plan item, every visit and every list request carry their own copy, and different
-- screens read different copies (day pages read the visit's, the monthly plan the plan item's, the list board
-- the customer's). This function moves all four under the seat's lock and writes one `list_type_changed`
-- event (from, to, the type, and how many rows of each kind were moved).
--
-- A pharmacy is never moved: it has its own list, and the AM · PM · Pharmacies golden rule counts it apart.
-- The customer's TYPE may be set in the same call (an AM hospital becomes a PM polyclinic); the
-- phoenix_crm_customers_kind_apart trigger keeps the type and the speciality apart as on every other door.
--
-- The PM and AM daily caps are NOT a refusal here: the Super Admin is reclassifying one account on purpose.
-- The plan days from today (Cairo) on that end up over the new list's cap are returned in `over_cap_days`
-- so the screen can say so.

begin;
set local lock_timeout = '5s';

create or replace function public.phoenix_crm_change_list_type(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_customer_id uuid := nullif(p ->> 'customer_id', '')::uuid;
  v_to text := upper(nullif(trim(coalesce(p ->> 'list_type', '')), ''));
  -- Present means "set it"; absent leaves the type as it is.
  v_sets_type boolean := (p -> 'customer_type') is not null;
  v_type text := nullif(regexp_replace(trim(coalesce(p ->> 'customer_type', '')), '\s+', ' ', 'g'), '');
  v_customer public.phoenix_crm_customers%rowtype;
  v_from text;
  v_type_before text;
  v_plan_items integer := 0;
  v_visits integer := 0;
  v_requests integer := 0;
  v_cap integer;
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_over jsonb;
begin
  if v_actor is null or v_customer_id is null or v_to not in ('AM', 'PM') then
    raise exception 'phoenix_crm:bad_input';
  end if;

  select c.* into v_customer from public.phoenix_crm_customers c where c.id = v_customer_id;
  if not found or v_customer.seat_id is null then
    raise exception 'phoenix_crm:customer_not_found';
  end if;

  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_customer.seat_id));

  select c.* into v_customer from public.phoenix_crm_customers c where c.id = v_customer_id for update;
  if v_customer.status = 'dropped' then
    raise exception 'phoenix_crm:customer_dropped';
  end if;
  if v_customer.list_type = 'Pharmacy' then
    raise exception 'phoenix_crm:pharmacy_list_type';
  end if;

  v_from := v_customer.list_type;
  v_type_before := v_customer.customer_type;

  if v_from = v_to and (not v_sets_type or v_type is not distinct from v_type_before) then
    return jsonb_build_object(
      'customer_id', v_customer.id, 'customer_name', v_customer.name, 'list_type', v_from,
      'customer_type', v_type_before, 'changed', false,
      'plan_items', 0, 'visits', 0, 'requests', 0, 'over_cap_days', '[]'::jsonb
    );
  end if;

  update public.phoenix_crm_customers c
  set list_type = v_to,
      customer_type = case when v_sets_type then v_type else c.customer_type end,
      updated_at = now()
  where c.id = v_customer.id
  returning c.* into v_customer;

  if v_from <> v_to then
    update public.phoenix_crm_plan_items pi set list_type = v_to
    where pi.customer_id = v_customer.id and pi.list_type = v_from;
    get diagnostics v_plan_items = row_count;

    update public.phoenix_crm_visits v set list_type = v_to
    where v.customer_id = v_customer.id and v.list_type = v_from;
    get diagnostics v_visits = row_count;

    update public.phoenix_crm_list_requests r set list_type = v_to
    where r.customer_id = v_customer.id and r.list_type = v_from;
    get diagnostics v_requests = row_count;
  end if;

  select case when v_to = 'PM' then s.pm_daily_cap else s.am_daily_cap end into v_cap
  from public.phoenix_crm_settings s order by s.id limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('plan_date', d.plan_date, 'count', d.n) order by d.plan_date), '[]'::jsonb)
  into v_over
  from (
    select pi.plan_date, count(*)::integer as n
    from public.phoenix_crm_plan_items pi
    where pi.list_type = v_to
      and pi.plan_date >= v_today
      and (pi.plan_id, pi.plan_date) in (
        select own.plan_id, own.plan_date from public.phoenix_crm_plan_items own
        where own.customer_id = v_customer.id and own.plan_date >= v_today
      )
    group by pi.plan_date
  ) d
  where v_cap is not null and d.n > v_cap;

  insert into public.phoenix_crm_list_events (seat_id, customer_id, event_type, actor_hr_id, details, is_test)
  values (
    v_customer.seat_id, v_customer.id, 'list_type_changed', v_actor,
    jsonb_build_object(
      'from', jsonb_build_object('list_type', v_from, 'customer_type', v_type_before),
      'to', jsonb_build_object('list_type', v_customer.list_type, 'customer_type', v_customer.customer_type),
      'plan_items', v_plan_items, 'visits', v_visits, 'requests', v_requests,
      'reason', nullif(trim(coalesce(p ->> 'reason', '')), '')
    ),
    v_customer.is_test
  );

  return jsonb_build_object(
    'customer_id', v_customer.id,
    'customer_name', v_customer.name,
    'list_type', v_customer.list_type,
    'customer_type', v_customer.customer_type,
    'changed', true,
    'plan_items', v_plan_items,
    'visits', v_visits,
    'requests', v_requests,
    'over_cap_days', v_over
  );
end;
$$;

revoke execute on function public.phoenix_crm_change_list_type(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_change_list_type(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
