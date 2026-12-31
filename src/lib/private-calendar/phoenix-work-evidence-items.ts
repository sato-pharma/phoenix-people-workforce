// Private calendar: PHOENIX CRM work the read door does not serve.
//
// Why this exists: `loadFieldVisitPrivateCalendarItems` reads the CRM door, and the door's Phoenix
// branches are inner-joined to the STARTED teams — a team's Phoenix rows appear only from the
// Saturday the Super Admin pressed Start on it. So for every team with no start, a rep's real
// Phoenix CRM day reaches this calendar as NOTHING, and `derivePrivateCalendarExceptions` reports it
// as "No Activity Recorded". That exception is exactly what the Daily Deductions no-records
// connector adjudicates, so the day became a deduction candidate for a day the rep provably worked.
//
// Measured on production 2026-10-12, 7–12 October: 121 Phoenix visits, 6 Medical Reps, 17 person-days
// — every one of those days carrying 0 iReports360 rows, so nothing else could speak for them.
//
// It adds days and never removes one, and it is the SAME source the deduction connectors consult
// (src/lib/crm/phoenix-work-evidence.ts), so the day this calendar shows as worked, the day the gap
// notice stays silent about and the day no connector charges are one day by construction.
//
// 🔴 A DAY SPENT BESIDE ANOTHER MANAGER IS AN ENTRY OF ITS OWN (24 Dec 2026). When a manager names someone on his own
// visit, that person's day had nothing on this calendar and a full day was proposed against him. The entry says whose
// visits they were and, where the caller asks, lists each one in full. It counts as nobody's visit but the manager's who
// logged it, so it carries no figure, and the door never holds it, so `withoutDoorCoveredPhoenixWork` never drops it.
//
// Read-only. Never mutates CRM, attendance or deduction data.

import {
  describePhoenixWorkEvidence,
  loadPhoenixWorkEvidenceDays,
  phoenixWorkEvidenceProvesWorkedDay,
  PHOENIX_CRM_VISITS_TABLE,
  type PhoenixManagerVisitEvidence,
  type PhoenixWorkEvidenceDay,
} from "@/lib/crm/phoenix-work-evidence";
import { namesByHrId, type EmployeeNameIndex } from "@/lib/employees/names-by-hr-id";
import { canonicalHrIdKey, hrIdLookupKeys } from "@/lib/hr-id";
import { managerVisitLine, type ManagerDayVisit } from "@/lib/phoenix-crm/manager-visit-detail";
import { loadManagerOwnVisitDetails, managerOwnVisitUuid } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { privateCalendarActivityKindLabels, type PrivateCalendarActivityKind } from "@/lib/private-calendar/activity-kinds";
import type { PrivateCalendarItem } from "@/lib/private-calendar/logic";

/** `phoenix_crm_visit_companions` — the people named on a visit; here, on another manager's own visit. */
const VISIT_COMPANIONS_TABLE = "phoenix_crm_visit_companions";

function normalizedKey(value: string | null | undefined): string | null {
  const keys = hrIdLookupKeys(String(value ?? ""));
  return keys.length > 0 ? keys[0] : null;
}

/**
 * A visit day wears the single-regular-visit colour; a day that was only an activity (training, a
 * meeting) wears "Other CRM activity", exactly as the door's own day-activity rows do on a started
 * team's calendar.
 */
export function phoenixWorkEvidenceActivityKind(day: PhoenixWorkEvidenceDay): PrivateCalendarActivityKind {
  return day.visits > 0 ? "single_regular" : "other_crm";
}

/**
 * Drops an evidence entry for a day the door ALREADY carries Phoenix CRM visits on — a started team's day — so the
 * same work never shows twice, once as the door's field or double visit and once as "logged before the team was
 * started" (audit, 2026-10-23: a started rep's day carried both). The same holds for a day whose only Phoenix row is a
 * day activity: a started trainee's Training day read "Other CRM activity: Training" AND "Phoenix CRM: Training" (owner,
 * 2026-11-13: "remove the duplicate training entry on each day"), so a door entry marked `phoenixCrm` covers the day too.
 * A day the door carries only iReports360 rows on,
 * or nothing, keeps its entry: there the evidence is the only voice Phoenix CRM has. Pure, keyed (employee, date).
 */
