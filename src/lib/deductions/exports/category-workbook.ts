// Unified Deductions module: per-category detail export.
//
// One shared, parameterized builder rather than 7 near-identical ones — the 7
// categories share the exact same candidate shape (deductions_candidates
// joined with its decision), only the category filter and label differ.
//
// Uses the HOUSE workbook kit (`house-table-workbook`) — the SATO document identity, a Cover +
// Provenance sheet and a zebra-styled table — so this reads as the same document as the payroll
// pack and the employee master rather than as its own thing.
//
// Every row also states, in a word, whether it will actually be deducted. That was previously
// only inferable from a decision status plus a zero, and the inference is not obvious: the
// eligible status is "Approved for Payroll" rather than "Approved", and a MANDATORY category
// deducts while still Pending where a discretionary one does not. The column comes from
// `isEligibleForPublish`, which is what `publishMonth` uses.

import ExcelJS from "exceljs";

import {
  buildHouseCoverSheet,
  writeHouseTable,
  type CellValue,
  type TableColumn,
} from "@/lib/export/house-table-workbook";
import { houseCairoDateTime, houseGeneratedRow } from "@/lib/export/house-xlsx-identity";
import { sanitizeSheetName } from "@/lib/export/phoenix-xlsx-style";
import {
  deductionsCalculationStatusLabel,
  deductionsCategoryLabel,
  deductionsUnitLabel,
  isEligibleForPublish,
  resolveAppliedDeductionDates,
  resolvePublishedAppliedAmount,
  resolvePublishedAppliedValue,
} from "../calculations.ts";
import { awaitsReviewerDays, type DeductionsCandidateWithDecision, type DeductionsCategory } from "../types.ts";
import { plural } from "@/lib/format/plural";

function money(value: number | null): CellValue {
  return value == null ? null : Math.round(value * 100) / 100;
}

function joinDates(dates: readonly string[]): string {
  return dates.length > 0 ? dates.join(", ") : "";
}

const COLUMNS: TableColumn[] = [
  { label: "HR ID", width: 12 },
  { label: "Employee Name", width: 30 },
  { label: "Hire Date", width: 12 },
  { label: "Month", width: 10 },
  { label: "Unit", width: 9 },
  { label: "Raw Value", numFmt: "#,##0.00", right: true, width: 11 },
  { label: "Estimated Amount", numFmt: "#,##0.00", right: true, width: 15 },
  { label: "Calculation Status", width: 16 },
  { label: "Severity", width: 10 },
  { label: "Reason", width: 40 },
  { label: "Dates", width: 40 },
  // Side by side with "Dates" on purpose: detected vs actually charged is the
  // comparison somebody opens this sheet to make. Without it the workbook shows
  // "Applied Value 12" against a list of 14 dates and no record of which two the
  // reviewer dropped.
  { label: "Applied Dates", width: 40 },
  { label: "Decision Status", width: 18 },
  // Said outright rather than left to be inferred. "Decision Status: Pending" and an Applied
  // Amount of 0 do together mean "this one is not deducted", but that is a deduction the reader
  // has to make on every row, on a sheet whose whole subject is money coming out of someone's
  // pay. This column answers it in one word, from `isEligibleForPublish` — the same function
  // `publishMonth` uses, so the sheet cannot disagree with what the month will actually take.
  { label: "Will Be Deducted", width: 16 },
  { label: "Applied Value", numFmt: "#,##0.00", right: true, width: 12 },
  { label: "Applied Amount", numFmt: "#,##0.00", right: true, width: 14, dataBar: true },
  { label: "Decision Reason", width: 40 },
  { label: "HR Note", width: 30 },
  { label: "Decided By", width: 14 },
  { label: "Decided At (Cairo)", width: 24 },
  { label: "Source System", width: 18 },
  { label: "Source Record ID", width: 24 },
  { label: "Created At (Cairo)", width: 24 },
];

// "Applied Value" / "Applied Amount" mean what PAYROLL WILL ACTUALLY TAKE, so
// they resolve exactly the way publishMonth does:
//   - an eligible row shows the published figure, WITH the fallback to
//     rawValue / estimatedAmount when the reviewer approved without narrowing
//     the days (which leaves decision.appliedValue / appliedAmount null). That
//     missing fallback is why an approved deduction printed a blank here.
//   - a row publish will NOT take (Pending in an approval-required category, or
//     "Do Not Take Action") applies nothing, so it shows 0 rather than the
//     detected estimate — the detected figures are already in Raw Value /
//     Estimated Amount, and the Decision Status column says why.
// A null amount on an ELIGIBLE row is left blank on purpose: it means "requires
// review" (no estimate, publish would refuse it), never a legitimate zero.
function appliedValueCell(candidate: DeductionsCandidateWithDecision): CellValue {
  return isEligibleForPublish(candidate) ? resolvePublishedAppliedValue(candidate) : 0;
}

