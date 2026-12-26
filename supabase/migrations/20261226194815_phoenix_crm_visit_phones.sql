-- phoenix_crm_visit_phones
--
-- WHAT THIS CHANGES:
--   1. phoenix_crm_visit_capture_provenance gains two nullable columns: session_id, the sign-in a visit was saved from, and
--      phone_model, the exact model an Android browser names. activity_events gains one, network_address.
--   2. Two new tables: phoenix_crm_account_phones, the phones each account is known to use, and
--      phoenix_crm_other_phone_visits, one row for each visit saved from a phone that is not on that list.
--   3. Two new read-only functions: phoenix_crm_visit_phone_facts and phoenix_crm_account_phone_use.
--   No existing row, function, policy or grant is changed, and nothing is refused by any of it.
--
-- WHY:
--   Owner, 26 December 2026, on a rep who records visits on a colleague's account from their own phone: register each
--   rep's phone, "and if the visit came from a phone that is not theirs, we get a notification". On 26 December nine
--   visits of five accounts came from another phone, and all nine signed in with the account's own password.
--   Every capture already names the browser install that sent it. What was missing is whose install it is, and whether
--   another phone of the same account was working somewhere else at the same minute. He alone is told and reads it.
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_visit_phone_facts(text, timestamptz, timestamptz);
--   drop function if exists public.phoenix_crm_account_phone_use(text);
--   drop table if exists public.phoenix_crm_other_phone_visits;
--   drop table if exists public.phoenix_crm_account_phones;
--   alter table public.activity_events drop column network_address;
--   alter table public.phoenix_crm_visit_capture_provenance drop column phone_model;
--   alter table public.phoenix_crm_visit_capture_provenance drop column session_id;
--   Additive in full. Production has NO point-in-time recovery: 7 daily backups are the whole recovery story.
--   This writes no rows and deletes nothing.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_visit_capture_provenance add column if not exists session_id uuid;
alter table public.phoenix_crm_visit_capture_provenance add column if not exists phone_model text;
alter table public.activity_events add column if not exists network_address text;

comment on column public.phoenix_crm_visit_capture_provenance.session_id is
  'The sign-in this visit was saved from (app_sessions.id), read by the server from the session cookie. Null before 27 December 2026.';
comment on column public.phoenix_crm_visit_capture_provenance.phone_model is
  'The exact phone model an Android browser names when the server asks for it (Sec-CH-UA-Model). Null on an iPhone, which never says.';
comment on column public.activity_events.network_address is
  'The internet address this page view was reported from, read by the server from the request. Null before 27 December 2026.';

-- The phones an account is known to use. "own" is silent, "not_own" was refused by the administrator, "waiting" is a
-- question he has not answered yet.
create table if not exists public.phoenix_crm_account_phones (
  id uuid primary key default gen_random_uuid(),
  hr_id text not null,
  install_id text not null,
  status text not null,
  source text not null,
  user_agent text,
  phone_model text,
  first_at timestamptz not null,
  last_at timestamptz not null,
  decided_by_hr_id text,
  decided_at timestamptz,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint phoenix_crm_account_phones_status_check check (status in ('own', 'not_own', 'waiting')),
  constraint phoenix_crm_account_phones_source_check check (source in ('history', 'first_phone', 'visit', 'administrator')),
  constraint phoenix_crm_account_phones_hr_id_check check (hr_id = upper(hr_id) and hr_id <> ''),
  constraint phoenix_crm_account_phones_decided_check check (status <> 'not_own' or decided_by_hr_id is not null),
  constraint phoenix_crm_account_phones_key unique (hr_id, install_id)
);

comment on table public.phoenix_crm_account_phones is
  'The phones each account saves its visits from (owner, 26 December 2026). It names a browser install, never a person. The Super Admin alone reads and decides it; the person never learns it exists.';

create index if not exists phoenix_crm_account_phones_install_idx on public.phoenix_crm_account_phones (install_id);

