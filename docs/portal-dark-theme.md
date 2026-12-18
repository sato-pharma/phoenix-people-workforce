# The employee portal's dark theme

Owner, 18 Dec 2026: *"Build a dark theme"* — after *"when a rep is using dark theme the system looks very awful"*
(PR 1265 had stopped the phone's browser inverting the light app). His choices: **follows the phone + a switch**,
and **the whole employee portal** (every employee's portal, Phoenix CRM included); admin stays light.

## When it is on

- The account menu holds **Auto · Light · Dark** (`src/components/employee-portal/portal-theme-switch.tsx`).
  Auto is the default and follows the device's `prefers-color-scheme`. The choice is stored per browser under
  `phoenix-theme` in `localStorage`.
- Dark applies **only while a portal screen is drawn** — `isDarkApplied()` in `src/lib/theme/portal-theme.ts`.
  `PORTAL_THEME_BOOT_SCRIPT` (run in `app/layout.tsx` before first paint) decides it from the path; the portal
  shell's `usePortalThemeScope()` keeps it true while mounted, so leaving for an admin page turns it off.
- `<html>` says `color-scheme: dark` only then and `only light` everywhere else (`colorSchemeFor()`), so the
  browser's own forced-dark inversion stays off (the 1265 rule, `tests/forced-dark-opt-out.test.ts`).

## Why the palette is generated

The portal carries about 11,800 hard-coded Tailwind palette classes (`bg-white`, `text-slate-600`,
`bg-[#F0FDF4]` …) against about 2,000 token uses, so a theme built on the `--phx-` tokens alone would leave most
of every page white. `scripts/generate-portal-dark-palette.mjs` (library `scripts/lib/portal-dark-palette.mjs`)
reads Tailwind's own palette and every class used under the portal and writes `src/styles/portal-dark.css`:

- Under `html.dark` it redefines Tailwind's `--color-*` and the portal's `--phx-` grounds. **The look is the
  owner's second call** (18 Dec 2026): the first version (warm blue-grey grounds, every pale hue panel a muddy tint
  of its colour) drew *"the colours don't suit at all and there's no contrast at all"*, and he chose "Redo it,
  stronger". So:
  - a near-black page (`#08080a`), cards one clear step up (`#131316`), neutral greys with no blue or warm cast,
    and white text;
  - no tints: every pale hue panel (50-300) is the neutral panel step;
  - Phoenix orange is the only accent; the status hues (red, rose, amber, yellow, green, emerald) keep their colour
    as bright text, and every other hue's text (blue, indigo, violet …) turns white. Fills from 400 up keep their
    hue (chart bars, dots, buttons);
  - no navy: a dark rail, band, drawer or gradient stop (`bg-[#101a31]`, `bg-slate-900`, `from-slate-950` …) turns
    into the neutral grey of its own lightness (`neutralTwin`), so the sidebar matches the page (owner, the same day:
    *"the colour of the sidebar is not matching with the colour of the desktop"*);
  - every text shade reads 7:1 or better on every dark ground, except the faintest grey (6:1) and orange text
    (6.5:1, so it stays the brand orange).
- What a variable cannot reach — `bg-white` and its alpha forms, arbitrary hex, white gradients, white rings and
  shadows — gets one override rule each, written at the shadowed class's own specificity (the scope sits in
  `:where()`), so a `hover:` colour still wins.
- **A dark band or a filled button keeps its light colours** (`bg-slate-900`, `bg-orange-600`, `bg-black`, the
  portal's `thead th` …), because the white written on it never changes.
- **`.phx-light-island`** keeps a block exactly as designed, light palette and light tokens. His honour strip
  (`rep-honour-strip.tsx`) wears it: his footer design is final.

After adding a new `bg-white`, hex or gradient class to a portal file, run
`node scripts/generate-portal-dark-palette.mjs` and commit the stylesheet; `tests/portal-dark-theme.test.ts` fails
on a stale copy. Three Tailwind variants are not modelled (`before:`, `checked:`, `file:`) and keep their light
values.
