-- page_timings_copy_kind
--
-- WHAT THIS CHANGES: page_timings_kind_check, the kinds a timed page load may be stored under. It took hard and
--   soft; it now also takes copy — a load of Field CRM Visits the rep's tablet answered from its own saved copy of
--   the page (src/lib/phoenix-crm/instant-open.ts, src/lib/observability/page-timing-intake.ts).
-- WHY: owner, 18 Dec 2026, "Build it for one rep". A copy open reaches its first byte in milliseconds; filed as a
--   hard load it would make the network loads of Visits look fast for every rep. Kept as its own kind, it says how
--   fast the copy opens and leaves the network figures true. Milliseconds only, like every other row: no person.
-- ORDER: apply BEFORE the code that sends it ships. phx_page_timings_record writes a whole batch in one insert, so
--   a single row with a kind this check does not know would lose that whole batch.
-- ROLLBACK (only once no deployed code sends kind copy, and after deleting its rows):
--   delete from public.page_timings where kind = 'copy';
--   alter table public.page_timings drop constraint page_timings_kind_check;
--   alter table public.page_timings add constraint page_timings_kind_check check (kind in ('hard', 'soft'));
--
-- The new check is wider than the old one, so every row already stored passes it. Nothing is deleted or rewritten.

begin;

alter table public.page_timings drop constraint if exists page_timings_kind_check;

alter table public.page_timings add constraint page_timings_kind_check check (kind in ('hard', 'soft', 'copy'));

commit;
