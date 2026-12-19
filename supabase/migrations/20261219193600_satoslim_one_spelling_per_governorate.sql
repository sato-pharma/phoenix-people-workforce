-- satoslim_one_spelling_per_governorate
--
-- WHAT THIS CHANGES: satoslim_online_orders.governorate, on the rows whose WHOLE governorate is another spelling of a
--   governorate the store spells one way (Cairo / القاهره → القاهرة, the English names of September 2025, الاسكندرية,
--   الاسمعيلية, اسيوط, اسوان …). About 1,480 rows on 19 Dec 2026. Nothing else on the row changes. An address typed
--   into the field is left as written (the match is on the whole name only).
-- WHY: the 19 Dec 2026 Satoslim audit — "Since the store opened" showed one governorate as two or three lines.
--   src/lib/satoslim-orders/normalize.ts (SATOSLIM_GOVERNORATE_SPELLINGS) holds the same list, so a re-read of an
--   old order keeps the store's spelling.
-- ROLLBACK: update public.satoslim_online_orders o set governorate = b.governorate
--   from satoslim_backup_20261219.governorate_spellings b where b.easy_orders_id = o.easy_orders_id;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Announced to the owner in plain words before it was applied (19 Dec 2026).

begin;

create schema if not exists satoslim_backup_20261219;
revoke all on schema satoslim_backup_20261219 from public, anon, authenticated;

create temporary table satoslim_spellings (spelled text primary key, store text not null) on commit drop;
insert into satoslim_spellings (spelled, store) values
  ('Alexandria', 'الإسكندرية'),
  ('Aswan', 'أسوان'),
  ('Assuit', 'أسيوط'),
  ('Bani Suif', 'بني سويف'),
  ('Behira', 'البحيرة'),
  ('Cairo', 'القاهرة'),
  ('Dakahlia', 'الدقهلية'),
  ('Damietta', 'دمياط'),
  ('El Kalioubia', 'القليوبية'),
  ('Fayoum', 'الفيوم'),
  ('Gharbia', 'الغربية'),
  ('Giza', 'الجيزة'),
  ('Ismailia', 'الإسماعيلية'),
  ('Kafr Alsheikh', 'كفر الشيخ'),
  ('Luxor', 'الأقصر'),
  ('Matrouh', 'مطروح'),
  ('Menya', 'المنيا'),
  ('Monufia', 'المنوفية'),
  ('New Valley', 'الوادي الجديد'),
  ('North Sinai', 'شمال سيناء'),
  ('Port Said', 'بورسعيد'),
  ('Qena', 'قنا'),
  ('Red Sea', 'البحر الأحمر'),
  ('Sharqia', 'الشرقية'),
  ('Sohag', 'سوهاج'),
  ('South Sinai', 'جنوب سيناء'),
  ('Suez', 'السويس'),
  ('اسكندريه', 'الإسكندرية'),
  ('اسوان', 'أسوان'),
  ('اسيوط', 'أسيوط'),
  ('الاسكندرية', 'الإسكندرية'),
  ('الاسكندريه', 'الإسكندرية'),
  ('الاسمعيلية', 'الإسماعيلية'),
  ('الدقهليه', 'الدقهلية'),
  ('الشرقيه', 'الشرقية'),
  ('القاهره', 'القاهرة');

-- The pre-image: every row this rewrites, with the spelling it had.
create table if not exists satoslim_backup_20261219.governorate_spellings as
  select o.easy_orders_id, o.governorate
  from public.satoslim_online_orders o
  join satoslim_spellings s on s.spelled = btrim(o.governorate);

update public.satoslim_online_orders o
   set governorate = s.store
  from satoslim_spellings s
 where s.spelled = btrim(o.governorate);

commit;
