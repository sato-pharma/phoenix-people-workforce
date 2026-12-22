-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Production Planner — Ivyronc opens on no samples, and Royafloxacin 750 mg joins at EGPI.
--
-- WHAT THIS CHANGES:
--   1. IVYRONC: default_sample_units 10,000 → 0. One batch then opens on 12,500 bottles of 100 ml.
--      Samples are still typed in the Samples field whenever an order has them.
--   2. ROYAFLOXACIN_EGPI (500 mg): the note only. 160,000 tablets a batch is confirmed, and the
--      669 mg it shows is the CORE, before the outer coat. No figure that counts moves.
--   3. ROYAFLOXACIN_750_EGPI, a new product on the EGPI store: a 100 kg batch of the 1,135.11 mg
--      coated tablet (core 1,100 mg), 5 tablets to a box.
--      100,000,000 / 1,135.11 = 88,097 tablets, rounded down to whole boxes: 88,095 = 17,619 boxes.
--      dose_ml is an integer capped at 1,000, so neither 1,135.11 nor 1,100 can be stored; the engine
--      counts at the 750 mg of levofloxacin a tablet carries (88,095 × 750 = 66,071,250), exactly as
--      the 500 mg at EGPI counts at 500. The 100 kg and the 1,135.11 mg are the two SHOWN weights.
--      Lines, all Sato's: levofloxacin hemihydrate 768.75 mg a tablet (512.5 × 750 / 500, the same
--      salt factor as the 500 mg paper), one box and one leaflet a box. The foil has no amount, like
--      every Royafloxacin foil since 2026-11-13. The box, the leaflet and the foil are materials of
--      their own: the 500 mg artwork cannot go round a 750 mg tablet.
--
-- WHY: owner, 2026-12-22: "1135.11 mg is Royafloxacin 750 tablet wt, total batch size is 100 kg",
-- "الباتش سايز كله على بعضه 100", core 1,100 mg, "والعلبة 5 أقراص فقط"; on Ivyronc "اعمل حجم الباتشه
-- على 12500 وشيل العينات دي نحطها وقت ما نعوزها"; on the EGPI 500 "بيدي 160,000 ... ده رقم مظبوط".
--
-- ROLLBACK (by hand, in this order):
--   update public.prodplan_products set default_sample_units = 10000 where code = 'IVYRONC';
--   delete from public.prodplan_products where code = 'ROYAFLOXACIN_750_EGPI'; -- cascades lines, links
--   delete from public.prodplan_materials where code in ('BLISTER_ALU_ROYAFLOXACIN_750',
--     'BOX_ROYAFLOXACIN_750_5', 'LEAFLET_ROYAFLOXACIN_750');
--   (the EGPI 500 note is text; the previous one is in 20261111143317)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This is neither destructive nor bulk: two products updated, one product and three materials added.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

begin;

-- ── 1. Ivyronc opens on no samples ──────────────────────────────────────────────────────────────
update public.prodplan_products
set default_sample_units = 0,
    updated_at = now()
where code = 'IVYRONC';

-- ── 2. The EGPI 500 note ────────────────────────────────────────────────────────────────────────
update public.prodplan_products
set notes = 'Film-coated tablet, levofloxacin 500 mg, made at EGPI for Sato Pharma. One batch is 160,000 tablets = 16,000 boxes of 10 (2 strips of 5), confirmed by the owner on 2026-12-22. The 80 kg is the levofloxacin the batch holds (160,000 × 500 mg), so the engine counts at 500 mg a tablet. The 669 mg shown is the tablet CORE, before the outer coat. Levofloxacin hemihydrate 512.5 mg a tablet (82 kg a batch). The aluminium foil has no amount until a batch is recorded. Only what Sato supplies is listed: levofloxacin, aluminium foil, boxes and leaflets, plus the free sample''s box (1 strip of 2 tablets).',
    updated_at = now()
where code = 'ROYAFLOXACIN_EGPI';

