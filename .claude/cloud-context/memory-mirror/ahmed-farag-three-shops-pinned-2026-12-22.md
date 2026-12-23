---
name: ahmed-farag-three-shops-pinned-2026-12-22
description: "22 Dec 2026: Ahmed Farag (Anti Infective Gharbia 1, SEAT-AIF-REP-D14) asked for 3 pharmacies for his last 7 doctors; لمياء and احمد فوزي الشناوي pinned, البديوي (PS 1573905) waits for a landmark"
metadata:
  node_type: memory
  type: project
  originSessionId: 49571ed9-3e61-4782-9b41-7987d03e3882
---

Ahmed Farag's returned sheet was identical to the sent one (7 doctors, 0 links each); the requests were in his WhatsApp messages. Folder with undo (`pins-rollback.sql`): `F:\PHX backup\phoenix-crm-ahmed-farag-pins-20261222\`.

- **Pinned:** لمياء, محلة مرحوم = PS 1527010 + IS 360972 (he gave the IS code himself) at Google's صيدلية لمياء (30.8008101, 30.9632187); 9-207 m from his 6 doctors there. NOT IS 387080 لمياء سعيد الشريف (police hospital).
- **Landmark pin:** احمد فوزى الشناوى الجديدة = IS 454034 ("ش الجيش منطقة الاستاد بجوار القوى العام…") at Google's مديرية القوي العاملة بالغربية; 86 m from Dr احمد الصواف سينا. NOT PS 1509186, his Nawag village shop.
- **Landmark pin, 16:06 Cairo:** ايمن امين مشعل = PS 1509267 (the owner sent the code), sheet address only "ش/ المديريه طنطا", at Google's Orieby Optics عريبى فرع المديريه (30.783317, 30.9958878), 29 m from Google's approximate point for 23 شارع المديرية. The number 23 comes from IS 406354 "ايمن محمد مشعل" (برج طيبة): probably the same shop, but the middle name differs, so that code is NOT pinned without his word. Tanta city, so out of reach of the 7 short doctors. Linked 16:09 Cairo on his word to 4 doctors (اسامه العشري, احمد شوقي, لمياء الحمراوي, سمير الجمل) as AI-0020, 0 refused; undo `new-links-undo-list-meshaal.tsv` before the pin.
- **Not pinned:** البديوى = PS 1573905, sheet address only "محله مرحوم". Not on Google Maps; its Facebook group gives no address; Google's صيدلية البديوي is in El Mahalla El Kubra, and the queue's candidate is السيد البدوي in Tanta city. Needs his landmark or a map pin.
- **Linked 16:01 Cairo on the owner's word** ("Link لمياء and الشناوي to his 7 doctors"): 7 links as Ahmed (AI-0020), 0 refused; لمياء on the 6 Mahallat Marhoum doctors, الشناوي on الصواف. Undo first through `new-links-undo-list.tsv`, then `pins-rollback.sql`. **Second link, 16:12 Cairo, on his word ("Link both"):** السيد النواجى (PS 1582890, 417-485 m) on the six, عمر الفاروق (PS 1509078 / IS 364864, 701 m) on الصواف; 7 linked, 0 refused; undo list `new-links-undo-list-second.tsv`. They were the NEAREST offered, not named by Ahmed; he may ask to swap one for البديوي.
- **Potential sheet for the 7 doctors with none** (the other 94 have one) made 22 Dec, returned and saved the same day (12 figures, 7 doctors, 0 refused): `F:\PHX backup\phoenix-crm-ahmed-farag-potential-20261222\`. Undo SQL there.

**Why:** he can only link shops that have a location. **How to apply:** when a landmark for البديوي arrives, add it to `pins-farag.json` and run `pin-farag.ts`. Related: [[hand-pins-for-ahmed-farag-gharbia-1-2026-12-20]], [[linking-a-reps-returned-pharmacy-sheet-2026-12-21]].
