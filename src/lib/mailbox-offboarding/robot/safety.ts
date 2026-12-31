/**
 * The Turbify revocation robot — the gates that decide whether a mailbox may be touched at all.
 *
 * Everything here is PURE. No I/O, no clock reads beyond the one passed in, no Supabase. That is
 * deliberate: this file is the only thing standing between an automated browser and 173 live
 * company mailboxes, so every rule in it runs for real in tests/mailbox-offboarding-robot.test.ts
 * rather than being reasoned about.
 *
 * WHY GATES AT ALL, when the register already decided who is a leaver. Because the register's
 * decision is a SNAPSHOT taken when the task opened, and three known facts in this system can make
 * that snapshot wrong by the time a robot acts on it:
 *
 *   1. `last_working_date` is a COPY, not an observation — the exit form writes one typed date into
 *      all four date columns. A typo there is invisible and the register believes it.
 *   2. A resigned person's CRM slot and address are legitimately REUSED for a new hire. An address
 *      that belonged to a leaver last month can belong to a working employee today.
 *   3. A resignation can be reversed. The employee record is the live truth; the task row is not.
 *
 * A human in the control panel catches all three by recognising the name. A robot recognises
 * nothing, so it gets these gates instead.
 *
 * THE ORDER IS NOT ARBITRARY. `evaluateRevocationSafety` returns the FIRST failure, and the cheap
 * identity checks come before the expensive directory ones so a misconfigured run fails on the
 * kill switch rather than after reading the whole employee master.
 */

import { isCompanyAddress } from "@/lib/new-hire-mailbox/address";
import type { MailboxOffboardingTask } from "@/lib/mailbox-offboarding/types";
import { cairoDate } from "@/lib/format/cairo-datetime";

/**
 * The actor every robot write is recorded under.
 *
 * Lives in this pure module (not the runner) because the deletion list depends on it: only a mailbox
 * the ROBOT reset goes on that list. A person who reset a password may be managing the mailbox by hand
 * (forwarding, a retention hold), so it is never put forward for deletion.
 *
 * `system:` prefixed like the register's other automated actors (`system:resignation`,
 * `system:mailbox-sweep`), so the existing name-resolution renders it as itself rather than
 * pretending a person did it.
 */
export const ROBOT_ACTOR = "system:turbify-robot" as const;

/**
 * The employment statuses that still mean "this person has left".
 *
 * Kept identical to the register's own LEAVER_STATUSES rather than imported from it, because these
 * two lists answer different questions and must be free to diverge: the register asks "should a
 * task exist?", this asks "may a robot act?". If they ever need to differ, the safer one is here.
 */
const ROBOT_LEAVER_STATUSES = ["resigned", "terminated"] as const;

/**
 * How many whole days must have passed since the last working date before the robot will act.
 *
 * One day, not zero. A same-day revocation is exactly the shape a mistyped date produces, and the
 * cost of waiting one more day on a genuine leaver is small next to locking a working employee out
 * of their email. The daily sweep still alerts the whole time, so nothing goes quiet.
 */
export const ROBOT_MIN_DAYS_OVERDUE = 1;

/**
 * How many whole days must pass AFTER the robot reset the password before the mailbox is due for
 * deletion. The grace window the owner asked for: reset now, delete after N days.
 *
 * 🔴 "DUE" MEANS A PERSON IS TOLD. PHOENIX DELETES NO MAILBOX (owner, 23 Dec 2026: no automated deletion;
 * 24 Dec 2026: "Make it a list"). The Super Admin gets the names and deletes them himself:
 * src/lib/turbify/mailboxes-due-for-deletion.ts.
 *
 * 🔴 THE CLOCK STARTS AT THE RESET, NOT AT THE LAST WORKING DATE. A task can sit un-reset for
 * months (the register found 52 leavers on day one), so measuring the grace from the last working
 * date would put a long-idle mailbox on the list the same week it was reset — no real window for
 * anybody to object. Measuring from the reset guarantees the full N days, whatever the backlog.
 *
 * SEVEN DAYS, HIS CHOICE (24 Dec 2026; it was thirty). A reset does not disconnect a phone that is already
 * set up, and nothing but deleting the mailbox does (clear-app-passwords.ts), so every day here is a day a
 * leaver can still read company email. A week is what is left to notice a wrong reset or save an email:
 * Turbify's delete screen says it permanently deletes every message, and this company keeps no mail backup.
 */
