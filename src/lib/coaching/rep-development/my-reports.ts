// THE FIELD COACHING REPORTS I WROTE, AND WHERE EACH ONE STANDS (owner, 28 Dec 2026: a place in the left
// menu with the reports I submitted, whether they were acknowledged or not, so I know what to follow up —
// "for anyone who can submit a coaching report"). The writer's own list, for the District Manager and the
// Training Manager (`writesFieldCoachingReports`, ./access.ts), in three groups and in this order:
//
//   notSubmitted   his saved drafts, and the days that owe a report he has not started (./plan-gate.ts)
//   pending        shared, and waiting for the rep, the Training Manager or the second line — the oldest first
//   acknowledged   acknowledged by all, the newest first
//
// Where a report stands is the chain's own answer (`fieldCoachingChainStatus`, ./coaching-chain.ts), never a
// second rule here. A planned day that did not take place is no report, so it is in none of the groups.
//
// PURE: no database, no session. Pinned by tests/rep-development-my-reports.test.ts.

import type { CoachingChainStatus } from "@/lib/coaching/rep-development/coaching-chain";
import { REP_DEVELOPMENT_PORTAL_PATH } from "@/lib/coaching/rep-development/home-owed";
import { repDevelopmentHref } from "@/lib/coaching/rep-development/links";
import { todayInCairo } from "@/lib/date-only";

/** The page's address in the portal: its row in the left menu. */
export const MY_COACHING_REPORTS_PORTAL_PATH = "/employee-portals/my-coaching-reports";
export const myCoachingReportsTitle = "My Coaching Reports";

export type MyCoachingReportGroup = "notSubmitted" | "pending" | "acknowledged";

export const myCoachingReportGroups: ReadonlyArray<{ key: MyCoachingReportGroup; title: string; empty: string }> = [
  { empty: "Nothing is left to submit.", key: "notSubmitted", title: "Not submitted yet" },
  { empty: "No report is waiting for an acknowledgement.", key: "pending", title: "Pending acknowledgement" },
  { empty: "No report has been acknowledged by everyone yet.", key: "acknowledged", title: "Acknowledged by all" },
];

/** One report as the service reads it, with its people already named. */
export type MyCoachingReportFacts = {
  reportId: string;
  repHrId: string;
  repName: string;
  /** The ISO day of the visit. */
  visitDate: string;
  status: CoachingChainStatus;
  sharedAt: string | null;
  repAcknowledgedAt: string | null;
  trainingManagerAcknowledgedAt: string | null;
  secondLineAcknowledgedAt: string | null;
  /** Who the second line is today, by name; null while that seat is vacant. */
  secondLineName: string | null;
};

/** One acknowledgement: given on a Cairo day, the one everybody is waiting for, or not reached yet. */
export type MyCoachingReportStep = { label: string; state: "done" | "waiting" | "later"; day: string | null };

export type MyCoachingReportRow = {
  key: string;
  group: MyCoachingReportGroup;
  repName: string;
  visitDate: string;
  /** What the row says about where it stands: "Waiting for Ahmed Ali". */
  statusLine: string;
  /** Whole Cairo days it has waited on that person; null when it waits on nobody. */
  waitingDays: number | null;
  /** The Cairo day it was submitted; null for a draft and for a report not started. */
  submittedDay: string | null;
  /** The rep, the Training Manager, the second line; empty until it is submitted. */
  steps: MyCoachingReportStep[];
  href: string;
  /** What the button says: "Finish the report", "Write the report", "Open". */
  action: string;
};

export type MyCoachingReports = {
  rows: MyCoachingReportRow[];
  counts: Record<MyCoachingReportGroup, number>;
};

function cairoDay(timestamp: string | null): string | null {
  if (!timestamp) return null;
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime()) ? null : todayInCairo(parsed);
}

function daysBetween(fromIso: string | null, toIso: string): number | null {
  if (!fromIso) return null;
  const days = Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(days) ? Math.max(0, days) : null;
}

