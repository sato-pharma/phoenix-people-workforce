-- satoslim_pharmacists
--
-- WHAT THIS CHANGES: two new, empty tables, and one empty column on the bot's one-row settings table.
--   satoslim_pharmacists       one row for each pharmacy number of the WhatsApp campaign: who wrote first, who said yes to
--                              more messages (agreed_at, agreed_how), what they typed as the pharmacy's name, what waits
--                              for a person.
--   satoslim_pharmacist_sends  one row for each number and template. Written BEFORE the send and keyed on both: one number
--                              is never sent the same paid message twice.
--   satoslim_whatsapp_settings + pharmacists_private (jsonb): the trade price's words, its picture's place and the group's
--                              link. Saved by hand after this runs, never in this file: the code is open to everybody.
-- WHY: the owner (1 Jan 2027) asked for a campaign to pharmacists from the number that confirms the Satoslim orders. On that
--   number a stranger's message goes to recruitment, which asks for a CV, so Phoenix must know who is a pharmacist.
-- ROLLBACK:
--   alter table public.satoslim_whatsapp_settings drop column if exists pharmacists_private;
--   drop table if exists public.satoslim_pharmacist_sends;
--   drop table if exists public.satoslim_pharmacists;
--   (🔴 this forgets who agreed and who was already written to: copy both first. The stops are in satoslim_whatsapp_opt_outs.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing destructive.

begin;

alter table public.satoslim_whatsapp_settings
  add column if not exists pharmacists_private jsonb;

comment on column public.satoslim_whatsapp_settings.pharmacists_private is
  'What pharmacists read and the open code may not hold: body, profit, file (words), profit_picture (a path in whatsapp-inbox-media), group_link. Null = not saved yet.';

create table if not exists public.satoslim_pharmacists (
  wa_id                     text primary key check (wa_id ~ '^[0-9]{8,15}$'),
  source                    text not null check (source in ('wrote_first', 'written_to')),
  agreed_at                 timestamptz,
  agreed_how                text,
  pharmacy                  text,
  answers                   jsonb not null default '{}'::jsonb,
  last_inbound_at           timestamptz,
  last_sent_at              timestamptz,
  team_answered_through     timestamptz,
  team_answered_at          timestamptz,
  team_answered_by_hr_id    text,
  created_at                timestamptz not null default now(),
  constraint satoslim_pharmacists_agreed_check check ((agreed_at is null) = (agreed_how is null))
);

comment on table public.satoslim_pharmacists is
  'Pharmacy WhatsApp numbers of the Satoslim pharmacists'' campaign, and their side of the chat. A number here is answered as a pharmacist, never asked for a CV.';
comment on column public.satoslim_pharmacists.agreed_at is
  'When this pharmacist said yes to messages from us. Null = never: no paid message goes to this number.';
comment on column public.satoslim_pharmacists.agreed_how is
  'How the yes was given: the button in the chat, or where and by whom it was taken.';

create table if not exists public.satoslim_pharmacist_sends (
  wa_id      text not null references public.satoslim_pharmacists (wa_id) on delete cascade,
  template   text not null,
  sent_at    timestamptz not null,
  failure    text,
  primary key (wa_id, template)
);

comment on table public.satoslim_pharmacist_sends is
  'One row for each pharmacist and paid WhatsApp template. Written before the send: losing the insert race means it already went. failure = why Meta refused it; it is never sent again.';

alter table public.satoslim_pharmacists enable row level security;
alter table public.satoslim_pharmacist_sends enable row level security;

revoke all on table public.satoslim_pharmacists from anon, authenticated;
revoke all on table public.satoslim_pharmacist_sends from anon, authenticated;

grant all on table public.satoslim_pharmacists to service_role;
grant all on table public.satoslim_pharmacist_sends to service_role;

commit;
