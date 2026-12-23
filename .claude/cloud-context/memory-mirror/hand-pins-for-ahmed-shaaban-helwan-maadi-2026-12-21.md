---
name: hand-pins-for-ahmed-shaaban-helwan-maadi-2026-12-21
description: "21 Dec 2026 — 12 sheet codes (8 shops) pinned by hand for Ahmed Shaaban's Anti Infective Helwan-Maadi seat; what was skipped and why; undo file; Google's free listing/suggestion allowance was spent for December."
metadata:
  node_type: memory
  type: project
  originSessionId: e34c7f3e-3a51-464d-91b4-b0751719050f
  modified: 2026-12-21T09:54:12.340Z
---

On 21 Dec 2026 (~12:30 Cairo), the owner said "pin the pharmacies that have address via google". It was about Ahmed Shaaban Omran's form (Anti Infective, Helwan-Maadi, seat SEAT-AIF-REP-GZ5). Nine sheet codes were written to `distributor_shop_locations` as `located`, and their candidates were settled. Each one was checked on Google Maps against the sheet street:

- الميدان الحديثة: PS 1532793 + IS 333301, ش ميدان الجامع → reaches 21 doctors
- حازم فؤاد علام: PS 1519866, ش حامد شعراوي → 24 doctors
- نهى إبراهيم أحمد: IS 410329 + PS 1536155, ميدان الجامع in front of the semi-automatic bakery → 20 doctors
- PS 1531336 → 13 doctors. The sheet name is "نهى ابراهيم", but Google lists the shop at 33 ش لطفى as "صيدلية حدائق حلوان". The address won over the name. Google's "نهى إبراهيم عبدالسلام" listing is a different shop.
- اسامه المهدي: IS 440056 + PS 1544428, 51 ش عبد الرحمن at ش ذو الفقار → 9 doctors
- محمد صلاح: PS 1546989, 29 ش جمال عبد الناصر → 15 doctors. It is pinned at Mari Girgis hospital (the junction with جمال عبد الناصر), because the owner's list says "أمام ماري جرجس". Google's own "Mohamed Salah Pharmacy" in البستان is a homeopathic shop and the wrong one.

- محمد عمران: IS 422796, address "ش ترعة الخشاب" only (a 2 km street, no Google listing) → pinned on the owner's word ("pin محمد عمران on ترعة الخشاب near Ahmed's doctors") at the street's north end, Anba Barsoum El-Erian monastery ChIJIUyGYLA3WBQRLWg6SeS88d0 (29.90253, 31.29390), the spot reaching most of his doctors → 25 doctors. A guess along the street, not the shop.
- احمد ابو الفضل: PS 1551387 + IS 338506 → صيدليات ابو الفضل ChIJv9quk6HLWRQRwRJZ522QRK8 (29.75237, 31.28254), الشرفا والعطيات, 400 m from الشوبك الشرقي → 4 doctors. WITHDRAWN: the earlier "24 km from Tebbin" came from the app's WRONG candidate place (صيدلية دكتور أحمد محمد سامي, 29.5624); الشوبك الشرقي is beside Tebbin. IS 402332 (احمد ابو الفضل الجديدة) left unpinned: one book's two codes at one place hide both, and 338506 is the one with sales (Feb 2026). After this all 114 of his doctors with a clinic have at least one offer.

Skipped:
- اسامه سرحان (PS 1568735): the app's candidate place is a different shop.
- IS-S 331177 محمد صلاح (ش جبل عرفات): not found.
- مروة عبد الخالق: her Google place is in Helwan, not Farid Zaki.
- No sheet code at all: الديب, المحطة, الشيخ, نهلة, رأفت داوود. Google does show صيدلية الديب near ميدان الجامع.

**Why:** these shops were not placed by the hourly queue, because the month's free Google allowance had run out. The app's FREE_LOOKUPS_A_MONTH counters for December read listing 4609/4500 and suggestion 8618/8500. Only `point` was left, so names were read in the app's browser pane on Google Maps (`?api=1&query_place_id=`) and points came from `googlePlaceLocation`.

**How to apply:** undo is `ahmed-rollback.sql` in session e34c7f3e's scratchpad (a copy is in session 9598e4e8's). Until 1 Jan, hand pins must read names in the browser pane. See [[hand-pins-street-rule]].
