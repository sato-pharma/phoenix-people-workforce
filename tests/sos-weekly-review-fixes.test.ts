import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { AuditLogInput } from "../src/lib/admin/audit.ts";
import { SalesWorkflowError } from "../src/lib/sales/contracts.ts";
import { customerMatchKey } from "../src/lib/sales/customer-mapping.ts";
import {
  countsAsStoredUpload,
  findDuplicateUploadBatch,
  findFingerprintClash,
  pickDuplicateUploadClash,
  pickFingerprintClash,
  type assertNotADuplicateUpload,
} from "../src/lib/sales/import-duplicate-guard.ts";
import {
  applyImportStoreRules,
  assertClosingNotLocked,
  discardPendingImportBatch,
  type ClosingLockLoader,
  type PeriodLockReader,
} from "../src/lib/sales/import-store-rules.ts";
import { lookupCustomerCodeAcrossDistributors } from "../src/lib/sales/mapping-lookup.ts";
import { deleteSourceOfSalesUploadBatch } from "../src/lib/sales/monthly-distributor-import.ts";
import { persistNormalizedBatch } from "../src/lib/sales/normalizer/service.ts";
import type { CodedRow, NormalizeResult } from "../src/lib/sales/normalizer/types.ts";
import { productPeriodPricesFromRows } from "../src/lib/sales/product-period-price.ts";
import { applyPeriodConsolidation, pricedAtFiledMonth, undatedRowsFinding, withPeriodGateFinding } from "../src/lib/sales/sales-upload.ts";
import type { ValidationReport } from "../src/lib/sales/upload-validation.ts";
import { uploadFingerprint, uploadMemberFingerprints } from "../src/lib/sales/upload-fingerprint.ts";
import { cycleMonthOf } from "../src/lib/sales/weekly/cycle-month.ts";
import { decumulateRows, type DecumulableRow } from "../src/lib/sales/weekly/decumulate.ts";
import { deleteWeeklyBatch, retagWeeklyBatch } from "../src/lib/sales/weekly/service.ts";
import { getSupabaseAdmin } from "../src/lib/supabase/server.ts";
import { fakeSupabaseClient } from "./fixtures/fake-supabase-table.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// SOURCE OF SALES AND WEEKLY SALES: THE FIFTEEN FAULTS OF THE 23 DEC 2026 REVIEW, EACH HELD SHUT.
//
//   1. a deleted upload leaves the month's totals too (the split net, then attribution, for its month);
//   2. a row with no readable date is filed under the sheet's month, at that month's price, and said so;
//   3. a weekly cell left off one sheet is subtracted from where it last stood, never booked twice;
//   4. a weekly upload counts only once its last row is in;
//   5. "already uploaded" sees a month whatever screen loaded it;
//   6. a save that died never makes the retry a repeat;
//   7. a line whose closing is locked is refused before anything is written, and a failed save leaves no
//      pending batch behind;
//   8. one sheet of a batch read from several is still recognised when it is sent again;
//   9. a re-tag onto a taken week says so, and one whose rows cannot follow goes back
//      (tests/weekly-batch-audit.test.ts holds that half);
//  10. no fixed region list stands in for a Regional Manager's seat;
//  11. a weekly month-cycle is the first of its month;
//  12. a name with no brick and no address matches nobody;
//  13. a switched-off customer row is never a candidate;
//  14. a weekly database failure is said in our words;
//  15. the Normalizer stores the sheet's own row count.
//
// Everything that reads or writes a table runs against the shared in-memory database
// (tests/support/postgrest-stand-in.ts) or the fixture client the weekly service already takes.
// ─────────────────────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const code = (path: string) => stripComments(readFileSync(`${ROOT}/${path}`, "utf8"));
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

const refusal = (wantedCode: string, status: number) => (error: unknown) =>
  error instanceof SalesWorkflowError && error.code === wantedCode && error.status === status;

// ── 1. A deleted upload leaves the month's totals too ───────────────────────────────────────────────

// November 2025: before the city split, the bulk allocation and the Office respread, so the net written
// for it is the empty one and the closing engine is never asked for rows.
const DELETED_MONTH = "2025-11";

function uploadsWorld(status: string, rpc: StandIn["rpc"]): StandIn {
  return {
    tables: {
      source_of_sales_import_batches: [
        { id: "batch-to-delete", file_name: "ibn sina november.xlsx", distributor_code: "IS", period: DELETED_MONTH, status },
        { id: "batch-that-stays", file_name: "ramco november.xlsx", distributor_code: "RM", period: DELETED_MONTH, status: "validated" },
      ],
    },
    rpc,
  };
}

const batchIds = (world: StandIn) => (world.tables.source_of_sales_import_batches ?? []).map((row) => row.id);

