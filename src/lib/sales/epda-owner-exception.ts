// THE OWNER'S EPDA FLAT ADDITIONS — one named month at a time, beside rule 2, never inside it.
//
// ─────────────────────────────────────────────────────────────────────────────
// WHAT THIS IS
//
// EPDA-BULK's Saginko and Royafloxacin normally lose 15% when the book is stored
// (import-epda-bonus-deduction.ts) and are then spread by rule 2: each area takes the book's units by its
// share of the same product's PHARMACY units from the other distributors (closing-bulk-allocation.ts). An
// entry below is the owner's own decision to ADD a fixed number of units to EPDA-BULK for one month, split
// FLAT — the same number to every rep — instead.
//
// The added units are stored as rows of the EPDA-BULK batch itself, because some thirty-five reports read
// `source_of_sales_import_rows` on their own and a read-time addition would reach only some of them (the
// same reason the deduction is stored). They are added in the one front door every sales import passes
// through (`applyImportStoreRules`), AFTER the deduction, so:
//   - they are counted in full: no 15% comes off them;
//   - a re-upload of the month's EPDA-BULK book adds them again, so replacing the demo book with the real
//     one never drops them;
//   - rule 2 neither moves them nor lets them weigh (`isEpdaOwnerExceptionRow`), so EPDA's own boxes are
//     spread exactly as before and each rep keeps exactly his flat share.
//
// 🔴 THEY ARE STORED AS EPDA SHARE ROWS — NO CUSTOMER CODE (NULL) AND THE NAME "EPDA share" — NEVER UNDER A
// MADE-UP CUSTOMER CODE. The owner's ruling on how EPDA reads (2026-12-04: "only we announce the figures
// after deduction no need to say anything other"): no label, no caption, no row that explains itself. So
// an added row reads exactly as rule 2's own per-area share rows read in a viewer's file
// (closing-main-stores.ts, `creditEpdaSpread`): the exported Details sheet prints "EPDA share" with no
// code; `phx_closing_customers` (which keeps `client_code is not null`) leaves them out of the Top 10,
// the Pareto and every customer count, as it leaves Office's NULL-coded rows out; the engine data keys
// them as the area's EPDA share (closing-engine-data.ts); a rep's action list files them as a share,
// never a pharmacy (sos-pharmacy-actions.ts, `classifyRowKind`); and the import's brick coverage does
// not count them as pharmacies missing a brick (import-coverage.ts). The first build stored them under
// the customer code `OWNER-FLAT-2026-11`, which would have printed that code in the Details sheet, ranked
// it a top customer worth EGP 311,568 and listed it as a pharmacy in reps' action lists.
//
// The same two fields are the mark: a share row has no buyer behind it, so rule 2 never moves it again
// and never lets it weigh, whoever made it. Rule 2's own share rows exist only in a viewer's credited
// rows, which never reach the spread (every spread caller is handed the whole month as stored).
//
// ─────────────────────────────────────────────────────────────────────────────
// ANTI INFECTIVE · NOVEMBER 2026 (owner, 2026-12-04, Cairo)
//
// His words: "add 1400 Saginkgo flat w 1200 royafloxacin flat onbly novemeber as exception". Asked by
// multiple choice, he chose "Equal per rep area", counted in full on top of EPDA's own 231 and 116; then,
// told one rep holds both Suez and Ismailia, "Equal per rep" — 38 equal shares, that rep's one share
// divided between his two areas.
//
// Whole units only (his rule, 2026-11-04: "units are always a true number"): 1,400 / 38 = 36 rem 32 and
// 1,200 / 38 = 31 rem 22. Saginko's extra boxes go to the first seats in the list below and
// Royafloxacin's to the last, so no rep misses both. Valued at November's price, 170.52 and 60.70, the
// two add 238,728.00 + 72,840.00 = EGP 311,568.00 to Anti Infective's November.
//
// 🔴 A NEW ENTRY IS THE OWNER'S WORD FOR ONE NAMED MONTH, NEVER A SESSION'S INFERENCE, and it is added
// before that month is published (a published month never moves).

/**
 * The name every added row carries, with no customer code: the same "EPDA share" that rule 2's own
 * share rows carry (`EPDA_SHARE_LABEL` in closing-main-stores.ts, which imports the city split and so
 * cannot be imported back here — tests/epda-owner-exception.test.ts pins the two equal).
 */
