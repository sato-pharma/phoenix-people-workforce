-- employee_open_badges
--
-- WHAT THIS CHANGES:
--   One new table, public.employee_open_badges. Nothing existing is changed, no row is written.
--   Each row is one Open Badges 3.0 credential an employee earned ('coaching-completed' when a field
--   coaching report's chain completes), signed by Sato Pharma's Ed25519 key as a VC-JWT. The public page
--   /badges/<id> reads it; anyone can verify the JWT against the issuer's public key.
--   One badge per (achievement, source, employee): a repeated event never issues a second one.
-- WHY: the owner, 15 Dec 2026 ("Open Badges 3.0"; earned by "Coaching completed"; the key: "I make it myself").
-- ROLLBACK:
--   drop table if exists public.employee_open_badges;  -- SAFE: loses only the badges issued after this
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'employee_open_badges';  -- one row, t
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

set local lock_timeout = '5s';

create table if not exists public.employee_open_badges (
  id uuid primary key,
  hr_id text not null,
  achievement text not null,
  -- What earned it: source_type 'field_coaching_report', source_id = that report's id.
  source_type text not null,
  source_id text not null,
  -- Shown on the badge (e.g. the coaching's date); never personal data beyond the employee's name.
  title text not null,
  issued_at timestamptz not null default now(),
  -- The OpenBadgeCredential (JSON) and its signed VC-JWT, and the key id that signed it.
  credential jsonb not null,
  jwt text not null,
  key_id text not null,
  revoked_at timestamptz,
  revoked_reason text,
  constraint employee_open_badges_achievement_check check (achievement in ('coaching-completed')),
  constraint employee_open_badges_once unique (achievement, source_type, source_id, hr_id)
);

create index if not exists employee_open_badges_hr_idx on public.employee_open_badges (hr_id, issued_at desc);

alter table public.employee_open_badges enable row level security;
revoke all on table public.employee_open_badges from public, anon, authenticated;
grant select, insert, update, delete on table public.employee_open_badges to service_role;

commit;
