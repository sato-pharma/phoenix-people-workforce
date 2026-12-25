# The employee portal's dark theme

Owner, 18 Dec 2026: *"Build a dark theme"* — after *"when a rep is using dark theme the system looks very awful"*
(PR 1265 had stopped the phone's browser inverting the light app). His first choices: **follows the phone + a switch** (replaced the same day by Light by default + a switch, below),
and **the whole employee portal** (every employee's portal, Phoenix CRM included); admin stays light.

## When it is on

- **Light is the default** (owner, 18 Dec 2026, later the same day: *"Default to Light"* and *"add a switch to change
  between light and dark"*). One sun/moon button in the portal's top bar, in the icon group beside zoom and the
  inbox, flips Light ↔ Dark (`src/components/employee-portal/portal-theme-switch.tsx`): a moon while the portal is
  light, a sun while it is dark. The choice is stored per browser under `phoenix-theme` in `localStorage`.
- The device's own `prefers-color-scheme` is **not** followed any more. The first version's *Auto* (the account
  menu's Auto · Light · Dark) is retired; a stored `system` reads as Light, so nobody who had Auto is left dark.
- Dark applies **only while a portal screen is drawn** — `isDarkApplied()` in `src/lib/theme/portal-theme.ts`.
  `PORTAL_THEME_BOOT_SCRIPT` (run in `app/layout.tsx` before first paint) decides it from the path; the portal
  shell's `usePortalThemeScope()` keeps it true while mounted, so leaving for an admin page turns it off.
- `<html>` says `color-scheme: dark` only then and `only light` everywhere else (`colorSchemeFor()`), so the
  browser's own forced-dark inversion stays off (the 1265 rule, `tests/forced-dark-opt-out.test.ts`).

## The colours are his wings (25 Dec 2026)

Owner, on the dark portal home: *"the colors in dark the black is good but the other colors are so noisy"*, then, over
his own picture of the phoenix wings, *"use these colors"*, then *"premium polish, make the lines grading, shaded
script"*. The black grounds stay exactly as they were; every other colour was read from that picture (`WING` in
`scripts/lib/portal-dark-palette.mjs`):

| What it says | The feather |
| --- | --- |
| A word, a big figure | cream `#f8ece4` and its two darker steps |
| Reached, approved, done | gold `#f7a159` (`GOOD`) |
| Close, waiting | sand `#e0c1ad` (`WAIT`) |
| The one accent: a button, short of the target | vermilion `#ce4717` (`BRAND`) |
| Refused, wrong | crimson (`REFUSED`) |
| A colour that only tells two things apart (sky, blue, violet, teal, pink) | taupe, clay, copper, coral |

- **Lines are shaded, never glowing**: a card's edge fades from vermilion through gold into the hairline, a progress bar
  and a chart column go from dark to bright along their length, and the script name runs from cream to gold.
- **Big figures are cream**; the bar under a figure says how it stands.
- **A colour painted inline** (`style="background-color:…"`, `style="color:…"`) turns into the same feather as its class:
  an empty swatch or bar, a badge with a number in it, a word, and a pale tag, each by its own generated rule.
- **A MAP KEEPS ITS REAL COLOURS.** Its tiles are light in dark mode too, so `loadOpenMap()` puts `phx-light-island` on
  the map's own box and every legend swatch that names a pin wears the same class. Without it My map's pins were repainted
  (PM blue to brown, AM orange to cream) while the list under the map kept its colours: *"وفي الخريطه الوان مختلفه خالص عن
  الالوان الموجوده"* (25 Dec 2026).
- **Brand marks stay**: WhatsApp, LinkedIn, Facebook (`BRAND_MARKS`).
- **Monthly Closing**: its orange grid is the hairline on black, and its navy, purple, brown and peach columns are four
  steps of the wings' browns. The target figures stay orange.

The bullets below are the first design's; where they name a colour, the table above has replaced it.

## Why the palette is generated

The portal carries about 11,800 hard-coded Tailwind palette classes (`bg-white`, `text-slate-600`,
`bg-[#F0FDF4]` …) against about 2,000 token uses, so a theme built on the `--phx-` tokens alone would leave most
of every page white. `scripts/generate-portal-dark-palette.mjs` (library `scripts/lib/portal-dark-palette.mjs`)
reads Tailwind's own palette and every class used under the portal and writes `src/styles/portal-dark.css`:

- Under `html.dark` it redefines Tailwind's `--color-*` and the portal's `--phx-` grounds. **The look is the
  owner's third call** (18 Dec 2026). The first version (warm blue-grey grounds, muddy tints) drew *"the colours don't
  suit at all and there's no contrast at all"*; the second (near-black, stronger) still scored about 4/10 when looked
  at page by page, and he said *"don't come back or accept any point if it is less than 9.5 out of 10"*. So:
  - a near-black page (`#0b0b0c`), cards one clear step up (`#151517`, then `#1d1d20`), neutral greys with no
    blue or warm cast, and white text;
  - **one accent, Phoenix orange** (`--phx-accent` `#f05a1a`, hover `#ff7033`; a thin rule `#f47b20`). An orange
    filled button (`bg-orange-500`…`900`) is that orange, and orange words are orange-400. The status hues (red,
    rose, amber, yellow, green, emerald) keep their colour as bright text; every other hue's text turns to the neutral
    ink, and fills from 400 up keep their hue (chart bars, dots, legend swatches);
  - no tints: every pale hue panel (50-300) is the neutral panel step;
  - no navy, no brown: a dark rail, band or gradient stop turns into the neutral grey of its own lightness
    (`neutralTwin`), so the sidebar matches the page; a dark arbitrary gradient (the calendar's navy month header,
    a brown hero) is a **flat** `#1d1d20` ground;
  - **no glows**: a coloured shadow, a low-alpha bright gradient stop and a lone radial orange wash are removed;
  - every text shade reads 7:1 or better on every dark ground, except the faintest grey (6:1) and orange text
    (6.5:1); the 200 and 300 greys used as words read the faint grey (6:1), not 1.6:1.
- What a variable cannot reach — `bg-white` and its alpha forms, arbitrary hex, white gradients (`[&>div]:from-white`
  included), white rings and shadows — gets one override rule each, written at the shadowed class's own specificity
  (the scope sits in `:where()`), so a `hover:` colour still wins. A drawing's `fill=` and `stroke=` colours get
  attribute rules, with a chart's words (`text`, `tspan`) mapped apart from its shapes.
- **Inline accents**: a card that paints its own top rule and icon chip from a colour in its props (Weekly Sales'
  four KPI cards) is matched by its `style` attribute in both forms the browser writes (`#0EA5E9` after a server
  render, `rgb(…)` after a client one): a thin rule turns orange and a tinted chip becomes a grey chip with an
  orange icon. These few rules are `!important`, because nothing else outranks an inline style.
- **A dark band or a filled button keeps its light colours** (`bg-slate-900`, `bg-orange-600`, `bg-black`, the
  portal's `thead th` …), because the white written on it never changes. Inside such a band the greys are the band
  grey (`#9a9aa3`, `#b0b0b8`) and a white control turns dark again.
- **`src/styles/portal-dark-design.css`** holds what was designed by hand: the identity banner
  (`PhoenixSignatureCard`, which paints with inline styles) on the card ground with a white name and the wave in the
  page colour; the photo frame as a plain orange frame on a dark mat; the Sato mark swapped to its on-dark file; thin
  blue, sky or rainbow rules as the one orange rule.
- **His honour strip** (`rep-honour-strip.tsx`, class `phx-honour-strip`) is drawn on the dark ground with its own
  grid; every accent rule skips it. Its two blue rules wear the wings in dark since 25 Dec 2026, brightest over the
  ranking; in light they stay blue. `.phx-light-island` is for a block that must stay light: the maps and their legends.

After adding a new `bg-white`, hex or gradient class to a portal file, run
`node scripts/generate-portal-dark-palette.mjs` and commit the stylesheet; `tests/portal-dark-theme.test.ts` fails
on a stale copy. Five Tailwind variants are not modelled (`before:`, `checked:`, `file:`, `placeholder:`) and keep
their light values.
