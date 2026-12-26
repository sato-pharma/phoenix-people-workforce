# Brick borders

Items 319 (Terra Draw) and 320 (Mapshaper) of the free integrations, 26 December 2026.

## What changed

A brick had one map point and no border, so a photo, a visit or a validated place took the brick whose point was
nearest. A brick can now have a border. A place inside a border is in that brick; everywhere else the nearest point
answers, exactly as before.

| Column of `brick_borders` | Who writes it |
| --- | --- |
| `worked_out` | `scripts/brick-borders-build.ts`, from the pharmacies Phoenix already knows |
| `drawn`, `drawn_by_hr_id`, `drawn_at` | the Super Admin, by hand, on Territory Management |

`drawn` wins over `worked_out`, and no rebuild touches it.

## Why it was worth building

Measured on production on 407 pharmacies that somebody stood at and whose distributor code already names the brick.
Each pharmacy's own records were taken out before it was asked about.

| Rule | Right brick | Right area |
| --- | --- | --- |
| The nearest brick point | 55.3% | 91.6% |
| The nine nearest known pharmacies, which is what a border is made of | 79.1% | 97.3% |

Through the full Phoenix CRM filing rule, on the 163 of them that are a rep's own pharmacy customers: 66% of bricks
right before, 77% after. The area did not move, because a border never takes a capture out of the rep's own area.

The first run made a border for 339 of the 698 bricks, 25 corners each on average. A brick with too few known
pharmacies around it has none.

## How a border is made

1. Every pharmacy whose brick and place are both known is read: where a person stood (CRM pharmacy pins, marketing
   captures), and where its address was geocoded. An address geocoded more than 8 km from its own brick's point is
   another town and is dropped.
2. Egypt is cut into H3 hexagons 200 m on a side. Each one with a known pharmacy within 1 km, and three or more within
   3 km, takes the brick most of the nine nearest are in, the nearer ones counting for more. The 1 km is where the
   proof stops: 382 of the tested pharmacies were that near another one, and 95% of the live places are.
3. Fewer than five hexagons alone inside another brick are noise and join it.
4. Mapshaper smooths the shared lines together, so neighbours keep one line between them, with no overlap and no
   crack. 97.6% of the ground stays in the brick it was in.
5. The script measures the two rules again and refuses to save if the borders are not better.

## The order that picks a brick

`src/lib/crm/brick-geo.ts`, the one place every module asks:

1. The clinic's address, when it names one of the rep's own bricks (owner, 21 December 2026). Phoenix CRM only.
2. A hand-drawn border, then a worked-out one. When the caller names the rep's area, a border of another area speaks
   only where the rep's area has no brick within the trust distance.
3. The nearest brick point.

A place inside a border is at distance 0, so a brick whose map point is far away no longer loses its own clinics to the
3 km trust distance.

## Making them again

```bash
npm install --ignore-scripts --prefix <folder> mapshaper@0.8.32
node scripts/run-ts.mjs --env scripts/brick-borders-build.ts --mapshaper=<folder> --out=<folder>
```

Without `--apply` nothing is saved. Applying is a bulk production change: say it in plain words first. It changes the
brick of new captures only; a place already saved keeps its brick until somebody files it again.

A moved brick's successor has no border until the next run.

## What was measured and not built

- **RapidFuzz (316)**: in December 154 new pharmacies got no answer from the free matching steps. A near name with a near
  address placed them in the right brick 41 to 50% of the time, a near address alone 48 to 60%. Too weak to show anybody.
