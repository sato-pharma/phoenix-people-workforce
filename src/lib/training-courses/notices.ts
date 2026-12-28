/**
 * WHO IS TOLD (owner, 27 Dec 2026): on the bell, on Telegram and by email.
 *
 *  - The video finished, and every quiz with its score: the person, the QPPV and Human Resources (the Super Admin and
 *    Talent Acquisition).
 *  - A reminder: the person, copied to the managers above them (reminders.ts).
 *  - The month over and the training unfinished: Human Resources once, to start a written warning.
 *
 * One email a notice, To the person with everybody else in copy. The bell and Telegram copies are written for their reader:
 * "you" for the person, their name for the others. Every word is built here, so the tests read it without sending.
 */
import { renderPhoenixDataGrid, renderPhoenixDataGridText, renderPhoenixMetadataTable, renderPhoenixMetadataTableText } from "@/emails/phoenix-email-layout";
import { formatDateOnly, todayInCairo } from "@/lib/date-only";
import { plural } from "@/lib/format/plural";
import { hrIdForStorage } from "@/lib/hr-id";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients, logNotificationSendFailure } from "@/lib/notifications/system";
import { PV_TRAINING_EVIDENCE_HR_IDS } from "@/lib/pv-training/access";

import { MY_TRAINING_PATH, PV_COURSE, type Course } from "./course";
import type { Reminder } from "./reminders";
import type { CoursePerson, CourseRecord, MyAttempt } from "./service";
import { lengthLabel } from "./watching";

export const TRAINING_MODULE = "training";
export const TRAINING_EMAIL_TEMPLATE = "training_course";
export const QPPV_RECORDS_PATH = "/employee-portals/pv-training-evidence";
export const HR_RECORDS_PATH = "/admin/training-passes";

export type TrainingEventType = "video_completed" | "quiz_result" | "reminder" | "month_over";
type Words = { message: string; title: string };
export type NoticeTable = { html: string; text: string };
/** `mine` is for the person, `about` for everybody else. No `mine`: the person is not told. */
export type TrainingNotice = { about: Words; cta: { href: string; label: string }; eventType: TrainingEventType; key: string; mine: Words | null; table: NoticeTable };

const day = (value: string): string => formatDateOnly(value, "en-GB", { day: "numeric", month: "long", year: "numeric" }, value);
const cairoDay = (moment: string): string => day(todayInCairo(new Date(moment)));

// ── The tables ──────────────────────────────────────────────────────────────────

const VIDEO_COLUMNS = [{ label: "Part" }, { align: "right", label: "Watched" }, { align: "right", label: "Skipped" }, { align: "right", label: "Played fast" }] as const;

/** How each part was watched: what the owner asked to know is in the columns, not in a sentence. */
function videoTable(record: Pick<CourseRecord, "parts">, course: Course): NoticeTable {
  const rows = record.parts.map((part) => {
    const { title } = course.parts.find((one) => one.no === part.no)!;
    return [
      { sub: title, text: `Part ${part.no}` },
      part.percent === 100 ? { note: "100%", text: "All of it", tone: "ok" as const } : { note: `${part.percent}%`, text: "Not all", tone: "warning" as const },
      part.skips > 0 ? { sub: `${part.skips} ${plural(part.skips, "time")}`, text: lengthLabel(part.skippedSeconds) } : "Nothing",
      part.fastSeconds > 0 ? { sub: `up to ${part.topSpeed}x`, text: lengthLabel(part.fastSeconds) } : "Nothing",
    ];
  });
  return { html: renderPhoenixDataGrid(VIDEO_COLUMNS, rows), text: renderPhoenixDataGridText(VIDEO_COLUMNS, rows) };
}

const facts = (rows: { label: string; value: string }[]): NoticeTable => ({ html: renderPhoenixMetadataTable(rows), text: renderPhoenixMetadataTableText(rows) });
const under = (...tables: NoticeTable[]): NoticeTable => ({ html: tables.map((table) => table.html).join("<p></p>"), text: tables.map((table) => table.text).join("\n\n") });

const who = (record: Pick<CourseRecord, "jobTitle" | "joinedOn" | "name">) => [
  { label: "Name", value: record.name },
  { label: "Job title", value: record.jobTitle ?? "" },
  { label: "Joined", value: day(record.joinedOn) },
];

// ── The words ───────────────────────────────────────────────────────────────────

export function videoCompletedNotice(record: CourseRecord, course: Course = PV_COURSE): TrainingNotice {
  return {
    about: { message: `${record.name} has watched all ${course.parts.length} parts of the ${course.title.toLowerCase()} video and is ready for the assessment.`, title: `${record.name} completed the ${course.title.toLowerCase()} video` },
    cta: { href: MY_TRAINING_PATH, label: "Start the assessment" },
    eventType: "video_completed",
    key: `training:${course.key}:video:${record.hrId}`,
    mine: { message: `You have successfully completed the ${course.title.toLowerCase()} video, and you are ready for the assessment.`, title: `You completed the ${course.title.toLowerCase()} video` },
    table: under(facts([...who(record), { label: "Video finished", value: record.videoCompletedAt ? cairoDay(record.videoCompletedAt) : "" }, { label: "Finish the assessment by", value: day(record.dueOn) }]), videoTable(record, course)),
  };
}