async function testADeletedUploadLeavesTheMonthsTotals() {
  const world = uploadsWorld("validated", {
    phx_write_monthly_store_split_net: () => 0,
    phx_refresh_attribution_for_period: () => null,
  });
  await withPostgrestStandIn(world, async (seen) => {
    assert.equal(await deleteSourceOfSalesUploadBatch({ actorLoginId: "B-10", batchId: "batch-to-delete" }), true);
    assert.deepEqual(batchIds(world), ["batch-that-stays"], "the named upload is gone and no other went with it");

    const steps = seen
      .filter(
        (entry) =>
          (entry.kind === "write" && entry.method === "DELETE" && entry.table === "source_of_sales_import_batches") ||
          entry.rpc === "phx_write_monthly_store_split_net" ||
          entry.rpc === "phx_refresh_attribution_for_period",
      )
      .map((entry) => entry.rpc ?? "delete");
    assert.deepEqual(
      steps,
      ["delete", "phx_write_monthly_store_split_net", "phx_refresh_attribution_for_period"],
      "after the delete the month's net is rewritten and THEN attribution is rebuilt, because attribution reads the net",
    );
    assert.deepEqual(
      rpcCalls(seen, "phx_refresh_attribution_for_period")[0].body,
      { p_period: DELETED_MONTH },
      "the month rebuilt is the deleted upload's own",
    );
  });
}

async function testARebuildThatFailsSaysTheUploadIsGone() {
  const world = uploadsWorld("validated", {
    phx_write_monthly_store_split_net: () => 0,
    phx_refresh_attribution_for_period: () => ({ body: { code: "XX000", message: "deadlock detected on au.monthly_attribution_rollup" }, status: 500 }),
  });
  await withPostgrestStandIn(world, async () => {
    await assert.rejects(
      deleteSourceOfSalesUploadBatch({ actorLoginId: "B-10", batchId: "batch-to-delete" }),
      (error: unknown) => {
        assert.ok(refusal("delete_totals_not_rebuilt", 500)(error), "a rebuild that failed has its own answer");
        const message = (error as SalesWorkflowError).message;
        assert.match(message, /^The upload was deleted, but /, "it says the upload IS gone: a bare failure would read as nothing deleted");
        assert.ok(message.includes(DELETED_MONTH), "it names the month whose totals still count the file");
        assert.ok(!message.includes("deadlock"), "and never the database's own words");
        return true;
      },
    );
    assert.deepEqual(batchIds(world), ["batch-that-stays"], "the delete itself stood");
  });
}

async function testAnUploadThatNeverCountedRebuildsNothing() {
  const world = uploadsWorld("blocked", {});
  await withPostgrestStandIn(world, async (seen) => {
    assert.equal(await deleteSourceOfSalesUploadBatch({ actorLoginId: "B-10", batchId: "batch-to-delete" }), true);
    assert.deepEqual(batchIds(world), ["batch-that-stays"], "control: the blocked upload was deleted");
    assert.deepEqual(
      seen.filter((entry) => entry.rpc === "phx_write_monthly_store_split_net" || entry.rpc === "phx_refresh_attribution_for_period").map((entry) => entry.rpc),
      [],
      "a blocked upload was in no total, so deleting it rebuilds none",
    );
  });
}

// ── 2. A row with no readable date ──────────────────────────────────────────────────────────────────

const prices = productPeriodPricesFromRows(
  [
    { productCode: "IV001", factoryPrice: 10 },
    { productCode: "AB001", factoryPrice: 5 },
  ],
  [{ productCode: "IV001", effectivePeriod: "2026-11", factoryPrice: 12 }],
);

function coded(input: Partial<CodedRow> & { rawRowNumber: number }): CodedRow {
  return {
    areaCode: "A01",
    areaName: "Dokki",
    brickId: "BR1",
    brickName: "Dokki",
    bonusQty: 0,
    clientCode: "700123",
    clientName: "Nile Pharmacy",
    clientAddress: "10 Tahrir St.",
    discount: 0,
    distributorCode: "IS",
    invoiceDate: "2026-11",
    invoiceDay: null,
    invoiceNumber: null,
    isDirect: false,
    officialLine: "Pedia",
    productCode: "IV001",
    productName: "Ivyronc",
    qty: 10,
    rawRow: {},
    value: 100,
    regionCode: "CA",
    regionName: "Cairo",
    ...input,
  };
}

const sheet = (rows: CodedRow[]) => ({ coded: rows }) as unknown as NormalizeResult;
const OWN_MONTH = { kind: "ok", period: "2026-11", consolidate: false } as const;

