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

**He came back with a ChatGPT card (22 Dec 2026, 15:45):** "fine my score 3 out 10 but godmode premium polish". Its idea stays: white front, one turquoise wave with a gold edge, logo, big blue name; the four packs in a turquoise and warm-yellow scene on the back. The first polish, sent the same day and replaced by the next round:
- Back: a real lit set, traced in 3D (turquoise sweep, one yellow plinth, window sun from the left), the real pack photos relit from that light with true cast and contact shadows. The old "pasted on" look had two causes: the can cut-outs carried a baked studio shadow, and Ivyronc was a small copy (the sharp original is `F:\Sato Identity\3 Website images\products\ivyronc.png`).
- Front: two turquoise bands, a gold edge that swells and tapers like the logo's waves, PEDIA in white, the address added. A sunlit fill in the wave (muddy) and braided logo waves (tangled) were tried and dropped.
- Colours are held inside what CMYK can print: #74DED2 itself is out of range and prints as about #88CDC4.
- Files: the folder root holds the Ali Mohamed print file and picture, and one print file for all 37 (37 fronts, one shared back). Builder: `Source\polished card\` - `scene\fin.py` renders the back, `print\build.py <back.png> <out.pdf> <hrId|ALL>` makes the PDF (it needs `people.json`, `fonts`, `img` and `press.icc` from `Source\`).

**Round of 16:15 to 16:25 (22 Dec 2026), his words:** a very thin gold frame on the back; no "Pedia" on the front; tidier address, phone and email; then "NO DO A REAL HHEAVY BIG PREMIUM POLISH GODMODE". My first try, stacked paper waves with gold edges, he called "SCALE FISH": never repeat parallel bands or stacked wave layers on this card. What replaced it, sent the same day and NOT YET APPROVED for print:
- Front: one sheet of turquoise silk in long uneven folds, its edge turned over to show a gold satin lining that opens, narrows and opens again. Rendered as a real surface with studio light (`scene\silk.py`, variant F in `v.json`), not drawn. White paper stays free of ink.
- Contacts: four lines, one size, one weight, even steps, beside a thin gold line. No PEDIA.
- Back: the same silk hung behind the packs on the front's diagonal and settling into the floor (`scene\back3.py`, variant D in `vb.json`), the plinth in the lining's satin gold, a 0.22 mm gold frame 3 mm inside the cut, drawn as a vector.
- Build: `ART=<front silk.png> python build.py <back scene.png> <out.pdf> <hrId|ALL>` in `Source\\polished card\\print\\`; both finished pictures sit beside it. The round before is in `Superseded 22 Dec - flat wave and sunlit set\\`.

**He asked for an honest score (22 Dec 2026, about 16:45); I gave the silk card 8 out of 10 and he said "Fix them".** The version sent after that, still NOT YET APPROVED for print:
- The flat yellow block became a round satin gold podium (`scene\back4.py`, variant D in `vb.json`); the front is variant I in `v.json`. Gold runs from bronze to champagne, because a yellow ramp reads as yellow, not metal.
- One name size (13.55 pt) and one contact size (6.5 pt) for all 37; the silk's edge moved about 3 mm right to make room. Small text is two inks only.
- Gold frame 0.22 mm, now 4 mm inside the cut. One white and one light for the four packs.
- What still caps it: gold in ordinary ink (real metal needs foil at the printer) and four separately shot pack photos.
- Asked and not answered: the breast-milk notice the Lacto flyer carries is not on this card.
- The silk round before it is in `Superseded 22 Dec - silk with a flat block`.

**The gold foil version (22 Dec 2026, about 19:30; "Make the foil version"), NOT YET APPROVED for print.** I first scored the card before it 9.3, he asked "is this an honest score ?", and the honest figure was about 8.5: score strictly, once.
- Four files named `Pedia business card - GOLD FOIL - ...` sit beside the ink version, which stays: picture, Ali's print file, all 37, and the foil plates (page 1 front, page 2 back).
- Real metal: the lit folds of the gold lining, the line beside the contacts, the back frame. Spot colour named "Gold Foil", overprinting; frame and line are 0.28 mm there because thinner foil can break. The podium and can lids stay ink.
- The picture is a simulation; no paper proof exists. The printer should make one foil proof before the full run.
- Scripts in `Source\polished card\foil\`: `foil.py` (shapes), `foilbuild.py <front> <back>`, `foilcheck.py`, `foilview.py`. They expect the scratch layout (`final` beside `pol`, plus the `print` folder's inputs).

**The LACTO card (22 Dec 2026, about 21:00) is the APPROVED version.** 🔒 He approved it for print on 22 Dec 2026, about 21:50, in his own words ("approve the Lacto card for print"), 36 people. The files for the printer are in `APPROVED 22 Dec 2026 - for the printer`; any later change needs his word and new files. Not known yet: whether it was sent to a printer, and no real foil sample exists. Over the four-pack foil card he said the card is "very nice" but wants the focus on Lacto Advanced, because doctors do not notice the word "Advanced" on the can.
- Front: the SATO logo only, with the silk and gold lining. Back: the Lacto Advanced logo from the drop card, large on the left, and the two cans on the gold podium on the right, inside the thin gold frame.
- 🔴 **Never put the Lacto logo on the front.** Tried floating on the white (he called it awful) and inside the silk; his last word: the Lacto logo at the front is very bad, keep it on the back, Sato logo on the front. The cans-only back went with it.
- Lacto is the only product in this first wave. Guamusin will probably leave the Pedia line, his words. A second wave is Lacto plus TigoGrow when TigoGrow launches, with the Tigo character (`F:\TigoGrow\character\`).
- Four files named `Pedia business card - LACTO - ...`: picture, Ali's print file, all 37, foil plates. Checked: every name and email is at least 3.45 mm clear of the silk; gold foil on both sides; no RGB; heaviest ink 292%.
- Sources: `Source\polished card\lacto card\` (the finished scene, names and checks in `final build\`); build `python foilbuild.py ../pol/fU.png ../pol/kR.png` in the scratch layout (`final` beside `pol`). The dropped front is `fS2.png`, `s2.sh`.
- When a layout changes, measure `gannatallah.ameralnabawy@satopharma.com` and "Dr. Mohamed Ahmed Salem" against the artwork: the longest email and the longest name.
- 🔒 **Cans slightly smaller: his pick, about 21:25** ("Use smaller cans"): cans and podium at 90%, same silk, same logo. Back scene `kR.png`, made by `back7.py R` with `silk7.py` (whole-number waves: the older cloth had a faint hairline left of the podium). The larger-can files are in `Superseded 22 Dec - lacto larger cans`.
- 🔒 **"Dr." before every name, all 37** (his word, 22 Dec, about 21:32: "add Dr before their names"); `build.py` in `final build` adds it. "Nora Samir Selim" is right although HR says Norhan: it is the name on her own card request of 14 October.
- 🔒 **His name review (22 Dec, about 21:40): 36 people, not 37.** Mina Shehata removed from the cards (his HR record untouched). Card names: Ali Mohamed Ali, Mohamed Salem, Mohamed Hafez, Shahd Ghoneim (was Shahd Mohamed). He dictates, so "Muhammad" is Mohamed: spellings follow HR and the emails. `people.json` in `final build` is the approved list; `people-37.json` is the one before.
- **Ali Mohamed's card title is "Head of Pharmaceutical Sales"** (his word, 22 Dec, about 21:28). CARD ONLY: his HR record still says National Sales Manager, so set `fields.title` again if `people.json` is ever re-read from HR.
- 🔒 **Saved as an identity, his word (22 Dec, about 21:42):** the skill `pedia-lacto-business-card` in `~/.claude/skills/`. It holds the design, the build kit, the back scene and the rejected list, with a placeholder person only; its build gives the approved 37 pages back exactly. Start there, not from the scripts above.
- 🔒 **The card names are now the Phoenix nicknames (his word, same message), 36 of 36, without "Dr.":** nine changed, 27 were already right: Shahd Ghoneim, Ganat Haraz, Mohamed Hafez, Merna Youssef, Hagar Abu Zeid, Ibrahim Hawas, Nora Samir Selim, Mohamed Salem, Ali Mohamed Ali. Full legal names untouched. Old values: `F:\Phoenix Workforce\data-repair-backups\2026-12-22-pedia-nicknames-before.json`.
- The breast-milk notice was put to him three times and never answered; this card does not carry it.

**Why:** every rejected version added something invented or busy. Going the other way, to empty flat colour, was rejected too as plain and template-like.

**How to apply:** for any new Sato piece start from the pieces he already approved (the pedia-identity examples, the LinkedIn identity, his own card in `src/lib/business-cards/`), never from an invented mark or pattern. Files: `F:\Phoenix Workforce\Pedia Business Card\`; builder in `Source\`: `python dirs.py <hrId>` draws A to D for one person, then `samples.py` adds the press profile and the pictures. The official logo SVG is a rough trace (bumps and spurs show from about 10 mm high in print); `cleanlogo.py` writes a smoothed copy, `img/logo-clean.svg`, for this card only - the repo file is untouched. True CMYK, profile read from his approved card. All 37 active Pedia people fit. The standard Phoenix card is separate and is not replaced. Related: [[product-flyers-start-from-a-chatgpt-hero-photo]].

**Every design of 22 Dec 2026 in order (he asked for it to send to someone):** 24 numbered pictures and one overview page in `F:\Phoenix Workforce\Pedia Business Card\All card designs - first to last - 22 Dec 2026`. Pictures only, for showing; the approved print files stay in `APPROVED 22 Dec 2026 - for the printer`.
