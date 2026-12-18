# Knip, axe-core and Lighthouse

Added on 15 December 2026 at the owner's request ("Knip   axe-core   Lighthouse CI"). Each one answers a
question nothing else here answered, and none of them can withhold a deploy.

## Knip: code nothing uses

```bash
pnpm run report:dead-code          # in the primary checkout
node node_modules/knip/bin/knip.js --no-exit-code   # inside a worktree (never pnpm there)
```

It lists files nothing imports, exports nothing reads, dependencies nothing loads and binaries nothing
installs. The config is `knip.json`. It never reads `mobile/`, Supabase's Deno functions, the Apps
Script folder or the Windows attendance agent, because each is its own project.

- **It is a report, never a gate.** It runs with `--no-exit-code`, and no workflow runs it
  (`tests/dev-quality-tools.test.ts`).
- **A file it names is a lead, not a verdict.** A script started by path or a page opened by a route
  string can look unused to it. Read who loads the file before deleting anything.
- **The first reading** (15 Dec 2026, 19 s) named four components that nothing imports:
  - `src/components/coaching/coaching-import-workspace.tsx`
  - `src/components/devices/rep-tablets-console.tsx`
  - `src/components/hr/hr-my-pages-strip.tsx`
  - `src/components/sales/sales-dashboard.tsx`

  It also found about 235 unused exports and 136 unused types. Nothing was deleted.

## axe-core: accessibility, inside the fit harnesses

The four fit harnesses each render a real component in the app shell's container chain, styled by the
repository's own Tailwind:

- `scripts/measure-rankings-fit.mjs`
- `scripts/measure-needs-you-fit.mjs`
- `scripts/measure-cv-lookup-fit.mjs`
- `scripts/measure-production-planning-fit.mjs`

They now also run axe-core on `<main>` at 375 px and at 1280 px (`scripts/lib/fit-harness-axe.mjs`).

- **What fails:** a `serious` or `critical` finding fails the harness. A `moderate` or `minor` one is
  only printed.
- **The control comes first.** An image with no alternative text and a button with no name are put in.
  The reading counts only if axe names both.
- **In the browser pane:** every page a harness serves with `--serve` carries `await window.__axe()`
  and `await window.__axeControl()`. That way the check runs where the owner can watch it.
- 🔴 **Colour contrast fails, like every serious finding.** The first reading (Rankings, 15 Dec 2026)
  found 333 places under WCAG's 4.5:1. Nearly all of them were the palette itself:

  | Colour pair | Contrast | Places |
  | --- | --- | --- |
  | Grey label `#797266` on the zebra row `#f6f4f0` | 4.33:1 | 270 |
  | Green `#009966` text | 3.6:1 | |
  | Orange `#f54900` / `#e17100` text | 3.1–3.6:1 | |
  | White on the orange button `#ff6900` | 2.9:1 | |

  The owner had the colours darkened the same day ("darken the house colours to pass contrast"):
  `app/globals.css` darkens orange 500-900, emerald and amber 600-900 in one `@theme` block and
  the two lightest text greys, slate-400 and slate-500, in both the admin shell and the employee
  portal (the pale field-label grey on the owner's second word, "Darken it too"), each solved for
  at least 4.6:1 and kept inside sRGB. `tests/house-accent-contrast.test.ts` recomputes the
  ratios from the file. Colour contrast therefore FAILS a harness like any other serious finding;
  `AXE_NOTE_ONLY_RULES` is empty, and the test refuses an entry.

## Lighthouse: page speed on production, once a day

A pull request never builds (owner, 5 Nov 2026), and a speed number from `next dev` measures the
compiler, not the page. So the budget is read against the real site.

**Where and when it runs.** Inside `.github/workflows/synthetic-journeys.yml`, after the journeys pass,
on the first run of the day (05:17 Cairo). A hand-started run can also ask for it with
`lighthouse = true`. It uses the journeys' own signed-in session, so there is no second sign-in.

- **The pages:** `LIGHTHOUSE_PAGES` in `scripts/lib/lighthouse-budgets.mjs`:
  - Admin home
  - Employee 360
  - Vacation control
  - Outstation expenses

  Each one is a page a journey already opens, so Lighthouse adds no write.
- **The budget (desktop):**

  | Measure | Budget |
  | --- | --- |
  | Performance | 50 or more |
  | Accessibility | 85 or more |
  | Largest paint | 4.0 s or less |
  | Blocking time | 600 ms or less |
  | Layout shift | 0.1 or less |

  A page over budget is a `::warning::` and a table in the run summary.
- 🔴 **Only numbers leave.** The repository is public, and a Lighthouse result carries screenshots and
  page text. The script keeps the result in memory and writes no report, screenshot or artifact.
- 🔴 **It can never withhold a deploy:** the step has `continue-on-error`, with its own 8-minute
  timeout.
- **Cost:** about 3 minutes on one of the day's six runs. The repository is public, so GitHub does not
  bill it.
- **Never run it from this laptop.** It drives a headless browser against the app.