function testAnUndatedRowIsFiledUnderTheSheetsMonth() {
  const mixed = sheet([
    coded({ rawRowNumber: 2 }),
    coded({ rawRowNumber: 3, invoiceDate: "" }),
    coded({ rawRowNumber: 4, invoiceDate: "", isDirect: true, value: 77 }),
  ]);
  const filed = applyPeriodConsolidation(mixed, OWN_MONTH, prices).coded;
  assert.deepEqual(
    filed.map((row) => row.invoiceDate),
    ["2026-11", "2026-11", "2026-11"],
    "a row whose date could not be read is still this sheet's sale, so it is filed under the sheet's month",
  );
  assert.equal(filed[0].value, 100, "a row the sheet dated itself keeps its figure");
  assert.equal(filed[1].value, 120, "the undated row takes that month's price: valued at the master's 10, filed where Ivyronc is 12");
  assert.equal(filed[2].value, 77, "a direct row is a deal at its own price in any month");

  const dated = sheet([coded({ rawRowNumber: 2 }), coded({ rawRowNumber: 3 })]);
  assert.equal(applyPeriodConsolidation(dated, OWN_MONTH, prices), dated, "a sheet that dates every row is not touched at all");
  assert.equal(pricedAtFiledMonth(dated, OWN_MONTH, prices), dated, "nor is what the screen shows of it");
  assert.equal(pricedAtFiledMonth(mixed, OWN_MONTH, prices).coded[1].value, 120, "and the screen shows the undated row at the price it will be stored at");
}

function testTheOperatorIsToldAboutUndatedRows() {
  const rows = [coded({ rawRowNumber: 2 }), coded({ rawRowNumber: 3, invoiceDate: "" }), coded({ rawRowNumber: 9, invoiceDate: "" })];
  const finding = undatedRowsFinding(rows, OWN_MONTH);
  assert.equal(finding?.code, "rows_undated");
  assert.equal(finding?.severity, "warning", "a blank date is a data-quality finding: it warns and never blocks");
  assert.equal(finding?.count, 2);
  assert.deepEqual(finding?.sampleRows, [3, 9], "and it names the rows");

  assert.equal(undatedRowsFinding([coded({ rawRowNumber: 2 })], OWN_MONTH), null, "nothing to say when every row is dated");
  assert.equal(
    undatedRowsFinding([coded({ rawRowNumber: 2, invoiceDate: "" })], { kind: "ok", period: "2026-11", consolidate: true }),
    null,
    "a sheet with no dates at all takes its month from the picker: that is the distributor's layout, never a finding",
  );

  const clean: ValidationReport = { ok: true, errorCount: 0, warningCount: 0, infoCount: 0, findings: [] };
  const report = withPeriodGateFinding(clean, OWN_MONTH, rows);
  assert.equal(report.warningCount, 1, "the check counts it as a warning");
  assert.equal(report.ok, true, "and the upload is still allowed");
  assert.equal(report.findings[0].code, "rows_undated");
}

// ── 3. A weekly cell left off one sheet ─────────────────────────────────────────────────────────────

function weekly(input: Partial<DecumulableRow> & { weekStart: string; weekNumber: number }): DecumulableRow {
  return {
    cycleMonth: "2026-05-01",
    distributorCode: "IS-S",
    productCode: "LA001",
    branchCode: "CAIRO",
    branchName: "Cairo",
    salesValue: 0,
    salesQty: 0,
    netQty: 0,
    stockQty: 0,
    ...input,
  };
}

function testACellLeftOffOneSheetIsNotBookedTwice() {
  const real = decumulateRows([
    weekly({ weekStart: "2026-05-02", weekNumber: 1, salesValue: 100, netQty: 10 }),
    weekly({ weekStart: "2026-05-02", weekNumber: 1, productCode: "LA002", salesValue: 40, netQty: 4 }),
    // Week 2's sheet leaves LA001 at Cairo off, and carries the other cell.
    weekly({ weekStart: "2026-05-09", weekNumber: 2, productCode: "LA002", salesValue: 70, netQty: 7 }),
    weekly({ weekStart: "2026-05-16", weekNumber: 3, salesValue: 150, netQty: 15 }),
    weekly({ weekStart: "2026-05-16", weekNumber: 3, productCode: "LA002", salesValue: 90, netQty: 9 }),
  ]);
  const cell = (productCode: string) => real.filter((row) => row.productCode === productCode).map((row) => [row.weekNumber, row.salesValue, row.netQty]);
  assert.deepEqual(
    cell("LA001"),
    [
      [1, 100, 10],
      [3, 50, 5],
    ],
    "a cell back on week 3 after a week off is 150 less the 100 it last stood at, not 150 again on top of week 1",
  );
  assert.deepEqual(
    cell("LA002"),
    [
      [1, 40, 4],
      [2, 30, 3],
      [3, 20, 2],
    ],
    "a cell on every sheet is subtracted from the sheet before, as it always was",
  );
  assert.equal(
    real.reduce((sum, row) => sum + row.salesValue, 0),
    150 + 90,
    "the month still adds up to the last cumulative sheet",
  );
}

// ── 4, 5, 10. What the code no longer does, read from the code with its comments blanked ────────

