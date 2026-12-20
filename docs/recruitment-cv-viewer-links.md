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
