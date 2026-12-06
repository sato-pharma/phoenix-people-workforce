import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";

import { splitExpiredLots } from "../src/lib/production-planning/expiry.ts";
import {
  buildProductionHistoryWorkbook,
  productionHistoryWorkbookFilename,
} from "../src/lib/production-planning/history-workbook.ts";
import {
  coerceDisposalReason,
  consumedNetOfDisposals,
  disposalRunFor,
  disposalRunKey,
  disposedAgainstRuns,
  disposeStockRow,
  DISPOSAL_REASONS,
  isStockSource,
  STOCK_DISPOSAL_SOURCE,
  STOCK_SOURCES,
  stockReversal,
  undoneEntryIds,
  type StockHistoryRow,
} from "../src/lib/production-planning/stock.ts";
import { PP, PP_EN, PRODUCTION_PLANNING_WORKBOOK_FONT } from "../src/lib/production-planning/strings.ts";
import type { WireProductionHistory } from "../src/lib/production-planning/wire.ts";

/**
 * Disposal — إعدام — and the production history sheet (owner, 2026-12-06, passing on the planner's
 * request).
 *
 * Her two asks, in her words:
 *
 *   1. "عندي خامة فعالة وخلاص هتبقى expired … هعدمها خلاص، مش عايزاها، هتبقى deleted، مش موجودة عندي في
 *      الستوكات خالص" — and the same for packaging delivered non-conforming, or made useless by an
 *      update. Until now the only way was a count of zero typed as an adjustment, which reads like a
 *      recount and records neither that anything was destroyed, nor how much, nor why.
 *   2. "محتاجه شيت يبين الhistory قبل وبعد الانتاج" — what was there before each production, what it
 *      used and what was left.
 *
 * What this pins, and why each is not obvious:
 *
 *   · A disposal is an APPENDED row that leaves the lot at what remains. Nothing is deleted — her
 *     "deleted" means gone from the stock, and the row is the record that it went.
 *   · A lot destroyed to zero leaves the stock table AND the Expired list. That is the whole point of
 *     her first sentence, and it is a property of two functions agreeing, so it is asserted end to end.
 *   · 🔴 Stock destroyed at the factory while a production waits for the factory's balance is NOT
 *     that production's waste. The factory will report less by exactly the destroyed amount; read
 *     naively, the difference teaches the planner a higher overage for ever. So the disposal names
 *     the production and its consumption is read net of it — and stops being netted the moment the
 *     disposal is taken back.
 *   · The sheet leaves a figure that does not exist yet EMPTY. A production still waiting has no
 *     measured consumption, and a zero there would read as "used nothing".
 */

const FACTORY = "loc-factory";
const KG = BigInt(1_000_000_000);

function row(partial: Partial<StockHistoryRow> & { id: string }): StockHistoryRow {
  return {
    materialId: "ivy",
    locationId: FACTORY,
    expiryDate: null,
    qty: BigInt(0),
    asOfDate: "2026-12-01",
    source: "factory_report",
    createdAt: "2026-12-01T08:00:00.000Z",
    ...partial,
  };
}

