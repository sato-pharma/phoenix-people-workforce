-- satoslim_comment_replies_deep_audit
--
-- WHAT THIS CHANGES: six columns and one more status on the two tables of 22 Dec 2026. Both are empty of comments and
--   the switch is off; nothing else is touched.
--   satoslim_comment_replies.tries              how many times this comment was offered to Meta (at most three)
--   satoslim_comment_replies.status 'waiting'   Meta refused the connection, not the person: tried again later
--   satoslim_comment_settings.next_send_at      Meta refused, so nothing is sent before this time
--   satoslim_comment_settings.facebook_on_at    a channel turned back on starts from its own moment
--   satoslim_comment_settings.instagram_on_at
--   satoslim_comment_settings.posts_read        what the last run read, so an empty answer from Meta is seen
--   satoslim_comment_settings.comments_read
-- WHY: the deep audit of 23 Dec 2026. Without them a refused comment was offered to Meta all day long, a run that died
--   half way kept its refusals only in memory, and Meta answering with empty lists read as a quiet day.
-- ROLLBACK: update public.satoslim_comment_replies set status = 'failed' where status = 'waiting'; then drop the six
--   columns and put satoslim_comment_replies_status_check back without 'waiting'.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing destructive.

begin;

alter table public.satoslim_comment_replies add column if not exists tries smallint not null default 0;

alter table public.satoslim_comment_replies drop constraint if exists satoslim_comment_replies_status_check;
alter table public.satoslim_comment_replies add constraint satoslim_comment_replies_status_check
  check (status in ('claimed', 'sent', 'unsure', 'failed', 'waiting', 'skipped', 'team'));

alter table public.satoslim_comment_settings
  add column if not exists next_send_at timestamptz,
  add column if not exists facebook_on_at timestamptz,
  add column if not exists instagram_on_at timestamptz,
  add column if not exists posts_read integer,
  add column if not exists comments_read integer;

comment on column public.satoslim_comment_replies.tries is
  'How many times this comment was offered to Meta. After three refusals of the connection it is failed, never tried all day.';
comment on column public.satoslim_comment_replies.status is
  'claimed = being sent; sent = Meta confirmed; unsure = no answer came back, never sent again; failed = Meta refused this comment; waiting = Meta refused the connection, tried again later; skipped = not answered, the reason says why; team = for a person.';
comment on column public.satoslim_comment_replies.person_id is
  'Meta''s id of the person for this page, or the public Instagram username. Emptied after eight days: it serves only the one-message-in-seven-days rule.';
comment on column public.satoslim_comment_settings.next_send_at is
  'Meta refused a message or asked for fewer calls: nothing is sent before this time. Null when the last message went.';
comment on column public.satoslim_comment_settings.facebook_on_at is
  'When Facebook comments were last turned back on. A Facebook comment written before it is never answered.';
comment on column public.satoslim_comment_settings.instagram_on_at is
  'When Instagram comments were last turned back on. An Instagram comment written before it is never answered.';
comment on column public.satoslim_comment_settings.posts_read is 'Posts and running ads the last run read.';
comment on column public.satoslim_comment_settings.comments_read is 'Comments the last run read under them.';

commit;
