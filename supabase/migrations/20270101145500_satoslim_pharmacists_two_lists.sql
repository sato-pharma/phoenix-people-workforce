-- satoslim_pharmacists_two_lists
--
-- WHAT THIS CHANGES: three empty columns on public.satoslim_pharmacists, for the second of its two lists.
--   invoices_checked_through, invoices_checked_at, invoices_checked_by_hr_id
-- WHY: the owner (1 Jan 2027) named one person to answer the pharmacists and another to check their invoices. With one mark
--   for both, the first to press would take the other's work off the list.
-- ROLLBACK:
--   alter table public.satoslim_pharmacists drop column if exists invoices_checked_through, drop column if exists invoices_checked_at,
--     drop column if exists invoices_checked_by_hr_id;
--
-- Nothing destructive: three columns with no value on a table of three rows.

begin;

alter table public.satoslim_pharmacists
  add column if not exists invoices_checked_through timestamptz,
  add column if not exists invoices_checked_at timestamptz,
  add column if not exists invoices_checked_by_hr_id text;

comment on column public.satoslim_pharmacists.invoices_checked_through is
  'The pictures this pharmacist sent up to here were checked. Apart from team_answered_through: two people, two lists.';

commit;
