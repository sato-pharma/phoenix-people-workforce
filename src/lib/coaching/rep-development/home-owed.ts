// A DISTRICT MANAGER'S OWED FIELD COACHING REPORTS, ON HIS PORTAL HOME (owner, 20 Dec 2026: "show District
// Managers their owed coaching reports on their home page").
//
// The same list Rep Development shows him and the 06:55 reminder sends him (./plan-gate.ts, read by
// `getDistrictManagerOwedCoaching` in ./service.ts): a report for every day a rep confirmed with him, why he
// changed his plan for a confirmed day he had not planned, and why he did not go out on a planned day the rep
// did not confirm. Nothing is owed before FIELD_COACHING_REQUIRED_FROM, and a manager who owes nothing gets
// no card at all: the card is a to-do, never a reassurance.
//
// Each row opens that rep's Field Coaching Report tab, on his own draft when he has started one and on his
// shared report when the reason is all it still needs.
//
// PURE: no database, no session. Pinned by tests/rep-development-home-owed.test.ts.

import { repDevelopmentHref } from "@/lib/coaching/rep-development/links";
import { FIELD_COACHING_REQUIRED_FROM, owedDayLabel, type OwedRepDay } from "@/lib/coaching/rep-development/plan-gate";
import type { OwedCoachingDayView } from "@/lib/coaching/rep-development/service";

// ─── The first week's notice: the reports start to count ────────────────────────────────────────────────
//
// (owner, 20 Dec 2026: "Add the 2 Jan notice".) On the District Manager's portal home, for the whole of the
// first plan week that owes reports (Saturday 2 to Friday 8 January 2027, Cairo days), whether or not he owes
// anything yet: on the first morning nothing is owed, so the owed card alone would say nothing. It tells him
// the gate's own rule (./plan-gate.ts) in three lines, and is gone from 9 January, when the owed card is the
// reminder. Never an email (.claude/rules/coaching.md: the owed-report reminder is never email).

/** The last day of the first plan week that owes reports: the notice shows FIELD_COACHING_REQUIRED_FROM to this. */
export const FIELD_COACHING_START_NOTICE_LAST_DAY = "2027-01-08";

export type FieldCoachingStartNotice = {
  /** "Starting today, your Field Coaching Reports count." */
  title: string;
  lines: string[];
};

/** The notice for this Cairo day, or null outside the first week and for anyone but a District Manager. */
export function fieldCoachingStartNotice(input: { today: string; isDistrictManager: boolean }): FieldCoachingStartNotice | null {
  if (!input.isDistrictManager) return null;
  if (input.today < FIELD_COACHING_REQUIRED_FROM || input.today > FIELD_COACHING_START_NOTICE_LAST_DAY) return null;
  return {
    title:
      input.today === FIELD_COACHING_REQUIRED_FROM
        ? "Starting today, your Field Coaching Reports count."
        : "Since Saturday 2 January, your Field Coaching Reports count.",
    lines: [
      "Every day a rep records a double visit with you needs a Field Coaching Report, shared with the rep. A saved draft does not count.",
      "A planned day with no double visit needs a reason, and so does a day with a rep you had not planned.",
      "Your next weekly plan cannot be sent while any of these is missing.",
    ],
  };
}

/** The portal's Rep Development list; a rep's record is this path and his HR ID. */
export const REP_DEVELOPMENT_PORTAL_PATH = "/employee-portals/rep-development";

/** The rows the card lists before it says how many more there are. */
export const HOME_OWED_VISIBLE_ROWS = 5;

export type HomeOwedRow = {
  key: string;
  repName: string;
  /** "Sat 2 Jan" */
  dayLabel: string;
  /** What it asks of him, in the gate's own words. */
  kindLabel: string;
  href: string;
};

export type HomeOwedCard = {
  /** "3 owed. Your next weekly plan waits for them." */
  headline: string;
  rows: HomeOwedRow[];
  /** The owed entries past the visible rows; 0 when every one is listed. */
  moreCount: number;
  /** Rep Development's list, where every owed entry is shown. */
  listHref: string;
};

/** The card for this list, or null when nothing is owed, so the home shows no empty heading. */
export function homeOwedCoachingCard(owed: readonly OwedCoachingDayView[]): HomeOwedCard | null {
  if (owed.length === 0) return null;
  const rows = owed.slice(0, HOME_OWED_VISIBLE_ROWS).map((day) => ({
    dayLabel: day.label,
    href: repDevelopmentHref(`${REP_DEVELOPMENT_PORTAL_PATH}/${encodeURIComponent(day.repHrId)}`, {
      report: day.draftReportId ?? day.sharedReportId ?? undefined,
      tab: "coaching",
    }),
    key: `${day.repHrId}|${day.date}|${day.kind}`,
    kindLabel: day.kindLabel,
    repName: day.repName,
  }));
  const count = owed.length;
  return {
    headline: `${count} owed. Your next weekly plan waits for ${count === 1 ? "it" : "them"}.`,
    listHref: REP_DEVELOPMENT_PORTAL_PATH,
    moreCount: count - rows.length,
    rows,
  };
}

