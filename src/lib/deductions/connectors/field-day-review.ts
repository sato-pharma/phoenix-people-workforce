// Unified Deductions module: FIELD DAY REVIEW — the days flagged for the Super Admin's own review.
//
// The rule — what is flagged, and why — is pure and lives in ../field-day-review.ts with the owner's
// words. This file only gathers the sources and writes the rows:
//
//   - ONE ROW PER EMPLOYEE-DAY, however many questions the day raises; they are joined in one reason.
//   - Category `other`, source `field_day_review`, born PENDING. `rawValue` 1 is the ceiling (one day)
//     and `estimatedAmount` the price of that one day — the figure a typed day value is scaled from.
//     The row PROPOSES NOTHING: until the Super Admin types the days (0.25, 0.5, 1 …) it counts for
//     0.00 everywhere, cannot be approved, and the employee is not shown it (types.ts).
//   - A day another live deduction already charges is never flagged as well — one row per
//     employee-day is the ledger's rule — and is reported in the collection notes instead.
//
// Never runs on an unfinished month (collect.ts refuses it), never in the CRM cutover month, and
// never on a day the company-wide CRM feed looks broken. Every read fails closed.

import { isCrmCutoverMonth, readCrmCutoverSetting } from "@/lib/crm/cutover.ts";
import { PHOENIX_VISIT_SOURCE } from "@/lib/crm/phoenix-team-starts.ts";
import { scanVisitsForRangeIncludingDeparted } from "@/lib/crm/reads";
import { emptyVisitCountSplit, addVisitToSplit, type VisitCountRow } from "@/lib/crm/visit-count-buckets.ts";
import { getBaseSalaryMap } from "@/lib/payroll/copilot/feeders.ts";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { getConfirmedNationalHolidays } from "@/lib/vacation/national-holidays";

import { DEDUCTIONS_CATEGORY_CONFIG, calculateDeductionAmountFromBaseSalary } from "../calculations.ts";
import { compactDeductionsHrId } from "../candidate-key.ts";
import {
  collectClaimedLedgerDays,
  ledgerRowStillClaimsItsDaysBySource,
  type LedgerClaimRow,
} from "../conflict.ts";
import { ledgerClaimMonthKeys } from "../cycle.ts";
import {
  fieldDayReviewKindLabel,
  fieldDayReviewReason,
  judgeFieldDayReview,
  rejectedLeaveBy,
  requestKeepsDayUnflagged,
  type FieldDayReviewActivity,
  type FieldDayReviewRejectedLeave,
} from "../field-day-review.ts";
import {
  buildHalfDayEvidence,
  buildHalfDayIdentity,
  halfDayContractOf,
  isUnlocatedPhoenixVisit,
  leavePartOf,
  resolveSlot,
  type HalfDayVisitRow,
} from "../half-day-rule.ts";
import { addDaysIso, isFieldForceWorkingDay } from "../holiday-bridge.ts";
import { loadProvenWorkedDays } from "../proven-worked-days.ts";
import {
  FIELD_DAY_REVIEW_DAY_STEP,
  FIELD_DAY_REVIEW_SOURCE_SYSTEM,
  type DeductionsCandidateDraft,
  type DeductionsCategory,
} from "../types.ts";
import { getSuspectDatesForMonth } from "./crm.ts";
import { isHalfDayPopulationTitle } from "./half-day.ts";
import { DeductionsConnectorDegradedError, assertBaseSalaryMapLoaded } from "./health.ts";
import { plural } from "@/lib/format/plural";

export const FIELD_DAY_REVIEW_CATEGORY: DeductionsCategory = "other";
const CONNECTOR = "Field day review connector";

/**
 * The one `source_system` this connector writes — and so the only one its re-run may retire. Pinned
 * equal to `collect.ts`'s `reconcilesSourceScope` by `tests/deductions-field-day-review.test.ts`:
 * `other` is shared with the holiday bridge, hand-entered rows and the daily day review.
 */
