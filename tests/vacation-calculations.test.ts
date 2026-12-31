import assert from "node:assert/strict";

import {
  calculateFirstYearVacationEntitlement,
  calculateVacationDurationDays,
  calculateVacationPayment,
  emergencySentLate,
  getCompletedVacationPeriodEntitlementDays,
  getEmergencyVacationBalancePeriod,
  getVacationBalancePeriod,
  getVacationPolicyToday,
  lateTodayWithLaterDays,
  pricedAsLateEmergency,
  vacationUnpaidReasonLabel,
  validateVacationRequestPolicy,
} from "../src/lib/vacation/calculations.ts";

export function runVacationCalculationTests() {

  assert.equal(
    calculateVacationDurationDays({
      dayPart: "full_day",
      endDate: "2026-05-17",
      startDate: "2026-05-14",
    }),
    3,
    "Vacation duration should exclude Friday only and count Saturday as working from home",
  );

  assert.equal(
    calculateVacationDurationDays({
      dayPart: "am_only",
      endDate: "2026-05-14",
      startDate: "2026-05-14",
    }),
    0.5,
    "AM only vacation should count as half a day",
  );

  assert.equal(
    calculateVacationDurationDays({
      dayPart: "full_day",
      endDate: "2026-05-14",
      startDate: "2026-05-14",
      weeklyOffPolicy: { friday: "full_day", saturday: "working", thursday: "am_only" },
    }),
    0.5,
    "A title-specific AM weekly off should leave only PM as vacation duration",
  );

  assert.throws(
    () =>
      calculateVacationDurationDays({
        dayPart: "am_only",
        endDate: "2026-05-14",
        startDate: "2026-05-14",
        weeklyOffPolicy: { friday: "full_day", saturday: "working", thursday: "am_only" },
      }),
    /working time/,
    "Vacation should not be accepted for a day part already marked as weekly off",
  );

  assert.throws(
    () =>
      calculateVacationDurationDays({
        dayPart: "pm_only",
        endDate: "2026-05-17",
        startDate: "2026-05-14",
      }),
    /one date/,
    "Half-day vacations must be single-day requests",
  );

  assert.equal(
    calculateFirstYearVacationEntitlement("2026-04-01"),
    15,
    "First employment year annual vacation should be capped at 15 annual days",
  );

  assert.deepEqual(
    getVacationBalancePeriod({ hireDate: "2026-04-01", referenceDate: "2026-10-01" }),
    {
      entitlementDays: 7.5,
      periodEnd: "2027-04-01",
      periodStart: "2026-04-01",
    },
    "First-year annual balance should accrue monthly at 1.25 days per month",
  );

  assert.equal(
    calculateVacationPayment({
      approvedPaidDaysInPeriod: 0,
      durationDays: 1,
      hireDate: "2026-04-01",
      startDate: "2026-09-30",
    }).unpaidReason,
    "first_six_months",
    "Requests before six months should be unpaid",
  );

  const firstPaidWindow = calculateVacationPayment({
    approvedPaidDaysInPeriod: 2,
    durationDays: 2,
    hireDate: "2026-04-01",
    startDate: "2026-10-01",
  });
  assert.equal(firstPaidWindow.paymentStatus, "paid");
  assert.equal(firstPaidWindow.balanceBeforeDays, 5.5);
  assert.equal(firstPaidWindow.balanceAfterDays, 3.5);

  const partialWindow = calculateVacationPayment({
    approvedPaidDaysInPeriod: 6,
    durationDays: 3,
    hireDate: "2026-04-01",
    startDate: "2026-10-01",
  });
  assert.equal(partialWindow.paymentStatus, "partial");
  assert.equal(partialWindow.paidDurationDays, 1.5);
  assert.equal(partialWindow.unpaidDurationDays, 1.5);
  assert.equal(partialWindow.balanceAfterDays, 0);
  assert.equal(
    partialWindow.unpaidReason,
    "insufficient_balance",
    "Insufficient paid balance should split available paid days and remaining unpaid days",
  );

  const standardWindow = calculateVacationPayment({
    approvedPaidDaysInPeriod: 0,
    durationDays: 1,
    hireDate: "2026-04-01",
    startDate: "2027-05-01",
  });
  assert.equal(standardWindow.entitlementDays, 21);
  assert.equal(standardWindow.balanceAfterDays, 20);

  assert.deepEqual(
    getEmergencyVacationBalancePeriod("2026-05-19"),
    {
      entitlementDays: 6,
      periodEnd: "2027-01-01",
      periodStart: "2026-01-01",
    },
    "Emergency vacation should use a fixed 6-day calendar-year balance",
  );

  const emergencyWindow = calculateVacationPayment({
    approvedPaidDaysInPeriod: 2,
    durationDays: 1,
    hireDate: "2025-01-01",
    startDate: "2026-05-19",
    vacationType: "emergency",
  });
  assert.equal(emergencyWindow.entitlementDays, 21);
  assert.equal(emergencyWindow.balanceBeforeDays, 19);
  assert.equal(emergencyWindow.balanceAfterDays, 18);

  assert.equal(
    calculateVacationPayment({
      approvedPaidDaysInPeriod: 0,
      durationDays: 1,
      hireDate: "2026-01-01",
      startDate: "2026-05-19",
      vacationType: "emergency",
    }).unpaidReason,
    "first_six_months",
    "Emergency vacation should still be unpaid before completing six months",
  );

  const compensatoryWindow = calculateVacationPayment({
    approvedPaidDaysInPeriod: 99,
    durationDays: 1,
    hireDate: "2026-01-01",
    startDate: "2026-05-19",
    vacationType: "compensatory",
  });
  assert.equal(compensatoryWindow.paymentStatus, "paid");
  assert.equal(compensatoryWindow.entitlementDays, 0);
  assert.equal(compensatoryWindow.paidDurationDays, 1);
  assert.equal(compensatoryWindow.unpaidDurationDays, 0);
  assert.equal(compensatoryWindow.usedPaidDays, 0);
  assert.equal(compensatoryWindow.balanceAfterDays, 0);

  assert.throws(
    () =>
      validateVacationRequestPolicy({
        dayPart: "full_day",
        endDate: "2026-05-20",
        now: new Date("2026-05-19T07:30:00Z"),
        startDate: "2026-05-20",
        vacationType: "emergency",
      }),
    /current day only/i,
    "Emergency vacation must be locked to the request day",
  );

  assert.throws(
    () =>
      validateVacationRequestPolicy({
        dayPart: "am_only",
        endDate: "2026-05-19",
        now: new Date("2026-05-19T08:00:00Z"),
        startDate: "2026-05-19",
        vacationType: "emergency",
      }),
    /sent from 11:00 AM Cairo time is unpaid/i,
    "an AM-only emergency request sent at 11:00 Cairo time is late",
  );

  // THE HOUR (owner, 31 Dec 2026: "IF AFTER 11 AM UNPAID"; 10:00 until then). May is summer time, UTC+3.
  const late = (sentAt: string, dayPart: "am_only" | "full_day" | "pm_only" = "full_day", vacationType: "annual" | "emergency" = "emergency") =>
    emergencySentLate({ dayPart, sentAt: new Date(sentAt), startDate: "2026-05-19", vacationType });
  assert.equal(late("2026-05-19T07:59:59Z"), false, "10:59 is in time");
  assert.equal(late("2026-05-19T08:00:00Z"), true, "11:00 is late");
  assert.equal(late("2026-05-18T21:30:00Z"), false, "half past midnight, the same day, is the earliest hour and not the latest");
  assert.equal(late("2026-05-18T12:00:00Z"), false, "the day before, at any hour, is in time");
  assert.equal(late("2026-05-20T06:00:00Z"), true, "the day after is late, whatever its hour");
  assert.equal(late("2026-05-19T16:00:00Z", "pm_only"), false, "an afternoon off is asked for at any hour");
  assert.equal(late("2026-05-19T16:00:00Z", "full_day", "annual"), false, "annual leave has no hour");

  // TODAY AND LATER DAYS (owner, the same day: "Send today separately"): Annual leave has no hour, so tomorrow added to
  // a late day paid it. Refused from 11:00; a run that starts later, an afternoon and a day alone are not this.
  const together = (sentAt: string, over: Partial<Parameters<typeof lateTodayWithLaterDays>[0]> = {}) =>
    lateTodayWithLaterDays({ dayPart: "full_day", endDate: "2026-05-20", sentAt: new Date(sentAt), startDate: "2026-05-19", vacationType: "annual", ...over });
  assert.equal(together("2026-05-19T07:59:59Z"), false, "10:59: today and tomorrow in one request");
  assert.equal(together("2026-05-19T08:00:00Z"), true, "11:00: refused");
  assert.equal(together("2026-05-18T16:00:00Z"), false, "asked for the evening before");
  assert.equal(together("2026-05-19T08:00:00Z", { dayPart: "pm_only" }), false, "afternoons have no hour");
  assert.equal(together("2026-05-19T08:00:00Z", { endDate: "2026-05-19" }), false, "today alone is filed as emergency, and unpaid");
  assert.equal(together("2026-05-19T08:00:00Z", { vacationType: "sick" }), false, "nobody plans being ill");

  // ITS PRICE. Unpaid from the first day, with the balance untouched and the reason stored.
  const withBalance = calculateVacationPayment({ approvedPaidDaysInPeriod: 2, durationDays: 1, hireDate: "2025-01-01", startDate: "2026-05-19", vacationType: "emergency" });
  assert.equal(withBalance.paymentStatus, "paid", "control: the same day, sent in time, is paid");
  const latePrice = pricedAsLateEmergency(withBalance, 1);
  assert.deepEqual(
    [latePrice.paidDurationDays, latePrice.unpaidDurationDays, latePrice.paymentStatus, latePrice.unpaidReason, latePrice.balanceBeforeDays, latePrice.balanceAfterDays],
    [0, 1, "unpaid", "late_emergency", 19, 19],
  );
  assert.equal(vacationUnpaidReasonLabel("late_emergency"), "Unpaid - sent after 11:00 AM");
  const inFirstSixMonths = calculateVacationPayment({ approvedPaidDaysInPeriod: 0, durationDays: 1, hireDate: "2026-01-01", startDate: "2026-05-19", vacationType: "emergency" });
  assert.equal(pricedAsLateEmergency(inFirstSixMonths, 1).unpaidReason, "first_six_months", "someone with no paid leave yet is unpaid for that, not for the hour");

  validateVacationRequestPolicy({
    dayPart: "pm_only",
    endDate: "2026-05-19",
    now: new Date("2026-05-19T14:00:00Z"),
    startDate: "2026-05-19",
    vacationType: "emergency",
  });

  const annualClock = new Date("2026-05-19T06:00:00Z");
  const annualToday = getVacationPolicyToday(annualClock);

  // Annual vacation may now start TODAY. (A single-day same-day annual request is reclassified
  // to "emergency" by the backend, but the date policy itself must allow today.)
  validateVacationRequestPolicy({
    dayPart: "full_day",
    endDate: annualToday,
    now: annualClock,
    startDate: annualToday,
    vacationType: "annual",
  });

  // Annual vacation starting a future date remains allowed.
  validateVacationRequestPolicy({
    dayPart: "full_day",
    endDate: "2026-05-25",
    now: annualClock,
    startDate: "2026-05-24",
    vacationType: "annual",
  });

  // Annual vacation in the PAST is still rejected — we only opened today, not retroactive dates.
  assert.throws(
    () =>
      validateVacationRequestPolicy({
        dayPart: "full_day",
        endDate: "2026-05-18",
        now: annualClock,
        startDate: "2026-05-18",
        vacationType: "annual",
      }),
    /today or later/i,
    "Annual vacation must not start before today",
  );

  // Duration math is unchanged for a single-day annual-today request.
  assert.equal(
    calculateVacationDurationDays({
      dayPart: "full_day",
      endDate: annualToday,
      startDate: annualToday,
    }),
    1,
    "A single-day annual request starting today should still count as one vacation day",
  );

  // Regression: getCarriedDaysFromPreviousPeriods (service.ts) walks an employee's history one
  // period at a time, calling getVacationBalancePeriod with referenceDate === periodStart to
  // identify each past period. For the very first iteration that referenceDate always equals
  // hireDate itself, so the first-year branch's monthly-accrual math reads back 0 months elapsed
  // — the period the debt walk sees for year one always carries entitlementDays: 0, even though
  // a completed first year actually earned the full 15.
  const hireDate = "2025-07-21";
  const firstYearPeriodAsSeenByDebtWalk = getVacationBalancePeriod({ hireDate, referenceDate: hireDate });
  assert.deepEqual(
    firstYearPeriodAsSeenByDebtWalk,
    { entitlementDays: 0, periodEnd: "2026-07-21", periodStart: hireDate },
    "Documents the known quirk: querying a first-year period at its own start reads 0 accrued days",
  );

  // getCompletedVacationPeriodEntitlementDays is what the debt walk now asks for the entitlement
  // of an already-elapsed period, instead of trusting period.entitlementDays verbatim — so a
  // first-year period the debt walk visits reports the full 15, not the 0 that period carries.
  assert.equal(
    getCompletedVacationPeriodEntitlementDays({ hireDate, period: firstYearPeriodAsSeenByDebtWalk! }),
    15,
    "A completed first year earned the full 15 days, not the 0 its own periodStart-anchored lookup reports — " +
      "otherwise every paid day taken in year one is wrongly carried as debt against year two",
  );

  // A standard (non-first-year) completed period is unaffected — its entitlementDays already
  // reflects the full flat 21 regardless of referenceDate, so it passes through unchanged.
  assert.equal(
    getCompletedVacationPeriodEntitlementDays({
      hireDate,
      period: { entitlementDays: 21, periodStart: "2026-07-21" },
    }),
    21,
    "A completed standard year should pass its entitlementDays through unchanged",
  );

  // The A-7 calendar-year-reset exception must not be swept up by the periodStart === hireDate
  // check — even in the edge case where an employee happened to be hired on their calendar-year
  // reset date, their period's entitlementDays is already correct and must not be overridden.
  assert.equal(
    getCompletedVacationPeriodEntitlementDays({
      employeeHrId: "A-7",
      hireDate: "2025-01-01",
      period: { entitlementDays: 21, periodStart: "2025-01-01" },
    }),
    21,
    "Calendar-year-reset employees keep their period's own entitlementDays even when periodStart equals hireDate",
  );
}
