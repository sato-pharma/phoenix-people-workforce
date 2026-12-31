/**
 * WHEN SOMEBODY IS REMINDED (owner, 27 Dec 2026). Pure.
 *
 *  - Once a week from the day they join.
 *  - In the last week of the month, once a day. In its last three days, three times a day.
 *  - After the month, once a day until they finish; Human Resources is told once, to start a written warning. The salary is
 *    paid on time: Labour Law 14 of 2025, Article 108, forbids holding it.
 *  - Every reminder is copied to the managers above them, up to and including the National Sales Manager.
 */
import { parseDateOnly } from "@/lib/date-only";

/** The three runs of a day, on the hour in Cairo. The first is the only one on an ordinary day. */
export const REMINDER_HOURS = [10, 14, 18] as const;
export type ReminderRun = 0 | 1 | 2;

export type ReminderKind = "start" | "week" | "last_week" | "last_days" | "late";
export type Reminder = { kind: ReminderKind; daysLeft: number };

const DAY_MS = 86_400_000;
export const daysFromTo = (from: string, to: string): number => Math.round((parseDateOnly(to)!.getTime() - parseDateOnly(from)!.getTime()) / DAY_MS);

/** What this run owes this person, or null. `firstSeen` is the day Phoenix opened the course for them. */
export function reminderFor(input: { dueOn: string; firstSeen: string; run: ReminderRun; today: string }): Reminder | null {
  const { dueOn, firstSeen, run, today } = input;
  // 0 on the last day itself.
  const daysLeft = daysFromTo(today, dueOn);
  if (daysLeft >= 0 && daysLeft <= 2) return { daysLeft, kind: "last_days" };
  if (run !== 0) return null;
  if (daysLeft < 0) return { daysLeft, kind: "late" };
  if (daysLeft <= 6) return { daysLeft, kind: "last_week" };
  const since = daysFromTo(firstSeen, today);
  if (since === 0) return { daysLeft, kind: "start" };
  return since > 0 && since % 7 === 0 ? { daysLeft, kind: "week" } : null;
}

/** The run an hour of the Cairo clock belongs to. A run fired late still counts as its own; before 10:00 there is none. */
export function runOfHour(hour: number): ReminderRun | null {
  if (hour < REMINDER_HOURS[0]) return null;
  if (hour < REMINDER_HOURS[1]) return 0;
  return hour < REMINDER_HOURS[2] ? 1 : 2;
}

export type ChainPerson = { hrId: string; jobTitle: string | null; managerHrId: string | null };

/**
 * The managers a reminder is copied to: up the line from the person, the National Sales Manager being the last. With no
 * National Sales Manager above them (an office seat), their manager and that manager's manager. Never the CEO: he is above
 * everybody, and three reminders a day about somebody else's training are not for him.
 */
export function managersAbove(person: ChainPerson, find: (hrId: string) => ChainPerson | null): string[] {
  const chain: ChainPerson[] = [];
  let at = person.managerHrId;
  while (at && chain.length < 8) {
    const manager = find(at);
    if (!manager || manager.jobTitle?.trim().toUpperCase() === "CEO" || chain.some((one) => one.hrId === manager.hrId) || manager.hrId === person.hrId) break;
    chain.push(manager);
    at = manager.managerHrId;
  }
  const national = chain.findIndex((one) => /^national sales manager$/i.test(one.jobTitle?.trim() ?? ""));
  return (national >= 0 ? chain.slice(0, national + 1) : chain.slice(0, 2)).map((one) => one.hrId);
}