function testAWeeklyUploadCountsOnlyOnceItsRowsAreIn() {
  const service = code("src/lib/sales/weekly/service.ts");
  const start = service.indexOf("async function persistWeeklyUpload(");
  const body = service.slice(start, service.indexOf("\nexport async function listWeeklyBatches(", start));
  assert.ok(start > -1 && body.length > 0, "control: the save step is where this test looks for it");

  const header = body.indexOf('status: "blocked"');
  const reason = body.indexOf("blocking_reasons: [WEEKLY_SAVE_UNFINISHED_REASON]");
  const rows = body.indexOf('supabase.from("weekly_sales_rows").insert(');
  const promote = body.indexOf(".update({ status: result.status, blocking_reasons: result.blockingReasons })");
  assert.ok(header > -1 && reason > header, "the header goes in blocked, saying its save has not finished");
  assert.ok(rows > reason, "its rows are stored after that");
  assert.ok(promote > rows, "and only then does it take its real status: a save that died part way is never a validated week holding part of its rows");
  assert.equal(body.split("status: result.status").length - 1, 1, "the real status is written in one place, the promotion");
  assert.ok(
    body.indexOf("isPostgresUniqueViolation(promote.error)") > promote,
    "two uploads of one week racing are settled at the promotion, where the one-validated-upload index stands",
  );
}

function testAlreadyUploadedSeesEveryScreensBatches() {
  const upload = code("src/lib/sales/sales-upload.ts");
  const start = upload.indexOf("async function listExistingBatchPeriods(");
  const body = upload.slice(start, upload.indexOf("\nasync function getPriorPeriodTotals(", start));
  assert.ok(start > -1 && body.includes('.eq("status", "validated")'), "control: the read of the months already loaded is where this test looks for it");
  assert.ok(
    !body.includes("template_key"),
    "a month loaded through Monthly Import is already uploaded too: the read is not narrowed to the batches one screen wrote",
  );
}

function testNoFixedRegionListStandsInForASeat() {
  const access = code("src/lib/sales/weekly/access.ts");
  assert.ok(access.includes("scope.allowedAreaFactRegionCodes"), "control: a Regional Manager's regions come from his seat");
  assert.ok(
    !/new Set\(\[\s*"[A-Z0-9]{2}"/.test(access),
    "and from nowhere else: no hand-written region list answers when the seat map cannot (the old one had no Sharkia)",
  );
}

// ── 6. A save that died never makes the retry a repeat ──────────────────────────────────────────────

const NOON = Date.parse("2026-12-23T12:00:00Z");

const APRIL_FILE = {
  distributorCode: "IS-S",
  fileName: "Monthly_Sales_by_Client.xlsx",
  period: "2026-05",
  totalRows: 1141,
  totalQty: 5200,
  totalValue: 349266.46,
} as const;

const storedAs = (status: string, createdAt: string): Row => ({
  id: `batch-${status}`,
  distributor_code: "IS-S",
  period: "2026-04",
  file_name: APRIL_FILE.fileName,
  status,
  total_rows: APRIL_FILE.totalRows,
  total_qty: APRIL_FILE.totalQty,
  total_value: APRIL_FILE.totalValue,
  created_at: createdAt,
});

function testOnlyALiveSaveCountsAsStored() {
  assert.equal(countsAsStoredUpload({ status: "validated" }, NOON), true, "a validated upload is sales");
  assert.equal(countsAsStoredUpload({ status: "pending", created_at: "2026-12-23T11:50:00Z" }, NOON), true, "a save ten minutes old may still be running");
  assert.equal(countsAsStoredUpload({ status: "pending", created_at: "2026-12-23T11:00:00Z" }, NOON), false, "one an hour old died: it never became sales");
  assert.equal(countsAsStoredUpload({ status: "pending" }, NOON), false, "a pending upload of unknown age is not held against the retry");
  assert.equal(countsAsStoredUpload({ status: "blocked", created_at: "2026-12-23T11:59:00Z" }, NOON), false, "a blocked upload never became sales");

  const dead = storedAs("pending", "2026-01-01T00:00:00Z");
  assert.equal(pickDuplicateUploadClash([dead as never], APRIL_FILE), null, "the same file under the right month is not refused over a save that died");
  assert.equal(
    pickFingerprintClash([{ ...dead, distributor_name: "Ibn Sina Specialty", file_sha256: sha("april") } as never], { ...APRIL_FILE, fileSha256: sha("april") }),
    null,
    "nor on its bytes",
  );
  assert.equal(
    pickDuplicateUploadClash([storedAs("pending", new Date().toISOString()) as never], APRIL_FILE)?.id,
    "batch-pending",
    "a save in flight right now still makes the second one a repeat",
  );
}

async function testTheStoredLookupLetsADeadSaveGo() {
  await withPostgrestStandIn({ tables: { source_of_sales_import_batches: [storedAs("pending", "2026-01-01T00:00:00Z")] } }, async () => {
    assert.equal(await findDuplicateUploadBatch(APRIL_FILE), null, "read from the table, a dead save is still no repeat");
  });
  await withPostgrestStandIn({ tables: { source_of_sales_import_batches: [storedAs("validated", "2026-01-01T00:00:00Z")] } }, async () => {
    assert.equal((await findDuplicateUploadBatch(APRIL_FILE))?.id, "batch-validated", "and a validated upload of the same file under another month still is");
  });
}

// ── 7. A locked closing, and a failed save's pending batch ──────────────────────────────────────────

type GuardInput = Parameters<typeof assertNotADuplicateUpload>[0];

const openMonth = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) }) } as unknown as PeriodLockReader;
const pediaOctoberLocked: ClosingLockLoader = async () => ({ data: [{ line: "Pedia", normalized_line: "pedia", period: "2026-10" }], error: null });

