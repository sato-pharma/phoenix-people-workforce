-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Production Planner — a formula line can count every box, the free sample's own box included.
--
-- WHAT: adds 'per_any_box' to the two basis CHECKs (formula lines and committed plan lines). It
-- counts the saleable boxes plus the sample boxes. 'per_box' leaves the sample boxes out when a
-- sample wears its own box, and one material can hold only one line in force on a product, so a
-- leaflet that goes in both boxes could not be written down.
--
-- WHY: the review of Royafloxacin 500 at EGPI, forwarded by the owner on 2026-12-23: "في السامبل كمان
-- أنا بحتاج 1 بوكس 1 بامفلت، وهو بيبقى فيها 1 ستريب فيه 2 تابلت بس".
--
-- 🔴 No row uses the new value here. The code that counts it must be live first: the leaflet's line is
-- then changed through the planner's own save (docs/owner-operations-recipes.md).
--
-- ROLLBACK: the same two statements without 'per_any_box', once no row uses it.
-- Widening a CHECK only: no row is read or changed.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

begin;

alter table public.prodplan_compositions drop constraint if exists prodplan_compositions_basis_check;
alter table public.prodplan_compositions add constraint prodplan_compositions_basis_check
  check (basis = any (array[
    'per_dose'::text, 'per_packaging_set'::text, 'per_good_unit'::text, 'per_sample_unit'::text,
    'per_box'::text, 'per_strip'::text, 'per_any_box'::text
  ]));

alter table public.prodplan_plan_lines drop constraint if exists prodplan_plan_lines_basis_check;
alter table public.prodplan_plan_lines add constraint prodplan_plan_lines_basis_check
  check (snap_basis = any (array[
    'per_dose'::text, 'per_packaging_set'::text, 'per_good_unit'::text, 'per_sample_unit'::text,
    'per_box'::text, 'per_strip'::text, 'per_any_box'::text, 'per_run_measured'::text
  ]));

commit;
