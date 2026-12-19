---
name: brick-pin-audit-three-repins-2026-12-19
description: "19 Dec 2026 'Check all brick pins': every in-force brick pin tested; 3 were misfiling validated places (Tala, Hadayek El Ahram, Damanhour–Shubrakhit) and were re-pinned on production on the owner's multiple-choice answer; 153 places refiled"
metadata:
  node_type: memory
  type: project
  originSessionId: 35a9372a-02f7-4bd8-bf17-e0e85f03e17b
  modified: 2026-12-19T18:09:28.104Z
---

On 19 Dec 2026, about 20:30 Cairo, the owner asked "Check all brick pins" after the Menyet El Nasr fault ([[menyet-el-nasr-brick-pin-was-6km-off-2026-12-19]]). He then answered "All three (Recommended)".

**Method** (read-only, scratchpad `brick-pin-audit.ts` / `brick-pin-sim.ts` in session 35a9372a):
- All 697 in-force bricks were tested against three independent signals: the brick's pharmacy-address geocodes, its `located` sheet shops, and validated places filed more than 3 km from their pin.
- A place counts as misfiled when it sits within 2.5 km of ANOTHER brick's own shop or address cluster.
- Then a dry run re-filed all 9,848 places through the app's own `fileBrickForPoint` (3 km trust radius, 20 km own-area reach), using the candidate pins.

**The three misfiling pins, each confirmed on Google Maps:**
- تلا B201-7: a rep-GPS pin 4.8 km south of Tala. It had **0 places**; 28 Tala clinics were under كفر بتبس B64-19 or دراجيل B66-15.
- حدايق الاهرام B54-40: the pin sat on Haram Street, 6.4 km east of Pyramids Gardens. Hadeer's Hadayek clinics were under ابو رواش B206-2.
- دمنهور شبراخيت B182-1: a rep-GPS pin in Shubrakhit, 23 km from Damanhour. 87 Damanhour clinics (AB4, all three lines) were under الرحمانيه B182-2.

**Done** (guarded transaction via `scripts/apply-sql-file.mjs`):
- New pins are Google's town points: Tala 30.6796628, 30.9447519 · Pyramids Gardens 29.971151, 31.1013542 · Damanhour 31.0424566, 30.4727503.
- 153 places refiled.
- 🔴 **Trade-off he accepted:** the 26 Shubrakhit clinics now file under الرحمانيه. The brick has one pin and two towns, and the only full fix is splitting the brick, which is his master-data call.
- B54-40's 80 shop candidates and 13 failed sheet-shop verdicts were deleted, so the shop queue searches them again around the right pin. This follows the rule in `.claude/rules/phoenix-crm-visit-pharmacy.md`.
- Doctors' pharmacy offers are radius-based, so the refile itself changed no offer.

**Backups**, schema `phoenix_crm_backup_20261219`:
- `brick_pins_pre` (geo_locations ids 4071, 4327, 1582)
- `brick_pin_places_pre`
- `brick_pin_refile_plan`
- `hadayek_shop_candidates_pre`
- `hadayek_shop_locations_pre`

**Off but harmless today (no misfiled place, not changed):**
- كفر الشيخ B199-1: block-centre pin, 4.2 km from its 15 shops.
- الأميريه B184-4: 4.7 km.
- الخصوص B13-17: about 4 km.
- العامرية B152-2: 11 km from 5 of 7 shops, while its addresses agree with the pin.
- Left alone as in [[brick-pins-hand-corrected-2026-10-27]]: عزبة النخل, الخانكه, الأشراف.

**Also seen, not acted on:** 197 places hold a stored brick that today's rule would file differently. The biggest groups are B125-12→B191-3 (29), B125-M1→B125-10 (26), B209-1→B209-3 (21) and B209B-1→B209B-4 (15). These are pins moved since capture, not faulty pins.
