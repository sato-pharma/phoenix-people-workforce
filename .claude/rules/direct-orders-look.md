---
paths:
  - "src/components/direct-orders/**"
  - "app/**/{direct-orders,direct-orders-in-my-area}/**"
  - "tests/direct-orders-premium-depth*"
---

# Module memory — Direct orders — the look of its screens

**Scope:** How the direct-order screens draw depth and their dark bands, and the invoice image frames that stay flat.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔒 **THIS MODULE'S SURFACES TAKE DEPTH BY APPENDING `platform`'s DEPTH-ONLY TOKENS TO THE GROUND THEY ALREADY DRAW, AND EVERY DARK BAND IS `adminPanelHeaderClassName`** (premium polish, his 2026-09-08 rule, applied 2026-10-09). Measured on `5bba00cf3`: **57** class expressions drawing a four-sided panel ground, **54** of them with no depth at all, and not one file composing the admin tokens. Now **24 of the 34 files** compose them, the band token is used **29** times where fourteen `bg-slate-900` headers and heads were hand-written, and `tests/direct-orders-premium-depth.test.ts` ratchets a flat four-sided ground at **2** — the carve-out below, not a tolerance. A new surface here appends the token and keeps its own border: `--phx-line` is warm **#e0dcd4** where `border-slate-200` is cool **#e2e8f0**, so moving an existing panel onto `adminPanelClassName` recolours it instead of lighting it.
- 🔴 **THE TWO `object-contain` INVOICE IMAGE FRAMES IN `direct-order-invoice-evidence.tsx` STAY FLAT, AND A FILLED DARK PILL HERE IS A PRESSED TAB, NOT A BAND.** A shadow under a photograph of a paper invoice reads as a second sheet of paper behind the first, so the suite names `object-contain` as the carve-out and fails if a tidy-up lifts one. The band assertion matches by ELEMENT (`<thead>`, `<tr>`, `<header>`) for the same reason the recruitment pass had to: `"bg-slate-900 text-white"` is character for character the active state of three tab strips here (`workspace/direct-orders-tab-strip.tsx` and two filter rows in `workspace/direct-orders-workspace.tsx`), so a sweep matching the band by CLASS silently flattens the pressed look.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
