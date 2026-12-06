-- satoslim_whatsapp_bot
--
-- WHAT THIS CHANGES: four new tables, nothing existing is touched.
--   satoslim_whatsapp_settings       one row: the ON/OFF switch (default OFF), the Meta template's name, language,
--                                    and the owner's wording of its body and three buttons (NULL = the code default).
--   satoslim_whatsapp_questions      the follow-up questions asked after the buyer confirms. An ABSENT row, or a NULL
--                                    column, means the code default; reset is a DELETE.
--   satoslim_whatsapp_auto_replies   the replies the bot sends by itself. ABSENT row = the code default.
--   satoslim_whatsapp_conversations  one row per order the bot greeted (or decided not to): the claim that stops a
--                                    second message, where the chat stands, and every answer the buyer gave.
-- WHY: the owner (6 Dec 2026) wants every Satoslim online buyer greeted on WhatsApp with their order and quantity,
--   asked a few questions, and every word editable on /admin/satoslim/whatsapp. It is built switched OFF because the
--   agency may already confirm orders through EasyConfirm; the switch on that page is the only way on.
--   It sends from the Recruitment line (+20 10 98500699), which recruitment no longer uses.
-- ROLLBACK: drop table public.satoslim_whatsapp_conversations; drop table public.satoslim_whatsapp_auto_replies;
--   drop table public.satoslim_whatsapp_questions; drop table public.satoslim_whatsapp_settings;
--   (all four are new; dropping them loses only the chats' answers and the owner's wording.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create table if not exists public.satoslim_whatsapp_settings (
  id                 smallint primary key default 1 check (id = 1),
  enabled            boolean not null default false,
  template_name      text not null default 'satoslim_order_confirmation',
  template_language  text not null default 'ar',
  template_body      text,
  button_confirm     text,
  button_change      text,
  button_cancel      text,
  updated_by_hr_id   text,
  updated_at         timestamptz not null default now()
);

comment on table public.satoslim_whatsapp_settings is
  'The Satoslim order-confirmation WhatsApp bot: the switch (OFF by default, production only) and the template wording. NULL wording = the code default (src/lib/satoslim-orders/whatsapp/rules.ts).';

insert into public.satoslim_whatsapp_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.satoslim_whatsapp_questions (
  key         text primary key,
  position    integer,
  prompt      text,
  kind        text check (kind is null or kind in ('list', 'free_text')),
  options     jsonb,
  is_active   boolean,
  updated_at  timestamptz not null default now()
);

comment on table public.satoslim_whatsapp_questions is
  'The owner''s wording and order of the Satoslim bot''s follow-up questions. An absent row or NULL column means the code default; reset is a delete.';

create table if not exists public.satoslim_whatsapp_auto_replies (
  key         text primary key,
  body        text not null,
  updated_at  timestamptz not null default now()
);

comment on table public.satoslim_whatsapp_auto_replies is
  'The owner''s wording of the Satoslim bot''s automatic replies. An absent row means the code default.';

create table if not exists public.satoslim_whatsapp_conversations (
  id                    uuid primary key default gen_random_uuid(),
  easy_orders_id        uuid not null unique references public.satoslim_online_orders (easy_orders_id) on delete cascade,
  wa_id                 text,
  status                text not null check (status in ('claimed', 'sent', 'open', 'done', 'failed', 'skipped')),
  current_question_key  text,
  answers               jsonb not null default '{}'::jsonb,
  buyer_decision        text check (buyer_decision is null or buyer_decision in ('confirmed', 'change', 'cancel')),
  template_sent_at      timestamptz,
  last_inbound_at       timestamptz,
  last_outbound_at      timestamptz,
  done_reply_sent_at    timestamptz,
  failure               text,
  created_at            timestamptz not null default now()
);

comment on table public.satoslim_whatsapp_conversations is
  'One row per Satoslim order the WhatsApp bot handled. The unique easy_orders_id is the claim: losing the insert race means another run already greeted that order, so no second message is ever sent.';

create index if not exists satoslim_whatsapp_conversations_wa_status_idx
  on public.satoslim_whatsapp_conversations (wa_id, status);
create index if not exists satoslim_whatsapp_conversations_created_idx
  on public.satoslim_whatsapp_conversations (created_at desc);

alter table public.satoslim_whatsapp_settings enable row level security;
alter table public.satoslim_whatsapp_questions enable row level security;
alter table public.satoslim_whatsapp_auto_replies enable row level security;
alter table public.satoslim_whatsapp_conversations enable row level security;

revoke all on table public.satoslim_whatsapp_settings from anon, authenticated;
revoke all on table public.satoslim_whatsapp_questions from anon, authenticated;
revoke all on table public.satoslim_whatsapp_auto_replies from anon, authenticated;
revoke all on table public.satoslim_whatsapp_conversations from anon, authenticated;

grant all on table public.satoslim_whatsapp_settings to service_role;
grant all on table public.satoslim_whatsapp_questions to service_role;
grant all on table public.satoslim_whatsapp_auto_replies to service_role;
grant all on table public.satoslim_whatsapp_conversations to service_role;

commit;
