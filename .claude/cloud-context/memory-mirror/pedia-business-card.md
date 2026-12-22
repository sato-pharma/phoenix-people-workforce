---
name: pedia-business-card
description: "The Pedia business card (22 Dec 2026): Sato identity merged with Pedia's - what he rejected and why, the design that stands, where the builder is and how to print the whole line."
metadata:
  type: project
---

On 22 Dec 2026 he asked for a premium Pedia business card. SIX looks were rejected the same morning, in this order: the Lacto flyer look, a growth-chart line, a gold drop with engraved lace ("look at the chaos"), an invented "P" mark and wordmark ("no weird shapes"), four packs in a row on white with a green band ("awful"), and the Arabic calligraphy in gold as the hero ("remove it or make it very transparent like a watermark").

**His brief, in his words:** Sato Pharma, line Pedia - merge the Sato identity and the Pedia identity, no strange shapes, corporate and professional, with Pedia's colours and products.

**The seventh rejection (22 Dec 2026, "FUCKEN FUCKIEN AWFUL"):** a white person side with a faint calligraphy watermark, and a green side with all four packs spaced in a row plus a two-part warning line. After it I stopped sending one design at a time and drew four real directions; asked to choose, he wrote "GIVE ME 4 SAMPLES", so each went to him as its own picture and print file:
- A: his approved Sato card layout in Pedia green and gold, product names only. REJECTED the same day ("the first is awful"), though I had recommended it: do not offer the standard card recoloured, with its contact icons and side stripe, as the Pedia card
- B: person side deep green, white logo side, product names only
- C: white front with an aqua panel, all four packs GROUPED on flat aqua on the back
- D: upright 50 x 90 card, product names only

**No choice yet as of 22 Dec 2026.** When he picks, build only that one for the 37 people.

**Why:** every rejected version added something invented or busy. What moved forward used only real company marks, one idea per side, empty space.

**How to apply:** for any new Sato piece start from the pieces he already approved (the pedia-identity examples, the LinkedIn identity, his own card in `src/lib/business-cards/`), never from an invented mark or pattern. Files: `F:\Phoenix Workforce\Pedia Business Card\`; builder in `Source\`: `python dirs.py <hrId>` draws A to D for one person, then `samples.py` adds the press profile and the pictures. The official logo SVG is a rough trace (bumps and spurs show from about 10 mm high in print); `cleanlogo.py` writes a smoothed copy, `img/logo-clean.svg`, for this card only - the repo file is untouched. True CMYK, profile read from his approved card. All 37 active Pedia people fit. The standard Phoenix card is separate and is not replaced. Related: [[product-flyers-start-from-a-chatgpt-hero-photo]].