export const ROBOT_MIN_DAYS_BEFORE_DELETE = 7;

/**
 * The most mailboxes one run may RESET.
 *
 * A cap is the difference between a bug that damages five mailboxes and one that damages every
 * mailbox the company has. Five clears the current backlog of 13 in three runs while keeping the
 * blast radius of an unnoticed defect small enough to undo by hand.
 */
export const ROBOT_DEFAULT_MAX_PER_RUN = 5;

/**
 * The most leavers one run may look up in the console, whatever it finds there. A mailbox with no password
 * to reset takes none of the places above, so this is what keeps a queue full of them from becoming
 * minutes of browsing. The new-hire robot has the same ceiling.
 */
export const ROBOT_MAX_LOOKUPS_PER_RUN = 15;

/** Why a task was refused. The runner reports these verbatim — they are read by a person. */
export type RobotRefusal =
  | "robot_disabled"
  | "already_revoked"
  | "kept_by_a_person"
  | "no_mailbox"
  | "not_a_company_address"
  | "employee_not_found"
  | "employee_not_a_leaver"
  | "no_last_working_date"
  | "too_recent"
  | "address_belongs_to_an_active_employee"
  | "address_held_by_more_than_one_person"
  | "address_not_on_the_employee_record"
  // The three below are NORMAL skips, not alarms: the robot has done its part, or a person has.
  | "reset_not_by_robot"
  | "awaiting_delete_grace"
  | "due_for_deletion";

export type RobotSafetyVerdict =
  | { allowed: true }
  | { allowed: false; refusal: RobotRefusal; detail: string };

/**
 * What the robot should do with one task this run. A reset is the only thing it does to a mailbox.
 *
 * `action` is null with the reason nothing is done. `reset_not_by_robot`, `awaiting_delete_grace` and
 * `due_for_deletion` are quiet, expected skips — the runner does not alarm on those; any other refusal
 * is a real block a person should read.
 */
export type RobotActionDecision =
  | { action: "reset" }
  | { action: null; refusal: RobotRefusal; detail: string };

/**
 * The live facts about one person, re-read at run time. Never the task row's snapshot.
 *
 * `workEmail` is the address currently on the EMPLOYEE record, which is not necessarily the address
 * on the task — and where they disagree, that disagreement is itself a reason to refuse.
 */
export type RobotEmployeeFacts = {
  hrId: string;
  displayName: string;
  employmentStatus: string | null;
  workEmail: string | null;
  isActive: boolean;
  /** The date on the EMPLOYEE record. HR can move it after the task was opened, and the task keeps the old one. */
  lastWorkingDate: string | null;
};

export type RobotSafetyInput = {
  /** Every employee, active and not — the only way to see an address that was recycled. */
  directory: RobotEmployeeFacts[];
  enabled: boolean;
  task: MailboxOffboardingTask;
  /** Cairo date-only ISO, passed in so the rule is testable without mocking a clock. */
  todayIso: string;
};

function lower(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase();
}

function isLeaverStatus(status: string | null): boolean {
  const value = lower(status);
  return (ROBOT_LEAVER_STATUSES as readonly string[]).includes(value);
}

/**
 * Whole days from `fromIso` to `toIso`, both date-only. Negative when `fromIso` is in the future.
 *
 * Date-only arithmetic on purpose: a timestamp would drag Cairo/UTC into a rule whose whole job is
 * to be obvious, and `last_working_date` is a date the moment it is typed.
 */
export function wholeDaysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return Number.NaN;
  return Math.floor((to - from) / 86_400_000);
}

