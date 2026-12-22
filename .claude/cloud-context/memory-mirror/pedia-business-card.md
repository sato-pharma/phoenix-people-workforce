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

**All four rejected the same day ("all are awful").** Asked what was wrong, he ticked every fault: too plain with no wow, looks like a template, wrong colours, packs look pasted on. So flat boxes plus cut-out packs is the wrong METHOD for this card, not a wrong layout.

**The route since then (22 Dec 2026):** the ChatGPT picture, as with the Lacto flyer. He got one reference picture (the four real packs and the logo) and one prompt for both sides of the card, in the approved flyer's colours: bright white, fresh turquoise #74DED2, warm yellow, a thin gold edge; no dark green field. No baby in it, my choice, because a card showing formula also reaches parents. When he sends back the picture he likes, rebuild it for print with the real packs, logo and names laid over it. Do not draw another flat layout.

**He came back with a ChatGPT card (22 Dec 2026, 15:45):** "fine my score 3 out 10 but godmode premium polish". Its idea stays: white front, one turquoise wave with a gold edge, logo, big blue name; the four packs in a turquoise and warm-yellow scene on the back. The polish, sent the same day and NOT YET APPROVED for print:
- Back: a real lit set, traced in 3D (turquoise sweep, one yellow plinth, window sun from the left), the real pack photos relit from that light with true cast and contact shadows. The old "pasted on" look had two causes: the can cut-outs carried a baked studio shadow, and Ivyronc was a small copy (the sharp original is `F:\Sato Identity\3 Website images\products\ivyronc.png`).
- Front: two turquoise bands, a gold edge that swells and tapers like the logo's waves, PEDIA in white, the address added. A sunlit fill in the wave (muddy) and braided logo waves (tangled) were tried and dropped.
- Colours are held inside what CMYK can print: #74DED2 itself is out of range and prints as about #88CDC4.
- Files: the folder root holds the Ali Mohamed print file and picture, and one print file for all 37 (37 fronts, one shared back). Builder: `Source\polished card\` - `scene\fin.py` renders the back, `print\build.py <back.png> <out.pdf> <hrId|ALL>` makes the PDF (it needs `people.json`, `fonts`, `img` and `press.icc` from `Source\`).

**Why:** every rejected version added something invented or busy. Going the other way, to empty flat colour, was rejected too as plain and template-like.

**How to apply:** for any new Sato piece start from the pieces he already approved (the pedia-identity examples, the LinkedIn identity, his own card in `src/lib/business-cards/`), never from an invented mark or pattern. Files: `F:\Phoenix Workforce\Pedia Business Card\`; builder in `Source\`: `python dirs.py <hrId>` draws A to D for one person, then `samples.py` adds the press profile and the pictures. The official logo SVG is a rough trace (bumps and spurs show from about 10 mm high in print); `cleanlogo.py` writes a smoothed copy, `img/logo-clean.svg`, for this card only - the repo file is untouched. True CMYK, profile read from his approved card. All 37 active Pedia people fit. The standard Phoenix card is separate and is not replaced. Related: [[product-flyers-start-from-a-chatgpt-hero-photo]].
