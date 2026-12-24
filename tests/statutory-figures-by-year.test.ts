import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { COMPANY_DETAILS_DEFAULT } from "../src/lib/hiring-pack/company-details.ts";
import { insuranceWageCeilingOn, insuranceWageFromBase } from "../src/lib/hiring-pack/insurance-wage.ts";
import { buildManualHiringPack } from "../src/lib/hiring-pack/manual-pack.ts";
import { buildContractValues } from "../src/lib/hiring-pack/render-contract.ts";
import { renderForm1Html } from "../src/lib/hiring-pack/render-form1.ts";
import { buildRenewalValues } from "../src/lib/hiring-pack/render-renewal.ts";
import { RENEWAL_ANNEX_V1 } from "../src/lib/hiring-pack/renewal-text.ts";
import { buildStatutorySummaryWorkbook } from "../src/lib/payroll/exports/statutory-summary.ts";
import { deriveSalaryFromNet, statutoryConfigForSalary } from "../src/lib/payroll/salary-autofill.ts";
import { computeIncomeTax, computeSocialInsurance } from "../src/lib/payroll/statutory/calculator.ts";
import { getStatutoryConfigForPeriod } from "../src/lib/payroll/statutory/config.ts";
import {
  STATUTORY_CONFIG_2026,
  STATUTORY_CONFIG_2027,
  STATUTORY_CONFIGS,
  builtInStatutoryConfigOn,
} from "../src/lib/payroll/statutory/defaults.ts";
import { withPostgrestStandIn } from "./support/postgrest-stand-in.ts";

/**
 * The social insurance limits and rates change every 1 January, and December's papers and payroll
 * must keep December's. Message 26/97962 of 29 November 2026: 11.5% and 19.25%, on 3,200 to 19,300.
 */

const MIGRATION = "supabase/migrations/20261224180500_statutory_figures_2027.sql";

/** Someone on a base of 30,000, far above either ceiling, whose contract starts on `start`. */
function paper(start: string, extra: Record<string, string> = {}) {
  return buildManualHiringPack(
    {
      "employee.baseSalary": "30000",
      "employee.hireDate": start,
      "employee.nameAr": "اسم تجريبي",
      "profile.contractStartDate": start,
      ...extra,
    },
    COMPANY_DETAILS_DEFAULT,
  );
}