export const EPDA_OWNER_EXCEPTION_CLIENT_NAME = "EPDA share" as const;

export type EpdaOwnerExceptionSeat = {
  /** The rep seat, for the reader of this file. */
  seat: string;
  /** The seat's areas, the first being its own: a share split over two areas goes first-area-heavy. */
  areas: readonly { code: string; name: string; regionCode: string; regionName: string }[];
};

export type EpdaOwnerExceptionProduct = {
  productCode: string;
  productName: string;
  officialLine: string;
  units: number;
  /** Which end of the seat list the remainder's extra boxes start from. */
  extrasFrom: "first" | "last";
};

export type EpdaOwnerException = {
  period: string;
  distributorCode: string;
  /** Who decided and when — for the reader of this file. */
  decided: string;
  products: readonly EpdaOwnerExceptionProduct[];
  seats: readonly EpdaOwnerExceptionSeat[];
};

const area = (code: string, name: string, regionCode: string, regionName: string) => ({ code, name, regionCode, regionName });

/**
 * The 38 Anti Infective rep seats that carry a target in November 2026 (au.f_line_area_map_asof
 * ('2026-11-30'), read on production 2026-12-04), in area-code order. Region is the CATALOGUE region,
 * as EPDA's own stored rows carry it (Beni Suef reads Giza there).
 */
