# The clinic's address picks the brick

The owner decided this on 21 December 2026, in three words: *"Address picks the brick"*. He was answering
the question "Should a clinic's address choose its brick when it names one of the rep's own bricks?"

## Why

A brick has one centre point and no border. A clinic lying between two centres went to whichever centre
was a few metres nearer, even when Google's address for it named the other brick. Mohamed Hamed
(Anti Infective, Cairo East 1) reported it from his own list that evening. Three of his doctors were
filed that way, and each address names one of his own bricks:

| Doctor | Filed in | Address names | Centre distances |
| --- | --- | --- | --- |
| محمود ربيع عصمت | المطريه | Ain Shams Sharkeya → عين شمس الشرقيه | 514 m vs 596 m |
| مجدى عبد العزيز | عين شمس الغربيه | Arab Al Hoson → عرب الحصن | 577 m vs 716 m |
| عاصم وجيه نجيب | حدائق الزيتون | tomanbay → طومان باى | 428 m vs 547 m |

He named four more doctors (North and West Matareya). Their addresses name a part of Matareya, not the
المطريه brick, so the rule leaves them where they are. A part of a place is not the place.

## The rule

`brickNamedByAddress` (`src/lib/crm/address-brick-name.ts`) reads ONE part of Google's formatted address:
the neighbourhood, the part just before the district, once the country and the governorate are taken off
the end. The part must BE the name of exactly one of the capturing seat's own bricks. Merely containing
the name is not enough. English and Arabic spellings are compared through one consonant key
(`placeNameKey`). `fileBrickForPoint` (`src/lib/crm/brick-geo.ts`) files that brick before any centre
decides. When the address settles nothing, the centres decide exactly as before.

The address is never read:

- from the district itself ("Zeitoun", "El Matareya", "Ain Shams" are whole qisms);
- from the street, the building or the plus code;
- from a part holding a digit or a "+";
- when the address has no governorate part.

## The three guards the re-file found

The first dry run over production (21 Dec 2026, 9,981 active places and 380 venues) planned 265 places
and 8 venues. Each group was checked against the company's own pharmacy filing
(`source_of_sales_customer_map`: how the company files pharmacies whose address carries the same name).
Three guards came out of that check:

1. **Where a brick is trusted at the point (within 3 km), the named brick must also lie within 3 km.**
   Past that radius, every move was a namesake or a misplaced centre:
   - "Al Munib, Abu El Numrus" is a village, 8.1 km from Giza's المنيب;
   - "Senbo, El Qusiya" was the address of clinics 90 m from القوصيه's own centre, 6.2 km from صنبوة's;
   - عزبة النخل's centre sits 13 km from its own pharmacies.

   With no brick trusted at the point, the owner's 2026-10-29 own-area reach (20 km) still applies.
2. **`GOOGLE_NAME_WIDER_THAN_BRICK`: three bricks an address never picks.** Google uses their names for
   more ground than the brick holds:
   - **سلامون.** Google calls Tima's own streets (El-Geish, El-Itihad, El-Thawra, El Gomhoreya)
     "Salamoun". The طما brick holds those streets' pharmacies, and سلامون's 22 pharmacies are the
     village itself. The 47 Tima doctors stay in طما.
   - **بيجام.** Of the pharmacies whose address says بيجام, 51 are in شبرا الخيمه and 28 in بيجام.
     43 doctors stay.
   - **ميت يزيد.** 11 are in منيا القمح and 7 in ميت يزيد. 4 doctors stay.

   A brick joins the list only on that measure: the company files more pharmacies carrying its name in the
   brick the address would move them out of than in the brick itself.
3. **A governorate Google writes twice is never read as the district.** In "92 Ahmed Oraby, Shubra Al
   Kheimah, القليوبية، Al-Qalyubia Governorate", the bare governorate made "Shubra Al Kheimah" the
   neighbourhood. Only governorates that are no city's name are taken off, and they are matched by
   spelling: Menouf (a district) and Monufia share one consonant key.

With the guards in place, the dry run plans 155 places and 7 venues. The company's own filing agrees with
every large group in it: بهتيم 74 vs 35 and 74 vs 1, حدائق حلوان 28 vs 0, سيدى جابر 52 vs 13,
الدلجمون 52 vs 16, القلج 30 vs 0, فليمنج 35 vs 1, باكوس 119 vs 7.

## Re-filing old rows

`node scripts/run-ts.mjs --env scripts/phoenix-crm-refile-address-bricks.ts` is a DRY RUN. It writes
three files:

- `plan.json`;
- `pre-image.sql`, the rows as they stand now;
- `apply.sql`, the guarded update.

The default output folder is `F:\PHX backup\phoenix-crm-address-brick-refile-<date>\`. A row is planned
only when the address alone changes today's answer. A seated place takes its venue's answer. A row whose
stored brick no longer matches today's rule without the address is marked drifted and left alone.
Applying it is a bulk production change, so announce it first. The pre-image is the undo.
