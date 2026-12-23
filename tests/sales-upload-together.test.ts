import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { EPDA_BULK_CODE, EPDA_PHARMACIES_CODE } from "../src/lib/sales/normalizer/epda-combined.ts";
import {
  buildNameHistory,
  createWorkLine,
  droppedFileKind,
  fileNameKey,
  holdsBothEpdaBooks,
  importOrder,
  monthBefore,
  monthUpload,
  monthWords,
  officeWaitsFor,
  placeFile,
  repeatedFiles,
  rowWarnings,
  sameFileUploaded,
  slotGoesIn,
  slotWait,
  type TogetherBatch,
  type TogetherSlotFacts,
} from "../src/lib/sales/upload-together.ts";

// "All files together" on Sales Upload (owner, 2026-12-23: "make me able 2 ways, as today and the one
// drop upload"). The one way it can do harm is to file a whole month under the wrong distributor, so the
// placement is pinned on his own November 2026 files: every name, and every set of distributors whose
// columns the file wears, is what the real detection answered for that file.

const DISTRIBUTORS = [
  ["EG", "EGD"], ["EG-BR", "EGD Branch"], ["EG-HOS", "EGD Hospital"], ["EP-BK", "EPDA-BULK"], ["EP-PHS", "EPDA-Pharmacies"],
  ["IS", "Ibn sina"], ["IS-T", "Ibn Sina Tender"], ["IS-L", "Ibn Sina-Lacto"], ["IS-S", "Ibn Sina-Sato"], ["OFFICE", "Marcyrl"],
  ["PS", "overseas"], ["PS-T", "Overseas Tender"], ["RM", "ramco"], ["RM-T", "Ramco Tender"], ["SF", "sofico"], ["SF-T", "Sofico Tender"],
].map(([code, name]) => ({ code, name }));

const NOT_IN = "voided" as TogetherBatch["status"];

function batch(distributorCode: string, fileName: string, more: Partial<TogetherBatch> = {}): TogetherBatch {
  return { createdAt: "2026-11-05T09:00:00Z", distributorCode, fileName, fileSha256: null, period: "2026-10", status: "validated", templateKey: null, ...more } as TogetherBatch;
}

// Earlier months, as the uploads recorded them.
const EARLIER = buildNameHistory([
  batch("EG-BR", "egd 1002 branch 10.xlsx"),
  batch("EG", "EGD 10 (1).xlsx"),
  batch("IS", "ibn sina 10-2026.xlsx"),
  batch("RM", "Copy of ramco Oct.xlsx"),
  batch("SF", "sofico 10.xlsx + sofico 10 (2).xlsx"),
  batch("IS-T", "tender ibnsina 10.xlsx"),
  batch("PS-T", "tender overseas10.xlsx"),
  batch("RM-T", "tender ramco10.xlsx"),
  batch("SF-T", "tender sofico10.xlsx"),
  batch("EG-HOS", "مركز تموين مستشفيات10.xlsx"),
  batch("OFFICE", "office 10.xlsx"),
  batch("IS-S", "Monthly_Sales_by_Client_for_SATO_PHARMA_(PAS)20261101093000.xlsx"),
  // Neither of these is a person's upload that went in, so neither may teach a name.
  batch("PS", "never went in.xlsx", { status: NOT_IN }),
  batch("PS", "direct sheet.xlsx", { templateKey: "direct_orders" }),
]);

const place = (fileName: string, fits: string[] | null, epda: { bulk: number; pharmacies: number } | null = null) =>
  placeFile({ distributors: DISTRIBUTORS, epda, fileName, fits, history: EARLIER });