const ANTI_INFECTIVE_SEATS_2026_11: readonly EpdaOwnerExceptionSeat[] = [
  { seat: "SEAT-AIF-REP-AB1", areas: [area("AB1", "Alex East", "AB", "Alex-BHR")] },
  { seat: "SEAT-AIF-REP-AB2", areas: [area("AB2", "Alex Center", "AB", "Alex-BHR")] },
  { seat: "SEAT-AIF-REP-AB3", areas: [area("AB3", "Alex West", "AB", "Alex-BHR")] },
  { seat: "SEAT-AIF-REP-AB4", areas: [area("AB4", "Behira 1", "AB", "Alex-BHR")] },
  { seat: "SEAT-AIF-REP-AB5", areas: [area("AB5", "Behira 2", "AB", "Alex-BHR")] },
  { seat: "SEAT-AIF-REP-CA1", areas: [area("CA1", "Heliopolis", "CA", "Cairo")] },
  { seat: "SEAT-AIF-REP-CA2", areas: [area("CA2", "Nasr City", "CA", "Cairo")] },
  { seat: "SEAT-AIF-REP-CA3", areas: [area("CA3", "Cairo East 1", "CA", "Cairo")] },
  { seat: "SEAT-AIF-REP-CA4", areas: [area("CA4", "Cairo East 2", "CA", "Cairo")] },
  { seat: "SEAT-AIF-REP-CA6", areas: [area("CA6", "Cairo West", "CA", "Cairo")] },
  { seat: "SEAT-AIF-REP-D11", areas: [area("D11", "Qalubeya", "D1", "Delta (1)")] },
  { seat: "SEAT-AIF-REP-D12", areas: [area("D12", "Menoufia 1", "D1", "Delta (1)")] },
  { seat: "SEAT-AIF-REP-D13", areas: [area("D13", "Menoufia 2", "D1", "Delta (1)")] },
  { seat: "SEAT-AIF-REP-D14", areas: [area("D14", "Gharbia 1 (Tanta)", "D1", "Delta (1)")] },
  { seat: "SEAT-AIF-REP-D15", areas: [area("D15", "Gharbia 2 (Mahalla)", "D1", "Delta (1)")] },
  { seat: "SEAT-AIF-REP-D16", areas: [area("D16", "Kafr El-Sheikh 1", "D1", "Delta (1)")] },
  { seat: "SEAT-AIF-REP-D21", areas: [area("D21", "Dakahlia 1", "D2", "Delta (2)")] },
  { seat: "SEAT-AIF-REP-D22", areas: [area("D22", "Dakahlia 2", "D2", "Delta (2)")] },
  { seat: "SEAT-AIF-REP-D23", areas: [area("D23", "Dakahlia 3", "D2", "Delta (2)")] },
  { seat: "SEAT-AIF-REP-D24", areas: [area("D24", "Sharkia 1", "D2", "Delta (2)")] },
  { seat: "SEAT-AIF-REP-D25", areas: [area("D25", "Sharkia 2", "D2", "Delta (2)")] },
  { seat: "SEAT-AIF-REP-D26", areas: [area("D26", "Port said - Domiat", "D2", "Delta (2)")] },
  { seat: "SEAT-AIF-REP-GZ1", areas: [area("GZ1", "Giza - Giza Centers", "GZ", "Giza")] },
  { seat: "SEAT-AIF-REP-GZ2", areas: [area("GZ2", "Dokki - Mohandseen - Bolak", "GZ", "Giza")] },
  { seat: "SEAT-AIF-REP-GZ3", areas: [area("GZ3", "Imbaba - Imbaba Centers", "GZ", "Giza")] },
  { seat: "SEAT-AIF-REP-GZ4", areas: [area("GZ4", "Haram - Faisal", "GZ", "Giza")] },
  { seat: "SEAT-AIF-REP-GZ5", areas: [area("GZ5", "Helwan-Maadi", "GZ", "Giza")] },
  { seat: "SEAT-AIF-REP-GZ6", areas: [area("GZ6", "Fayoum", "GZ", "Giza")] },
  // One rep, two areas: his one share is divided between them.
  { seat: "SEAT-AIF-REP-OT2", areas: [area("OT2", "Suez", "OT", "Others"), area("OT9", "Ismailia", "OT", "Others")] },
  { seat: "SEAT-AIF-REP-UE1", areas: [area("UE1", "Minia 1", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE2", areas: [area("UE2", "Minia 2", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE3", areas: [area("UE3", "Assuit 1", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE4", areas: [area("UE4", "Assuit 2", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE5", areas: [area("UE5", "Sohag1", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE6", areas: [area("UE6", "Sohag2", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE7", areas: [area("UE7", "Qena 1", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE8", areas: [area("UE8", "Qena 2", "UE", "Upper Egypt")] },
  { seat: "SEAT-AIF-REP-UE9", areas: [area("UE9", "Beni Suef", "GZ", "Giza")] },
];

export const EPDA_OWNER_EXCEPTIONS: readonly EpdaOwnerException[] = [
  {
    period: "2026-11",
    distributorCode: "EP-BK",
    decided: "owner, 2026-12-04 — 1,400 Saginko and 1,200 Royafloxacin, flat, equal per rep, counted in full",
    products: [
      { productCode: "SA001", productName: "Saginko", officialLine: "Anti Infective", units: 1400, extrasFrom: "first" },
      { productCode: "RO001", productName: "Royafloxacin", officialLine: "Anti Infective", units: 1200, extrasFrom: "last" },
    ],
    seats: ANTI_INFECTIVE_SEATS_2026_11,
  },
];

const fold = (value: unknown) => String(value ?? "").trim().toUpperCase();

/** The owner's exception for this distributor and month, or null. */
export function epdaOwnerExceptionFor(
  distributorCode: string | null | undefined,
  period: string | null | undefined,
): EpdaOwnerException | null {
  const key = String(period ?? "").trim().slice(0, 7);
  if (!key) return null;
  return EPDA_OWNER_EXCEPTIONS.find((entry) => entry.period === key && fold(entry.distributorCode) === fold(distributorCode)) ?? null;
}

/**
 * True for an EPDA share row — no customer code, and "EPDA share" for a name — which every row this file
 * adds is: rule 2 neither moves it nor lets it weigh, and no pharmacy stands behind it.
 */
export function isEpdaOwnerExceptionRow(row: { clientCode?: string | null; clientName?: string | null }): boolean {
  return fold(row.clientCode) === "" && String(row.clientName ?? "").trim() === EPDA_OWNER_EXCEPTION_CLIENT_NAME;
}

/** `units` in whole shares over `count` places; the remainder's extra ones start at the chosen end. */
function wholeShares(units: number, count: number, extrasFrom: "first" | "last"): number[] {
  const base = Math.floor(units / count);
  const extras = units - base * count;
  return Array.from({ length: count }, (_, index) => {
    const rank = extrasFrom === "first" ? index : count - 1 - index;
    return base + (rank < extras ? 1 : 0);
  });
}

/** One added row before it takes its batch's shape. */
export type EpdaOwnerExceptionLine = {
  areaCode: string;
  areaName: string;
  /** Always null: an EPDA share has no buyer behind it (see the header). */
  clientCode: null;
  clientName: typeof EPDA_OWNER_EXCEPTION_CLIENT_NAME;
  officialLine: string;
  productCode: string;
  productName: string;
  qty: number;
  regionCode: string;
  regionName: string;
  /** The seat the units are for — for the reader of a test. */
  seat: string;
};

/**
 * Every row the exception adds, one per area and product: each seat's whole share of each product,
 * and a two-area seat's share divided between its areas the same way, first area first. PURE.
 */
export function epdaOwnerExceptionLines(exception: EpdaOwnerException): EpdaOwnerExceptionLine[] {
  const lines: EpdaOwnerExceptionLine[] = [];
  for (const product of exception.products) {
    const seatShares = wholeShares(product.units, exception.seats.length, product.extrasFrom);
    exception.seats.forEach((seat, seatIndex) => {
      const areaShares = wholeShares(seatShares[seatIndex], seat.areas.length, "first");
      seat.areas.forEach((place, areaIndex) => {
        if (areaShares[areaIndex] === 0) return;
        lines.push({
          areaCode: place.code,
          areaName: place.name,
          clientCode: null,
          clientName: EPDA_OWNER_EXCEPTION_CLIENT_NAME,
          officialLine: product.officialLine,
          productCode: product.productCode,
          productName: product.productName,
          qty: areaShares[areaIndex],
          regionCode: place.regionCode,
          regionName: place.regionName,
          seat: seat.seat,
        });
      });
    });
  }
  return lines;
}

/** The last day of a "YYYY-MM" month, as "YYYY-MM-DD". */
function lastDayOf(period: string): string {
  const [year, month] = period.split("-").map(Number);
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${period}-${String(day).padStart(2, "0")}`;
}

/**
 * The batch's rows with the owner's exception added, or the SAME array when no exception reaches this
 * distributor and month. Each added row takes the shape of the batch's first row — whichever writer's row
 * type that is — with every field that row type carries set for the added line: no brick (the units are
 * the area's, not any pharmacy's), no customer code and "EPDA share" for a name, the month's last day,
 * zero bonus and discount, and the value at the product's price for the month. A batch with no rows gets nothing added: there is no
 * row to take the shape of, and an empty upload is refused before it is stored anyway.
 */
export function withEpdaOwnerException<R extends { distributorCode: string; productCode: string; qty: number; value: number; areaCode: string | null }>(
  rows: R[],
  distributorCode: string,
  period: string | null | undefined,
  priceFor: (productCode: string, period: string) => number | null,
): R[] {
  const exception = epdaOwnerExceptionFor(distributorCode, period);
  if (!exception || rows.length === 0) return rows;
  const template = rows[0] as Record<string, unknown>;
  const has = (key: string) => Object.prototype.hasOwnProperty.call(template, key);
  const day = lastDayOf(exception.period);
  const added = epdaOwnerExceptionLines(exception).map((line, index) => {
    const price = priceFor(line.productCode, exception.period);
    if (price === null || !Number.isFinite(price) || price <= 0) {
      throw new Error(`The owner's EPDA exception for ${exception.period} has no price for ${line.productCode}.`);
    }
    const patch: Record<string, unknown> = {
      areaCode: line.areaCode,
      distributorCode: template.distributorCode,
      officialLine: line.officialLine,
      productCode: line.productCode,
      productName: line.productName,
      qty: line.qty,
      value: Number((line.qty * price).toFixed(6)),
    };
    const optional: Record<string, unknown> = {
      areaName: line.areaName,
      blockCode: "",
      blockName: "",
      bonusQty: 0,
      brickId: "",
      brickName: "",
      clientAddress: null,
      clientCode: line.clientCode,
      clientName: line.clientName,
      discount: 0,
      // Monthly Import's rows carry the day here; the Normalizer's carry the month here and the day below.
      invoiceDate: typeof template.invoiceDate === "string" && /^\d{4}-\d{2}$/.test(template.invoiceDate) ? exception.period : day,
      invoiceDay: day,
      invoiceNumber: null,
      invoicePeriod: exception.period,
      isDirect: false,
      rawRow: { owner_exception: exception.decided },
      rawRowNumber: 0,
      regionCode: line.regionCode,
      regionName: line.regionName,
      rowNumber: rows.length + index + 1,
      validationIssues: [],
      validationState: "valid",
    };
    for (const [key, value] of Object.entries(optional)) if (has(key)) patch[key] = value;
    return { ...template, ...patch } as R;
  });
  return [...rows, ...added];
}
