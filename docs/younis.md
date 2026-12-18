# Younis — the tick's pop-up

The account behind the Younis pop-up rule in `.claude/rules/crm-field-reports.md`.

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
- Proven on Aya Mamdouh's December sheet in Excel desktop: 112 ticks, 112 notes, 112 input messages, line breaks
  kept, no repair; 3 of 112 messages were cut.
- The copied-visit mark (`imported_from_ireports360_at`) is read in `reports.ts` for this display only — the
  pop-up says a copied visit has no clock. `tests/phoenix-crm-imported-history.test.ts` pins that nothing filters
  on it.
