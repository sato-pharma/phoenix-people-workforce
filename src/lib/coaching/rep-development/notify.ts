// REP DEVELOPMENT — WHO IS TOLD, AND ON WHICH CHANNEL (owner, 9 Dec 2026: reminders on "all three",
// the bell, Telegram and email, and the email is the house zebra-table email).
//
// The service hands over plain facts (./waiting.ts): one save event, or the weekly waiting list. This
// file decides the rest:
//
//   the channels    the three switches of the Settings tab (./settings.ts, `reminders`). All three off
//                   sends nothing; the weekly list also needs its own switch.
//   the people      the District Manager for a step waiting on that manager, every Training Manager for
//                   an appraisal waiting for the HR / L&D signature ONLY while the appraisal is open to
//                   that seat (./rollout.ts, REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER: closed by
//                   the owner on 31 Dec 2026, so nobody is told and the Super Admin, who signs it, finds
//                   it as the next step on the list), and the Medical Rep ONLY once Rep
//                   Development is opened to reps (./rollout.ts, REP_DEVELOPMENT_OPEN_TO_REPS) — or,
//                   for a Field Coaching Report alone, once the coaching door is open
//                   (REP_DEVELOPMENT_COACHING_OPEN_TO_REPS, owner 13 Dec 2026). The Field Coaching
//                   Report's acknowledgement chain (./coaching-chain.ts) tells every Training Manager
//                   when the rep acknowledges, and the District Manager's own manager (the second
//                   line) when the Training Manager does. The Training Manager's actions for the
//                   next visit go to the District Manager who wrote the report and to the rep. On a
//                   report the Training Manager wrote herself (owner, 20 Dec 2026) the rep's
//                   acknowledgement goes to the second line instead: his own District Manager.
//
// THREE THINGS THAT NEVER HAPPEN
//   - a Medical Rep is told nothing while Rep Development is closed to reps: the recipient rule leaves
//     the rep out, and the sender then reads the roles and drops anyone who holds the Medical Rep role
//   - the person who pressed the button is never told about their own press
//   - a score, a rating or a comment never travels in a notice: it names the rep, the line, the form
//     and the step, and the reader opens the form for the rest
//
// The rules above the "Sending" line are PURE: no database, no session, no sender. Pinned by
// tests/rep-development-notify.test.ts.

import {
  renderPhoenixDataGrid,
  renderPhoenixDataGridText,
  type PhoenixEmailGridColumn,
} from "@/emails/phoenix-email-layout";
import { repDevelopmentHref } from "@/lib/coaching/rep-development/links";
import { fieldCoachingGateMessage, owedDayLabel, owedKindLabel, type OwedRepDay } from "@/lib/coaching/rep-development/plan-gate";
import {
  REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
  REP_DEVELOPMENT_COACHING_OPEN_TO_REPS,
  REP_DEVELOPMENT_OPEN_TO_REPS,
} from "@/lib/coaching/rep-development/rollout";
import type { RepDevelopmentReminderChannels, RepDevelopmentSettings } from "@/lib/coaching/rep-development/settings";
import { readRepDevelopmentSettings } from "@/lib/coaching/rep-development/settings-store";
import type {
  RepDevelopmentSaveEvent,
  RepDevelopmentSaveEventKind,
  RepDevelopmentWaitingItem,
  RepDevelopmentWaitingList,
} from "@/lib/coaching/rep-development/waiting";
import { canonicalHrIdForDisplay } from "@/lib/hr-id";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export const REP_DEVELOPMENT_NOTIFICATION_MODULE = "rep_development";
/** The bell's own group for coaching forms (src/lib/notifications/notification-bell-categories.ts). */
export const REP_DEVELOPMENT_NOTIFICATION_CATEGORY = "coaching_report";
export const REP_DEVELOPMENT_EMAIL_TEMPLATE_KEY = "rep_development_reminder";
export const REP_DEVELOPMENT_WEEKLY_EVENT_TYPE = "weekly_waiting_list";
export const REP_DEVELOPMENT_WEEKLY_JOB_SLUG = "rep-development-weekly-list";
/** The morning notice of the Field Coaching Reports a District Manager owes (owner, 13 Dec 2026, part D). */
export const REP_DEVELOPMENT_OWED_EVENT_TYPE = "coaching_report_owed";

