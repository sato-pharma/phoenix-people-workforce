import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  applyDirectorySearch,
  directoryHidesDistributor,
  directoryOptionsForRole,
  directoryRowsForRole,
  mapDirectoryRowsToNames,
  rollUpCustomerSales,
  type CustomerDirectoryRow,
  type CustomerSalesLine,
} from "../src/lib/sales/customer-directory.ts";
import { currencyParts, formatCurrency } from "../src/lib/sales/format.ts";
import { stripComments } from "./support/comment-strip.ts";

/** The two Customer Directory screens. Read inside the check, so a break test sees the broken file. */
const DIRECTORY_SCREENS = [
  "src/components/sales/customer-directory-workspace.tsx",
  "app/(admin)/sales/customer-directory/[distributor]/[clientCode]/page.tsx",
];

/**
 * A figure never splits across two lines. Measured on 24 Dec 2026: at 375, 768 and 1024px all of the
 * hundred largest amounts read "EGP 12,3" over "45,678", and a customer's total units ran down four
 * lines. Only a browser proves a column is wide enough; this refuses the cell that lets digits split.
 */
function figuresNeverSplit() {
  for (const value of [12345678, 1234.6, 0, -168]) {
    const { digits, unit } = currencyParts(value);
    assert.match(digits, /^[\d,]+$/, `the digits of ${value} come back whole and alone`);
    assert.equal(`${unit} ${digits}`, formatCurrency(value).replace(/\s/g, " "), "the halves are the same amount");
  }
  assert.equal(currencyParts(12345678).digits, "12,345,678");

  const amount = stripComments(readFileSync("src/components/sales/whole-currency.tsx", "utf8"));
  assert.match(amount, /<span className="whitespace-nowrap">\{digits\}<\/span>/, "the digits are held on one line");

  for (const file of DIRECTORY_SCREENS) {
    const source = stripComments(readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
    const classOf = (expression: string) =>
      expression.startsWith('"') ? expression : (source.match(new RegExp(`const ${expression.slice(1, -1)} = "([^"]*)"`))?.[1] ?? "");
    const cells = [...source.matchAll(/<td className=("[^"]*"|\{\w+\})>([^\n]*)<\/td>/g)];
    const units = cells.filter((cell) => cell[2].startsWith("{formatNumber("));
    const amounts = cells.filter((cell) => cell[2].startsWith("<WholeCurrency "));
    assert.ok(units.length >= 1 && units.length === amounts.length, `${file}: every units cell sits beside its amount`);
    for (const cell of units) assert.match(classOf(cell[1]), /(?:^|[\s"])whitespace-nowrap(?:[\s"]|$)/, `${file}: units stay on one line`);
    for (const cell of [...units, ...amounts]) assert.doesNotMatch(classOf(cell[1]), /\bbreak-(?:words|all)\b/, `${file}: a figure may not break`);
    assert.doesNotMatch(source, /<td[^>]*>\{formatCurrency\(/, `${file}: an amount in a cell goes through WholeCurrency`);
  }
}

export function runCustomerDirectoryTests() {
  figuresNeverSplit();

  // El Qema leaves the directory for everyone but Super Admin (owner, 2026-11-01): its rows and its
  // filter option go, and its detail page answers as if the customer did not exist.
  for (const code of ["QM", "qm", " QM "]) {
    assert.equal(directoryHidesDistributor(code, "SFE Manager"), true, `SFE Manager must not reach "${code}"`);
    assert.equal(directoryHidesDistributor(code, "Super Admin"), false, `Super Admin keeps "${code}"`);
  }
  assert.equal(directoryHidesDistributor("IS", "SFE Manager"), false, "only El Qema is hidden");

  const qemaRows = [{ distributorCode: "QM" }, { distributorCode: "IS" }] as Parameters<typeof directoryRowsForRole>[0];
  assert.deepEqual(directoryRowsForRole(qemaRows, "SFE Manager").map((row) => row.distributorCode), ["IS"]);
  assert.deepEqual(directoryRowsForRole(qemaRows, "Super Admin").map((row) => row.distributorCode), ["QM", "IS"]);

  const qemaOptions = {
    areas: [],
    bricks: [],
    distributors: [{ code: "QM", label: "El Qema (QM)" }, { code: "IS", label: "Ibn Sina (IS)" }],
    periods: [],
    regions: [],
  };
  assert.deepEqual(directoryOptionsForRole(qemaOptions, "SFE Manager").distributors.map((option) => option.code), ["IS"]);
  assert.deepEqual(directoryOptionsForRole(qemaOptions, "Super Admin").distributors.map((option) => option.code), ["QM", "IS"]);

  // The helpers above are only worth anything if the three doors out of this module call them.
  const directorySource = readFileSync("src/lib/sales/customer-directory.ts", "utf8");
  for (const [door, needle] of [
    ["the list, channel and export read", "directoryRowsForRole(mapDirectoryRowsToNames(rows, maps), role)"],
    ["the page's filter options", "options: directoryOptionsForRole(options, role)"],
    ["the customer detail", "if (directoryHidesDistributor(input.distributorCode, role)) return null;"],
  ] as const) {
    assert.ok(directorySource.includes(needle), `${door} must drop El Qema for a viewer who may not see it`);
  }

  // mapDirectoryRowsToNames: codes → names, fallback to code when missing.
  const maps = {
    areaName: new Map([["A1", "Heliopolis"]]),
    brickName: new Map([["B-1", "Brick One"]]),
    distributorName: new Map([["IS-S", "Ibn Sina-Sato"]]),
    regionName: new Map([["CA", "Cairo"]]),
  };
  const mapped = mapDirectoryRowsToNames(
    [
      {
        area_code: "A1",
        brick_id: "B-1",
        client_address: "1 Main St",
        client_code: "C100",
        client_name: "Pharmacy A",
        distributor_code: "IS-S",
        region_code: "CA",
        total_units: 12,
        total_value: 729,
      },
      {
        area_code: "A9",
        brick_id: "B-9",
        client_address: "",
        client_code: "C200",
        client_name: "Pharmacy B",
        distributor_code: "ZZ",
        region_code: "ZZ",
        total_units: 0,
        total_value: 0,
      },
    ],
    maps,
  );
  assert.equal(mapped[0]?.brickName, "Brick One");
  assert.equal(mapped[0]?.areaName, "Heliopolis");
  assert.equal(mapped[0]?.regionName, "Cairo");
  assert.equal(mapped[0]?.distributorName, "Ibn Sina-Sato");
  assert.equal(mapped[0]?.totalValue, 729);
  // Unknown codes fall back to the code itself.
  assert.equal(mapped[1]?.brickName, "B-9");
  assert.equal(mapped[1]?.distributorName, "ZZ");

  // applyDirectorySearch: case-insensitive match on name OR code; empty = all.
  const rows: CustomerDirectoryRow[] = mapped;
  assert.equal(applyDirectorySearch(rows, "").length, 2);
  assert.equal(applyDirectorySearch(rows, "pharmacy a")[0]?.clientCode, "C100");
  assert.equal(applyDirectorySearch(rows, "C200")[0]?.clientName, "Pharmacy B");
  assert.equal(applyDirectorySearch(rows, "nomatch").length, 0);

  // rollUpCustomerSales: per-product + grand totals (units AND value).
  const lines: CustomerSalesLine[] = [
    { brickId: "B-1", invoicePeriod: "2026-04", officialLine: "Anti infective", productCode: "RO001", productName: "Royafloxacin", qty: 10, value: 607.5 },
    { brickId: "B-1", invoicePeriod: "2026-04", officialLine: "Anti infective", productCode: "RO001", productName: "Royafloxacin", qty: 2, value: 121.5 },
    { brickId: "B-1", invoicePeriod: "2026-04", officialLine: "Pedia", productCode: "GU001", productName: "Guamusin", qty: 4, value: 243 },
  ];
  const rolled = rollUpCustomerSales(lines);
  assert.equal(rolled.totalUnits, 16);
  assert.equal(rolled.totalValue, 972);
  assert.equal(rolled.productTotals.length, 2);
  const roya = rolled.productTotals.find((product) => product.productCode === "RO001");
  assert.equal(roya?.totalUnits, 12);
  assert.equal(roya?.totalValue, 729);
}