const FIELD_DAY_REVIEW_SOURCE_SYSTEMS: readonly string[] = [FIELD_DAY_REVIEW_SOURCE_SYSTEM];

type VisitRow = HalfDayVisitRow & VisitCountRow;

type EmployeeRow = {
  hr_id: string | null;
  full_name: string | null;
  job_title: string | null;
  hire_date: string | null;
  last_working_date: string | null;
  employment_status: string | null;
  crm_id: string | number | null;
  /** The contracted pattern — a morning-only rep owes no afternoon round. */
  work_half: string | null;
};

type VacationRow = {
  employee_hr_id: string | null;
  start_date: string | null;
  end_date: string | null;
  day_part: string | null;
  status: string | null;
  vacation_type: string | null;
  hr_decision: string | null;
  manager_decision: string | null;
};

/** A live ledger row as this connector reads it: what claims a day, and the value typed on its own flags. */
type FlagLedgerRow = LedgerClaimRow & {
  deductions_decisions?: { applied_value?: number | string | null } | Array<{ applied_value?: number | string | null }> | null;
};

type ActivityRow = {
  id?: unknown;
  activity_date: string | null;
  activity_type: string | null;
  rep_hr_id: string | null;
  half_day: boolean | null;
};

function monthBounds(month: number, year: number) {
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days: string[] = [];
  for (let day = 1; day <= lastDay; day += 1) days.push(`${monthKey}-${String(day).padStart(2, "0")}`);
  return { monthKey, start: days[0]!, end: days[days.length - 1]!, days };
}

/** National-holiday dates in the month. Fails closed: a public holiday is never a day to look at. */
async function holidayDates(month: number, year: number): Promise<Set<string>> {
  const result = await getConfirmedNationalHolidays({ month, year });
  if (!result.calendarReachable) {
    throw new DeductionsConnectorDegradedError(
      CONNECTOR,
      "the Egypt national-holiday calendar could not be read, so a public holiday could be flagged as a working day",
    );
  }
  const dates = new Set<string>();
  for (const holiday of result.holidays) {
    const end = holiday.endDate ?? holiday.startDate;
    let cursor = holiday.startDate;
    for (let guard = 0; guard < 40 && cursor <= end; guard += 1) {
      dates.add(cursor);
      cursor = addDaysIso(cursor, 1);
    }
  }
  return dates;
}

async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const size = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(`${CONNECTOR}: failed to load ${what}: ${error.message}`);
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < size) return rows;
  }
}

