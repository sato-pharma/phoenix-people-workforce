-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Production Planner — Royafloxacin 750 mg at EGPI: EGPI's own formula, no loss, a temporary foil.
--
-- WHAT THIS CHANGES, on ROYAFLOXACIN_750_EGPI only:
--   1. The formula from EGPI's paper (R&D, Dr. Mostafa Taher), milligrams a tablet:
--      core 768.67 levofloxacin hemihydrate + 13.71 + 141.25 + 100.62 + 18 + 2.75 + 55 = 1,100;
--      coat 11.132 + 8.074 + 2.53 + 7.876 + 2.244 + 1.056 + 2.2 = 35.112; tablet 1,135.112.
--      Levofloxacin moves from 768.75, which was derived from the 500 mg paper, to the paper's 768.67.
--      HPMC E15 is on the paper twice (18 mg binder, 11.132 mg coat) and is ONE material, so it is one
--      line of 29.132 mg. Ethanol 96%, isopropyl alcohol and water are Q.S. and evaporate: linked as
--      EGPI's, no line, like every solvent in this module.
--   2. Sato brings the levofloxacin, the box, the leaflet and the foil; EGPI brings the rest.
--   3. Every line carries overage 0, so nothing is added until a batch is produced and EGPI's balance
--      is read. The paper's own 50% extra coat ("to compensate loss during large scale") is a loss
--      too, so it is recorded in the note and not counted.
--   4. The foil: 0.5 g a box, TEMPORARY. It is the 500 mg's figure (5 kg per 10,000 strips of 5) on a
--      box of 5 tablets. EGPI's own figure replaces it from the Settings tab.
--   5. The shown tablet weight becomes the paper's 1,135.112 mg. The batch does not move:
--      100 kg / 1,135.112 mg = 88,097 tablets, whole boxes of 5: 88,095 = 17,619 boxes.
--
-- WHY: owner, 2026-12-23, sending the paper: "احنا كساتو بنجيب بس الاكتف … الباكس وبامفلت … الالومنيوم
-- فويل، بس ما بنجيبش حاجه تاني. الباقي المصنع هو اللي بيجيبه" · "هنحسب نسبه الهالك بعد الانتاج مش دلوقتي"
-- · "دخل لي برضو 750 … نفس استهلاك الالومنيوم دلوقتي، ونبقى نظبطه لما يبعتوا".
--
-- ROLLBACK (by hand, in this order):
--   delete from public.prodplan_compositions c using public.prodplan_products p
--     where c.product_id = p.id and p.code = 'ROYAFLOXACIN_750_EGPI' and c.effective_from = date '2026-12-23';
--   update public.prodplan_compositions c set effective_to = null from public.prodplan_products p
--     where c.product_id = p.id and p.code = 'ROYAFLOXACIN_750_EGPI' and c.effective_from = date '2026-12-22';
--   delete from public.prodplan_product_materials l using public.prodplan_products p, public.prodplan_materials m
--     where l.product_id = p.id and l.material_id = m.id and p.code = 'ROYAFLOXACIN_750_EGPI'
--       and l.sort_order between 20 and 155;
--   delete from public.prodplan_materials where code in ('MCC_PH101', 'CROSPOVIDONE',
--     'SODIUM_STEARYL_FUMARATE', 'TWEEN_80', 'ISOPROPYL_ALCOHOL');
--   update public.prodplan_products set unit_weight_display = 1135.11 where code = 'ROYAFLOXACIN_750_EGPI';
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Neither destructive nor bulk: one product's formula; three lines closed, never deleted.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

begin;

-- ── 1. The five materials no product used yet ───────────────────────────────────────────────────
insert into public.prodplan_materials (
  code, name_ar, name_en, unit_kind, base_unit, display_unit, base_per_display,
  is_imported, lead_time_days, sort_order, notes
)
values
  ('MCC_PH101', 'سليلوز دقيق التبلور (PH 101)', 'Microcrystalline cellulose (Avicel PH 101)', 'mass', 'g', 'kg', 1000, false, null, 865,
   'Filler. A different grade from PH 102, so it is its own material.'),
  ('CROSPOVIDONE', 'كروسبوفيدون', 'Crospovidone', 'mass', 'g', 'kg', 1000, false, null, 870, 'Disintegrant.'),
  ('SODIUM_STEARYL_FUMARATE', 'صوديوم ستياريل فيومارات', 'Sodium stearyl fumarate', 'mass', 'g', 'kg', 1000, false, null, 875, 'Lubricant.'),
  ('TWEEN_80', 'توين 80', 'Tween 80 (polysorbate 80)', 'mass', 'g', 'kg', 1000, false, null, 880, 'In the film coat.'),
  ('ISOPROPYL_ALCOHOL', 'كحول أيزوبروبيلي', 'Isopropyl alcohol', 'mass', 'g', 'kg', 1000, false, null, 885,
   'Coating solvent. NO composition row on purpose: Q.S, and it evaporates during processing.')
on conflict (code) do nothing;