/** The portal pages every recipient opens: all three roles live in the employee-portal shell. */
const PORTAL_LIST_PATH = "/employee-portals/rep-development";

// ─── The channels ─────────────────────────────────────────────────────────────

export type RepDevelopmentNoticeChannel = "in_app" | "telegram" | "email";

/** The Settings tab's three switches as the sender's channels. All off is an empty list: nothing is sent. */
export function repDevelopmentReminderChannels(
  reminders: RepDevelopmentReminderChannels | null | undefined,
): RepDevelopmentNoticeChannel[] {
  const channels: RepDevelopmentNoticeChannel[] = [];
  if (reminders?.bell === true) channels.push("in_app");
  if (reminders?.telegram === true) channels.push("telegram");
  if (reminders?.email === true) channels.push("email");
  return channels;
}

// ─── The people ───────────────────────────────────────────────────────────────

/** The one HR id shape (src/lib/hr-id.ts): trimmed, the legacy alias folded, upper-case. Empty when there is none. */
function hrKey(value: string | null | undefined): string {
  return canonicalHrIdForDisplay(value) ?? "";
}

/** Each HR id once, upper-case, none empty, in the order given. */
function uniqueHrIds(values: ReadonlyArray<string | null | undefined>): string[] {
  const seen: string[] = [];
  for (const value of values) {
    const key = hrKey(value);
    if (key && !seen.includes(key)) seen.push(key);
  }
  return seen;
}

/**
 * Who one save event is told to.
 *
 *   appraisalShared        every Training Manager (the HR / L&D signature is next) while the appraisal
 *                          is open to that seat, and the rep
 *   appraisalSigned        the District Manager who wrote it
 *   surveySelfHandedIn     the District Manager (the development actions are next)
 *   coachingShared         the rep
 *   surveyManagerHandedIn  the rep
 *   coachingRepAcknowledged              every Training Manager (her acknowledgement is next); on a
 *                                        report she wrote herself, the second line (the rep's DM)
 *   coachingActionsSent                  the District Manager who wrote the report, and the rep
 *   coachingTrainingManagerAcknowledged  the second line: the District Manager's own manager
 *
 * "The rep" means: only once Rep Development is opened to reps — or, for a coaching report alone,
 * once the coaching door is open. While closed the rep is in no list, whichever line above put the
 * rep there. The person who pressed the button is never in the list.
 */
export function repDevelopmentEventRecipients(
  event: Pick<RepDevelopmentSaveEvent, "kind" | "repHrId" | "managerHrId" | "actorHrId" | "secondLineHrId" | "writtenByTrainingManager">,
  options: {
    openToReps: boolean;
    coachingOpenToReps?: boolean;
    /** Absent means closed: a Training Manager is told of an appraisal only where the caller says it is open. */
    appraisalOpenToTrainingManager?: boolean;
    trainingManagerHrIds: ReadonlyArray<string | null | undefined>;
  },
): string[] {
  const repMayBeTold = repMayBeToldOf(event.kind, options);
  const rep = repMayBeTold ? [event.repHrId] : [];
  const chosen: Array<string | null | undefined> =
    event.kind === "appraisalShared"
      ? [...(options.appraisalOpenToTrainingManager === true ? options.trainingManagerHrIds : []), ...rep]
      : event.kind === "appraisalSigned" || event.kind === "surveySelfHandedIn"
        ? [event.managerHrId]
        : event.kind === "coachingShared" || event.kind === "surveyManagerHandedIn"
          ? rep
          : event.kind === "coachingRepAcknowledged"
            ? event.writtenByTrainingManager
              ? [event.secondLineHrId]
              : [...options.trainingManagerHrIds]
            : event.kind === "coachingActionsSent"
              ? [event.managerHrId, ...rep]
              : event.kind === "coachingTrainingManagerAcknowledged"
                ? [event.secondLineHrId]
                : [];
  const actor = hrKey(event.actorHrId);
  const repKey = hrKey(event.repHrId);
  return uniqueHrIds(chosen).filter((hrId) => hrId !== actor && (repMayBeTold || hrId !== repKey));
}