function reportRow(report: MyCoachingReportFacts, today: string): MyCoachingReportRow | null {
  if (report.status === "notHeld") return null;
  const base = {
    href: repDevelopmentHref(`${REP_DEVELOPMENT_PORTAL_PATH}/${encodeURIComponent(report.repHrId)}`, {
      report: report.reportId,
      tab: "coaching",
      year: Number(report.visitDate.slice(0, 4)),
    }),
    key: report.reportId,
    repName: report.repName,
    visitDate: report.visitDate,
  };
  if (report.status === "draft") {
    return {
      ...base,
      action: "Finish the report",
      group: "notSubmitted",
      statusLine: "Saved as a draft. The rep cannot see it yet.",
      steps: [],
      submittedDay: null,
      waitingDays: null,
    };
  }
  // Each step waits from the day the one before it was given.
  const waiting = {
    completed: null,
    shared: { since: report.sharedAt, who: report.repName },
    waitingForSecondLine: { since: report.trainingManagerAcknowledgedAt, who: report.secondLineName ?? "the second line (the seat is vacant)" },
    waitingForTrainingManager: { since: report.repAcknowledgedAt, who: "the Training Manager" },
  }[report.status];
  const step = (label: string, at: string | null, status: CoachingChainStatus): MyCoachingReportStep => ({
    day: cairoDay(at),
    label,
    state: at ? "done" : report.status === status ? "waiting" : "later",
  });
  return {
    ...base,
    action: "Open",
    group: waiting ? "pending" : "acknowledged",
    statusLine: waiting ? `Waiting for ${waiting.who}` : "Acknowledged by all",
    steps: [
      step("Rep", report.repAcknowledgedAt, "shared"),
      step("Training Manager", report.trainingManagerAcknowledgedAt, "waitingForTrainingManager"),
      step("Second line", report.secondLineAcknowledgedAt, "waitingForSecondLine"),
    ],
    submittedDay: cairoDay(report.sharedAt),
    waitingDays: waiting ? daysBetween(cairoDay(waiting.since), today) : null,
  };
}

/** The three groups. `owedDays` are the owed reports; one with a draft is already in the list as that draft. */
export function buildMyCoachingReports(input: {
  today: string;
  reports: readonly MyCoachingReportFacts[];
  owedDays: ReadonlyArray<{ date: string; repHrId: string; repName: string; kind: string; kindLabel: string; draftReportId: string | null }>;
}): MyCoachingReports {
  const rows = input.reports.map((report) => reportRow(report, input.today)).filter((row): row is MyCoachingReportRow => row !== null);
  for (const day of input.owedDays) {
    if (day.kind !== "report" || day.draftReportId) continue;
    const newReport = repDevelopmentHref(`${REP_DEVELOPMENT_PORTAL_PATH}/${encodeURIComponent(day.repHrId)}`, { report: "new", tab: "coaching" });
    rows.push({
      action: "Write the report",
      group: "notSubmitted",
      href: `${newReport}&date=${encodeURIComponent(day.date)}`,
      key: `owed|${day.repHrId}|${day.date}`,
      repName: day.repName,
      statusLine: day.kindLabel,
      steps: [],
      submittedDay: null,
      visitDate: day.date,
      waitingDays: null,
    });
  }
  const order = myCoachingReportGroups.map((group) => group.key);
  rows.sort((left, right) => {
    if (left.group !== right.group) return order.indexOf(left.group) - order.indexOf(right.group);
    const byDay = left.visitDate.localeCompare(right.visitDate);
    // What is still to do reads the oldest first; what is finished, the newest first.
    return (left.group === "acknowledged" ? -byDay : byDay) || left.repName.localeCompare(right.repName) || left.key.localeCompare(right.key);
  });
  const count = (group: MyCoachingReportGroup) => rows.filter((row) => row.group === group).length;
  return { counts: { acknowledged: count("acknowledged"), notSubmitted: count("notSubmitted"), pending: count("pending") }, rows };
}