/**
 * May the robot revoke this mailbox?
 *
 * Returns the FIRST failing gate, so the caller reports one comprehensible reason rather than a
 * list. Every refusal is safe to repeat: nothing here mutates, and a task refused today is simply
 * looked at again tomorrow.
 */
export function evaluateRevocationSafety(input: RobotSafetyInput): RobotSafetyVerdict {
  const { directory, enabled, task, todayIso } = input;

  // G1 — the kill switch. Checked first so a disabled robot never reads anything.
  if (!enabled) {
    return { allowed: false, refusal: "robot_disabled", detail: "The revocation robot is switched off." };
  }

  // G2 — the register has already closed this row. `not_applicable` is a human's written decision
  // and a robot must never reopen or re-act on one.
  if (task.status === "revoked" || task.status === "not_applicable") {
    return {
      allowed: false,
      refusal: "already_revoked",
      detail: `This mailbox is already recorded as ${task.status.replace("_", " ")}.`,
    };
  }

  // G2b — a person recorded what happens to this mailbox (left running, forwarded). Somebody may be
  // using it, so it is neither reset nor put forward for deletion.
  if (task.disposition) {
    return {
      allowed: false,
      refusal: "kept_by_a_person",
      detail: `${task.employeeName}'s mailbox is recorded as ${task.disposition}, which a person decided, so the robot leaves it alone.`,
    };
  }

  // G3 — there must be an address, and it must be one Turbify actually hosts for this company.
  // Without this the driver could be pointed at any string the register happens to hold.
  const address = lower(task.workEmail);
  if (!address) {
    return { allowed: false, refusal: "no_mailbox", detail: "This task carries no mailbox address." };
  }
  if (!isCompanyAddress(address)) {
    return {
      allowed: false,
      refusal: "not_a_company_address",
      detail: `${address} is not a company mailbox, so the robot will not touch it.`,
    };
  }

  // G4 — the person must still exist on the employee master. A task whose employee has been deleted
  // is a data question for a person, not something to act on.
  const employee = directory.find((row) => lower(row.hrId) === lower(task.employeeHrId));
  if (!employee) {
    return {
      allowed: false,
      refusal: "employee_not_found",
      detail: `${task.employeeName} is no longer on the employee master.`,
    };
  }

  // G5 — THE LIVE STATUS, not the snapshot. A reversed resignation lands here, and this is the gate
  // that catches it. Read from the employee record every run; the task row is never trusted for it.
  if (!isLeaverStatus(employee.employmentStatus)) {
    return {
      allowed: false,
      refusal: "employee_not_a_leaver",
      detail: `${employee.displayName} is currently ${employee.employmentStatus ?? "unknown"} on the employee master, not a leaver.`,
    };
  }

  // G6 — the date must have passed, by a margin. See ROBOT_MIN_DAYS_OVERDUE for why not zero.
  // The LATER of the task's date and the employee record's: an exit is filed in advance, so somebody whose
  // notice HR extended is already "resigned" here, still at work, and still on the task's first date.
  if (!task.lastWorkingDate || !employee.lastWorkingDate) {
    return {
      allowed: false,
      refusal: "no_last_working_date",
      detail: `${employee.displayName} has no last working date recorded.`,
    };
  }
  const daysSince = Math.min(
    wholeDaysBetween(task.lastWorkingDate, todayIso),
    wholeDaysBetween(employee.lastWorkingDate, todayIso),
  );
  if (!Number.isFinite(daysSince) || daysSince < ROBOT_MIN_DAYS_OVERDUE) {
    return {
      allowed: false,
      refusal: "too_recent",
      detail: `${employee.displayName}'s last working date is ${cairoDate(employee.lastWorkingDate)} on the employee master and ${cairoDate(task.lastWorkingDate)} on this task; the robot waits ${ROBOT_MIN_DAYS_OVERDUE} full day after the later one.`,
    };
  }

  // G7 — THE GATE THAT MATTERS MOST. A resigned person's address is legitimately reused for a new
  // hire in this company, so an address on a leaver's task can belong to somebody who is working
  // today. Revoking it would lock a working employee out of their email with no warning.
  //
  // Checked against ACTIVE holders other than this person: the leaver holding their own address is
  // the normal case and must not refuse.
  const activeHolder = directory.find(
    (row) => row.isActive && lower(row.workEmail) === address && lower(row.hrId) !== lower(employee.hrId),
  );
  if (activeHolder) {
    return {
      allowed: false,
      refusal: "address_belongs_to_an_active_employee",
      detail: `${address} is the work email of ${activeHolder.displayName}, who is still active. The robot will not touch it.`,
    };
  }

  // G8 — and if two records hold the address at all, a person decides which is which. This is
  // narrower than G7 on purpose: G7 catches the dangerous case, this catches the ambiguous one.
  const holders = directory.filter((row) => lower(row.workEmail) === address);
  if (holders.length > 1) {
    return {
      allowed: false,
      refusal: "address_held_by_more_than_one_person",
      detail: `${address} appears on ${holders.length} employee records, so a person should decide this one.`,
    };
  }

  // G9 — and the leaver's own record must still carry this address. If HR corrected it since the task
  // opened, the task names a mailbox nobody has checked.
  if (lower(employee.workEmail) !== address) {
    return {
      allowed: false,
      refusal: "address_not_on_the_employee_record",
      detail: `This task names ${address}, but ${employee.displayName}'s record now carries ${employee.workEmail || "no address"}, so a person should decide this one.`,
    };
  }

  return { allowed: true };
}