/** The coaching events: the ones a rep may be told of through the coaching door alone. */
const coachingEventKinds: ReadonlySet<RepDevelopmentSaveEventKind> = new Set([
  "coachingShared",
  "coachingRepAcknowledged",
  "coachingActionsSent",
  "coachingTrainingManagerAcknowledged",
]);

/** May the rep be told of this event: Rep Development is open to reps, or it is a coaching event and the coaching door is open. */
export function repMayBeToldOf(
  kind: RepDevelopmentSaveEventKind,
  options: { openToReps: boolean; coachingOpenToReps?: boolean },
): boolean {
  return options.openToReps || (options.coachingOpenToReps === true && coachingEventKinds.has(kind));
}

// ─── The words ────────────────────────────────────────────────────────────────

export type RepDevelopmentNotice = {
  recipientHrId: string;
  /** Who this copy is written for: it decides the words and nothing else. */
  audience: "rep" | "manager" | "hr";
  eventType: string;
  title: string;
  message: string;
  actionUrl: string;
  ctaLabel: string;
  /** The email's table. Never more than four columns, so it fits a phone without a sideways scroll. */
  columns: readonly PhoenixEmailGridColumn[];
  rows: ReadonlyArray<readonly string[]>;
  idempotencyKey: string;
};

const formNames = {
  appraisal: "MR Performance Appraisal",
  coaching: "Field Coaching Report",
  competency: "MR Competency Survey",
} as const;

function formName(tab: string): string {
  return formNames[tab as keyof typeof formNames] ?? "Rep Development";
}

function lineText(lineName: string | null | undefined): string {
  return String(lineName ?? "").trim() || "No line on file";
}

export const repDevelopmentEventColumns: readonly PhoenixEmailGridColumn[] = [
  { label: "Medical Rep" },
  { label: "Line" },
  { label: "Form" },
  { label: "What happened" },
];

export const repDevelopmentWeeklyColumns: readonly PhoenixEmailGridColumn[] = [
  { label: "Medical Rep" },
  { label: "Line" },
  { label: "What is waiting" },
  { label: "Detail" },
];

type EventWords = { title: string; message: string; happened: string };

