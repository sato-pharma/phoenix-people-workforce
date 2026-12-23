-- WHAT THE META ADS COST, checked by running it: phx_satoslim_ad_spend_save, phx_satoslim_ad_costs,
-- phx_satoslim_ad_splits_save and phx_satoslim_ad_compare, and TikTok's phx_satoslim_tiktok_spend_save and
-- phx_satoslim_tiktok_costs, against made-up campaigns and orders of every kind, in December
-- 2031, where nothing real can stand. RUN IT ON STAGING, whole, after any change to one of them. It keeps nothing: the last line rolls everything back. It answers "every figure is right", or
-- stops at the first figure that is not. The rules in TypeScript are pinned by tests/satoslim-ad-spend.test.ts and
-- tests/satoslim-tiktok-spend.test.ts.
--
-- The made-up days: buyers are asked from 8 Dec. Account check-A is held 1 to 12 Dec and check-B 1 to 11 Dec, so the
-- period asked for (5 to 12 Dec) is covered to 11 Dec only.

begin;

create function pg_temp.must_be(what text, answered jsonb, expected jsonb) returns void language plpgsql as $$
begin
  if answered is distinct from expected then
    raise exception '% is %, and should be %', what, answered, expected;
  end if;
end $$;

-- ── Saving ───────────────────────────────────────────────────────────────────────────────────────

select public.phx_satoslim_ad_spend_save('check-A', 'Check A', 'EGP', 'Egypt', '2031-12-01', '2031-12-10', '2031-12-10 10:00Z', '[
  {"campaign_id":"999000000000000001","day":"2031-12-06","campaign_name":"Old name","objective":"OUTCOME_SALES","spend":100,"meta_orders":2},
  {"campaign_id":"999000000000000001","day":"2031-12-09","campaign_name":"Old name","objective":"OUTCOME_SALES","spend":999,"meta_orders":9},
  {"campaign_id":"999000000000000003","day":"2031-12-02","campaign_name":"Ended","objective":"OUTCOME_SALES","spend":40,"meta_orders":0},
  {"campaign_id":"999000000000000001","day":"2031-12-20","campaign_name":"Outside","objective":"OUTCOME_SALES","spend":7,"meta_orders":0}]');
-- The newest days again: what was held for them is replaced, and the earlier ones stay.
select public.phx_satoslim_ad_spend_save('check-A', 'Check A', 'EGP', 'Egypt', '2031-12-08', '2031-12-12', '2031-12-12 10:00Z', '[
  {"campaign_id":"999000000000000001","day":"2031-12-09","campaign_name":"Old name","objective":"OUTCOME_SALES","spend":200,"meta_orders":3},
  {"campaign_id":"999000000000000004","day":"2031-12-10","campaign_name":"Late count","objective":"OUTCOME_SALES","spend":0,"meta_orders":1},
  {"campaign_id":"999000000000000001","day":"2031-12-12","campaign_name":"New name","objective":"OUTCOME_SALES","spend":10,"meta_orders":0}]');
-- One day read without Meta's own count: null, and so is the sum of it and a day that has one.
select public.phx_satoslim_ad_spend_save('check-B', 'Check B', 'EGP', 'Egypt', '2031-12-01', '2031-12-11', '2031-12-12 10:00Z', '[
  {"campaign_id":"999000000000000002","day":"2031-12-06","campaign_name":"Second","objective":"OUTCOME_SALES","spend":50},
  {"campaign_id":"999000000000000002","day":"2031-12-07","campaign_name":"Second","objective":"OUTCOME_SALES","spend":0,"meta_orders":4}]');

do $$
begin
  perform public.phx_satoslim_ad_spend_save('check-A', 'Check A', 'EGP', 'Egypt', '2031-12-14', '2031-12-15', now(), '[]');
  raise exception 'A save that leaves a day unread was taken';
exception when others then
  if sqlerrm not like '%would leave a gap beside the days held%' then raise; end if;
end $$;

select pg_temp.must_be('The days held of check-A',
  (select jsonb_build_array(a.held_from, a.held_to, (select count(*) from public.satoslim_ad_spend_days d where d.account_id = 'check-A'))
   from public.satoslim_ad_spend_accounts a where a.account_id = 'check-A'),
  '["2031-12-01", "2031-12-12", 5]');

