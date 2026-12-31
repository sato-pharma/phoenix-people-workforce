import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";
import JSZip from "jszip";

import { writeWorkbookUnhurried } from "../src/lib/export/unhurried-xlsx.ts";
import { createPacer } from "../src/lib/platform/yield-to-event-loop.ts";
import { stripComments } from "./support/comment-strip.ts";

// 🔴 A TWELVE-MONTH CLOSING FROZE THE WHOLE SITE (29 Dec 2026, 15:38 Cairo, and 30 Dec, 14:39). One download
// of twelve months of Pedia, 25,170 rows, held the page server's one thread for 27.2 s on production and
// 40.7 s reproduced: every page, every button and /api/healthz waited. The same file, written in slices, held
// it for 0.48 s at most, on a laptop at 80% load.
//
// Pinned here:
//   (1) the file is the SAME file: every part, in the same order, byte for byte, but for what exceljs itself
//       draws at random (the x14 rule IDs) and the time it was saved;
//   (2) it lets go of the thread as often as it is told to, and writing leaves the workbook as it was;
//   (3) the closing's three files are written this way, and their long sheet rests between its rows;
//   (4) the pharmacy count that runs beside a closing reads its months a few at a time.

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const LONG_ROWS = 400;

/** One of everything the closing workbooks use, and the shapes whose order exceljs depends on. */
function everything(): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Phoenix";
  workbook.created = new Date("2026-12-31T00:00:00Z");

  const front = workbook.addWorksheet("Front", { properties: { tabColor: { argb: "FF1F3A93" } }, views: [{ showGridLines: false }] });
  front.mergeCells("A1:D1");
  front.getCell("A1").value = { richText: [{ font: { bold: true }, text: "Closing " }, { text: "& <months>" }] };
  front.getCell("A2").value = { hyperlink: "https://example.com/a?b=1&c=2", text: "a page" };
  front.getCell("A3").value = { hyperlink: "#'Rows'!A1", text: "the rows" };
  front.getCell("B2").note = "a note";
  front.getCell("B3").note = { texts: [{ font: { bold: true }, text: "a second" }, { text: " note" }] };
  front.addImage(workbook.addImage({ base64: PIXEL, extension: "png" }), { ext: { height: 20, width: 20 }, tl: { col: 5, row: 1 } });
  front.headerFooter.oddFooter = "&P of &N";
  front.pageSetup = { fitToPage: true, fitToWidth: 1, orientation: "landscape", printArea: "A1:D20" };

  const rows = workbook.addWorksheet("Rows", { views: [{ state: "frozen", ySplit: 1 }] });
  rows.columns = [
    { header: "Name", key: "name", width: 30 },
    { header: "Day", key: "day", style: { numFmt: "dd/mm/yyyy" }, width: 14 },
    { header: "Units", key: "units", style: { font: { italic: true } }, width: 10 },
    { header: "Value", key: "value", width: 12 },
    { header: "Half", key: "half", width: 12 },
  ];
  const shared: Partial<ExcelJS.Font> = { color: { argb: "FF334155" }, name: "Calibri", size: 10 };
  for (let index = 0; index < LONG_ROWS; index += 1) {
    const row = rows.addRow({ day: new Date(Date.UTC(2026, index % 12, 1 + (index % 28))), name: index % 7 ? `صيدلية ${index % 40}` : "", units: index, value: index * 1.25 });
    row.getCell(5).value = index === 0
      ? { formula: "D2/2", ref: `E2:E${LONG_ROWS + 1}`, result: 0, shareType: "shared" } as ExcelJS.CellValue
      : { result: (index * 1.25) / 2, sharedFormula: "E2" } as ExcelJS.CellValue;
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      // Half the cells share one object and half carry an equal one of their own: the same style either way.
      cell.font = index % 2 ? shared : { ...shared };
      cell.border = { bottom: { color: { argb: "FFE2E8F0" }, style: "thin" } };
      if (index % 3 === 0) cell.fill = { fgColor: { argb: "FFF8FAFC" }, pattern: "solid", type: "pattern" };
      if (column === 4) cell.numFmt = "#,##0.00";
    });
    if (index % 50 === 0) row.height = 22;
    if (index % 90 === 0) row.outlineLevel = 1;
  }
  rows.autoFilter = { from: "A1", to: "E1" };
  // A style with no number format of its own falls to a different one on a date than on a number.
  rows.getCell("H2").value = new Date("2026-08-01T00:00:00Z");
  rows.getCell("H2").font = { bold: true };
  rows.getCell("H3").value = 5;
  rows.getCell("H3").font = { bold: true };
  rows.getCell("H4").value = "text";
  rows.getCell("H4").font = { bold: true };
  rows.getCell("H5").value = true;
  rows.getCell("H6").value = { error: "#N/A" };
  rows.getCell("H7").value = { formula: "SUM(D2:D9)", result: 45 };
  rows.getCell("H8").dataValidation = { allowBlank: true, formulae: ['"Yes,No"'], type: "list" };
  rows.getCell("H9").protection = { locked: false };
  rows.getCell("H9").alignment = { horizontal: "center", indent: 1, wrapText: true };
  rows.mergeCells("J2:K4");
  rows.addConditionalFormatting({
    ref: `D2:D${LONG_ROWS + 1}`,
    rules: [
      { cfvo: [{ type: "min" }, { type: "max" }], color: { argb: "FF22C55E" }, gradient: false, priority: 1, type: "dataBar" } as ExcelJS.ConditionalFormattingRule,
      { formulae: ["$D2>100"], priority: 2, style: { font: { bold: true } }, type: "expression" },
    ],
  });

  workbook.addWorksheet("Nothing");
  const table = workbook.addWorksheet("Table", { state: "hidden" });
  table.addTable({ columns: [{ name: "Area" }, { name: "Units", totalsRowFunction: "sum" }], headerRow: true, name: "Areas", ref: "B2", rows: [["Cairo 1", 5], ["Delta 1", 7]], totalsRow: true });
  table.addImage(workbook.addImage({ base64: PIXEL, extension: "png" }), "E2:F4");
  return workbook;
}

