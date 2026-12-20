import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { findCvTextLinks, safeCvLinkHref } from "../src/lib/recruitment/cv-link-href.ts";
import { scanCvLinksFromFields } from "../src/lib/recruitment/cv-scan-links.ts";
import { findLinkedInUrl, linkedInProfileHref } from "../src/lib/recruitment/linkedin-profile.ts";
import { findLinkedInUrl as findLinkedInUrlForTheReader } from "../src/lib/recruitment/rule-extraction/patterns.ts";
import { stripComments } from "./support/comment-strip.ts";

const read = (relative: string) => readFileSync(join(process.cwd(), relative), "utf8");
const servedViewerSource = () => read("public/pdfjs/pdf.min.mjs");

/** The body of the `{ … }` block that opens at `opener`, braces counted. */
function blockAfter(source: string, opener: string): string {
  const start = source.indexOf(opener);
  assert.ok(start >= 0, `the viewer still opens ${opener}`);
  let depth = 0;
  for (let index = start + opener.length - 1; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(start, index + 1);
  }
  assert.fail(`${opener} never closes`);
}

/**
 * Two things the owner asked for together on 2026-09-18.
 *
 * ONE: a LinkedIn button beside WhatsApp, Shortlist and Reject whenever the CV gave a LinkedIn
 * profile, that opens that person's profile. On the screening page's decision bar and in the
 * recruitment tab's candidate profile.
 *
 * TWO: the text of a CV can be selected and copied, in both tabs. A PDF is painted onto a canvas,
 * which is a picture, so pdf.js's text layer now lies over it — but NEVER where the reader may not
 * take the document away (the manager's portal) and never over a page whose phone numbers were
 * painted out, because the text under a black box is still text.
 */
