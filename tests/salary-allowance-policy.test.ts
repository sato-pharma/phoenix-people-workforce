import assert from "node:assert/strict";

import {
  DEFAULT_EXTRA_COST_OF_LIVING,
  STANDARD_FUEL_ALLOWANCE,
  resolveStandardSalaryAllowances,
  standardExtraCostOfLiving,
} from "../src/lib/payroll/allowance-policy.ts";
import {
  calculateBaseSalary,
  calculateGrossSalary,
  calculateNetSalary,
  calculatePayrollParts,
  resolveFixedSalaryAmounts,
} from "../src/lib/payroll/policy.ts";
import { resolveEmployeeMasterExportSalary } from "../src/lib/employees/employee-master-export.ts";

export function runSalaryAllowancePolicyTests() {
  assert.equal(STANDARD_FUEL_ALLOWANCE, 500);
  assert.equal(DEFAULT_EXTRA_COST_OF_LIVING, 1500);

  assert.equal(standardExtraCostOfLiving({ jobTitle: "National Sales Manager" }), 5000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "NSM" }), 5000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "NSMs" }), 5000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "N.S.M." }), 5000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "District Sales Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "DSM" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "DSMs" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "Regional Sales Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "Regional Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "RSM" }), 3000);
  assert.equal(standardExtraCostOfLiving({ positionTitle: "Original Field Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ positionTitle: "Regional Field Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "Medical Representative" }), 2000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "MR" }), 2000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "MRs" }), 2000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "M.R." }), 2000);
  assert.equal(standardExtraCostOfLiving({ departmentName: "Marketing" }), 1500);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "Marketing Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "Product Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "Group Product Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ positionTitle: "Training Manager" }), 3000);
  assert.equal(standardExtraCostOfLiving({ jobTitle: "Accountant" }), 1500);

  const preAprilAllowances = resolveStandardSalaryAllowances({
    jobTitle: "Medical Representative",
    month: 3,
    year: 2026,
  });
  assert.equal(preAprilAllowances.fuelAllowance, 0);
  assert.equal(preAprilAllowances.extraCostOfLiving, 0);
  assert.equal(calculateNetSalary({ baseSalary: 14000, ...preAprilAllowances }), 14000);

  const mrAllowances = resolveStandardSalaryAllowances({
    jobTitle: "Medical Representative",
    month: 4,
    year: 2026,
  });
  assert.equal(mrAllowances.fuelAllowance, 500);
  assert.equal(mrAllowances.extraCostOfLiving, 2000);
  assert.equal(calculateNetSalary({ baseSalary: 14000, ...mrAllowances }), 16500);

  const a14Allowances = resolveStandardSalaryAllowances({
    employeeHrId: "A-14",
    jobTitle: "Medical Representative",
    month: 4,
    year: 2026,
  });
  assert.equal(a14Allowances.fuelAllowance, 0);
  assert.equal(a14Allowances.extraCostOfLiving, 0);
  assert.equal(calculateNetSalary({ baseSalary: 10000, ...a14Allowances }), 10000);

  // Owner, 2026-10-14: PD-0021 and PD-0026 get no extra cost of living
  // and no fuel allowance, in any spelling of the HR id and in any month.
  for (const [hrId, base] of [["PD-0021", 18500], ["PD-0026", 15500]] as const) {
    for (const spelling of [hrId, hrId.toLowerCase(), hrId.replace("-", ""), hrId.replace("-", " ")]) {
      const none = resolveStandardSalaryAllowances({
        employeeHrId: spelling,
        jobTitle: "Medical Representative",
        month: 10,
        year: 2026,
      });
      assert.equal(none.fuelAllowance, 0, `${spelling} gets no fuel allowance`);
      assert.equal(none.extraCostOfLiving, 0, `${spelling} gets no extra cost of living`);
      assert.equal(calculateNetSalary({ baseSalary: base, ...none }), base, `${spelling} is paid the base alone`);
    }
  }
  assert.equal(
    resolveStandardSalaryAllowances({ employeeHrId: "PD-0022", jobTitle: "Medical Representative", month: 10, year: 2026 }).extraCostOfLiving,
    2000,
    "a neighbouring hire keeps the standard allowances",
  );

  // A personal fuel allowance (owner, 2026-09-15): a Medical Representative paid the standard 500
  // plus a 1,500 car allowance inside Fuel Allowance. Before it, uploads normalized it to 500 and
  // payroll paid 500.
  const carAllowanceAllowances = resolveStandardSalaryAllowances({
    employeeHrId: "PD-0013",
    jobTitle: "Medical Representative",
    month: 9,
    year: 2026,
  });
  assert.equal(carAllowanceAllowances.fuelAllowance, 2000, "PD-0013's fuel is the standard 500 plus the 1,500 car allowance");
  assert.equal(carAllowanceAllowances.extraCostOfLiving, 2000, "the exception is fuel only; cost of living stays the title's standard");
  assert.equal(calculateNetSalary({ baseSalary: 16000, ...carAllowanceAllowances }), 20000);
  for (const spelling of ["pd-0013", " PD0013 ", "PD 0013"]) {
    assert.equal(
      resolveStandardSalaryAllowances({ employeeHrId: spelling, jobTitle: "Medical Representative" }).fuelAllowance,
      2000,
      `the exception matches the HR id written "${spelling}"`,
    );
  }
  assert.equal(
    resolveStandardSalaryAllowances({ employeeHrId: "T-001", jobTitle: "Medical Representative", month: 9, year: 2026 }).fuelAllowance,
    STANDARD_FUEL_ALLOWANCE,
    "an employee without an approved exception keeps the standard fuel allowance",
  );
  assert.equal(
    resolveStandardSalaryAllowances({ employeeHrId: "PD-0013", jobTitle: "Medical Representative", month: 3, year: 2026 }).fuelAllowance,
    0,
    "before the allowance policy took effect there is no fuel allowance at all, exception or not",
  );

  assert.equal(calculateGrossSalary({ baseSalary: 14000, socialInsurance: 1200, taxes: 800 }), 16000);
  assert.deepEqual(
    resolveFixedSalaryAmounts({
      baseSalary: 14000,
      basicSalary: 1,
      extraCostOfLiving: 2000,
      fuelAllowance: 500,
      grossSalary: 999,
      netSalary: 999,
      socialInsurance: 1200,
      taxes: 800,
    }),
    {
      baseSalary: 14000,
      basicSalary: 9800,
      grossSalary: 16000,
      netSalary: 16500,
    },
  );

  assert.deepEqual(
    resolveEmployeeMasterExportSalary({
      baseSalary: 14000,
      basicSalary: 1,
      extraCostOfLiving: 2000,
      fuelAllowance: 500,
      grossSalary: 999,
      netSalary: 999,
      socialInsurance: 1200,
      taxes: 800,
    }),
    {
      baseSalary: 14000,
      basicSalary: 9800,
      grossSalary: 16000,
      netSalary: 16500,
    },
  );

  const mrParts = calculatePayrollParts({
    baseSalary: 14000,
    ...mrAllowances,
    paymentMode: "two_parts",
  });
  assert.equal(mrParts.basicSalary, 9800);
  assert.equal(mrParts.firstPart, 9800);
  assert.equal(mrParts.secondPart, 6700);
  assert.equal(mrParts.totalPayable, 16500);

  const shortFinalPayroll = calculatePayrollParts({
    baseSalary: 15000,
    deductions: 12500,
    paymentMode: "two_parts",
  });
  assert.equal(shortFinalPayroll.firstPart, 2500);
  assert.equal(shortFinalPayroll.secondPart, 0);
  assert.equal(shortFinalPayroll.totalPayable, 2500);

  const onePartWithExpensesAndIncentive = calculatePayrollParts({
    additions: 1200,
    baseSalary: 15000,
    paymentMode: "one_part",
    secondPartAdditions: 1200,
  });
  assert.equal(onePartWithExpensesAndIncentive.firstPart, 15000);
  assert.equal(onePartWithExpensesAndIncentive.secondPart, 1200);
  assert.equal(onePartWithExpensesAndIncentive.totalPayable, 16200);

  const shortFinalPayrollWithExpenses = calculatePayrollParts({
    additions: 100,
    baseSalary: 15000,
    deductions: 12500,
    paymentMode: "two_parts",
    secondPartAdditions: 100,
  });
  assert.equal(shortFinalPayrollWithExpenses.firstPart, 2500);
  assert.equal(shortFinalPayrollWithExpenses.secondPart, 100);
  assert.equal(shortFinalPayrollWithExpenses.totalPayable, 2600);

  // Five mistakes in the salary policy that no payroll test noticed when each was made on purpose
  // (26 Dec 2026: 26 deliberate breaks, these five passed 18 payroll and incentive test files).
  // The first two are how the payroll upload sheet hands in expenses: `previousExpenses` with no
  // `secondPartAdditions` (app/api/payroll/template/route.ts).
  const twoPartsWithPreviousExpenses = calculatePayrollParts({
    baseSalary: 15000,
    paymentMode: "two_parts",
    previousExpenses: 1200,
  });
  assert.equal(twoPartsWithPreviousExpenses.totalPayable, 16200, "last month's expenses are paid on top of the salary");
  assert.equal(twoPartsWithPreviousExpenses.previousExpenses, 1200);
  assert.equal(twoPartsWithPreviousExpenses.firstPart, 10500, "the first part stays the basic salary");
  assert.equal(twoPartsWithPreviousExpenses.secondPart, 5700, "and the expenses arrive with the second part");

  const onePartWithPreviousExpenses = calculatePayrollParts({
    baseSalary: 15000,
    paymentMode: "one_part",
    previousExpenses: 1200,
  });
  assert.equal(onePartWithPreviousExpenses.totalPayable, 16200);
  assert.equal(onePartWithPreviousExpenses.firstPart, 15000, "a one-part salary is paid whole in the first part");
  assert.equal(onePartWithPreviousExpenses.secondPart, 1200, "and only the expenses wait for the second part");

  for (const paymentMode of ["one_part", "two_parts"]) {
    const deductionsReachTheExpenses = calculatePayrollParts({
      additions: 3000,
      baseSalary: 1000,
      deductions: 2500,
      paymentMode,
      secondPartAdditions: 3000,
    });
    assert.equal(deductionsReachTheExpenses.totalPayable, 1500);
    assert.equal(deductionsReachTheExpenses.firstPart, 0, `${paymentMode}: the first part is never below zero`);
    assert.equal(
      deductionsReachTheExpenses.secondPart,
      1500,
      `${paymentMode}: the second part never pays more than the whole month is worth`,
    );
  }

  assert.equal(
    calculateBaseSalary({ grossSalary: 16000, socialInsurance: 1200, taxes: 800 }),
    14000,
    "a base worked out from the gross takes off the tax as well as the insurance",
  );
  assert.equal(
    calculateGrossSalary({ baseSalary: 14000, employmentIncomeTax: 800, socialInsurance: 1200, taxes: 300 }),
    16000,
    "the employment income tax is the tax that counts when both are given",
  );

  const deductionsAboveTheMonth = calculatePayrollParts({ baseSalary: 1000, deductions: 1500, paymentMode: "two_parts" });
  assert.equal(deductionsAboveTheMonth.totalPayable, 0, "a month never pays below zero");
  assert.equal(deductionsAboveTheMonth.firstPart, 0);
  assert.equal(deductionsAboveTheMonth.secondPart, 0);
  assert.equal(calculatePayrollParts({ baseSalary: 12345.6 }).basicSalary, 8641.92, "money is kept to the piastre");
}