function historyFixture(): WireProductionHistory {
  const material = { materialId: "ivy", nameAr: "خلاصة اللبلاب", nameEn: "Ivy extract", displayUnit: "kg" };
  const box = { materialId: "box", nameAr: "علبة", nameEn: "Box", displayUnit: "piece" };
  const store = { storeNameAr: "مخزن المصنع", storeNameEn: "Factory store" };
  return {
    product: { id: "p1", code: "IVY", nameAr: "شراب أيفيرونك", nameEn: "Ivyronc syrup" },
    runId: null,
    generatedOn: "2026-12-06",
    runs: [
      {
        id: "run-1",
        runLabel: "IVY-2026-11",
        producedOn: "2026-11-20",
        stage: "balanced",
        saleableBoxes: "100000",
        goodUnits: "100000",
        sampleUnits: "10000",
        exactRuns: "8",
        balancedOn: "2026-11-25",
        cancelledReason: null,
        lines: [
          {
            ...material,
            before: "120.5",
            brought: "0",
            formula: "72.1",
            leftAfter: "48.4",
            factoryBalance: "42.275",
            disposed: "5",
            consumed: "73.225",
            waste: "1.125",
          },
          {
            ...box,
            before: "150000",
            brought: "0",
            formula: "109180",
            leftAfter: "40820",
            factoryBalance: "40000",
            disposed: "0",
            consumed: "110000",
            waste: "820",
          },
        ],
      },
      {
        id: "run-2",
        runLabel: "IVY-2026-12",
        producedOn: "2026-12-04",
        stage: "awaiting_balance",
        saleableBoxes: "50000",
        goodUnits: "50000",
        sampleUnits: "0",
        exactRuns: "4",
        balancedOn: null,
        cancelledReason: null,
        lines: [
          {
            ...material,
            before: "42.275",
            brought: "30",
            formula: "36.05",
            leftAfter: "36.225",
            factoryBalance: null,
            disposed: "0",
            consumed: null,
            waste: null,
          },
        ],
      },
    ],
    entries: [
      {
        id: "e1",
        asOfDate: "2026-11-22",
        recordedOn: "2026-11-22",
        ...material,
        ...store,
        expiryDate: "2027-04-27",
        source: "disposal",
        balanceBefore: "48.4",
        change: "-5",
        balanceAfter: "43.4",
        runLabel: "IVY-2026-11",
        note: null,
        recordedBy: "Planner Name",
      },
    ],
    disposals: [
      {
        id: "e1",
        asOfDate: "2026-11-22",
        ...material,
        ...store,
        expiryDate: "2027-04-27",
        disposed: "5",
        leftAfter: "43.4",
        reason: "expired",
        undone: false,
        runLabel: "IVY-2026-11",
        note: null,
        recordedBy: "Planner Name",
      },
      {
        id: "e2",
        asOfDate: "2026-11-23",
        ...box,
        ...store,
        expiryDate: null,
        disposed: "2000",
        leftAfter: "38000",
        reason: "non_conforming",
        undone: true,
        runLabel: null,
        note: "typed against the wrong lot",
        recordedBy: "Planner Name",
      },
    ],
  };
}

async function readBack(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  return workbook;
}

/** The first data row under the kit's band, the table's own heading and its column headers. */
const FIRST_DATA_ROW = 7;

