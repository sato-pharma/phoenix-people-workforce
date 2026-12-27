/**
 * TRAINING COURSES: a video in parts, a quiz, a certificate. The first is the QPPV's pharmacovigilance course (owner, 27 Dec
 * 2026: everybody who joins from 1 January 2027 finishes it within the first month). Product knowledge, selling skills and
 * Phoenix's own guides come later, on his word: each will be another entry here, on the same tables.
 *
 * CLIENT-SAFE: no database and no server-only module. The questions are NOT here, and neither are their answers: this
 * repository is public. They live in `training_questions` (service.ts).
 */
import { addDaysToDateOnly } from "@/lib/date-only";

export type CoursePart = {
  no: number;
  title: string;
  /** What the part covers, in one line. */
  about: string;
  /** The length of the file, in seconds. */
  seconds: number;
  /** Its name in the private bucket `training-videos`. */
  file: string;
};

export type Course = {
  key: string;
  title: string;
  /** The department it comes from. A person's name is never written here: this repository is public. */
  by: string;
  parts: readonly CoursePart[];
  /** The quiz opens to people only once this many questions are in. */
  questions: number;
  /** In percent: AEGIS's own pass mark, so a pass here is a pass there. */
  passMark: number;
  /** Whoever joined on this day or later takes it. */
  joinedFrom: string;
};

export const PV_COURSE: Course = {
  key: "pv-introduction",
  title: "Pharmacovigilance training",
  by: "Pharmacovigilance",
  parts: [
    { no: 1, title: "What pharmacovigilance is", about: "Clinical trials, the thalidomide tragedy, and why we report.", seconds: 525.6, file: "pv-introduction/part-1.mp4" },
    { no: 2, title: "How to report", about: "Who reports, what, when and how, and what makes a report valid.", seconds: 441, file: "pv-introduction/part-2.mp4" },
    { no: 3, title: "After the report, and medical inquiries", about: "What comes of a report, medical inquiries, and who to contact.", seconds: 555.2, file: "pv-introduction/part-3.mp4" },
  ],
  questions: 5,
  passMark: 80,
  joinedFrom: "2027-01-01",
};

export const TRAINING_VIDEO_BUCKET = "training-videos";
export const MY_TRAINING_PATH = "/employee-portals/my-training";

export const courseSeconds = (course: Course = PV_COURSE): number => course.parts.reduce((sum, part) => sum + part.seconds, 0);
export const courseMinutes = (course: Course = PV_COURSE): number => Math.round(courseSeconds(course) / 60);

/** The date part of a hire date, whether it came as a day or as a moment. */
const dayOf = (value: string | null | undefined): string | null => /^\d{4}-\d{2}-\d{2}/.exec(value ?? "")?.[0] ?? null;

/** Whether somebody who joined on this day takes the course. No date on file is no answer, so it is no. */
export function takesCourse(hireDate: string | null | undefined, course: Course = PV_COURSE): boolean {
  const day = dayOf(hireDate);
  return day !== null && day >= course.joinedFrom;
}

/** Somebody whose record was opened late still gets this many days, the day it was opened included. */
export const LEAST_DAYS = 7;

/** The last day of the first month: joined on 1 January, 31 January; joined on 15 January, 14 February; on 31 January, 28 February. */
export function lastDayOfFirstMonth(from: string): string {
  const [year, month, day] = from.split("-").map(Number);
  const daysNext = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const sameDay = new Date(Date.UTC(year, month, Math.min(day, daysNext))).toISOString().slice(0, 10);
  return day > daysNext ? sameDay : addDaysToDateOnly(sameDay, -1)!;
}

/** The person's month: from the day they joined, never less than LEAST_DAYS from the day Phoenix first saw them. */
export function courseMonth(hireDate: string, today: string): { startsOn: string; dueOn: string } {
  const startsOn = dayOf(hireDate)!;
  const month = lastDayOfFirstMonth(startsOn);
  const least = addDaysToDateOnly(today, LEAST_DAYS - 1)!;
  return { startsOn, dueOn: month > least ? month : least };
}
