-- satoslim_address_form_and_reorder_reminder
--
-- WHAT THIS CHANGES: five columns on an existing one-row table, and two new tables.
--   satoslim_whatsapp_settings + address_form_enabled (boolean, default false), address_form_id and address_form_name
--                              (the form published on Meta; null = never published), reorder_enabled (boolean, default
--                              false), reorder_daily_cap (integer, default 20, 1 to 100).
--   satoslim_reorder_reminders one row for each order whose buyer got the reorder reminder. The row is written BEFORE the
--                              send and its key is the order: one reminder for each order, ever.
--   satoslim_whatsapp_opt_outs the numbers that asked for no more reminders.
-- WHY: the owner (31 Dec 2026) asked for two things in the Satoslim WhatsApp bot: a small form inside the chat for a buyer
--   whose address must change, and one paid reminder to a buyer shortly before the boxes run out. Both ship switched off.
--   The corrected address itself is kept in the chat's own answers, so it needs no column here.
-- ROLLBACK:
--   drop table if exists public.satoslim_whatsapp_opt_outs;
--   drop table if exists public.satoslim_reorder_reminders;
--   alter table public.satoslim_whatsapp_settings
--     drop column if exists address_form_enabled, drop column if exists address_form_id, drop column if exists address_form_name,
--     drop column if exists reorder_enabled, drop column if exists reorder_daily_cap;
--   (🔴 dropping the opt-outs forgets who asked not to be messaged: copy the table first, and never switch the reminder on
--   again without it.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: new columns with defaults on a one-row table, and two new empty tables.

begin;

alter table public.satoslim_whatsapp_settings
  add column if not exists address_form_enabled boolean not null default false,
  add column if not exists address_form_id text,
  add column if not exists address_form_name text,
  add column if not exists reorder_enabled boolean not null default false,
  add column if not exists reorder_daily_cap integer not null default 20 check (reorder_daily_cap between 1 and 100);

comment on column public.satoslim_whatsapp_settings.address_form_enabled is
  'True = a buyer who must change the address is sent the small form inside the chat, once the form is published. Off by default.';
comment on column public.satoslim_whatsapp_settings.address_form_id is
  'The published address form''s id on Meta. Null = never published: the bot asks the buyer to type the address.';
comment on column public.satoslim_whatsapp_settings.address_form_name is
  'The design that id was published from. When the code holds a newer design, the bot asks the buyer to type until it is published.';
comment on column public.satoslim_whatsapp_settings.reorder_enabled is
  'True = one paid WhatsApp to a buyer shortly before the boxes run out. Off by default.';
comment on column public.satoslim_whatsapp_settings.reorder_daily_cap is
  'The most reorder reminders in one Cairo day.';

create table if not exists public.satoslim_reorder_reminders (
  easy_orders_id  uuid primary key references public.satoslim_online_orders (easy_orders_id) on delete cascade,
  wa_id           text not null,
  sent_at         timestamptz not null,
  failure         text
);

comment on table public.satoslim_reorder_reminders is
  'One row for each Satoslim order whose buyer got the reorder reminder on WhatsApp. Written before the send: losing the insert race means it already went. failure = why Meta refused it; it is never sent again.';

create index if not exists satoslim_reorder_reminders_wa_idx on public.satoslim_reorder_reminders (wa_id, sent_at desc);
create index if not exists satoslim_reorder_reminders_sent_idx on public.satoslim_reorder_reminders (sent_at desc);

create table if not exists public.satoslim_whatsapp_opt_outs (
  wa_id         text primary key,
  how           text not null check (how in ('button', 'typed')),
  opted_out_at  timestamptz not null default now()
);

comment on table public.satoslim_whatsapp_opt_outs is
  'WhatsApp numbers of Satoslim buyers who asked for no more reminders, by the button or in words. Read before every reminder. An order confirmation is not a reminder.';

alter table public.satoslim_reorder_reminders enable row level security;
alter table public.satoslim_whatsapp_opt_outs enable row level security;

revoke all on table public.satoslim_reorder_reminders from anon, authenticated;
revoke all on table public.satoslim_whatsapp_opt_outs from anon, authenticated;

grant all on table public.satoslim_reorder_reminders to service_role;
grant all on table public.satoslim_whatsapp_opt_outs to service_role;

commit;