// ─── A Regional Manager's home: which of his District Managers owe ──────────────────────────────────────
//
// (owner, 20 Dec 2026: "show Regional Managers which District Managers owe coaching reports"). One row per
// District Manager who owes, the most owed first: how many reports and how many reasons, and the oldest day.
// Nobody owing is no card. The card opens the Field coaching board, where a Regional Manager reads his
// District Managers' month in full.

/** Rep Development's Field coaching board tab (rep-development-settings.tsx, BOARD_HASH). */
export const FIELD_COACHING_BOARD_PORTAL_HREF = `${REP_DEVELOPMENT_PORTAL_PATH}#board`;

export type HomeRegionOwedRow = {
  key: string;
  managerName: string;
  /** "3 reports · 1 reason" */
  detail: string;
  /** "since Sat 2 Jan" */
  since: string;
  owedCount: number;
};

export type HomeRegionOwedCard = {
  /** "2 of 6 District Managers owe Field Coaching Reports." */
  headline: string;
  rows: HomeRegionOwedRow[];
  boardHref: string;
};

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** The card for a Regional Manager's region, or null when no District Manager owes anything. */
export function homeRegionOwedCard(input: {
  districtManagerCount: number;
  owing: ReadonlyArray<{ managerHrId: string; managerName: string; days: ReadonlyArray<Pick<OwedRepDay, "date" | "kind">> }>;
}): HomeRegionOwedCard | null {
  const owing = input.owing.filter((manager) => manager.days.length > 0);
  if (owing.length === 0) return null;
  const rows = owing
    .map((manager) => {
      const reports = manager.days.filter((day) => day.kind === "report").length;
      const reasons = manager.days.length - reports;
      const oldest = manager.days.map((day) => day.date).sort()[0];
      return {
        detail: [reports > 0 ? counted(reports, "report", "reports") : null, reasons > 0 ? counted(reasons, "reason", "reasons") : null]
          .filter(Boolean)
          .join(" · "),
        key: manager.managerHrId,
        managerName: manager.managerName,
        owedCount: manager.days.length,
        since: `since ${owedDayLabel(oldest)}`,
      };
    })
    .sort((left, right) => right.owedCount - left.owedCount || left.managerName.localeCompare(right.managerName));
  const total = Math.max(input.districtManagerCount, owing.length);
  return {
    boardHref: FIELD_COACHING_BOARD_PORTAL_HREF,
    headline: `${owing.length} of ${counted(total, "District Manager", "District Managers")} ${owing.length === 1 ? "owes" : "owe"} Field Coaching Reports.`,
    rows,
  };
}

// ─── A Medical Rep's home: the reports shared with him that wait for his acknowledgement ────────────────
//
// (owner, 20 Dec 2026: "Add the rep card".) Step 2 of the report's chain (./coaching-chain.ts): the rep
// reads the shared report, comments and acknowledges, and only then does the Training Manager take step 3.
// One row per report, the oldest first: who wrote it and the day of the visit, opening that report on his
// own record's Field Coaching Report tab, where he acknowledges it. Nothing waiting is no card. A planned
// day that did not take place asks nothing of him and is never listed (the read leaves it out).

export type RepAwaitingReport = {
  reportId: string;
  /** The ISO day of the visit. */
  visitDate: string;
  /** Who wrote it: his District Manager, or the Training Manager. */
  coachName: string;
};

export type HomeRepAwaitingRow = {
  key: string;
  coachName: string;
  /** "Sat 2 Jan" */
  dayLabel: string;
  href: string;
};

export type HomeRepAwaitingCard = {
  /** "1 report waits for you to read and acknowledge." */
  headline: string;
  rows: HomeRepAwaitingRow[];
  /** The reports past the visible rows; 0 when every one is listed. */
  moreCount: number;
  /** His own record's Field Coaching Report tab, where every report is listed. */
  listHref: string;
};

/** The card for a rep's own reports awaiting him, or null when none waits, so the home shows no empty heading. */
export function homeRepAwaitingCoachingCard(input: { repHrId: string; reports: readonly RepAwaitingReport[] }): HomeRepAwaitingCard | null {
  if (input.reports.length === 0) return null;
  const recordPath = `${REP_DEVELOPMENT_PORTAL_PATH}/${encodeURIComponent(input.repHrId)}`;
  const ordered = [...input.reports].sort((left, right) => left.visitDate.localeCompare(right.visitDate) || left.reportId.localeCompare(right.reportId));
  const rows = ordered.slice(0, HOME_OWED_VISIBLE_ROWS).map((report) => ({
    coachName: report.coachName,
    dayLabel: owedDayLabel(report.visitDate),
    href: repDevelopmentHref(recordPath, { report: report.reportId, tab: "coaching" }),
    key: report.reportId,
  }));
  const count = input.reports.length;
  return {
    headline: `${counted(count, "report waits", "reports wait")} for you to read and acknowledge.`,
    listHref: repDevelopmentHref(recordPath, { tab: "coaching" }),
    moreCount: count - rows.length,
    rows,
  };
}
