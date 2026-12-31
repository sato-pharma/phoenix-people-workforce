-- outstation_fuel_price_watch
--
-- WHAT THIS CHANGES:
--   * public.fuel_price_decisions: one row per government petrol price decision, in EGP a litre. Seeded with
--     the last four, then filled by the daily check (src/lib/outstation/fuel-price-watch.ts).
--   * public.outstation_policy_rules gains fuel_rate_set_at: the day the per-km rate itself last changed. Every
--     save of the policy screen moves updated_at on every rule, so updated_at cannot answer that. A trigger
--     moves the new column only when the rate really changes.
-- WHY: owner, 2026-12-23, "Fuel price watch": Phoenix tells him when petrol changes and what the per-km rate
--   would become; the rate itself stays his decision, so nothing here changes a rate.
-- ROLLBACK: drop trigger phx_outstation_fuel_rate_set_at on public.outstation_policy_rules;
--   drop function public.phx_outstation_fuel_rate_set_at();
--   alter table public.outstation_policy_rules drop column fuel_rate_set_at;
--   drop table public.fuel_price_decisions;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one new table with four rows, and one new column on three rules.

begin;

create table if not exists public.fuel_price_decisions (
  effective_on  date primary key,
  petrol_80     numeric(6, 2) not null,
  petrol_92     numeric(6, 2) not null,
  petrol_95     numeric(6, 2) not null,
  -- The last time both price pages showed these as today's prices.
  confirmed_at  timestamptz,
  -- When the Super Admin was told; null is still to tell.
  told_at       timestamptz,
  first_seen_at timestamptz not null default now(),
  constraint fuel_price_decisions_prices_check check (petrol_80 > 0 and petrol_92 > 0 and petrol_95 > 0)
);

alter table public.fuel_price_decisions enable row level security;

-- Service role only: the screen and the daily check read and write it from the server.
drop policy if exists phx_fuel_price_decisions_service_role on public.fuel_price_decisions;
create policy phx_fuel_price_decisions_service_role
  on public.fuel_price_decisions for all to service_role using (true) with check (true);

revoke all on public.fuel_price_decisions from public, anon, authenticated;
grant select, insert, update, delete on public.fuel_price_decisions to service_role;

comment on table public.fuel_price_decisions is
  'Egypt''s petrol price decisions, EGP a litre, read daily from two public price pages that must agree (src/lib/outstation/fuel-price-watch.ts).';

-- Read on 2026-12-23 from masrawy.com/fuel-prices; the last one was on banklive.net too, at the same prices.
insert into public.fuel_price_decisions (effective_on, petrol_80, petrol_92, petrol_95, confirmed_at, told_at)
values
  ('2025-04-11', 15.75, 17.25, 19.00, null, now()),
  ('2025-10-17', 17.75, 19.25, 21.00, null, now()),
  ('2026-03-10', 20.75, 22.25, 24.00, null, now()),
  ('2026-12-10', 22.75, 24.50, 26.50, '2026-12-23 01:10:00+00', now())
on conflict (effective_on) do nothing;

alter table public.outstation_policy_rules
  add column if not exists fuel_rate_set_at timestamptz not null default now();

-- No rate has changed since the rules were made on 9 May 2026: their last save was that same day.
update public.outstation_policy_rules set fuel_rate_set_at = created_at;

comment on column public.outstation_policy_rules.fuel_rate_set_at is
  'When fuel_rate_per_km last changed. Kept by the trigger phx_outstation_fuel_rate_set_at, never by the app.';

create or replace function public.phx_outstation_fuel_rate_set_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.fuel_rate_per_km is distinct from old.fuel_rate_per_km then
    new.fuel_rate_set_at := now();
  else
    new.fuel_rate_set_at := old.fuel_rate_set_at;
  end if;
  return new;
end;
$$;

drop trigger if exists phx_outstation_fuel_rate_set_at on public.outstation_policy_rules;
create trigger phx_outstation_fuel_rate_set_at
  before update on public.outstation_policy_rules
  for each row execute function public.phx_outstation_fuel_rate_set_at();

do $$
begin
  if (select count(*) from public.fuel_price_decisions) < 4 then
    raise exception 'the petrol price history was not seeded';
  end if;
  if exists (select 1 from public.outstation_policy_rules where fuel_rate_set_at is distinct from created_at) then
    raise exception 'a rule''s rate date was not filled from its creation';
  end if;
end $$;

commit;