function eventWords(event: RepDevelopmentSaveEvent, audience: RepDevelopmentNotice["audience"]): EventWords {
  const rep = event.repName.trim() || "A Medical Representative";
  const manager = String(event.managerName ?? "").trim() || "The District Manager";
  const actor = String(event.actorName ?? "").trim();
  const year = event.year;
  switch (event.kind) {
    case "appraisalShared":
      return audience === "rep"
        ? {
            happened: "Shared with you",
            message: `${manager} shared your ${year} ${formNames.appraisal} with you. Open it to read it.`,
            title: `Your ${year} appraisal was shared with you`,
          }
        : {
            happened: "Shared, waiting for the HR / L&D signature",
            message: `${manager} shared the ${year} ${formNames.appraisal} of ${rep}. It is waiting for the HR / L&D signature.`,
            title: `An appraisal is waiting for the HR / L&D signature: ${rep}`,
          };
    case "appraisalSigned":
      return {
        happened: "Signed by HR / L&D",
        message: `${actor || "HR / L&D"} signed the ${year} ${formNames.appraisal} of ${rep}.`,
        title: `The appraisal of ${rep} was signed by HR / L&D`,
      };
    case "surveySelfHandedIn":
      return {
        happened: "Self-assessment handed in",
        message: `${rep} handed in the self-assessment of the ${year} ${formNames.competency}. The development actions are waiting for you to confirm.`,
        title: `${rep} handed in the Competency Survey self-assessment`,
      };
    case "coachingShared":
      return {
        happened: "Shared with you",
        message: `${manager} shared a ${formNames.coaching} with you. Open it to read it.`,
        title: "A Field Coaching Report was shared with you",
      };
    case "coachingRepAcknowledged":
      if (event.writtenByTrainingManager) {
        return {
          happened: "Acknowledged by the rep, waiting for you",
          message: `${rep} acknowledged a ${formNames.coaching} from ${manager}, the Training Manager. It is waiting for your acknowledgement as the second line.`,
          title: `A Field Coaching Report is waiting for your acknowledgement: ${rep}`,
        };
      }
      return {
        happened: "Acknowledged by the rep, waiting for the Training Manager",
        message: `${rep} acknowledged a ${formNames.coaching} from ${manager}. It is waiting for your acknowledgement.`,
        title: `A Field Coaching Report is waiting for your acknowledgement: ${rep}`,
      };
    case "coachingActionsSent":
      return audience === "rep"
        ? {
            happened: "Actions for your next visit",
            message: `${actor || "The Training Manager"} wrote what to work on at your next coaching visit, skill by skill. Open your ${formNames.coaching} to read it.`,
            title: "What to work on at your next coaching visit",
          }
        : {
            happened: "Training Manager's actions for the next visit",
            message: `${actor || "The Training Manager"} wrote what to work on with ${rep} at the next coaching visit, skill by skill. Open the ${formNames.coaching} to read it.`,
            title: `What to work on with ${rep} at the next coaching visit`,
          };
    case "coachingTrainingManagerAcknowledged":
      return {
        happened: "Acknowledged by the Training Manager, waiting for you",
        message: `${actor || "The Training Manager"} acknowledged a ${formNames.coaching} of ${rep} from ${manager}. It is waiting for your acknowledgement as the second line.`,
        title: `A Field Coaching Report is waiting for your acknowledgement: ${rep}`,
      };
    case "surveyManagerHandedIn":
      return {
        happened: "Manager's part handed in",
        message: `${manager} handed in the manager's part of your ${year} ${formNames.competency}. Your self-assessment is next.`,
        title: "Your Competency Survey is waiting for your self-assessment",
      };
    default:
      return { happened: "Updated", message: `Rep Development was updated for ${rep}.`, title: "Rep Development was updated" };
  }
}

/** A save event's kind as the notification type registered in src/lib/notifications/notification-types.ts. */
export const repDevelopmentEventTypes: Record<RepDevelopmentSaveEventKind, string> = {
  appraisalShared: "appraisal_shared",
  appraisalSigned: "appraisal_signed",
  coachingActionsSent: "coaching_actions_sent",
  coachingRepAcknowledged: "coaching_rep_acknowledged",
  coachingShared: "coaching_shared",
  coachingTrainingManagerAcknowledged: "coaching_training_manager_acknowledged",
  surveyManagerHandedIn: "survey_manager_handed_in",
  surveySelfHandedIn: "survey_self_handed_in",
};

function eventAudience(kind: RepDevelopmentSaveEventKind, recipientHrId: string, event: RepDevelopmentSaveEvent): RepDevelopmentNotice["audience"] {
  if (recipientHrId === hrKey(event.repHrId)) return "rep";
  if (kind === "coachingRepAcknowledged" && event.writtenByTrainingManager) return "manager";
  return kind === "appraisalShared" || kind === "coachingRepAcknowledged" ? "hr" : "manager";
}

