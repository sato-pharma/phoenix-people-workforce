# The CV viewer: selectable text and links, in all three formats

The owner reported on 20 Dec 2026 that copying text from a CV went wrong and its links did not open.
This is the account behind the rule in `.claude/rules/recruitment.md` ("A PDF CV'S SELECTABLE TEXT IS
SIZED BY OUR STYLESHEET, AND ITS LINKS OPEN"). All of it lives in
`src/components/recruitment/cv-preview-modal.tsx` and is pinned by
`tests/cv-linkedin-and-selectable-text.test.ts`.

## One gate for every format

Links open only where the reader may take the CV (`allowDownload`) and never on a page whose phone
numbers are masked (`redactPhones`), because a link can carry the number the mask hides (`tel:`,
`wa.me`). Every address goes through `safeCvLinkHref` (http, https and mailto only) and opens in a new
tab with `noopener noreferrer nofollow`. Printed addresses are found by `findCvTextLinks`, which
calls the same guard.

## PDF (PR 1363)

- pdf.js 6 writes `--font-height` and `--scale-x` on each text span and leaves the size and stretch
  to CSS. Before the fix every span computed 16px with no stretch, so a drag selected beside the
  words. `.cv-text-layer` in `app/globals.css` carries pdf_viewer.css's sizing rules and the
  `endOfContent` block. Re-read them whenever pdf.js is upgraded.
- There was no link layer, so no PDF link could open. Now the PDF's own links (`AnnotationLayer`,
  links only) and the addresses printed as text are both laid, only inside `selectable`.
- Of the 9 newest PDF CVs, 3 had real link annotations and all 9 printed an address as text.

## Word .docx (PR 1366)

- docx-preview copies a hyperlink's href from the applicant's file unchecked and with no target.
  The app's script policy allows inline script, so a `javascript:` link would have run inside
  Phoenix. Every `<a>` now passes the guard and opens in a new tab, or loses its href.
- None of the 7 newest Word CVs had a real hyperlink; each printed 1–3 addresses as text.
  `linkWordText` wraps those addresses in links in place and leaves any address already inside a
  link alone.

## Word 97-2003 .doc

- These are shown as lines of text read on the server (`legacy-doc-text.ts`). `linkDocLine` turns
  each line into React nodes, with an address becoming a link over its own characters, through
  `docLinksAllowed` (the same gate). A masked line is shown masked and never linked.
- 5 of the 7 `.doc` files on candidate records (read 20 Dec 2026) print an email address.

## A finger-sized tap area on a phone, in all three formats

- Fitted to a 375px phone, a CV shows at about 40%, so a printed address measured 6px tall in a
  PDF and 8px in a Word page, and a tap had to land within 3px of its middle. Under
  `@media (pointer: coarse)` every live link gets an invisible `::before` strip at least 32 screen
  pixels tall (`32px / var(--cv-zoom)`, the zoom the viewer hands the stylesheet), centred on the
  words and never wider than them, so side-by-side addresses stay apart. A desktop mouse gets the
  link's own box only.
- PDF links: `.cv-link-layer` (PR 1371). Word links: `.cv-word-view` (the .docx container, named by
  us, never by docx-preview) and `.cv-text-page` (the .doc page). `a[href]` leaves a gated link,
  whose href was removed, as plain words. Measured on a test page at phone width: a tap lands from
  16px above to 15px below the link's middle, against 4px above to 1px below before.
- Pinned by `tests/cv-linkedin-and-selectable-text.test.ts`, sections 7 and 10.

## A scanned CV (a photograph, or a PDF with no real text)

- A photograph has no text on the page, so there is nothing to link where it is printed. The CV
  was read when it arrived (OCR or the vision model), and `ats_candidate_cv_extractions` keeps
  that reading per file as `{ value, confidence }`. The viewer asks the file route for
  `?format=scan-links`; `readScanCvLinks` (`cv-scan-links-db.ts`) takes the newest reading of that
  file, and `scanCvLinksFromFields` (`cv-scan-links.ts`) links the email and LinkedIn only when
  the confidence is not "low" and the value is an address from end to end, through
  `findCvTextLinks`. A phone number is never linked.
- The strip "Read from this scanned CV" sits above the picture, outside the zoom, with a 32px tap
  height, on the same gate as every other CV link. A photograph always asks; a PDF asks only when
  its text layers held fewer than `MIN_PDF_TEXT_LAYER_CHARS` (200) letters and digits, the intake's
  own line for a scan.
- Only the recruitment file route (`files/[id]/download`) knows the file id; every other CV route
  answers `scan-links` with an empty list from `file-response.ts`, never the file itself.
- Read 20 Dec 2026 on production: 9 of the 18 photographed CVs give an email link; none carried a
  LinkedIn reading.