-- One row for each visit saved from a phone that is not the account's own, with what was known about it.
create table if not exists public.phoenix_crm_other_phone_visits (
  visit_id uuid primary key references public.phoenix_crm_visits (id) on delete cascade,
  hr_id text not null,
  install_id text not null,
  at timestamptz not null,
  reason text not null,
  detail jsonb not null default '{}'::jsonb,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint phoenix_crm_other_phone_visits_reason_check
    check (reason in ('not_own', 'another_person', 'elsewhere', 'another_make', 'another_model', 'older_system', 'new_number'))
);

comment on table public.phoenix_crm_other_phone_visits is
  'Visits saved from a phone that is not on the account''s own list (owner, 26 December 2026). Evidence for a person to read: it refuses nothing, counts in nothing, and the Super Admin alone is told.';

create index if not exists phoenix_crm_other_phone_visits_phone_idx on public.phoenix_crm_other_phone_visits (hr_id, install_id, at desc);

alter table public.phoenix_crm_account_phones enable row level security;
alter table public.phoenix_crm_other_phone_visits enable row level security;
create policy phoenix_crm_account_phones_service_role
  on public.phoenix_crm_account_phones for all to service_role using (true) with check (true);
create policy phoenix_crm_other_phone_visits_service_role
  on public.phoenix_crm_other_phone_visits for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_account_phones from public, anon, authenticated;
revoke all on table public.phoenix_crm_other_phone_visits from public, anon, authenticated;
grant all on table public.phoenix_crm_account_phones to service_role;
grant all on table public.phoenix_crm_other_phone_visits to service_role;

-- Each visit between two moments with the phone that sent it and the nearest page another phone of the same account
-- opened within 15 minutes. One account, or everybody when p_hr_id is null. Reads only, and answers no address: the
-- address says where somebody lives, so only "the same line or not" leaves the database.
create or replace function public.phoenix_crm_visit_phone_facts(
  p_hr_id text default null,
  p_from timestamptz default now() - interval '36 hours',
  p_to timestamptz default now()
)
returns table (
  visit_id uuid,
  hr_id text,
  at timestamptz,
  seat_id text,
  customer_id uuid,
  list_type text,
  install_id text,
  user_agent text,
  phone_model text,
  numbers_14d integer,
  steady_14d integer,
  owner_hr_id text,
  other_at timestamptz,
  other_user_agent text,
  other_same_line boolean
)
language sql
stable
security definer
set search_path to 'public'
as $$
  with saved as (
    select v.id, upper(v.entered_by_hr_id) as who, v.captured_at, v.seat_id, v.customer_id, v.list_type,
           p.device_install_id, p.user_agent, p.phone_model, p.network_address, p.session_id, s.created_at as signed_in_at
    from phoenix_crm_visits v
    join phoenix_crm_visit_capture_provenance p on p.visit_id = v.id
    left join app_sessions s on s.id = p.session_id
    where v.captured_at >= p_from
      and v.captured_at <= p_to
      and (p_hr_id is null or v.entered_by_hr_id in (p_hr_id, upper(p_hr_id), lower(p_hr_id)))
      and not v.is_test
      and v.archived_at is null
      and v.linked_from_visit_id is null
      and v.imported_from_ireports360_at is null
      and p.device_install_id is not null
  )
  select saved.id, saved.who, saved.captured_at, saved.seat_id, saved.customer_id, saved.list_type,
         saved.device_install_id, saved.user_agent, saved.phone_model,
         coalesce(used.numbers, 0)::integer, coalesce(used.steady, 0)::integer,
         owner.hr_id, other.created_at, other.user_agent, other.same_line
  from saved
  -- How many numbers the account's phones carried in the 14 days before, and how many of them lasted three days: a
  -- private window answers with a new number every time and none of them lasts.
  left join lateral (
    select count(*) as numbers, count(*) filter (where each.days >= 3) as steady
    from (
      select q.device_install_id, count(distinct q.visit_date) as days
      from phoenix_crm_visits w
      join phoenix_crm_visit_capture_provenance q on q.visit_id = w.id
      where w.entered_by_hr_id in (saved.who, lower(saved.who))
        and w.captured_at >= saved.captured_at - interval '14 days'
        and w.captured_at < saved.captured_at
        and not w.is_test
        and w.imported_from_ireports360_at is null
        and q.device_install_id is not null
      group by q.device_install_id
    ) each
  ) used on true
  left join lateral (
    select a.hr_id
    from phoenix_crm_account_phones a
    where a.install_id = saved.device_install_id and a.status = 'own' and a.hr_id <> saved.who
    order by a.last_at desc
    limit 1
  ) owner on true
  -- Two sign-ins alive together are two browsers: signing in again on the same one ends the sign-in before it.
  left join lateral (
    select e.created_at, e.user_agent,
           case when e.network_address is null or saved.network_address is null then null
                else e.network_address = saved.network_address end as same_line
    from activity_events e
    left join app_sessions t on t.id = e.session_id
    where e.hr_id in (saved.who, lower(saved.who))
      and e.created_at between saved.captured_at - interval '15 minutes' and saved.captured_at + interval '15 minutes'
      and e.session_id is not null
      and case
            when saved.session_id is null or saved.signed_in_at is null or t.created_at is null
              then e.user_agent is distinct from saved.user_agent
            else e.session_id <> saved.session_id
              and (
                (t.created_at <= saved.signed_in_at and e.created_at >= saved.signed_in_at)
                or (t.created_at > saved.signed_in_at and saved.captured_at >= t.created_at)
              )
          end
    order by abs(extract(epoch from e.created_at - saved.captured_at)), e.id
    limit 1
  ) other on true