function placementTests() {
  const november: [string, string[], string][] = [
    ["egd 1002 branch 11.xlsx", ["EG-BR"], "EG-BR"],
    ["egd 11.xlsx", ["EG", "EG-HOS"], "EG"],
    ["ibn sina 11-2026.xlsx", ["IS", "IS-L", "IS-S", "IS-T"], "IS"],
    ["overseas 11.xlsx", ["PS"], "PS"],
    ["ramco 11.xlsx", ["RM", "RM-T"], "RM"],
    ["sofico 11.xlsx", ["SF", "SF-T"], "SF"],
    ["tender ibnsina 11.xlsx", ["IS", "IS-L", "IS-S", "IS-T"], "IS-T"],
    ["tender overseas11.xlsx", ["PS-T"], "PS-T"],
    ["tender ramco11.xlsx", ["RM", "RM-T"], "RM-T"],
    // The columns alone called these two Sofico and EGD, with high confidence.
    ["tender sofico11.xlsx", ["SF", "SF-T"], "SF-T"],
    ["مركز تموين مستشفيات11.xlsx", ["EG", "EG-HOS"], "EG-HOS"],
    ["office 11.xlsx", [], "OFFICE"],
    ["Monthly_Sales_by_Client_for_SATO_PHARMA_(PAS)20261201210945.xlsx", ["IS", "IS-L", "IS-S", "IS-T"], "IS-S"],
  ];
  for (const [name, fits, code] of november) assert.equal(place(name, fits).code, code, `${name} belongs to ${code}`);

  // One witness against the other is never settled for him.
  const disagree = place("ramco 11.xlsx", ["SF", "SF-T"]);
  assert.equal(disagree.code, null, "a Ramco name on Sofico's columns waits for him");
  assert.deepEqual(disagree.likely, ["RM", "SF", "SF-T"], "and he is offered both sides first");
  assert.equal(place("new name.xlsx", ["IS", "IS-L", "IS-S", "IS-T"]).code, null, "a new name on columns four distributors share waits for him");
  assert.equal(place("new name.xlsx", []).code, null, "nothing to go by waits for him");
  assert.equal(place("ramco 11.xlsx", []).code, null, "a known name whose columns fit nobody waits for him; only Office has none of its own");
  assert.equal(place("never went in.xlsx", null).code, null, "an upload that never went in teaches no name");
  assert.equal(place("direct sheet.xlsx", null).code, null, "nor does a batch no person uploaded");

  // A name that says tender is never filed in an ordinary book, whichever way it was found.
  assert.equal(place("overseas tender new.xlsx", ["PS"]).code, null, "the columns say Overseas, the name says tender");
  assert.equal(place("مناقصة 11.xlsx", ["PS"]).code, null, "and the same in Arabic");

  // Not read (over 4 MB, or the read failed): a known name still places it, a new one asks.
  assert.equal(place("ramco 11.xlsx", null).code, "RM", "a big file is placed by its name");
  assert.equal(place("new name.xlsx", null).code, null, "a big file with a new name waits for him");
}

function epdaTests() {
  const fits = ["EP-BK", "EP-PHS"];
  const name = "Sato Sales Report.xlsx";
  assert.equal(place(name, fits).code, null, "both EPDA books wear the same columns and the same file name");
  assert.equal(place(name, fits, { bulk: 59, pharmacies: 0 }).code, EPDA_BULK_CODE, "every row is bulk");
  assert.equal(place(name, fits, { bulk: 0, pharmacies: 851 }).code, EPDA_PHARMACIES_CODE, "every row is a pharmacy's");
  assert.equal(place(name, fits, { bulk: 59, pharmacies: 851 }).code, null, "his November sheet holds both: no single distributor is right");
  assert.equal(place(name, fits, { bulk: 0, pharmacies: 0 }).code, null, "no rows counted decides nothing");
  assert.ok(holdsBothEpdaBooks({ bulk: 59, pharmacies: 851 }));
  assert.ok(!holdsBothEpdaBooks({ bulk: 0, pharmacies: 851 }) && !holdsBothEpdaBooks(null));

  // The rows overrule a name an earlier month filed under the other book.
  const history = buildNameHistory([batch("EP-PHS", name)]);
  const november = placeFile({ distributors: DISTRIBUTORS, epda: { bulk: 59, pharmacies: 0 }, fileName: name, fits, history });
  assert.notEqual(november.code, EPDA_PHARMACIES_CODE, "a bulk sheet is never filed under Pharmacies because last month's was");
}

function nameTests() {
  for (const name of ["office 11.xlsx", "Office 10 (1).xlsx", "Copy of OFFICE Nov.xlsx", "office ١١.xlsx"]) assert.equal(fileNameKey(name), "office", name);
  assert.equal(fileNameKey("مبيعات شهر نوفمبر.xlsx"), fileNameKey("مبيعات أكتوبر 2026.xlsx"), "an Arabic month is not a name either");
  assert.equal(fileNameKey("11-2026.xlsx"), "", "a name of numbers says nothing");
  assert.equal(droppedFileKind("ramco 11.XLSX"), "workbook");
  assert.equal(droppedFileKind("~$ramco 11.xlsx"), "leftover", "Excel's lock file of an open sheet is passed over");
  assert.equal(droppedFileKind("Thumbs.db"), "leftover");
  assert.equal(droppedFileKind("ramco 11.xls"), "other", "an old Excel file is named to him, never passed over in silence");
}

function uploadedTests() {
  const batches = [
    batch("EP-PHS", "a.xlsx", { fileSha256: "ABC", period: "2026-11" }),
    batch("RM", "b.xlsx", { fileSha256: "DEF", period: "2026-11", status: NOT_IN }),
  ];
  assert.equal(sameFileUploaded(batches, "abc", "2026-11"), batches[0]);
  assert.equal(sameFileUploaded(batches, "abc", "2026-10"), null, "another month is the import's own refusal to give");
  assert.equal(sameFileUploaded(batches, "def", "2026-11"), null, "a voided upload holds nothing");
  assert.equal(sameFileUploaded(batches, null, "2026-11"), null);
  assert.equal(monthUpload(batches, "EP-PHS-2", "2026-11"), batches[0], "a second template files under its real distributor");
  assert.equal(monthUpload(batches, "RM", "2026-11"), null);
  assert.deepEqual([...repeatedFiles(["x", null, "y", "x", null])], [[3, 0]], "the later copy points at the first; unread files are never copies");
}

