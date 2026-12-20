// REP DEVELOPMENT — WHAT A REMINDER IS ABOUT (owner, 9 Dec 2026: reminders on "all three" channels,
// the bell, Telegram and email). Two shapes, both plain facts the service hands to the sender
// (./notify.ts), which decides who is told and on which channel:
//
//   a save event    one thing that just happened to one Medical Rep's forms and that somebody else
//                   now has to act on or should know (an appraisal shared, an appraisal signed, …)
//   the waiting list every step that is waiting on a District Manager or on HR / L&D today, grouped
//                   by whose it is — the weekly list each of them receives
//
// PURE: types and one grouping rule. No database, no session, no sender. Pinned by
// tests/rep-development-settings.test.ts.

import type { RepDevelopmentReportRequest } from "@/lib/coaching/rep-development/next-step";
import type { RepDevelopmentTab } from "@/lib/coaching/rep-development/vocabulary";

export const repDevelopmentSaveEventKinds = [
  /** The District Manager shared a Field Coaching Report with the rep. */
  "coachingShared",
  /** The District Manager handed in his half of the Competency Survey: the rep's half is next. */
  "surveyManagerHandedIn",
  /** The rep handed in his half of the Competency Survey: the District Manager confirms the actions. */
  "surveySelfHandedIn",
  /** The District Manager shared the appraisal: HR / L&D signs it, and the rep reads it. */
  "appraisalShared",
  /** HR / L&D signed the appraisal: its District Manager is told. */
  "appraisalSigned",
  /** The rep acknowledged a Field Coaching Report: the Training Manager acknowledges next. */
  "coachingRepAcknowledged",
  /** The Training Manager wrote actions for the next visit under the skills: the rep and the District Manager work on them. */
  "coachingActionsSent",
  /** The Training Manager acknowledged a Field Coaching Report: the second line acknowledges next. */
  "coachingTrainingManagerAcknowledged",
] as const;

export type RepDevelopmentSaveEventKind = (typeof repDevelopmentSaveEventKinds)[number];

export type RepDevelopmentSaveEvent = {
  kind: RepDevelopmentSaveEventKind;
  year: number;
  repHrId: string;
  repName: string;
  lineName: string | null;
  /** The rep's District Manager, or whoever wrote the form. Null when the seat is vacant. */
  managerHrId: string | null;
  managerName: string | null;
  /**
   * The District Manager's own manager — the second line of a Field Coaching Report, who acknowledges
   * it after the Training Manager. Only on coachingTrainingManagerAcknowledged; null when that seat is vacant.
   */
  secondLineHrId?: string | null;
  /**
   * The Field Coaching Report is one the Training Manager wrote herself (owner, 20 Dec 2026). The rep's
   * acknowledgement then signs her step, so coachingRepAcknowledged goes to the second line — the
   * rep's own District Manager, in secondLineHrId — and not to the Training Managers.
   */
  writtenByTrainingManager?: boolean;
  /** Who pressed the button. */
  actorHrId: string | null;
  actorName: string | null;
  /** The form the notice opens, and the coaching report if it is one: its id, so the notice opens that very report. */
  tab: RepDevelopmentTab;
  report?: RepDevelopmentReportRequest | string | null;
};

/** One waiting step, as a line of the weekly list. */
export type RepDevelopmentWaitingItem = {
  repHrId: string;
  repName: string;
  lineName: string | null;
  /** The step in the forms' own words: "Share the coaching report", "Coach again", … */
  step: string;
  /** What makes it due, when there is something to say: "Last visit 45 days ago", "No visit yet". */
  detail: string | null;
  tab: RepDevelopmentTab;
  report?: RepDevelopmentReportRequest | null;
};

export type RepDevelopmentWaitingList = {
  today: string;
  year: number;
  /** One entry per District Manager who has at least one step of his own waiting, A to Z. */
  managers: Array<{ managerHrId: string; managerName: string; items: RepDevelopmentWaitingItem[] }>;
  /** The shared appraisals waiting for the HR / L&D signature. */
  hr: RepDevelopmentWaitingItem[];
};

/**
 * Group the waiting steps by whose they are. A step with no District Manager on the seat is in no
 * manager's list — nobody is sent another team's reps — and an entry is made only for a manager who
 * has something waiting.
 */
export function groupRepDevelopmentWaiting(input: {
  today: string;
  year: number;
  managerSteps: ReadonlyArray<{ managerHrId: string | null; managerName: string | null; item: RepDevelopmentWaitingItem }>;
  hrSteps: readonly RepDevelopmentWaitingItem[];
}): RepDevelopmentWaitingList {
  const byManager = new Map<string, { managerHrId: string; managerName: string; items: RepDevelopmentWaitingItem[] }>();
  for (const entry of input.managerSteps) {
    const key = (entry.managerHrId ?? "").trim().toUpperCase();
    if (!key) continue;
    const group = byManager.get(key) ?? { items: [], managerHrId: entry.managerHrId as string, managerName: entry.managerName ?? "District Manager" };
    group.items.push(entry.item);
    byManager.set(key, group);
  }
  const byName = (left: RepDevelopmentWaitingItem, right: RepDevelopmentWaitingItem) => left.repName.localeCompare(right.repName);
  return {
    hr: [...input.hrSteps].sort(byName),
    managers: [...byManager.values()]
      .map((group) => ({ ...group, items: [...group.items].sort(byName) }))
      .sort((left, right) => left.managerName.localeCompare(right.managerName)),
    today: input.today,
    year: input.year,
  };
}