-- ── The orders ───────────────────────────────────────────────────────────────────────────────────

create temp table made (order_number int, id uuid default gen_random_uuid(), ordered_at timestamptz, status text, source text, tag text, value int, chat text) on commit drop;
insert into made (order_number, ordered_at, status, source, tag, value, chat) values
  (2147000001, '2031-12-06 10:00Z', 'confirmed', 'Facebook',  '999000000000000001', 100, null),       -- before buyers were asked
  (2147000002, '2031-12-09 10:00Z', 'confirmed', 'Facebook',  '999000000000000001', 200, 'done'),     -- asked and confirmed
  (2147000003, '2031-12-09 10:00Z', 'pending',   'Instagram', '999000000000000001', 300, null),       -- never got the WhatsApp
  (2147000004, '2031-12-09 10:00Z', 'canceled',  'Facebook',  '999000000000000001', 9000, 'done'),    -- canceled
  (2147000005, '2031-12-09 10:00Z', 'canceled',  'Facebook',  '999000000000000001', 9000, 'done'),    -- canceled because Phoenix replaced it…
  (2147000006, '2031-12-13 10:00Z', 'confirmed', 'Facebook',  '999000000000000001', 400, null),       -- …by this one, on its buyer's day
  (2147000013, '2031-12-10 10:00Z', 'pending',   'Facebook',  '999000000000000001', 500, 'failed'),   -- WhatsApp refused the message
  (2147000011, '2031-12-04 22:30Z', 'pending',   'Facebook',  '999000000000000002', 70, null),        -- 00:30 on 5 Dec in Cairo
  (2147000012, '2031-12-11 22:30Z', 'pending',   'Facebook',  '999000000000000002', 9000, null),      -- 00:30 on 12 Dec: outside
  (2147000007, '2031-12-10 10:00Z', 'pending',   'Facebook',  'msg_sales',          60, 'sent'),      -- the link sent in messages
  (2147000009, '2031-12-10 10:00Z', 'pending',   'Facebook',  '999000000000000003', 80, 'sent'),      -- its campaign spent nothing in these days
  (2147000008, '2031-12-10 10:00Z', 'confirmed', 'Facebook',  '999999999999999999', 9000, 'done'),    -- an ad account Phoenix does not read
  (2147000010, '2031-12-10 10:00Z', 'pending',   'Direct',    null,                 9000, null);      -- not from Meta
insert into public.satoslim_online_orders (easy_orders_id, order_number, ordered_at, status, traffic_source, utm_campaign, products_value)
  select id, order_number, ordered_at, status, source, tag, value from made;
insert into public.satoslim_whatsapp_conversations (easy_orders_id, status, template_sent_at, answers)
  select id, chat, ordered_at, case when order_number = 2147000005 then '{"easy_orders":{"replacement":{"order_number":2147000006}}}'::jsonb else '{}'::jsonb end
  from made where chat is not null;

-- ── What it answers ──────────────────────────────────────────────────────────────────────────────

create temp table answer on commit drop as
  select public.phx_satoslim_ad_costs('2031-12-05', '2031-12-12', array['check-A', 'check-B'], '2031-12-08') as costs;

select pg_temp.must_be('The period', (select costs - 'campaigns' - 'apart' - 'days' from answer),
  '{"held_from":"2031-12-01","held_to":"2031-12-11","from":"2031-12-05","to":"2031-12-11","other_orders":1}');
select pg_temp.must_be('The campaigns', (select costs->'campaigns' from answer), '[
  {"campaign_id":"999000000000000001","account_id":"check-A","campaign_name":"New name","objective":"OUTCOME_SALES",
   "first_day":"2031-12-06","last_day":"2031-12-09","last_spent_on":"2031-12-12","spend":300,"spend_asked":200,"meta_orders":5,
   "orders":5,"orders_asked":4,"confirmed":2,"unreached":2,"canceled":1,"value":1500,"confirmed_value":600},
  {"campaign_id":"999000000000000002","account_id":"check-B","campaign_name":"Second","objective":"OUTCOME_SALES",
   "first_day":"2031-12-06","last_day":"2031-12-06","last_spent_on":"2031-12-06","spend":50,"spend_asked":0,"meta_orders":null,
   "orders":1,"orders_asked":0,"confirmed":0,"unreached":0,"canceled":0,"value":70,"confirmed_value":0}]');
