// ── EPDA's one-sheet book: pharmacies and bulk together ─────────────────────────────────────────
//
// EPDA sent a new "Sato Sales Report" for the November 2026 closing (owner, 2026-12-02: "epda made a
// new templete for pharmacies and bulk in one sheet as a demo … for november closing"). Its columns are
// EPDA's OLD layout (who_me, inv_no, inv_date, req_type, cust_code, cust_name, class_code, class_name,
// is_bonus, qnt, customer_type, cust_address), month-first dates, both sectors on one sheet.
//
// EPDA decides the sector itself, in an unheaded formula column beside the data:
//
//     =IF(F5="","",IF(OR(K5="جملة",A5=1),"جملة","صيدليات"))
//
// i.e. a row is BULK when its customer_type is "جملة" or its who_me is 1, and PHARMACIES otherwise. That
// column has no heading, so it is never read: the same rule is applied here to the two headed columns
// it reads. Measured on the November file against how August–October were filed: 377 of 379 known
// customers land in the same book, and the two that move are warehouses EPDA now types "جملة" itself.
//
// The two books are then normalized exactly as their own files would be (EP-BK and EP-PHS share this
// layout byte for byte), so every rule keyed on those codes — the bonus deduction, the EPDA-BULK
// contribution, the duplicate-file guard (qualified by distributor) — applies with no change.
//
// Never applied to an EPDA file picked as EPDA-BULK or EPDA-Pharmacies: the separate July–September files
// carry the same customer_type column, and July–August's pharmacies file deliberately carried bulk.

import type ExcelJS from "exceljs";

import { buildHeaderMap, cellText } from "@/lib/sales/normalizer/engine";
import { EPDA_BULK_CODE, EPDA_PHARMACIES_CODE, type EpdaSectorCode } from "@/lib/sales/normalizer/epda-codes";
import { normalizeHeaderKey } from "@/lib/sales/normalizer/header-normalize";
import type { DistributorProfile } from "@/lib/sales/normalizer/types";

export { EPDA_BULK_CODE, EPDA_PHARMACIES_CODE, type EpdaSectorCode };

/** The two headed columns EPDA's own sector formula reads. */
export const EPDA_SECTOR_COLUMNS = { customerType: "customer_type", whoMe: "who_me" } as const;

/** The customer type EPDA files under bulk. */
export const EPDA_BULK_CUSTOMER_TYPE = "جملة";

/** EPDA's rule, as its sheet writes it: bulk when the customer type is "جملة" or who_me is 1. */
export function epdaSectorOf(whoMe: unknown, customerType: unknown): EpdaSectorCode {
  if (String(customerType ?? "").trim() === EPDA_BULK_CUSTOMER_TYPE) return EPDA_BULK_CODE;
  const who = String(whoMe ?? "").trim();
  return who !== "" && Number(who) === 1 ? EPDA_BULK_CODE : EPDA_PHARMACIES_CODE;
}

export type EpdaSectorSplit =
  | { ok: true; sectorByRow: Map<number, EpdaSectorCode>; rows: Record<EpdaSectorCode, number> }
  | { ok: false; message: string };

/**
 * Every data row of the sheet, filed under EPDA-BULK or EPDA-Pharmacies by EPDA's rule. Refuses in words
 * when either of the two columns the rule reads is missing (the October layout carries neither).
 */
export function splitEpdaCombinedSheet(sheet: ExcelJS.Worksheet, profile: DistributorProfile): EpdaSectorSplit {
  const header = buildHeaderMap(sheet, profile);
  const whoMeCol = header.col.get(normalizeHeaderKey(EPDA_SECTOR_COLUMNS.whoMe));
  const typeCol = header.col.get(normalizeHeaderKey(EPDA_SECTOR_COLUMNS.customerType));
  const missing = [!whoMeCol ? EPDA_SECTOR_COLUMNS.whoMe : "", !typeCol ? EPDA_SECTOR_COLUMNS.customerType : ""].filter(Boolean);
  if (!whoMeCol || !typeCol) {
    return {
      ok: false,
      message: `EPDA's one-sheet book decides pharmacies or bulk from the columns "who_me" and "customer_type", and this sheet has no ${missing.map((m) => `"${m}"`).join(" or ")} column. Pick EPDA-BULK or EPDA-Pharmacies for a file of one sector.`,
    };
  }
  const sectorByRow = new Map<number, EpdaSectorCode>();
  const rows: Record<EpdaSectorCode, number> = { [EPDA_BULK_CODE]: 0, [EPDA_PHARMACIES_CODE]: 0 };
  for (let r = header.headerRow + 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const sector = epdaSectorOf(cellText(row.getCell(whoMeCol)), cellText(row.getCell(typeCol)));
    sectorByRow.set(r, sector);
    let filled = false;
    row.eachCell({ includeEmpty: false }, () => { filled = true; });
    if (filled) rows[sector] += 1;
  }
  return { ok: true, sectorByRow, rows };
}