/** One notice per recipient of a save event, each in the words for that reader. */
export function repDevelopmentEventNotices(
  event: RepDevelopmentSaveEvent,
  options: Parameters<typeof repDevelopmentEventRecipients>[1] & { today: string },
): RepDevelopmentNotice[] {
  const actionUrl = repDevelopmentHref(`${PORTAL_LIST_PATH}/${encodeURIComponent(event.repHrId.trim())}`, {
    report: event.report ?? undefined,
    tab: event.tab,
    year: event.year,
  });
  return repDevelopmentEventRecipients(event, options).map((recipientHrId) => {
    const audience = eventAudience(event.kind, recipientHrId, event);
    const words = eventWords(event, audience);
    return {
      actionUrl,
      audience,
      columns: repDevelopmentEventColumns,
      ctaLabel: `Open the ${formName(event.tab)}`,
      eventType: repDevelopmentEventTypes[event.kind],
      // A coaching report's own id is in the key: a second report shared the same day is its own notice.
      idempotencyKey: `rep-development:${repDevelopmentEventTypes[event.kind]}:${hrKey(event.repHrId)}:${event.year}:${options.today}${event.report ? `:${event.report}` : ""}:${recipientHrId}`,
      message: words.message,
      recipientHrId,
      rows: [[event.repName.trim() || "Not on file", lineText(event.lineName), formName(event.tab), words.happened]],
      title: words.title,
    };
  });
}

/** `2026-W50` for a Cairo date: the ISO week, so one list a week reaches a person once. */
export function repDevelopmentIsoWeek(dateIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateIso);
  if (!match) return "unknown-week";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  // Thursday of this week decides the ISO year.
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function waitingRows(items: readonly RepDevelopmentWaitingItem[]): string[][] {
  return items.map((item) => [
    item.repName.trim() || "Not on file",
    lineText(item.lineName),
    item.step,
    String(item.detail ?? "").trim(),
  ]);
}

function countOf(count: number, one: string, many: string): string {
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

function repCount(items: readonly RepDevelopmentWaitingItem[]): number {
  return new Set(items.map((item) => hrKey(item.repHrId) || item.repName)).size;
}

/**
 * The weekly list, one notice per reader: each District Manager with at least one step of their own
 * waiting gets those steps, and every Training Manager gets the appraisals waiting for the HR / L&D
 * signature while the appraisal is open to that seat. Somebody with nothing waiting gets nothing, and a Medical Rep is in neither list.
 */
export function repDevelopmentWeeklyNotices(
  list: RepDevelopmentWaitingList,
  options: { appraisalOpenToTrainingManager?: boolean; trainingManagerHrIds: ReadonlyArray<string | null | undefined> },
): RepDevelopmentNotice[] {
  const week = repDevelopmentIsoWeek(list.today);
  const listUrl = repDevelopmentHref(PORTAL_LIST_PATH, { year: list.year });
  const notices: RepDevelopmentNotice[] = [];
  const toldManagers: string[] = [];
  for (const manager of list.managers) {
    const recipientHrId = hrKey(manager.managerHrId);
    if (!recipientHrId || manager.items.length === 0 || toldManagers.includes(recipientHrId)) continue;
    toldManagers.push(recipientHrId);
    const steps = countOf(manager.items.length, "step is", "steps are");
    const reps = countOf(repCount(manager.items), "Medical Representative", "Medical Representatives");
    notices.push({
      actionUrl: listUrl,
      audience: "manager",
      columns: repDevelopmentWeeklyColumns,
      ctaLabel: "Open Rep Development",
      eventType: REP_DEVELOPMENT_WEEKLY_EVENT_TYPE,
      idempotencyKey: `rep-development-weekly:${week}:manager:${recipientHrId}`,
      message: `${steps} waiting on you in Rep Development, for ${reps}. The list below names each one.`,
      recipientHrId,
      rows: waitingRows(manager.items),
      title: `Rep Development: ${steps} waiting on you`,
    });
  }
  if (options.appraisalOpenToTrainingManager === true && list.hr.length > 0) {
    const appraisals = countOf(list.hr.length, "appraisal is", "appraisals are");
    for (const recipientHrId of uniqueHrIds(options.trainingManagerHrIds)) {
      notices.push({
        actionUrl: listUrl,
        audience: "hr",
        columns: repDevelopmentWeeklyColumns,
        ctaLabel: "Open Rep Development",
        eventType: REP_DEVELOPMENT_WEEKLY_EVENT_TYPE,
        idempotencyKey: `rep-development-weekly:${week}:hr:${recipientHrId}`,
        message: `${appraisals} waiting for the HR / L&D signature in Rep Development. The list below names each one.`,
        recipientHrId,
        rows: waitingRows(list.hr),
        title: `Rep Development: ${appraisals} waiting for the HR / L&D signature`,
      });
    }
  }
  return notices;
}

// ─── The owed Field Coaching Reports, each morning ────────────────────────────
// (owner, 13 Dec 2026, part D: reminders "the morning after a planned rep-day with no report", and
// before the plan is sent.) One notice per District Manager who owes a report for a day already past,
// every working morning while one is owed — the same list their next weekly plan waits for
// (plan-gate.ts), so the notice says what blocks the plan before they try to send it. The bell and
// Telegram only, as the Settings tab switches them: NEVER email.

export type OwedFieldCoachingManager = {
  managerHrId: string;
  /** Everything owed (./plan-gate.ts): a report for a day a rep confirmed, or the reason for a day. */
  days: ReadonlyArray<OwedRepDay & { lineName: string | null }>;
};

/** Friday is the one day of the week no notice is sent: nothing is planned on it, and nobody works. */
export function isFieldCoachingReminderDay(todayIso: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso);
  if (!match) return false;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay() !== 5;
}