select pg_temp.must_be('What stands apart', (select jsonb_object_agg(a->>'kind', a - 'kind') from answer, jsonb_array_elements(costs->'apart') a), '{
  "no_number":{"tag":"msg_sales","orders":1,"orders_asked":1,"confirmed":0,"unreached":0,"canceled":0,"value":60,"confirmed_value":0},
  "no_spend":{"tag":"999000000000000003","orders":1,"orders_asked":1,"confirmed":0,"unreached":0,"canceled":0,"value":80,"confirmed_value":0},
  "unknown":{"tag":"999999999999999999","orders":1,"orders_asked":1,"confirmed":1,"unreached":0,"canceled":0,"value":9000,"confirmed_value":9000}}');
-- Every day of the period is there. Each: spend, Meta's count, orders, confirmed, value.
select pg_temp.must_be('The days',
  (select jsonb_object_agg(d->>'day', jsonb_build_array(d->'spend', d->'meta_orders', d->'orders', d->'confirmed', d->'value')) from answer, jsonb_array_elements(costs->'days') d), '{
  "2031-12-05":[0,0,1,0,70], "2031-12-06":[150,null,1,0,100], "2031-12-07":[0,4,0,0,0], "2031-12-08":[0,0,0,0,0],
  "2031-12-09":[200,3,3,2,900], "2031-12-10":[0,1,3,0,640], "2031-12-11":[0,0,0,0,0]}');
select pg_temp.must_be('An account never read',
  public.phx_satoslim_ad_costs('2031-12-05', '2031-12-12', array['check-A', 'check-C'], '2031-12-08') - 'other_orders',
  '{"held_from":null,"held_to":null,"from":null,"to":null,"campaigns":[],"apart":[],"days":[]}');

-- ── The weeks by place and by age, and the comparison ────────────────────────────────────────────

select pg_temp.must_be('An account whose weeks were never read',
  (select jsonb_build_array(c->'week_from', c->'week_to', c->'parts', c->'days_from', c->'days_to')
   from public.phx_satoslim_ad_compare(array['check-A', 'check-B']) c),
  '[null, null, [], "2031-12-01", "2031-12-11"]');

-- check-A is held for three weeks and check-B for two of them, so only those two are compared.
select public.phx_satoslim_ad_splits_save('check-A', '2031-12-01', '2031-12-15', '2031-12-15 10:00Z', '[
  {"split":"place","part":"facebook","week":"2031-12-01","spend":999,"meta_orders":99},
  {"split":"place","part":"facebook","week":"2031-12-08","spend":100,"meta_orders":2},
  {"split":"place","part":"threads","week":"2031-12-15","spend":5,"meta_orders":0},
  {"split":"place","part":"facebook","week":"2031-12-22","spend":7,"meta_orders":0}]');
select pg_temp.must_be('The weeks while one account is not read yet',
  (select jsonb_build_array(c->'week_from', c->'week_to', c->'parts') from public.phx_satoslim_ad_compare(array['check-A', 'check-B']) c), '[null, null, []]');
select public.phx_satoslim_ad_splits_save('check-B', '2031-12-01', '2031-12-08', '2031-12-15 11:00Z', '[
  {"split":"place","part":"facebook","week":"2031-12-08","spend":30,"meta_orders":1},
  {"split":"people","part":"female|25-34","week":"2031-12-08","spend":30,"meta_orders":1}]');
