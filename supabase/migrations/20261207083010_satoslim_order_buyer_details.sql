-- satoslim_order_buyer_details
--
-- WHAT THIS CHANGES: adds the buyer's full name, delivery address and phone as typed to satoslim_online_orders,
--   plus details_copied (false on every order copied before this change) and a partial index the sync uses to
--   re-read those older orders, newest first, once each.
-- WHY: the owner (7 Dec 2026): "export premium polished filterable xlsx sheet of the orders to the chosen duration
--   … with full details address and number and everything related to the order". Until now only the first name
--   and the normalised phone were kept, for the WhatsApp confirmation, and the address was never copied.
-- WHO READS IT: only src/lib/satoslim-orders (the dashboard's seats, by canViewSatoslimDashboard), through the
--   service role. RLS on the table is unchanged (enabled, no policies), so no browser key can read a column.
-- ROLLBACK: drop index if exists satoslim_online_orders_details_pending_idx;
--           alter table public.satoslim_online_orders drop column if exists customer_name,
--             drop column if exists customer_address, drop column if exists customer_phone_typed,
--             drop column if exists details_copied;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: four new columns (three nullable, one with a default), no existing value rewritten.

begin;

alter table public.satoslim_online_orders
  add column if not exists customer_name        text,
  add column if not exists customer_address     text,
  add column if not exists customer_phone_typed text,
  add column if not exists details_copied       boolean not null default false;

comment on column public.satoslim_online_orders.customer_name is
  'The buyer''s full name as typed on the Easy Orders store. For the orders export of the Satoslim dashboard''s seats only.';
comment on column public.satoslim_online_orders.customer_address is
  'The delivery address as typed on the Easy Orders store. For the orders export of the Satoslim dashboard''s seats only.';
comment on column public.satoslim_online_orders.customer_phone_typed is
  'The phone exactly as the buyer typed it (customer_phone holds the normalised +20 form the WhatsApp step uses).';
comment on column public.satoslim_online_orders.details_copied is
  'true once the buyer''s name, address and typed phone were copied; false on orders copied before 7 Dec 2026, which the sync re-reads once each.';

create index if not exists satoslim_online_orders_details_pending_idx
  on public.satoslim_online_orders (order_number desc)
  where not details_copied;

commit;