export function withoutDoorCoveredPhoenixWork(
  evidence: readonly PrivateCalendarItem[],
  doorItems: ReadonlyArray<Pick<PrivateCalendarItem, "employeeHrId" | "startDate" | "visitCounts" | "visitRecords" | "phoenixCrm">>,
): PrivateCalendarItem[] {
  const covered = new Set<string>();
  for (const item of doorItems) {
    const carriesPhoenix =
      item.phoenixCrm === true ||
      (item.visitCounts?.phoenix ?? 0) > 0 ||
      (item.visitRecords ?? []).some((record) => record.phoenix === true);
    const key = canonicalHrIdKey(item.employeeHrId);
    if (carriesPhoenix && key) covered.add(`${key}|${item.startDate}`);
  }
  if (covered.size === 0) return [...evidence];
  // The door never carries another manager's own visit, so nothing on it repeats that entry.
  return evidence.filter((item) => item.sourceTable === VISIT_COMPANIONS_TABLE || !covered.has(`${canonicalHrIdKey(item.employeeHrId) ?? ""}|${item.startDate}`));
}

/** One name, or "A and B", or "another manager" when no name could be read. */
function managersText(loggedByHrIds: readonly string[], names: Pick<EmployeeNameIndex, "get">): string {
  const known = [...new Set(loggedByHrIds.flatMap((hrId) => names.get(hrId) ?? []))];
  if (known.length === 0) return "another manager";
  return known.length === 1 ? known[0] : `${known.slice(0, -1).join(", ")} and ${known[known.length - 1]}`;
}

/**
 * The entry of a day another manager named this person on his own visits. Pure. `visits` are those visits in full,
 * as the manager logged them; each is printed with the others who went and who logged it, never as this person's own.
 */
export function phoenixManagerVisitItem(
  input: { date: string; hrId: string; withManager: PhoenixManagerVisitEvidence },
  names: Pick<EmployeeNameIndex, "get"> = { get: () => null },
  visits: readonly ManagerDayVisit[] = [],
): PrivateCalendarItem {
  const key = normalizedKey(input.hrId);
  const { loggedByHrIds, visits: count } = input.withManager;
  const summary = `${count === 1 ? "1 visit" : `${count} visits`} with ${managersText(loggedByHrIds, names)}`;
  const id = `phoenix-with-manager-${key ?? input.hrId}|${input.date}`;
  return {
    activityKind: "other_crm",
    approvalImpact:
      "Another manager's visits are read-only here and count in that manager's own figures only. They show that this day was worked, so it is not read as a day with no activity.",
    chipLines: [privateCalendarActivityKindLabels.other_crm, summary],
    description:
      "Visits another manager logged in Phoenix CRM and named this employee on. They count in that manager's own record and are shown here because this employee was there.",
    detailLines: visits.map((visit) => {
      const others = visit.withPeople.filter((person) => normalizedKey(person.hrId) !== key);
      return `${managerVisitLine({ ...visit, withPeople: others })} · Logged by ${names.get(visit.managerHrId) ?? "another manager"}`;
    }),
    employeeDepartmentName: null,
    employeeHrId: input.hrId,
    employeeJobTitle: null,
    employeeLineName: null,
    employeeName: null,
    endDate: input.date,
    exceptionFlags: [],
    id,
    managerName: null,
    severity: "success",
    source: "field_visit",
    sourceLabel: "Phoenix CRM, another manager's visits",
    sourceRecordId: id,
    sourceSystem: "Phoenix CRM",
    sourceTable: VISIT_COMPANIONS_TABLE,
    startDate: input.date,
    status: "performed",
    time: summary,
    title: summary,
    visitCounts: null,
  };
}

/**
 * Those visits in full, keyed by their own id. Its failure is swallowed ON PURPOSE and only here: the count already
 * shows the person was there, so a detail read that fails leaves the entry without its lines, never without the day.
 */
async function loadManagerVisitsQuietly(days: readonly PhoenixWorkEvidenceDay[], start: string, end: string): Promise<Map<string, ManagerDayVisit>> {
  const wanted = new Set(days.flatMap((day) => day.withManager?.visitIds ?? []));
  const managerHrIds = [...new Set(days.flatMap((day) => day.withManager?.loggedByHrIds ?? []))];
  const out = new Map<string, ManagerDayVisit>();
  if (wanted.size === 0 || managerHrIds.length === 0) return out;
  try {
    for (const visit of await loadManagerOwnVisitDetails({ end, managerHrIds, start })) {
      const uuid = managerOwnVisitUuid(visit.id);
      if (wanted.has(uuid)) out.set(uuid, visit);
    }
  } catch {
    return new Map();
  }
  return out;
}

