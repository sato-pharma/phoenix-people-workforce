-- page_timings_connection_stages
--
-- WHAT THIS CHANGES: page_timings_metric_check, the list of stages a timed page load may be stored under. It
--   took ttfb, fcp, lcp, interactive, first_data and soft; it now also takes lookup, connect, wait and download,
--   the hard load's road to its first byte (src/lib/observability/page-timing-intake.ts, connectionStages).
-- WHY: owner, 18 Dec 2026, "Measure the connection". On the rep tablets Field CRM Visits reached its first byte at
--   1.9 s typically and 7.2 s for 1 load in 10, while the server began answering in about 0.2 s. These four stages
--   say where that time goes: finding the server, opening the connection, the server and the trip, the download.
--   Milliseconds only, like every other row here: no person, no address, no device beyond its class.
-- ORDER: apply BEFORE the code that sends the stages ships. phx_page_timings_record writes a whole batch in one
--   insert, so a single row naming a stage this check does not know would lose that whole batch.
-- ROLLBACK (only once no deployed code sends the four stages, and after deleting their rows):
--   delete from public.page_timings where metric in ('lookup', 'connect', 'wait', 'download');
--   alter table public.page_timings drop constraint page_timings_metric_check;
--   alter table public.page_timings add constraint page_timings_metric_check
--     check (metric in ('ttfb', 'fcp', 'lcp', 'interactive', 'first_data', 'soft'));
--
-- The new check is wider than the old one, so every row already stored passes it. Nothing is deleted or rewritten.

begin;

alter table public.page_timings drop constraint if exists page_timings_metric_check;

alter table public.page_timings add constraint page_timings_metric_check check (
  metric in ('ttfb', 'fcp', 'lcp', 'interactive', 'first_data', 'soft', 'lookup', 'connect', 'wait', 'download')
);

commit;