-- ── 2. What EGPI's paper lists, linked to the product ───────────────────────────────────────────
-- Only a material with no formula line names its supplier here: a line in force always wins.
insert into public.prodplan_product_materials (product_id, material_id, sort_order, supplier)
select p.id, m.id, v.sort_order, v.supplier
from public.prodplan_products p
join (values
  ('MCC_PH101', 20, null::text),
  ('MCC_PH102', 30, null::text),
  ('CROSPOVIDONE', 40, null::text),
  ('HPMC_E15', 50, null::text),
  ('AEROSIL_200', 60, null::text),
  ('SODIUM_STEARYL_FUMARATE', 70, null::text),
  ('ETHYL_ALCOHOL', 80, 'factory'::text),
  ('PURIFIED_WATER', 90, 'factory'::text),
  ('HPMC_E5', 100, null::text),
  ('PEG_6000', 110, null::text),
  ('TITANIUM_DIOXIDE', 120, null::text),
  ('TALC_PURIFIED', 130, null::text),
  ('QUINOLINE_YELLOW_E104', 140, null::text),
  ('TWEEN_80', 150, null::text),
  ('ISOPROPYL_ALCOHOL', 155, 'factory'::text)
) as v(code, sort_order, supplier) on true
join public.prodplan_materials m on m.code = v.code
where p.code = 'ROYAFLOXACIN_750_EGPI'
on conflict (product_id, material_id) do nothing;

-- ── 3. The three lines of 22 December close, and the whole formula opens with no loss ───────────
update public.prodplan_compositions c
set effective_to = date '2026-12-23',
    updated_at = now()
from public.prodplan_products p
where c.product_id = p.id
  and p.code = 'ROYAFLOXACIN_750_EGPI'
  and c.effective_from = date '2026-12-22'
  and c.effective_to is null;

insert into public.prodplan_compositions (
  product_id, material_id, unit_kind, basis, qty_per_basis, supplier, overage_pct, effective_from, notes
)
select p.id, m.id, m.unit_kind, v.basis, v.qty, v.supplier, 0, date '2026-12-23', v.note
from public.prodplan_products p
join (values
  ('LEVOFLOXACIN_HEMIHYDRATE',     'per_dose', 0.768670, 'sato',    '768.67 mg per tablet — the active, equal to 750 mg of levofloxacin (EGPI''s paper)'),
  ('MCC_PH101',                    'per_dose', 0.013710, 'factory', '13.71 mg per tablet — filler'),
  ('MCC_PH102',                    'per_dose', 0.141250, 'factory', '141.25 mg per tablet — filler'),
  ('CROSPOVIDONE',                 'per_dose', 0.100620, 'factory', '100.62 mg per tablet — disintegrant'),
  ('HPMC_E15',                     'per_dose', 0.029132, 'factory', '29.132 mg per tablet — 18 mg binder in the core and 11.132 mg in the coat. EGPI adds 50% to the coat part for loss: not counted'),
  ('AEROSIL_200',                  'per_dose', 0.002750, 'factory', '2.75 mg per tablet — glidant'),
  ('SODIUM_STEARYL_FUMARATE',      'per_dose', 0.055000, 'factory', '55 mg per tablet — lubricant'),
  ('HPMC_E5',                      'per_dose', 0.008074, 'factory', '8.074 mg per tablet — coat. EGPI adds 50% for loss: not counted'),
  ('PEG_6000',                     'per_dose', 0.002530, 'factory', '2.53 mg per tablet — coat. EGPI adds 50% for loss: not counted'),
  ('TITANIUM_DIOXIDE',             'per_dose', 0.007876, 'factory', '7.876 mg per tablet — coat. EGPI adds 50% for loss: not counted'),
  ('TALC_PURIFIED',                'per_dose', 0.002244, 'factory', '2.244 mg per tablet — coat. EGPI adds 50% for loss: not counted'),
  ('QUINOLINE_YELLOW_E104',        'per_dose', 0.001056, 'factory', '1.056 mg per tablet — coat. EGPI adds 50% for loss: not counted'),
  ('TWEEN_80',                     'per_dose', 0.002200, 'factory', '2.2 mg per tablet — coat. EGPI adds 50% for loss: not counted'),
  ('BLISTER_ALU_ROYAFLOXACIN_750', 'per_box',  0.500000, 'sato',    'TEMPORARY: the 500 mg''s 0.5 g a strip of 5 tablets, on a box of 5. EGPI''s own figure replaces it (owner, 2026-12-23)'),
  ('BOX_ROYAFLOXACIN_750_5',       'per_box',  1.000000, 'sato',    'One box per 5 tablets'),
  ('LEAFLET_ROYAFLOXACIN_750',     'per_box',  1.000000, 'sato',    'One leaflet per box')
) as v(code, basis, qty, supplier, note) on true
join public.prodplan_materials m on m.code = v.code
where p.code = 'ROYAFLOXACIN_750_EGPI'
on conflict (product_id, material_id, effective_from) do nothing;

-- ── 4. The tablet's shown weight, and the two notes the paper replaces ──────────────────────────
update public.prodplan_products
set unit_weight_display = 1135.112,
    notes = 'Film-coated tablet, levofloxacin 750 mg, made at EGPI for Sato Pharma. One batch is 100 kg in total; the coated tablet is 1,135.112 mg and its core 1,100 mg (EGPI''s paper, owner 2026-12-23). 100 kg / 1,135.112 mg = 88,097 tablets, kept to whole boxes of 5: 88,095 tablets = 17,619 boxes. The engine counts at the 750 mg of levofloxacin a tablet carries; no quantity depends on the kilograms. Sato brings the levofloxacin, the aluminium foil, the boxes and the leaflets; EGPI brings and charges the rest. No loss is added until a batch is produced and EGPI''s balance is read. The foil figure is temporary. No free sample and no strip count are recorded yet.',
    updated_at = now()
where code = 'ROYAFLOXACIN_750_EGPI';

update public.prodplan_materials
set notes = 'Sato supplies it. Bought by the kilogram. Its amount is temporary, taken from the 500 mg foil, until EGPI sends its own (owner, 2026-12-23).',
    updated_at = now()
where code = 'BLISTER_ALU_ROYAFLOXACIN_750';

commit;
