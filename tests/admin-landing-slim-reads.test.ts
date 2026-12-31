import { strict as assert } from "node:assert";

import { readFileSync } from "node:fs";

import { getAttendanceAnalytics } from "../src/lib/attendance/analytics.ts";
import { getFingerprintAttendanceReport, getFingerprintDayCounts, getFingerprintDayStatuses } from "../src/lib/attendance/fingerprint-report.ts";
import { cairoTodayIso } from "../src/lib/attendance/working-days.ts";
import { CEO_PLATFORM_SECTIONS } from "../src/lib/ceo/command-center.ts";
import { publishedManagerLinkageRecords } from "../src/lib/ceo/published-closing-sales.ts";
import { loadPersonalRecord } from "../src/lib/hr/command-center.ts";
import type { AchievementRow } from "../src/lib/sales/monthly-targets.ts";
import { resolveDestinationCoords } from "../src/lib/outstation/destination-geocode.ts";
import { isNonTravelDestinationLabel, nonTravelDestinationLabel } from "../src/lib/outstation/non-travel-expense.ts";
import { emptyPlatformMetrics, getPlatformMetrics } from "../src/lib/platform/metrics.ts";
import { withPostgrestStandIn, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * /admin READS ONLY WHAT IT SHOWS (18 Dec 2026, "Find the /admin delay").
 *
 * Measured against production that day, /admin's top band took 9–14 s, and two of its costs drew
 * nothing on the screen:
 *
 * 1. The CEO overview it is built on asked `getPlatformMetrics` for all nine sections and showed
 *    four. Leave alone rebuilt the whole leave report (4.3 s); expenses, recruitment, lifecycle risk
 *    and communication were read and dropped. With `sections` the top band fell to 5.7 s.
 * 2. The expense map sent a Meeting or Other expense's "destination" — "Meeting expense (no
 *    travel)", "Other expense (no travel)" — to Google and then to the free OpenStreetMap geocoder
 *    on EVERY load: four lookups a load, each answered with "Egypt", discarded and never cached.
 *
 * 3. The overview's one sales figure, the "Sales linkage" bar, came from the sales section, which
 *    builds the whole sales dashboard: 3.2 to 4.1 s of the CEO top band. It now comes from the
 *    published closing the page already reads (same figure on production: 18 of 23 managers).
 *
 * The first two are pinned by BEHAVIOUR, with `fetch` replaced by a counter that refuses every call: a read
 * that should not happen shows up as a fetch or as a section named unavailable.
 */

const SUPER_ADMIN = { hrId: "B-10", role: "Super Admin", scope: "system", source: "session" } as const;

async function withFetchCounted<T>(body: (calls: string[]) => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    calls.push(String((input as { url?: string })?.url ?? input));
    throw new TypeError("fetch refused by admin-landing-slim-reads.test.ts");
  }) as typeof fetch;
  try {
    return await body(calls);
  } finally {
    globalThis.fetch = original;
  }
}

async function testUnaskedPlatformSectionsAreNeverRead() {
  await withFetchCounted(async (calls) => {
    const metrics = await getPlatformMetrics(SUPER_ADMIN, { sections: [] });
    assert.deepEqual(calls, [], "no section was asked, so nothing may be fetched");
    assert.deepEqual(
      metrics.dataUnavailable,
      [],
      "a section that was not asked is not unavailable — naming it would put a false notice on the page",
    );
    const empty = emptyPlatformMetrics();
    assert.deepEqual(metrics.leave, empty.leave, "an unasked section comes back as its empty default");
    assert.deepEqual(metrics.expenses, empty.expenses);
  });

  // The other half: an asked section IS still read. With every fetch refused (or no database on
  // CI) a read either reaches fetch or is named unavailable — never neither.
  await withFetchCounted(async (calls) => {
    const metrics = await getPlatformMetrics(SUPER_ADMIN, { sections: ["leave"] });
    assert.ok(
      calls.length > 0 || metrics.dataUnavailable.includes("Leave metrics unavailable."),
      "an asked section must be read",
    );
    assert.ok(
      metrics.dataUnavailable.every((line) => line === "Leave metrics unavailable."),
      `only the asked section may be named unavailable, got ${JSON.stringify(metrics.dataUnavailable)}`,
    );
  });
}

function testTheCeoOverviewAsksForTheThreeSectionsItShows() {
  // workforce (headcount), payroll, attendance (the readiness bar). Sales is gone: its one figure on
  // the overview, the linkage bar, is read from the published closing.
  assert.deepEqual([...CEO_PLATFORM_SECTIONS].sort(), ["attendance", "payroll", "workforce"]);
  for (const unshown of ["sales", "leave", "expenses", "recruitment", "lifecycleRisk", "communication"]) {
    assert.ok(
      !(CEO_PLATFORM_SECTIONS as readonly string[]).includes(unshown),
      `${unshown} is not on the CEO overview, so /admin must not pay for it`,
    );
  }
}