export async function runProductionPlanningDisposalTests() {
  // ── The arithmetic of one disposal ──────────────────────────────────────────────────────────
  const standing = { asOfDate: "2026-12-01", qty: BigInt(25) * KG };
  assert.deepEqual(
    disposeStockRow({ asOfDate: "2026-12-06", from: standing, qty: null }),
    { destroyed: BigInt(25) * KG, left: { asOfDate: "2026-12-06", qty: BigInt(0) } },
    "a blank quantity destroys the WHOLE lot — an expired batch goes entirely",
  );
  assert.deepEqual(
    disposeStockRow({ asOfDate: "2026-12-06", from: standing, qty: BigInt(10) * KG }),
    { destroyed: BigInt(10) * KG, left: { asOfDate: "2026-12-06", qty: BigInt(15) * KG } },
    "a typed quantity leaves the rest of the lot in stock",
  );
  assert.equal(
    disposeStockRow({ asOfDate: "2026-12-06", from: standing, qty: BigInt(26) * KG }),
    null,
    "more than the lot holds is refused — it would leave a negative nobody counted",
  );
  assert.equal(disposeStockRow({ asOfDate: "2026-12-06", from: standing, qty: BigInt(0) }), null, "nothing is not a disposal");
  assert.equal(
    disposeStockRow({ asOfDate: "2026-12-06", from: { asOfDate: "2026-12-01", qty: BigInt(0) }, qty: null }),
    null,
    "an empty lot has nothing to destroy",
  );
  assert.equal(
    disposeStockRow({ asOfDate: "2026-11-15", from: standing, qty: null })?.left.asOfDate,
    "2026-12-01",
    "a disposal dated before the lot's newest report takes that report's date — an older row would lose to it and the stock would silently come back",
  );

  // ── Why: her three cases, and nothing else ──────────────────────────────────────────────────
  assert.deepEqual([...DISPOSAL_REASONS], ["expired", "non_conforming", "superseded"]);
  assert.equal(coerceDisposalReason("non_conforming"), "non_conforming");
  assert.equal(coerceDisposalReason("lost"), null, "a reason outside the three is no reason");
  assert.equal(coerceDisposalReason(undefined), null, "and a disposal with no reason is refused by the service");
  assert.ok(!(STOCK_SOURCES as readonly string[]).includes(STOCK_DISPOSAL_SOURCE), "the add form's sources never offer a disposal");
  assert.equal(isStockSource("disposal"), false, "so a stock report cannot be saved as one without a reason and an amount");

  // ── Gone from the stock: a lot destroyed to zero is in neither list ─────────────────────────
  const lots = [
    { expiryDate: "2026-11-30", qty: BigInt(0) },
    { expiryDate: "2026-10-31", qty: BigInt(4) * KG },
    { expiryDate: "2027-06-30", qty: BigInt(9) * KG },
  ];
  const split = splitExpiredLots(lots, "2026-12-06");
  assert.deepEqual(
    split.expired.map((lot) => lot.expiryDate),
    ["2026-10-31"],
    "an expired lot destroyed to zero leaves the Expired list — \"مش موجودة عندي في الستوكات خالص\"",
  );
  assert.deepEqual(split.live.map((lot) => lot.expiryDate), ["2027-06-30"], "and it is not in the live stock either");

  // ── Which entries a reversal has undone ─────────────────────────────────────────────────────
  assert.deepEqual([...undoneEntryIds([{ id: "d1" }, { id: "r1", reversesEntryId: "d1" }])], ["d1"], "a reversed entry is undone");
  assert.deepEqual(
    [...undoneEntryIds([{ id: "d1" }, { id: "r1", reversesEntryId: "d1" }, { id: "r2", reversesEntryId: "r1" }])],
    ["r1"],
    "reversing the reversal puts the first entry back in force — only the reversal is undone now",
  );
  assert.deepEqual([...undoneEntryIds([{ id: "d1" }, { id: "x", reversesEntryId: null }])], [], "a row that reverses nothing undoes nothing");

  // ── Which production a disposal at the factory is counted against ───────────────────────────
  const waiting = {
    id: "run-new",
    createdAt: "2026-12-04T10:00:00.000Z",
    recordedOn: "2026-12-04",
    usesMaterial: true,
  };
  assert.equal(
    disposalRunFor({ lotExpiryDate: "2027-04-27", lotFirstRecordedAt: "2026-11-01T08:00:00.000Z", runs: [waiting] }),
    "run-new",
    "a lot that stood at the factory before the production was in its opening figure",
  );
  assert.equal(
    disposalRunFor({ lotExpiryDate: null, lotFirstRecordedAt: "2026-12-05T08:00:00.000Z", runs: [waiting] }),
    null,
    "a lot delivered AFTER the production was never in its opening figure",
  );
  assert.equal(
    disposalRunFor({ lotExpiryDate: "2026-12-04", lotFirstRecordedAt: "2026-11-01T08:00:00.000Z", runs: [waiting] }),
    null,
    "a lot already expired the day the production was recorded was not counted in it either",
  );
  assert.equal(
    disposalRunFor({
      lotExpiryDate: null,
      lotFirstRecordedAt: "2026-11-01T08:00:00.000Z",
      runs: [{ ...waiting, usesMaterial: false }],
    }),
    null,
    "a production that did not use the material is not touched by its disposal",
  );
  assert.equal(
    disposalRunFor({
      lotExpiryDate: null,
      lotFirstRecordedAt: "2026-11-01T08:00:00.000Z",
      runs: [{ ...waiting, id: "run-old", createdAt: "2026-11-20T10:00:00.000Z", recordedOn: "2026-11-20" }, waiting],
    }),
    "run-new",
    "with two productions waiting, the newest one's opening figure is the one the lot stands in",
  );
  assert.equal(
    disposalRunFor({ lotExpiryDate: null, lotFirstRecordedAt: null, runs: [waiting] }),
    null,
    "a lot with no recorded history is counted against nothing",
  );

  // ── A production's consumption, net of what was destroyed meanwhile ─────────────────────────
  assert.equal(consumedNetOfDisposals(BigInt(78) * KG, BigInt(5) * KG), BigInt(73) * KG, "destroyed stock is not consumption");
  assert.equal(consumedNetOfDisposals(BigInt(3) * KG, BigInt(5) * KG), BigInt(0), "and never below zero — the factory does not make material");

  const disposal = row({
    id: "d1",
    source: STOCK_DISPOSAL_SOURCE,
    runId: "run-new",
    movedQty: BigInt(5) * KG,
    disposalReason: "expired",
    createdAt: "2026-12-05T09:00:00.000Z",
    asOfDate: "2026-12-05",
  });
  const second = row({ ...disposal, id: "d2", movedQty: BigInt(2) * KG, createdAt: "2026-12-05T10:00:00.000Z" });
  const elsewhere = row({ ...disposal, id: "d3", runId: null, createdAt: "2026-12-05T11:00:00.000Z" });
  const key = disposalRunKey("run-new", "ivy");
  assert.equal(
    disposedAgainstRuns([disposal, second, elsewhere]).get(key),
    BigInt(7) * KG,
    "disposals naming the same production and material add up; one that names no production is counted against none",
  );
  const takenBack = row({ id: "r1", source: "adjustment", reversesEntryId: "d1", createdAt: "2026-12-05T12:00:00.000Z" });
  assert.equal(
    disposedAgainstRuns([disposal, second, takenBack]).get(key),
    BigInt(2) * KG,
    "a disposal taken back stops lowering that production's consumption",
  );
  assert.equal(
    disposedAgainstRuns([disposal, second, takenBack, row({ id: "r2", source: "adjustment", reversesEntryId: "r1" })]).get(key),
    BigInt(7) * KG,
    "and counts again once the reversal is itself reversed",
  );
  assert.equal(
    disposedAgainstRuns([row({ id: "p1", source: "production", runId: "run-new", movedQty: BigInt(9) * KG })]).size,
    0,
    "only a disposal is read here — what a production took is its own consumption",
  );

  // ── Putting a mistaken disposal right ───────────────────────────────────────────────────────
  const before = row({ id: "count", qty: BigInt(25) * KG, createdAt: "2026-12-01T08:00:00.000Z" });
  const destroyed = row({
    id: "gone",
    qty: BigInt(0),
    source: STOCK_DISPOSAL_SOURCE,
    movedQty: BigInt(25) * KG,
    disposalReason: "expired",
    asOfDate: "2026-12-06",
    createdAt: "2026-12-06T08:00:00.000Z",
  });
  assert.deepEqual(
    stockReversal([before, destroyed], "gone"),
    { ok: true, restoreQty: BigInt(25) * KG },
    "a mistaken disposal is reversed like any other entry: the lot goes back to what it held",
  );
  const produced = row({
    id: "took",
    qty: BigInt(18) * KG,
    source: "production",
    runId: "run-new",
    movedQty: BigInt(7) * KG,
    asOfDate: "2026-12-04",
    createdAt: "2026-12-04T10:00:00.000Z",
  });
  const afterProduction = row({ ...destroyed, id: "gone-after", runId: "run-new", movedQty: BigInt(18) * KG });
  assert.deepEqual(
    stockReversal([before, produced, afterProduction], "gone-after"),
    { ok: true, restoreQty: BigInt(18) * KG },
    "a disposal right after a production goes back to the production's own figure — it only took from it, unlike a count",
  );
  assert.deepEqual(
    stockReversal([before, produced, afterProduction], "gone-after", new Set(["run-new"])),
    { ok: false, reason: "disposalBalanced" },
    "but not once that production's factory balance is in: the factory's count is the stock now, and a new count is typed instead",
  );
  assert.deepEqual(
    stockReversal([before, produced, afterProduction], "gone-after", new Set(["another-run"])),
    { ok: true, restoreQty: BigInt(18) * KG },
    "another production's balance does not lock it",
  );

  // ── The service and the route obey the rules ────────────────────────────────────────────────
  // Read as text because service.ts pulls in the Supabase admin client.
  const service = readFileSync("src/lib/production-planning/service.ts", "utf8");
  const dispose = service.slice(
    service.indexOf("export async function disposeStock"),
    service.indexOf("export async function", service.indexOf("export async function disposeStock") + 10),
  );
  assert.ok(dispose.length > 500, "disposeStock was found in the service");
  assert.ok(dispose.indexOf("await assertWrite(access)") < dispose.indexOf("body.materialId"), "write access is asserted before the body is read");
  assert.match(dispose, /coerceDisposalReason\(body\.reason\)/, "the reason is one of the three, decided by the pure rule");
  assert.match(dispose, /disposeReasonRequired/, "a disposal with no reason is refused in the reader's language");
  assert.match(dispose, /disposeStockRow\(/, "the arithmetic is the pure rule's, never inline");
  assert.match(dispose, /source: STOCK_DISPOSAL_SOURCE/, "the row says it is a disposal");
  assert.match(dispose, /moved_qty: formatQty\(row\.destroyed\)/, "and how much was destroyed");
  assert.match(dispose, /refuseFutureDate\(asOfDate/, "a disposal cannot be dated after today");
  assert.doesNotMatch(dispose, /\.delete\(|\.update\(/, "a disposal never deletes or rewrites a stock row — it appends one");
  assert.match(dispose, /writeRequiredAuditLog/, "stock that leaves the books for ever is traceable to the person who said so");
  const reverse = service.slice(
    service.indexOf("export async function reverseStockEntry"),
    service.indexOf("export async function updateProductPackaging"),
  );
  assert.match(reverse, /reverses_entry_id: entryId/, "a reversal names what it reverses, or a reversed disposal would go on counting as destroyed");
  const stockRoute = readFileSync("app/api/production-planning/stock/route.ts", "utf8");
  assert.match(stockRoute, /body\.action === "dispose"\) return NextResponse\.json\(await disposeStock\(access, body\)/);
  const workbookRoute = readFileSync("app/api/production-planning/workbook/route.ts", "utf8");
  const historyBranch = workbookRoute.slice(workbookRoute.indexOf('=== "history"'), workbookRoute.indexOf("getProductionPlanningWorkspace(access"));
  assert.match(historyBranch, /getProductionHistory\(access/, "the history is read through the service, which gates it");
  assert.match(historyBranch, /assertExportRateLimit\(/, "and the download sits under the module's export limit like the plan's");

  // ── The database refuses what the service must never write ──────────────────────────────────
  const migration = readFileSync("supabase/migrations/20261206081956_production_planning_stock_disposal.sql", "utf8");
  assert.match(migration, /'production'::text,\s*'disposal'::text/, "'disposal' joins the sources the table accepts");
  assert.match(migration, /source = 'disposal'\s+and disposal_reason = any/, "a disposal row must say why");
  assert.match(migration, /moved_qty > 0/, "and must have destroyed something");
  assert.match(migration, /source <> 'disposal' and disposal_reason is null/, "and no other row may carry a reason");
  assert.match(migration, /references public\.prodplan_stock_entries\(id\) on delete restrict/, "a reversal points at a real entry");

  // ── The screen ──────────────────────────────────────────────────────────────────────────────
  const workspace = readFileSync("src/components/production-planning/production-planning-workspace.tsx", "utf8");
  const stockTab = workspace.slice(workspace.indexOf("export function StockTab("), workspace.indexOf("function StockHistory("));
  assert.match(stockTab, /\["dispose", t\.stockDispose\]/, "the Stock tab offers the disposal beside its four sibling forms");
  assert.match(stockTab, /canWrite && openForm === "dispose"/, "and only to someone who can write");
  const editor = workspace.slice(workspace.indexOf("function StockDisposeEditor("), workspace.indexOf("function DataGapsBanner("));
  assert.match(editor, /action: "dispose"/, "the form posts a disposal");
  assert.match(editor, /disabled=\{busy \|\| !lot \|\| reason === ""\}/, "and cannot be sent without a lot and a reason");
  assert.match(editor, /material\.expiredStock/, "expired lots are offered — destroying them is the first thing she asked for");
  const sourceLabels = workspace.slice(workspace.indexOf("function stockSourceLabels("), workspace.indexOf("function disposalReasonLabels("));
  assert.doesNotMatch(sourceLabels, /disposal/i, "the add form's source list does not offer a disposal");
  const entryList = workspace.slice(workspace.indexOf("function StockHistory("), workspace.indexOf("function StoreHeld("));
  assert.match(entryList, /entry\.disposedDisplay/, "the entry list shows how much a disposal destroyed");
  assert.match(entryList, /t\.stockRefusalDisposalBalanced/, "and says why a disposal can no longer be reversed");
  const runTab = workspace.slice(workspace.indexOf("export function RunTab("), workspace.indexOf("function wastePctText("));
  assert.match(runTab, /kind: "history"/, "the Execution tab offers the history sheet");
  assert.doesNotMatch(
    runTab.slice(runTab.indexOf("t.historyDownloadHint"), runTab.indexOf("</section>", runTab.indexOf("t.historyDownloadHint"))),
    /canWrite/,
    "to a read-only viewer too — following the figures is the whole use a reader has for this module",
  );

  // ── The history sheet, read back from the emitted bytes ─────────────────────────────────────
  const history = historyFixture();
  const arabic = await readBack((await buildProductionHistoryWorkbook(history, { lang: "ar" })).buffer);
  assert.deepEqual(
    arabic.worksheets.map((sheet) => sheet.name),
    [PP.historySheetRuns, PP.historySheetEntries, PP.historySheetDisposals],
    "three sheets: the production closing, the stock movements and the disposals",
  );
  const closing = arabic.getWorksheet(PP.historySheetRuns);
  assert.ok(closing, "the closing sheet exists");
  const closingViews = closing.views as { rightToLeft?: boolean; state?: string }[];
  assert.ok(closingViews.some((view) => view.rightToLeft === true), "the Arabic sheet reads right to left");
  assert.ok(closingViews.some((view) => view.state === "frozen"), "its column headers stay in view");
  assert.equal(closing.getCell(FIRST_DATA_ROW - 1, 8).value, PP.historyColBefore, "the header row names what was there before production");
  const first = closing.getRow(FIRST_DATA_ROW);
  assert.equal(first.getCell(1).value, "IVY-2026-11");
  assert.equal(first.getCell(4).value, 100000, "boxes produced");
  assert.equal(first.getCell(6).value, "خلاصة اللبلاب", "the material's Arabic name on the Arabic sheet");
  assert.equal(first.getCell(8).value, 120.5, "before production");
  assert.equal(first.getCell(10).value, 72.1, "the formula's amount");
  assert.equal(first.getCell(11).value, 48.4, "left after production");
  assert.equal(first.getCell(12).value, 42.275, "the factory's own balance");
  assert.equal(first.getCell(13).value, 5, "destroyed since production");
  assert.equal(first.getCell(14).value, 73.225, "actually used — net of what was destroyed");
  assert.equal(first.getCell(15).value, 1.125, "the waste");
  assert.equal(
    (first.getCell(16).value as ExcelJS.CellFormulaValue).formula,
    `IFERROR(O${FIRST_DATA_ROW}/J${FIRST_DATA_ROW},0)`,
    "the waste percent is waste over the formula's amount, on its own row",
  );
  assert.equal(first.getCell(8).numFmt, "#,##0.000", "a weight is shown to the gram");
  assert.equal(closing.getCell(FIRST_DATA_ROW + 1, 8).numFmt, "#,##0", "and a count of boxes as a whole number, in the same column");
  const awaitingRow = closing.getRow(FIRST_DATA_ROW + 2);
  assert.equal(awaitingRow.getCell(1).value, "IVY-2026-12");
  assert.equal(awaitingRow.getCell(3).value, PP.execStageAwaiting);
  assert.equal(awaitingRow.getCell(11).value, 36.225, "a production still waiting shows what the formula left");
  for (const column of [12, 14, 15, 16]) {
    assert.equal(
      awaitingRow.getCell(column).value,
      "",
      `column ${column} of a production still waiting is EMPTY, never zero — a zero would read as "used nothing"`,
    );
  }
  closing.eachRow((sheetRow) => {
    sheetRow.eachCell((cell) => {
      assert.equal(cell.font?.name, PRODUCTION_PLANNING_WORKBOOK_FONT, `cell ${cell.address} is on the workbook's one face`);
    });
  });

  const movements = arabic.getWorksheet(PP.historySheetEntries);
  assert.ok(movements, "the movements sheet exists");
  const movement = movements.getRow(FIRST_DATA_ROW);
  assert.equal(movement.getCell(7).value, PP.stockSourceDisposal, "a movement is named in words, never by its stored code");
  assert.deepEqual(
    [movement.getCell(8).value, movement.getCell(9).value, movement.getCell(10).value],
    [48.4, -5, 43.4],
    "each movement carries the balance before it, the change and the balance after",
  );

  const disposals = arabic.getWorksheet(PP.historySheetDisposals);
  assert.ok(disposals, "the disposals sheet exists");
  assert.equal(disposals.getRow(FIRST_DATA_ROW).getCell(8).value, PP.disposalReasonExpired);
  assert.equal(disposals.getRow(FIRST_DATA_ROW).getCell(9).value, PP.historyStatusStanding);
  assert.equal(disposals.getRow(FIRST_DATA_ROW + 1).getCell(8).value, PP.disposalReasonNonConforming);
  assert.equal(
    disposals.getRow(FIRST_DATA_ROW + 1).getCell(9).value,
    PP.historyStatusUndone,
    "a disposal that was taken back stays on the sheet, marked as reversed",
  );
  assert.equal(disposals.getRow(FIRST_DATA_ROW + 1).getCell(5).value, PP.stockNoExpiry, "packaging has no expiry date, said in words");

  const english = await readBack((await buildProductionHistoryWorkbook(history, { lang: "en" })).buffer);
  assert.deepEqual(
    english.worksheets.map((sheet) => sheet.name),
    [PP_EN.historySheetRuns, PP_EN.historySheetEntries, PP_EN.historySheetDisposals],
  );
  const englishClosing = english.getWorksheet(PP_EN.historySheetRuns);
  assert.ok(englishClosing, "the English closing sheet exists");
  assert.ok(
    (englishClosing.views as { rightToLeft?: boolean }[]).every((view) => view.rightToLeft !== true),
    "the English sheet reads left to right",
  );
  assert.equal(englishClosing.getRow(FIRST_DATA_ROW).getCell(6).value, "Ivy extract", "and carries the English names");
  english.eachSheet((sheet) => {
    sheet.eachRow((sheetRow) => {
      sheetRow.eachCell((cell) => {
        assert.ok(
          typeof cell.value !== "string" || !/[\u0600-\u06FF]/.test(cell.value),
          `the English sheet carries no Arabic — ${sheet.name} ${cell.address}: ${String(cell.value)}`,
        );
      });
    });
  });

  // ── An empty history says so ────────────────────────────────────────────────────────────────
  const empty = await readBack(
    (await buildProductionHistoryWorkbook({ ...history, runs: [], entries: [], disposals: [] }, { lang: "ar" })).buffer,
  );
  assert.equal(
    empty.getWorksheet(PP.historySheetRuns)?.getCell(FIRST_DATA_ROW, 1).value,
    PP.historyRunsNone,
    "a product with no production yet says so under the headers, rather than showing an empty table",
  );
  assert.equal(empty.getWorksheet(PP.historySheetDisposals)?.getCell(FIRST_DATA_ROW, 1).value, PP.historyDisposalsNone);

  // ── The file's name ─────────────────────────────────────────────────────────────────────────
  assert.equal(productionHistoryWorkbookFilename(history), "production-history-Ivyronc-syrup-2026-12-06.xlsx");
  assert.equal(
    productionHistoryWorkbookFilename({ ...history, runId: "run-1", runs: history.runs.slice(0, 1) }),
    "production-history-Ivyronc-syrup-IVY-2026-11-2026-12-06.xlsx",
    "one production's closing sheet names that production",
  );
  assert.ok(
    /^[\x20-\x7E]+$/.test(productionHistoryWorkbookFilename({ ...history, product: { ...history.product, nameEn: "شراب" } })),
    "the name travels in a header, so it is ASCII whatever the product is called",
  );
}
