import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  addToDate,
  countDaysBetween,
  DESK_HOLIDAY_MONTHS_CAP,
  deskAddHolidayWindow,
  deskAddLimit,
  deskDateDifference,
  deskDifferenceLabel,
  expandHolidayDates,
  monthsInRange,
} from "../src/lib/desk-calendar/working-days.ts";
import { stripComments } from "./support/comment-strip.ts";

// The desk calendar's "Count days" and "Add days" tabs (owner, 9 Dec 2026, picked from "what can i
// add beside calendar and calc"). A day counter that is one out is worse than none — a leave
// request, a notice period or a deadline is planned from it — so every rule is pinned on real
// December 2026 dates: 1 December 2026 is a Tuesday, the 4th and 11th are Fridays.
//
//   1. Both ends, or the first day left out, said plainly and counted exactly.
//   2. A public holiday takes a WORKING day off; one that falls on the weekend takes nothing.
//   3. Working days step past weekends and holidays; months stop at a short month's end.
//   4. A month whose holidays could not be read is SAID, never silently counted as working.

const SOURCE_ROOT = new URL("../src/", import.meta.url);

function source(path: string): string {
  return stripComments(readFileSync(fileURLToPath(new URL(path, SOURCE_ROOT)), "utf8"));
}

export function runDeskWorkingDaysTests() {
  // ── 1. Counting days ────────────────────────────────────────────────────────────────────────
  const tenDays = countDaysBetween({ from: "2026-12-01", inclusive: true, to: "2026-12-10", weekend: "friday" });
  assert.deepEqual(tenDays, { calendarDays: 10, holidays: [], reversed: false, weekendDays: 1, workingDays: 9 },
    "1–10 December, both ends: ten days, one Friday, nine working days");
  assert.equal(countDaysBetween({ from: "2026-12-01", inclusive: true, to: "2026-12-10", weekend: "friday-saturday" })?.workingDays, 8,
    "with Saturday off too, the 5th goes as well");
  assert.equal(countDaysBetween({ from: "2026-12-01", inclusive: false, to: "2026-12-10", weekend: "friday" })?.calendarDays, 9,
    "without the first day, 1 to 10 December is nine days — the way 'how long until' is counted");
  assert.equal(countDaysBetween({ from: "2026-12-09", inclusive: true, to: "2026-12-09", weekend: "friday" })?.calendarDays, 1, "one day, counted once");
  assert.equal(countDaysBetween({ from: "2026-12-09", inclusive: false, to: "2026-12-09", weekend: "friday" })?.calendarDays, 0);
  const backwards = countDaysBetween({ from: "2026-12-10", inclusive: true, to: "2026-12-01", weekend: "friday" });
  assert.equal(backwards?.reversed, true, "the second date before the first is SAID");
  assert.equal(backwards?.workingDays, 9, "and the count is the same, read the other way");
  assert.equal(countDaysBetween({ from: "2027-02-29", inclusive: true, to: "2027-03-01", weekend: "friday" }), null, "a date that does not exist gives no number");
  assert.equal(countDaysBetween({ from: "2010-01-01", inclusive: true, to: "2026-01-01", weekend: "friday" }), null, "past ten years it refuses rather than loop");

  // ── 2. Public holidays ──────────────────────────────────────────────────────────────────────
  const onTuesday = new Map([["2026-12-08", "Test Holiday"]]);
  const withHoliday = countDaysBetween({ from: "2026-12-01", holidayDates: onTuesday, inclusive: true, to: "2026-12-10", weekend: "friday" });
  assert.deepEqual(withHoliday?.holidays, [{ iso: "2026-12-08", name: "Test Holiday" }]);
  assert.equal(withHoliday?.workingDays, 8, "a holiday on a working day takes it off");
  const onFriday = new Map([["2026-12-04", "Friday Holiday"]]);
  const fridayHoliday = countDaysBetween({ from: "2026-12-01", holidayDates: onFriday, inclusive: true, to: "2026-12-10", weekend: "friday" });
  assert.equal(fridayHoliday?.workingDays, 9, "a holiday on a Friday was already a day off — it is never taken off twice");
  assert.deepEqual(fridayHoliday?.holidays, []);

  const expanded = expandHolidayDates([
    { endDate: "2026-04-14", name: "Spring Festival", startDate: "2026-04-12" },
    { durationDays: 2, name: "Two Days", startDate: "2026-06-01" },
    { endDate: "2026-04-12", name: "Spring Festival", startDate: "2026-04-12" },
    { name: "Second Name", startDate: "2026-04-13" },
    { endDate: "2026-07-01", name: "Broken Row", startDate: "2026-07-05" },
    { name: "Not A Date", startDate: "July" },
  ]);
  assert.deepEqual([...expanded.keys()].sort(), ["2026-04-12", "2026-04-13", "2026-04-14", "2026-06-01", "2026-06-02", "2026-07-05"],
    "a span runs start to end, a duration runs that many days, a broken row is its first day, an unreadable one is dropped");
  assert.equal(expanded.get("2026-04-12"), "Spring Festival", "the same holiday arriving from two months is one day");
  assert.equal(expanded.get("2026-04-13"), "Spring Festival / Second Name", "two holidays on one day are named together");

  assert.deepEqual(monthsInRange("2026-11-15", "2027-02-01"), [
    { month: 11, year: 2026 },
    { month: 12, year: 2026 },
    { month: 1, year: 2027 },
    { month: 2, year: 2027 },
  ], "every month the span touches is asked for, across the year");
  assert.deepEqual(monthsInRange("2027-02-01", "2026-11-15"), monthsInRange("2026-11-15", "2027-02-01"));
  assert.equal(DESK_HOLIDAY_MONTHS_CAP, 36);

  // ── 3. Adding to a date ─────────────────────────────────────────────────────────────────────
  // Thursday 10 December 2026, five working days on, Friday off: Sat, Sun, Mon, Tue, Wed.
  assert.equal(addToDate({ amount: 5, direction: "add", start: "2026-12-10", unit: "workingDays", weekend: "friday" })?.iso, "2026-12-16");
  assert.equal(addToDate({ amount: 5, direction: "add", start: "2026-12-10", unit: "workingDays", weekend: "friday-saturday" })?.iso, "2026-12-17");
  assert.equal(addToDate({ amount: 5, direction: "add", holidayDates: new Map([["2026-12-14", "Monday Off"]]), start: "2026-12-10", unit: "workingDays", weekend: "friday" })?.iso,
    "2026-12-17", "a holiday on the way is stepped past, so the answer moves a day");
  assert.equal(addToDate({ amount: 1, direction: "subtract", start: "2026-12-12", unit: "workingDays", weekend: "friday" })?.iso, "2026-12-10",
    "one working day back from Saturday steps over Friday to Thursday");
  assert.equal(addToDate({ amount: 30, direction: "add", start: "2026-12-09", unit: "days", weekend: "friday" })?.iso, "2027-01-08");
  assert.equal(addToDate({ amount: 2, direction: "add", start: "2026-12-09", unit: "weeks", weekend: "friday" })?.iso, "2026-12-23");
  assert.deepEqual(addToDate({ amount: 1, direction: "add", start: "2027-01-31", unit: "months", weekend: "friday" }), { clampedToMonthEnd: true, iso: "2027-02-28" },
    "31 January plus a month is the last of February, and it says so");
  assert.equal(addToDate({ amount: 1, direction: "add", start: "2028-01-31", unit: "months", weekend: "friday" })?.iso, "2028-02-29", "a leap February has a 29th");
  assert.deepEqual(addToDate({ amount: 12, direction: "subtract", start: "2026-12-09", unit: "months", weekend: "friday" }), { clampedToMonthEnd: false, iso: "2025-12-09" });
  assert.equal(addToDate({ amount: 0, direction: "add", start: "2026-12-09", unit: "workingDays", weekend: "friday" })?.iso, "2026-12-09");
  assert.equal(addToDate({ amount: -1, direction: "add", start: "2026-12-09", unit: "days", weekend: "friday" }), null);
  assert.equal(addToDate({ amount: 1.5, direction: "add", start: "2026-12-09", unit: "days", weekend: "friday" }), null);
  assert.equal(addToDate({ amount: deskAddLimit("workingDays") + 1, direction: "add", start: "2026-12-09", unit: "workingDays", weekend: "friday" }), null,
    "past its limit it refuses rather than walk for ever");
  assert.equal(addToDate({ amount: Number.NaN, direction: "add", start: "2026-12-09", unit: "days", weekend: "friday" }), null);
  assert.deepEqual(deskAddHolidayWindow({ amount: 5, direction: "add", start: "2026-12-10" }), { from: "2026-12-10", to: "2027-01-17" },
    "holidays are fetched seven days for every five working days ahead, plus a month");
  assert.deepEqual(deskAddHolidayWindow({ amount: 5, direction: "subtract", start: "2026-12-10" }), { from: "2026-11-02", to: "2026-12-10" });

  // ── 4. The span in words ────────────────────────────────────────────────────────────────────
  assert.deepEqual(deskDateDifference("2026-12-01", "2026-12-10"), { days: 9, months: 0, years: 0 });
  assert.deepEqual(deskDateDifference("2024-03-12", "2026-12-09"), { days: 27, months: 8, years: 2 }, "12 March 2024 + 2 years 8 months = 12 November 2026, + 27 days");
  assert.deepEqual(deskDateDifference("2026-12-09", "2024-03-12"), deskDateDifference("2024-03-12", "2026-12-09"), "order does not matter");
  assert.deepEqual(deskDateDifference("2027-01-31", "2027-03-01"), { days: 1, months: 1, years: 0 });
  assert.equal(deskDifferenceLabel({ days: 0, months: 0, years: 0 }), "0 days");
  assert.equal(deskDifferenceLabel({ days: 1, months: 1, years: 1 }), "1 year 1 month 1 day");
  assert.equal(deskDifferenceLabel({ days: 0, months: 8, years: 2 }), "2 years 8 months");

  // ── 5. How the tabs are written ─────────────────────────────────────────────────────────────
  const lib = source("lib/desk-calendar/working-days.ts");
  assert.doesNotMatch(lib, /Intl\.|toLocale|getFullYear\(|getMonth\(|getDate\(|getDay\(|new Date\(\)/,
    "the arithmetic reads UTC fields only and never asks the browser for a zone, a locale or today");
  const tools = source("components/layout/desk-date-tools.tsx");
  assert.match(tools, /fetch\(`\/api\/vacations\/national-holidays\?year=\$\{year\}&month=\$\{month\}`/, "the holidays are the Vacation Request form's own list");
  assert.match(tools, /reachable: body\.calendarReachable === true/, "a month the holiday calendar did not answer for is known, not assumed");
  assert.match(tools, /Public holidays could not be read, so none are taken off/, "a count with no holidays read says so");
  assert.match(tools, /only the company's own days off are taken off there/, "a count missing the public calendar says so");
  assert.match(tools, /months\.length > DESK_HOLIDAY_MONTHS_CAP/, "past three years it stops fetching and says so");
  assert.match(tools, /request\.catch\(\(\) => monthCache\.delete\(key\)\);/, "a month that failed is asked again next time, never cached as empty");
  const panel = source("components/layout/calendar-panel.tsx");
  assert.match(panel, /=== "friday-saturday" \? "friday-saturday" : "friday"/, "the weekend defaults to Friday, the leave policy's own default");
  assert.match(panel, /const WEEKEND_STORAGE_KEY = "phoenix\.calendar\.weekend";/, "and the choice is remembered in this browser");
}
