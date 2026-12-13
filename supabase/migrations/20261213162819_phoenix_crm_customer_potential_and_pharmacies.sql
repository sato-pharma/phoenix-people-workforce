-- phoenix_crm_customer_potential_and_pharmacies
--
-- WHAT THIS CHANGES:
--   1. A new table, public.phoenix_crm_customer_potentials: a PM customer's monthly prescriptions per
--      product family of the rep's line ("dr ahmed in the month is 5 rx saginkgo and 7 rx royafloxacin").
--      One row per customer and family. A row is written once by the territory's rep and is never
--      changed by him again; only the System Administrator changes or removes it (enforced in
--      src/lib/phoenix-crm/server/customer-potential.ts).
--   2. A new table, public.phoenix_crm_customer_pharmacy_links: up to four pharmacies linked to one PM
--      customer, each within 1,500 m of one of the customer's active clinics. A direct-order pharmacy
--      carries its Sato code (DOP-######) once the system finds it or the rep's manager writes it.
--      Removal is a soft remove (removed_at), the System Administrator's alone.
--   3. A new trigger function, public.phoenix_crm_pharmacy_links_cap(): refuses a fifth active link on
--      one customer, under a per-customer lock, so two saves at once can never pass four.
--   Nothing existing is altered.
--
-- WHY: owner, 13 Dec 2026 — one screen per doctor with all his data, his potential per product, and
--   the pharmacies near him; once filled, nothing is editable or removable except by the System
--   Administrator.
--
-- ROLLBACK:
--   drop trigger if exists phoenix_crm_pharmacy_links_cap on public.phoenix_crm_customer_pharmacy_links;
--   drop function if exists public.phoenix_crm_pharmacy_links_cap();
--   drop table if exists public.phoenix_crm_customer_pharmacy_links; -- SAFE only before reps link pharmacies
--   drop table if exists public.phoenix_crm_customer_potentials;     -- SAFE only before reps fill potentials
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: two empty tables, one trigger and its function are added.

begin;
set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_customer_potentials (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.phoenix_crm_customers (id) on delete cascade,
  seat_id text not null,
  line_code text,
  -- The product family as the line's product list names it (source_of_sales_products.family).
  product_family text not null check (char_length(product_family) between 1 and 120),
  -- Prescriptions a month, as the rep judges them.
  rx_per_month integer not null check (rx_per_month between 0 and 9999),
  is_test boolean not null default false,
  entered_by_hr_id text not null,
  entered_at timestamptz not null default now(),
  -- Set only when the System Administrator changed the figure.
  changed_by_hr_id text,
  changed_at timestamptz,
  constraint phoenix_crm_customer_potentials_one_per_family unique (customer_id, product_family)
);

comment on table public.phoenix_crm_customer_potentials is
  'A PM customer''s monthly prescriptions per product family of the rep''s line (owner, 13 Dec 2026). Written once by the rep; changed or removed only by the System Administrator.';

create index if not exists phoenix_crm_customer_potentials_seat_idx
  on public.phoenix_crm_customer_potentials (seat_id);

alter table public.phoenix_crm_customer_potentials enable row level security;
drop policy if exists phoenix_crm_customer_potentials_service_role on public.phoenix_crm_customer_potentials;
create policy phoenix_crm_customer_potentials_service_role
  on public.phoenix_crm_customer_potentials for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_customer_potentials from public, anon, authenticated;
grant all on table public.phoenix_crm_customer_potentials to service_role;

create table if not exists public.phoenix_crm_customer_pharmacy_links (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.phoenix_crm_customers (id) on delete cascade,
  seat_id text not null,
  is_test boolean not null default false,
  -- Picked from the pharmacies the system recommended, or added by hand with a captured location.
  origin text not null check (origin in ('recommended', 'manual')),
  -- Where the pharmacy came from: a Phoenix CRM pharmacy, a marketing pharmacy, a direct-order
  -- pharmacy, or a pharmacy the rep added by hand.
  source_kind text not null check (source_kind in ('crm_pharmacy', 'marketing_pharmacy', 'direct_order', 'manual')),
  source_id uuid,
  -- One key per pharmacy, so one pharmacy is never linked twice to the same customer.
  pharmacy_key text not null check (char_length(pharmacy_key) between 1 and 200),
  pharmacy_name text not null check (char_length(pharmacy_name) between 1 and 200),
  pharma_overseas_code text check (pharma_overseas_code is null or char_length(pharma_overseas_code) between 3 and 30),
  ibn_sina_code text check (ibn_sina_code is null or char_length(ibn_sina_code) between 3 and 30),
  -- A pharmacy Sato has sold to by direct order. Its Sato code is found by the system or written by
  -- the rep's manager; until then it is linked and shown as waiting for its code.
  direct_order boolean not null default false,
  direct_order_pharmacy_id uuid,
  sato_code text check (sato_code is null or sato_code ~ '^DOP-[0-9]{6}$'),
  sato_code_by_hr_id text,
  sato_code_at timestamptz,
  lat double precision not null,
  lon double precision not null,
  accuracy_meters double precision,
  captured_at timestamptz,
  -- Metres to the nearest active clinic of the customer when it was linked.
  distance_meters integer not null check (distance_meters between 0 and 1500),
  linked_by_hr_id text not null,
  linked_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by_hr_id text
);

comment on table public.phoenix_crm_customer_pharmacy_links is
  'Up to four pharmacies within 1,500 m of a PM customer''s clinic (owner, 13 Dec 2026). Linked by the rep; removed (soft) only by the System Administrator. A direct-order pharmacy carries its Sato code once found or written by the rep''s manager.';

create unique index if not exists phoenix_crm_customer_pharmacy_links_one_per_pharmacy
  on public.phoenix_crm_customer_pharmacy_links (customer_id, pharmacy_key)
  where removed_at is null;

create index if not exists phoenix_crm_customer_pharmacy_links_seat_idx
  on public.phoenix_crm_customer_pharmacy_links (seat_id);

alter table public.phoenix_crm_customer_pharmacy_links enable row level security;
drop policy if exists phoenix_crm_customer_pharmacy_links_service_role on public.phoenix_crm_customer_pharmacy_links;
create policy phoenix_crm_customer_pharmacy_links_service_role
  on public.phoenix_crm_customer_pharmacy_links for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_customer_pharmacy_links from public, anon, authenticated;
grant all on table public.phoenix_crm_customer_pharmacy_links to service_role;

create or replace function public.phoenix_crm_pharmacy_links_cap()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_active integer;
begin
  if new.removed_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.removed_at is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('phoenix_crm_pharmacy_links:' || new.customer_id::text));
  select count(*) into v_active
    from public.phoenix_crm_customer_pharmacy_links
   where customer_id = new.customer_id
     and removed_at is null
     and id <> new.id;
  if v_active >= 4 then
    raise exception 'phoenix_crm_pharmacy_links_full' using errcode = 'P0001',
      detail = 'A customer holds at most four linked pharmacies.';
  end if;
  return new;
end;
$$;

revoke execute on function public.phoenix_crm_pharmacy_links_cap() from public, anon, authenticated;
grant execute on function public.phoenix_crm_pharmacy_links_cap() to service_role;

drop trigger if exists phoenix_crm_pharmacy_links_cap on public.phoenix_crm_customer_pharmacy_links;
create trigger phoenix_crm_pharmacy_links_cap
  before insert or update of removed_at on public.phoenix_crm_customer_pharmacy_links
  for each row execute function public.phoenix_crm_pharmacy_links_cap();

notify pgrst, 'reload schema';

commit;
