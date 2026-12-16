---
name: phoenix-record-identity
description: The Phoenix record — the look of a PDF report that Phoenix Workforce itself issues. It is the AEGIS paper's anatomy (the owner, 16 December 2026, "get it to Phoenix, remove the cover photo … premium polish it, make it for Phoenix") redrawn in Phoenix's own brand, with no cover page - the emblem and wordmark at the head, the emblem's rising bars as a page gauge, a spine with a square node for every section, a drawing-style title block at the foot, one orange on white. Use it to build or restyle a Phoenix PDF report once the owner has named that report. It is NOT for company papers (hr-premium-identity, SATO-DIS-2026-01), AEGIS documents (aegis-identity), government forms, offer letters, contracts or the Business Review pack.
---

# The Phoenix record

![Page 1 of the specimen, with invented people and figures](examples/page-01.png)

The code is the identity. Never copy its CSS into a report; hand it words and figures.

| File | What it holds |
|---|---|
| `src/lib/pdf/phoenix-record/identity.ts` | colours, page geometry in mm, the rising scale, the CSS |
| `src/lib/pdf/phoenix-record/document.ts` | the content model (`PhoenixRecord`), its blocks, the paginator |
| `src/lib/pdf/phoenix-record/pdf.ts` | `renderPhoenixRecordPdf(record)`, which returns the PDF and its page count |
| `tests/phoenix-record.test.ts` | what may not change |

## Use it

1. Work the figures out in the report's own `src/lib/<domain>/` code. Nothing here computes a figure, reads a clock or touches the database.
2. Build a `PhoenixRecord`: a headline in two phrases (the second prints orange), a lead, opening blocks, then numbered chapters.
3. Call `renderPhoenixRecordPdf(record)`.
4. Look at every page at 150 dpi before anyone else does.

Blocks: `figures` (3 or 4 key numbers, the first in orange), `facts`, `table` (with bars and a total row), `register` (finding and next step), `columns` (two counts through time), `note`, `text`, `list`.

`reference/specimen.ts` uses every one of them, with invented data. Run it from the repository root:

```
node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs .claude/skills/phoenix-record-identity/reference/specimen.ts <out.pdf>
```

## What makes it this look

- **No cover.** Page 1 opens on the headline and the first figures.
- **One signal colour, in two strengths.** Flame `#EA580C` for marks and numerals of 17 pt and up; ember `#C2410C` for small type, because flame on white is only 3.6 to 1. Everything else is ink on white.
- **Orange means something.** The lit part of the scale, a section's node, the first key number, a row that needs attention. Never decoration.
- **Three typefaces, all open licence and in the repository:** Source Serif 4 in its display cut (optical size 48) for headlines, Barlow Semi Condensed for labels and table figures, Inter for reading, with Cairo for Arabic.
- **The key figures and the chapter numbers are engraved**, the way a banknote carries its denomination: a fine outline, a hair of white, and level lines that grow heavier toward the foot. It is a real typeface, Phoenix Numeral (`public/fonts/phoenix-numeral.woff2`), so a figure is still text. Re-cut it with `reference/engrave-numerals.py`. Never below 26 pt, where its lines close up: smaller numerals (the register, the page number) are Source Serif. A long figure brings its whole strip down until it fits, and past that point the strip turns to Source Serif by itself, so write EGP 48.2M, not EGP 48,200,000.
- **Square edges and flat ink.** No gradient, shadow, glow or rounded corner. The one fill is the zebra band.
- **The watermark is an engraving.** The official emblem cut as a banknote carries a portrait: its own black keylines, and between them fine lines that follow each feather, the ring and the bars, swelling in the shade and clearing in the light. One warm ink at 10%, and vector. Re-cut it with `reference/engrave-watermark.py` from the 1024 px original (`public/assets/branding/phoenix-hr-email-signature.png`), never from the 384 px one; never replace it with a faded picture, and never draw a new bird.
- **Bars are engraved too.** A table bar is a gauge of fine upright lines, like the scale at the head. A chart column is a stack of marks, one for each thing counted with a hairline of white between, so say in the caption what a mark is ("Each mark is one person"). Past 60 the columns print solid.
- **Zebra tables** (the owner, 16 December 2026). Every second row stands on a warm grey band at 6%, see-through so the watermark runs on behind it. Rows carry no lines of their own, and a total row is never banded. A total is closed the accountant's way, one rule above it and two beneath.
- **One rule, never two.** A section heading draws its own hairline only when what follows has no ink rule of its own.
- **Numbers sit on their title's baseline**, in the chapters and in the register.
- **It opens on one feather and ends on the whole phoenix** (the owner, 16 December 2026, "more fantastic artistic godmode premium polish"). On page 1 the spine is the quill of an engraved flight feather standing beside the headline. It stops above the first thing tied to the spine, shrinks to as little as 70% to do so, and is left out where even that does not fit. Re-cut it with `reference/engrave-feather.py`.
- **It ends on purpose.** A last line, "End of the report", closes the spine, and is left out rather than given a page of its own. Where the last page leaves 84 mm of white or more, the phoenix prints there in full ink, rising out of a fan of its own plumes, and that page has no watermark. Never on page 1, so a one-page report has none: he asked for no cover picture. Re-cut it with `reference/engrave-plate.py`, which takes the bird from the watermark untouched. It is a fan and never a full circle, with no rim and no lettering, because a rim makes it a seal.
- **It makes no claim.** No stamp, seal, approval, AEGIS name or `SATO-DIS` reference.

## Traps already paid for

- A table rule or band hung from `tr::after` counts as one more column and squeezes the real ones. It hangs from the row's first cell.
- Chromium moves a picture, and each side of a box, to the nearest pixel. Nodes and bullets are whole pixels (8 and 6) or they print oblong, and the feather is laid out at 83 x 309 px and carried into place by a transform, or its quill misses the spine.
- Chromium prints a variable typeface as Type 3 outlines, so Inter and Cairo are cut to fixed weights (`inter-latin-400.woff2` and the rest).
- `withChromiumPage` reports anything thrown inside it as a missing browser, so the overflow refusal is thrown outside.
- A block taller than a page is refused, never cut. Split a long `text` block; tables, registers and lists of ten rows or more already break between pages.
- `null` in a `columns` block is a month with no record. It prints a dash. Pass 0 only when the count is truly zero.
