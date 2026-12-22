-- satoslim_comment_replies
--
-- WHAT THIS CHANGES: two new tables, nothing existing is touched.
--   satoslim_comment_settings  ONE row (id = 1): the switch (off), the two channels, his wording, and what Meta
--                              answered on the last run.
--   satoslim_comment_replies   one row per Facebook or Instagram comment Phoenix answered in private, passed to the
--                              team, or could not answer. The row is the claim: unique on the comment, so a comment
--                              is never answered twice.
-- WHY: the owner (22 Dec 2026): anyone who asks a price under a Satoslim post gets a private reply and can order. Run
--   by /api/cron/satoslim-comment-replies every five minutes; set on /admin/satoslim/comments, Super Admin only.
--   No token is stored. No name is stored: person_id is Meta's own id of the person for this page, or the public
--   Instagram username, kept only so nobody is messaged twice in a week. A phone number typed in a comment is masked
--   before the words are kept.
-- ROLLBACK: drop table public.satoslim_comment_replies; drop table public.satoslim_comment_settings;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: two new tables and one seed row.

begin;

create table if not exists public.satoslim_comment_settings (
  id                smallint primary key default 1 check (id = 1),
  enabled           boolean not null default false,
  enabled_at        timestamptz,
  facebook_on       boolean not null default true,
  instagram_on      boolean not null default true,
  reply_body        text,
  connection        text not null default 'never' check (connection in ('never', 'ok', 'trouble', 'refused', 'blocked')),
  connection_detail text,
  last_run_at       timestamptz,
  last_read_at      timestamptz,
  updated_at        timestamptz not null default now(),
  updated_by_hr_id  text
);

create table if not exists public.satoslim_comment_replies (
  id           uuid primary key default gen_random_uuid(),
  platform     text not null check (platform in ('facebook', 'instagram')),
  comment_id   text not null,
  person_id    text,
  comment_text text not null default '',
  link         text,
  status       text not null check (status in ('claimed', 'sent', 'unsure', 'failed', 'skipped', 'team')),
  reason       text,
  commented_at timestamptz not null,
  sent_at      timestamptz,
  created_at   timestamptz not null default now(),
  unique (platform, comment_id)
);

create index if not exists satoslim_comment_replies_commented_at_idx on public.satoslim_comment_replies (commented_at desc);
create index if not exists satoslim_comment_replies_status_created_idx on public.satoslim_comment_replies (status, created_at desc);

comment on table public.satoslim_comment_settings is
  'One row: the switch, channels and wording of the private replies to Satoslim''s Facebook and Instagram comments, and what Meta answered on the last run. Holds no token.';
comment on column public.satoslim_comment_settings.enabled_at is
  'When the switch was last turned on. A comment written before it is never answered.';
comment on column public.satoslim_comment_settings.reply_body is
  'His wording, or null for the code default (src/lib/satoslim-orders/comments/rules.ts). {offers} and {link} are filled at send time.';
comment on table public.satoslim_comment_replies is
  'One row per comment Phoenix answered in private, passed to the team or could not answer. Unique on the comment: the row is the claim, written before the send.';
comment on column public.satoslim_comment_replies.status is
  'claimed = being sent; sent = Meta confirmed; unsure = no answer came back, never sent again; failed = Meta refused this comment; skipped = already answered; team = health or a complaint, for a person.';

insert into public.satoslim_comment_settings (id) values (1) on conflict (id) do nothing;

alter table public.satoslim_comment_settings enable row level security;
alter table public.satoslim_comment_replies enable row level security;

revoke all on table public.satoslim_comment_settings from anon, authenticated;
revoke all on table public.satoslim_comment_replies from anon, authenticated;
grant all on table public.satoslim_comment_settings to service_role;
grant all on table public.satoslim_comment_replies to service_role;

commit;