async function testALockedClosingIsRefused() {
  const asked: string[][] = [];
  const recording: ClosingLockLoader = async (periods) => {
    asked.push([...periods]);
    return pediaOctoberLocked(periods);
  };
  await assert.rejects(
    assertClosingNotLocked([{ period: "2026-10", line: "  PEDIA " }, { period: "2026-09", line: "CNS" }], recording),
    refusal("closing_locked", 409),
    "a row of a line whose closing for its month is locked is refused, the line compared lower-cased and trimmed as the database's own trigger compares it",
  );
  assert.deepEqual(asked, [["2026-09", "2026-10"]], "one read, for the months the rows carry");

  await assertClosingNotLocked([{ period: "2026-10", line: "CNS" }, { period: "2026-11", line: "Pedia" }], pediaOctoberLocked);
  await assert.rejects(
    assertClosingNotLocked([{ period: "2026-10", line: "CNS" }], async () => ({ data: null, error: { code: "57014", message: "statement timeout" } })),
    refusal("closing_lock_unreadable", 503),
    "a lock that cannot be read is not a closing known to be open",
  );
  let read = false;
  await assertClosingNotLocked([{ period: null, line: "Pedia" }], async () => {
    read = true;
    return { data: [], error: null };
  });
  assert.equal(read, false, "rows with no month ask nothing");
}

async function testTheDoorRefusesALockedClosingBeforeAnythingElse() {
  const rows = [{ productCode: "IV001", areaCode: "A01", qty: 10, value: 100, distributorCode: "IS", invoicePeriod: "2026-10", isDirect: false, officialLine: "Pedia" }];
  const looked: GuardInput[] = [];
  let lockReads = 0;
  const seams = {
    lockReader: openMonth,
    loadPrices: async () => prices,
    assertNotADuplicate: async (input: GuardInput) => void looked.push(input),
    loadClosingLocks: (async (periods) => {
      lockReads += 1;
      return pediaOctoberLocked(periods);
    }) as ClosingLockLoader,
  };
  const call = (lineOf?: (row: (typeof rows)[number]) => string) =>
    applyImportStoreRules(
      {
        period: "2026-10",
        distributorCode: "IS",
        fileName: "ibn sina october.xlsx",
        sheetRows: rows,
        countsAsSales: true,
        deductionMonthOf: (row) => row.invoicePeriod,
        priceMonthOf: (row) => row.invoicePeriod,
        priceDistributorOf: (row) => row.distributorCode,
        totalRows: rows.length,
        ...(lineOf ? { lineOf } : {}),
      },
      seams,
    );

  await assert.rejects(call((row) => row.officialLine), refusal("closing_locked", 409));
  assert.equal(looked.length, 0, "the refusal comes before the duplicate lookup, and so before any batch row");

  lockReads = 0;
  await call();
  assert.equal(lockReads, 0, "a caller that names no line is read against the whole-month lock only, as before");
  assert.equal(looked.length, 1);
}

async function testAFailedSaveTakesItsPendingBatchBackOut() {
  const world: StandIn = {
    tables: {
      source_of_sales_import_batches: [
        { id: "batch-pending", status: "pending" },
        { id: "batch-live", status: "validated" },
        { id: "batch-kept", status: "blocked" },
      ],
    },
  };
  await withPostgrestStandIn(world, async () => {
    for (const id of ["batch-pending", "batch-live", "batch-kept"]) await discardPendingImportBatch(getSupabaseAdmin(), id);
  });
  assert.deepEqual(
    (world.tables.source_of_sales_import_batches ?? []).map((row) => row.id),
    ["batch-live", "batch-kept"],
    "only a batch still pending is removed: a validated one is live sales and a blocked one is kept to be read",
  );
}

// ── 8. One sheet of a batch read from several ───────────────────────────────────────────────────────

const SHEET_A = sha("first sheet");
const SHEET_B = sha("second sheet");
const SHEET_C = sha("third sheet");

const storedGroup = (input: Row = {}): Row => ({
  id: "batch-two-sheets",
  distributor_code: "IS-S",
  distributor_name: "Ibn Sina Specialty",
  period: "2026-04",
  file_name: "two sheets.xlsx",
  status: "validated",
  created_at: "2026-06-03T09:15:00.000Z",
  total_rows: 1141,
  total_value: 349266.46,
  file_sha256: uploadFingerprint([SHEET_A, SHEET_B]),
  file_sha256_members: [SHEET_A, SHEET_B].sort(),
  ...input,
});