export function fieldCoachingOwedNotices(managers: readonly OwedFieldCoachingManager[], todayIso: string): RepDevelopmentNotice[] {
  const listUrl = repDevelopmentHref(PORTAL_LIST_PATH, {});
  const notices: RepDevelopmentNotice[] = [];
  const told: string[] = [];
  for (const manager of managers) {
    const recipientHrId = hrKey(manager.managerHrId);
    if (!recipientHrId || manager.days.length === 0 || told.includes(recipientHrId)) continue;
    told.push(recipientHrId);
    const days = [...manager.days].sort((left, right) => left.date.localeCompare(right.date) || left.repName.localeCompare(right.repName));
    notices.push({
      actionUrl: listUrl,
      audience: "manager",
      columns: repDevelopmentWeeklyColumns,
      ctaLabel: "Open Rep Development",
      eventType: REP_DEVELOPMENT_OWED_EVENT_TYPE,
      idempotencyKey: `rep-development-owed:${todayIso}:${recipientHrId}`,
      // The weekly plan's own refusal, word for word: the reminder says what the send will say.
      message: fieldCoachingGateMessage(days),
      recipientHrId,
      rows: days.map((day) => [day.repName.trim() || "Not on file", lineText(day.lineName), owedKindLabel(day), owedDayLabel(day.date)]),
      title: `Your Field Coaching Reports: ${days.length} to finish before your next weekly plan`,
    });
  }
  return notices;
}

// ─── Sending ──────────────────────────────────────────────────────────────────

export type RepDevelopmentNotifyResult = {
  /** People a notice was handed to the notification engine for. */
  told: number;
  /** People left out: a failed delivery, or somebody who holds the Medical Rep role while it is closed to reps. */
  skipped: number;
  /** Why nothing was sent at all, when nothing was. */
  reason?: "all_channels_off" | "weekly_list_off" | "nothing_waiting" | "nobody_to_tell" | "not_a_working_day";
};

export type RepDevelopmentNotifyDeps = {
  openToReps: boolean;
  /** The coaching door alone (rollout.ts): a rep is told of his Field Coaching Reports while the rest stays closed. */
  coachingOpenToReps: boolean;
  /** The appraisal's door for the Training Manager (rollout.ts): closed, that seat is told of no appraisal. */
  appraisalOpenToTrainingManager: boolean;
  readSettings: () => Promise<RepDevelopmentSettings>;
  trainingManagerHrIds: () => Promise<string[]>;
  /** Of these HR ids, the ones whose login holds the Medical Rep role. Throws when it cannot be read. */
  medicalRepHrIds: (hrIds: readonly string[]) => Promise<string[]>;
  send: (notice: RepDevelopmentNotice, channels: RepDevelopmentNoticeChannel[]) => Promise<void>;
  /** Where one failed delivery is recorded. The error log in production; a test hands in its own. */
  reportFailure: (error: unknown, notice: RepDevelopmentNotice) => void;
  today: () => string;
};