-- The first week again: replaced, and the later ones stay. A week outside the ones asked for (22 Dec, above) is never saved.
select pg_temp.must_be('The rows saved', to_jsonb(public.phx_satoslim_ad_splits_save('check-A', '2031-12-01', '2031-12-01', '2031-12-15 12:00Z', '[
  {"split":"place","part":"facebook","week":"2031-12-01","spend":50,"meta_orders":3}]')), '1');
select pg_temp.must_be('The weeks held of check-A',
  (select jsonb_build_array(a.splits_from, a.splits_to, a.splits_error, (select count(*) from public.satoslim_ad_spend_splits s where s.account_id = 'check-A'))
   from public.satoslim_ad_spend_accounts a where a.account_id = 'check-A'),
  '["2031-12-01", "2031-12-15", null, 3]');

do $$
begin
  perform public.phx_satoslim_ad_splits_save('check-A', '2031-12-29', '2031-12-29', now(), '[]');
  raise exception 'A save that leaves a week unread was taken';
exception when others then
  if sqlerrm not like '%would leave a gap beside the weeks held%' then raise; end if;
end $$;
do $$
begin
  perform public.phx_satoslim_ad_splits_save('check-A', '2031-12-15', '2031-12-16', now(), '[]');
  raise exception 'A range that does not start and end on a Monday was taken';
exception when others then
  if sqlerrm not like '%are not a range of Mondays%' then raise; end if;
end $$;

create temp table compared on commit drop as select public.phx_satoslim_ad_compare(array['check-A', 'check-B']) as c;
-- Each account apart. Each: account, split, part, week, spend, orders.
select pg_temp.must_be('The weeks compared',
  (select jsonb_build_array(c->'week_from', c->'week_to', (select jsonb_agg(jsonb_build_array(p->'account_id', p->'split', p->'part', p->'week', p->'spend', p->'orders'))
    from jsonb_array_elements(c->'parts') p)) from compared), '["2031-12-01", "2031-12-08", [
  ["check-B", "people", "female|25-34", "2031-12-08", 30, 1],
  ["check-A", "place", "facebook", "2031-12-01", 50, 3], ["check-A", "place", "facebook", "2031-12-08", 100, 2],
  ["check-B", "place", "facebook", "2031-12-08", 30, 1]]]');
-- Every campaign by its weeks, to the last day both accounts hold (11 Dec), under its newest name; a week with a day whose
-- orders were never read has no count. Each: campaign, account, name, last spent on, week, spend, orders.
select pg_temp.must_be('The campaigns compared',
  (select jsonb_agg(jsonb_build_array(right(p->>'campaign_id', 1), p->'account_id', p->'name', p->'last_spent_on', p->'week', p->'spend', p->'orders'))
   from compared, jsonb_array_elements(c->'campaigns') p), '[
  ["1", "check-A", "New name", "2031-12-12", "2031-12-01", 100, 2], ["1", "check-A", "New name", "2031-12-12", "2031-12-08", 200, 3],
  ["2", "check-B", "Second", "2031-12-06", "2031-12-01", 50, null],
  ["3", "check-A", "Ended", "2031-12-02", "2031-12-01", 40, 0]]');

-- ── TikTok: spend and orders meet on the campaign's NAME ─────────────────────────────────────────

delete from public.satoslim_tiktok_spend_days where true;
delete from public.satoslim_tiktok_spend_state where true;
select pg_temp.must_be('TikTok before anything is held', public.phx_satoslim_tiktok_costs('2031-12-05', '2031-12-14', '2031-12-08') - 'other_orders',
  '{"held_from":null,"held_to":null,"from":null,"to":null,"campaigns":[],"apart":[],"days":[]}');
-- A report file first: no campaign numbers.
select public.phx_satoslim_tiktok_spend_save('2031-12-01', '2031-12-10', 'report', '2031-12-10 10:00Z', null, 'tiktok.xlsx', '[
  {"campaign_id":"name:dark ad ola","day":"2031-12-06","campaign_name":"Dark ad  Ola","spend":100},
  {"campaign_id":"name:dark ad ola","day":"2031-12-09","campaign_name":"Dark ad Ola","spend":999},
  {"campaign_id":"name:ended","day":"2031-12-02","campaign_name":"Ended","spend":40},
  {"campaign_id":"name:ended","day":"2031-12-20","campaign_name":"Outside","spend":7}]');
-- Then TikTok itself, over the newest days: two campaigns share a name, and one is renamed between two reads.
select public.phx_satoslim_tiktok_spend_save('2031-12-08', '2031-12-12', 'tiktok', '2031-12-12 09:00Z', 'Africa/Cairo', null, '[
  {"campaign_id":"7001","day":"2031-12-09","campaign_name":"dark ad ola","spend":200},
  {"campaign_id":"7001","day":"2031-12-12","campaign_name":"dark ad ola","spend":0},
  {"campaign_id":"7002","day":"2031-12-10","campaign_name":"Dark Ad Ola ","spend":30},
  {"campaign_id":"7003","day":"2031-12-10","campaign_name":"Old name","spend":50}]');
select pg_temp.must_be('The TikTok rows saved', to_jsonb(public.phx_satoslim_tiktok_spend_save('2031-12-10', '2031-12-12', 'tiktok', '2031-12-12 10:00Z', 'Africa/Cairo', null, '[
  {"campaign_id":"7001","day":"2031-12-12","campaign_name":"dark ad ola","spend":0},
  {"campaign_id":"7002","day":"2031-12-10","campaign_name":"Dark Ad Ola ","spend":30},
  {"campaign_id":"7003","day":"2031-12-10","campaign_name":"New name","spend":60},
  {"campaign_id":"7003","day":"2031-12-11","campaign_name":"New name","spend":5}]')), '4');
do $$
begin
  perform public.phx_satoslim_tiktok_spend_save('2031-12-14', '2031-12-15', 'tiktok', now(), null, null, '[]');
  raise exception 'A TikTok save that leaves a day unread was taken';
exception when others then
  if sqlerrm not like '%would leave a gap beside the days held%' then raise; end if;
end $$;
select pg_temp.must_be('What is held of TikTok', (select to_jsonb(s) - 'id' from public.satoslim_tiktok_spend_state s), '{
  "held_from":"2031-12-01","held_to":"2031-12-12","time_zone":"Africa/Cairo","last_run_at":"2031-12-12T10:00:00+00:00","last_read_at":"2031-12-12T10:00:00+00:00",
  "last_error":null,"report_name":"tiktok.xlsx","report_loaded_at":"2031-12-10T10:00:00+00:00"}');

create temp table made_tiktok (order_number int, id uuid default gen_random_uuid(), ordered_at timestamptz, status text, source text, tag text, value int, chat text) on commit drop;
insert into made_tiktok (order_number, ordered_at, status, source, tag, value, chat) values
  (2147000021, '2031-12-06 10:00Z', 'confirmed', 'TikTok',   'dark ad ola',     100, null),       -- before buyers were asked
  (2147000022, '2031-12-09 10:00Z', 'confirmed', 'TikTok',   ' Dark  Ad OLA',   200, 'done'),     -- other spaces and capitals
  (2147000023, '2031-12-10 10:00Z', 'pending',   'TikTok',   'old name',        300, null),       -- the name its campaign had that day
  (2147000024, '2031-12-11 10:00Z', 'pending',   'TikTok',   'New name',        400, 'sent'),     -- and the one it has now
  (2147000025, '2031-12-10 10:00Z', 'pending',   'TikTok',   'ended',           80, 'sent'),      -- its campaign spent nothing in these days
  (2147000026, '2031-12-10 10:00Z', 'pending',   'TikTok',   'Sales2031',       90, 'sent'),      -- a name the spend does not know
  (2147000027, '2031-12-10 10:00Z', 'pending',   'TikTok',   null,              60, 'sent'),      -- no name on the link
  (2147000028, '2031-12-10 10:00Z', 'canceled',  'TikTok',   'dark ad ola',     9000, 'done'),
  (2147000029, '2031-12-10 10:00Z', 'pending',   'Facebook', 'dark ad ola',     9000, null);      -- not from TikTok, whatever its link says
insert into public.satoslim_online_orders (easy_orders_id, order_number, ordered_at, status, traffic_source, utm_campaign, products_value)
  select id, order_number, ordered_at, status, source, tag, value from made_tiktok;
insert into public.satoslim_whatsapp_conversations (easy_orders_id, status, template_sent_at, answers)
  select id, chat, ordered_at, '{}'::jsonb from made_tiktok where chat is not null;

create temp table tiktok on commit drop as select public.phx_satoslim_tiktok_costs('2031-12-05', '2031-12-14', '2031-12-08') as costs;
-- The other orders: eleven live ones of Meta's part above, and the last one here.
select pg_temp.must_be('TikTok''s period', (select costs - 'campaigns' - 'apart' - 'days' from tiktok),
  '{"held_from":"2031-12-01","held_to":"2031-12-12","from":"2031-12-05","to":"2031-12-12","other_orders":12}');
select pg_temp.must_be('TikTok''s campaigns', (select costs->'campaigns' from tiktok), '[
  {"campaign_id":"dark ad ola","campaign_name":"dark ad ola","campaigns_of_name":2,"first_day":"2031-12-06","last_day":"2031-12-10","last_spent_on":"2031-12-10",
   "spend":330,"spend_asked":230,"orders":2,"orders_asked":1,"confirmed":1,"unreached":0,"canceled":1,"value":300,"confirmed_value":200},
  {"campaign_id":"old name","campaign_name":"Old name","campaigns_of_name":1,"first_day":"2031-12-10","last_day":"2031-12-10","last_spent_on":"2031-12-10",
   "spend":60,"spend_asked":60,"orders":1,"orders_asked":1,"confirmed":0,"unreached":1,"canceled":0,"value":300,"confirmed_value":0},
  {"campaign_id":"new name","campaign_name":"New name","campaigns_of_name":1,"first_day":"2031-12-11","last_day":"2031-12-11","last_spent_on":"2031-12-11",
   "spend":5,"spend_asked":5,"orders":1,"orders_asked":1,"confirmed":0,"unreached":0,"canceled":0,"value":400,"confirmed_value":0}]');
select pg_temp.must_be('What stands apart on TikTok', (select jsonb_object_agg(a->>'kind', jsonb_build_array(a->'tag', a->'orders', a->'value')) from tiktok, jsonb_array_elements(costs->'apart') a),
  '{"no_spend":["ended",1,80],"unknown":["Sales2031",1,90],"no_number":[null,1,60]}');
-- Each: spend, orders, confirmed, value. The order whose cost is not known is in no day.
select pg_temp.must_be('TikTok''s days',
  (select jsonb_object_agg(d->>'day', jsonb_build_array(d->'spend', d->'orders', d->'confirmed', d->'value')) from tiktok, jsonb_array_elements(costs->'days') d), '{
  "2031-12-05":[0,0,0,0], "2031-12-06":[100,1,0,100], "2031-12-07":[0,0,0,0], "2031-12-08":[0,0,0,0],
  "2031-12-09":[200,1,1,200], "2031-12-10":[90,3,0,440], "2031-12-11":[5,1,0,400], "2031-12-12":[0,0,0,0]}');

-- ── Who may run them ─────────────────────────────────────────────────────────────────────────────

select pg_temp.must_be('Who may run ' || f.oid::regprocedure::text,
  (select jsonb_object_agg(r, has_function_privilege(r, f.oid, 'execute')) from unnest(array['anon', 'authenticated', 'service_role']) r),
  '{"anon":false,"authenticated":false,"service_role":true}')
from pg_proc f where f.proname in ('phx_satoslim_ad_costs', 'phx_satoslim_ad_orders', 'phx_satoslim_ad_spend_save', 'phx_satoslim_ad_splits_save', 'phx_satoslim_ad_compare', 'phx_satoslim_tiktok_spend_save', 'phx_satoslim_tiktok_costs');
select pg_temp.must_be('Who may read ' || t, (select jsonb_object_agg(r, has_table_privilege(r, 'public.' || t, 'select')) from unnest(array['anon', 'authenticated', 'service_role']) r),
  '{"anon":false,"authenticated":false,"service_role":true}')
from unnest(array['satoslim_ad_spend_accounts', 'satoslim_ad_spend_days', 'satoslim_ad_spend_splits', 'satoslim_tiktok_spend_days', 'satoslim_tiktok_spend_state']) t;

rollback;

select 'every figure is right' as result,
  (select count(*) from public.satoslim_ad_spend_accounts where account_id like 'check-%') + (select count(*) from public.satoslim_ad_spend_splits where account_id like 'check-%') + (select count(*) from public.satoslim_online_orders where order_number > 2147000000) as left_behind;