// The Normalizer's own save step, run up to its row insert, which is made to fail: what it wrote is then on
// record, and what it leaves behind is what a failed save leaves behind.
const saveWorld = (input: { locks?: Row[] } = {}): StandIn => ({
  tables: {
    source_of_sales_products: [
      { product_code: "IV001", factory_price: 10 },
      { product_code: "SA001", factory_price: 170.52 },
      { product_code: "RO001", factory_price: 60.7 },
    ],
    source_of_sales_product_price_history: [{ product_code: "IV001", effective_period: "2026-11", factory_price: 12 }],
    monthly_closing_locks: input.locks ?? [],
    source_of_sales_import_batches: [],
  },
  failWrites: { source_of_sales_import_rows: { body: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 } },
});

const save = (distributorCode: string, rows: CodedRow[]) =>
  persistNormalizedBatch({
    distributorCode,
    distributorName: distributorCode,
    fileName: "november.xlsx",
    result: {
      ...sheet(rows),
      exceptions: [],
      customerBrickCorrections: [],
      summary: { ignored: 0, blankCustomerSkipped: 0 },
    } as unknown as NormalizeResult,
    uploadedBy: "B-10",
    period: "2026-11",
    fileSha256: uploadFingerprint([SHEET_A, SHEET_B]),
    fileSha256Members: uploadMemberFingerprints([SHEET_A, SHEET_B]),
  });

async function testTheNormalizersSaveStep() {
  const world = saveWorld();
  await withPostgrestStandIn(world, async (seen) => {
    await assert.rejects(save("IS", [coded({ rawRowNumber: 2 }), coded({ rawRowNumber: 3, invoiceDate: "" }), coded({ rawRowNumber: 4, invoiceDate: "2026-10" })]));

    const batch = writesTo(seen, "source_of_sales_import_batches").find((entry) => entry.method === "POST")?.body as Row;
    assert.equal(batch.total_rows, 2, "the undated row is counted as stored; another month's row is not this batch's");
    assert.equal(batch.total_value, 220, "at the month's own price: 100 as the sheet dated it, and 100 at the master's 10 worth 120 at 12");
    assert.deepEqual(batch.file_sha256_members, [SHEET_A, SHEET_B].sort(), "each file's own fingerprint is stored beside the batch's");
    const rows = writesTo(seen, "source_of_sales_import_rows")[0].body as Row[];
    assert.deepEqual(
      rows.map((row) => [row.invoice_period, row.value]),
      [
        ["2026-11", 100],
        ["2026-11", 120],
      ],
      "and the undated row is stored under the batch's month",
    );
  });
  assert.deepEqual(world.tables.source_of_sales_import_batches, [], "the row insert failed, so the pending batch is taken back out");
}

async function testALockedClosingStopsTheSaveBeforeTheBatch() {
  const locked = saveWorld({ locks: [{ line: "Pedia", normalized_line: "pedia", period: "2026-11", unlocked_at: null }] });
  await withPostgrestStandIn(locked, async (seen) => {
    await assert.rejects(save("IS", [coded({ rawRowNumber: 2 })]), refusal("closing_locked", 409));
    assert.deepEqual(seen.filter((entry) => entry.kind === "write"), [], "nothing at all is written");
  });
  const reopened = saveWorld({ locks: [{ line: "Pedia", normalized_line: "pedia", period: "2026-11", unlocked_at: "2026-12-01T10:00:00Z" }] });
  await withPostgrestStandIn(reopened, async (seen) => {
    await assert.rejects(save("IS", [coded({ rawRowNumber: 2 })]), (error: unknown) => !(error instanceof SalesWorkflowError));
    assert.ok(writesTo(seen, "source_of_sales_import_batches").length > 0, "a closing that was unlocked again refuses nothing");
  });
}

async function testTheStoredRowCountIsTheSheets() {
  await withPostgrestStandIn(saveWorld(), async (seen) => {
    // EPDA-BULK in November 2026 is the book and month the door adds the owner's flat rows to.
    await assert.rejects(save("EP-BK", [coded({ rawRowNumber: 2, distributorCode: "EP-BK" })]));
    const batch = writesTo(seen, "source_of_sales_import_batches").find((entry) => entry.method === "POST")?.body as Row;
    const rows = writesTo(seen, "source_of_sales_import_rows")[0].body as Row[];
    assert.ok(rows.length > 1, "control: the door added rows the sheet does not hold");
    assert.equal(batch.total_rows, 1, "the batch stores the sheet's own count, the one the duplicate check compares the same file on");
    assert.equal(batch.importable_rows, rows.length, "and what was stored is still counted beside it");
  });
}

