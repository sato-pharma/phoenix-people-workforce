# The monthly closing film

One published closing, one line, about 34 seconds, 1920 × 1080, as an MP4: the month and its line, the sales
figure with the share of target, the months before it, the products with their packs, the regions over a 3D
Egypt, and a closing card that names the day the closing was published. Asked for by the owner on 16 December
2026 ("build the monthly closing film with HyperFrames").

## Make one

```bash
node --env-file=.env.local --experimental-strip-types --experimental-specifier-resolution=node \
  --import ./tests/register-alias-loader.mjs scripts/closing-film.ts --period=2026-11
```

- `--line=CNS` (or `"--line=Anti Infective"`, `--line=Pedia`) makes one; without it, every line that published
  the month is made. `--out=<folder>` changes the folder, which is `Videos\Closing films`.
- It only READS production. It sends nothing to anyone and publishes nothing.
- Run it from a folder on `origin/main`. An older folder is refused, because the figures are recomputed by its code.
- The MP4 is checked before it is called made: H.264, 1920 × 1080, the right length, and the same bytes the spare made.

## What it may say

- **Only a published month, at its published figure.** When the closing now reads something else (a later price or
  mapping correction), the film is refused: it is forwarded and kept, so it must not disagree with the announcement.
- **The month's own regions.** They are checked against the organogram as it stood at that month's end. When it
  cannot be read the closing falls back to plain geography, and the film is refused rather than made with those.
- **The target is the closing's, read now.** Publishing a month stores its sales and not its target, so a target
  edited after the announcement would show here. The command prints both figures: compare them with the closing screen.
- **Months are compared only while they still read what was published.** The run stops at the first that does not,
  so one line can show four months and another two. With no comparable month that scene is left out.
- **Value only.** Units of different products are never added, so no unit count is on screen.
- **No people.** The line identities keep a ranking of people off a closing piece: regions and products only.
- A region with no target reads "No target", never 0%. An area with no map pin is counted in its region and is not
  drawn at a guess.

## How it is built

| Part | Where |
| --- | --- |
| What may be said, and every refusal | `src/lib/sales/closing-film/film.ts` |
| The reads | `src/lib/sales/closing-film/server.ts` |
| Each line's look and packs | `scripts/closing-film/dress.ts`, over that line's identity skill and `closing-ranking-dress.ts` |
| The page, its styles and its motion | `scripts/closing-film/stage.ts`, `stage.css`, `stage.js` |
| When each scene starts | `scripts/closing-film/times.ts` |
| The command | `scripts/closing-film.ts` |

Every frame is drawn from the timeline's own time, so a frame is the same on every run. The film's folder holds
everything it uses (fonts, packs, marks); nothing is loaded from the internet.

It is silent. There is no licensed music in the repository, and HyperFrames' own catalogue needs an account.

## The spare laptop

[HyperFrames](https://github.com/heygen-com/hyperframes) (Apache 2.0) renders there, locally, with its telemetry off.
To set it up again:

```bash
mkdir -p ~/closing-film && cd ~/closing-film && npm init -y && npm install --save-exact hyperframes@0.10.46 gsap@3.15.1
```

It also needs `ffmpeg` and the Chrome that `node node_modules/.bin/hyperframes doctor` names. A render uses one
worker, because the dev server shares the machine's 8 GB.
