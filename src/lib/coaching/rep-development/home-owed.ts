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