$$;

revoke execute on function public.phoenix_crm_visit_phone_facts(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.phoenix_crm_visit_phone_facts(text, timestamptz, timestamptz) to service_role;
comment on function public.phoenix_crm_visit_phone_facts(text, timestamptz, timestamptz) is
  'Each visit with the phone that sent it, whose phone that is known to be, and whether another phone of the same account was in use within 15 minutes. Read-only; read by src/lib/phoenix-crm/server/visit-phones.ts.';

-- What each number was used for: one row for each account and phone. Reads only.
create or replace function public.phoenix_crm_account_phone_use(p_hr_id text default null)
returns table (
  hr_id text,
  install_id text,
  visits integer,
  days integer,
  first_at timestamptz,
  last_at timestamptz,
  user_agent text,
  phone_model text
)
language sql
stable
security definer
set search_path to 'public'
as $$
  select upper(v.entered_by_hr_id), p.device_install_id, count(*)::integer, count(distinct p.visit_date)::integer,
         min(v.captured_at), max(v.captured_at),
         (array_agg(p.user_agent order by v.captured_at desc))[1],
         (array_agg(p.phone_model order by v.captured_at desc) filter (where p.phone_model is not null))[1]
  from phoenix_crm_visits v
  join phoenix_crm_visit_capture_provenance p on p.visit_id = v.id
  where (p_hr_id is null or v.entered_by_hr_id in (p_hr_id, upper(p_hr_id), lower(p_hr_id)))
    and not v.is_test
    and v.linked_from_visit_id is null
    and v.imported_from_ireports360_at is null
    and p.device_install_id is not null
  group by upper(v.entered_by_hr_id), p.device_install_id
$$;

revoke execute on function public.phoenix_crm_account_phone_use(text) from public, anon, authenticated;
grant execute on function public.phoenix_crm_account_phone_use(text) to service_role;
comment on function public.phoenix_crm_account_phone_use(text) is
  'How much each phone of an account was used: visits, days, first and last. Read-only; read by src/lib/phoenix-crm/server/visit-phones.ts.';

notify pgrst, 'reload schema';

commit;