/** The date-only part of a timestamp ISO, for day arithmetic. Empty string when unparseable. */
function dateOnly(iso: string | null): string {
  if (!iso) return "";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim());
  return match ? match[1] : "";
}

/**
 * Decide what the robot should do to this task this run: reset it, or nothing.
 *
 * Layered on top of `evaluateRevocationSafety` so the base gates run FIRST, for the deletion list as
 * well as for a reset — the address, the live leaver status and the recycled-address check all run
 * again after the wait, because by then the address could have been handed to a new hire. A list that
 * skipped them would ask the owner to delete a working employee's mailbox.
 *
 * Once the base gates pass:
 *   - password not yet reset            → RESET is due.
 *   - reset, but not BY the robot        → skip (`reset_not_by_robot`). A person reset it; a person
 *                                          decides what happens to it.
 *   - reset by the robot, grace not up   → skip (`awaiting_delete_grace`). Normal waiting.
 *   - reset by the robot, grace elapsed  → skip (`due_for_deletion`). It goes on the owner's list.
 */
export function decideRobotAction(input: RobotSafetyInput): RobotActionDecision {
  const base = evaluateRevocationSafety(input);
  if (!base.allowed) return { action: null, refusal: base.refusal, detail: base.detail };

  const { task, todayIso } = input;

  if (!task.passwordResetAt) return { action: "reset" };

  if (task.passwordResetBy !== ROBOT_ACTOR) {
    return {
      action: null,
      refusal: "reset_not_by_robot",
      detail: `${task.employeeName}'s password was reset by ${task.passwordResetByName ?? task.passwordResetBy ?? "a person"}, not the robot, so what happens to the mailbox is left to them.`,
    };
  }

  const resetDate = dateOnly(task.passwordResetAt);
  const daysSinceReset = wholeDaysBetween(resetDate, todayIso);
  if (!Number.isFinite(daysSinceReset) || daysSinceReset < ROBOT_MIN_DAYS_BEFORE_DELETE) {
    return {
      action: null,
      refusal: "awaiting_delete_grace",
      detail: `${task.employeeName}'s mailbox was reset on ${resetDate || "an unknown date"}; it is due for deletion ${ROBOT_MIN_DAYS_BEFORE_DELETE} days after the reset.`,
    };
  }

  return {
    action: null,
    refusal: "due_for_deletion",
    detail: `${task.employeeName}'s mailbox was reset on ${resetDate} and is due for deletion, by a person, in Turbify.`,
  };
}