export function quizResultNotice(record: CourseRecord, attempt: MyAttempt, course: Course = PV_COURSE): TrainingNotice {
  const score = `${attempt.right} of ${attempt.asked} (${attempt.percent}%)`;
  const next = attempt.passed ? "The certificate is ready." : `The pass mark is ${course.passMark}%, so the assessment has to be taken again.`;
  return {
    about: { message: `${record.name} scored ${score} in the ${course.title.toLowerCase()} assessment: ${attempt.passed ? "passed" : "not passed"}. ${next}`, title: `${record.name}: ${attempt.percent}% in the ${course.title.toLowerCase()} assessment` },
    cta: attempt.passed && record.certificateHref ? { href: record.certificateHref, label: "Open the certificate" } : { href: MY_TRAINING_PATH, label: attempt.passed ? "Open My Training" : "Take it again" },
    eventType: "quiz_result",
    key: `training:${course.key}:quiz:${record.hrId}:${attempt.no}`,
    mine: { message: attempt.passed ? `Congratulations. You passed the ${course.title.toLowerCase()} assessment with ${score}. ${next}` : `You scored ${score} in the ${course.title.toLowerCase()} assessment. ${next}`, title: attempt.passed ? `You passed the ${course.title.toLowerCase()} assessment: ${attempt.percent}%` : `Your ${course.title.toLowerCase()} assessment: ${attempt.percent}%, not passed yet` },
    table: under(
      facts([
        ...who(record),
        { label: "Score", value: score },
        { label: "Result", value: attempt.passed ? "Passed" : "Not passed" },
        { label: "Pass mark", value: `${course.passMark}%` },
        { label: "Attempt", value: String(attempt.no) },
        { label: "Taken on", value: cairoDay(attempt.submittedAt) },
      ]),
      videoTable(record, course),
    ),
  };
}

/** Put on the course by name, long after they joined: "your first month" is not true of them. */
const isNamed = (record: Pick<CourseRecord, "joinedOn">, course: Course): boolean => record.joinedOn < course.joinedFrom;

const left = (days: number): string => (days === 0 ? "Today is the last day" : `${days} ${plural(days, "day")} left`);

export function reminderNotice(record: CourseRecord, reminder: Reminder, today: string, run: number, course: Course = PV_COURSE): TrainingNotice {
  const training = course.title.toLowerCase();
  const waiting = record.videoCompletedAt ? "the assessment" : `the video (${record.percent}% watched) and the assessment`;
  const late = reminder.kind === "late";
  const title = late ? `the ${training} is late` : `${left(reminder.daysLeft)} to finish the ${training}`;
  return {
    about: {
      message: late ? `${record.name} had until ${day(record.dueOn)} to finish the ${training}. Still to do: ${waiting}. A written warning may follow.` : `${record.name} has until ${day(record.dueOn)} to finish the ${training}. Still to do: ${waiting}.`,
      title: `${record.name}: ${title}`,
    },
    cta: { href: MY_TRAINING_PATH, label: "Open My Training" },
    eventType: "reminder",
    key: `training:${course.key}:reminder:${record.hrId}:${today}:${run}`,
    mine: {
      message: late
        ? `${isNamed(record, course) ? "Your last day was" : "Your first month ended on"} ${day(record.dueOn)} and the ${training} is not finished. Still to do: ${waiting}. Human Resources has been told, and a written warning may follow. Please finish it today.`
        : `${isNamed(record, course) ? `Please finish the ${training} by ${day(record.dueOn)}.` : `Every new joiner finishes the ${training} within the first month. Yours ends on ${day(record.dueOn)}.`} Still to do: ${waiting}.`,
      title: title.charAt(0).toUpperCase() + title.slice(1),
    },
    table: facts([
      { label: "Name", value: record.name },
      { label: "Last day", value: day(record.dueOn) },
      { label: "Time left", value: late ? `Late by ${-reminder.daysLeft} ${plural(-reminder.daysLeft, "day")}` : left(reminder.daysLeft) },
      ...course.parts.map((part, index) => ({ label: `Part ${part.no}, ${lengthLabel(part.seconds)}`, value: `${record.parts[index].percent}% watched` })),
      { label: "Assessment", value: record.attempts.length === 0 ? "Not taken yet" : `Not passed yet, best score ${Math.max(...record.attempts.map((one) => one.percent))}%` },
    ]),
  };
}

