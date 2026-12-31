// THE NEXT STEP FOR A MEDICAL REP'S THREE FORMS, AND WHOSE IT IS (owner, 9 Dec 2026: "add the link to
// redirect me to the coaching report … make it a smart module"). The list and the record both show
// one line per rep: what is to be done next, and a link that opens exactly that form.
//
// The steps follow the forms' own order — the Field Coaching Report, then the MR Competency Survey,
// then the Performance Appraisal — and each one is a thing the screens already let that person do:
//
//   District Manager   share a coaching report he left as a draft · write the first coaching report ·
//                      write the next one when the last visit is overdue · rate the Competency Survey ·
//                      confirm the agreed actions once both sides are in · write the appraisal ·
//                      share it (sharing is his signature)
//   HR / L&D           sign a shared appraisal (access.ts, canGiveHrSignOff)
//
// A viewer the appraisal is closed to (access.ts, canOpenRepAppraisal) is shown no appraisal step at all:
// not his own, and not the District Manager's either.
//
// Nothing here waits on the Medical Rep: his own side is his, and it is never shown as somebody
// else's step. No step is invented that the forms do not have. "Overdue" is one number, the days
// without a field coaching visit that the Training Manager and the Super Admin set on the Settings
// tab (owner, 9 Dec 2026: "make a settings tab to control such rules"; ./settings.ts holds the rule).
// This file is told only whether a rep is overdue, never how many days that is.
//
// PURE: no database, no session. Pinned by tests/rep-development-next-step.test.ts.

import { competencySurveyTitle, repDevelopmentTabs, type RepDevelopmentTab } from "@/lib/coaching/rep-development/vocabulary";

export const repDevelopmentStepOwners = { manager: "District Manager", hr: "HR / L&D" } as const;
export type RepDevelopmentStepOwner = keyof typeof repDevelopmentStepOwners;

/** Which coaching report an address asks the record to open: a new one, his draft, or the latest. */
export type RepDevelopmentReportRequest = "new" | "draft" | "latest";

type StepDefinition = { label: string; owner: RepDevelopmentStepOwner; tab: RepDevelopmentTab; report?: RepDevelopmentReportRequest };

/** Every step, in the order they are asked. */
export const repDevelopmentSteps = {
  shareCoaching: { label: "Share the coaching report", owner: "manager", report: "draft", tab: "coaching" },
  firstCoaching: { label: "Write the first coaching report", owner: "manager", report: "new", tab: "coaching" },
  coachAgain: { label: "Write the next coaching report", owner: "manager", report: "new", tab: "coaching" },
  rateSurvey: { label: `Rate the ${competencySurveyTitle}`, owner: "manager", tab: "competency" },
  agreeSurvey: { label: "Confirm the agreed actions", owner: "manager", tab: "competency" },
  writeAppraisal: { label: `Write the ${repDevelopmentTabs.appraisal}`, owner: "manager", tab: "appraisal" },
  shareAppraisal: { label: `Share the ${repDevelopmentTabs.appraisal}`, owner: "manager", tab: "appraisal" },
  hrSignAppraisal: { label: `Sign the ${repDevelopmentTabs.appraisal}`, owner: "hr", tab: "appraisal" },
} as const satisfies Record<string, StepDefinition>;

export type RepDevelopmentStepKey = keyof typeof repDevelopmentSteps;
export const repDevelopmentStepOrder = Object.keys(repDevelopmentSteps) as RepDevelopmentStepKey[];

export function isRepDevelopmentStepKey(value: string | null | undefined): value is RepDevelopmentStepKey {
  return Boolean(value) && Object.hasOwn(repDevelopmentSteps, value as string);
}

export type RepDevelopmentNextStep = {
  key: RepDevelopmentStepKey;
  label: string;
  owner: RepDevelopmentStepOwner;
  /** The step is the viewer's own to do. */
  mine: boolean;
  tab: RepDevelopmentTab;
  report?: RepDevelopmentReportRequest;
};

