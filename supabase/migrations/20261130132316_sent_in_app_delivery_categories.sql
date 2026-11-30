-- sent_in_app_delivery_categories
--
-- WHAT THIS CHANGES: adds public.phx_sent_in_app_delivery_categories(), one row per category of the
-- in-app deliveries recorded as sent: how many, and the newest notice's created_at. Read-only, no data
-- changes, callable by service_role only.
-- WHY: the nightly reconciliation check "Every in_app delivery recorded as sent must be a category the
-- bell can actually render" downloaded EVERY such delivery with its notice embedded, 1,000 a page, to
-- count them by category in Node. On 30 Nov 2026 that was 82,230 rows = 83 pages at 867 ms each (210,827
-- buffer pages per call): about 72 s of a 2-core database per run, growing every day. The check needs the
-- count and the newest notice per category — one GROUP BY answers it in a single call.
-- Also adds notification_deliveries_channel_status_id_idx (channel, status, id) for the keyset walk of
-- the recipient check, which still needs the rows.
-- ROLLBACK: drop function if exists public.phx_sent_in_app_delivery_categories();
--           drop index if exists public.notification_deliveries_channel_status_id_idx;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

-- The category is trimmed and an empty or missing one is named '(no category)', exactly as the check
-- named it in Node, so the report reads the same.
create or replace function public.phx_sent_in_app_delivery_categories()
returns table (category text, deliveries bigint, newest_created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    coalesce(nullif(btrim(e.category), ''), '(no category)') as category,
    count(*)::bigint as deliveries,
    max(e.created_at) as newest_created_at
  from public.notification_deliveries d
  left join public.notification_events e on e.id = d.notification_event_id
  where d.channel = 'in_app'
    and d.status = 'sent'
  group by 1
$$;

revoke execute on function public.phx_sent_in_app_delivery_categories() from public, anon, authenticated;
grant execute on function public.phx_sent_in_app_delivery_categories() to service_role;

-- The recipient check still reads every sent in-app delivery row by row (the bell's visibility rule is
-- TypeScript), and it read them with an OFFSET walk: page 83 re-read the 82,000 rows before it. It now
-- seeks on id; this index gives that seek its order, so each page reads its own thousand rows.
-- 224,138 rows on 30 Nov 2026: the build holds writes to the table for about a second.
create index if not exists notification_deliveries_channel_status_id_idx
  on public.notification_deliveries (channel, status, id);

comment on function public.phx_sent_in_app_delivery_categories() is
  'Sent in-app deliveries counted by notice category, with the newest notice per category. Read by the reconciliation check in-app-sent-must-be-bell-renderable (src/lib/reconciliation/checks/notifications-integrity.ts) in place of downloading every delivery.';

commit;
