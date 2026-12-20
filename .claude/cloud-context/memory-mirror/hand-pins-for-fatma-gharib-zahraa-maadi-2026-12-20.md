---
name: hand-pins-for-fatma-gharib-zahraa-maadi-2026-12-20
description: "20 Dec 2026: Fatma Gharib (CNS Helwan-Maadi, SEAT-CNS-REP-GZ5) sent 3 pharmacies; علام (IS 429496, PS 1533551, Ramco 1250271) pinned at 10071 Carrefour El Me'raag St; حميد has no code on any sheet; أنيس ورمزي is her 'الحلفاوي' link"
metadata:
  node_type: memory
  type: project
  originSessionId: f0cca0cb-636c-4408-96db-5174d89726da
  modified: 2026-12-20T10:08:47.640Z
---

On 20 Dec 2026 the owner pasted Fatma Gharib's pharmacy form (CNS, Helwan-Maadi, seat SEAT-CNS-REP-GZ5, bricks زهراء المعادى and المعادى). The method was the same as [[hand-pins-for-ibrahim-rageb-kafr-battikh-2026-12-20]]. The seat-offers script was run with `anyDistributor: true`, because CNS is offered every distributor's sheet shops. Undo: `fatma-rollback.sql` in session f0cca0cb's scratchpad.

- **Pinned:** صيدلية علام = سامى حسن علام. Google: 10071 ش كارفور المعراج, ChIJmXdW7So5WBQRUkRc3BwRCdE (29.972669, 31.315106). The sheets say building 10071, المجاورة العاشرة, المعراج, and the app's own Ramco search had already answered this exact place. Codes pinned: IS 429496, PS 1533551 (was `another_name`) and Ramco 1250271.
  - Left out: IS 1533551. It carries the same digits as the PS code, which looks like a PS number filed on the Ibn Sina sheet (one code per book per place).
  - It is now offered to her one doctor whose clinic is 17 m away. That doctor was her only one with no offer, so the seat went from 94 to 95 of 95.
- **Not pinned:** صيدلية حميد. It is on Google at X8F7+6Q9, ChIJPVTAVQA5WBQRcX4_IVyjgz4 (29.97303, 31.31448), about 70 m from علام, but no distributor sheet has a حميد anywhere in her bricks. It needs its code from her. The owner then asked for a search of the sheets by its address. Every shop the sheets place in المجاورة العاشرة, المعراج turned out to be a different pharmacy on Google:
  - ساره نبيل محمد (PS 1569995, IS 454895, building 10097) is "صيدلية د سارة نبيل" at Grand Plaza, 250 m away.
  - فاطمة (IS 452780, building 10044) is "صيدلية د/فاطمة فرع المعراج", 118 m away.
  - محمد عبد الهادي جبر (building 10021) is **Gabr Pharmacies 1 "د. محمد جبر"** at عمارة 10021, about 420 m away. The first reply said Gabr 5, and that was WRONG: Gabr 5 is building 10075, next to KFC.
- **Pinned next, on the owner's word ("Pin Sara Nabil, Fatma and Gabr near Hamid"):**
  - Sara Nabil: IS 454895 + PS 1569995 (was `far_from_brick`), ChIJCQceMQA5WBQRYQ7PRrEu78I.
  - Fatma: IS 452780, ChIJs7kZOAA5WBQRs40Lq5muu3I (Google: 10044 المعراج العلوي خلف كارفور المعادي).
  - Gabr 1: EGD 139073 + Sofico 1500018837 + IS 445340, ChIJuc3c-105WBQRlMnkStZ9M2w.
  - Left out: PS 1551468, which the sheet names "محمد عبدالهادى جبر المقطم" even though its address is 10021.
  - Each is now offered to the same one nearby doctor; the seat stays at 95 of 95.
  - Undo: `fatma-neighbours-rollback.sql` in the same scratchpad.
  🔴 The owner chose **"Leave حميد out"** (20 Dec 2026), so it is never pinned or re-raised unless he brings it up.
  Google gives حميد no building number, and its listing is new (edited about 7 weeks before 20 Dec), so it is probably not on the sheets yet.
- **Already linked:** أنيس ورمزي, PS 1526833 (94 St 9, Maadi, already `located`). She linked it to 16 doctors under the name "الحلفاوي", with IS 333906, which is on no sheet. The rep's typed code is evidence, so it was left as it is.