function waitTests() {
  const facts = (more: Partial<TogetherSlotFacts>): TogetherSlotFacts => ({ needsReview: false, stage: "ready", ticksLeft: 0, ...more });
  assert.equal(slotWait(facts({})), null);
  assert.ok(slotGoesIn(facts({})), "a checked file goes in");
  assert.ok(!slotGoesIn(facts({ ticksLeft: 1 })), "never before its tick");
  assert.ok(!slotGoesIn(facts({ needsReview: true, stage: "working" })), "never before the left-out products are answered");
  assert.equal(slotWait(facts({ needsReview: true, stage: "working" })), "tick");
  assert.equal(slotWait(facts({ stage: "working" })), "check");
  assert.equal(slotWait(facts({ stage: undefined })), "check");
  assert.equal(slotWait(facts({ stage: "rejected" })), "refused");
  assert.ok(!slotGoesIn(facts({ stage: "rejected" })), "a refused file never goes in");
  assert.ok(slotGoesIn(facts({ stage: "commit_failed" })), "one that failed on the way in is tried again");
  assert.ok(!slotGoesIn(facts({ stage: "committed" })), "one that is in never goes in twice");
}

function warningTests() {
  // EGD Hospital's November check, as it came back: "Ready" over a month worth 19% of October.
  const found = [
    { code: "detector_disagrees_with_pick", severity: "warning", title: "This looks like a different distributor" },
    { code: "value_collapse_vs_prior", severity: "warning", title: "Total value much lower than last period" },
    { code: "value_collapse_vs_prior", severity: "warning", title: "Total value much lower than last period" },
    { code: "rows_redated", severity: "warning", title: "Rows dated in another month will be filed under 2026-11" },
    { code: "recognition_coverage", severity: "info", title: "Recognition coverage" },
  ];
  assert.deepEqual(rowWarnings(found, true), ["Total value much lower than last period"], "the row says each warning once, without what the placement or a tick already answers");
  assert.ok(rowWarnings(found, false).includes("This looks like a different distributor"), "a file he placed himself, or placed by one sign alone, still says it");
}

function officeTests() {
  // Office's units are spread by the sales already stored for the month, so it finds the others there.
  assert.deepEqual(importOrder([{ code: "EG" }, { code: "OFFICE" }, { code: "RM" }]).map((s) => s.code), ["EG", "RM", "OFFICE"]);
  const slots = [
    { code: "RM", stored: false, wait: "refused" as const },
    { code: "SF", stored: true, wait: "refused" as const },
    { code: "EG", stored: false, wait: null },
    { code: "OFFICE", stored: false, wait: "refused" as const },
  ];
  assert.deepEqual(officeWaitsFor(slots).map((s) => s.code), ["RM"], "Office waits for a refused file, not for a month already in, nor for itself");
}

async function workLineTests() {
  const line = createWorkLine(2);
  const ran: string[] = [];
  let atOnce = 0;
  let most = 0;
  const job = (name: string, fails = false) => async () => {
    atOnce += 1;
    most = Math.max(most, atOnce);
    await new Promise((resolve) => setTimeout(resolve, 5));
    ran.push(name);
    atOnce -= 1;
    if (fails) throw new Error(name);
  };
  line.add("a", job("a", true));
  line.add("b", job("b"));
  line.add("c", job("c"));
  line.add("c", job("c twice"));
  line.add("d", job("d"));
  line.drop("d");
  const until = Date.now() + 5000;
  while (ran.length < 3 && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 5));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual([...ran].sort(), ["a", "b", "c"], "one that fails holds nobody up, one waiting is not added twice, a dropped one never runs");
  assert.equal(ran[2], "c", "the third waits for a place");
  assert.equal(most, 2, "never more than two workbooks open on the server at once");
}

function monthTests() {
  assert.equal(monthWords("2026-11"), "November 2026");
  assert.equal(monthBefore(2026, 12), "2026-11");
  assert.equal(monthBefore(2027, 1), "2026-12");
}

// Today's two ways stay as they are: the third is a button beside them, and it hands every file to the
// SAME MonthlyUpload, so it has no check and no import of its own.
function bothWaysTests() {
  const read = (file: string) => readFileSync(new URL(`../src/components/sales/${file}`, import.meta.url), "utf8");
  const upload = read("sales-upload-workspace.tsx");
  for (const way of ["Single distributor", "Bulk import", "All files together"]) assert.ok(upload.includes(`/> ${way}`), `Sales Upload offers "${way}"`);
  assert.match(upload, /useState<"single" \| "bulk" \| "together">\("single"\)/, "the screen still opens on Single distributor");
  const together = read("all-files-together-workspace.tsx");
  assert.match(together, /<MonthlyUpload /, "the shared check and import");
  assert.doesNotMatch(together, /sales-upload\/(?:analyze|commit)/, "and no second door to either");
}

export async function runSalesUploadTogetherTests() {
  placementTests();
  epdaTests();
  nameTests();
  uploadedTests();
  waitTests();
  warningTests();
  officeTests();
  await workLineTests();
  monthTests();
  bothWaysTests();
}
