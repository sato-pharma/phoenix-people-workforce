/**
 * The Turbify revocation robot — the run itself.
 *
 * WHAT THIS CHANGES ABOUT THE REGISTER. Every row in `mailbox_offboarding_tasks` until now has been
 * an ATTESTATION: a named admin said they reset a password, and the actor columns exist so that
 * "said" stays visible. A robot row is the first OBSERVATION in this table — the console was driven
 * and it confirmed. That is a stronger claim, so it is recorded under its own actor
 * (`system:turbify-robot`) and never blended with a person's. A reader can always tell which kind
 * of evidence a row holds.
 *
 * IT RESETS, AND THAT IS ALL IT DOES. The owner's rule is "reset now, delete after N days":
 *
 *   RESET  — done here as soon as a leaver is overdue. Blocks web login and any new device
 *            immediately. Reversible, so it is the safe thing to do the moment someone leaves. The row
 *            goes to `in_progress`; the daily sweep keeps alerting, because a reset alone is NOT the
 *            closed door (Yahoo app passwords on already-configured phones survive it).
 *   DELETE — never done here. 30 days after the reset the mailbox is counted as due, and the website
 *            names it to the owner, who deletes it (src/lib/turbify/mailboxes-due-for-deletion.ts).
 *
 * WHAT IS DUE is decided entirely by safety.ts (`decideRobotAction`), re-reading the live employee
 * master every run. This file drives a browser and writes what it saw; it decides nothing about who
 * is a leaver or when the grace is up.
 */

import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import {
  getEmployeeDirectoryRows,
  isActiveLifecycleStatus,
} from "@/lib/employees/employee-directory";
import { logError } from "@/lib/observability/log";
import {
  getMailboxOffboardingDashboardData,
  recordMailboxOffboardingStep,
} from "@/lib/mailbox-offboarding/service";
import type { MailboxOffboardingTask, MailboxTaskStatus } from "@/lib/mailbox-offboarding/types";
import { rotateForToday } from "@/lib/turbify/daily-window";

import { createDryRunDriver, NothingToResetError, type TurbifyConsoleDriver } from "./driver";
import {
  decideRobotAction,
  ROBOT_ACTOR,
  ROBOT_DEFAULT_MAX_PER_RUN,
  ROBOT_MAX_LOOKUPS_PER_RUN,
  type RobotEmployeeFacts,
  type RobotRefusal,
} from "./safety";

// Re-exported for the cron route and older imports; the constant now lives in the pure safety
// module because the deletion list there depends on it.
export { ROBOT_ACTOR } from "./safety";

export type RobotOutcome = {
  employeeName: string;
  workEmail: string;
  taskId: string;
  result: "reset" | "refused" | "failed" | "never_activated" | "not_in_turbify";
  /** Present on a refusal — which gate said no. */
  refusal: RobotRefusal | null;
  detail: string;
};

export type RobotRunResult = {
  dryRun: boolean;
  enabled: boolean;
  considered: number;
  /** Tasks eligible for a reset this run, before the per-run cap. */
  resetDue: number;
  /** Reset by the robot and the grace is up. The website names them to the owner; nothing is done here. */
  dueForDeletion: number;
  /** Eligible tasks the per-run cap held back — picked up next run. */
  deferred: number;
  /** Reset by the robot, grace not yet elapsed. A quiet, expected state; counted for visibility. */
  awaitingGrace: number;
  /** Resets actually performed. */
  reset: number;
  /** Looked up in the console and found with no password to reset. Listed in `outcomes`, never a failure. */
  nothingToReset: number;
  /** Real blocks a person should read (excludes the quiet skips). */
  refused: number;
  failed: number;
  outcomes: RobotOutcome[];
};

export type RobotRunOptions = {
  /** Injected in tests and by the dry-run path; the cron route builds the real one. */
  driver?: TurbifyConsoleDriver;
  dryRun?: boolean;
  enabled?: boolean;
  /** Cap on resets per run. */
  maxPerRun?: number;
  /** Injected in tests so a run is reproducible without a clock. */
  todayIso?: string;
};

/**
 * How a reset is recorded. Injected so the run's decisions can be proven in a test without a
 * database — see tests/mailbox-offboarding-robot.test.ts.
 */
export type RobotResetRecorder = (taskId: string) => Promise<MailboxTaskStatus>;