/** A part as text, without the two things exceljs makes new on every write. */
function settled(part: string): string {
  return part
    .replace(/\{[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}\}/gi, "{ID}")
    .replace(/<dcterms:modified[^>]*>[^<]*<\/dcterms:modified>/g, "<modified/>");
}

async function partsOf(buffer: Buffer | ArrayBuffer): Promise<[string, string][]> {
  const zip = await JSZip.loadAsync(buffer as Buffer);
  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
  return Promise.all(names.map(async (name): Promise<[string, string]> => {
    const text = /\.(xml|rels|vml)$/.test(name);
    return [name, text ? settled(await zip.files[name].async("string")) : await zip.files[name].async("base64")];
  }));
}

function assertSameFile(ours: [string, string][], theirs: [string, string][], when: string): void {
  assert.deepEqual(ours.map(([name]) => name), theirs.map(([name]) => name), `${when}: the same parts, in the same order`);
  theirs.forEach(([name, text], index) => {
    const own = ours[index][1];
    if (own === text) return;
    let at = 0;
    while (own[at] === text[at]) at += 1;
    assert.fail(`${when}: ${name} differs at ${at}: "${own.slice(Math.max(0, at - 60), at + 60)}" where exceljs writes "${text.slice(Math.max(0, at - 60), at + 60)}"`);
  });
}

async function runSameFileTests() {
  const theirs = await partsOf(await everything().xlsx.writeBuffer());
  // The fixture has to hold what it claims to, or "the same" says nothing about it.
  for (const expected of ["xl/worksheets/sheet1.xml", "xl/worksheets/sheet4.xml", "xl/comments1.xml", "xl/drawings/vmlDrawing1.vml", "xl/drawings/drawing1.xml", "xl/tables/table1.xml", "xl/media/image1.png", "xl/sharedStrings.xml", "xl/worksheets/_rels/sheet1.xml.rels"]) {
    assert.ok(theirs.some(([name]) => name === expected), `the fixture writes ${expected}`);
  }
  const sheet = theirs.find(([name]) => name === "xl/worksheets/sheet2.xml")![1];
  for (const piece of ["<mergeCell ", "<dataValidation ", "t=\"shared\"", "<conditionalFormatting ", "{ID}", "<autoFilter "]) {
    assert.ok(sheet.includes(piece), `the long sheet carries ${piece}`);
  }

  assertSameFile(await partsOf(await writeWorkbookUnhurried(everything())), theirs, "at its own pace");

  // Told to rest after every row, it does, and the file does not move.
  let rests = 0;
  const workbook = everything();
  const slow = await writeWorkbookUnhurried(workbook, { due: () => true, rest: async () => { rests += 1; } });
  assertSameFile(await partsOf(slow), theirs, "resting after every row");
  assert.ok(rests > LONG_ROWS, `it asks after every row whether to rest: ${rests} rests for ${LONG_ROWS} rows`);

  // Writing gives the workbook back as it was: a second write, by either hand, is the same file.
  assertSameFile(await partsOf(await writeWorkbookUnhurried(workbook)), theirs, "written a second time");
  assertSameFile(await partsOf(await workbook.xlsx.writeBuffer()), theirs, "then written by exceljs");
}

async function runPacerTests() {
  const never = createPacer(60_000);
  assert.equal(never.due(), false, "a stretch that has just begun is not due a rest");
  const always = createPacer(0);
  assert.equal(always.due(), true, "one that has used its share is");
  // A rest reaches the event loop, where everyone else's request is waiting: a microtask would not.
  let answered = false;
  setImmediate(() => { answered = true; });
  await always.rest();
  assert.equal(answered, true, "someone else is answered during a rest");
}

function runWiringTests() {
  const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  const builder = read("src/lib/sales/monthly-closing-export.ts");
  assert.ok(!builder.includes("writeBuffer("), "no closing workbook is written in one block");
  assert.equal(builder.split("await writeWorkbookUnhurried(workbook)").length - 1, 3, "the full closing, the details file and the portal's file");
  const rawSheet = builder.slice(builder.indexOf("async function writeRawDataSheet("), builder.indexOf("return sheet;", builder.indexOf("async function writeRawDataSheet(")));
  assert.ok(rawSheet.includes("if (pace.due()) await pace.rest();"), "the sheet as long as the month rests between its rows");
  assert.equal((builder.match(/writeRawDataSheet\(/g) ?? []).length - 1, (builder.match(/await writeRawDataSheet\(/g) ?? []).length, "and every caller waits for it");

  const pharmacies = read("src/lib/sales/closing-pharmacy-counts-loader.ts");
  const atOnce = Number(/PHARMACY_COUNT_MONTHS_AT_ONCE = (\d+);/.exec(pharmacies)?.[1]);
  assert.ok(atOnce >= 1 && atOnce <= 3, "never more months at once than the workbook itself reads");
  assert.ok(pharmacies.includes("mapWithConcurrency(input.periods, PHARMACY_COUNT_MONTHS_AT_ONCE,"), "the count reads its months a few at a time");
  assert.ok(!/input\.periods\.map\(\s*async/.test(pharmacies), "never all of them at once");
}

export async function runUnhurriedXlsxTests() {
  await runPacerTests();
  await runSameFileTests();
  runWiringTests();
}
