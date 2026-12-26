# How a table renders inside an email template body

The account behind the module-memory hook in `.claude/rules/notifications.md`, "A TABLE INSIDE A
TEMPLATE BODY OWNS ITS FILLS AND NOT ITS INK". Measured in the Browser pane on 2026-10-09 against
the production planner's reorder alarm, rendered from that day's live `prodplan_alarm_events` rows.

## The two mechanisms that bite

`{{detailsTable}}` is interpolated into the **stored** template body, and the whole interpolated
body then goes through `sanitizeEmailTemplateHtml` (`src/lib/email/email-safety.ts`) before the
layout wraps it. Two consequences, neither visible in the source:

1. **The sanitizer dropped `class`** until 2026-12-26. Every `.phoenix-*` rule in
   `src/emails/phoenix-email-layout.tsx` — including both dark-mode blocks — therefore missed the
   table completely. It now keeps the layout's own class names, and those alone; every other name is
   still dropped.
2. **The table does not own its ink.** `.phoenix-text td, .phoenix-text span { color: … !important }`
   exists in BOTH colour schemes and beats an inline `color:` declaration, while an inline
   `!important` is itself stripped here (the value stops matching the allowed-value pattern). So a
   cell cannot set its own text colour at all.

Measured outcome before the fix: a dark header band with white headings rendered **blank in light
mode**, and white body cells rendered **blank in dark mode** — in both cases the fill came through
and the text did not, because the fill was inline and opaque while the ink was inherited.

## What the grid therefore does

- **Translucent `rgba()` fills over inherited ink** — the same wash reads on a white body and on a
  dark one, so no scheme needs its own text colour.
- **The opaque `bgcolor` attribute is kept** on every row and cell, because Outlook's Word engine
  ignores CSS backgrounds (and has no dark mode to reconcile).
- **The dark-mode blocks re-tint by the `bgcolor` ATTRIBUTE selector** — `td[bgcolor="#f1f5f9"]`
  and friends, in both the `@media (prefers-color-scheme: dark)` block and the `[data-ogsc]` one.

## The allowed-style list is narrower than it looks

`border-bottom`, `text-transform`, `vertical-align`, `white-space`, `border-radius` and
`box-shadow` are all dropped. So a hairline is a whole-cell `border`, and a heading is written in
the case it must appear in rather than upper-cased by CSS. `-webkit-text-fill-color` was ADDED to
`allowedStyles` on 2026-10-09: the layout writes every colour as the `color` /
`-webkit-text-fill-color` pair, and this half used to be stripped, which also quietly affected the
existing metadata table on the same path.

## On a phone

Measured in the Browser pane on 2026-12-26: at 360 px wide all six sample emails (a leave notice, an
approved order, a details table inside a template body, the reorder and expiry alarms, a Rep
Development notice) were 34 to 396 px wider than the screen. A label could not wrap, and an address,
a request ID or a price has no space to wrap at. The layout's phone rules (640 px and under) now:

- **stack a details table**, the label on its own line and its value under it, by class;
- **drop a second button under the first**.

A long code wraps only at its own joints: `escapeWithJointBreaks` (`src/emails/joint-breaks.ts`) puts
a `<wbr>` after the joints `BreakableCode` uses, and the sanitizer lets `wbr` through. From 780 px up
the breaks are switched off: left on, a table shared its columns out differently and wrapped an address
that had fitted one line. The frame is
`width:100%;max-width:680px`, so a window between a phone and a desktop fits too. A grid of five
columns was still 24 px over; the expiry alarm, the only one, has four since the same day. MJML was looked at the same day and not taken: it stacks a table no better,
and it would be a second email layout beside this one.

## In the Gmail app

Found the same day from Can I email's free table (`caniemail.com/api/data.json`), after the phone rules
above were live. **The Gmail app reading a mailbox that is not Google's, which is what a Sato mailbox
is, drops the whole `<style>` block.** Every phone rule is lost and only the inline styles are left, and
those were a computer's. Rendered with the block removed, 360 px wide:

| Email | Over before | Over now |
| --- | --- | --- |
| A details table (marketing, vacation, deductions) | 115 px | 0 |
| The headline figure of an approved order | 153 px | 0 |
| The expiry alarm · the reorder alarm | 157 · 32 px | 0 |
| Rep Development, the probation digest | 92 px | 0 |
| The Satoslim report and its returns reminder | 124 px | 0 |
| The medical cover statement (the Sato letter) | 97 px | 0 |
| An interview invitation with a Zoom link | 185 px | 0 |

So the two halves changed places. **What is inline is the phone's; a computer gets its own spaces back
from a `min-width: 641px` block** (621 px in the Sato and CEO letters), which every computer mail app
reads. Old Outlook reads no `@media`: its spaces stand beside the phone's in `mso-padding-alt`, which the
sanitizer lets through. On a computer every email kept its size, but for a label that no longer wraps.

- **Yahoo Mail reads neither `:nth-child` nor a bare `[bgcolor]` selector**, so the stacking of a table
  inside a template body, which went by both, had never reached most of the company. The rules now go by
  class, and `sanitizeEmailTemplateHtml` keeps the layout's own class names (`allowedClasses`).
- **The headline figure and its badge are two aligned tables**, so the badge drops under by itself.
- **A figure's lines in the Satoslim report are cells, not paragraphs**: with no `<style>` block a `<p>`
  takes back its own 16 px margins, and the sanitizer lets no `margin` through.
- **A pasted link wraps** through `breakLongLinks`: at its joints, and every sixteen letters inside a key
  that is no word. It never touches a tag, and the plain-text part keeps the link in one piece.

Not repaired: "Approved requests" (six columns, 173 px over in every app; not sent in the 90 days before) and
the weekly plan email (16 px; its form is closed). At 320 px several are still over by up to 50 px.
Worked out from the table and measured in a browser, not seen on a real phone.

🔴 **A script that imports the layout through the test loader draws a stand-in, never the email**
(`tests/stubs/phoenix-email-layout.ts`): every width it gives is zero. Compile the real `.tsx` first.

## The two renderers

| Renderer | Shape | Used by |
| --- | --- | --- |
| `renderPhoenixDataGrid` / `renderPhoenixDataGridText` | columnar zebra grid, built to the limits above | the production planner's reorder and expiry alarms |
| `renderPhoenixMetadataTable` / `…Text` | label/value summary | every older email that carries a details table |

Pinned by `tests/email-zebra-survives-sanitizer.test.ts`, which asserts behaviourally against the
real sanitizer and then reads the layout source for the rules a sanitiser cannot be asked about
(no `background` shorthand, no hard-coded text colour, both dark-mode `bgcolor` rules present).
