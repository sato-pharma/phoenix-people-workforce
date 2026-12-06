-- marketing_functions_item_reviewer_note
--
-- WHAT THIS CHANGES: three nullable columns on public.marketing_function_items — reviewer_note,
--   reviewer_note_by_hr_id, reviewer_note_at. No row is rewritten; every existing item reads null.
-- WHY: owner, 2026-12-05 — the Group Product Manager writes a note on ONE item of a submitted
--   Monthly Marketing Functions sheet, the Product Manager reads it on the row, and it travels in the
--   "reviewed" / "reopened" email. Written only by the service role (the table stays revoked from anon
--   and authenticated, as its own migration set it).
-- ROLLBACK: alter table public.marketing_function_items drop column if exists reviewer_note,
--   drop column if exists reviewer_note_by_hr_id, drop column if exists reviewer_note_at;
--   (loses only the notes typed since; the app must be reverted first or its select fails.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

alter table public.marketing_function_items
  add column if not exists reviewer_note text,
  add column if not exists reviewer_note_by_hr_id text,
  add column if not exists reviewer_note_at timestamptz;

alter table public.marketing_function_items
  drop constraint if exists marketing_function_items_reviewer_note_length;
alter table public.marketing_function_items
  add constraint marketing_function_items_reviewer_note_length
  check (reviewer_note is null or char_length(reviewer_note) <= 2000);

comment on column public.marketing_function_items.reviewer_note is
  'A reviewer''s note on this one item (owner, 2026-12-05). Written by the service role only; carried across the author''s saves by item id (src/lib/marketing-functions/service.ts preserveReviewerNotes).';

commit;

-- Before you push, the rules that fail the required `validate` job:
--   * a public SECURITY DEFINER function must
--       revoke execute on function public.<fn>(<args>) from public, anon, authenticated;
--     and then re-grant what needs it (revoking PUBLIC also strips service_role).
--   * never  alter default privileges ... in schema public grant ... to anon|authenticated
--   * a snapshot table goes in <domain>_backup_YYYYMMDD, never in public
--   * DROP TABLE / TRUNCATE wants a  -- SAFE: <reason>  annotation
-- Timestamp 20261205232412 was minted to sort after every migration already on main.