-- ── 3. Royafloxacin 750 at EGPI: its own box, leaflet and foil ──────────────────────────────────
insert into public.prodplan_materials (
  code, name_ar, name_en, unit_kind, base_unit, display_unit, base_per_display,
  is_imported, lead_time_days, sort_order, notes
)
values
  ('BLISTER_ALU_ROYAFLOXACIN_750', 'فويل ألومنيوم للشريط — رويافلوكساسين 750', 'Aluminium blister foil — Royafloxacin 750', 'mass', 'g', 'kg', 1000, false, null, 850,
   'Sato supplies it. Bought by the kilogram. NO composition row yet: how much foil a box takes is recorded nowhere. Until it is entered in the Settings tab, or a batch is recorded, the foil has no requirement and never reaches the buy list.'),
  ('BOX_ROYAFLOXACIN_750_5', 'علبة رويافلوكساسين 750 — 5 أقراص', 'Box — Royafloxacin 750, 5 tablets', 'count', 'piece', 'piece', 1, false, null, 855,
   'Royafloxacin 750''s own box, 5 tablets. Sato supplies it. Not interchangeable with the 500 mg box.'),
  ('LEAFLET_ROYAFLOXACIN_750', 'البروشور الداخلي — رويافلوكساسين 750', 'Leaflet — Royafloxacin 750', 'count', 'piece', 'piece', 1, false, null, 860,
   'Royafloxacin 750''s own leaflet. Sato supplies it. One per box.')
on conflict (code) do nothing;

insert into public.prodplan_products (
  code, name_ar, name_en, manufacturer_name, measure_unit,
  run_volume_ml, dose_ml, good_unit_ml, sample_unit_ml, whole_runs_only, units_per_box,
  strips_per_box, default_sample_units, sample_in_own_box, batch_weight_display, unit_weight_display, notes
)
values (
  'ROYAFLOXACIN_750_EGPI',
  'رويافلوكساسين 750 مجم — إي جي بي آي',
  'Royafloxacin 750 mg — EGPI',
  'EGPI',
  'mg',
  66071250, 750, 750, 750, true, 5,
  null, 0, false, 100, 1135.11,
  'Film-coated tablet, levofloxacin 750 mg, made at EGPI for Sato Pharma. One batch is 100 kg in total; the coated tablet is 1,135.11 mg and its core 1,100 mg (owner, 2026-12-22). 100 kg / 1,135.11 mg = 88,097 tablets, kept to whole boxes of 5: 88,095 tablets = 17,619 boxes. The engine counts at the 750 mg of levofloxacin a tablet carries; no quantity depends on the kilograms. Levofloxacin hemihydrate 768.75 mg a tablet, the 500 mg paper''s salt factor. Only what Sato supplies is listed: levofloxacin, aluminium foil, boxes and leaflets. No free sample and no strip count are recorded yet.'
)
on conflict (code) do nothing;

update public.prodplan_products p
set factory_location_id = l.id
from public.prodplan_locations l
where l.code = 'EGPI'
  and p.code = 'ROYAFLOXACIN_750_EGPI'
  and p.factory_location_id is null;

-- Only the foil names a supplier here: it has no formula line, and a line in force always wins.
insert into public.prodplan_product_materials (product_id, material_id, sort_order, supplier)
select p.id, m.id, v.sort_order, v.supplier
from public.prodplan_products p
join (values
  ('LEVOFLOXACIN_HEMIHYDRATE', 10, null::text),
  ('BLISTER_ALU_ROYAFLOXACIN_750', 160, 'sato'::text),
  ('BOX_ROYAFLOXACIN_750_5', 170, null::text),
  ('LEAFLET_ROYAFLOXACIN_750', 180, null::text)
) as v(code, sort_order, supplier) on true
join public.prodplan_materials m on m.code = v.code
where p.code = 'ROYAFLOXACIN_750_EGPI'
on conflict (product_id, material_id) do nothing;

insert into public.prodplan_compositions (
  product_id, material_id, unit_kind, basis, qty_per_basis, supplier, effective_from, notes
)
select p.id, m.id, m.unit_kind, v.basis, v.qty, v.supplier, date '2026-12-22', v.note
from public.prodplan_products p
join (values
  ('LEVOFLOXACIN_HEMIHYDRATE', 'per_dose', 0.768750, 'sato', '768.75 mg per tablet — the active, equal to 750 mg of levofloxacin anhydrous'),
  ('BOX_ROYAFLOXACIN_750_5',   'per_box',  1.000000, 'sato', 'One box per 5 tablets'),
  ('LEAFLET_ROYAFLOXACIN_750', 'per_box',  1.000000, 'sato', 'One leaflet per box')
) as v(code, basis, qty, supplier, note) on true
join public.prodplan_materials m on m.code = v.code
where p.code = 'ROYAFLOXACIN_750_EGPI'
on conflict (product_id, material_id, effective_from) do nothing;

commit;
