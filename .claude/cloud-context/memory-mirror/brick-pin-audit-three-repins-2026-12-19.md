---
name: brick-pin-audit-three-repins-2026-12-19
description: "19 Dec 2026 'Check all brick pins': every in-force brick pin tested; 3 were misfiling validated places (Tala, Hadayek El Ahram, Damanhour–Shubrakhit) and were re-pinned on production on the owner's multiple-choice answer; 153 places refiled"
metadata:
  node_type: memory
  type: project
  originSessionId: 35a9372a-02f7-4bd8-bf17-e0e85f03e17b
  modified: 2026-12-19T22:33:10.670Z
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

**مدينة قنا and كامولا pinned, same evening** (owner: "Pin both bricks", about 21:35 Cairo):
- **Why:** مدينة قنا B209B-4 had no pin row. The filing rule lent it the retired B209B-1 pin, but the shop queue (`phx_distributor_shops_to_search`) needs a real `brick_centroid` row, so Qena city's ~785 sheet shops were never searched. Three bricks held `shared_fallback` copies of Qena city's point: كامولا B167-2, الزينى B218-1 and the retired B209-1. Because of the tie, Qena city clinics filed under كامولا.
- **Done** (guarded transaction):
  - Inserted the B209B-4 pin at Google's Qena, 26.155061, 32.7160121.
  - Moved كامولا (geo id 3554) to Google's Al Awsat Qamoula (Naqada), 25.8091826, 32.7463686. That is where its sheet shops are (اسمنت الاوسط قمولا).
  - Also moved الزينى (geo id 4425) to Google's Az Zayniyyah Qibli (Luxor), 25.7534589, 32.6809182. That is the one place its sheet names. It had 0 places, and without this move the 51 clinics would have filed under الزينى instead of مدينة قنا.
  - **51 places refiled كامولا → مدينة قنا** (all UE8, so no credit moved). B209B-4 now holds 85 places.
- **Left on purpose:** 12 Hegaza (حجازة, Qus, east bank) places on قوص or نقادة. The new Kamula point is 8–10 km away, slightly nearer than قوص, but they are across the Nile in Qus district. A future capture in Hegaza may file under كامولا (same area UE8).
- The queue now returns 785 B209B-4 shops (679 Ibn Sina, 106 Pharma Overseas), at the head of the queue: 118 of its first 200.
- Backups: `qena_pins_pre`, `qena_refile_places_pre` and `qena_refile_plan`. Retired B209-1 keeps its copy (the Qena 1 ruling above).

**أبنود pinned, same evening** (owner: "Pin أبنود"):
- B209B-3 أبنود had no pin row; it borrowed the retired B209-2 pin (26.05098, 32.788653), 0.4 km from the town. A pin row was inserted at Google's Abnud, 26.0472818, 32.7890856 (`google_places`, success). A dry run moved no place: it has 0 clinics.
- Its 22 sheet shops are NOT in the shop queue yet, and that is by design. The queue ranks shops in bricks where a doctor has a clinic first. More than 10,000 such shops are waiting, and the function returns 10,000 at most. Abnud's shops come after them, or sooner once a doctor's clinic files there.

**Qena city's shops searched by hand, same evening** (owner: "Search Qena city now", about 22:00 Cairo):
- Correction to the line above: the 785 shops were spread through the queue (median rank 5,486), not all at its head.
- A scratch run of the free id-only search (the same upsert as `searchDistributorShops`, filtered to B209B-4) searched **880 shops**: 867 got a place id, which point at only **146 distinct places**. 6 shops the sheet itself settles were left for the hourly run. 0 failures.
- **Nothing is placed yet, and nothing can be before 1 Jan 2027:** December's free `suggestion` (8,597 of 8,500) and `listing` (4,599 of 4,500) questions are spent, and a searched shop reaches `distributor_shop_locations` only through one of them. About 40,000 searched candidates were already waiting for suggestions. Raising the cap costs money: the owner's decision only. **He decided (19 Dec, about 22:15 Cairo): "Keep the cap"**, so `FREE_LOOKUPS_A_MONTH` stays and nothing is paid for. Never offer the paid route again for this.

