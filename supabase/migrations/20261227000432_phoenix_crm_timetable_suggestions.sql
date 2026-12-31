-- phoenix_crm_timetable_suggestions
--
-- WHAT THIS CHANGES:
--   One new table, additive, rewriting and reading no existing row:
--     public.phoenix_crm_timetable_suggestions — one row per waiting customer and building whose timetable
--     names him: the hours read off the photo for that name, and the Super Admin's "Not him".
--
-- WHY (owner, 27 Dec 2026, "Build it"):
--   A rep photographs a whole hospital's timetable and seats one customer; the others it names stay waiting,
--   and nobody looks. Place checks now lists them for the Super Admin (`timetable-suggestions.ts`). The list
--   itself is worked out from readings already stored, so it needs no table. These two facts do:
--     - "Not him": a board writes "محمد علي" and the list holds another محمد علي. Without a record the same
--       wrong name would come back on every visit to the page.
--     - the hours: read by the AI once for each name and photo, never paid for twice.
--
--   🔴 NOTHING HERE VALIDATES ANYBODY, and nothing a rep or a manager receives reads it. A validation is
--   written only by the seating and the approval the Super Admin presses.
--
-- ROLLBACK:
--   -- SAFE: the table is new in this migration, so dropping it loses only answers written since it was
--   -- applied, and no other object depends on it.
--   drop table if exists public.phoenix_crm_timetable_suggestions;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. This
-- migration reads and rewrites no existing row.

begin;
set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_timetable_suggestions (
  customer_id uuid not null references public.phoenix_crm_customers (id) on delete cascade,
  shared_place_id uuid not null references public.phoenix_crm_shared_places (id) on delete cascade,
  -- The photo the hours were read from. A newer photo is read again.
  hours_photo_path text,
  hours jsonb,
  hours_read_at timestamptz,
  dismissed_at timestamptz,
  dismissed_by_hr_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (customer_id, shared_place_id),
  constraint phoenix_crm_timetable_suggestions_hours_chk
    check ((hours is null) = (hours_photo_path is null) and (hours is null) = (hours_read_at is null) and (hours is null or jsonb_typeof(hours) = 'object')),
  constraint phoenix_crm_timetable_suggestions_dismissed_chk
    check ((dismissed_at is null) = (dismissed_by_hr_id is null))
);

comment on table public.phoenix_crm_timetable_suggestions is
  'Phoenix CRM: a waiting customer named on his own building''s timetable (owner, 27 Dec 2026). The hours read off '
  'the photo for that name, and the Super Admin''s "Not him". It validates nobody, and no rep or manager reads it.';

-- Every foreign key has an index that leads with its own column; the primary key serves customer_id.
create index if not exists phoenix_crm_timetable_suggestions_shared_place_idx
  on public.phoenix_crm_timetable_suggestions (shared_place_id);

alter table public.phoenix_crm_timetable_suggestions enable row level security;
create policy phoenix_crm_timetable_suggestions_service_role
  on public.phoenix_crm_timetable_suggestions for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_timetable_suggestions from public, anon, authenticated;
grant all on table public.phoenix_crm_timetable_suggestions to service_role;

notify pgrst, 'reload schema';

commit;
