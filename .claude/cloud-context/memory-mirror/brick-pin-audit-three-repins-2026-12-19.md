---
name: brick-pin-audit-three-repins-2026-12-19
description: "19 Dec 2026 'Check all brick pins': every in-force brick pin tested; 3 were misfiling validated places (Tala, Hadayek El Ahram, Damanhour–Shubrakhit) and were re-pinned on production on the owner's multiple-choice answer; 153 places refiled"
metadata:
  node_type: memory
  type: project
  originSessionId: 35a9372a-02f7-4bd8-bf17-e0e85f03e17b
  modified: 2026-12-19T18:30:28.206Z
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
- Trade-off he accepted at first: the 26 Shubrakhit clinics filed under الرحمانيه. **Resolved the same evening by the split below.**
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

**Stale bricks refiled, same evening** (owner: "Refile the 197 places"): 197 active real places held a brick that today's rule would file differently, mostly because a neighbouring pin was corrected on 27 Oct after the capture. A place's brick is written only by `resolvePinGeography`, so no hand choice was being overwritten. The place trigger fires on status, lat and lon only.
- **175 were refiled.** Backups: `phoenix_crm_backup_20261219.stale_refile_places_pre` and `stale_refile_plan`.
- Main groups: 29 Fayoum-city clinics إطسا → مدينة الفيوم · 26 Sinnuris-town clinics سنهور → سنورس - فيوم · 15 superseded مدينة قنا - قنا 2 → مدينة قنا B209B-4 · 8 October clinics الهرم → مدينة 6 أكتوبر · the rest are Cairo, Giza and Minya neighbourhood swaps under 1.5 km.
- **Left on purpose: 22.**
  - 21 Qena city clinics of the Qena 1 seats (B209-1, superseded by Qena 2's B209B-4). The rule would put them under the village brick الأشراف, because Qena city's brick now sits in area UE8, not UE7. That is a master-data question, his. 🔴 **His answer, 19 Dec: "Leave them as they are"** — they stay on B209-1, never refile them and never re-raise them.
  - 1 Qus clinic, a dead heat: 8.57 km from قوص, 8.56 km from نقادة.
- **A fourth faulty pin, re-pinned the same evening** (owner: "Re-pin Sinnuris"):
  - سنورس - فيوم B125-10 (geo_locations id 1388) moved from 29.37392, 30.86604 (the 27 Oct pharmacy median, 3.5 km south of the town) to Google's Sinnuris, 29.4055739, 30.8660436.
  - A dry run changed no place's brick. The 30 places' distances were recomputed: median 3.95 → 0.44 km, max 0.82.
  - 229 shop candidates and 31 failed shop verdicts were deleted for a fresh search; the 9 `located` shops were kept.
  - Backups `sinnuris_pin_pre`, `sinnuris_places_pre`, `sinnuris_shop_candidates_pre`, `sinnuris_shop_locations_pre`.
  - The stale-brick re-check still reads only the 22 left on purpose.
  - Sanhour's pin (29.410011, 30.761438) is right: Google's Sanhur is at 29.4063953, 30.7701914.

**دمنهور شبراخيت split into two bricks, same evening** (owner: "Split دمنهور شبراخيت into two bricks"; his picks: "Jan–Jun + December" and "Rename to دمنهور"):
- New brick **B182-5 شبراخيت** in block B182 (area AB4 Behira 1, region AB). Added through `addSingleMasterRow`; its pin (geo_locations `brick_centroid` B182-5) is Google's Shubrakhit, 31.0282981, 30.7129784.
- **B182-1 renamed دمنهور** in place (`updateSingleMasterRow`). Its description stays "دمنهور شبراخيت", and the alias "دمنهور شبراخيت" → B182-1 is kept, so sheets that write the old name still resolve. Aliases شبراخيت (5968) and شبرا خيت (7305) now point at B182-5.
- **239 customer-map rows** moved: every active B182-1 row whose address or name says شبرا خ, minus 8 that also say دمنه. `mapped_by = owner-split-shubrakhit-2026-12-19`; their confidence was kept. The 535 rows naming neither town (mostly Damanhour villages) stayed on B182-1.
- **History:** `healAddressCorrectionHistory` re-pointed 644 rows in 15 files, all of 2025-01, 2025-08 and 2026-01 to 06, onto B182-5. July–November are locked, so their 367 rows stay on B182-1, as published. No row changed area, so no rep's sales or target moved.
- **Phoenix CRM:** the 26 Shubrakhit clinics went from الرحمانيه to B182-5, each under 1 km from the pin. The 93 B182-1 places' brick name now reads دمنهور. 6 shop locations and 67 shop candidates were re-keyed to B182-5 in place, not deleted: they had already been searched from Shubrakhit's centre.
- `TOWNS_OF_ONE_BRICK["B182-1"]` in `distributor-shop-location.ts` is now harmless: B182-1's pin is Damanhour, and the 8 both-town rows are still split by town. It can be removed in a later PR; that is not needed.
- Backups in `phoenix_crm_backup_20261219`: `split_map_pre`, `split_move_plan`, `split_brick_pre`, `split_aliases_pre`, `split_places_pre`, `split_place_plan`, `split_shop_locations_pre`, `split_shop_candidates_pre`, `split_import_rows_pre`.
