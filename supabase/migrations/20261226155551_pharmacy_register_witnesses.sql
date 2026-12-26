-- pharmacy_register_witnesses
--
-- WHAT THIS CHANGES (the pharmacy register, owner 2026-12-26):
--   1. pharmacy_register_questions: how surely Phoenix's checker reads each open pair, what Google makes of its two
--      addresses, and the rows of public lists that name the same pharmacy.
--   2. pharmacy_register_address_places: the place ids Google gave for one written address, so it is asked once.
--   3. pharmacy_register_directories, pharmacy_register_directory_entries: six public lists of pharmacies.
--   4. pharmacy_register_location_codes: the Drug Authority location code (GLN) a distributor's file writes beside a
--      customer.
--   5. Two writers: phx_pharmacy_register_ask, which now takes the first point's answers with each question, and
--      phx_pharmacy_register_directory_save.
--
-- WHY:
--   His words, of nine free sources measured on real pairs: "BUILD ALL 9". On that day 10,024 pairs waited and were read
--   one by one; what a reader looks at is now worked out every night, so a new pair arrives with its evidence beside it.
--
--   🔴 None of it ties two codes. The Super Admin's answer does, and the rules of src/lib/pharmacy-register, as before.
--
-- ROLLBACK:
--   drop function if exists public.phx_pharmacy_register_directory_save(text, jsonb);
--   Put back phx_pharmacy_register_ask from 20261224163547_pharmacy_register.sql.
--   drop table if exists public.pharmacy_register_location_codes, public.pharmacy_register_directory_entries,
--     public.pharmacy_register_directories, public.pharmacy_register_address_places;
--   alter table public.pharmacy_register_questions drop column checker_mark, drop column checker_says,
--     drop column google_says, drop column directory_rows;
--
-- No existing row is changed.

begin;

set local lock_timeout = '10s';

alter table public.pharmacy_register_questions
  add column if not exists checker_mark numeric(5, 4) check (checker_mark between 0 and 1),
  add column if not exists checker_says text check (checker_says in ('one', 'unclear', 'not_proven')),
  add column if not exists google_says text check (google_says in ('same', 'near', 'apart')),
  add column if not exists directory_rows jsonb not null default '[]'::jsonb check (jsonb_typeof(directory_rows) = 'array');
comment on column public.pharmacy_register_questions.checker_mark is
  'The chance, 0 to 1, that reading this pair ends in "one pharmacy" (src/lib/pharmacy-register/pair-checker.ts). It sorts the list and ties nothing.';

-- The list as its screen reads it: the surest first.
create index if not exists pharmacy_register_questions_marked_idx
  on public.pharmacy_register_questions (checker_mark desc nulls last, likelihood desc, id) where answer is null and closed_at is null;

create table if not exists public.pharmacy_register_address_places (
  -- The address and its brick, as Google was asked.
  words text primary key check (btrim(words) <> ''),
  -- Google's ids, the first the one it takes the address for. Empty when it knows none. An id may be kept for good.
  place_ids text[] not null,
  asked_at timestamptz not null default now()
);

create table if not exists public.pharmacy_register_directories (
  source text primary key check (source in ('help_at_care', 'banque_misr', 'eds', 'commerce_syndicate', 'inaya', 'medmisr')),
  entry_count integer not null default 0,
  read_at timestamptz,
  tried_at timestamptz,
  -- Why the last try kept the older rows; null when it was read.
  problem text
);
insert into public.pharmacy_register_directories (source)
values ('help_at_care'), ('banque_misr'), ('eds'), ('commerce_syndicate'), ('inaya'), ('medmisr')
on conflict (source) do nothing;

create table if not exists public.pharmacy_register_directory_entries (
  id bigint generated always as identity primary key,
  source text not null references public.pharmacy_register_directories (source),
  pharmacy_name text not null check (btrim(pharmacy_name) <> ''),
  place text not null default '',
  address text not null default '',
  first_read_at timestamptz not null default now(),
  -- Set when the list no longer holds the row. Rows are kept.
  gone_at timestamptz,
  constraint pharmacy_register_directory_entries_once unique (source, pharmacy_name, place, address)
);

create table if not exists public.pharmacy_register_location_codes (
  company text not null check (company in ('DIRECTREQ', 'IS', 'PS', 'RM', 'SF', 'EG', 'EP', 'EPPHS', 'MC', 'EZB')),
  code_key text not null check (code_key <> ''),
  location_code text not null check (location_code ~ '^[0-9]{13}$'),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint pharmacy_register_location_codes_once primary key (company, code_key, location_code)
);
create index if not exists pharmacy_register_location_codes_code_idx on public.pharmacy_register_location_codes (location_code);

