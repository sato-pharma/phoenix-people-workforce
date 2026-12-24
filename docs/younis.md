# Younis — the tick's pop-up, the team tabs, the rep's own month and dropped doctors

The account behind the Younis pop-up and team rules in `.claude/rules/crm-field-reports.md`.

## What the owner asked (18 Dec 2026)

- "a pop-up that appear with the rep comment in this day and the visit time", then "make a pop up appears".
- "give the double visits a color and the chain visits another color" — a double is indigo, a chain teal.
- "Don't show vacations or meetings. This is only for doctors and visits" — never add leave, meetings or the
  rep's calendar to Younis.
- "no pop-up notes appeared when I standed on the tick of the visit" — the reason for the second half below.

## How it is built

- The details ride on `visitDaysByCustomer(…, { details: true })`, the counting read, so a pop-up describes only
  a counted visit. Who went is the row's managers plus `phoenix_crm_visit_companions`.
- **One box per tick** (owner, 18 Dec 2026: "the excel note is doubled" — a tick with a note AND an input message
  opened both at once). The click box is the one every tick has; the note below is added ONLY to a day cut to fit it.
- **Hover, long days only:** an Excel note. ExcelJS draws every note in a 2 × 4 cell box, which over the narrow day
  columns cuts the comment off, so `sizeNoteBoxes` rewrites each VML `x:Anchor` to eight day columns wide.
- **Click, tap or arrow keys:** every tick carries a
  data-validation input message (`younisVisitPrompt`), which Excel opens when the cell is selected. Excel caps it
  at 32 characters of title and 255 of message and repairs the file over them, so a long day is cut at a whole word
  and ends "(more when the mouse rests on the tick)". ExcelJS writes the message's line breaks raw inside the XML
  attribute and Excel reads them as spaces, so the same post-pass rewrites them to `&#10;`.
- Proven on PD-0029's December sheet in Excel desktop: 112 ticks, 112 notes, 112 input messages, line breaks
  kept, no repair; 3 of 112 messages were cut.
- The copied-visit mark (`imported_from_ireports360_at`) is read in `reports.ts` for this display only — the
  pop-up says a copied visit has no clock. `tests/phoenix-crm-imported-history.test.ts` pins that nothing filters
  on it.

## The rep's own month, and dropped doctors (24 Dec 2026)

- His words: "show Younis to reps and make sure the dropped drs are not appearing".
- **The rep.** 85 Medical Reps, one seat each, opened on their own month with no rep to pick and no team file. They read
  it on `crm_visits`, the grant their KPIs pages stand on, because `double_visit_analytics` would open the managers'
  boards.
- **An acting District Manager who covers a rep's area** was first left out: 1 of the 86 rep seats on 24 Dec 2026. The
  owner was asked and said to show it. The seat is now one more tab beside the team, read as the rep's copy
  (`younisSeatFor` → `territory.own` → `repView`), and a team file holds it the same way.
- **What his copy leaves out** (`YounisReport.repView`): the note, the amber "back inside 7 days" and its counts, and the
  red 0 on a field day with no visit. The tracking sheet has kept the same note from a rep since 2026-10-02
  (`showsSpacing`). The Excel has no Note column. Everything else is the sheet his manager reads.
- **Dropped doctors.** `listedCustomers` keeps a doctor dropped during the month, because the Frequency and Coverage tabs
  judge the month he was worked in. On Younis that put 390 dropped doctors on December's sheets across 51 territories on
  24 Dec 2026: 302 nobody had visited, drawn in red as "Not visited", and 88 visited 101 times. `droppedByMonthEnd`
  takes them off in Younis's own loader, so the reports' tabs and the KPIs are unchanged.
- A doctor dropped in December stays on November's sheet: he was on the list all November, and taking him off would
  change a closed month every time somebody is dropped.

## The team tabs and the team file (18 Dec 2026)

- His words: "make every DM in system UI have tabs for his team to transfer between them easily … in the export to
  Excel every tab is made, and the tab in the Excel is named with the name of the rep … So every rep has a page …
  he can select all team, single select, or multiple select, and export." Then: "national sales managers and
  regional managers and marketing … will have region tabs. Based on the region they will choose, they will have
  then the areas." Then: "make a line filter based on the chosen line. Cascadingly, you will show the regions of the
  line chosen."
- A wider viewer walks LINE → REGION → AREA → REP. The region name (`regionName` on the rep seat — "Delta (1)",
  "Alex-BHR") is shared by the lines: measured on production 18 Dec, Delta (1) holds 15 reps — 5 Anti Infective,
  5 Pedia and the rest CNS — so the line comes first, and the regions, their counts and the Excel picker are the
  chosen line's only. Three lines, 86 rep seats (Anti Infective 29, CNS 30, Pedia 27).
- The tabs are plain links; the page and the export route look every territory up in the viewer's own list again.
  A District Manager (`flatTeam`) never gets the line or area step. A level with one choice is not drawn, so a
  viewer of one line starts at the regions and a Regional Manager of one region starts at the areas. A chosen rep
  decides his own line, region and area.
- The Excel picker offers the chosen line's reps of the chosen region, area by area: all, an area, or any reps. `?seats=a,b,c` on the
  export route; one rep keeps his own file name, several are "Younis - <area or region> - N reps - <month>.xlsx".
- Each sheet is the very sheet that rep's own file holds. ExcelJS writes sheet N's notes to `vmlDrawingN.vml`, so
  `sizeNoteBoxes` sizes each sheet's boxes from its own map, keyed by the sheet's id.
- Measured: Upper Egypt 2's 9 reps for December built in 12 seconds (three reps read at once).
