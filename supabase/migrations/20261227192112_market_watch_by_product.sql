-- market_watch_by_product
--
-- WHAT THIS CHANGES: Market Watch (src/lib/market-watch/) learns which product each item is about, and reads more sources.
--   * public.market_news gains named, body_read_at, body_tries: the sentences of an article that carry a medicine's name.
--     Until now only the headline was read, so "price cuts for 40 medicines" never said that two of them were ours.
--   * public.market_reports (new): recalls, shortages and safety warnings abroad on our active ingredients, from the
--     U.S. FDA, the UK MHRA and the European Medicines Agency.
--   * public.market_prices, public.market_price_changes, public.market_price_lookups (new): public prices of our products
--     and of the competitors Marketing named, from egyptdwa.com, with the day each change was recorded there.
--   * public.drug_authority_notices loses its unique (year, number): the Authority's warning letters are numbered from 1
--     beside its notices. The primary key ("2026-117", "2026-A17") still keeps each one single.
--   * public.market_watch_reads takes two more sources: prices, abroad.
-- WHY: owner, 2026-12-27: each marketer sees only their own products, every item names the product it is about with a
--   short summary ("the price of levofloxacin is so much at such a place"), and "find more sources of data".
-- ROLLBACK: drop table public.market_price_lookups; drop table public.market_price_changes; drop table public.market_prices;
--   drop table public.market_reports; alter table public.market_news drop column named, drop column body_read_at, drop
--   column body_tries; delete from public.market_watch_reads where source in ('prices', 'abroad'); then the old check and,
--   once the 'A' letters are gone, the old unique constraint.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: four new tables, three new columns, one constraint dropped, one widened.

begin;

alter table public.market_news
  add column if not exists named text[] not null default '{}',
  add column if not exists body_read_at timestamptz,
  add column if not exists body_tries smallint not null default 0;

comment on column public.market_news.named is
  'The sentences of the article that carry a medicine''s name. One is shown, beside its link, where it names our product or a competitor''s.';

alter table public.drug_authority_notices drop constraint if exists drug_authority_notices_number_key;
create index if not exists drug_authority_notices_year_number_idx on public.drug_authority_notices (year, number);

alter table public.market_watch_reads drop constraint if exists market_watch_reads_source_check;
alter table public.market_watch_reads
  add constraint market_watch_reads_source_check check (source in ('notices', 'news', 'prices', 'abroad'));
insert into public.market_watch_reads (source) values ('prices'), ('abroad') on conflict (source) do nothing;

create table if not exists public.market_reports (
  -- "fda:99767", "mhra:/drug-device-alerts/…", "ema:shortages/topamax"
  id             text primary key,
  source         text not null,
  kind           text not null,
  title          text not null,
  detail         text not null default '',
  maker          text,
  -- A shortage that has not ended is news whatever its date.
  ongoing        boolean not null default false,
  url            text not null,
  happened_on    date not null,
  first_seen_at  timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint market_reports_source_check check (source in ('fda', 'mhra', 'ema')),
  constraint market_reports_kind_check check (kind in ('recall', 'shortage', 'safety'))
);
create index if not exists market_reports_happened_on_idx on public.market_reports (happened_on desc);

create table if not exists public.market_prices (
  -- egyptdwa.com's own number for the pack: its page is /m/<id>.
  id             integer primary key,
  name           text not null,
  name_ar        text not null default '',
  -- Ingredient, strength and maker as the site prints them.
  contents       text not null default '',
  price          numeric(10, 2) not null,
  first_seen_at  timestamptz not null default now(),
  read_at        timestamptz not null default now(),
  constraint market_prices_price_check check (price > 0)
);

create table if not exists public.market_price_changes (
  item_id        integer not null,
  -- The day the site recorded it, which is not always the day the pharmacy price moved.
  changed_on     date not null,
  name           text not null,
  old_price      numeric(10, 2) not null,
  new_price      numeric(10, 2) not null,
  first_seen_at  timestamptz not null default now(),
  primary key (item_id, changed_on, new_price)
);
create index if not exists market_price_changes_changed_on_idx on public.market_price_changes (changed_on desc);

create table if not exists public.market_price_lookups (
  -- A name asked of the site, in small letters.
  name           text primary key,
  read_at        timestamptz not null default now(),
  found          smallint not null default 0
);

alter table public.market_reports enable row level security;
alter table public.market_prices enable row level security;
alter table public.market_price_changes enable row level security;
alter table public.market_price_lookups enable row level security;

-- Service role only: every read and write goes through the app's server code, which checks the seat.
drop policy if exists phx_market_reports_service_role on public.market_reports;
create policy phx_market_reports_service_role
  on public.market_reports for all to service_role using (true) with check (true);
drop policy if exists phx_market_prices_service_role on public.market_prices;
create policy phx_market_prices_service_role
  on public.market_prices for all to service_role using (true) with check (true);
drop policy if exists phx_market_price_changes_service_role on public.market_price_changes;
create policy phx_market_price_changes_service_role
  on public.market_price_changes for all to service_role using (true) with check (true);
drop policy if exists phx_market_price_lookups_service_role on public.market_price_lookups;
create policy phx_market_price_lookups_service_role
  on public.market_price_lookups for all to service_role using (true) with check (true);

revoke all on public.market_reports from public, anon, authenticated;
revoke all on public.market_prices from public, anon, authenticated;
revoke all on public.market_price_changes from public, anon, authenticated;
revoke all on public.market_price_lookups from public, anon, authenticated;
grant select, insert, update, delete on public.market_reports to service_role;
grant select, insert, update, delete on public.market_prices to service_role;
grant select, insert, update, delete on public.market_price_changes to service_role;
grant select, insert, update, delete on public.market_price_lookups to service_role;

comment on table public.market_reports is
  'Market Watch: recalls, shortages and safety warnings abroad on our active ingredients, from the FDA, the MHRA and the EMA.';
comment on table public.market_prices is
  'Market Watch: public prices of our products and the competitors Marketing named, from egyptdwa.com, each shown with a link to its page there.';
comment on table public.market_price_changes is
  'Market Watch: the price changes egyptdwa.com recorded, with the day it recorded them.';
comment on table public.market_price_lookups is
  'Market Watch: when each product name was last asked of egyptdwa.com, so every run asks the oldest few.';

do $$
begin
  if to_regclass('public.market_reports') is null
     or to_regclass('public.market_prices') is null
     or to_regclass('public.market_price_changes') is null
     or to_regclass('public.market_price_lookups') is null then
    raise exception 'market watch tables were not created';
  end if;
end $$;

commit;