function achievementRow(partial: Partial<AchievementRow> & Pick<AchievementRow, "period" | "lineCode">): AchievementRow {
  return {
    regionCode: "CA", areaCode: "CA1", areaState: null, isOther: false, repSeatId: null, repHrId: null,
    dmSeatId: null, dmHrId: null, productCode: "P001", actualUnits: 10, actualValue: 100, targetUnits: null,
    targetValue: null, achievementValue: null, achievementUnits: null, hasTarget: false, hasActual: true,
    ...partial,
  };
}

function testTheLinkageBarReadsThePublishedClosing() {
  const keys = new Set(["cns", "pedia", "anti_infective"].flatMap((line) => [`${line}|2026-09`, `${line}|2026-10`]));
  const records = publishedManagerLinkageRecords({
    rows: [
      achievementRow({ period: "2026-10", lineCode: "cns", repHrId: "cn-0013", dmHrId: " b-23 " }),
      achievementRow({ period: "2026-09", lineCode: "pedia", dmHrId: "PD-0012" }),
      // Dropped: Head Office is no tracked line; November is published nowhere; 2025 is another year.
      achievementRow({ period: "2026-10", lineCode: "head_office", dmHrId: "B-1" }),
      achievementRow({ period: "2026-11", lineCode: "cns", dmHrId: "B-2" }),
      achievementRow({ period: "2025-12", lineCode: "cns", dmHrId: "B-3" }),
    ],
    publishedKeys: keys,
    now: new Date("2026-11-27T10:00:00Z"),
  });
  assert.deepEqual(
    records.map((record) => [record.managerHrId, record.employeeHrId, record.period]),
    [["B-23", "CN-0013", "2026-10"], ["PD-0012", null, "2026-09"]],
    "only the published months of the tracked lines, HR ids upper-cased as the dashboard carries them",
  );
  assert.ok(records.every((record) => record.validationState === "valid" && record.line), "every record names its line");
  assert.deepEqual(publishedManagerLinkageRecords({ rows: [], publishedKeys: new Set(), now: new Date() }), []);

  // The overview never goes back to the sales section for the bar.
  const source = readFileSync(new URL("../src/lib/ceo/command-center.ts", import.meta.url), "utf8");
  assert.ok(!/\.sales\.dataQualityRate/.test(source), "command-center.ts must not read sales.dataQualityRate");
  assert.equal((source.match(/managerLinkageRate/g) ?? []).length >= 2, true, "both health builds read managerLinkageRate");
}

async function testNonTravelLabelsAreNeverGeocoded() {
  assert.equal(isNonTravelDestinationLabel(nonTravelDestinationLabel("meeting")), true);
  assert.equal(isNonTravelDestinationLabel(nonTravelDestinationLabel("other")), true);
  assert.equal(isNonTravelDestinationLabel("  OTHER   expense (no travel) "), true, "case and spacing do not matter");
  assert.equal(isNonTravelDestinationLabel("Beni Suef"), false, "a real town is still looked up");
  assert.equal(isNonTravelDestinationLabel(""), false);
  assert.equal(isNonTravelDestinationLabel(null), false);

  await withFetchCounted(async (calls) => {
    const coords = await resolveDestinationCoords([
      "Meeting expense (no travel)",
      "Other expense (no travel)",
      "meeting expense (no travel)",
    ]);
    assert.equal(coords.size, 0, "a label that names no place has no coordinates");
    assert.deepEqual(calls, [], "no cache read, no Google, no OpenStreetMap for a label that names no place");
  });
}

/**
 * THE ATTENDANCE TREND NEVER READS THE CRM (25 Dec 2026, "fix the slow admin home page").
 *
 * It counts who came and who was late, for the people with a fingerprint. The report behind it also read every
 * visit of every medical rep in the eight weeks, 1,000 at a time, to cancel deductions this page never shows:
 * 16 s of a 24 s page. The CRM still decides the money, so the same late day is read both ways here.
 */
