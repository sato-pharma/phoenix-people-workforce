---
name: hand-pins-for-yara-menyet-el-nasr-2026-12-19
description: "19 Dec 2026: 22 distributor_shop_locations rows (18 shops) in منيا النصر B188-2 pinned BY HAND from Google Maps for Yara Youssef (Pedia, SEAT-PED-REP-D23), on the owner's \"Pin them now\"; her Menyet El Nasr doctors went from 0 to 15 of 15 with an offer."
metadata:
  node_type: memory
  type: project
  originSessionId: 35a9372a-02f7-4bd8-bf17-e0e85f03e17b
  modified: 2026-12-19T17:45:24.654Z
---

This follows [[menyet-el-nasr-brick-pin-was-6km-off-2026-12-19]]. Once the brick pin was fixed, the owner wrote "Pin them now". The aim was that Yara could link pharmacies before January's search.

**Method:** the same as [[hand-pins-for-hadeer-sheet-shops-2026-12-19]].
- Google Maps searches were run in his Chrome: صيدلية around the town centre, then ميت طاهر, الدراكسة and ميت الخولي.
- Each Maps feature id was turned into its ChIJ place id, and the row was written as `located`, brick B188-2.
- None of these codes had a row before, and none had a candidate: the candidates had been deleted that day.
- 🔴 All 26 of her Menyet El Nasr clinics are in the town centre (31.118–31.123, 31.644–31.651). ميت طاهر (north), الدراكسة (west) and ميت الخولي مؤمن (south-east) touch the town. The other villages are out of reach: كفر علام is about 7 km east.

**Pinned, by sheet code:**
- PS 1513666 ياسر محمد منيع الجديدة: the Google shop on the courts street. His الدراكسة codes IS 427667 and PS 1530841 were not pinned.
- PS 1582051 هدى امام.
- PS 1572250 المدينة المنورة.
- PS 1503493 الكوثر (Al-Kawthar).
- IS 441434 ابراهيم جابر الشارود. The sheet says ميت الخولى; Google places it in town.
- PS 1567821 خالد صالح.
- IS 343690 سمية محمد ابراهيم.
- IS 435568 and PS 1538593 احمد عبد الفتاح.
- PS 1536187 الاندلس.
- PS 1503502 محمد عبد اللطيف.
- PS 1550722 الشفاء.
- PS 1556007 ايه احمد السيد.
- IS 340921 and PS 1562873 دعاء الشناوي نعمان.
- IS 31001 هند عيد (ميت طاهر).
- PS 1548264 and IS 442902 سماح المطري: the two codes marked "new". Her older IS 404625 was not pinned.
- PS 1548266 امل احمد قنديل.
- Moderate matches, where Google gives only a first name:
  - IS 412907 and PS 1539891 السيد محمد على / السيد محمد محمود على, pinned at Google's "صيدلية السيد" on the courts street.
  - PS 1531567 ايهاب سعد, pinned at Google's "صيدلية دكتور ايهاب" in the north of the town.

**Left out:**
- هبة السيد الدسوقى (PS 1579603): her sheet says كفر علام, 7 km away, but Google's "هبة السيد" is in town.
- YEHIA IBRAHEM (IS 353882): Google has only "د/ يحيى".
- لبنى ماهر, برهام, وفاء, شهدة and سارة الرفاعي: no Google listing in the town.

**Proof** (recommender re-run for SEAT-PED-REP-D23, PS/IS only):
- Her Menyet El Nasr PM doctors: 0 → 15 of 15 with an offer.
- The whole seat: 59 → 74 of 87 doctors with a clinic.
- 18 new shops are offered; where PS and IS share a place they show as one shop.
- B188-2 has 126 shops still in the search queue.

**Second batch, same evening.** The owner wrote "Pin the 5 Google doesn't list from HERE". HERE did not list those 5 shops either. Asked how to proceed, he chose "Pin all 5 by street": each was pinned at a Google place on the street or landmark its sheet address names, in the way [[landmark-pins-for-sheet-shops-esraa-2026-12-18]] did.
- PS 1569344 and IS 455896 لبنى ماهر (ش المعهد الديني): معهد منية النصر الازهرى.
- PS 1578984 برهام (شارع بحرى مقابل مد…): نسائم الرحمة. Google gives that shop's address as شارع بحري.
- PS 1561741 وفاء (شارع البحر): مسجد البحر. The app's own search had found nothing for this shop at 17:37 UTC. Its candidate is now settled.
- PS 1575033 أسامة شهدة (شارع السوق): الشيف لوشى. It is 95 m from HERE's El Souq Street (31.12646, 31.64729), and HERE's "Haret Abu Shahda" (31.12490, 31.64814) is close by.
- PS 1528266 سارة الرفاعي (ش المدارس): مدرسة ميت الخولى مؤمن الابتدائية. It is 62 m from HERE's El Madares Street (31.11754, 31.65101).
- Each of the 5 is now offered to all 15 of her Menyet El Nasr doctors. They are street pins and could be a few hundred metres off.
- HERE tip: in the panel for a street result, the coordinates line under Directions gives that street's point.
- Undo: `yara-street-pins-rollback.sql`.

**Undo:** `yara-pins-rollback.sql` in session 35a9372a's scratchpad. The count script there is `yara-offers.ts`.