async function liveTrainingManagerHrIds(): Promise<string[]> {
  return (await resolveHrIdsForRole("Training Manager", "Rep Development reminder")).hrIds;
}

async function liveMedicalRepHrIds(hrIds: readonly string[]): Promise<string[]> {
  if (hrIds.length === 0) return [];
  const { data, error } = await getSupabaseAdmin()
    .from("app_auth_users")
    .select("hr_id")
    .eq("role", "Medical Rep")
    .in("hr_id", [...hrIds]);
  if (error) throw error;
  return uniqueHrIds(((data ?? []) as Array<{ hr_id?: string | null }>).map((row) => row.hr_id));
}

async function deliver(notice: RepDevelopmentNotice, channels: RepDevelopmentNoticeChannel[]): Promise<void> {
  await createSystemNotificationForRecipients(
    {
      actionUrl: notice.actionUrl,
      category: REP_DEVELOPMENT_NOTIFICATION_CATEGORY,
      channels,
      email: {
        ctaLabel: notice.ctaLabel,
        // One person, their own address: never the shared HR inbox beside it.
        includeHrInbox: false,
        subject: notice.title,
        summary: notice.message,
        templateContext: {
          detailsTable: renderPhoenixDataGrid(notice.columns, notice.rows),
          detailsTableText: renderPhoenixDataGridText(notice.columns, notice.rows),
        },
        templateKey: REP_DEVELOPMENT_EMAIL_TEMPLATE_KEY,
        title: notice.title,
      },
      eventType: notice.eventType,
      message: notice.message,
      metadata: { idempotencyKey: notice.idempotencyKey },
      module: REP_DEVELOPMENT_NOTIFICATION_MODULE,
      priority: "normal",
      subjectHrId: notice.recipientHrId,
      telegram: { ctaLabel: notice.ctaLabel, ctaUrl: notice.actionUrl },
      title: notice.title,
    },
    [notice.recipientHrId],
  );
}

const liveDeps: RepDevelopmentNotifyDeps = {
  appraisalOpenToTrainingManager: REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER,
  coachingOpenToReps: REP_DEVELOPMENT_COACHING_OPEN_TO_REPS,
  medicalRepHrIds: liveMedicalRepHrIds,
  openToReps: REP_DEVELOPMENT_OPEN_TO_REPS,
  readSettings: readRepDevelopmentSettings,
  reportFailure: (error, notice) => {
    logError("A Rep Development notice could not be delivered", {
      error,
      labels: { event: "rep_development_notice_failed", eventType: notice.eventType },
    });
  },
  send: deliver,
  today: () => currentCairoDateOnlyIso(),
  trainingManagerHrIds: liveTrainingManagerHrIds,
};

/**
 * Hand each notice to the engine, one call per person. While Rep Development is closed to reps the
 * roles are read first and anyone holding the Medical Rep role is dropped; if the roles cannot be
 * read the error is thrown and NOBODY is told, because the one thing this must not do is guess.
 * One failed delivery is logged and counted, and never costs the others their notice.
 */
async function sendNotices(
  notices: readonly RepDevelopmentNotice[],
  channels: RepDevelopmentNoticeChannel[],
  deps: RepDevelopmentNotifyDeps,
  repsMayBeTold: boolean = deps.openToReps,
): Promise<RepDevelopmentNotifyResult> {
  if (notices.length === 0) return { reason: "nobody_to_tell", skipped: 0, told: 0 };
  const reps = repsMayBeTold ? [] : uniqueHrIds(await deps.medicalRepHrIds(uniqueHrIds(notices.map((notice) => notice.recipientHrId))));
  let told = 0;
  let skipped = 0;
  for (const notice of notices) {
    if (reps.includes(hrKey(notice.recipientHrId))) {
      skipped += 1;
      continue;
    }
    try {
      await deps.send(notice, channels);
      told += 1;
    } catch (error) {
      skipped += 1;
      deps.reportFailure(error, notice);
    }
  }
  return { skipped, told };
}