function testEachFileKeepsItsOwnFingerprint() {
  assert.deepEqual(uploadMemberFingerprints([SHEET_A]), [], "a batch read from one file needs none: its fingerprint already is that file's");
  assert.deepEqual(uploadMemberFingerprints([SHEET_B, SHEET_A, SHEET_A.toUpperCase()]), [SHEET_A, SHEET_B].sort(), "each file once, in one case, in a fixed order");
  const qualified = uploadMemberFingerprints([SHEET_A, SHEET_B], "PS");
  assert.deepEqual(
    qualified,
    [SHEET_A, SHEET_B].sort().map((digest) => uploadFingerprint([digest], "PS")),
    "told apart from the upload's other batches exactly as the batch's own fingerprint is",
  );
  assert.ok(!qualified.includes(SHEET_A), "so the second batch of one upload never reads as the first one's file");

  assert.equal(
    pickFingerprintClash([storedGroup() as never], { distributorCode: "IS-S", period: "2026-05", fileSha256: SHEET_A })?.id,
    "batch-two-sheets",
    "one sheet of a stored pair, sent again alone under another month, is the same bytes",
  );
  assert.equal(
    pickFingerprintClash([storedGroup({ file_sha256: SHEET_A, file_sha256_members: null }) as never], {
      distributorCode: "IS-S",
      period: "2026-05",
      fileSha256: uploadFingerprint([SHEET_A, SHEET_C]),
      fileSha256Members: uploadMemberFingerprints([SHEET_A, SHEET_C]),
    })?.id,
    "batch-two-sheets",
    "and so is a sheet stored alone that comes back inside a group",
  );
  assert.equal(
    pickFingerprintClash([storedGroup() as never], { distributorCode: "IS-S", period: "2026-04", fileSha256: SHEET_A }),
    null,
    "the same distributor and month is the replace flow, never a clash",
  );
  assert.equal(
    pickFingerprintClash([storedGroup() as never], { distributorCode: "IS-S", period: "2026-05", fileSha256: SHEET_C }),
    null,
    "and a file that is in no stored batch clashes with none",
  );
}

async function testTheStoredLookupFindsASheetInsideAGroup() {
  await withPostgrestStandIn({ tables: { source_of_sales_import_batches: [storedGroup()] } }, async () => {
    assert.equal(
      (await findFingerprintClash({ distributorCode: "IS-S", period: "2026-05", fileSha256: SHEET_B }))?.id,
      "batch-two-sheets",
      "read from the table: the stored pair is found by one of its files",
    );
    assert.equal(await findFingerprintClash({ distributorCode: "IS-S", period: "2026-05", fileSha256: SHEET_C }), null);
  });
  await withPostgrestStandIn({ tables: { source_of_sales_import_batches: [storedGroup({ file_sha256: SHEET_A, file_sha256_members: null })] } }, async () => {
    assert.equal(
      (
        await findFingerprintClash({
          distributorCode: "IS-S",
          period: "2026-05",
          fileSha256: uploadFingerprint([SHEET_A, SHEET_C]),
          fileSha256Members: uploadMemberFingerprints([SHEET_A, SHEET_C]),
        })
      )?.id,
      "batch-two-sheets",
      "and a sheet stored alone is found by a group that carries it",
    );
  });
}

// ── 11. A weekly month-cycle is the first of its month ──────────────────────────────────────────────

async function testAMonthCycleIsTheFirstOfItsMonth() {
  assert.equal(cycleMonthOf("2026-11-15"), "2026-11-01", "any day of a month is that month's cycle");
  assert.equal(cycleMonthOf(" 2026-11-01 "), "2026-11-01");
  for (const notADate of ["2026-02-30", "2026-13-01", "2026-11", "11/15/2026", "", null, undefined]) {
    assert.equal(cycleMonthOf(notADate), null, `${String(notADate)} is not a date, so it is no month-cycle`);
  }

  const client = fakeSupabaseClient({
    weekly_sales_batches: [{ id: "weekly-batch", distributor_code: "IS", distributor_name: "Ibn Sina", cycle_month: "2026-09-01", week_number: 2, status: "validated" }],
  });
  await assert.rejects(
    retagWeeklyBatch(
      { actorLoginId: "B-10", batchId: "weekly-batch", cycleMonth: "2026-08-15", weekNumber: 4 },
      { client: client as never, writeAudit: async () => undefined },
    ),
    refusal("invalid_request", 400),
    "a re-tag to the middle of a month is refused: de-cumulation groups by the exact value, so it would be a month-group of its own",
  );
  assert.equal(client.rows("weekly_sales_batches")[0].cycle_month, "2026-09-01", "and nothing moved");
}

// ── 12. A name with no brick and no address ─────────────────────────────────────────────────────────

function testANameAloneMatchesNobody() {
  assert.equal(
    customerMatchKey({ brickId: "", customerAddress: " ", customerName: "El Ezaby Pharmacy" }),
    "",
    "two pharmacies that share a common name and carry no brick and no address are not one customer",
  );
  assert.notEqual(customerMatchKey({ brickId: "BR1", customerAddress: "", customerName: "El Ezaby Pharmacy" }), "", "a brick is enough to match on");
  assert.notEqual(customerMatchKey({ brickId: "", customerAddress: "10 Tahrir St.", customerName: "El Ezaby Pharmacy" }), "", "and so is an address");
}

