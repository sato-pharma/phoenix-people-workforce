-- new_hire_mailbox_invited
--
-- WHAT THIS CHANGES: two nullable columns on public.new_hire_mailbox_tasks — when Turbify's invitation
-- went to the new starter, and the personal email it went to.
--
-- WHY: owner instruction 2026-12-31. The mailbox robot now has Turbify send every new starter's
-- invitation to their own personal email, and they choose their own password. The New Hire Mailboxes
-- page shows who was invited and when, and the robot reads the same mark so it never invites twice.
--
-- NOT a credential: the invitation's temporary password is never read or stored. No grant is added, so
-- only the service role reads these columns, as with the rest of the table.
--
-- ROLLBACK (loses only the record of who was invited; the mailboxes are in Turbify):
--   alter table public.new_hire_mailbox_tasks
--     drop constraint if exists new_hire_mailbox_tasks_invited_complete,
--     drop column if exists invited_at,
--     drop column if exists invited_to;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: two empty columns on a table of about sixty rows.

begin;

alter table public.new_hire_mailbox_tasks
  add column if not exists invited_at timestamptz,
  add column if not exists invited_to text;

-- "Invited" always says when AND where: one without the other could not be shown or checked.
alter table public.new_hire_mailbox_tasks
  drop constraint if exists new_hire_mailbox_tasks_invited_complete;
alter table public.new_hire_mailbox_tasks
  add constraint new_hire_mailbox_tasks_invited_complete
    check (
      (invited_at is null and invited_to is null)
      -- `is not null` is said for BOTH: a comparison with NULL is unknown, and a CHECK lets unknown pass.
      or (invited_at is not null and invited_to is not null
          and invited_to = lower(btrim(invited_to)) and invited_to like '%_@_%.__%')
    );

comment on column public.new_hire_mailbox_tasks.invited_at is
  'When Turbify''s invitation went to the new starter. NULL means they have not been invited yet.';

comment on column public.new_hire_mailbox_tasks.invited_to is
  'The personal email the invitation went to, as the Turbify console reported it.';

commit;
