# New buildings by brick — where the counts come from

Owner, 24 Dec 2026: *"which bricks gained the most buildings each year from 2016 to 2023, to see where new clinics and
pharmacies open."* The answer is on the admin Territory Management screen: a ranking of bricks, a list of the biggest
new building with no brick near it, and a "New buildings" colour for the hexagons.

Code: `src/lib/territory-management/building-growth-rules.ts` (rules), `building-growth.ts` (reader). Table:
`geo_open_building_counts`. Test: `tests/territory-building-growth.test.ts`.

## The source

[Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/), CC BY 4.0 (or ODbL),
made from Copernicus Sentinel-2 pictures; paper Sirko et al. 2023. Public files, no key and no account:
`https://storage.googleapis.com/open-buildings-temporal-data/v1/geotiffs/`. One picture per year, 30 June, 2016 to 2023. Nothing
newer exists. Credit is printed on the screen, as the licence asks.

Each file covers a square of 12.5 km and holds, per pixel, how much of a building stands there
(`building_fractional_count`, no picture = −99). A cell's buildings = the sum of that band × pixel area ÷ 0.25 m². The
file's small 196-pixel level gives the same total as the full one within 0.1%.

## What was measured, and what it decided (24 Dec 2026)

- **3,339 squares × 8 years**, every one that touches a hexagon where people live (`geo_open_hexagon_facts`) or its
  neighbour. 99.5% of Egypt's people live where buildings were counted; the rest is Sinai. **North Sinai has no picture.**
- 🔴 **The map zones meet at 30°E, and 30.00–30.15°E exists only in the western zone's files.** Counting each zone up to
  its own edge dropped 2.6 million people and all of east Alexandria. The check that caught it: people living where no
  building was counted.
- **Every building, Egypt:** the yearly change runs −355,000, +415,000, +164,000, +1,091,000, +495,000, +417,000, +153,000.
  That is picture quality, not building. It sits in ground that was already full: the bricks that led the odd years
  trailed the even ones (rank correlation −0.25).
- **Ground with under 20 buildings per 10 hectares in 2016:** +115,000, +154,000, +161,000, +198,000, +107,000, +196,000,
  +175,000, and the same bricks lead the odd and the even years (+0.40). Those are the new cities. This is what "new
  building" means on the screen. Its cost: a district half built in 2016 reads low.
- **A brick has a pin and no border**, so a building counts under the nearest placed brick in force, up to 10 km. 268
  bricks have another within 1 km, so city cells are stored at H3 resolution 9 (where a resolution-8 cell holds 300
  buildings or more) and the rest at resolution 8. At resolution 8 alone 59 city bricks read zero.
- **58% of the new building is over 10 km from any brick**, the most of it between New Cairo and the New Administrative
  Capital. That is why those places are listed.
- **Solar parks and greenhouses are read as buildings**, and arrive at once: Benban 64% in one year, the greenhouses west
  of Fayed 69%. Towns never passed about a third. A place with half or more in one year is left out of the list.
- **Pictures with holes:** in 44 squares a year misses over 2% of its pixels. The missing year is filled from the years
  beside it, and only ever upward.

## Loading a new release

Read the files as above into H3 resolution-9 cells, apply the 20-building line on the 2016 figure, roll quiet cells up to
resolution 8, and replace the whole table in one transaction (a half-replaced table counts a place twice). Then run the
people-without-buildings check, and extend `BUILDING_YEARS`, the table's eight-figure check and the tests together. The app keeps the worked-out
figures for twelve hours, or until a pin or a brick changes.
