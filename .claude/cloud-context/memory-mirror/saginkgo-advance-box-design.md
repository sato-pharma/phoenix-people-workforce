---
name: saginkgo-advance-box-design
description: "Saginkgo Advance carton (new product beside Saginkgo): what he rejected, the picture he picked, where the design and its working files are; the white engraved-line brain box is the base since 04:27, 23 Dec 2026, merged with the white neuron box; his line is Back in balance (06:47); not approved yet"
metadata:
  node_type: memory
  type: project
  originSessionId: 2c5d5107-04dc-4ab8-b5b7-c2a6ff00b0cc
  modified: 2026-12-23T05:09:37.630Z
---

Saginkgo Advance is a new Sato product planned beside today's Saginkgo (which stays as it is). His brief, 22 Dec 2026: a box "above God mode", suitable for Rx, with the Sato identity (the waves on the left side of the box); purpose "Support in managing vertigo, dizziness and balance disorders"; it must be the same water as Saginkgo but a different look on the pharmacy shelf; the prescribers are neurologists, so something neuro on it.

**What he rejected, in order (never offer these again):**
- a gold line-art neuron ("where is the neuro in this"), it read as a tree;
- a pale 3D brain placed on silk, "1 out of 10";
- 🔴 **the green ginkgo-leaf neuron** ("THIS FUCKEN GREEN I DUNNO WHAT IS AWFUL", 23 Dec 04:27): no green;
- an engraved-line brain on a midnight box, "is this the best you can do";
- a spinning blue coil in place of the wave ("awful 1  out of 10", 23 Dec 06:14): I had redrawn the picture when he was talking about the text;
- anything that looks like a ChatGPT picture: glow, sparkles, airbrush ("I want a real design").

**🔴 THE BASE, his word (23 Dec ~04:27): "BUILD ON THIS", with a picture of the WHITE engraved-line box** (first made 22 Dec 23:05, `White box.png`). It overturns the AI concept picture he chose at ~03:00 (neurons with teal leaves) and both boxes built from it.

**What was built on it (sent 23 Dec ~05:25, no verdict yet):** `F:\Saginkgo Advance\White engraved box 23 Dec\` (both boxes, English close-up, two flat faces, full carton PDF, printer PDF). White board; a real brain cut in navy lines; gold cerebellum; light-blue Sato water from the left running into one gold line; Saginkgo navy, Advance gold foil. Vector only, three solid inks (PANTONE 281 C, 292 C, 871 C) plus Gold Foil. Its `source\`: `eng.py` draws the lines (`eng.pkl`), `box7.py build` makes the PDFs, `studio.py photo.png` the photo (`solo.png solo` = one box), `check.py` and `lines.py` the print checks. Type is Dubai and Calibri (Carlito is no longer on the machine).

**🔴 THE MERGE, his word (23 Dec ~05:17, in the shelf-photo session):** "MERGE BETWEEN BOTH BUT THE ATTCHED PIC IN SESSSION 1 IS THE PRIMARY": the white engraved box leads, joined with the white neuron design (`New design 23 Dec`), which he had picked over the nerve cell at 04:43 ("White neuron"). Built by session d71427b2 in `F:\Saginkgo Advance\Merged brain and neuron 23 Dec\`; one session only. My reading, not his words: the neuron may come in, its teal leaves should not.

**🔴 HIS VERDICT ON THE ENGRAVED BOX (23 Dec 05:35 to 06:08):** "THEY AEE SAYING ITS A BIT PALE", "ALSO SAYING NOTHING CATCHY IN IT", "the text itself". The complaint is the TEXT, not the picture: never redraw the brain, the wave or the neuron for it. My reading, not his words: "text" is the lettering; it could also mean the words. At 06:26 he was sent `Four letterings.png` (typed Montserrat and Barlow names, bars, a slanted pair): **"all 4 awful"**. Never set the name in a typed font again: the name is the brand's own Saginkgo letters (`words.json`, `a.art('en')`).

**🔴 WHAT "MERGE" MEANS FOR THE TEXT (found 06:35 by reading the two boxes he picked):** the white neuron box he chose on the shelf has its own text block, and the first merge dropped it. The merged face now carries it: the brand's Saginkgo letters, ADVANCE in white on a slanted navy plate with a gold foil outline and three gold lines each side, the four amounts in large figures (500 mg Citicoline, 200 mg Ginger, 120 mg Ginkgo Biloba, C + B Vitamins), the ticks line. Code: `source\merge.py balance|steady|none`, then `merge.py sheet balance steady`. The pack picture he called the best (02:53, the duplicated one) has the same parts plus a gold claim bar and ingredient icons.

**🔴 THE SHORT LINE, his pick (23 Dec 06:47): "Back in balance".** He had asked at 06:28 to "show me sample of steady and balance"; `Two sample lines.png` (06:45) showed it beside "Steady again". It sits in blue italic above the level gold line at the right. The whole carton was rebuilt with it by `source\box9.py` (`build`, then `front|back|left|top|bot|right`; `box8.py` rebuilds the rejected coil version over the same file names): English face, Arabic face, left end with name, plate and tablet count. The finished set was sent 07:05 to 07:10 and sits above `source`: `Back in balance, both boxes.png` (`studio.py photo9.png`), `Back in balance, on the shelf.png` (`_tests\faces3.py` then `_tests\shelf3.py`, beside today's Saginkgo), `Back in balance, English and Arabic faces.png`, `Back in balance, end panel.png`, `Saginkgo Advance carton, with cutting lines.pdf` (= `proof.pdf`) and `Saginkgo Advance carton, for the printer.pdf` (= `clean.pdf`). No verdict on the finished carton yet. The photos show the name end on both boxes; on the real carton the other end holds batch and dates and the barcode space. Not yet confirmed by a printer: the finest engraved lines (gaps about 0.04 mm, tapers under 0.07 mm). The Arabic line "عودة إلى التوازن" is my wording, not his: he has not confirmed it. Any line needs Regulatory before print.

The folders `New design 23 Dec`, `Nerve cell design 23 Dec` and `White neuron, shelf version 23 Dec` hold the green-leaf versions.

**Why:** four rounds were lost to drawings he did not recognise as neuro and to pictures that looked computer-made.

**How to apply:** the white engraved box leads; change it, or the merge, in its own `source\`, never start a new art direction unless he asks; keep it flat inks plus foil. Formula, doses and "30 film-coated tablets" came from the reference product (Vertiwin) and are for R&D and Regulatory to confirm; NFSA number, barcode and other ingredients are blank; maker and address are copied from today's box. My reading, not his words: the vertigo wording is a claim the NFSA may question.