**Unpinned-brick sweep, 20 Dec about 00:30 Cairo** (owner: "Find unpinned bricks"): every brick with an active PM clinic, checked for a `brick_centroid` row with `geocode_status='success'` (the shop queue's join). Only five lack one, all `shared_fallback`, and all already ruled on in [[brick-pins-hand-corrected-2026-10-27]]: الأشراف B209-3 (28 doctors, 11 sheet shops), مدينة قنا - Qena 1 B209-1 (retired, his ruling, 0 shops), دونيه B136-20 (5 doctors, 3 shops), راغب B179-6 (3, 7), المطارسريع B108-9 (1, 1). Nothing pinned.
- راغب, دونيه and المطارسريع: every doctor already has an offer.
- الأشراف: its 28 doctors are all the CNS Qena 1 rep's (SEAT-CNS-REP-UE7), all in Qena city itself (0–1.2 km from its centre, one at 5.5 km), and none has an offer. Offers go by distance, so they get the Qena city shops searched tonight once January places them. 🔴 But Qena city's ~240 other-distributor shops (Ramco 129, EGD 64, Sofico 42, MEC 5, EPDA 3) are never queued: the queue searches them only in a brick with a CNS clinic, and these CNS clinics file under الأشراف, not B209B-4.
- **Searched, same night** (owner: "Search them for CNS"): a scratch run read B209B-4's active Ramco, EGD, Sofico, MEC and EPDA map rows (never El Qema or EPDA-Pharmacies), one per book and code, and ran the free id-only search: **180 searched, 175 with a place id**, 0 failures (Ramco 110, EGD 45, Sofico 19, MEC 5, EPDA 1). 6 the sheet itself settles were left. Each got the turn the queue would give with the 28 CNS customers counted (21 recent buyers first), so January's checks reach them early. Placement waits for 1 Jan like the rest.
- **CNS gaps, 20 Dec about 00:35 Cairo** (owner: "Count CNS gaps"; scratch `cns-gaps.ts`, every book as CNS is offered): 2,717 validated PM doctors with a clinic on 33 CNS rep seats. 97 have no pharmacy left to offer; 41 of those already have linked pharmacies (New Cairo CA2 26, امبروزو AB3 10, D22 2, AB4 2, UE6 1). **56 have nothing:** Qena 1 UE7 45 (28 الأشراف, 17 on B209-1, all in Qena city, covered by tonight's two searches from January), CA4 4 (الجبل الاصفر 3, ابو زعبل 1), GZ7 4 (6 October 3, الشيخ زايد 1), GZ5 1 (البساتين), AB4 1 (دمنهور), UE6 1.
- Shared pins where both bricks have clinics: العصافرة قبلي / العصافره ميامى (both AB1) and المناشي البلد / المناشى (both GZ3, left as they are on 3 Nov). Same area each, so no credit moves.
- Qena 2 still has 70 doctors with a clinic and no offer (Anti Infective 43, Pedia 27; 66 of them in مدينة قنا). Re-count after the January runs.
- **The 11 CNS doctors outside Qena, placed by hand, 20 Dec about 01:00 Cairo** (owner: "Find their pharmacies"): Google Maps "صيدلية" around each clinic in his Chrome (118 listings, scratch `cns11-maps.txt`), matched to the bricks' sheet shops with `listingNamesPharmacy` (`cns11-match.ts`), every book CNS may use. **17 shops placed** as `located` (11 Khanka B13-16, 3 6 October B206-1, 3 Damanhour B182-1, all in Qaraqis); 10 open candidates of those shops marked settled so the January runs do not overwrite them; 2 earlier `another_name` rows (IS 339227, 400150) overwritten. Undo: scratch `cns11-rollback.sql`. Left out on purpose: a Cairo EPDA shop matched only through "عين شمس", a bare "اكرم" 1.3 km away, the El Ezaby chain code, "الايمان" against a sheet "ايمان" (Google shows a plus code only), a listing on a shared building point, "أحمد يحيى" (several shops of one book), and two listings each of "اسماء ماهر" and "الفى" (one shop claimed twice). Nothing was found near البساتين (GZ5) or المنشأه Sohag (UE6).
  - **Re-count after (`cns11.ts`): 8 of the 11 now have an offer.** Still none: مها سعد ذكي (GZ5, البساتين: none of 53 listings named one of its sheet shops), بهاء محمد الشيخ (GZ7, his الشيخ زايد clinic: only the El Ezaby chain matched) and جورج عماد (UE6, المنشأه Sohag: 2 listings, neither on the sheets). They wait for January's runs.
