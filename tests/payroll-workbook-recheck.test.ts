import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type ExcelJS from "exceljs";

import { createFallbackWorkbook } from "../app/api/payroll/template/route.ts";
import { BASIC_SALARY_RATE } from "../src/lib/payroll/policy.ts";
import { resolveReadyLifecycleSettlement } from "../src/lib/payroll/ready-proration.ts";
import { stripComments } from "./support/comment-strip.ts";

// Excel recalculates a payroll sheet when it is opened, so a formula that does not reproduce the
// figure beside it shows a salary Phoenix never saved.
//
// THE HOLE (26 Dec 2026). The Ready payroll of a SAVED month wrote the live sheet's formulas. Those
// know the proration of a hire or leaving date and nothing else, while a saved row also carries
// deductions HR typed and a base the run had already prorated. Opened in Excel, 85 cells of November
// 2026 showed another amount than the one saved, the company total among them.
//
// So a saved row holds figures, a live row keeps its formulas, and each live formula is recalculated
// here. `scripts/check-payroll-workbook.py` does the same to a real file with an outside engine.

type Sheet = ExcelJS.Worksheet;
type Value = number | string | Date | boolean | null;

/** Just enough of Excel to recalculate the functions the payroll sheet uses; any other name throws. */
const answers = new WeakMap<Sheet, Map<string, Value>>();
function recalculate(sheet: Sheet, address: string): Value {
  const known = answers.get(sheet) ?? new Map<string, Value>();
  answers.set(sheet, known);
  if (!known.has(address)) known.set(address, work(sheet, address));
  return known.get(address)!;
}

function work(sheet: Sheet, address: string): Value {
  const cell = sheet.getCell(address).value as { formula?: string } | Value;
  if (!cell || typeof cell !== "object" || cell instanceof Date || !cell.formula) return (cell as Value) ?? null;
  const text = cell.formula;
  const tokens = text.match(/"[^"]*"|[A-Z]+\d+(?::[A-Z]+\d+)?|[A-Z]+(?=\()|\d+(?:\.\d+)?|[-+*/(),=]/g) ?? [];
  assert.equal(tokens.join("").replace(/\s/g, ""), text.replace(/\s/g, ""), `${address}: every part of the formula is understood`);
  let at = 0;
  const number = (value: Value | Value[]) => Number(value instanceof Date ? value.getTime() : (value ?? 0));
  const compare = (): Value => {
    const left = sum();
    if (tokens[at] !== "=") return left;
    at += 1;
    return left === sum();
  };
  const sum = (): Value => {
    let value = product();
    while (tokens[at] === "+" || tokens[at] === "-") value = tokens[at++] === "+" ? number(value) + number(product()) : number(value) - number(product());
    return value;
  };
  const product = (): Value => {
    let value = one();
    while (tokens[at] === "*" || tokens[at] === "/") value = tokens[at++] === "*" ? number(value) * number(one()) : number(value) / number(one());
    return value;
  };
  const one = (): Value => {
    const token = tokens[at++];
    if (token === "(") {
      const value = compare();
      at += 1;
      return value;
    }
    if (token === "-") return -number(one());
    if (token.startsWith('"')) return token.slice(1, -1);
    if (/^\d/.test(token)) return Number(token);
    if (/^[A-Z]+\d+$/.test(token)) return recalculate(sheet, token);
    at += 1;
    const values: Value[] = [];
    while (tokens[at] !== ")") {
      const range = /^([A-Z]+)(\d+):[A-Z]+(\d+)$/.exec(tokens[at]);
      if (range) {
        at += 1;
        for (let row = Number(range[2]); row <= Number(range[3]); row += 1) values.push(recalculate(sheet, `${range[1]}${row}`));
      } else values.push(compare());
      if (tokens[at] === ",") at += 1;
    }
    at += 1;
    const [first, second, third] = values;
    switch (token) {
      case "AND": return values.every(Boolean);
      case "DAY": return first instanceof Date ? first.getUTCDate() : Number.NaN;
      case "IF": return first ? second : third;
      case "ISNUMBER": return typeof first === "number" || first instanceof Date;
      case "MAX": return Math.max(...values.map(number));
      case "MIN": return Math.min(...values.map(number));
      case "MONTH": return first instanceof Date ? first.getUTCMonth() + 1 : Number.NaN;
      case "ROUND": return (Math.sign(number(first)) * Math.round(Math.abs(number(first)) * 10 ** number(second) + 1e-7)) / 10 ** number(second);
      case "SUM": return values.reduce<number>((total, value) => total + (typeof value === "number" ? value : 0), 0);
      case "YEAR": return first instanceof Date ? first.getUTCFullYear() : Number.NaN;
      default: throw new Error(`${address}: ${token} is not a function this check knows`);
    }
  };
  return compare();
}

type Person = { code: string; expenses?: number; hireDate?: string; lastWorkingDate?: string; medical?: number; mode?: "One Part" | "Two Parts"; typedDeduction?: number };
type Row = NonNullable<Parameters<typeof createFallbackWorkbook>[0]>[number];
const [MONTH, YEAR] = [11, 2026];
const cents = (value: number) => Math.round(value * 100) / 100;