function appliedAmountCell(candidate: DeductionsCandidateWithDecision): CellValue {
  return isEligibleForPublish(candidate) ? money(resolvePublishedAppliedAmount(candidate)) : 0;
}

function candidateRow(candidate: DeductionsCandidateWithDecision): CellValue[] {
  return [
    candidate.employeeHrId,
    candidate.employeeName ?? "",
    candidate.hireDate ?? "",
    candidate.monthKey,
    deductionsUnitLabel(candidate.unit),
    // A flagged day nobody has valued yet prints no figure: its one day and that day's price are a
    // ceiling for the Super Admin's typed day value, not something detected or estimated.
    awaitsReviewerDays(candidate) ? null : candidate.rawValue,
    awaitsReviewerDays(candidate) ? null : money(candidate.estimatedAmount),
    deductionsCalculationStatusLabel(candidate.calculationStatus),
    candidate.severity ?? "",
    candidate.reason ?? "",
    joinDates(candidate.dates),
    joinDates(resolveAppliedDeductionDates(candidate)),
    candidate.decision?.decisionStatus ?? "Pending",
    isEligibleForPublish(candidate) ? "Yes" : "No",
    appliedValueCell(candidate),
    appliedAmountCell(candidate),
    candidate.decision?.decisionReason ?? "",
    candidate.decision?.hrNote ?? "",
    candidate.decision?.decidedBy ?? "",
    houseCairoDateTime(candidate.decision?.decidedAt),
    candidate.sourceSystem,
    candidate.sourceRecordId,
    houseCairoDateTime(candidate.createdAt),
  ];
}

export type CategoryWorkbookMeta = {
  category: DeductionsCategory;
  monthKey: string;
  generatedAtIso: string;
  generatedByName: string;
  generatedByHrId: string;
};

/**
 * Builds the branded, detail-level workbook for one category/month: a Cover
 * sheet (provenance — who exported it, when, how many rows, what the total is)
 * and a Data sheet with every field on the candidate + its decision, so this
 * is a complete audit record, not just a summary.
 */
export function buildDeductionsCategoryWorkbook(input: {
  meta: CategoryWorkbookMeta;
  candidates: DeductionsCandidateWithDecision[];
}): ExcelJS.Workbook {
  const { meta, candidates } = input;
  const label = deductionsCategoryLabel(meta.category);
  // The TOTAL is what publish will actually take — the sum of the Applied Amount
  // column — not every detected candidate. The old total summed Pending and
  // cleared rows too, so it read far higher than the month would ever deduct.
  const totalAmount =
    Math.round(
      candidates.reduce(
        (sum, candidate) =>
          isEligibleForPublish(candidate) ? sum + (resolvePublishedAppliedAmount(candidate) ?? 0) : sum,
        0,
      ) * 100,
    ) / 100;
  const employeeCount = new Set(candidates.map((candidate) => candidate.employeeHrIdCompact)).size;

  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date(meta.generatedAtIso);

  buildHouseCoverSheet(workbook, {
    title: `Deductions — ${label}`,
    subtitle: `Full candidate detail for ${meta.monthKey}, one row per deduction.`,
    confidentialNote:
      "Contains individual payroll deduction data. Internal HR/Finance use only — do not forward outside the organization.",
    rows: [
      ["Category", label],
      ["Month", meta.monthKey],
      houseGeneratedRow(meta.generatedAtIso),
      ["Exported by", `${meta.generatedByName} (${meta.generatedByHrId})`],
      ["Candidates in this export", String(candidates.length)],
      ["Employees affected", String(employeeCount)],
      ["Total to be deducted (applied)", `${totalAmount.toFixed(2)} EGP`],
    ],
  });

  const sheet = workbook.addWorksheet(sanitizeSheetName(label), { properties: { defaultColWidth: 14 } });
  const totals: CellValue[] = new Array(COLUMNS.length).fill(null);
  totals[0] = "TOTAL";
  const appliedAmountColumnIndex = COLUMNS.findIndex((column) => column.label === "Applied Amount");
  totals[appliedAmountColumnIndex] = totalAmount;
  writeHouseTable(sheet, 1, {
    columns: COLUMNS,
    rows: candidates.map(candidateRow),
    title: `${label} — ${meta.monthKey}`,
    totals,
    note: `${candidates.length} ${plural(candidates.length, "candidate")}, ${employeeCount} ${plural(employeeCount, "employee")}. Amounts in EGP.`,
  });

  return workbook;
}
