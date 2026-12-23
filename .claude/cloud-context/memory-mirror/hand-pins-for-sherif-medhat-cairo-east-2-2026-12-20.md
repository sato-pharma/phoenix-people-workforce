---
name: hand-pins-for-sherif-medhat-cairo-east-2-2026-12-20
description: "Sherif Medhat (Anti Infective, Cairo East 2, SEAT-AIF-REP-CA4) - 31 sheet codes hand-pinned at 24 places on 20 Dec 2026; shops offered 123 → 140; what was left and why."
metadata:
  node_type: memory
  type: project
  originSessionId: 18082f2c-65ba-4f00-965b-e3ee16a9dafc
  modified: 2026-12-20T21:05:10.836Z
---

On 20 Dec 2026 the owner pasted Sherif Medhat Abdelwahed Abdelghany's pharmacy form (Anti Infective, Cairo East 2, 65 shops across الخصوص, عزبة النخل, المرج, المرج الجديده, مدينة السلام, سبيكو, النهضه, الخانكه, ابو زعبل). Same method as [[hand-pins-for-nora-kamal-menoufia-1-2026-12-20]]: each shop was matched to its Ibn Sina / Pharma Overseas sheet code and a Google place, then pinned in `distributor_shop_locations` (verdict `located`) and settled in `distributor_shop_candidates`.

- **31 codes at 24 places.** Seat SEAT-AIF-REP-CA4: 79 validated PM doctors, all with an offer. Distinct shops offered went from **123 to 140**.
- Five codes already had a row and were overwritten: PS 1577241 عاصم سعيد, 1536861 حسام حسن, 1529688 هاني النمر and 1505276 وائل حافظ were `not_a_shop`; PS 1565989 ابو ليلة was `another_name`. The undo file is `sherif-rollback.sql` in the session scratchpad (18082f2c…); it restores each row exactly.
- **Pinned but not offered** (no validated clinic close enough): القلج الجديدة IS 348030 (1.7 km; PS 1565780 already sat on that place), الصيني PS 1501325 (3.5 km), ابو ليلة PS 1565989 (3.2 km; EGD 36778 also sits on that place). الفرقان was already offered through a linked CRM pharmacy.
- **Left unpinned on purpose:** احمد السيد (Google has the name reversed), اسامه عبد الغني (4–5 branches, none at مدينة الخلفاء الراشدين), رامز شكري, صبحي قدوس (Google's is at سيد عنبر), المهدي الخصوص (wrong street), ايمن نعيم, الايمان, ايهاب منير (his code is the Ain Shams shop), باسم كميل (5 km off), ماهر الجمل, حازم احمد فتوح, د.مصطفي, مينا مجدي. Another 24 shops have no sheet code at all, هاني نجيب among them.

- **Street pins, same evening** (owner: "Pin them by address"). Each street was found on OpenStreetMap and confirmed by a second clue; undo file `sherif-street-rollback.sql`. Shops offered went from **140 to 147**.
  - صبحي قدوس PS 1524339 + IS 334979 ("ش الصرف الصحى الخصوص"): Google's صيدلية صبحى stands 16 m from شارع الصرف الصحي, though its address says سيد عنبر. Offered to 21 doctors.
  - ايمن نعيم PS 1534823 ("الرشاح العمومى"): Google's second branch, 5826+WM6, is 15 m from شارع الرشاح. Offered to 20.
  - المهدي PS 1524316 + IS 336315 ("1 ش خالد ابن الوليد"): Google's المهدى is on الخصوص العمومي, 520 m from that street, so it was not used. A Pedia rep's own pin "صيدلية المهدي" (SEAT-PED-REP-CA4, no code, not validated) is 45 m from ش خالد بن الوليد. The codes were anchored to مدارس الضياء الخاصة (ChIJXXbNI1UUWBQR0rN4FNSnvA8), 43 m from that pin. Offered to 21. PS 1562948 "محمد المهدي اجل" is left out, because one book's two codes go at one place only under one name.
  - باسم كميل PS 1529503 ("4ش العزبة البيضاء"): the street is 1 km long. It was anchored mid-street at مسجد عمر بن الخطاب (ChIJUUSnn70VWBQRkB7pN09DbHw), about 20 m off it. Offered to 6.
  - Left after the street search:
    - اسامه عبد الغني: no branch is on شارع الخلفاء الراشدين (حماد, the nearest, is 350 m away).
    - الايمان: Google's is 1 km from any ش مسجد الايمان.
    - احمد السيد: "3 ش المرج الخصوص العمومى" is a long road.
    - حازم فتوح: there are dozens of ش ابو بكر الصديق. His address is the same as PS 1520213 السيد الجديدة's, which is unplaced.
    - رامز شكري: the sheet gives only the town.
    - ايهاب منير, د.مصطفي, ماهر الجمل, مينا مجدي: no usable code.

- **Address pins, third round** (owner: "you have a clear address. Why don't you pin based on this clear address?"). Undo file `sherif-address-rollback.sql`. Shops offered went from **147 to 153**.
  - احمد السيد PS 1520201 ("3 ش المرج الخصوص العمومى"): pinned at Google's "ص/احمد السيد" on المرج العمومي (ChIJ8eZowgsVWBQR92M1BKCWrGc). The app had refused this listing as `another_name`. Offered to 30 doctors.
  - الايمان IS 409683 ("ش مسجد الايمان بعزبة"): two مسجد الإيمان lie near عزبة النخل. It was pinned at the one on ش توفيق إبراهيم, المرج (ChIJ1fVRxksUWBQRkMGwIVmjRpU, 30.137925,31.327575). The other is at 30.136132,31.318900 in قسم المطرية, 850 m away, so this pin was the least certain; the owner confirmed it ("Keep the Marg one", 20 Dec). Offered to 23.
  - اسامه عبد الغني IS 427979 was pinned by ANOTHER session at 19:26 UTC, to ChIJfwVbYcsVWBQRAp4BjXZHGZo (30.152214,31.317629). It was left as it is and is offered to 29.
  - Still left:
    - حازم فتوح: his "15 ش ابو بكر الصديق من حسنين ال…" fits no single corner on OpenStreetMap. Its nearest corners are حسين حسن and حسنين جاد.
    - رامز شكري: the sheet gives only the town.

- **Google search for the five location shops, fourth round** (owner: "the ones that have issue in location try to pin them from google"). Nothing was written.
  - رامز شكري PS 1582727: Google has no رامز شكري. Its only رامز is "Dr. Ramez Nashed" at 1 ابطال السويس, which is a different shop (PS 1508461 رامز ناشد).
  - حازم احمد فتوح PS 1585442: Google has no حازم فتوح. The nearest "صيدلية د.حازم" (30.140473,31.329853) is 613 m from any ش ابو بكر الصديق, so it is not his.
  - القلج الجديدة, الصيني and ابو ليلة: Google returns exactly the places they are already pinned at (within 40 m). The pins are right; his clinics are simply 1.7 to 3.5 km away.

**Why:** the form is how the owner asks for a rep's shops to show up in Customer potential recommendations.
**How to apply:** if he sends Sherif's list again, start from this note's unpinned list and do not re-pin these 24 places.