/**
 * Tell the people one save concerns. Called after the reply has gone (the route's `afterResponse`),
 * so a failure here never fails the save. Settings that cannot be read THROW: nothing is sent.
 */
export async function notifyRepDevelopmentEvent(
  event: RepDevelopmentSaveEvent,
  overrides: Partial<RepDevelopmentNotifyDeps> = {},
): Promise<RepDevelopmentNotifyResult> {
  const deps = { ...liveDeps, ...overrides };
  const settings = await deps.readSettings();
  const channels = repDevelopmentReminderChannels(settings.reminders);
  if (channels.length === 0) return { reason: "all_channels_off", skipped: 0, told: 0 };
  // The Training Managers are read only for the events that are theirs.
  const trainingManagerHrIds =
    (event.kind === "appraisalShared" && deps.appraisalOpenToTrainingManager) ||
    (event.kind === "coachingRepAcknowledged" && !event.writtenByTrainingManager)
      ? await deps.trainingManagerHrIds()
      : [];
  const notices = repDevelopmentEventNotices(event, {
    appraisalOpenToTrainingManager: deps.appraisalOpenToTrainingManager,
    coachingOpenToReps: deps.coachingOpenToReps,
    openToReps: deps.openToReps,
    today: deps.today(),
    trainingManagerHrIds,
  });
  return sendNotices(notices, channels, deps, repMayBeToldOf(event.kind, deps));
}

/**
 * Send the weekly list: to each District Manager what waits on that manager, to every Training
 * Manager the appraisals waiting for the HR / L&D signature while they are open to that seat. Off while the weekly-list switch or all
 * three channels are off. Settings that cannot be read THROW, so the job reports a failed run rather
 * than a quiet week.
 */
export async function sendRepDevelopmentWeeklyList(
  list: RepDevelopmentWaitingList,
  overrides: Partial<RepDevelopmentNotifyDeps> = {},
): Promise<RepDevelopmentNotifyResult> {
  const deps = { ...liveDeps, ...overrides };
  const settings = await deps.readSettings();
  if (settings.reminders.weeklyDigest !== true) return { reason: "weekly_list_off", skipped: 0, told: 0 };
  const channels = repDevelopmentReminderChannels(settings.reminders);
  if (channels.length === 0) return { reason: "all_channels_off", skipped: 0, told: 0 };
  const { appraisalOpenToTrainingManager } = deps;
  const appraisalsToTell = appraisalOpenToTrainingManager && list.hr.length > 0;
  if (list.managers.every((manager) => manager.items.length === 0) && !appraisalsToTell) {
    return { reason: "nothing_waiting", skipped: 0, told: 0 };
  }
  const trainingManagerHrIds = appraisalsToTell ? await deps.trainingManagerHrIds() : [];
  return sendNotices(repDevelopmentWeeklyNotices(list, { appraisalOpenToTrainingManager, trainingManagerHrIds }), channels, deps);
}

/**
 * The morning notice of the owed Field Coaching Reports: not on a Friday, not while the bell and
 * Telegram are both switched off in the Settings tab, and never by email whatever that tab says.
 * Settings that cannot be read THROW, so the job reports a failed run rather than a quiet morning.
 */
export async function sendFieldCoachingOwedReminders(
  managers: readonly OwedFieldCoachingManager[],
  overrides: Partial<RepDevelopmentNotifyDeps> = {},
): Promise<RepDevelopmentNotifyResult> {
  const deps = { ...liveDeps, ...overrides };
  const today = deps.today();
  if (!isFieldCoachingReminderDay(today)) return { reason: "not_a_working_day", skipped: 0, told: 0 };
  const settings = await deps.readSettings();
  const channels = repDevelopmentReminderChannels(settings.reminders).filter((channel) => channel !== "email");
  if (channels.length === 0) return { reason: "all_channels_off", skipped: 0, told: 0 };
  if (managers.every((manager) => manager.days.length === 0)) return { reason: "nothing_waiting", skipped: 0, told: 0 };
  return sendNotices(fieldCoachingOwedNotices(managers, today), channels, deps);
}
