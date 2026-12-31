/**
 * One pass of the new-hire mailbox robot: queue → gates → console → who was invited, and when.
 *
 * ─────────────────────────────────────────────────────────────────────────────────────────────────
 * THE ORDER OF REFUSALS IS THE DESIGN. Creating a mailbox consumes a seat, makes a live account and
 * emails its password to somebody outside the company, so everything that can be decided from
 * Phoenix's own data is decided BEFORE a browser is launched:
 *
 *   1. not enabled              → read nothing, launch nothing
 *   2. the gates, per candidate → `evaluateProvisionSafety`, against the register and the employee
 *                                 record. An address anybody else holds, a hire already invited and a
 *                                 hire with no personal email never reach the console.
 *   3. the per-run cap          → a runaway creates accounts, which cost money and seats. A hire
 *                                 whose mailbox is already in use takes no slot: nothing was created,
 *                                 so the run moves on to the next allowed hire (see "AN EXISTING
 *                                 MAILBOX TAKES NO SLOT" below).
 *
 * Only then does a driver appear, and on a dry run it is the one that touches nothing.
 *
 * WHAT IT NO LONGER ASKS FOR (owner, 31 Dec 2026). Phoenix used to have the invitation sent to an
 * inbox of its own, read the password out of it, set a company password and mint an app password. The
 * invitation goes to the person now and they choose their own password, so a pass needs neither the
 * company password nor that inbox, and neither one stops it.
 *
 * 🔴 PARTIAL SUCCESS IS NOT SUCCESS. A mailbox that was made while its invitation could not be proved,
 * or could not be written down, is counted `partial` and never recorded as invited. The next morning's
 * run finds it Pending, reads where its invitation went, and either writes that down or sends it.
 *
 * 🔴 AND A DRY RUN STORES NOTHING. It reports the plan.
 */

import { logError, logInfo } from "@/lib/observability/log";
import { rotateForToday } from "@/lib/turbify/daily-window";

import { createDryRunJoinerDriver, type InvitedMailbox, type JoinerConsoleDriver } from "./driver";
import { TurbifyJoinerStepError } from "./turbify-joiner";
import {
  ROBOT_DEFAULT_MAX_CREATES_PER_RUN,
  ROBOT_MAX_CONSOLE_LOOKUPS_PER_RUN,
  evaluateProvisionSafety,
  isQuietRefusal,
  normalizeRunLimit,
  type ProvisionEmployeeFacts,
  type ProvisionRefusal,
  type ProvisionTaskFacts,
} from "./safety";

/** One row the robot might act on, with everything the gates need, resolved by the caller. */
export type JoinerCandidate = {
  employee: ProvisionEmployeeFacts;
  task: ProvisionTaskFacts;
  /** Who else holds or claims this address, or null when it is genuinely free. */
  addressHeldBy: string | null;
};

type JoinerOutcome = {
  hrId: string;
  displayName: string;
  address: string | null;
  status: "invited" | "partial" | "refused" | "deferred" | "exists" | "failed";
  /** Where the invitation went, on an `invited` outcome. */
  invitedTo?: string;
  /** The gate that refused it, when one did. */
  refusal?: ProvisionRefusal;
  detail?: string;
};

export type JoinerRunResult = {
  enabled: boolean;
  dryRun: boolean;
  /** Candidates the gates were run against. */
  considered: number;
  /** The mailbox is there, its invitation is proved sent to the person, and that is written down. */
  invited: number;
  /** The mailbox was made but its invitation could not be proved or written down. */
  partial: number;
  /** A gate said no, for a reason worth reading. */
  refused: number;
  /** A gate said no for ordinary reasons — already done, not needed, too early. */
  deferred: number;
  /**
   * The console showed the mailbox already IN USE, so nothing was created and nobody was invited.
   * Never counted in `failed`: the robot read the console correctly and declined.
   */
  existing: number;
  /** The console failed in a way that is not a gate, and is not an existing mailbox. */
  failed: number;
  /** Set when the whole pass refused before touching anything. */
  blocked: string | null;
  outcomes: JoinerOutcome[];
};