export function runCvLinkedInAndSelectableTextTests() {
  // ── 1 · The link only ever goes to a LinkedIn profile ────────────────────────────────────────
  //
  // The stored column is written by the AI reader, record merges and hand edits, none of which
  // checks the host. The button must link to what the rule reader would have found, or to nothing.
  assert.equal(
    linkedInProfileHref("linkedin.com/in/mona-ali-5a1b2c/"),
    "https://www.linkedin.com/in/mona-ali-5a1b2c",
    "a bare address becomes the full https profile address",
  );
  assert.equal(
    linkedInProfileHref("https://eg.linkedin.com/in/ahmed-samir"),
    "https://www.linkedin.com/in/ahmed-samir",
    "a country subdomain opens the same profile on the main site",
  );
  assert.equal(
    linkedInProfileHref("[LinkedIn](https://www.linkedin.com/in/karim-adel-0b1c2d3e)"),
    "https://www.linkedin.com/in/karim-adel-0b1c2d3e",
    "a markdown link, as pdf-parse emits them, still resolves to the profile",
  );
  for (const nothing of [null, undefined, "", "   "]) {
    assert.equal(linkedInProfileHref(nothing), null, `no profile, no button: ${JSON.stringify(nothing)}`);
  }
  for (const notAProfile of [
    "https://www.facebook.com/mona.ali",
    "https://mona-portfolio.example/about",
    "https://www.linkedin.com/company/sato-pharma",
    "javascript:alert(document.cookie)",
  ]) {
    assert.equal(
      linkedInProfileHref(notAProfile),
      null,
      `a LinkedIn button must never open something that is not a LinkedIn profile: ${notAProfile}`,
    );
  }
  // A hostile value that CONTAINS a profile address still yields only the fixed https address.
  const smuggled = linkedInProfileHref("javascript:alert(1)//linkedin.com/in/x-y");
  assert.equal(smuggled, "https://www.linkedin.com/in/x-y", "only the profile address survives, never the scheme around it");
  for (const value of [
    "linkedin.com/in/mona-ali-5a1b2c/",
    "https://eg.linkedin.com/in/ahmed-samir",
    "javascript:alert(1)//linkedin.com/in/x-y",
    "http://www.linkedin.com/in/%D9%85%D9%86%D9%89",
  ]) {
    const href = linkedInProfileHref(value);
    assert.ok(
      href && /^https:\/\/www\.linkedin\.com\/in\/[A-Za-z0-9%_\-/]+$/.test(href),
      `every link is the fixed host plus a plain slug: ${value} -> ${href}`,
    );
  }
  // One matcher: the reader that fills the column and the button that reads it cannot drift apart.
  assert.equal(findLinkedInUrlForTheReader, findLinkedInUrl, "the CV reader and the button share ONE LinkedIn matcher");

  // ── 2 · The screening row carries the checked link, never the raw column ─────────────────────
  const workspace = stripComments(read("src/lib/recruitment/screening-workspace.ts"));
  assert.match(
    workspace,
    /linkedinUrl: linkedInProfileHref\(candidate\.linkedinUrl\),/,
    "the screening row resolves the profile on the server, through the same guard",
  );

  // ── 3 · The screening decision bar: beside WhatsApp, before the verdicts, a new tab ──────────
  const header = stripComments(read("src/components/recruitment/workstation/workstation-review-header.tsx"));
  const decisionsStart = header.indexOf("const decisions = (");
  const decisionsEnd = header.indexOf("const afterBands = (", decisionsStart);
  assert.ok(decisionsStart > 0 && decisionsEnd > decisionsStart, "the decision strip must still be one shared fragment");
  const decisions = header.slice(decisionsStart, decisionsEnd);
  assert.match(
    decisions,
    /\{row\.linkedinUrl \? \(\s*<DecisionLink\s+href=\{row\.linkedinUrl\}/,
    "the decision strip shows a LinkedIn link when, and only when, the row has a profile",
  );
  const whatsApp = decisions.indexOf('label="WhatsApp"');
  const linkedIn = decisions.indexOf('label="LinkedIn"');
  const shortlist = decisions.indexOf('label="Shortlist"');
  const reject = decisions.indexOf('label="Reject"');
  assert.ok(
    whatsApp > 0 && whatsApp < linkedIn && linkedIn < shortlist && shortlist < reject,
    "LinkedIn sits beside WhatsApp and before Shortlist and Reject — in the fragment BOTH bands render",
  );
  const decisionLink = header.slice(header.indexOf("function DecisionLink("));
  assert.match(
    decisionLink,
    /<a className=\{cn\(DECISION_SHAPE, decisionRest\("info"\)\)\} href=\{href\} rel="noopener noreferrer" target="_blank"/,
    "it opens in a new tab, so the queue, the open panels and a half-typed reason survive the look-up",
  );

  // ── 4 · The recruitment tab's candidate profile: beside the WhatsApp reply ───────────────────
  const recruitment = stripComments(read("src/components/recruitment/recruitment-workspace.tsx"));
  assert.match(
    recruitment,
    /<WhatsAppReplyBox candidateId=\{profile\.candidate\.id\} \/> : null\}\s*<LinkedInProfileLink linkedinUrl=\{profile\.candidate\.linkedinUrl\} \/>/,
    "the profile panel puts LinkedIn right beside its WhatsApp reply",
  );
  const profileLink = recruitment.slice(recruitment.indexOf("function LinkedInProfileLink("));
  assert.match(
    profileLink,
    /const href = linkedInProfileHref\(linkedinUrl\);\s*if \(!href\) return null;/,
    "the profile panel's link goes through the same guard and draws nothing without a profile",
  );
  assert.match(profileLink, /rel="noopener noreferrer" target="_blank"/, "and opens in a new tab too");

  // ── 5 · The CV's text is selectable — and never where it must not be ─────────────────────────
  const viewerSource = read("src/components/recruitment/cv-preview-modal.tsx");
  const viewer = stripComments(viewerSource);
  // THE HEADLINE. The manager's portal passes allowDownload={false}; a redacted page is painted over
  // on the canvas only. Either one must mean no text layer at all.
  assert.match(
    viewer,
    /const selectable = allowDownload && !redactPhones;/,
    "a text layer only where the reader may take the document AND nothing on it was painted out",
  );
  const textLayers = viewer.match(/new pdfjsLib\.TextLayer\(/g) ?? [];
  assert.equal(textLayers.length, 1, "exactly one place builds a text layer");
  const gate = viewer.indexOf("if (selectable) {");
  const build = viewer.indexOf("new pdfjsLib.TextLayer(");
  const gateEnd = viewer.indexOf("if (!active) return;", build);
  assert.ok(gate > 0 && gate < build && build < gateEnd, "and it is built only inside the `selectable` branch");
  const paint = viewer.indexOf("if (redactPhones) {", viewer.indexOf("page.render("));
  assert.ok(paint > 0 && paint < gate, "the phone numbers are painted out before anything else is laid over the page");
  assert.match(
    read("src/components/employee-portal/candidate-cv-actions.tsx"),
    /allowDownload=\{showPhoneNumbers\}/,
    "the manager's portal offers the download only to the reservation holder — whose page is also unredacted, so only he can select its text",
  );
  // `docTextUrl` joined the list on 2026-09-27 with the legacy-.doc read — it is the same file URL
  // in the doc-text mode, so it changes together with bytesUrl and adds no extra redraw.
  // `scanLinksUrl` and `scanLinksAllowed` joined on 2026-12-20 for the same reason: the first is the
  // same file URL again, the second is read from the two switches already in the list.
  assert.match(
    viewer,
    /\}, \[kind, bytesUrl, docTextUrl, scanLinksUrl, scanLinksAllowed, fileName, mimeType, redactPhones, allowDownload\]\);/,
    "a change to either switch redraws the page, with or without its layer",
  );

  // The layer has to land on the words. It is sized from the canvas's own scale, and the canvas is
  // never shrunk underneath it by the admin shell's `max-width: 100%` on every canvas.
  assert.match(
    viewer,
    /pageBox\.style\.setProperty\("--total-scale-factor", String\(viewport\.scale \* viewport\.userUnit\)\);/,
    "the layer uses the scale the canvas was drawn at",
  );
  assert.match(viewer, /canvas\.style\.maxWidth = "none";/, "the shell's canvas cap cannot shrink the page under its text");
  assert.match(viewer, /textLayer\.className = "cv-text-layer";/, "the layer wears the class its stylesheet targets");

  // A layer that fails costs the selection, never the CV.
  const layerCatch = viewer.slice(viewer.indexOf("} catch (layerError) {"), gateEnd);
  assert.ok(layerCatch.length > 0, "a failed text layer is caught on its own");
  assert.doesNotMatch(layerCatch, /setError\(/, "and does not replace the page with an error");
  assert.match(layerCatch, /stage: "text-layer"/, "it is reported under its own stage");

  // The stylesheet: transparent ink, including while selected — the app's own ::selection rules
  // colour selected text, which over a canvas showing the same word prints it twice.
  const css = read("app/globals.css");
  assert.match(
    css,
    /\.cv-text-layer :is\(span, br\) \{[^}]*color: transparent;[^}]*\}/,
    "the layer's text is invisible — the ink comes from the canvas",
  );
  assert.match(
    css,
    /\.cv-text-layer :is\(span, br\)::selection \{\s*color: transparent;\s*\}/,
    "and stays invisible when selected, beating the app's ink-coloured ::selection",
  );

  // ── 6 · The selectable text lands ON the printed words (owner, 20 Dec 2026) ────────────────────
  //
  // pdf.js 6 writes `--font-height` and `--scale-x` on every span and leaves the font size and the
  // stretch to the stylesheet. Without these rules every span was 16px and unstretched, so a drag
  // selected beside the words and a copy carried the wrong ones. Both halves are pinned: the
  // served build still hands the numbers over that way, and the stylesheet still turns them into a
  // size and a stretch.
  assert.ok(
    servedViewerSource().includes("--font-height") && servedViewerSource().includes("--scale-x"),
    "the served pdf.js still sizes its text through --font-height and --scale-x — if it stopped, re-read web/pdf_viewer.css",
  );
  assert.match(
    css,
    /--text-scale-factor: calc\(var\(--total-scale-factor\) \* var\(--min-font-size\)\);/,
    "the text's scale comes from the canvas's own scale",
  );
  const runRule = css.match(/\.cv-text-layer > :not\(\.markedContent\),\s*\.cv-text-layer \.markedContent span:not\(\.markedContent\) \{([^}]*)\}/);
  assert.ok(runRule, "every run of the layer's text has a sizing rule");
  assert.match(runRule[1], /font-size: calc\(var\(--text-scale-factor\) \* var\(--font-height\)\);/, "a run is as tall as the word under it");
  assert.match(runRule[1], /transform: rotate\(var\(--rotate\)\) scaleX\(var\(--scale-x\)\)/, "and as wide");
  assert.match(css, /\.cv-text-layer\.selecting \.endOfContent \{\s*top: 0;\s*\}/, "a drag across a gap never jumps to the end of the page");
  assert.match(viewer, /endOfContent\.className = "endOfContent";/, "the viewer lays that block under the text");

  // ── 7 · The links printed in a CV open — only web pages and email, only where text may be taken ─
  assert.equal(safeCvLinkHref("https://www.linkedin.com/in/x"), "https://www.linkedin.com/in/x");
  assert.equal(safeCvLinkHref("mailto:a.b@gmail.com"), "mailto:a.b@gmail.com");
  for (const refused of ["javascript:alert(1)", "data:text/html,x", "file:///c:/x", "/relative", "tel:+201000000000", "", null]) {
    assert.equal(safeCvLinkHref(refused), null, `a CV link never opens ${JSON.stringify(refused)}`);
  }
  assert.deepEqual(
    findCvTextLinks("Giza • +20 120 702 7734 • ramy.samuel89@gmail.com • linkedin.com/in/ramytanas"),
    [
      { start: 26, end: 49, href: "mailto:ramy.samuel89@gmail.com" },
      { start: 52, end: 77, href: "https://linkedin.com/in/ramytanas" },
    ],
    "an email and a LinkedIn printed as plain text each become a link over exactly their own characters",
  );
  assert.deepEqual(
    findCvTextLinks("Portfolio: www.example.com/work."),
    [{ start: 11, end: 31, href: "https://www.example.com/work" }],
    "a trailing full stop is not part of the address",
  );
  assert.deepEqual(findCvTextLinks("Faculty of Pharmacy, 2011 – 2015"), [], "plain words are never a link");

  // Exactly one link layer, and it is built only where the text layer is: a link can carry the
  // phone number a redacted page paints out (tel:, wa.me), and a reader who may not take the CV
  // away may not lift its addresses either.
  assert.equal((viewer.match(/new pdfjsLib\.AnnotationLayer\(/g) ?? []).length, 1, "exactly one place builds the link layer");
  const selectableBlock = blockAfter(viewer, "if (selectable) {");
  assert.match(selectableBlock, /new pdfjsLib\.AnnotationLayer\(/, "the PDF's own links are laid only inside the `selectable` branch");
  assert.match(selectableBlock, /layTextLinks\(pageBox, textLayer, linkLayer, annotated\);/, "and so are the addresses found in its text");
  assert.match(selectableBlock, /stage: "link-layer"/, "a failed link layer is reported under its own stage, never the CV's");
  assert.match(selectableBlock, /annotation\.subtype === "Link" && safeCvLinkHref\(annotation\.url\) !== null/, "only links whose address passes the guard are drawn");
  assert.match(viewer, /link\.target = "_blank";\s*link\.rel = "noopener noreferrer nofollow";/, "a PDF link opens in a new tab");
  assert.match(viewer, /anchor\.target = "_blank";\s*anchor\.rel = "noopener noreferrer nofollow";/, "and so does a text link");

  // A finger-sized tap area on a touch screen (owner, 20 Dec 2026). Fitted to a 375px phone the CV
  // shows at 38% and a printed address's box measured 6px tall. The strip is sized in SCREEN pixels
  // — 32px divided by the same zoom the page wears — grows only up and down so side-by-side
  // addresses never cover each other, and only where the pointer is a finger.
  assert.match(viewer, /style=\{\{ zoom, "--cv-zoom": zoom \}/, "the viewer hands its zoom to the stylesheet beside the zoom itself");
  const coarse = css.match(/@media \(pointer: coarse\) \{\s*\.cv-link-layer :is\(\.linkAnnotation > a, \.cv-text-link\)::before \{([^}]*)\}/);
  assert.ok(coarse, "both kinds of PDF link get a tap area, and only under a coarse pointer");
  assert.match(coarse[1], /height: max\(100%, calc\(32px \/ var\(--cv-zoom, 1\)\)\);/, "at least 32 screen pixels tall at any zoom");
  assert.match(coarse[1], /left: 0;\s*right: 0;/, "never wider than the link, so neighbouring addresses stay apart");
  assert.match(coarse[1], /top: 50%;[\s\S]*transform: translateY\(-50%\);/, "centred on the printed words");

  // ── 8 · A Word CV's links: guarded, in a new tab, and its printed addresses open (20 Dec 2026) ──
  //
  // docx-preview copies a Word hyperlink's address into an <a> unchecked and with no target, and
  // this app's script policy allows inline script, so a `javascript:` link in an applicant's file
  // would have run inside Phoenix. Every anchor the Word view holds now passes `safeCvLinkHref`
  // or loses its href — on the same gate as a PDF's links — and the addresses the CV prints as
  // plain text (every one of the seven newest Word CVs) are linked where they stand.
  const wordGate = viewer.match(/const wordLinksAllowed = ([^;]+);/);
  assert.ok(wordGate, "the Word view decides once whether its links may open");
  assert.equal(wordGate[1].trim(), "allowDownload && !redactPhones", "on the PDF's gate: never where the CV may not be taken, never on a redacted page");
  const anchorLoop = blockAfter(viewer, 'for (const anchor of container.querySelectorAll("a")) {');
  assert.match(anchorLoop, /wordLinksAllowed \? safeCvLinkHref\(anchor\.getAttribute\("href"\)\) : null/, "every Word hyperlink's address goes through the guard");
  assert.match(anchorLoop, /anchor\.target = "_blank";\s*anchor\.rel = "noopener noreferrer nofollow";/, "and opens in a new tab");
  assert.match(anchorLoop, /anchor\.removeAttribute\("href"\);/, "a refused or gated address leaves the words without a link");
  assert.equal((viewer.match(/linkWordText\(container\)/g) ?? []).length, 1, "exactly one place links a Word CV's printed addresses");
  assert.match(viewer, /if \(wordLinksAllowed\) linkWordText\(container\);/, "and only where its links may open");
  const wordLinker = blockAfter(viewer, "function linkWordText(container: HTMLElement) {");
  assert.match(wordLinker, /closest\("a"\)/, "an address already inside a link is left to that link");
  assert.match(wordLinker, /findCvTextLinks\(text\)/, "it finds addresses with the same finder as a PDF's text");
  assert.match(wordLinker, /anchor\.target = "_blank";\s*anchor\.rel = "noopener noreferrer nofollow";/, "a printed Word address opens in a new tab");
  assert.match(css, /\.cv-word-link \{[^}]*color: inherit;[^}]*\}/, "a linked Word address keeps the CV's own ink");

  // ── 9 · A Word 97-2003 (.doc) CV's printed addresses open too (owner, 20 Dec 2026) ───────────
  //
  // Those files are shown as lines of text, so each line is linked as React nodes, on the same
  // gate. A masked page shows the masked line and nothing else: never a link that could carry the
  // number the mask hides.
  const docGate = viewer.match(/const docLinksAllowed = ([^;]+);/);
  assert.ok(docGate, "the .doc view decides once whether its links may open");
  assert.equal(docGate[1].trim(), "allowDownload && !redactPhones", "on the same gate as a PDF's and a .docx's links");
  assert.match(
    viewer,
    /\{redactPhones \? maskPhoneLike\(line\) : docLinksAllowed \? linkDocLine\(line\) : line\}/,
    "a .doc line is masked, or linked where links may open, or left as plain text",
  );
  assert.equal((viewer.match(/linkDocLine\(line\)/g) ?? []).length, 1, "exactly one place links a .doc CV's lines");
  const docLinker = blockAfter(viewer, "function linkDocLine(text: string): ReactNode[] {");
  assert.match(docLinker, /findCvTextLinks\(text\)/, "it finds addresses with the same finder, which guards every one");
  assert.match(docLinker, /rel="noopener noreferrer nofollow" target="_blank"/, "a printed .doc address opens in a new tab");
  assert.match(docLinker, /className="cv-word-link"/, "and keeps the CV's own ink");

  // ── 10 · A Word CV's links get the same finger-sized tap area (owner, 20 Dec 2026) ──────────
  //
  // An 816px Word page fitted to a phone measured a linked address 8px tall, a tap landing only
  // within 3px of its middle. Both Word views get the PDF's strip; `a[href]` leaves a gated link
  // (its href removed) as plain words, and the container is named by us, never by docx-preview.
  assert.match(viewer, /<div className="cv-word-view" ref=\{docxContainerRef\} \/>/, "the .docx view is named for the stylesheet");
  assert.match(viewer, /className=\{`cv-text-page /, "the .doc view keeps the name the stylesheet reaches it by");
  const wordCoarse = css.match(
    /@media \(pointer: coarse\) \{\s*:is\(\.cv-word-view, \.cv-text-page\) a\[href\] \{\s*position: relative;\s*\}\s*:is\(\.cv-word-view, \.cv-text-page\) a\[href\]::before \{([^}]*)\}/,
  );
  assert.ok(wordCoarse, "every live link in a .docx or .doc CV gets a tap area, and only under a coarse pointer");
  assert.match(wordCoarse[1], /content: "";/, "the strip is drawn");
  assert.match(wordCoarse[1], /position: absolute;/, "over the link, not in the text's flow");
  assert.match(wordCoarse[1], /height: max\(100%, calc\(32px \/ var\(--cv-zoom, 1\)\)\);/, "at least 32 screen pixels tall at any zoom");
  assert.match(wordCoarse[1], /left: 0;\s*right: 0;/, "never wider than the link");
  assert.match(wordCoarse[1], /top: 50%;[\s\S]*transform: translateY\(-50%\);/, "centred on the printed words");

  // ── 11 · A scanned CV's addresses, from the reading stored when it arrived (20 Dec 2026) ──────
  //
  // A photograph has no text on the page to link, but the CV was read on arrival and each field
  // is stored as { value, confidence }. Only a confident reading that IS an address end to end
  // becomes a link, through the same guard as a printed one.
  assert.deepEqual(
    scanCvLinksFromFields({
      email: { confidence: "high", value: "hanaa.farouk@example.com" },
      linkedinUrl: { confidence: "medium", value: "linkedin.com/in/hanaa-farouk" },
      phone: { confidence: "high", value: "01000000000" },
    }),
    [
      { href: "mailto:hanaa.farouk@example.com", kind: "email", label: "hanaa.farouk@example.com" },
      { href: "https://linkedin.com/in/hanaa-farouk", kind: "linkedin", label: "linkedin.com/in/hanaa-farouk" },
    ],
    "a confident email and LinkedIn become links; a phone number never does",
  );
  assert.deepEqual(scanCvLinksFromFields({ email: { confidence: "low", value: "hanaa@example.com" } }), [], "a reading the reader was unsure of is never linked");
  assert.deepEqual(scanCvLinksFromFields({ email: { confidence: "high", value: "hanaa at example dot com" } }), [], "a half-read email is never linked");
  assert.deepEqual(scanCvLinksFromFields({ email: { confidence: "high", value: "mail me: hanaa@example.com" } }), [], "only a value that is an address from end to end");
  assert.deepEqual(scanCvLinksFromFields({ linkedinUrl: { confidence: "high", value: "https://evil.example/in/x" } }), [], "a LinkedIn field opens LinkedIn or nothing");
  assert.deepEqual(scanCvLinksFromFields({ linkedinUrl: { confidence: "high", value: "javascript:alert(1)" } }), [], "no script address");
  assert.deepEqual(scanCvLinksFromFields(null), [], "a CV never read gives no links");

  const scanRoute = read("app/api/recruitment/files/[id]/download/route.ts");
  assert.ok(
    scanRoute.indexOf("assertCandidateFileVisible(access, id)") < scanRoute.indexOf('=== "scan-links"'),
    "the file route answers a scan's addresses only after its access check and fence",
  );
  assert.match(scanRoute, /links: await readScanCvLinks\(id\)/, "from the stored reading of that very file");
  const fileResponse = read("src/lib/recruitment/file-response.ts");
  assert.match(
    fileResponse,
    /if \(params\.get\("format"\) === "scan-links"\) \{\s*return NextResponse\.json\(\s*\{ links: \[\], success: true \}/,
    "every other CV route answers no links, never the whole file",
  );
  const scanGate = viewer.match(/const scanLinksAllowed = ([^;]+);/);
  assert.ok(scanGate, "the viewer decides once whether a scan's addresses may open");
  assert.equal(scanGate[1].trim(), "allowDownload && !redactPhones", "on the same gate as every other CV link");
  assert.match(viewer, /setImageUrl\(objectUrl\);\s*if \(scanLinksAllowed\) void loadScanLinks\(\);/, "a photographed CV asks for its addresses");
  assert.match(
    viewer,
    /if \(selectable && scanLinksAllowed && readableText < MIN_PDF_TEXT_LAYER_CHARS\) void loadScanLinks\(\);/,
    "a PDF asks only when its pages carry less text than the intake's own scan line",
  );
  assert.match(viewer, /readableText \+= countReadableCharacters\(textLayer\.textContent \?\? ""\);/, "counted from the text layers actually laid");
  assert.match(viewer, /safeCvLinkHref\(\(link as CvScanLink\)\.href\) === \(link as CvScanLink\)\.href/, "each address is checked again in the browser");
  const scanStrip = viewer.slice(viewer.indexOf("const scanLinkStrip ="), viewer.indexOf("const documentBody ="));
  assert.match(scanStrip, /rel="noopener noreferrer nofollow"\s*target="_blank"/, "a scan's address opens in a new tab");
  assert.match(scanStrip, /Read from this scanned CV/, "and says where it came from");
  assert.match(scanStrip, /min-h-8/, "with a 32px tap height");
  assert.equal((viewer.match(/\{scanLinkStrip\}/g) ?? []).length, 2, "shown above the CV, outside the zoom, in both layouts");

  // pdf.js's measuring canvas. TextLayer appends an opaque (`alpha: false`) canvas to <body>, one
  // per language. Unhidden, preflight stacks them as 300x150 black blocks under the app shell on
  // every page the tab visits after a CV — the black band in the bottom-left of Direct Orders,
  // 2026-09-19.
  //
  // WHAT IS REQUIRED IS THAT IT IS HIDDEN, not how. pdf.js 5 gave it the class
  // `hiddenCanvasElement` and left the hiding to a stylesheet — ours, since we serve the build
  // ourselves — so the class name was load-bearing and this checked for it. pdf.js 6 stopped
  // relying on anyone else and sets `display:none` inline on the element it creates, which is the
  // stronger fix: there is no longer a name to get wrong. Pinning the 5.x mechanism would now fail
  // on a build that fixed the bug outright, so this asks the build actually served which of the two
  // it does, and holds it to that one. A build that does NEITHER is the 2026-09-19 regression
  // returning, and fails here rather than on a page.
  const servedViewer = read("public/pdfjs/pdf.min.mjs");
  const hidesItself = /style\.cssText\s*=\s*"[^"]*display:\s*none[^"]*"/.test(servedViewer);
  const usesTheClass = servedViewer.includes('"hiddenCanvasElement"');
  assert.ok(
    hidesItself || usesTheClass,
    "the pdf.js build the viewer loads neither hides its measuring canvas inline nor names it hiddenCanvasElement for our stylesheet to hide — unhidden it paints 300x150 black blocks under the app shell on every page visited after a CV, which is the 2026-09-19 regression",
  );
  if (usesTheClass) {
    assert.match(
      css,
      /(?:^|\n)\.hiddenCanvasElement \{[^}]*display: none;[^}]*\}/,
      "this pdf.js build hides its measuring canvas by class, so app/globals.css must still hide that class",
    );
  }
}
