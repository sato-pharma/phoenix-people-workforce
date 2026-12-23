-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Production Planner — Royafloxacin 500 mg at EGPI: 80 kg is the WHOLE batch, and no loss yet.
--
-- WHAT THIS CHANGES, on ROYAFLOXACIN_EGPI only:
--   1. The batch: 160,000 tablets → 119,580 = 11,958 boxes of 10.
--      80 kg / 669 mg = 119,581 tablets, kept to whole boxes. The 80 kg was read as the levofloxacin
--      the batch holds, which asked for 82 kg of it in an 80 kg batch: 160,000 × 669 mg is 107 kg.
--      Levofloxacin is now 119,580 × 512.5 mg = 61.284750 kg a batch, the foil 23,916 strips ×
--      0.5 g = 11.958 kg. The engine still counts at the 500 mg a tablet carries (119,580 × 500 =
--      59,790,000); the 80 kg and the 669 mg stay the two SHOWN weights.
--   2. Every line carries overage 0: the loss is measured after production, from EGPI's balance.
--      The foil's line opened today, so it is corrected in place; the others close and reopen.
--
-- WHY: the review forwarded by the owner on 2026-12-23: "الباتش سايز 80 كيلو، التابلت ويت 669 ملي جرام
-- … محسوبة غلط"; asked, he chose "الـ80 كجم هي الوزن الكلي", which reverses the 160,000 of 22 December.
-- The loss: "واتفقنا هنحسب نسبه الهالك بعد الانتاج مش دلوقتي".
--
-- ROLLBACK (by hand):
--   update public.prodplan_products set run_volume_ml = 80000000 where code = 'ROYAFLOXACIN_EGPI';
--   delete from public.prodplan_compositions c using public.prodplan_products p, public.prodplan_materials m
--     where c.product_id = p.id and c.material_id = m.id and p.code = 'ROYAFLOXACIN_EGPI'
--       and c.effective_from = date '2026-12-23' and m.code <> 'BLISTER_ALU_ROYAFLOXACIN';
--   update public.prodplan_compositions c set effective_to = null
--     from public.prodplan_products p, public.prodplan_materials m
--     where c.product_id = p.id and c.material_id = m.id and p.code = 'ROYAFLOXACIN_EGPI'
--       and c.effective_from = date '2026-11-11' and m.code <> 'BLISTER_ALU_ROYAFLOXACIN';
--   update public.prodplan_compositions c set overage_pct = null
--     from public.prodplan_products p, public.prodplan_materials m
--     where c.product_id = p.id and c.material_id = m.id and p.code = 'ROYAFLOXACIN_EGPI'
--       and c.effective_from = date '2026-12-23' and m.code = 'BLISTER_ALU_ROYAFLOXACIN';
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Neither destructive nor bulk. No plan and no run names this product (read before writing: 0 and 0).
-- ════════════════════════════════════════════════════════════════════════════════════════════════

begin;

-- ── 1. The batch ────────────────────────────────────────────────────────────────────────────────
update public.prodplan_products
set run_volume_ml = 59790000,
    batch_weight_display = 80,
    unit_weight_display = 669,
    notes = 'Film-coated tablet, levofloxacin 500 mg, made at EGPI for Sato Pharma. One batch is 80 kg in total and a tablet weighs 669 mg (owner, 2026-12-23): 119,581 tablets, kept to whole boxes of 10 = 119,580 tablets = 11,958 boxes (2 strips of 5). The engine counts at the 500 mg of levofloxacin a tablet carries; no quantity depends on the kilograms. Levofloxacin hemihydrate 512.5 mg a tablet (61.28 kg a batch); aluminium foil 0.5 g a strip. No loss is added until a batch is produced and EGPI''s balance is read. Only what Sato supplies is listed: levofloxacin, aluminium foil, boxes and leaflets, plus the free sample''s box (1 strip of 2 tablets, with its leaflet).',
    updated_at = now()
where code = 'ROYAFLOXACIN_EGPI';

-- ── 2. No loss on any line ──────────────────────────────────────────────────────────────────────
update public.prodplan_compositions c
set overage_pct = 0,
    updated_at = now()
from public.prodplan_products p, public.prodplan_materials m
where c.product_id = p.id
  and c.material_id = m.id
  and p.code = 'ROYAFLOXACIN_EGPI'
  and m.code = 'BLISTER_ALU_ROYAFLOXACIN'
  and c.effective_from = date '2026-12-23'
  and c.effective_to is null;

insert into public.prodplan_compositions (
  product_id, material_id, unit_kind, basis, qty_per_basis, supplier, overage_pct, effective_from, notes
)
select c.product_id, c.material_id, c.unit_kind, c.basis, c.qty_per_basis, c.supplier, 0, date '2026-12-23', c.notes
from public.prodplan_compositions c
join public.prodplan_products p on p.id = c.product_id
where p.code = 'ROYAFLOXACIN_EGPI'
  and c.effective_from = date '2026-11-11'
  and c.effective_to is null
on conflict (product_id, material_id, effective_from) do nothing;

update public.prodplan_compositions c
set effective_to = date '2026-12-23',
    updated_at = now()
from public.prodplan_products p
where c.product_id = p.id
  and p.code = 'ROYAFLOXACIN_EGPI'
  and c.effective_from = date '2026-11-11'
  and c.effective_to is null;

commit;
