import ExcelJS from "exceljs";

import { buildCoverSheet } from "@/lib/export/phoenix-xlsx-style";
import { payrollSheetHeaders } from "@/lib/payroll/salary-sheet-fields";

import type { AssembledRow } from "../assemble.ts";
import { monthLabel } from "../notify.ts";
import type { MonthlySalaryRun, NonEmployeePayrollRow } from "../types.ts";
import { bankExtraColumns, PART1_HEADERS, writePayrollWorksheet } from "./sheet.ts";

/**
 * Finance download (export-only): the full or Part-1 sheet with EVERY cell locked
 * and only two appended columns — "Finance Edit" (numeric) + "Finance Edit Reason"
 * (text) — left editable for finance's offline execution notes. No re-upload path.
 */
export async function buildFinanceSheetWorkbook(input: {
  run: MonthlySalaryRun;
  rows: AssembledRow[];
  scope: "part1" | "full";
  /**
   * People paid a monthly salary with no employee/HR_ID record. The CALLER
   * decides which ones belong in this scope — first-installment entries for
   * "part1", all of them for "full" (owner request 2026-08-03).
   */
  nonEmployees?: NonEmployeePayrollRow[];
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const label = monthLabel(input.run.month, input.run.year);
  const scopeLabel = input.scope === "part1" ? "Part 1 (first installment)" : "Full monthly sheet";

  // Held people are IN the table below, in red, with a note on the row — but the cover said only
  // "Employees: N", so the one document finance executes a whole month from never mentioned that
  // some of those N are not paid by this run at all (audit finding 38).
  const heldCount = input.rows.filter((row) => row.onHold).length;
  // Held when Part 1 was confirmed: nothing was paid, so "the second part is owed" is false for them.
  const heldSincePart1 = input.rows.filter((row) => row.onHold && row.part1Withheld === true).length;
  const secondPartOwed = "Held means the SECOND part is owed, not the whole month — paying full net would pay part one twice.";
  const heldOwed =
    heldSincePart1 === 0
      ? secondPartOwed
      : heldSincePart1 === heldCount
        ? "They were held at Part 1 too, so nothing has been paid and the WHOLE month is owed."
        : `${heldSincePart1} of them were held at Part 1 too: nothing has been paid and the WHOLE month is owed. For the others: ${secondPartOwed}`;

  buildCoverSheet(workbook, {
    title: "Automated Payroll — Finance Sheet (locked)",
    subtitle: `${label} · ${scopeLabel}`,
    rows: [
      ["Period", label],
      ["Scope", scopeLabel],
      ["Employees", String(input.rows.length)],
      [
        "On hold",
        heldCount === 0
          ? "None — every employee row below is paid by this run"
          : `${heldCount} of ${input.rows.length}, shown in red below. A held row is NOT paid by ` +
            "this run: no salary record is written, and nothing here records a payment made " +
            `outside the system. ${heldOwed}`,
      ],
      ["Protection", "All cells locked except Finance Edit / Finance Edit Reason"],
    ],
    confidentialNote:
      "CONFIDENTIAL — Locked payroll sheet for finance execution. Only the Finance Edit columns are editable.",
  });

  // Finance sees the same complete picture as HR: non-employees are rendered as
  // additional rows in this SAME table (owner rule 2026-07-26), against
  // whichever employee total that scope pays out.
  await writePayrollWorksheet(workbook, {
    sheetName: input.scope === "part1" ? "Part 1 (Finance)" : "Payroll (Finance)",
    title: input.scope === "part1" ? "Part 1 — Finance (locked)" : "Full Sheet — Finance (locked)",
    subtitle: `${label} · read-only except Finance Edit columns`,
    run: input.run,
    rows: input.rows,
    headers: input.scope === "part1" ? PART1_HEADERS : [...payrollSheetHeaders],
    extraColumns: [
      // BOTH scopes carry bank details (owner request 2026-08-30: "make sure the
      // downloaded xlsx payroll is downloaded with bank names and bank accounts").
      // The full scope used to omit them, and it was the odd one out — the Part 1
      // sheet, the Part 1 finance sheet and the internal full sheet all had them
      // already, so the one download finance executes a whole month from was the
      // only one with no account numbers on it.
      ...bankExtraColumns(),
      // The ONLY two editable columns. The cover promises exactly these, and the bank details above
      // stay locked with everything else (audit finding 40).
      { label: "Finance Edit", kind: "money", editable: true },
      { label: "Finance Edit Reason", kind: "text", editable: true },
    ],
    protect: true,
    nonEmployees: input.nonEmployees ?? [],
    nonEmployeeValueHeader: input.scope === "part1" ? "First Part" : "Month Salary",
  });

  return (await workbook.xlsx.writeBuffer()) as unknown as Buffer;
}
