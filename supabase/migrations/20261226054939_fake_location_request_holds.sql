-- fake_location_request_holds
--
-- WHAT THIS CHANGES:
--   1. A new table, public.fake_location_request_holds: a marketing request or a direct order that waits for the
--      administrator because a rep used a fake-location app on its customer. One open row a request. Service role only.
--      IT IS CREATED EMPTY, and nothing already in approval is held by applying this (measured on 26 Dec 2026: none of
--      the 26 marketing requests in approval names such a customer, and no direct order is in approval).
--   2. Functions: phx_request_crm_customers (who a request is about), phx_fake_location_facts (what is on record against
--      a customer), phx_hold_for_fake_location (holds one request when it is due), phx_sweep_fake_location_holds (asks
--      every request in approval), phx_fake_location_hold_reasons (why, for the administrator's screen) and
--      phx_decide_fake_location_hold (release or cancel, in one transaction with its audit row).
--   3. Triggers. A request that ENTERS approval is asked, and so is every request already there when a fake location is
--      refused, a visit is ruled out for one, or a marketing customer is linked to his CRM record. While a hold is open
--      the database refuses an approval, a rejection or a return, whoever sends it. A hold closes when its request
--      leaves approval by another door (a cancel, a pharmacy ruled false).
--   4. The direct_orders workflow gains one action, cancel_on_hold (pending_approval -> cancelled, Super Admin). No
--      new status.
--
-- WHY:
--   Owner, 26 December 2026: "if any marketing request or direct order have a customer which is used by fake app by rep
--   held this marketing request to admin he can release or cancel", "but of course show why held to admin".
--   🔴 The request's own status never moves: it stays pending_approval with its steps as they are, so a release puts it
--   back exactly where it was, every approval already given included. The direct-order status `held` is another lane (a
--   pharmacy nobody proved: it expires in 14 days, and leaving it deletes the approvals), and is not used here.
--   Rule: .claude/rules/fake-location-holds.md. Code: src/lib/approvals/fake-location-holds.ts.
--
-- ROLLBACK (release every open hold first, or drop the triggers; nothing else reads the table):
--   drop trigger if exists fake_location_hold_ask on public.marketing_requests;            -- and on direct_order_requests
--   drop trigger if exists fake_location_hold_guard on public.marketing_requests;          -- and on direct_order_requests,
--                                                      -- marketing_request_approval_steps, direct_order_approval_steps
--   drop trigger if exists fake_location_hold_end on public.marketing_requests;            -- and on direct_order_requests
--   drop trigger if exists fake_location_hold_sweep on public.phoenix_crm_refused_readings; -- and on
--                                                      -- phoenix_crm_visits_left_out, marketing_customers
--   Production has NO point-in-time recovery: 7 daily backups are the whole recovery story. This writes no request row.

begin;
set local lock_timeout = '5s';

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. The holds
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.fake_location_request_holds (
  id uuid primary key default gen_random_uuid(),
  marketing_request_id uuid references public.marketing_requests (id) on delete cascade,
  direct_order_request_id uuid references public.direct_order_requests (id) on delete cascade,
  -- The Phoenix CRM customers it was held for. A release answers for these and no others.
  customer_ids uuid[] not null default '{}',
  held_at timestamptz not null default now(),
  -- When the administrator was told. Null is "not told yet", and the next reader tells him.
  told_at timestamptz,
  outcome text,
  decided_at timestamptz,
  decided_by_hr_id text,
  decision_note text,
  constraint fake_location_request_holds_one_request check (num_nonnulls(marketing_request_id, direct_order_request_id) = 1),
  constraint fake_location_request_holds_outcome check (outcome is null or outcome in ('released', 'cancelled', 'ended')),
  constraint fake_location_request_holds_decided check ((outcome is null) = (decided_at is null)),
  constraint fake_location_request_holds_decider check (outcome is null or outcome = 'ended' or decided_by_hr_id is not null),
  constraint fake_location_request_holds_note check (decision_note is null or char_length(decision_note) <= 1000),
  constraint fake_location_request_holds_decided_by_fkey
    foreign key (decided_by_hr_id) references public.employees (hr_id) on update cascade on delete restrict
);
comment on table public.fake_location_request_holds is
  'A marketing request or direct order waiting for the administrator because a rep used a fake-location app on its customer (owner, 26 December 2026). The request itself stays pending_approval with its steps untouched. outcome null = open; released = back where it was; cancelled = the administrator closed the request; ended = the request left approval by another door. The reason is for the Super Admin alone.';
create unique index if not exists fake_location_request_holds_open_marketing
  on public.fake_location_request_holds (marketing_request_id) where outcome is null;
create unique index if not exists fake_location_request_holds_open_direct_order
  on public.fake_location_request_holds (direct_order_request_id) where outcome is null;
create index if not exists fake_location_request_holds_marketing_idx
  on public.fake_location_request_holds (marketing_request_id);
create index if not exists fake_location_request_holds_direct_order_idx
  on public.fake_location_request_holds (direct_order_request_id);
create index if not exists fake_location_request_holds_decided_by_idx
  on public.fake_location_request_holds (decided_by_hr_id);
alter table public.fake_location_request_holds enable row level security;
revoke all on table public.fake_location_request_holds from public, anon, authenticated;
grant select, insert, update, delete on table public.fake_location_request_holds to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Whose request is it
-- ─────────────────────────────────────────────────────────────────────────────
-- A marketing request is about its customer. A direct order is about the doctor its pharmacy was registered for, the
-- doctors a rep linked to that pharmacy, the ones validated at it, and the customer of the campaign it came from.
-- The same doctor stands on several lists, a row each: all of his rows are returned, so any rep's fake visit counts.
create or replace function public.phx_request_crm_customers(p_marketing_request_id uuid, p_direct_order_request_id uuid)
returns table (customer_id uuid, link text)
language sql
stable
set search_path = public
as $function$
  with named as (
    select mc.phoenix_crm_customer_id as id, 'customer'::text as link
      from marketing_requests r
      join marketing_customers mc on mc.id = r.customer_id
     where r.id = p_marketing_request_id
    union
    select mc.phoenix_crm_customer_id, 'campaign'
      from direct_order_requests o
      join marketing_requests r on r.id = o.marketing_request_id
      join marketing_customers mc on mc.id = r.customer_id
     where o.id = p_direct_order_request_id
    union
    select c.id, 'pharmacy_doctor'
      from direct_order_requests o
      join direct_order_pharmacies p on p.id = o.pharmacy_id
      join phoenix_crm_customers c on c.own_contact_crm_id = p.crm_contact_id or c.reference_contact_crm_id = p.crm_contact_id
     where o.id = p_direct_order_request_id and p.crm_contact_id is not null
    union
    select l.customer_id, 'linked_pharmacy'
      from direct_order_requests o
      join phoenix_crm_customer_pharmacy_links l on l.direct_order_pharmacy_id = o.pharmacy_id
     where o.id = p_direct_order_request_id and l.removed_at is null
    union
    select mc.phoenix_crm_customer_id, 'validated_at_pharmacy'
      from direct_order_requests o
      join marketing_pharmacy_direct_order_venues v on v.direct_order_pharmacy_id = o.pharmacy_id
      join marketing_customer_pharmacies cp on cp.pharmacy_id = v.marketing_pharmacy_id and cp.active
      join marketing_customers mc on mc.id = cp.customer_id
     where o.id = p_direct_order_request_id
  ),
  -- The number a doctor carries on every list he stands on.
  contacts as (
    select n.link, a.id, coalesce(a.reference_contact_crm_id, a.own_contact_crm_id) as contact
      from named n
      join phoenix_crm_customers a on a.id = n.id
  )
  select c.id, c.link from contacts c
  union
  select b.id, c.link from contacts c join phoenix_crm_customers b on b.reference_contact_crm_id = c.contact
  union
  select b.id, c.link from contacts c join phoenix_crm_customers b on b.own_contact_crm_id = c.contact and b.reference_contact_crm_id is null
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. What is on record against a customer
-- ─────────────────────────────────────────────────────────────────────────────
-- Two sources: the visits the owner ruled out because an app had written their location, and every try Phoenix has
-- refused since. A test account's rows are never evidence.
create or replace function public.phx_fake_location_facts(p_customer_ids uuid[])
returns table (customer_id uuid, rep_hr_id text, kind text, happened_on date, recorded_at timestamptz)
language sql
stable
set search_path = public
as $function$
  select v.customer_id, upper(btrim(coalesce(v.rep_hr_id, v.manager_hr_id, v.entered_by_hr_id))), 'visit'::text, v.visit_date, lo.added_at
    from phoenix_crm_visits_left_out lo
    join phoenix_crm_visits v on v.id = lo.visit_id
   where v.customer_id = any (p_customer_ids) and lo.reason like 'Fake location%' and not v.is_test
  union all
  select r.customer_id, upper(btrim(r.rep_hr_id)), 'try', coalesce(r.visit_date, (r.refused_at at time zone 'Africa/Cairo')::date), r.refused_at
    from phoenix_crm_refused_readings r
   where r.customer_id = any (p_customer_ids) and r.reason = 'fake_location' and not r.is_test
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Hold one request when it is due
-- ─────────────────────────────────────────────────────────────────────────────
-- Answers the open hold's id, or null when the request is free to go on. A release answers for the customers it was
-- given for and for what was on record that day: a later fake location, or another customer, holds the request again.
create or replace function public.phx_hold_for_fake_location(p_marketing_request_id uuid, p_direct_order_request_id uuid)
returns uuid
language plpgsql
set search_path = public
as $function$
declare
  v_hold      uuid;
  v_customers uuid[];
  v_against   uuid[];
begin
  if num_nonnulls(p_marketing_request_id, p_direct_order_request_id) <> 1 then
    raise exception 'fake_location_hold_one_request: name a marketing request or a direct order, never both';
  end if;

  select h.id into v_hold from fake_location_request_holds h
   where h.outcome is null
     and (h.marketing_request_id = p_marketing_request_id or h.direct_order_request_id = p_direct_order_request_id);
  if found then return v_hold; end if;

  -- Only a request in approval is held. A reversal undoes an order, so nothing holds it back.
  if p_marketing_request_id is not null then
    perform 1 from marketing_requests r where r.id = p_marketing_request_id and r.status = 'pending_approval';
  else
    perform 1 from direct_order_requests o
      where o.id = p_direct_order_request_id and o.status = 'pending_approval' and o.reversal_of_request_id is null;
  end if;
  if not found then return null; end if;

  select array_agg(distinct c.customer_id) into v_customers
    from phx_request_crm_customers(p_marketing_request_id, p_direct_order_request_id) c;
  if v_customers is null then return null; end if;

  select array_agg(distinct f.customer_id) into v_against
    from phx_fake_location_facts(v_customers) f
   where not exists (
     select 1 from fake_location_request_holds h
      where h.outcome = 'released'
        and (h.marketing_request_id = p_marketing_request_id or h.direct_order_request_id = p_direct_order_request_id)
        and f.customer_id = any (h.customer_ids)
        and f.recorded_at <= h.decided_at
   );
  if v_against is null then return null; end if;

  insert into fake_location_request_holds (marketing_request_id, direct_order_request_id, customer_ids)
  values (p_marketing_request_id, p_direct_order_request_id, v_against)
  on conflict do nothing
  returning id into v_hold;
  if v_hold is null then
    select h.id into v_hold from fake_location_request_holds h
     where h.outcome is null
       and (h.marketing_request_id = p_marketing_request_id or h.direct_order_request_id = p_direct_order_request_id);
  end if;
  return v_hold;
end;
$function$;

create or replace function public.phx_sweep_fake_location_holds()
returns integer
language plpgsql
set search_path = public
as $function$
declare
  v_request record;
  v_held    integer := 0;
begin
  for v_request in
    select r.id as marketing_id, null::uuid as order_id from marketing_requests r where r.status = 'pending_approval'
    union all
    select null::uuid, o.id from direct_order_requests o where o.status = 'pending_approval'
  loop
    if phx_hold_for_fake_location(v_request.marketing_id, v_request.order_id) is not null then
      v_held := v_held + 1;
    end if;
  end loop;
  return v_held;
end;
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Why, for the administrator's screen
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.phx_fake_location_hold_reasons(p_hold_ids uuid[])
returns table (
  hold_id uuid, customer_id uuid, customer_name text, list_type text, links text[], rep_hr_id text,
  fake_visits integer, refused_tries integer, first_on date, last_on date
)
language sql
stable
set search_path = public
as $function$
  select h.id, c.id, c.name, c.list_type, who.links, f.rep_hr_id,
         (count(*) filter (where f.kind = 'visit'))::integer, (count(*) filter (where f.kind = 'try'))::integer,
         min(f.happened_on), max(f.happened_on)
    from fake_location_request_holds h
    cross join lateral (
      select rc.customer_id, array_agg(distinct rc.link order by rc.link) as links
        from phx_request_crm_customers(h.marketing_request_id, h.direct_order_request_id) rc
       group by rc.customer_id
    ) who
    join lateral phx_fake_location_facts(array[who.customer_id]) f on true
    join phoenix_crm_customers c on c.id = who.customer_id
   where h.id = any (p_hold_ids)
   group by h.id, c.id, c.name, c.list_type, who.links, f.rep_hr_id
   order by h.id, max(f.happened_on) desc, c.name, f.rep_hr_id
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Release or cancel: the hold, the request and the audit row together, or none of them
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.phx_decide_fake_location_hold(
  p_hold_id     uuid,
  p_action      text,
  p_actor_hr_id text,
  p_note        text,
  p_audit       jsonb
) returns jsonb
language plpgsql
set search_path = public
as $function$
declare
  v_hold      public.fake_location_request_holds%rowtype;
  v_status    text;
  v_customers uuid[];
  v_now       timestamptz := now();
begin
  if p_action is null or p_action not in ('release', 'cancel') then
    raise exception 'fake_location_hold_action_invalid';
  end if;
  if nullif(btrim(p_actor_hr_id), '') is null then
    raise exception 'fake_location_hold_actor_required';
  end if;

  select * into v_hold from fake_location_request_holds where id = p_hold_id;
  if not found then raise exception 'fake_location_hold_not_found'; end if;

  -- The request first, the lock every decision on it takes first; then the hold, read again under it.
  if v_hold.marketing_request_id is not null then
    select r.status into v_status from marketing_requests r where r.id = v_hold.marketing_request_id for update;
  else
    select o.status into v_status from direct_order_requests o where o.id = v_hold.direct_order_request_id for update;
  end if;
  select * into v_hold from fake_location_request_holds where id = p_hold_id for update;
  if v_hold.outcome is not null then raise exception 'fake_location_hold_closed: %', v_hold.outcome; end if;
  if v_status is distinct from 'pending_approval' then raise exception 'fake_location_hold_not_in_approval: %', v_status; end if;

  select array_agg(distinct c.customer_id) into v_customers
    from phx_request_crm_customers(v_hold.marketing_request_id, v_hold.direct_order_request_id) c;

  update fake_location_request_holds
     set outcome          = case when p_action = 'release' then 'released' else 'cancelled' end,
         customer_ids     = coalesce(v_customers, customer_ids),
         told_at          = coalesce(told_at, v_now),
         decided_at       = v_now,
         decided_by_hr_id = p_actor_hr_id,
         decision_note    = nullif(btrim(p_note), '')
   where id = p_hold_id;

  if p_action = 'cancel' and v_hold.marketing_request_id is not null then
    -- The marketing module's own cancel: it closes the open steps and writes its own audit row.
    perform phx_cancel_marketing_request(v_hold.marketing_request_id, 'pending_approval', p_actor_hr_id, v_now, p_audit);
  else
    if p_action = 'cancel' then
      -- The steps stay as they are, like every cancelled order: who approved what stays readable.
      update direct_order_requests set status = 'cancelled', decided_at = v_now, updated_at = v_now
       where id = v_hold.direct_order_request_id;
    end if;
    insert into audit_logs (actor_login_id, entity_id, entity_type, new_values, old_values, summary)
    values (
      coalesce(nullif(p_audit ->> 'actor_login_id', ''), 'system'),
      coalesce(v_hold.marketing_request_id, v_hold.direct_order_request_id)::text,
      case when v_hold.marketing_request_id is not null then 'marketing_request' else 'direct_order_request' end,
      jsonb_build_object('status', case when p_action = 'release' then 'pending_approval' else 'cancelled' end, 'fakeLocationHold', p_action),
      jsonb_build_object('status', 'pending_approval', 'fakeLocationHold', 'open'),
      coalesce(p_audit ->> 'summary', 'Fake location hold: ' || p_action)
    );
  end if;

  if v_hold.direct_order_request_id is not null then
    -- The order's timeline is read by its requester: it says who, never why.
    insert into direct_order_events (request_id, actor_hr_id, event_type, message, metadata)
    values (
      v_hold.direct_order_request_id, p_actor_hr_id,
      case when p_action = 'release' then 'administrator_released' else 'cancelled' end,
      case when p_action = 'release' then 'Released by the administrator. Back in approval where it was.' else 'Cancelled by the administrator.' end,
      '{}'::jsonb
    );
  end if;

  return jsonb_build_object(
    'holdId', p_hold_id,
    'marketingRequestId', v_hold.marketing_request_id,
    'directOrderRequestId', v_hold.direct_order_request_id,
    'outcome', case when p_action = 'release' then 'released' else 'cancelled' end
  );
end;
$function$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. The triggers
-- ─────────────────────────────────────────────────────────────────────────────
-- Asked when a request enters approval. A failure here never stops somebody submitting: the app asks again before
-- every decision (heldForAdministrator), and there a failure is an error.
create or replace function public.phx_fake_location_hold_ask()
returns trigger
language plpgsql
set search_path = public
as $function$
begin
  if tg_table_name = 'marketing_requests' then
    perform phx_hold_for_fake_location(new.id, null);
  else
    perform phx_hold_for_fake_location(null, new.id);
  end if;
  return null;
exception when others then
  raise warning 'fake_location_hold_ask failed for % %: %', tg_table_name, new.id, sqlerrm;
  return null;
end;
$function$;

-- Asked when something new is on record. Never stops the refusal, the ruling or the link it follows.
create or replace function public.phx_fake_location_hold_sweep_after()
returns trigger
language plpgsql
set search_path = public
as $function$
begin
  perform phx_sweep_fake_location_holds();
  return null;
exception when others then
  raise warning 'fake_location_hold_sweep failed after %: %', tg_table_name, sqlerrm;
  return null;
end;
$function$;

-- 🔴 While a hold is open nobody approves, rejects or returns the request, whichever code sends the decision.
create or replace function public.phx_fake_location_hold_guard()
returns trigger
language plpgsql
set search_path = public
as $function$
declare
  v_request uuid := case when tg_table_name in ('marketing_requests', 'direct_order_requests') then new.id end;
begin
  if v_request is null then v_request := (to_jsonb(new) ->> 'request_id')::uuid; end if;
  if tg_table_name in ('marketing_requests', 'marketing_request_approval_steps') then
    perform 1 from fake_location_request_holds h where h.marketing_request_id = v_request and h.outcome is null;
  else
    perform 1 from fake_location_request_holds h where h.direct_order_request_id = v_request and h.outcome is null;
  end if;
  if found then
    raise exception 'request_on_hold_with_administrator: request % waits for the administrator', v_request using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

-- The request left approval by another door: its hold has nothing left to ask.
create or replace function public.phx_fake_location_hold_end()
returns trigger
language plpgsql
set search_path = public
as $function$
begin
  if tg_table_name = 'marketing_requests' then
    update fake_location_request_holds set outcome = 'ended', decided_at = now() where marketing_request_id = new.id and outcome is null;
  else
    update fake_location_request_holds set outcome = 'ended', decided_at = now() where direct_order_request_id = new.id and outcome is null;
  end if;
  return null;
end;
$function$;

drop trigger if exists fake_location_hold_ask on public.marketing_requests;
create trigger fake_location_hold_ask after insert or update of status, customer_id on public.marketing_requests
  for each row when (new.status = 'pending_approval') execute function public.phx_fake_location_hold_ask();
drop trigger if exists fake_location_hold_ask on public.direct_order_requests;
create trigger fake_location_hold_ask after insert or update of status, pharmacy_id on public.direct_order_requests
  for each row when (new.status = 'pending_approval') execute function public.phx_fake_location_hold_ask();

drop trigger if exists fake_location_hold_guard on public.marketing_requests;
create trigger fake_location_hold_guard before update of status on public.marketing_requests
  for each row when (old.status = 'pending_approval' and new.status in ('approved', 'active', 'returned'))
  execute function public.phx_fake_location_hold_guard();
drop trigger if exists fake_location_hold_guard on public.direct_order_requests;
create trigger fake_location_hold_guard before update of status on public.direct_order_requests
  for each row when (old.status = 'pending_approval' and new.status in ('approved', 'returned'))
  execute function public.phx_fake_location_hold_guard();
drop trigger if exists fake_location_hold_guard on public.marketing_request_approval_steps;
create trigger fake_location_hold_guard before update of status on public.marketing_request_approval_steps
  for each row when (old.status is distinct from new.status and new.status in ('approved', 'rejected', 'returned'))
  execute function public.phx_fake_location_hold_guard();
drop trigger if exists fake_location_hold_guard on public.direct_order_approval_steps;
create trigger fake_location_hold_guard before update of status on public.direct_order_approval_steps
  for each row when (old.status is distinct from new.status and new.status in ('approved', 'rejected'))
  execute function public.phx_fake_location_hold_guard();

drop trigger if exists fake_location_hold_end on public.marketing_requests;
create trigger fake_location_hold_end after update of status on public.marketing_requests
  for each row when (old.status = 'pending_approval' and new.status is distinct from 'pending_approval')
  execute function public.phx_fake_location_hold_end();
drop trigger if exists fake_location_hold_end on public.direct_order_requests;
create trigger fake_location_hold_end after update of status on public.direct_order_requests
  for each row when (old.status = 'pending_approval' and new.status is distinct from 'pending_approval')
  execute function public.phx_fake_location_hold_end();

drop trigger if exists fake_location_hold_sweep on public.phoenix_crm_refused_readings;
create trigger fake_location_hold_sweep after insert on public.phoenix_crm_refused_readings
  for each row when (new.reason = 'fake_location' and new.customer_id is not null and not new.is_test)
  execute function public.phx_fake_location_hold_sweep_after();
drop trigger if exists fake_location_hold_sweep on public.phoenix_crm_visits_left_out;
create trigger fake_location_hold_sweep after insert on public.phoenix_crm_visits_left_out
  for each statement execute function public.phx_fake_location_hold_sweep_after();
drop trigger if exists fake_location_hold_sweep on public.marketing_customers;
create trigger fake_location_hold_sweep after update of phoenix_crm_customer_id on public.marketing_customers
  for each row when (new.phoenix_crm_customer_id is not null and new.phoenix_crm_customer_id is distinct from old.phoenix_crm_customer_id)
  execute function public.phx_fake_location_hold_sweep_after();

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Service role only
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on function public.phx_request_crm_customers(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.phx_fake_location_facts(uuid[]) from public, anon, authenticated;
revoke execute on function public.phx_hold_for_fake_location(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.phx_sweep_fake_location_holds() from public, anon, authenticated;
revoke execute on function public.phx_fake_location_hold_reasons(uuid[]) from public, anon, authenticated;
revoke execute on function public.phx_decide_fake_location_hold(uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.phx_fake_location_hold_ask() from public, anon, authenticated;
revoke execute on function public.phx_fake_location_hold_sweep_after() from public, anon, authenticated;
revoke execute on function public.phx_fake_location_hold_guard() from public, anon, authenticated;
revoke execute on function public.phx_fake_location_hold_end() from public, anon, authenticated;
grant execute on function public.phx_request_crm_customers(uuid, uuid) to service_role;
grant execute on function public.phx_fake_location_facts(uuid[]) to service_role;
grant execute on function public.phx_hold_for_fake_location(uuid, uuid) to service_role;
grant execute on function public.phx_sweep_fake_location_holds() to service_role;
grant execute on function public.phx_fake_location_hold_reasons(uuid[]) to service_role;
grant execute on function public.phx_decide_fake_location_hold(uuid, text, text, text, jsonb) to service_role;
grant execute on function public.phx_fake_location_hold_ask() to service_role;
grant execute on function public.phx_fake_location_hold_sweep_after() to service_role;
grant execute on function public.phx_fake_location_hold_guard() to service_role;
grant execute on function public.phx_fake_location_hold_end() to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. The direct order's way out: pending_approval -> cancelled, the administrator alone, and only from a hold
-- ─────────────────────────────────────────────────────────────────────────────
update public.workflow_registry_modules
set actions = actions || jsonb_build_array(
      jsonb_build_object(
        'key', 'cancel_on_hold',
        'label', 'Cancelled by the administrator while on hold: a fake location was used on its customer',
        'from', jsonb_build_array('pending_approval'),
        'to', 'cancelled',
        'auditLog', 'Direct order cancelled by the administrator while on hold for a fake location',
        'requiresReason', true,
        'sideEffects', jsonb_build_array('close the hold', 'stamp decided_at', 'approval steps deliberately untouched'),
        'notifications', jsonb_build_array('notify the requester that the administrator cancelled it, never why'),
        'tests', jsonb_build_array('only an order with an open hold is cancelled this way', 'the reason is never in the order timeline'),
        'allowedRoles', jsonb_build_array('Super Admin')
      )
    ),
    updated_at = now()
where module_key = 'direct_orders'
  and not exists (
    select 1 from jsonb_array_elements(actions) a where a->>'key' = 'cancel_on_hold'
  );

-- The loader's own check, run here: one action naming a status the module does not declare makes the app skip the whole
-- module, and nobody can raise an order (5 August 2026).
do $$
declare
  bad text;
begin
  select string_agg(distinct problem, ', ') into bad
  from (
    select format('action %s -> undeclared target %L', a->>'key', a->>'to') as problem
      from public.workflow_registry_modules m, jsonb_array_elements(m.actions) a
     where m.module_key = 'direct_orders'
       and not exists (select 1 from jsonb_array_elements(m.statuses) s where s->>'key' = a->>'to')
    union all
    select format('action %s <- undeclared source %L', a->>'key', f.value)
      from public.workflow_registry_modules m, jsonb_array_elements(m.actions) a, jsonb_array_elements_text(a->'from') f(value)
     where m.module_key = 'direct_orders'
       and not exists (select 1 from jsonb_array_elements(m.statuses) s where s->>'key' = f.value)
  ) problems;
  if bad is not null then
    raise exception 'direct_orders registry would be SKIPPED by the loader: %', bad;
  end if;
  if not exists (
    select 1 from public.workflow_registry_modules m, jsonb_array_elements(m.actions) a
     where m.module_key = 'direct_orders' and a->>'key' = 'cancel_on_hold'
  ) then
    raise exception 'cancel_on_hold was not added to the direct_orders registry';
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