/** A row as the Ready sheet works it out: the settlement is the route's own function. */
function row(person: Person, savedFigures?: true): Row {
  const base = 10_000;
  const settlement = resolveReadyLifecycleSettlement({
    baseSalary: base,
    extraCostOfLiving: 500,
    fuelAllowance: 300,
    hireDate: person.hireDate ?? "2020-01-01",
    isResignation: Boolean(person.lastWorkingDate),
    lastWorkingDate: person.lastWorkingDate ?? null,
    month: MONTH,
    year: YEAR,
  });
  const { extraCostOfLiving, fuelAllowance } = settlement;
  const expenses = person.expenses ?? 0;
  const medicalInsurance = person.medical ?? 0;
  const otherDeductions = cents(settlement.prorationDeduction + (person.typedDeduction ?? 0));
  const totalDeductions = cents(medicalInsurance + otherDeductions);
  const netSalary = cents(base + extraCostOfLiving + fuelAllowance);
  const monthSalary = cents(netSalary + expenses - totalDeductions);
  const mode = person.mode ?? "Two Parts";
  const held = Math.min(Math.max(0, monthSalary), expenses);
  const firstPart = mode === "One Part" ? cents(monthSalary - held) : cents(Math.min(monthSalary - held, base * BASIC_SALARY_RATE, Math.max(0, base - otherDeductions)));
  return {
    arabicName: null, area: "Test area", bankAccount: "", bankName: "", baseSalary: base, bonus: 0, comment: "", crm: 0,
    effectiveEndDay: settlement.effectiveEndDay, employeeCode: person.code, employmentIncomeTax: 120, expenses, extraCostOfLiving,
    fingerPrint: 0, firstPart, fuelAllowance, fullName: `Test ${person.code}`, governmentalDeductions: 420, grossSalary: base + 420,
    hireDate: person.hireDate ?? "2020-01-01", incentive: 0, jobTitle: null, lastWorkingDate: savedFigures ? null : (person.lastWorkingDate ?? null),
    line: null, loans: 0, medicalInsurance, month: MONTH, monthSalary, netSalary, otherAdditions: 0, otherDeductions, overtime: 0,
    paymentMode: mode, savedFigures, secondPart: cents(monthSalary - firstPart), socialInsurance: 300,
    totalAdditions: cents(expenses + extraCostOfLiving + fuelAllowance), totalDeductions, unpaidVacations: 0,
    workingDays: settlement.workingDays, year: YEAR,
  };
}

const PEOPLE: Person[] = [
  { code: "T-1", expenses: 1_250.5, medical: 175.25 },
  { code: "T-2", expenses: 900, mode: "One Part" },
  { code: "T-3", hireDate: "2026-11-16" },
  { code: "T-4", lastWorkingDate: "2026-11-10" },
  { code: "T-5", lastWorkingDate: "2026-11-27" },
];

function formulas(sheet: Sheet, rows: "people" | "totals"): Array<{ address: string; result: number }> {
  const found: Array<{ address: string; result: number }> = [];
  sheet.eachRow((line) => {
    const isPerson = /^T-\d$/.test(String(line.getCell(4).value ?? ""));
    line.eachCell((cell) => {
      const value = cell.value as { formula?: string; result?: number } | null;
      if (value && typeof value === "object" && value.formula && isPerson === (rows === "people")) found.push({ address: cell.address, result: Number(value.result ?? 0) });
    });
  });
  return found;
}

export async function runPayrollWorkbookRecheckTests() {
  // -- a live month: every formula reproduces the figure written beside it ------------------------
  const live = (await createFallbackWorkbook(PEOPLE.map((person) => row(person)), MONTH, YEAR, { formulas: true })).worksheets[0];
  const liveFormulas = formulas(live, "people");
  assert.equal(liveFormulas.length, PEOPLE.length * 9, "nine formulas a person: gross, net, additions, both deduction totals, other deductions, month, both parts");
  for (const { address, result } of [...liveFormulas, ...formulas(live, "totals")]) {
    assert.ok(Math.abs(Number(recalculate(live, address)) - result) <= 0.011, `${address}: Excel recalculates it to the figure Phoenix wrote (${String(recalculate(live, address))} against ${result})`);
  }

  // -- a saved month: figures, never formulas ------------------------------------------------------
  const savedRows = [row({ code: "T-1", typedDeduction: 4_316.67 }, true), row({ code: "T-3", hireDate: "2026-11-16", typedDeduction: 250 }, true)];
  const saved = (await createFallbackWorkbook(savedRows, MONTH, YEAR, { formulas: true })).worksheets[0];
  assert.deepEqual(formulas(saved, "people"), [], "HEADLINE: a saved month's rows hold the figures that were paid, so opening the file cannot change them");
  const totals = formulas(saved, "totals");
  assert.ok(totals.length > 0, "the totals row still adds itself up");
  for (const { address, result } of totals) {
    assert.ok(Math.abs(Number(recalculate(saved, address)) - result) <= 0.011, `${address}: the total of the saved figures`);
  }

  // The check is worth something only if it can see the fault it was written for.
  const asBefore = (await createFallbackWorkbook(savedRows.map((entry) => ({ ...entry, savedFigures: undefined })), MONTH, YEAR, { formulas: true })).worksheets[0];
  assert.ok(
    formulas(asBefore, "people").some(({ address, result }) => Math.abs(Number(recalculate(asBefore, address)) - result) > 1),
    "with formulas, a deduction HR typed is lost on recalculation",
  );

  // The route marks what it reads back from a saved batch, and only that.
  const route = stripComments(readFileSync("app/api/payroll/template/route.ts", "utf8"));
  const fromBatch = route.slice(route.indexOf("exportData.records.map("), route.indexOf("const [payrollEmployees, previousExpensesByEmployee"));
  assert.match(fromBatch, /savedFigures: true,/, "a row of a saved batch is marked");
  assert.equal((route.match(/savedFigures: true/g) ?? []).length, 1, "and a live row is not");
}
