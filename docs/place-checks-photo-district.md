# Place checks: the district a photo was taken in

Each Place checks card names the district (markaz or qism) the photo's own GPS falls in. The line sits beside the
address, the brick and the area. It is evidence for the person deciding and nothing else: nothing approves, refuses
or advises on it, and the rep never sees it.

## Where it comes from

- `src/lib/geo/egypt-districts.ts` reads Egypt's 403 official districts. The data is OCHA / CAPMAS "Egypt —
  Subnational Administrative Boundaries" (COD-AB), admin level 2, licence CC BY-IGO, from the Humanitarian Data
  Exchange.
- `scripts/generate-egypt-districts.mjs` simplifies the data with Turf to about 1.2 MB, at a tolerance of 0.0003
  degrees (about 33 m). The point-in-polygon test is also Turf's.
- On 4,000 real photo points (14 Dec 2026), 3,985 landed in the same district as the full-resolution map. The 15
  that differed were within metres of a border.
- `photoDistrictOf` in `src/lib/phoenix-crm/server/validation-reviews/shared.ts` builds the label for both card
  loaders, the queue and the decided list.
- The map is server-only. No "use client" file imports it, or the loaders that call it
  (`tests/egypt-districts.test.ts` pins this).

## Near a border it names both (owner, 15 Dec 2026)

PR 1118 shipped on 14 Dec 2026. The first 20 cards on the History tab were then compared with the address written
on each card. 16 named the same district and 4 named a neighbouring one:

| Card's address said | Map said | Distance to the other district | Why |
| --- | --- | --- | --- |
| Ain Shams, Cairo | Al Mareg | 232 m | on the border |
| Mansoura Qism 2 | Kesm First Mansoura | 354 m | on the border |
| Talkha | Kesm Second Mansoura | 186 m | Google's address was wrong; the point sits beside another Qism 2 card |
| Third Al Montazah | Second Al Montaza | 1,469 m | the official map predates Third Al Montazah, which it does not contain |

The owner chose "Name both near a border". Within `NEAR_BORDER_METRES` (400 m) of another district, the card
reads "Photo taken near Al Mareg / Ein Shams, Cairo". The district the point falls in comes first and the nearest
neighbour second. Each governorate is written out when the two sides differ, for example "near Al Agouzah, Giza /
Zamalik, Cairo". A coast or a national border names nothing.

Why 400 m: the two border disagreements were 232 m and 354 m from the line, so 400 m is the smallest round margin
that covers both. The share of the 9,600 real photo points (15 Dec 2026) that would name two districts at each
margin:

| Margin | Photos that name two districts |
| --- | --- |
| 200 m | 1,136 (12%) |
| 300 m | 1,650 (17%) |
| 400 m | 2,157 (22%) |
| 500 m | 2,730 (28%) |

One label takes about 0.05 ms (9,600 in 433 ms).

Not fixed by this: districts created after the official map was drawn, such as Third Al Montazah. A photo there is
named for the older district it used to belong to.