export function monthOverNotice(record: CourseRecord, managers: readonly string[], course: Course = PV_COURSE): TrainingNotice {
  const training = course.title.toLowerCase();
  return {
    about: {
      message: `${record.name}'s ${isNamed(record, course) ? "last day was" : "first month ended on"} ${day(record.dueOn)} and the ${training} is not finished. Please start a written warning. The person is reminded every day until it is done, and the salary is paid on time.`,
      title: `Written warning to start: ${record.name} did not finish the ${training}`,
    },
    cta: { href: HR_RECORDS_PATH, label: "Open the training record" },
    eventType: "month_over",
    key: `training:${course.key}:month-over:${record.hrId}`,
    mine: null,
    table: under(
      facts([
        ...who(record),
        { label: "Managers", value: managers.join(", ") },
        { label: "Last day was", value: day(record.dueOn) },
        { label: "Assessment", value: record.attempts.length === 0 ? "Not taken" : `Not passed, best score ${Math.max(...record.attempts.map((one) => one.percent))}%` },
      ]),
      videoTable(record, course),
    ),
  };
}

// ── Sending ─────────────────────────────────────────────────────────────────────

/** Human Resources for this course: the Super Admin and Talent Acquisition, by their seats (owner, 27 Dec 2026). */
export async function trainingHrRecipients(): Promise<string[]> {
  const seats = await Promise.all([resolveHrIdsForRole("Super Admin", "Training: Human Resources"), resolveHrIdsForRole("HR Resourcing", "Training: Human Resources")]);
  return seats.flatMap((seat) => seat.hrIds);
}

export type Audience = { hr?: readonly string[]; managers?: readonly string[]; qppv?: boolean };

const keyOf = (hrId: string): string => hrIdForStorage(hrId) ?? hrId;

/** One notice to everybody it names. A copy that fails is logged and never costs the others theirs. */
export async function sendTrainingNotice(notice: TrainingNotice, person: Pick<CoursePerson, "hrId" | "workEmail">, audience: Audience): Promise<{ failed: number }> {
  const self = keyOf(person.hrId);
  const told = new Set<string>([self]);
  const fresh = (hrIds: readonly string[]): string[] => hrIds.map(keyOf).filter((hrId) => !told.has(hrId) && Boolean(told.add(hrId)));
  const groups = [
    { hrIds: fresh(audience.hr ?? []), href: HR_RECORDS_PATH },
    { hrIds: fresh(audience.qppv ? PV_TRAINING_EVIDENCE_HR_IDS : []), href: QPPV_RECORDS_PATH },
    { hrIds: fresh(audience.managers ?? []), href: "/employee-portals" },
  ].filter((group) => group.hrIds.length > 0);
  const others = groups.flatMap((group) => group.hrIds);

  const base = { eventType: notice.eventType, module: TRAINING_MODULE, priority: "normal" as const, subjectHrId: self };
  const shown = (words: Words, href: string, label: string, key: string) => ({
    ...base,
    ...words,
    actionUrl: href,
    channels: ["in_app" as const, "telegram" as const],
    metadata: { authorizedRecipient: true, idempotencyKey: key },
    telegram: { ctaLabel: label, ctaUrl: href },
  });

  const sends: (() => Promise<unknown>)[] = groups.map((group, index) => () => createSystemNotificationForRecipients(shown(notice.about, group.href, "Open Phoenix", `${notice.key}:copy-${index}`), group.hrIds));
  const { mine } = notice;
  if (mine) sends.unshift(() => createSystemNotificationForRecipients(shown(mine, notice.cta.href, notice.cta.label, `${notice.key}:own`), [self]));

  // To the person, everybody else in copy. With no mailbox yet, a new joiner's copy would open "Dear" to somebody else:
  // the email then goes to the others in their own words.
  const toPerson = Boolean(mine && person.workEmail);
  const words = toPerson && mine ? mine : notice.about;
  const readers = toPerson ? [self, ...others] : others;
  if (readers.length > 0) {
    const href = toPerson ? notice.cta.href : (groups[0]?.href ?? notice.cta.href);
    sends.push(() =>
      createSystemNotificationForRecipients(
        {
          ...base,
          ...words,
          // 🔴 NO `subjectHrId` on the email: one that names whom it is about also copies that person's direct manager
          // (enrichRecipientsWithManagerCc). The readers are the ones named here, and for somebody who reports to the CEO that
          // copy was the CEO's.
          subjectHrId: null,
          actionUrl: href,
          channels: ["email"],
          email: {
            ctaLabel: toPerson || !mine ? notice.cta.label : "Open Phoenix",
            includeHrInbox: false,
            subject: toPerson ? `${notice.about.title}` : words.title,
            summary: words.message,
            templateContext: { detailsTable: notice.table.html, detailsTableText: notice.table.text },
            templateKey: TRAINING_EMAIL_TEMPLATE,
            title: words.title,
          },
          metadata: { aboutHrId: self, authorizedRecipient: true, idempotencyKey: `${notice.key}:email` },
        },
        readers,
      ),
    );
  }

  let failed = 0;
  for (const send of sends) {
    try {
      await send();
    } catch (error) {
      failed += 1;
      logNotificationSendFailure(`training.${notice.eventType}`, error);
    }
  }
  return { failed };
}