/**
 * Reset ONE mailbox — console first, register second — and return the register's resulting status.
 *
 * Throws on any failure. The caller counts it and carries on; the task stays where it is and the
 * daily sweep keeps alerting on it. On a dry run it returns the status a reset WOULD produce without
 * recording anything.
 */
export async function resetAndRecord(input: {
  driver: TurbifyConsoleDriver;
  dryRun: boolean;
  record: RobotResetRecorder;
  task: Pick<MailboxOffboardingTask, "id" | "workEmail">;
}): Promise<MailboxTaskStatus> {
  const { driver, dryRun, record, task } = input;
  await driver.resetPassword(task.workEmail);
  return dryRun ? "in_progress" : record(task.id);
}

/**
 * Whose mailbox is looked up today, in order, from everyone who is due. `carryOutPlan` stops resetting at
 * the per-run cap; the rest of the list is there for the ones that turn out to have nothing to reset.
 *
 * A mailbox the console refuses stays due and stays at the front of the register, so the same few would
 * fill every run and nobody behind them would ever be reached. The window moves on each day, as the
 * new-hire robot's does.
 */
export function resetsForToday<T>(due: readonly T[], maxPerRun: number, todayIso: string): T[] {
  return rotateForToday(due, maxPerRun, todayIso).slice(0, maxPerRun > 0 ? ROBOT_MAX_LOOKUPS_PER_RUN : 0);
}

/**
 * Work through the plan on a signed-in console, one mailbox at a time. Never throws for one bad mailbox.
 *
 * `maxPerRun` counts resets and real failures only. In the first live run (24 Dec 2026) four of the five
 * places went to mailboxes with no password to reset, so one person was reset instead of five.
 */
export async function carryOutPlan(input: {
  driver: TurbifyConsoleDriver;
  dryRun: boolean;
  maxPerRun: number;
  /** Each mailbox's line is added here. */
  outcomes: RobotOutcome[];
  /** Whose password to reset, in order. */
  plan: ReadonlyArray<Pick<MailboxOffboardingTask, "employeeName" | "id" | "workEmail">>;
  record: RobotResetRecorder;
}) {
  const { driver, dryRun, maxPerRun, outcomes, plan, record } = input;
  let failed = 0;
  let lookedUp = 0;
  let nothingToReset = 0;
  let reset = 0;

  for (const task of plan) {
    if (reset + failed >= maxPerRun) break;
    lookedUp += 1;
    const line = { employeeName: task.employeeName, refusal: null, taskId: task.id, workEmail: task.workEmail };
    try {
      const status = await resetAndRecord({ driver, dryRun, record, task });
      reset += 1;
      outcomes.push({
        ...line,
        result: "reset",
        detail: dryRun
          ? "Would reset the password."
          : `Password reset; web login and new devices blocked. Register reads ${status}.`,
      });
    } catch (error) {
      if (error instanceof NothingToResetError) {
        // Read, and there is no password there to reset. It takes no place, and it is not an error.
        nothingToReset += 1;
        outcomes.push({ ...line, result: error.why, detail: error.message });
        continue;
      }
      failed += 1;
      const detail = error instanceof Error ? error.message : String(error);
      outcomes.push({ ...line, result: "failed", detail });
      logError("Turbify revocation robot failed on one mailbox", {
        error: error instanceof Error ? error : new Error(detail),
        labels: { event: "turbify_robot_step_failed", workEmail: task.workEmail },
      });
    }
  }

  return { failed, lookedUp, nothingToReset, reset };
}

function emptyResult(overrides: Partial<RobotRunResult>): RobotRunResult {
  return {
    dryRun: false,
    enabled: false,
    considered: 0,
    resetDue: 0,
    dueForDeletion: 0,
    deferred: 0,
    awaitingGrace: 0,
    reset: 0,
    nothingToReset: 0,
    refused: 0,
    failed: 0,
    outcomes: [],
    ...overrides,
  };
}