/** The leave type as a person reads it: "sick_leave" → "Sick leave". */
function leaveTypeWords(value: string | null | undefined): string | null {
  const text = String(value ?? "").trim().replace(/[_-]+/g, " ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1).toLowerCase() : null;
}

/** The connector's result: the flagged days, plus what it could NOT raise and why. */
export type FieldDayReviewCollection = { drafts: DeductionsCandidateDraft[]; notes: string[] };

export async function collectFieldDayReviewCandidates(input: { month: number; year: number; createdBy: string }): Promise<FieldDayReviewCollection> {
  // OWNER DECISION 18: nothing CRM-derived is raised in the month Phoenix replaced iReports360.
  if (isCrmCutoverMonth(await readCrmCutoverSetting(), input)) {
    return { drafts: [], notes: [`${CONNECTOR}: this is the CRM cutover month — no day is flagged in it (owner decision 18).`] };
  }

  const { monthKey, start, end, days } = monthBounds(input.month, input.year);
  const supabase = getSupabaseAdmin();

  const [holidays, suspectDates, baseSalaryByCompact, employees, visits, activities, vacations, disputes, ledger, provenWorked] =
    await Promise.all([
      holidayDates(input.month, input.year),
      // Throws on a CRM outage; a day the whole feed looks broken is nobody's day to answer for.
      getSuspectDatesForMonth(input.month, input.year),
      getBaseSalaryMap(),
      readAll<EmployeeRow>(
        (from, to) =>
          supabase
            .from("employees")
            .select("hr_id, full_name, job_title, hire_date, last_working_date, employment_status, crm_id, work_half")
            .order("hr_id", { ascending: true })
            .range(from, to),
        "the employee directory",
      ),
      scanVisitsForRangeIncludingDeparted<VisitRow>({
        dateFrom: start,
        dateTo: end,
        columns:
          "visit_date, visit_type, ampm, crm_save_date, agent_hr_id, agent_crm_id, double_hr_id, double_crm_id, double2_hr_id, double2_crm_id, contact_crm_id, source, lat, lon, speciality, comment, visit_type_description, crm_visit_id",
      }),
      // The day activities, with the kind and the half-day mark the work-evidence fold does not keep.
      // A keyset walk that throws on a page error or a row with no id — never a short list.
      (async () => {
        try {
          return await fetchAllRowsKeyset<ActivityRow>(
            () =>
              supabase
                .from("phoenix_crm_day_activities")
                .select("id, activity_date, activity_type, rep_hr_id, half_day")
                .eq("is_test", false)
                .gte("activity_date", start)
                .lte("activity_date", end),
            {
              cursorColumn: "id",
              cursorOf: (row) => {
                if (typeof row.id === "string" && row.id) return row.id;
                throw new Error("a row came back without its id, so the walk cannot continue past it");
              },
            },
          );
        } catch (error) {
          const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? error);
          throw new Error(`${CONNECTOR}: failed to load Phoenix CRM day activities: ${message}`);
        }
      })(),
      readAll<VacationRow>(
        (from, to) =>
          supabase
            .from("v2_vacation_requests")
            .select("employee_hr_id, start_date, end_date, day_part, status, vacation_type, hr_decision, manager_decision")
            .lte("start_date", end)
            .or(`end_date.gte.${start},end_date.is.null`)
            .order("id", { ascending: true })
            .range(from, to),
        "vacation requests",
      ),
      readAll<{ employee_hr_id: string | null; dispute_date: string | null; status: string | null }>(
        (from, to) =>
          supabase
            .from("private_calendar_data_disputes")
            .select("employee_hr_id, dispute_date, status")
            .gte("dispute_date", start)
            .lte("dispute_date", end)
            .order("id", { ascending: true })
            .range(from, to),
        "calendar review requests",
      ),
      readAll<FlagLedgerRow>(
        (from, to) =>
          supabase
            .from("deductions_candidates")
            .select("employee_hr_id_compact, dates, category, locked_at, source_system, deductions_decisions(applied_value)")
            .in("month_key", ledgerClaimMonthKeys(monthKey))
            .is("superseded_at", null)
            .order("id", { ascending: true })
            .range(from, to),
        "the live deductions ledger",
      ),
      loadProvenWorkedDays({ end, start }),
    ]);
  assertBaseSalaryMapLoaded(CONNECTOR, baseSalaryByCompact);

  // A month with no CRM rows at all is an unreadable feed, not a month nobody worked.
  if (visits.length === 0) {
    throw new DeductionsConnectorDegradedError(CONNECTOR, `the CRM visit feed returned no rows for ${monthKey}`);
  }

  const identity = buildHalfDayIdentity([
    ...employees.map((row) => ({ hrId: row.hr_id, crmId: row.crm_id })),
    ...visits.map((row) => ({ hrId: row.agent_hr_id, crmId: row.agent_crm_id })),
    ...visits.map((row) => ({ hrId: row.double_hr_id, crmId: row.double_crm_id })),
    ...visits.map((row) => ({ hrId: row.double2_hr_id, crmId: row.double2_crm_id })),
  ]);
  // "Was anything recorded on the day" — every CRM row crediting the person in any slot. No check-ins:
  // since the vendor's retirement a Phoenix visit carries its own position.
  const { byPersonDay } = buildHalfDayEvidence({ visits, checkins: [], identity });

  // A rep's OWN located Phoenix visits, split AM · PM · Pharmacies by the one helper every count uses.
  const ownVisits = new Map<string, ReturnType<typeof emptyVisitCountSplit>>();
  for (const row of visits) {
    if (String(row.source ?? "").trim().toLowerCase() !== PHOENIX_VISIT_SOURCE) continue;
    if (Number(row.visit_type ?? 0) !== 0 || isUnlocatedPhoenixVisit(row)) continue;
    const date = String(row.visit_date ?? "").slice(0, 10);
    const agent = resolveSlot(row.agent_hr_id, row.agent_crm_id, identity);
    if (!date || !agent.compact) continue;
    const key = `${agent.compact}:${date}`;
    ownVisits.set(key, addVisitToSplit(ownVisits.get(key) ?? emptyVisitCountSplit(), row));
  }

  const activitiesByDay = new Map<string, FieldDayReviewActivity[]>();
  for (const row of activities) {
    const compact = compactDeductionsHrId(row.rep_hr_id ?? "");
    const date = String(row.activity_date ?? "").slice(0, 10);
    const type = String(row.activity_type ?? "").trim();
    if (!compact || !date || !type) continue;
    const key = `${compact}:${date}`;
    const list = activitiesByDay.get(key) ?? [];
    list.push({ type, halfDay: row.half_day === true });
    activitiesByDay.set(key, list);
  }

  // A leave decided for him, and one still waiting — told apart because only the first retires a flag
  // that already carries a typed day value (`requestKeepsDayUnflagged`).
  const approvedLeave = new Set<string>();
  const waitingLeave = new Set<string>();
  const rejectedLeave = new Map<string, FieldDayReviewRejectedLeave>();
  for (const request of vacations) {
    const compact = compactDeductionsHrId(request.employee_hr_id ?? "");
    const status = String(request.status ?? "").trim().toLowerCase();
    if (!compact || !request.start_date || status === "cancelled") continue;
    const last = (request.end_date ?? request.start_date).slice(0, 10);
    let cursor = request.start_date.slice(0, 10);
    for (let guard = 0; guard < 400 && cursor <= last; guard += 1) {
      if (cursor >= start && cursor <= end) {
        const key = `${compact}:${cursor}`;
        if (status === "rejected") {
          // The first rejected request names the day; a whole-day one outranks a half-day one.
          const known = rejectedLeave.get(key);
          const dayPart = leavePartOf(request.day_part);
          if (!known || (known.dayPart !== "full_day" && dayPart === "full_day")) {
            rejectedLeave.set(key, {
              dayPart,
              leaveType: leaveTypeWords(request.vacation_type),
              rejectedBy: rejectedLeaveBy({ hrDecision: request.hr_decision, managerDecision: request.manager_decision }),
            });
          }
        } else if (status === "approved") {
          approvedLeave.add(key);
        } else {
          // Undecided, waiting on another approver, returned for edit — and any status this file has
          // never heard of, which must not read as an approval.
          waitingLeave.add(key);
        }
      }
      cursor = addDaysIso(cursor, 1);
    }
  }
  const acceptedReview = new Set<string>();
  const waitingReview = new Set<string>();
  for (const dispute of disputes) {
    const compact = compactDeductionsHrId(dispute.employee_hr_id ?? "");
    const date = String(dispute.dispute_date ?? "").slice(0, 10);
    const status = String(dispute.status ?? "").trim().toLowerCase();
    if (!compact || !date || status === "rejected") continue;
    (status === "accepted" ? acceptedReview : waitingReview).add(`${compact}:${date}`);
  }

  // The days whose live flag the Super Admin has already valued — a request filed afterwards and not
  // yet answered does not take that decision away.
  const valuedFlagDays = new Set<string>();
  for (const row of ledger) {
    if (String(row.source_system ?? "").trim() !== FIELD_DAY_REVIEW_SOURCE_SYSTEM) continue;
    const nested = row.deductions_decisions;
    const decision = Array.isArray(nested) ? nested[0] ?? null : nested ?? null;
    const value = Number(decision?.applied_value ?? Number.NaN);
    if (!(Number.isFinite(value) && value > 0)) continue;
    const compact = String(row.employee_hr_id_compact ?? "").trim();
    if (!compact || !Array.isArray(row.dates)) continue;
    for (const date of row.dates as unknown[]) {
      if (typeof date === "string") valuedFlagDays.add(`${compact}:${date.slice(0, 10)}`);
    }
  }

  // Days another live deduction already charges. This run's own unpublished rows do NOT claim their
  // days — reconcile is about to keep or retire them, and counting them would flip the set every run.
  const claimed = collectClaimedLedgerDays(ledger, (row) =>
    ledgerRowStillClaimsItsDaysBySource(
      { sourceSystem: row.source_system ?? null, lockedAt: row.locked_at ?? null },
      FIELD_DAY_REVIEW_SOURCE_SYSTEMS,
    ),
  );
  const claimingCategory = new Map<string, string>();
  for (const row of ledger) {
    if (String(row.source_system ?? "").trim() === FIELD_DAY_REVIEW_SOURCE_SYSTEM && !row.locked_at) continue;
    const compact = String(row.employee_hr_id_compact ?? "").trim();
    if (!compact || !Array.isArray(row.dates)) continue;
    for (const date of row.dates as unknown[]) {
      if (typeof date === "string") claimingCategory.set(`${compact}:${date}`, String(row.category ?? ""));
    }
  }

  // Friday is off; a national holiday and a company-wide CRM gap day are nobody's day to answer for.
  const judgedDays = days.filter((day) => isFieldForceWorkingDay(day) && !holidays.has(day) && !suspectDates.has(day));

  const drafts: DeductionsCandidateDraft[] = [];
  const notes: string[] = [];
  const unpriced: string[] = [];
  const collided: string[] = [];
  for (const employee of employees) {
    const hrId = String(employee.hr_id ?? "").trim();
    const compact = compactDeductionsHrId(hrId);
    if (!compact) continue;
    const status = String(employee.employment_status ?? "").trim().toLowerCase();
    if (status === "declined_offer") continue;
    const hireDate = employee.hire_date ? employee.hire_date.slice(0, 10) : null;
    const lastDay = employee.last_working_date ? employee.last_working_date.slice(0, 10) : null;
    // A leaver is judged up to his last working day; one with no last day on file is not judged at all.
    if (status !== "active" && status !== "on_leave" && !lastDay) continue;
    // A medical rep is a rep; anyone else who records an admin day is a manager. A rejected leave is
    // read for the field population only — nobody else owes a CRM record for a working day.
    const population = isHalfDayPopulationTitle(employee.job_title);
    const role = population === "rep" ? "rep" : "manager";

    const baseSalary = baseSalaryByCompact.get(compact) ?? null;
    let unpricedDays = 0;
    for (const day of judgedDays) {
      if (hireDate && day < hireDate) continue;
      if (lastDay && day > lastDay) continue;
      const key = `${compact}:${day}`;
      const dayActivities = activitiesByDay.get(key) ?? [];
      const visitsOfDay = role === "rep" ? ownVisits.get(key) ?? null : null;
      const rejected = population ? rejectedLeave.get(key) ?? null : null;
      if (dayActivities.length === 0 && !visitsOfDay && !rejected) continue;

      const findings = judgeFieldDayReview({
        day,
        role,
        activities: dayActivities,
        anythingRecorded: byPersonDay.has(key) || provenWorked.keys.has(key),
        calendarReviewOnFile: requestKeepsDayUnflagged({
          decidedForHim: acceptedReview.has(key),
          flagAlreadyValued: valuedFlagDays.has(key),
          stillWaiting: waitingReview.has(key),
        }),
        contractHalf: halfDayContractOf(employee.work_half),
        provenByAnotherSource: provenWorked.reasons.has(key),
        rejectedLeave: rejected,
        requestOnFile: requestKeepsDayUnflagged({
          decidedForHim: approvedLeave.has(key),
          flagAlreadyValued: valuedFlagDays.has(key),
          stillWaiting: waitingLeave.has(key),
        }),
        visits: visitsOfDay ? { am: visitsOfDay.am, pm: visitsOfDay.pm, pharmacies: visitsOfDay.pharmacies } : null,
      });
      if (findings.length === 0) continue;
      if (claimed.has(key)) {
        const category = claimingCategory.get(key);
        const label = category ? DEDUCTIONS_CATEGORY_CONFIG[category as DeductionsCategory]?.label : undefined;
        // Named with what the day was flagged FOR, so a rejected leave taken anyway is still reported
        // when the day is already a no-activity deduction (owner, 2026-12-08: "detect any vacation
        // rejected by hr and the employee also took it").
        collided.push(
          `${employee.full_name ?? "Unnamed employee"} on ${day} (${label ?? "another deduction"}) — ${fieldDayReviewReason(findings)}`,
        );
        continue;
      }
      // The price of ONE day — the figure a typed day value is scaled from, never a charge.
      const estimatedAmount = calculateDeductionAmountFromBaseSalary({
        baseSalary,
        deductionDays: 1,
        month: input.month,
        year: input.year,
      });
      // A row with no price could never be valued — report it instead.
      if (estimatedAmount == null) {
        unpricedDays += 1;
        continue;
      }
      drafts.push({
        category: FIELD_DAY_REVIEW_CATEGORY,
        sourceSystem: FIELD_DAY_REVIEW_SOURCE_SYSTEM,
        sourceRecordId: `field-day-review:${compact}:${day}`,
        employeeHrId: hrId,
        employeeName: employee.full_name ?? null,
        monthKey,
        month: input.month,
        year: input.year,
        unit: "days",
        rawValue: 1,
        estimatedAmount,
        calculationStatus: "calculated",
        severity: "Review",
        reason: fieldDayReviewReason(findings),
        evidence: {
          rule:
            "Flagged for the Super Admin's review — nothing is deducted until a day value is entered (0.25, 0.5, 1 …). Flagged: an Admin work day in Phoenix CRM; a medical rep's meeting on a day that is not a Thursday; a medical rep's Saturday-Wednesday visit day with fewer than three PM visits; a rejected leave request on a day nothing was recorded. Fridays, national holidays and days with a request on file are never flagged.",
          role: role === "rep" ? "Medical representative" : population === "district_manager" ? "District manager" : "Manager",
          kinds: findings.map((finding) => finding.kind),
          flaggedFor: findings.map((finding) => fieldDayReviewKindLabel(finding.kind)),
          findings: findings.map((finding) => ({ kind: finding.kind, ...finding.facts })),
          oneDayValue: estimatedAmount,
          dayValueStep: FIELD_DAY_REVIEW_DAY_STEP,
          dayRateBasis: "Base salary ÷ calendar days in the month × the days entered",
        },
        dates: [day],
      });
    }
    if (unpricedDays > 0) unpriced.push(`${employee.full_name ?? "Unnamed employee"} (${unpricedDays})`);
  }

  if (collided.length > 0) {
    notes.push(
      `${CONNECTOR}: ${collided.length} ${plural(collided.length, "day")} not flagged because another deduction already charges that date — decide them on that tab: ${collided.join("; ")}.`,
    );
  }
  if (unpriced.length > 0) {
    notes.push(`${CONNECTOR}: no base salary on file, so these days were not flagged: ${unpriced.join("; ")}.`);
  }
  return { drafts, notes };
}