/** Everything the runner touches that is not pure logic, injected so this is provable. */
export type JoinerRunnerDeps = {
  loadCandidates: () => Promise<readonly JoinerCandidate[]>;
  /**
   * Write down that this hire was invited, and where. Called ONLY once the console has shown the
   * invitation went there, and never on a dry run.
   */
  recordInvitation: (input: { hrId: string; address: string; invitedTo: string }) => Promise<void>;
  today: () => string;
  /** Mailboxes the run may try to create. Defaults to ROBOT_DEFAULT_MAX_CREATES_PER_RUN (3). */
  maxPerRun?: number;
  /** Hires the run may look up in the console at all. Defaults to ROBOT_MAX_CONSOLE_LOOKUPS_PER_RUN. */
  maxLookupsPerRun?: number;
};

function emptyResult(enabled: boolean, dryRun: boolean, blocked: string | null = null): JoinerRunResult {
  return {
    blocked, considered: 0, deferred: 0, dryRun, enabled, existing: 0, failed: 0, invited: 0, outcomes: [],
    partial: 0, refused: 0,
  };
}

/**
 * Run one pass.
 *
 * `driver` is supplied for a live run. On a dry run one is built here that touches nothing, so a
 * caller cannot accidentally hand a live driver to a dry run and have it act.
 */