export async function runStatutoryFiguresByYearTests() {
  // ── 1 · The figures change at midnight on 1 January, and not a day either side ──────────────
  assert.equal(builtInStatutoryConfigOn("2026-12-31"), STATUTORY_CONFIG_2026, "31 December is still 2026");
  assert.equal(builtInStatutoryConfigOn("2027-01-01"), STATUTORY_CONFIG_2027, "1 January is 2027");
  assert.equal(builtInStatutoryConfigOn("2024-05-01"), STATUTORY_CONFIG_2026, "a date before the first entry takes the first");
  assert.deepEqual(
    STATUTORY_CONFIGS.map((config) => config.effectiveFrom),
    [...STATUTORY_CONFIGS.map((config) => config.effectiveFrom)].sort(),
    "the entries are kept oldest first, which is how the lookup reads them",
  );

  const atCeiling = computeSocialInsurance(40_000, STATUTORY_CONFIG_2027);
  assert.deepEqual(atCeiling, { subjectWage: 19_300, employee: 2_219.5, employer: 3_715.25 }, "the 2027 ceiling and both shares");
  const atFloor = computeSocialInsurance(1_000, STATUTORY_CONFIG_2027);
  assert.deepEqual(atFloor, { subjectWage: 3_200, employee: 368, employer: 616 }, "the 2027 floor and both shares");
  assert.equal(
    computeIncomeTax(20_000, 1_000, STATUTORY_CONFIG_2027),
    computeIncomeTax(20_000, 1_000, STATUTORY_CONFIG_2026),
    "the income tax did not change",
  );

  // ── 2 · The migration carries the same figures as the code ──────────────────────────────────
  const sql = readFileSync(MIGRATION, "utf8");
  const inserted = /select\s+date '(\d{4}-\d{2}-\d{2})',[\s\S]*?taxable_rounding_step,\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),\s*([\d.]+),/.exec(sql);
  assert.ok(inserted, "the insert must be readable");
  assert.deepEqual(
    [inserted[1], ...inserted.slice(2).map(Number)],
    [
      STATUTORY_CONFIG_2027.effectiveFrom,
      STATUTORY_CONFIG_2027.siEmployeeRate,
      STATUTORY_CONFIG_2027.siEmployerRate,
      STATUTORY_CONFIG_2027.siMinMonthlyWage,
      STATUTORY_CONFIG_2027.siMaxMonthlyWage,
    ],
    "the table and the code must never disagree on a year",
  );

  // ── 3 · Payroll without the table falls back to the month's own year ────────────────────────
  await withPostgrestStandIn(
    { tables: {}, failReads: { payroll_statutory_config: { status: 503, body: { message: "down" } } } },
    async () => {
      const december = await getStatutoryConfigForPeriod({ month: 12, year: 2026 });
      const january = await getStatutoryConfigForPeriod({ month: 1, year: 2027 });
      assert.equal(december.siMaxMonthlyWage, 16_700, "a failed read in December keeps 2026");
      assert.equal(january.siMaxMonthlyWage, 19_300, "a failed read in January never brings 2026 back");
      assert.equal(january.siEmployeeRate, 0.115);
    },
  );

  // With the table there, each month reads the newest row on or before its first day.
  const row = (config: typeof STATUTORY_CONFIG_2026) => ({
    disabled_exemption_annual: config.disabledExemptionAnnual,
    effective_from: config.effectiveFrom,
    personal_exemption_annual: config.personalExemptionAnnual,
    si_employee_rate: config.siEmployeeRate,
    si_employer_rate: config.siEmployerRate,
    si_max_monthly_wage: config.siMaxMonthlyWage + 1,
    si_min_monthly_wage: config.siMinMonthlyWage,
    tax_brackets: config.taxBrackets.map((bracket) => ({ rate: bracket.rate, up_to: bracket.upTo })),
    taxable_rounding_step: config.taxableRoundingStep,
  });
  await withPostgrestStandIn(
    { tables: { payroll_statutory_config: [row(STATUTORY_CONFIG_2026), row(STATUTORY_CONFIG_2027)] } },
    async () => {
      const december = await getStatutoryConfigForPeriod({ month: 12, year: 2026 });
      const january = await getStatutoryConfigForPeriod({ month: 1, year: 2027 });
      assert.equal(december.siMaxMonthlyWage, 16_701, "December reads the table's 2026 row, not the newest one");
      assert.equal(january.siMaxMonthlyWage, 19_301, "January reads the table's 2027 row");
    },
  );

  // ── 4 · A paper prints the ceiling of the day it takes effect ───────────────────────────────
  assert.equal(insuranceWageCeilingOn("2026-12-31"), 16_700);
  assert.equal(insuranceWageCeilingOn("2027-01-01"), 19_300);
  assert.equal(buildContractValues(paper("2026-12-31")).INSURANCE_WAGE, "16,700", "a December contract, whenever it is printed");
  assert.equal(buildContractValues(paper("2027-01-01")).INSURANCE_WAGE, "19,300", "a January contract");
  assert.equal(paper("2026-12-31").employee.socialInsuranceWage, 16_700, "a paper typed by hand, December");
  assert.equal(paper("2027-01-01").employee.socialInsuranceWage, 19_300, "a paper typed by hand, January");

  // The annex: the contract began in 2026, and the term it adds begins on 1 January 2027.
  const renewed = paper("2026-01-01", { "profile.contractEndDate": "2026-12-31" });
  assert.equal(buildRenewalValues(renewed, RENEWAL_ANNEX_V1).INSURANCE_WAGE, "19,300", "a renewal takes the new term's ceiling");

  // Form 1 draws one digit in each printed box, so the two years differ by exactly those digits.
  const december = renderForm1Html(paper("2026-12-31"), 1);
  const january = renderForm1Html(paper("2027-01-01"), 1);
  assert.ok(wageDigits(december).includes("16700"), "Form 1 of a December joiner declares 16,700");
  assert.ok(!wageDigits(december).includes("19300"), "and never January's figure");
  assert.ok(wageDigits(january).includes("19300"), "Form 1 of a January joiner declares 19,300");

  const laterContract = renderForm1Html(paper("2027-01-01", { "employee.hireDate": "2026-12-20" }), 1);
  assert.ok(wageDigits(laterContract).includes("19300"), "the contract's own first day decides, not the hire date");

  // ── 5 · A salary typed in December for someone who starts in January ────────────────────────
  assert.equal(statutoryConfigForSalary("2027-01-03", "2026-12-24"), STATUTORY_CONFIG_2027, "the first day decides when it is ahead");
  assert.equal(statutoryConfigForSalary("2025-03-01", "2026-12-24"), STATUTORY_CONFIG_2026, "an employee already here is on today's figures");
  assert.equal(statutoryConfigForSalary("2025-03-01", "2027-01-05"), STATUTORY_CONFIG_2027, "and moves with them in January");
  assert.equal(statutoryConfigForSalary("", "2026-12-24"), STATUTORY_CONFIG_2026, "no date yet means today");

  // The two doors that write a new person's salary hand over that person's own first day. Neither
  // function is exported, so the wiring is read from the source.
  const doors = [
    ["src/components/employees/employee-management.tsx", /\}, statutoryConfigForSalary\(form\.hireDate\)\);/],
    ["src/components/employees/employee-management.tsx", /registeredInsuranceWage:\s*isExistingRecord && form\.socialInsuranceStatus === "yes" \? Number\(form\.socialInsuranceWage\) : null,/],
    ["src/components/employees/employee-management.tsx", /insuredByCompany: form\.socialInsuranceStatus !== "no",/],
    ["src/components/employees/employee-management.tsx", /key === "socialInsuranceWage" && derivedValues\[key\] === 0 \? "" : String\(derivedValues\[key\]\)/],
    ["app/api/payroll/[id]/statutory-summary/route.ts", /buildStatutorySummaryWorkbook\(\{ rows, totals, rates: config,/],
    ["src/lib/offers/joining-form-service.ts", /\}, statutoryConfigForSalary\(hireDate\)\);/],
  ] as const;
  for (const [file, wiring] of doors) {
    assert.match(readFileSync(file, "utf8"), wiring, `${file} lost its wiring to the dated figures`);
  }

  const typed = { jobTitle: "Medical Representative", netSalary: 30_000 };
  const before = deriveSalaryFromNet(typed, STATUTORY_CONFIG_2026);
  const after = deriveSalaryFromNet(typed, STATUTORY_CONFIG_2027);
  assert.ok(before && after);
  assert.equal(after.netSalary, before.netSalary, "take-home pay does not move");
  assert.equal(after.baseSalary, before.baseSalary, "nor the base");
  assert.equal(after.basicSalary, before.basicSalary, "nor the basic");
  assert.equal(after.taxes, before.taxes, "nor the tax");
  assert.equal(after.insuranceWage, 19_300);
  assert.equal(after.socialInsurance, 2_219.5);

  // A joiner's record and that person's own Form 1 name ONE insurance wage: base / 1.3.
  for (const net of [9_000, 19_500, 24_000, 30_000, 60_000]) {
    for (const [config, start] of [[STATUTORY_CONFIG_2026, "2026-12-01"], [STATUTORY_CONFIG_2027, "2027-01-03"]] as const) {
      const joiner = deriveSalaryFromNet({ jobTitle: "Medical Representative", netSalary: net }, config);
      assert.ok(joiner);
      assert.equal(joiner.insuranceWage, insuranceWageFromBase(joiner.baseSalary, start), `net ${net}: the form and Form 1 agree`);
    }
  }
  assert.equal(
    deriveSalaryFromNet({ jobTitle: "Medical Representative", netSalary: 19_500 }, STATUTORY_CONFIG_2027)?.insuranceWage,
    13_077,
    "base 17,000 is insured on 13,077, never on its gross",
  );

  // Somebody the company does not insure has no insurance wage and no share; the tax and base stand.
  const notOurs = deriveSalaryFromNet({ insuredByCompany: false, jobTitle: "Medical Representative", netSalary: 30_000, registeredInsuranceWage: 16_700 }, STATUTORY_CONFIG_2027);
  assert.ok(notOurs);
  assert.deepEqual([notOurs.insuranceWage, notOurs.socialInsurance, notOurs.employerSocialInsurance], [0, 0, 0]);
  assert.equal(notOurs.grossSalary, notOurs.baseSalary + notOurs.taxes);
  assert.equal(notOurs.taxes, after.taxes);

  // Someone registered keeps the insurance wage on record; the shares and the gross follow it.
  const kept = deriveSalaryFromNet(
    { jobTitle: "Medical Representative", netSalary: 30_000, registeredInsuranceWage: 13_462 },
    STATUTORY_CONFIG_2027,
  );
  assert.ok(kept);
  assert.equal(kept.insuranceWage, 13_462, "a registered wage is never moved by a change of net or title");
  assert.equal(kept.socialInsurance, 1_548.13, "11.5% of the wage on record");
  assert.ok(
    Math.abs(kept.grossSalary - kept.socialInsurance - kept.taxes - kept.baseSalary) < 0.005,
    "gross - insurance - tax still returns the base",
  );
  for (const blank of [null, 0, Number.NaN]) {
    const cleared = deriveSalaryFromNet(
      { jobTitle: "Medical Representative", netSalary: 30_000, registeredInsuranceWage: blank },
      STATUTORY_CONFIG_2027,
    );
    assert.equal(cleared?.insuranceWage, 19_300, "an empty box is worked out, never kept as zero");
  }

  // ── 6 · The file for the accountant names the rates of the batch's own month ────────────────
  const empty = {
    insuredPayroll: 0, employeeSi: 0, employerSi: 0, totalSi: 0,
    deductedEmployeeSi: 0, incomeTax: 0, withoutWage: 0, withVariance: 2,
  };
  const sheetOf = (rates: typeof STATUTORY_CONFIG_2026) => {
    const sheet = buildStatutorySummaryWorkbook({ rates, rows: [], totals: empty }).getWorksheet("Statutory Summary");
    assert.ok(sheet);
    const cells: string[] = [];
    sheet.eachRow((row) => row.eachCell((cell) => cells.push(String(cell.value))));
    return cells;
  };
  const sheet2026 = sheetOf(STATUTORY_CONFIG_2026);
  const sheet2027 = sheetOf(STATUTORY_CONFIG_2027);
  assert.ok(sheet2026.includes("Employee SI (11%)") && sheet2026.includes("Employer SI (18.75%)"), "2026 reads as it always did");
  assert.ok(sheet2027.includes("Employee SI (11.5%)") && sheet2027.includes("Employer SI (19.25%)"), "2027 names its own rates");
  assert.ok(sheet2027.some((text) => text.includes("not 11.5% of their own")), "and so does the note under the total");
}

/** Every digit cell of the form, in the order it is drawn. */
function wageDigits(html: string): string {
  return [...html.matchAll(/>(\d)<\//g)].map((match) => match[1]).join("");
}
