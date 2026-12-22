---
name: yara-returned-sheet-links-2026-12-22
description: "22 Dec 2026: Yara Youssef's (PD-0043, Pedia D23) returned pharmacy sheet linked as her (78 links), 4 shops placed on the owner's word incl. a landmark pin at 'موقف مصر', a street pin for رخا and Ramco التعاون via PR 1412 (merged, linked); 61/68 at 2+, 7 at 1, 0 at 0."
metadata:
  node_type: memory
  type: project
  originSessionId: 430ce2b2-cebf-4c2d-8ca5-3ffd5a782360
  modified: 2026-12-22T12:06:06.865Z
---

Yara Youssef's returned sheet (`F:\PHX backup\phoenix-crm-yara-youssef-sheet-links-20261222\`, README there) was linked as her through `linkCustomerPharmacies` in four runs (64, 10, 2, 2), 0 refused. Production after (14:05 Cairo): 68 PM doctors, 61 with 2+, 7 with 1, 0 with 0.

The owner's answers (22 Dec 2026, Cairo):
- "Place it" (~13:35): PS 1503485 ابراهيم عوضين at Google's Menyet El Nasr listing, although its sheet address is only "دكرنس" (6.7 km from brick B188-1). `pin-yara.ts` under OWNER_RULING=1 also admits a sheet address under 8 letters.
- "Pin it at the stand" (~13:35): IS 343675 حامد الشال has no Google listing; a sheet row says "امام موقف مصر". 🔴 **"موقف مصر" in a Delta town is the Cairo taxi stand** (Google: "موقف سيارات اجره … القاهرة"), and here it stood 20–110 m from the 5 doctors' building, so the code was pinned on the stand, as in [[hand-pins-for-yara-menyet-el-nasr-2026-12-19]].
- "Offer it to every line" (~13:35): Ramco 8070110 التعاون (El Manzala) placed; PR 1412 added it to `EVERY_LINES_NAMED_SHOPS` (merged 13:50, shipped), then linked to محمد الشريف and منصور المحلاوي.
- "Pin رخا by street" (13:50, typed in the salem session): PS 1542263 / IS 437820 احمد محمد رخا ("ش النقراشي", Dekernes) pinned at Google's ماركت ابو عوض on that street ("مقابل بنك مصر", 31.085187, 31.5979412), then linked to عمر العتباني (56 m) and صموئيل فريد واصف (295 m).

🔴 A link script run after a code change must run from a tree on origin/main: the primary still predated 1412, so run 4 ran from `_wt-yara-taawon` detached at origin/main.

Still at 1 and left for Yara to add at the shop: بدر (the 5 bridge doctors), عيد (أحمد السيد يوسف: Google's is 4.4 km away), الاسعاف (جمال الخريبي: on Google, but no code in any sheet).

**Why:** the owner wants every doctor at 2+ pharmacies before potentials are filled. **How to apply:** for the next returned sheet, follow [[linking-a-reps-returned-pharmacy-sheet-2026-12-21]], and read a typed landmark ("امام موقف …") or a typed street as a place to search on Google Maps.
