/**
 * The three gaps in "Build it from a document", closed (owner, 19 December 2026: "solve those 3
 * gaps and tailor on this system").
 *
 *   1. TABLES. A Word table reached the assistant one cell per line, and a PDF's columns were
 *      squeezed into one run of words, so the model had to guess which payout sat under which
 *      band. A table must now arrive as `| a | b |` rows, one line per row.
 *   2. LINKS ON A SCANNED PAGE. A link a scan prints cannot be found in any words, so every draft
 *      that carried it was refused as minted and the scan gave the sender no email at all. On the
 *      picture route a link is now a check to open; a picture address is still refused everywhere,
 *      and a link on a page that WAS read in words is still refused when it is not in them.
 *   3. EXCEL, POWERPOINT, iPHONE PHOTOS. All three were refused. A workbook and a deck are read as
 *      rows and lines; an iPhone photo is turned into a JPEG on the sender's screen.
 *
 * The readers run for real here: a Word file, a workbook and a deck are built in memory with jszip
 * and handed to `readSatoSourceDocument`, the same call the route makes. No network, no model.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import JSZip from "jszip";

import { findCeoAssistViolations } from "@/lib/ceo-email/assist";
import {
  documentHtmlText,
  OFFICE_TEXT_STOP_CHARS,
  presentationText,
  workbookText,
} from "@/lib/sato-email/office-text";
import {
  findLinkViolations,
  findPolishViolations,
  unreadLinks,
  type SatoAssistSender,
} from "@/lib/sato-email/polish";
import { readSatoSourceDocument, SatoSourceDocumentError } from "@/lib/sato-email/read-source-document";
import { detectSatoSourceKind, tidySourceText } from "@/lib/sato-email/source-document";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const wp = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const wcell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`;

/** A real .docx: a heading line, a three-row rate table, and a hyperlink whose address is not in its words. */
async function rateCardDocx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://phoenix-hr.satopharma.com/policy" TargetMode="External"/></Relationships>',
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` +
      wp("Semester incentive curve") +
      "<w:tbl>" +
      `<w:tr>${wcell("Achievement")}${wcell("Payout")}${wcell("Amount")}</w:tr>` +
      `<w:tr>${wcell("150%")}${wcell("220%")}${wcell("46,200")}</w:tr>` +
      `<w:tr>${wcell("90%")}${wcell("50%")}${wcell("10,500")}</w:tr>` +
      "</w:tbl>" +
      '<w:p><w:r><w:t xml:space="preserve">Read the policy </w:t></w:r><w:hyperlink r:id="rId9"><w:r><w:t>here</w:t></w:r></w:hyperlink></w:p>' +
      "</w:body></w:document>",
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

/** Workbook parts: a visible target sheet with a percent, a thousands figure and a date, and a hidden lookup sheet. */
function targetWorkbookParts(): Map<string, string> {
  return new Map([
    [
      "xl/workbook.xml",
      '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        '<sheet name="Targets" sheetId="1" r:id="rId1"/><sheet name="Lookup" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>',
    ],
    [
      "xl/_rels/workbook.xml.rels",
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    ],
    ["xl/sharedStrings.xml", "<sst><si><t>Area</t></si><si><t>Achievement</t></si><si><t>Target</t></si><si><t>Due</t></si><si><r><t>Delta</t></r><r><t> 3</t></r></si></sst>"],
    [
      "xl/styles.xml",
      '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>' +
        '<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="9"/><xf numFmtId="3"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    ],
    [
      "xl/worksheets/sheet1.xml",
      "<worksheet><sheetData>" +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="E1" t="s"><v>3</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>4</v></c><c r="B2" s="1"><v>0.92</v></c><c r="C2" s="2"><v>1250000</v></c><c r="E2" s="3"><v>46387</v></c></row>' +
        '<row r="3"><c r="A3" s="0"/></row>' +
        "</sheetData></worksheet>",
    ],
    ["xl/worksheets/sheet2.xml", '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>secret lookup</t></is></c></row></sheetData></worksheet>'],
  ]);
}

/** Deck parts: two slides whose deck order is the reverse of their file numbers, one with a table. */
function deckParts(): Map<string, string> {
  const a = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  return new Map([
    [
      "ppt/presentation.xml",
      `<p:presentation ${a} xmlns:r="r"><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>`,
    ],
    [
      "ppt/_rels/presentation.xml.rels",
      '<Relationships><Relationship Id="rId2" Target="slides/slide1.xml"/><Relationship Id="rId3" Target="slides/slide2.xml"/></Relationships>',
    ],
    ["ppt/slides/slide1.xml", `<p:sld ${a}><a:p><a:r><a:t>Next steps</a:t></a:r></a:p></p:sld>`],
    [
      "ppt/slides/slide2.xml",
      `<p:sld ${a}><a:p><a:r><a:t>Launch</a:t></a:r><a:br/><a:r><a:t>plan</a:t></a:r></a:p>` +
        "<a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>Week</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>Calls</a:t></a:r></a:p></a:txBody></a:tc></a:tr>" +
        "<a:tr><a:tc><a:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></a:txBody></a:tc><a:tc><a:txBody><a:p><a:r><a:t>120</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl>" +
        "</p:sld>",
    ],
  ]);
}

async function zipOf(parts: Map<string, string>): Promise<Buffer> {
  const zip = new JSZip();
  for (const [name, xml] of parts) zip.file(name, xml);
  return zip.generateAsync({ compression: "DEFLATE", type: "nodebuffer" });
}

export async function runSatoEmailImportGapsTests() {
  // -- Gap 1: a table arrives as rows ------------------------------------------------------------

  const word = await readSatoSourceDocument({
    bytes: await rateCardDocx(),
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    fileName: "curve.docx",
  });
  const wordText = word.source.text;
  assert.equal(word.source.route, "text");
  assert.equal(
    wordText.includes("| 150% | 220% | 46,200 |"),
    true,
    `🔴 a Word table row must reach the assistant as ONE line, its cells side by side — got:\n${wordText}`,
  );
  assert.equal(wordText.includes("| Achievement | Payout | Amount |"), true, "and its header row the same way");
  assert.equal(
    wordText.includes("https://phoenix-hr.satopharma.com/policy"),
    true,
    "🔴 a Word link keeps its address — raw text dropped it, and the draft that kept the link was refused",
  );
  assert.deepEqual(
    findPolishViolations(
      { bodyHtml: '<p>Read the policy <a href="https://phoenix-hr.satopharma.com/policy">here</a>.</p>', subject: "Incentive" },
      { bodyHtml: "", sourceRoute: "text", sourceText: wordText, subject: "" },
      "document",
    ),
    [],
    "so the link his Word file carries is his to keep",
  );

  assert.equal(
    documentHtmlText(
      "<table><tr><td><p>Band</p></td><td><table><tr><td>A</td><td>1</td></tr><tr><td>B</td><td>2</td></tr></table></td></tr></table>",
    ),
    "| Band | A / 1; B / 2 |",
    "a table inside a cell folds into that cell, so the outer table still reads one row per line",
  );
  assert.equal(documentHtmlText("<ul><li>First</li><li>Second &amp; last</li></ul>"), "- First\n- Second & last");

  const pdfLine = tidySourceText("Achievement\tPayout\n150%\t\t220%\n\tindented");
  assert.equal(
    pdfLine,
    "Achievement | Payout\n150% | 220%\nindented",
    "🔴 a PDF column gap (pdf-parse's tab) is a cell boundary, never squeezed to a space; at a line's edge it is only indentation",
  );

  // -- Gap 3: Excel and PowerPoint are read, an iPhone photo is converted ---------------------

  const sheet = workbookText(targetWorkbookParts());
  assert.equal(
    sheet,
    ["Sheet: Targets", "| Area | Achievement | Target | Due |", "| Delta 3 | 92% | 1,250,000 | 2026-12-31 |"].join("\n"),
    "🔴 each cell as the sheet prints it — 92% not 0.92, 1,250,000 not 1250000, the date not 46387 — the empty column and the hidden sheet left out",
  );
  const workbook = await readSatoSourceDocument({
    bytes: await zipOf(targetWorkbookParts()),
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    fileName: "targets.xlsx",
  });
  assert.equal(workbook.kind, "sheet");
  assert.equal(workbook.source.route, "text");
  assert.equal(workbook.source.text.includes("| Delta 3 | 92% | 1,250,000 | 2026-12-31 |"), true, "the reader unzips the same parts");

  assert.equal(
    presentationText(deckParts()),
    ["Slide 1", "Launch plan", "| Week | Calls |", "| 1 | 120 |", "", "Slide 2", "Next steps"].join("\n"),
    "🔴 slides in the DECK's order, not their file numbers, and a slide table as rows",
  );
  const deck = await readSatoSourceDocument({
    bytes: await zipOf(deckParts()),
    contentType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    fileName: "launch.pptx",
  });
  assert.equal(deck.kind, "slides");
  assert.equal(deck.source.text.startsWith("Slide 1\nLaunch plan"), true);

  // A crafted workbook that claims far more unzipped than any real one is refused, not inflated.
  const bomb = targetWorkbookParts();
  // Real rows, so the size guard is the ONLY thing that can refuse it — a sheet of spaces would be
  // refused as "no words" with the guard gone, and prove nothing.
  bomb.set(
    "xl/worksheets/sheet1.xml",
    `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Delta 3</t></is></c></row>${" ".repeat(61 * 1024 * 1024)}</sheetData></worksheet>`,
  );
  await assert.rejects(
    readSatoSourceDocument({ bytes: await zipOf(bomb), contentType: "", fileName: "big.xlsx" }),
    (error: unknown) =>
      error instanceof SatoSourceDocumentError && error.code === "document_unreadable" && /could not be opened/.test(error.message),
    "🔴 a zip that unpacks past 60 MB is refused before it is read into memory",
  );

  assert.equal(detectSatoSourceKind("image/heic", "IMG_0412.HEIC"), "heic");
  assert.equal(detectSatoSourceKind("", "IMG_0412.heif"), "heic");
  await assert.rejects(
    readSatoSourceDocument({ bytes: Buffer.from("ftypheic"), contentType: "image/heic", fileName: "IMG_0412.HEIC" }),
    (error: unknown) =>
      error instanceof SatoSourceDocumentError && error.code === "document_unsupported" && /iPhone photo/.test(error.message),
    "a HEIC that reaches the server was not converted on screen — refused in plain words, never sent to a model that cannot read it",
  );
  const helper = readFileSync(path.join(REPO_ROOT, "src/lib/sato-email/heic-photo.ts"), "utf8");
  assert.equal(helper.includes('import("heic-to/csp")'), true, "the CSP build, because the admin pages carry no 'unsafe-eval'");
  assert.equal(helper.includes('"image/jpeg"'), true, "and the photo leaves as a JPEG");

  // -- Gap 2: a link read off a scanned page is a check, not a refusal ------------------------

  const scanned: SatoAssistSender = { bodyHtml: "", sourceRoute: "picture", sourceText: "", subject: "" };
  const withLink = { bodyHtml: '<p>Apply at <a href="https://careers.satopharma.com">careers.satopharma.com</a>.</p>', subject: "Hiring" };
  assert.deepEqual(
    findPolishViolations(withLink, scanned, "document"),
    [],
    "🔴 a link printed on a scanned page cannot be in any words — refusing it gave the sender no email at all",
  );
  assert.deepEqual(unreadLinks(withLink, scanned), ["https://careers.satopharma.com"], "it is listed for him to open instead");
  assert.equal(
    findLinkViolations({ bodyHtml: '<p><img src="https://tracker.example/pixel.png" /></p>' }, scanned).length,
    1,
    "🔴 a PICTURE address is still refused on the picture route — it is fetched the moment the email opens",
  );
  assert.equal(
    findLinkViolations(withLink, { ...scanned, sourceRoute: "text", sourceText: "Apply in person." }).length,
    1,
    "🔴 and on a page that WAS read in words, a link not in them is still minted, still refused",
  );
  assert.deepEqual(unreadLinks(withLink, { ...scanned, sourceRoute: "text" }), [], "the check list exists on the picture route only");

  assert.deepEqual(
    findCeoAssistViolations({ candidate: withLink, guard: "strict", intent: "document", sender: scanned }),
    [],
    "the CEO's composer shares the rule, so the two cannot drift apart",
  );
  assert.equal(
    findCeoAssistViolations({ candidate: withLink, guard: "strict", intent: "document", sender: { ...scanned, sourceRoute: "text" } }).some(
      (violation) => violation.startsWith("links nobody wrote"),
    ),
    true,
  );
  const polishSource = readFileSync(path.join(REPO_ROOT, "src/lib/sato-email/polish.ts"), "utf8");
  const ceoSource = readFileSync(path.join(REPO_ROOT, "src/lib/ceo-email/assist.ts"), "utf8");
  for (const [name, source] of [
    ["polish.ts", polishSource],
    ["ceo-email/assist.ts", ceoSource],
  ] as const) {
    assert.equal(
      /sourceRoute: source\?\.route/.test(source),
      true,
      `🔴 ${name} must hand the document's route to the guard, or a scanned page's link is refused again`,
    );
  }

  // -- The reader runs in the bounded thread (owner, 19 December 2026: "Isolate the reader") -------

  // 🔴 No library that reads the bytes is loaded by the web process. Every read above went through the
  // thread; this pins that the reader cannot quietly import one back.
  const readerSource = readFileSync(path.join(REPO_ROOT, "src/lib/sato-email/read-source-document.ts"), "utf8");
  for (const library of ["pdf-parse", "mammoth", "word-extractor", "jszip"]) {
    assert.equal(
      new RegExp(`from "${library}"|require\\("${library}"\\)`).test(readerSource),
      false,
      `🔴 read-source-document.ts must not load ${library} in the web process — it runs in the bounded thread`,
    );
  }

  // A reader that never answers is stopped at its deadline, and the sender is told the file is too
  // much for this screen — the web process carries on.
  const docx = await rateCardDocx();
  await assert.rejects(
    readSatoSourceDocument({
      bytes: docx,
      contentType: "",
      fileName: "curve.docx",
      isolation: { timeoutMs: 300, workerSource: "setInterval(() => {}, 1000);" },
    }),
    (error: unknown) =>
      error instanceof SatoSourceDocumentError && error.code === "document_unreadable" && /too large or too complex/.test(error.message),
    "🔴 a Word file that holds its reader is stopped at the deadline, never waited on",
  );
  // A thread that cannot start is the server's fault: try again, never "save it again".
  const unavailable =
    'require("node:worker_threads").parentPort.postMessage({ type: "unavailable", message: "no library" });';
  await assert.rejects(
    readSatoSourceDocument({ bytes: docx, contentType: "", fileName: "curve.docx", isolation: { workerSource: unavailable } }),
    (error: unknown) => error instanceof SatoSourceDocumentError && /right now/.test(error.message),
    "a reader that cannot start is never replaced by an unlimited read in the web process",
  );
  // A PDF that will not read still has a page to look at: the picture route, as before isolation.
  const stalledPdf = await readSatoSourceDocument({
    bytes: Buffer.from("%PDF-1.4\n%stalled"),
    contentType: "application/pdf",
    fileName: "policy.pdf",
    isolation: { timeoutMs: 300, workerSource: "setInterval(() => {}, 1000);" },
  });
  assert.equal(stalledPdf.source.route, "picture", "a PDF whose reader is stopped goes to the model as the page itself");

  // jszip is loaded in the thread as mammoth's OWN dependency, so it is on disk wherever mammoth is.
  const isolationSource = readFileSync(path.join(REPO_ROOT, "src/lib/recruitment/cv-text-isolation.ts"), "utf8");
  assert.equal(isolationSource.includes('require(require.resolve("jszip", { paths: [require.resolve("mammoth")] }))'), true);
  const mammothPackage = JSON.parse(readFileSync(path.join(REPO_ROOT, "node_modules/mammoth/package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
  };
  assert.equal(Boolean(mammothPackage.dependencies?.jszip), true, "mammoth must keep jszip as its own dependency for the thread to load it");

  // The shaping that does run here stops once it has written past what the assistant reads.
  const long = targetWorkbookParts();
  long.set(
    "xl/worksheets/sheet1.xml",
    `<worksheet><sheetData>${Array.from(
      { length: 20_000 },
      (_, index) => `<row r="${index + 1}"><c r="A${index + 1}" t="inlineStr"><is><t>Pharmacy number ${index + 1}</t></is></c></row>`,
    ).join("")}</sheetData></worksheet>`,
  );
  const longText = workbookText(long);
  assert.equal(
    longText.length < OFFICE_TEXT_STOP_CHARS + 2_000,
    true,
    `🔴 a 20,000-row sheet stops near ${OFFICE_TEXT_STOP_CHARS} characters instead of being turned into text the assistant never reads (got ${longText.length})`,
  );
}