async function testTheAttendanceTrendNeverReadsTheCrm() {
  const day = cairoTodayIso();
  const employee = { base_salary: 6000, department_id: 1, employment_status: "active", full_name: "Test Person", hr_id: "T-1", id: 1, job_title: "Accountant", last_working_date: null, nickname: null };
  const visits = (seen: Seen[]) => seen.filter((entry) => /crm_/.test(entry.table ?? "") && !/manager_plan/.test(entry.table ?? "")).map((entry) => entry.table);
  const database: StandIn = {
    tables: {
      attendance_device_user_map: [{ employee_hr_id: "T-1", id: 1, is_active: true }],
      attendance_exceptions: [],
      attendance_policy_groups: [{
        effective_from: "2026-01-01", effective_to: null, flex_minutes: 0, grace_minutes: 0, half_day_split_minutes: 780, id: 1, is_active: true,
        judgment_mode: "every_working_day", policy_name: "Office", required_minutes: 480, scheduled_end: "17:00", scheduled_start: "09:00",
        target_type: "employee_hr_id", target_value: "T-1", working_weekdays: null,
      }],
      attendance_policy_rules: [{
        deduction_days: 0.25, deduction_value: null, event_type: "late", from_minutes: 1, id: 1, is_active: true, policy_id: 1, recommended_action: "Quarter day", sort_order: 1, to_minutes: 600,
      }],
      // 12:00 to 21:00 in Cairo or 11:00 to 20:00, whichever clock the season holds: late, and the hours worked in full.
      attendance_raw_punches: [
        { device_user_id: "9", employee_hr_id: "T-1", id: 1, punch_time: `${day}T09:00:00Z` },
        { device_user_id: "9", employee_hr_id: "T-1", id: 2, punch_time: `${day}T18:00:00Z` },
      ],
      company_holidays: [],
      crm_visits_unified: [],
      departments: [{ id: 1, name: "Finance" }],
      employee_plan_headers: [],
      employees: [employee],
      ireports360_crm_identity_resolutions: [],
      phoenix_crm_day_activities: [],
      phoenix_crm_day_starts: [],
      phoenix_crm_manager_plan_slots: [],
      phoenix_crm_manager_plans: [],
      phoenix_crm_manager_visits: [],
      phoenix_crm_visits: [{
        companions: [], id: "00000000-0000-4000-8000-000000000001", imported_from_ireports360_at: null, is_test: false, manager_hr_id: "T-1",
        product_manager_hr_id: null, rep_hr_id: "T-2", senior_hr_id: null, visit_date: day,
      }],
      v2_excuse_requests: [],
      v2_vacation_requests: [],
    },
  };
  const range = { dateFrom: day, dateTo: day };

  await withPostgrestStandIn(database, async (seen) => {
    const full = await getFingerprintAttendanceReport(range);
    assert.equal(full.rows.length, 1);
    const [row] = full.rows;
    assert.equal(row.status, "Late");
    assert.equal(row.crmActivity, "Phoenix CRM: 1 visit", "the report still reads the visits");
    assert.equal(row.deductionDays, "0", "and a day with a visit is still not charged");
    assert.ok(visits(seen).includes("phoenix_crm_visits"));
    const [visit] = database.tables.phoenix_crm_visits.splice(0);
    assert.equal((await getFingerprintAttendanceReport(range)).rows[0]?.deductionDays, "0.125", "without the visit it is");
    database.tables.phoenix_crm_visits.push(visit);

    seen.length = 0;
    const light = await getFingerprintDayStatuses(range);
    assert.deepEqual(light, {
      rows: [{ dateIso: row.dateIso, employeeHrId: row.employeeHrId, lateMinutes: row.lateMinutes, status: row.status }],
      truncated: false,
    }, "the same day, and no deduction to misread");
    assert.deepEqual(visits(seen), []);

    seen.length = 0;
    const trend = await getAttendanceAnalytics();
    assert.ok(seen.some((entry) => entry.table === "attendance_raw_punches"), "the trend was really built");
    assert.deepEqual(visits(seen), [], "the page's trend reads no visit");
    assert.equal(trend.weeklyTrend.length, 8);

    // The HR landing pages' own-record card (25 Dec 2026, "Fix the HR page"): her recorded days and her approved
    // exceptions, which no visit decides. The person beside her has a punch too and is not counted.
    database.tables.employees.push({ ...employee, full_name: "Other Person", hr_id: "T-3", id: 3 });
    database.tables.attendance_device_user_map.push({ employee_hr_id: "T-3", id: 3, is_active: true });
    database.tables.attendance_raw_punches.push({ device_user_id: "8", employee_hr_id: "T-3", id: 3, punch_time: `${day}T09:00:00Z` });
    assert.deepEqual(await getFingerprintDayCounts({ ...range, hrId: "T-1" }), { exceptions: 0, recordedDays: 1 });
    database.tables.attendance_exceptions.push({
      created_at: `${day}T10:00:00Z`, employee_hr_id: "T-1", exception_date: day, id: 1, notes: null, reason: "Device was down", requested_by: "T-9",
      reviewed_at: null, reviewed_by: null, status: "approved",
    });
    const own = (await getFingerprintAttendanceReport({ ...range, exactEmployeeHrId: "T-1" })).rows;
    seen.length = 0;
    const counts = await getFingerprintDayCounts({ ...range, hrId: "T-1" });
    assert.deepEqual(counts, { exceptions: 1, recordedDays: 1 });
    assert.deepEqual(counts, { exceptions: own.filter((entry) => entry.hasException).length, recordedDays: own.length }, "the full report's own two numbers");

    const record = await loadPersonalRecord({ hrId: "T-1", role: "HR Resourcing", scope: "company", source: "session" });
    assert.equal(record.attendance?.recordedDays, 1);
    assert.equal(record.attendance?.exceptions, 1);
    assert.deepEqual(visits(seen), [], "her page reads no rep's visit");
  });
}

export async function runAdminLandingSlimReadsTests() {
  await testUnaskedPlatformSectionsAreNeverRead();
  testTheCeoOverviewAsksForTheThreeSectionsItShows();
  testTheLinkageBarReadsThePublishedClosing();
  await testNonTravelLabelsAreNeverGeocoded();
  await testTheAttendanceTrendNeverReadsTheCrm();
}
