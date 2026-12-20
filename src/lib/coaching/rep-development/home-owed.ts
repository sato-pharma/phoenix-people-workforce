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
import { owedDayLabel, type OwedRepDay } from "@/lib/coaching/rep-development/plan-gate";
import type { OwedCoachingDayView } from "@/lib/coaching/rep-development/service";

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