// ── 13. A switched-off customer row ─────────────────────────────────────────────────────────────────

async function testASwitchedOffCustomerRowIsNeverACandidate() {
  const mapRow = (input: Row): Row => ({
    customer_name: "Nile Pharmacy",
    address: "10 Tahrir St.",
    confidence: 100,
    brick_id: "BR1",
    source_of_sales_bricks: { brick_name: "Dokki", area_code: "A01", region_code: "CA" },
    ...input,
  });
  const world: StandIn = {
    tables: {
      source_of_sales_customer_map: [
        mapRow({ id: 1, customer_code: "700123", distributor_code: "IS", active: true }),
        mapRow({ id: 2, customer_code: "700123", distributor_code: "UC", active: false, brick_id: "BR9", source_of_sales_bricks: { brick_name: "Old brick", area_code: "A77", region_code: "D1" } }),
        mapRow({ id: 3, customer_code: "700999", distributor_code: "UC", active: false }),
      ],
      source_of_sales_areas: [{ area_code: "A01", area_name: "Dokki" }],
    },
  };
  await withPostgrestStandIn(world, async () => {
    const live = await lookupCustomerCodeAcrossDistributors("700123");
    assert.deepEqual(
      live.candidates.map((candidate) => candidate.distributorCode),
      ["IS"],
      "the switched-off copy is not a candidate, so one live row is an answer and not a choice",
    );
    assert.equal(live.status, "resolved");

    const retired = await lookupCustomerCodeAcrossDistributors("700999");
    assert.equal(retired.status, "not_found", "a code that lives only on a switched-off row is not found");
    assert.deepEqual(retired.candidates, []);
  });
}

// ── 14. A weekly database failure, in our words ─────────────────────────────────────────────────────

async function testAWeeklyDatabaseFailureIsSaidInOurWords() {
  const databaseText = 'canceling statement due to statement timeout on relation "weekly_sales_batches"';
  const audit: AuditLogInput[] = [];
  // Inside the in-memory database, so the error log this failure now writes can reach no real one.
  await withPostgrestStandIn({ tables: {} }, async () => {
    const client = fakeSupabaseClient(
      { weekly_sales_batches: [{ id: "weekly-batch", distributor_code: "IS", status: "validated" }] },
      { failOn: { weekly_sales_batches: databaseText } },
    );
    await assert.rejects(
      deleteWeeklyBatch({ actorLoginId: "B-10", batchId: "weekly-batch" }, { client: client as never, writeAudit: async (input) => void audit.push(input) }),
      (error: unknown) => {
        assert.ok(refusal("delete_failed", 500)(error));
        assert.equal(
          (error as SalesWorkflowError).message,
          "Could not read the weekly upload, so nothing was deleted. Try again.",
          "the person reads our sentence: the routes send this message as it is, and the database's names tables and columns",
        );
        return true;
      },
    );
  });
  assert.equal(audit.length, 0, "and no audit row claims a delete that did not happen");

  // The one message the service still passes on is the workbook reader's own sentence, never a database's.
  const passedOn = code("src/lib/sales/weekly/service.ts")
    .split("\n")
    .filter((line) => line.includes("new SalesWorkflowError(") && line.includes(".message"))
    .map((line) => line.trim());
  assert.deepEqual(
    passedOn,
    ["throw new SalesWorkflowError(parsed.error.code, parsed.error.message, status);"],
    "no weekly failure anywhere in the service is built from the database's own text",
  );
}

export async function runSosWeeklyReviewFixesTests() {
  await testADeletedUploadLeavesTheMonthsTotals();
  await testARebuildThatFailsSaysTheUploadIsGone();
  await testAnUploadThatNeverCountedRebuildsNothing();
  testAnUndatedRowIsFiledUnderTheSheetsMonth();
  testTheOperatorIsToldAboutUndatedRows();
  testACellLeftOffOneSheetIsNotBookedTwice();
  testAWeeklyUploadCountsOnlyOnceItsRowsAreIn();
  testAlreadyUploadedSeesEveryScreensBatches();
  testNoFixedRegionListStandsInForASeat();
  testOnlyALiveSaveCountsAsStored();
  await testTheStoredLookupLetsADeadSaveGo();
  await testALockedClosingIsRefused();
  await testTheDoorRefusesALockedClosingBeforeAnythingElse();
  await testAFailedSaveTakesItsPendingBatchBackOut();
  await testTheNormalizersSaveStep();
  await testALockedClosingStopsTheSaveBeforeTheBatch();
  await testTheStoredRowCountIsTheSheets();
  testEachFileKeepsItsOwnFingerprint();
  await testTheStoredLookupFindsASheetInsideAGroup();
  await testAMonthCycleIsTheFirstOfItsMonth();
  testANameAloneMatchesNobody();
  await testASwitchedOffCustomerRowIsNeverACandidate();
  await testAWeeklyDatabaseFailureIsSaidInOurWords();
}
