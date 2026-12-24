import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildMonthlyUploadChecklist,
  checklistColumnBreak,
  missingUploads,
  monthBeingCollected,
  type ChecklistBatch,
} from "../src/lib/sales/monthly-upload-checklist.ts";

// The green checks at the head of Sales Upload (owner, 24 Dec 2026): always visible, one per distributor
// and month, green only for a sheet that is uploaded AND validated.

function sheet(period: string, distributorCode: string, distributorName: string, more: Partial<ChecklistBatch> = {}): ChecklistBatch {
  return { createdAt: "2026-12-05T09:00:00Z", distributorCode, distributorName, period, status: "validated", totalValue: 1_000, ...more };
}

const TODAY = "2026-12-24";
const DISTRIBUTORS = [
  { code: "IS", name: "Ibn Sina" },
  { code: "EP", name: "epda" },
  { code: "EP-BK", name: "EPDA-BULK" },
  { code: "EP-PHS", name: "EPDA-Pharmacies" },
  { code: "CP", name: "chimipharm" },
  { code: "DIRECT", name: "Direct old sheet" },
];
// Production's own shape: epda stopped after August by his word, EPDA-BULK travelled inside
// EPDA-Pharmacies in August, and Direct changed from a sheet to the module, which files December already.
const HISTORY: ChecklistBatch[] = [
  ...["2026-07", "2026-08", "2026-09", "2026-10"].flatMap((period) => [sheet(period, "IS", "Ibn sina"), sheet(period, "EP-PHS", "EPDA-Pharmacies")]),
  sheet("2026-07", "EP", "epda"),
  sheet("2026-08", "EP", "epda"),
  sheet("2026-09", "EP-BK", "EPDA-BULK"),
  sheet("2026-10", "EP-BK", "EPDA-BULK"),
  sheet("2026-07", "DIRECT", "Direct (Company)"),
  ...["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((period) => sheet(period, "DirectReq", "Direct Order Requests")),
];

const build = (batches: ChecklistBatch[], today = TODAY) => buildMonthlyUploadChecklist({ batches, distributors: DISTRIBUTORS, today });
const marks = (batches: ChecklistBatch[], name: string, today = TODAY) => {
  const row = build(batches, today).rows.find((one) => one.name === name);
  assert.ok(row, `${name} has a row`);
  return row.cells.map((cell) => cell.mark).join(" ");
};

function theMonthBeingCollectedTests() {
  assert.equal(monthBeingCollected(HISTORY, TODAY), "2026-11", "Direct Orders filing December by itself does not open December");
  assert.equal(monthBeingCollected([...HISTORY, sheet("2026-12", "IS", "Ibn sina")], TODAY), "2026-12", "the first real December sheet does");
  assert.equal(monthBeingCollected([...HISTORY, sheet("2026-12", "IS", "Ibn sina", { status: "blocked" })], TODAY), "2026-11", "a refused one does not");
  assert.equal(monthBeingCollected(HISTORY, "2027-01-02"), "2026-12", "across the new year");
  const july = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  assert.deepEqual(build(HISTORY).periods, july, "the six months of the semester (owner, 24 Dec 2026)");
  assert.deepEqual(build(HISTORY, "2027-01-20").periods, july, "still, while December is collected in January");
  assert.deepEqual(build(HISTORY, "2027-02-01").periods, ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"], "then January to June");
}

function theChecksTests() {
  assert.equal(marks(HISTORY, "Ibn Sina"), "in in in in waiting later", "expected in November and not in yet, December not due yet; the distributor list's own name wins");
  const uploaded = [...HISTORY, sheet("2026-11", "IS", "Ibn sina", { createdAt: "2026-12-06T09:00:00Z" })];
  assert.equal(marks(uploaded, "Ibn Sina"), "in in in in in later", "the green check comes once its sheet is in");
  assert.match(build(uploaded).rows.find((row) => row.key === "IS")!.cells[4].title, /^Nov 2026: uploaded and validated, 0?6 Dec 2026$/);

  const refused = [...HISTORY, sheet("2026-11", "IS", "Ibn sina", { status: "blocked" })];
  assert.equal(marks(refused, "Ibn Sina"), "in in in in waiting later", "a sheet that did not pass validation never goes green");
  assert.match(build(refused).rows.find((row) => row.key === "IS")!.cells[4].title, /did not pass validation/);

  assert.equal(marks(HISTORY, "epda"), "in in none none none none", "a source he declared quiet, then stopped, is not expected");
  assert.equal(marks(HISTORY, "EPDA-BULK"), "none none in in waiting later", "carried inside EPDA-Pharmacies in August, on its own since");
  assert.equal(marks(HISTORY, "Direct (Company)"), "in in in in in in", "the old Direct sheet and Direct Orders are one row");
  assert.ok(!build(HISTORY).rows.some((row) => row.name === "chimipharm"), "a distributor with nothing in these months has no row");
}

// Sofico Tender filed July and September and nothing in August, by his word (24 Dec 2026).
function theQuietMonthTests() {
  const tender = (periods: string[]) => periods.map((period) => sheet(period, "SF-T", "Sofico Tender"));
  assert.equal(marks([...HISTORY, ...tender(["2026-07", "2026-09", "2026-10", "2026-11"])], "Sofico Tender"), "in none in in in later", "August is not waited for");
  assert.equal(marks([...HISTORY, ...tender(["2026-07", "2026-08", "2026-10", "2026-11"])], "Sofico Tender"), "in in waiting in in later", "his word covers August alone; any other gap still shows");
}

function theCountTests() {
  const before = build(HISTORY);
  assert.deepEqual([before.done, before.expected], [1, 4], "Direct is in; Ibn Sina and EPDA's two books are awaited");
  const surprise = build([...HISTORY, sheet("2026-11", "CP", "chimipharm")]);
  assert.deepEqual([surprise.done, surprise.expected], [2, 5], "a sheet nobody expected counts on both sides, never 5 of 4");
}

// Owner, 25 Dec 2026: a company's other files stand under it and are not counted as distributors.
function theCompanyTests() {
  const built = build([...HISTORY, sheet("2026-11", "EP-BK", "EPDA-BULK")]);
  assert.deepEqual(built.rows.map((row) => [row.key, row.file]), [["DIRECTREQ", null], ["EP", null], ["EP-BK", "EPDA-BULK"], ["EP-PHS", "EPDA-Pharmacies"], ["IS", null]]);
  assert.equal(built.distributors, 2, "EPDA's two books are one distributor beside Ibn Sina, and Direct is never one");
  assert.deepEqual([built.done, built.expected], [2, 4], "while each sheet is still waited for by itself");

  const rows = (files: string) => [...files].map((mark) => ({ file: mark === "f" ? "Branch file" : null }));
  assert.equal(checklistColumnBreak(rows("mmmm")), 2);
  assert.equal(checklistColumnBreak(rows("mmmffm")), 2, "never between a company and its files: back to it");
  assert.equal(checklistColumnBreak(rows("mfffmm")), 4, "or past them, whichever is nearer");
  assert.equal(checklistColumnBreak(rows("mfff")), 4, "one company alone fills one column");
  assert.equal(checklistColumnBreak(rows("m")), 1);
  assert.equal(checklistColumnBreak([]), 0);
}

function thePendingLineTests() {
  assert.deepEqual(
    missingUploads(HISTORY, "2026-11", TODAY)?.map((one) => one.name),
    ["EPDA-BULK", "EPDA-Pharmacies", "Ibn sina"],
    "the list under the checklist names the same files, never the whole distributor list",
  );
  assert.equal(missingUploads(HISTORY, "2026-07", TODAY), null, "the first month on record has nothing to expect from, and never reads as all in");
}

// The page: always open whichever way is picked, and every way of uploading reads the list again.
function thePageTests() {
  const read = (file: string) => readFileSync(new URL(`../src/components/sales/${file}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const page = read("sales-upload-workspace.tsx");
  const drawn = page.indexOf("<MonthlyUploadChecklist ");
  assert.ok(drawn > page.indexOf("</header>") && drawn < page.indexOf('{mode === "single" ? (\n        <DistributorWorkspaceShell'), "drawn above the three ways, inside none of them");
  assert.match(page, /onUploaded=\{\(\) => \{ setUploadNonce\(\(n\) => n \+ 1\); onImported\(\); \}\}/, "a single upload reads the list again");
  assert.match(page, /<DistributorUpload [^\n]*onImported=\{refreshUploaded\}/);
  assert.match(page, /<BulkImportWorkspace [^\n]*onImported=\{refreshUploaded\}/, "and so does a bulk import");
  assert.match(read("bulk-import-workspace.tsx"), /onUploaded=\{onImported\}/);
  assert.match(page, /<UploadedSheetsPanel [^\n]*onChanged=\{refreshUploaded\}/, "and a delete");
}

export function runMonthlyUploadChecklistTests() {
  theMonthBeingCollectedTests();
  theChecksTests();
  theQuietMonthTests();
  theCountTests();
  theCompanyTests();
  thePendingLineTests();
  thePageTests();
}