comment on table public.pharmacy_register_address_places is
  'The Google place ids of one written address, for the pharmacy register''s waiting pairs. Ids alone: the free search.';
comment on table public.pharmacy_register_directory_entries is
  'Pharmacies as six public lists write them, laid beside the pairs that wait in Pharmacy Master. They tie nothing.';
comment on table public.pharmacy_register_location_codes is
  'The Drug Authority''s 13-digit location code (GLN) a distributor''s sales file wrote beside a customer code.';

alter table public.pharmacy_register_address_places enable row level security;
alter table public.pharmacy_register_directories enable row level security;
alter table public.pharmacy_register_directory_entries enable row level security;
alter table public.pharmacy_register_location_codes enable row level security;
revoke all on public.pharmacy_register_address_places, public.pharmacy_register_directories,
  public.pharmacy_register_directory_entries, public.pharmacy_register_location_codes from public, anon, authenticated;
grant select, insert, update on public.pharmacy_register_address_places, public.pharmacy_register_directories,
  public.pharmacy_register_directory_entries, public.pharmacy_register_location_codes to service_role;

-- One part of a run's questions, as before, now with what speaks about each pair. The release before this one sends no
-- mark: what is held then stays.
create or replace function public.phx_pharmacy_register_ask(p_run uuid, p_questions jsonb, p_last boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $$
declare
  v_asked integer;
  v_closed integer := 0;
begin
  insert into public.pharmacy_register_questions as q
    (pair_key, left_shop, right_shop, brick_id, likelihood, reason, last_run_id, checker_mark, checker_says, google_says, directory_rows)
  select value->>'pairKey', value->'left', value->'right', value->>'brickId', (value->>'likelihood')::numeric, value->>'reason', p_run,
         (value->>'mark')::numeric, value->>'says', value->>'google', coalesce(value->'directories', '[]'::jsonb)
  from jsonb_array_elements(coalesce(p_questions, '[]'::jsonb))
  on conflict (pair_key) do update
    set left_shop = excluded.left_shop, right_shop = excluded.right_shop, brick_id = excluded.brick_id,
        likelihood = excluded.likelihood, reason = excluded.reason, last_run_id = excluded.last_run_id, closed_at = null,
        checker_mark = coalesce(excluded.checker_mark, q.checker_mark),
        checker_says = coalesce(excluded.checker_says, q.checker_says),
        google_says = case when excluded.checker_mark is null then q.google_says else excluded.google_says end,
        directory_rows = case when excluded.checker_mark is null then q.directory_rows else excluded.directory_rows end
    where q.answer is null;
  get diagnostics v_asked = row_count;
  if p_last then
    update public.pharmacy_register_questions
       set closed_at = now()
     where answer is null and closed_at is null and last_run_id is distinct from p_run;
    get diagnostics v_closed = row_count;
  end if;
  return jsonb_build_object('asked', v_asked, 'closed', v_closed);
end;
$$;
revoke execute on function public.phx_pharmacy_register_ask(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_ask(uuid, jsonb, boolean) to service_role;

-- One public list, read whole: [{name, place, address}]. A row it no longer holds is marked, never removed.
create or replace function public.phx_pharmacy_register_directory_save(p_source text, p_entries jsonb)
returns integer
language plpgsql
volatile
security definer
set search_path to 'public'
set statement_timeout to '120s'
as $$
declare
  v_entries integer;
begin
  if jsonb_array_length(coalesce(p_entries, '[]'::jsonb)) = 0 then
    raise exception 'pharmacy_register_directory_is_empty';
  end if;
  with read_now as materialized (
    select distinct value->>'name' as pharmacy_name, coalesce(value->>'place', '') as place, coalesce(value->>'address', '') as address
    from jsonb_array_elements(p_entries)
  ),
  held_now as (
    insert into public.pharmacy_register_directory_entries as held (source, pharmacy_name, place, address)
    select p_source, pharmacy_name, place, address from read_now
    on conflict on constraint pharmacy_register_directory_entries_once do update set gone_at = null where held.gone_at is not null
    returning 1
  ),
  gone as (
    update public.pharmacy_register_directory_entries held
       set gone_at = now()
     where held.source = p_source and held.gone_at is null
       and not exists (select 1 from read_now n where n.pharmacy_name = held.pharmacy_name and n.place = held.place and n.address = held.address)
    returning 1
  )
  select count(*) into v_entries from read_now;
  update public.pharmacy_register_directories set entry_count = v_entries, read_at = now(), tried_at = now(), problem = null where source = p_source;
  if not found then
    raise exception 'pharmacy_register_directory_unknown';
  end if;
  return v_entries;
end;
$$;
revoke execute on function public.phx_pharmacy_register_directory_save(text, jsonb) from public, anon, authenticated;
grant execute on function public.phx_pharmacy_register_directory_save(text, jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
