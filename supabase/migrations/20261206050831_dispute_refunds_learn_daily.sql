-- dispute_refunds_learn_daily
--
-- WHAT THIS CHANGES: `dispute_refunds.case_kind` accepts 'daily' beside 'deduction' and 'digest'.
-- Nothing else: no row is written, moved or deleted, and the one-live-refund-per-case index already
-- keys on (case_kind, case_ref), so a daily dispute gets its own single live refund.
-- WHY: owner, 2026-12-06 — a deduction dispute approved for a month that is already paid is given
-- back in the second part of the upcoming payroll (Part 2 → Additions → Other additions). The
-- monthly and weekly-review disputes already did that; an accepted dispute on a released DAILY line
-- only printed a note, because this check refused a 'daily' refund row. He chose "Refund in next
-- Part 2" for those as well (src/lib/dispute-center/daily-refund.ts).
-- ROLLBACK: (only once no 'daily' row exists — cancel or delete those first)
--   alter table public.dispute_refunds drop constraint if exists dispute_refunds_kind_check;
--   alter table public.dispute_refunds add constraint dispute_refunds_kind_check
--     check (case_kind = any (array['deduction'::text, 'digest'::text]));
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This change is neither destructive nor bulk: it widens one CHECK constraint.

begin;

alter table public.dispute_refunds drop constraint if exists dispute_refunds_kind_check;
alter table public.dispute_refunds add constraint dispute_refunds_kind_check
  check (case_kind = any (array['deduction'::text, 'digest'::text, 'daily'::text]));

commit;

-- Verify (catalog, not the ledger):
--   select pg_get_constraintdef(oid) from pg_constraint where conname = 'dispute_refunds_kind_check';