/**
 * One item per (employee, day) for Phoenix CRM work the door does not carry, and one more for a day another manager
 * named him on his own visits. `details` lists those visits in full: the workspace and the dispute review ask for it,
 * the company-wide pass needs only "was he there" and stays light.
 *
 * Best-effort, mirroring its two siblings: a failed read returns nothing rather than throwing,
 * because a CRM outage must not take the whole private calendar down. Note the direction — losing
 * this coverage can only ever ADD a "No Activity Recorded" flag, never remove one, and the deduction
 * connectors read the same evidence themselves through a loader that FAILS CLOSED, so a degraded run
 * here over-reports on a calendar rather than charging anybody.
 */
export async function loadPhoenixWorkEvidencePrivateCalendarItems(
  employeeHrIds: string[],
  start: string,
  end: string,
  options: { details?: boolean } = {},
): Promise<{ items: PrivateCalendarItem[]; ready: boolean }> {
  try {
    const selected = new Set(
      employeeHrIds.map((value) => normalizedKey(value)).filter((value): value is string => Boolean(value)),
    );
    if (selected.size === 0) return { items: [], ready: true };

    const days = await loadPhoenixWorkEvidenceDays({ end, hrIds: employeeHrIds, start });
    const items: PrivateCalendarItem[] = [];
    const besideAManager = days.filter((day) => {
      const key = normalizedKey(day.hrId);
      return (day.withManager?.visits ?? 0) > 0 && key !== null && selected.has(key);
    });
    if (besideAManager.length > 0) {
      const [names, visits] = options.details
        ? await Promise.all([
            namesByHrId(besideAManager.flatMap((day) => day.withManager?.loggedByHrIds ?? [])),
            loadManagerVisitsQuietly(besideAManager, start, end),
          ])
        : [undefined, new Map<string, ManagerDayVisit>()];
      for (const day of besideAManager) {
        if (!day.withManager) continue;
        const listed = day.withManager.visitIds.flatMap((id) => visits.get(id) ?? []);
        items.push(phoenixManagerVisitItem({ date: day.date, hrId: day.hrId, withManager: day.withManager }, names, listed));
      }
    }
    for (const loaded of days) {
      // The visits beside another manager have an entry of their own above; this one is his own work alone.
      const day: PhoenixWorkEvidenceDay = { ...loaded, withManager: undefined };
      // A day Phoenix only STARTED is not shown as work: pressing Start is not an outcome, and
      // phoenixWorkEvidenceProvesWorkedDay draws that line in one place for every reader.
      if (!phoenixWorkEvidenceProvesWorkedDay(day)) continue;
      const key = normalizedKey(day.hrId);
      if (!key || !selected.has(key)) continue;

      const kind = phoenixWorkEvidenceActivityKind(day);
      const summary = describePhoenixWorkEvidence(day);
      const id = `phoenix-work-${key}|${day.date}`;
      items.push({
        activityKind: kind,
        approvalImpact:
          "Phoenix CRM activity evidence is read-only. It does not mutate attendance, leave, deductions, payroll, or compliance decisions — it only stops a day the employee worked being read as a day with no activity.",
        chipLines: [privateCalendarActivityKindLabels[kind], summary],
        description:
          "Work logged in Phoenix CRM on a team that is still counted from iReports360, so the CRM read door does not carry it. Shown here so the day is not read as having no activity.",
        detailLines: [
          ...(day.dayActivities.length > 0 ? [`Logged: ${day.dayActivities.join(" · ")}`] : []),
          ...(day.dayStarts > 0 ? ["Day started in Phoenix CRM"] : []),
        ],
        employeeDepartmentName: null,
        employeeHrId: day.hrId,
        employeeJobTitle: null,
        employeeLineName: null,
        employeeName: null,
        endDate: day.date,
        exceptionFlags: [],
        id,
        managerName: null,
        severity: "success",
        // `field_visit`, like its siblings: this is the employee's own field work, and the engine's
        // per-employee field-visit suppression must treat it identically.
        source: "field_visit",
        sourceLabel: "Phoenix CRM, logged before the team was started",
        sourceRecordId: id,
        sourceSystem: "Phoenix CRM",
        sourceTable: PHOENIX_CRM_VISITS_TABLE,
        startDate: day.date,
        status: "performed",
        time: summary,
        title: summary,
        visitCounts: null,
      });
    }
    return { items, ready: true };
  } catch {
    return { items: [], ready: false };
  }
}