/** Where one rep's three forms stand, as plain facts. */
export type RepDevelopmentStepFacts = {
  coaching: {
    /** Reports this year. */
    count: number;
    /** Reports not shared yet. */
    drafts: number;
    /** Of those, the ones the viewer wrote himself: only he can finish them. */
    ownDrafts: number;
    /** The last field coaching visit is older than the days set in Settings (./settings.ts). */
    overdue: boolean;
  };
  survey: { managerHandedIn: boolean; selfHandedIn: boolean; managerConfirmed: boolean };
  appraisal: {
    started: boolean;
    shared: boolean;
    hrSigned: boolean;
    /** The rep acknowledged it: closed to the District Manager. */
    repAcknowledged: boolean;
  };
};

export type RepDevelopmentStepViewer = {
  /** The viewer fills the District Manager's side for this rep. */
  canFill: boolean;
  /** The viewer signs for HR / L&D. */
  canHrSignOff: boolean;
  /** The viewer is the Medical Rep the forms are about: he is shown no step. */
  isRep: boolean;
  /** The appraisal is closed to this viewer: its steps are not shown. Absent means open. */
  appraisalClosed?: boolean;
};

function managerStep(facts: RepDevelopmentStepFacts, viewer: RepDevelopmentStepViewer): RepDevelopmentStepKey | null {
  // A draft only its writer can finish: to him it is his own draft, to a reader any draft.
  const drafts = viewer.canFill ? facts.coaching.ownDrafts : facts.coaching.drafts;
  if (drafts > 0) return "shareCoaching";
  if (facts.coaching.count === 0) return "firstCoaching";
  if (facts.coaching.overdue) return "coachAgain";
  if (!facts.survey.managerHandedIn) return "rateSurvey";
  if (facts.survey.selfHandedIn && !facts.survey.managerConfirmed) return "agreeSurvey";
  if (viewer.appraisalClosed) return null;
  // HR / L&D's signature and the rep's acknowledgement both close the appraisal to the District Manager.
  if (facts.appraisal.hrSigned || facts.appraisal.repAcknowledged) return null;
  if (!facts.appraisal.started) return "writeAppraisal";
  if (!facts.appraisal.shared) return "shareAppraisal";
  return null;
}

/**
 * The next step for one rep as this viewer reads it, or null when nothing is waiting on a manager or
 * on HR / L&D. A viewer with a step of his own is shown that one first.
 */
export function repDevelopmentNextStep(facts: RepDevelopmentStepFacts, viewer: RepDevelopmentStepViewer): RepDevelopmentNextStep | null {
  if (viewer.isRep) return null;
  const manager = managerStep(facts, viewer);
  const hr: RepDevelopmentStepKey | null =
    !viewer.appraisalClosed && facts.appraisal.shared && !facts.appraisal.hrSigned ? "hrSignAppraisal" : null;
  const pick = (key: RepDevelopmentStepKey, mine: boolean): RepDevelopmentNextStep => ({ ...repDevelopmentSteps[key], key, mine });
  if (viewer.canFill && manager) return pick(manager, true);
  if (viewer.canHrSignOff && hr) return pick(hr, true);
  const key = manager ?? hr;
  return key ? pick(key, false) : null;
}

/** The step as one line: his own as it is, somebody else's with whose it is. */
export function repDevelopmentStepLine(step: Pick<RepDevelopmentNextStep, "label" | "owner" | "mine">): string {
  return step.mine ? step.label : `${repDevelopmentStepOwners[step.owner]}: ${step.label}`;
}

/**
 * The coaching report an address asks for, as what the form opens: "new", a report's id, or null to
 * show the list. "new" is honoured only for somebody who fills; "draft" is the newest report not
 * shared yet, his own first; "latest" is the newest report; anything else must be a report's id.
 * `reports` is newest first, as the record sends it.
 */
export function repDevelopmentReportToOpen(
  request: string | null | undefined,
  reports: ReadonlyArray<{ id: string; sharedAt: string | null; canEdit: boolean }>,
  canFill: boolean,
): string | null {
  const asked = (request ?? "").trim();
  if (!asked) return null;
  if (asked === "new") return canFill ? "new" : null;
  if (asked === "latest") return reports[0]?.id ?? null;
  if (asked === "draft") {
    const draft = reports.find((report) => report.canEdit && !report.sharedAt) ?? reports.find((report) => !report.sharedAt);
    return (draft ?? reports[0])?.id ?? null;
  }
  return reports.some((report) => report.id === asked) ? asked : null;
}