export async function runTurbifyJoinerRobot(options: {
  enabled: boolean;
  dryRun: boolean;
  driver?: JoinerConsoleDriver;
  deps: JoinerRunnerDeps;
}): Promise<JoinerRunResult> {
  const { deps, dryRun, enabled } = options;
  if (!enabled) return emptyResult(false, dryRun);

  const candidates = await deps.loadCandidates();
  const result = emptyResult(true, dryRun);
  result.considered = candidates.length;

  // Gate 2 — the gates, before the browser. Allowed candidates are collected; refusals are recorded
  // and never reach the console.
  const allowed: Array<{ candidate: JoinerCandidate; address: string; inviteTo: string }> = [];
  for (const candidate of candidates) {
    const verdict = evaluateProvisionSafety({
      addressHeldBy: candidate.addressHeldBy,
      employee: candidate.employee,
      task: candidate.task,
      today: deps.today(),
    });
    if (verdict.allowed) {
      allowed.push({ address: verdict.address, candidate, inviteTo: verdict.inviteTo });
      continue;
    }
    const quiet = isQuietRefusal(verdict.refusal);
    if (quiet) result.deferred += 1;
    else result.refused += 1;
    result.outcomes.push({
      address: candidate.task.emailAddress,
      detail: verdict.detail,
      displayName: candidate.employee.displayName,
      hrId: candidate.employee.hrId,
      refusal: verdict.refusal,
      status: quiet ? "deferred" : "refused",
    });
  }

  // Gate 3 — the cap.
  //
  // 🔴 AN EXISTING MAILBOX TAKES NO SLOT. The cap used to be a `slice(0, 3)` over a stable order, and
  // `createMailbox` refuses a mailbox the console already holds (the `alreadyExists` throw, before
  // any create control is pressed). So the same three hires — CN-0009, AI-0026
  // and PD-0021, read in the production logs on 10 and 11 Nov 2026 — came first
  // every morning, were declined, and used up the whole run: the seven hires behind them were never
  // looked at. Now the slot is counted per hire the run actually tried to CREATE (invited,
  // partial or a real failure), and an already-exists hire hands its slot to the next allowed hire.
  // The cap of real create attempts is unchanged; `lookupLimit` bounds the read-only lookups.
  const createLimit = normalizeRunLimit(deps.maxPerRun ?? ROBOT_DEFAULT_MAX_CREATES_PER_RUN);
  const lookupLimit = normalizeRunLimit(deps.maxLookupsPerRun ?? ROBOT_MAX_CONSOLE_LOOKUPS_PER_RUN);
  if (allowed.length === 0 || createLimit === 0 || lookupLimit === 0) return result;

  const driver = dryRun ? createDryRunJoinerDriver() : options.driver;
  if (!driver) {
    result.blocked = "A live run was asked for without a console driver, so nothing was created.";
    return result;
  }

  // 🔴 THE LOOK-UP WINDOW MOVES THROUGH THE QUEUE, ONE WINDOW A DAY (5 Dec 2026). A hire whose mailbox
  // already exists hands its CREATE slot on, but still spends a look-up, and nothing remembers the
  // answer — so with more allowed hires than look-ups, the same first fifteen were looked up every
  // morning and everyone behind them waited for ever. That morning they were the two new mailboxes
  // and thirteen that already existed, which would have filled every look-up from then on. Each Cairo
  // day the window starts where the last one ended, so the whole queue is reached within
  // ceil(queue / look-ups) days; with a queue no longer than the window nothing moves.
  const lookupWindow = rotateForToday(allowed, lookupLimit, deps.today());

  try {
    await driver.signIn();

    let createSlotsTaken = 0;
    let lookups = 0;
    for (const { address, candidate, inviteTo } of lookupWindow) {
      if (createSlotsTaken >= createLimit || lookups >= lookupLimit) break;
      lookups += 1;
      // Every attempt takes a slot unless the console proves the mailbox already existed.
      let tookCreateSlot = true;
      const { displayName, hrId } = candidate.employee;
      const local = address.slice(0, address.indexOf("@"));
      let invited: InvitedMailbox | null = null;
      try {
        invited = await driver.createMailbox({ displayName, inviteTo, local });
        // A dry run proves the walk and stores nothing.
        if (!dryRun) await deps.recordInvitation({ address: invited.address, hrId, invitedTo: invited.invitedTo });
        result.invited += 1;
        result.outcomes.push({
          address: invited.address, displayName, hrId, invitedTo: invited.invitedTo, status: "invited",
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        // 🔴 The distinction that matters: did the mailbox get made? If it did, this is PARTIAL, and the
        // next run finishes it: a throw after the save means the row re-read showed the mailbox and only
        // its invitation could not be proved (`mailboxCreated`); a throw after `createMailbox` returned
        // means the invitation went and only writing that down failed.
        const partial = invited !== null || (error instanceof TurbifyJoinerStepError && error.mailboxCreated);
        // 🔴 AN EXISTING MAILBOX IS NOT A FAILURE, IN THE COUNT AS WELL AS IN THE LOG. Until 4 Dec 2026
        // it was logged at INFO (below) but still counted in `failed`, so the first run after the
        // robots' heartbeat began reading `failed` (robots-run-verdict.ts) went red on eleven hires
        // whose mailboxes were simply already there: 11 `new_hire_robot_exists`, `failed: 11`, nothing
        // wrong in the console. `failed` now means a real console failure and nothing else.
        const expectedExists =
          !partial && error instanceof TurbifyJoinerStepError && error.alreadyExists;
        if (partial) result.partial += 1;
        else if (expectedExists) result.existing += 1;
        else result.failed += 1;
        result.outcomes.push({
          address: invited?.address ?? address,
          detail: partial
            ? `The mailbox was created but the run did not finish, so the next run checks its invitation: ${detail}`
            : detail,
          displayName,
          hrId,
          status: partial ? "partial" : expectedExists ? "exists" : "failed",
        });
        // 🔴 THE ONE EXPECTED FAILURE IS NOT LOGGED AT ERROR. When `createMailbox` finds the mailbox
        // already exists in Turbify it throws with `alreadyExists`, and that is not a console failure
        // — the robot read the console correctly and declined. The task stays OPEN and surfaced on
        // the New Hire Mailboxes card (adoption never runs on a sweep), so writing the same row to
        // app_error_events every daily sweep was pure duplication that buried genuinely-new failures. It logs at INFO instead, searchable via
        // `event=new_hire_robot_exists` — the identical treatment the outstation auto-release gives
        // its expected "awaiting a decision" skip (#5453). Every OTHER failure, partial or not, is a
        // real console problem and stays at ERROR. A partial can never be this case: `createMailbox`
        // throws its existence refusal before `invited` is ever set, so `partial` is always false
        // here — the `!partial` guard only makes that explicit.
        if (expectedExists) {
          // Nothing was created, so the slot goes to the next allowed hire.
          tookCreateSlot = false;
          logInfo("New hire mailbox robot skipped a mailbox that already exists in Turbify", {
            labels: { event: "new_hire_robot_exists", hrId },
          });
        } else {
          logError("New hire mailbox robot could not finish a mailbox", {
            error: error instanceof Error ? error : new Error(detail),
            labels: { event: partial ? "new_hire_robot_partial" : "new_hire_robot_failed", hrId },
          });
        }
      }
      if (tookCreateSlot) createSlotsTaken += 1;
    }
  } finally {
    await driver.close().catch(() => {});
  }

  if (result.invited > 0 || result.partial > 0) {
    logInfo("New hire mailbox robot ran", {
      labels: {
        dryRun,
        event: "new_hire_robot_run",
        invited: result.invited,
        partial: result.partial,
        refused: result.refused,
      },
    });
  }
  return result;
}