/** The live facts the gates need, shaped from the directory. The deletion list reads them the same way. */
export function toRobotFacts(
  rows: Array<{
    hrId: string;
    displayName: string;
    fullName: string;
    employmentStatus: string | null;
    lastWorkingDate: string | null;
    workEmail: string | null;
  }>,
): RobotEmployeeFacts[] {
  return rows.map((row) => ({
    hrId: row.hrId,
    displayName: row.displayName || row.fullName,
    employmentStatus: row.employmentStatus,
    lastWorkingDate: row.lastWorkingDate,
    workEmail: row.workEmail,
    // A NULL status normalises to "active" here, which is the safe direction: an unknown person
    // counts as a live holder of their address and therefore BLOCKS a revocation rather than
    // allowing one.
    isActive: isActiveLifecycleStatus(row.employmentStatus),
  }));
}

/** Record a reset under the robot actor. */
function recordReset(taskId: string): Promise<MailboxTaskStatus> {
  return recordMailboxOffboardingStep({ taskId, step: "password_reset" }, ROBOT_ACTOR);
}

/**
 * Run one pass.
 *
 * Never throws for a single bad mailbox: one failure must not cost the rest of the run, and a
 * thrown action deliberately leaves its task where it is so the daily sweep keeps alerting on it.
 */
export async function runTurbifyRevocationRobot(options: RobotRunOptions = {}): Promise<RobotRunResult> {
  const enabled = options.enabled ?? false;
  const dryRun = options.dryRun ?? false;
  const maxPerRun = options.maxPerRun ?? ROBOT_DEFAULT_MAX_PER_RUN;
  const todayIso = options.todayIso ?? currentCairoDateOnlyIso();

  if (!enabled) return emptyResult({ enabled: false, dryRun });

  const [dashboard, directoryRows] = await Promise.all([
    getMailboxOffboardingDashboardData(),
    getEmployeeDirectoryRows({ includeInactive: true }),
  ]);
  const directory = toRobotFacts(directoryRows);

  const outcomes: RobotOutcome[] = [];
  const resetQueue: MailboxOffboardingTask[] = [];
  let awaitingGrace = 0;
  let dueForDeletion = 0;

  for (const task of dashboard.tasks) {
    const decision = decideRobotAction({ directory, enabled, task, todayIso });
    if (decision.action === "reset") {
      resetQueue.push(task);
      continue;
    }

    // A null action carries a reason. Four of them are expected, quiet states — the register is
    // mostly `already_revoked`, and the other three are what a mailbox passes through once its
    // password is reset. Listing them would bury the refusals worth reading.
    const { refusal, detail } = decision;
    if (refusal === "awaiting_delete_grace") {
      awaitingGrace += 1;
      continue;
    }
    if (refusal === "due_for_deletion") {
      dueForDeletion += 1;
      continue;
    }
    if (refusal === "already_revoked" || refusal === "reset_not_by_robot") {
      continue;
    }
    outcomes.push({
      employeeName: task.employeeName,
      workEmail: task.workEmail,
      taskId: task.id,
      result: "refused",
      refusal,
      detail,
    });
  }

  const plan = resetsForToday(resetQueue, maxPerRun, todayIso);

  const driver = options.driver ?? (dryRun ? createDryRunDriver() : null);
  if (!driver) {
    throw new Error("The revocation robot was asked to run for real with no console driver.");
  }

  let reset = 0;
  let nothingToReset = 0;
  let lookedUp = 0;
  let failed = 0;

  if (plan.length > 0) {
    try {
      await driver.signIn();
    } catch (error) {
      // A failed sign-in fails the WHOLE run, loudly. The alternative — carrying on and having
      // every action quietly do nothing — would report a clean run against live mailboxes.
      await driver.close().catch(() => {});
      const detail = error instanceof Error ? error.message : String(error);
      logError("Turbify revocation robot could not sign in", {
        error: error instanceof Error ? error : new Error(detail),
        labels: { event: "turbify_robot_signin_failed" },
      });
      throw new Error(`The revocation robot could not sign in to the Turbify console: ${detail}`);
    }

    ({ failed, lookedUp, nothingToReset, reset } = await carryOutPlan({
      driver, dryRun, maxPerRun, outcomes, plan, record: recordReset,
    }));

    await driver.close().catch(() => {});
  }

  return {
    dryRun,
    enabled,
    considered: dashboard.tasks.length,
    resetDue: resetQueue.length,
    dueForDeletion,
    deferred: resetQueue.length - lookedUp,
    awaitingGrace,
    reset,
    nothingToReset,
    refused: outcomes.filter((outcome) => outcome.result === "refused").length,
    failed,
    outcomes,
  };
}
