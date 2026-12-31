/**
 * The three runs of a day, 10:00, 14:00 and 18:00 Cairo (/api/cron/training-reminders): puts the new joiners on the course,
 * gives any certificate that is missing, reminds whoever is due (reminders.ts) and tells Human Resources who is late.
 * Also what the two buttons of the page tell people once the answer has gone.
 */
import { todayInCairo } from "@/lib/date-only";
import { hrIdsMatch } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";

import { PV_COURSE, type Course } from "./course";
import { monthOverNotice, quizResultNotice, reminderNotice, sendTrainingNotice, trainingHrRecipients, videoCompletedNotice } from "./notices";
import { reminderFor, runOfHour } from "./reminders";
import { enrolJoiners, giveMissingCertificates, isQuizOpen, loadCourseRecords, managersOf, markLateTold, openEnrolments, readPeople, type CourseRecord, type MyAttempt } from "./service";

async function recordOf(hrId: string, now: Date, course: Course): Promise<CourseRecord> {
  const record = (await loadCourseRecords(now, course)).find((one) => hrIdsMatch(one.hrId, hrId));
  if (!record) throw new Error("The training record of the person was not found.");
  return record;
}

export async function tellVideoCompleted(hrId: string, now: Date = new Date(), course: Course = PV_COURSE): Promise<void> {
  const [record, people, hr] = await Promise.all([recordOf(hrId, now, course), readPeople(), trainingHrRecipients()]);
  await sendTrainingNotice(videoCompletedNotice(record, course), people.find(hrId)!, { hr, qppv: true });
}

export async function tellQuizResult(hrId: string, attempt: MyAttempt, now: Date = new Date(), course: Course = PV_COURSE): Promise<void> {
  const [record, people, hr] = await Promise.all([recordOf(hrId, now, course), readPeople(), trainingHrRecipients()]);
  await sendTrainingNotice(quizResultNotice(record, attempt, course), people.find(hrId)!, { hr, qppv: true });
}

const cairoHour = (now: Date): number => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", numberingSystem: "latn", timeZone: "Africa/Cairo" }).format(now));

export type TrainingRunResult = { certificates: number; enrolled: number; failed: number; late: number; open: number; ran: boolean; reminded: number };

export async function runTrainingReminders(now: Date = new Date(), course: Course = PV_COURSE): Promise<TrainingRunResult> {
  const result: TrainingRunResult = { certificates: 0, enrolled: 0, failed: 0, late: 0, open: 0, ran: false, reminded: 0 };
  const run = runOfHour(cairoHour(now));
  const today = todayInCairo(now);
  if (run === null || today < course.joinedFrom) return result;
  result.ran = true;

  const people = await readPeople();
  result.enrolled = await enrolJoiners(people.all, now, course);
  result.certificates = await giveMissingCertificates(course);
  const open = (await openEnrolments(course)).filter((row) => people.find(row.hr_id)?.isActive);
  result.open = open.length;
  if (open.length === 0) return result;

  const [records, hr, quizOpen] = await Promise.all([loadCourseRecords(now, course), trainingHrRecipients(), isQuizOpen(course)]);
  for (const row of open) {
    const reminder = reminderFor({ dueOn: row.due_on, firstSeen: todayInCairo(new Date(row.created_at)), run, today });
    const person = people.find(row.hr_id);
    const record = records.find((one) => hrIdsMatch(one.hrId, row.hr_id));
    if (!reminder || !person || !record) continue;
    if (row.video_completed_at && !quizOpen) continue;
    try {
      const managers = managersOf(person, people.find);
      if (reminder.kind === "late" && !row.late_told_at) {
        const names = managers.flatMap((hrId) => people.find(hrId)?.name ?? []);
        const { failed } = await sendTrainingNotice(monthOverNotice(record, names, course), person, { hr });
        result.failed += failed;
        // Marked only once it went: a failure is told again tomorrow, under the same key.
        if (failed === 0) await markLateTold(row.id, now);
        result.late += 1;
      }
      result.failed += (await sendTrainingNotice(reminderNotice(record, reminder, today, run, course), person, { managers })).failed;
      result.reminded += 1;
    } catch (error) {
      result.failed += 1;
      logError("A training reminder did not go", { error, labels: { event: "training_reminder_failed" } });
    }
  }
  return result;
}
