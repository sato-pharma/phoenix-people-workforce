/**
 * The new-hire mailbox robot's runner and sweep wiring — what this file protects.
 *
 * Creating a mailbox consumes a seat, makes a live account in the company domain and emails its only
 * password to somebody outside the company. So the order of refusals is the design, and three
 * properties are pinned here:
 *
 *   1. 🔴 The daily run takes ONE step per hire: make the mailbox and have it invited. It never sets a
 *      password, never mints one, and never resets anything. A hire with no personal email never
 *      reaches the console at all.
 *   2. 🔴 Partial success is never recorded as success. A mailbox whose invitation could not be proved,
 *      or could not be written down, is not "invited", and the next run looks at it again.
 *   3. 🔴 A dry run stores nothing and the robot is OFF by default, so merging the wiring changes
 *      the sweep by nothing until somebody sets a flag deliberately.
 */

import assert from "node:assert/strict";

import { createDryRunJoinerDriver, type JoinerConsoleDriver } from "../src/lib/new-hire-mailbox/robot/driver.ts";
import {
  runTurbifyJoinerRobot,
  type JoinerCandidate,
  type JoinerRunnerDeps,
} from "../src/lib/new-hire-mailbox/robot/runner.ts";
import { orderForToday } from "../src/lib/new-hire-mailbox/robot/run-order.ts";
import { rotateForToday } from "../src/lib/turbify/daily-window.ts";
import { mailboxRobotsRunFailure } from "../src/lib/new-hire-mailbox/robot/robots-run-verdict.ts";
import { TurbifyJoinerStepError } from "../src/lib/new-hire-mailbox/robot/turbify-joiner.ts";
import {
  resolveJoinerSweepConfig,
  runJoinerSweepPass,
  type JoinerSweepDeps,
} from "../src/lib/new-hire-mailbox/robot/sweep-hook.ts";

const TODAY = "2026-10-02";
const PERSONAL = "mariam.test@example.com";

function candidate(overrides: Partial<JoinerCandidate> = {}): JoinerCandidate {
  return {
    addressHeldBy: null,
    employee: {
      displayName: "Mariam Hoseiny Ali",
      hireDate: "2026-10-05",
      hrId: "B-501",
      isActiveEmployee: true,
      personalEmail: PERSONAL,
      workEmail: null,
    },
    task: { emailAddress: "mariam.hoseiny@satopharma.com", invitedAt: null, status: "pending" },
    ...overrides,
  };
}

type Recorded = { hrId: string; address: string; invitedTo: string };

function deps(overrides: Partial<JoinerRunnerDeps> = {}): JoinerRunnerDeps & { recorded: Recorded[] } {
  const recorded: Recorded[] = [];
  return {
    loadCandidates: async () => [candidate()],
    recordInvitation: async (input) => { recorded.push(input); },
    recorded,
    today: () => TODAY,
    ...overrides,
  };
}

/** A driver that records its calls and can be told to fail at a chosen step. */
function spyDriver(failAt?: "createMailbox"): JoinerConsoleDriver & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async signIn() { calls.push("signIn"); },
    async createMailbox({ inviteTo, local }) {
      calls.push("createMailbox");
      if (failAt === "createMailbox") throw new Error("the create form had no submit button");
      return { address: `${local}@satopharma.com`, invitedTo: inviteTo };
    },
    // The adoption path's step. The joiner runner must NEVER call it — a new hire's mailbox does
    // not exist yet, so there is nothing to reset — and the call list below proves that.
    async resetAndCapture({ address }) {
      calls.push(`resetAndCapture:${address}`);
      return { address, oneTimePassword: "OTP-RESET" };
    },
    // Adoption's two last steps. A new hire chooses their own password, so the daily run calls neither.
    async setMailboxPassword() {
      calls.push("setMailboxPassword");
      return "done";
    },
    async generateAppPassword() {
      calls.push("generateAppPassword");
      return { appPassword: "APP-PASSWORD-TEST" };
    },
    // The read-only calibration step, which the joiner runner must NEVER call: it is a hand-run
    // read of a mailbox's own security page, and a sweep that reached it would sign into a live
    // mailbox every night. The whole-sequence assertion below is what proves it does not.
    async describeAppPasswords({ address }) {
      calls.push(`describeAppPasswords:${address}`);
      return { controls: [], observed: 0, reached: false, redacted: 0, why: "spy driver: nothing was read" };
    },
    // 🔴 THE MINT-AND-REMOVE REHEARSAL, WHICH NEITHER PATH MAY EVER REACH. It creates a real
    // credential on a real mailbox; a sweep or an adoption run that called it would mint one on
    // somebody's live mailbox. It is here only so this spy satisfies the driver contract, and the
    // whole-sequence call-list assertions below are what prove nothing calls it.
    async rehearseAppPasswordRemoval({ address }) {
      calls.push(`rehearseAppPasswordRemoval:${address}`);
      const nothing = { controls: [], observed: 0, reached: false, redacted: 0, why: "spy driver: nothing was read" };
      return {
        after: nothing, before: nothing, confirming: nothing, listed: nothing,
        minted: false, outstanding: false, removed: false,
        why: "spy driver: nothing was minted and nothing was removed",
      };
    },
    // The leaver register's read-only Edit-form capture. Neither path may reach it; it is here only
    // so this spy satisfies the driver contract, and the whole call lists below prove nothing calls it.
    async captureMailboxEditForm({ address }) {
      calls.push(`captureMailboxEditForm:${address}`);
      return {
        address, buttons: [], closed: null, controls: [], fields: [], headings: [], leftWith: null,
        namesAddress: null, observed: 0, reached: false, redacted: 0, scope: null, why: "spy driver: nothing was read",
      };
    },
    async close() { calls.push("close"); },
  };
}

export async function runNewHireMailboxRunnerTests(): Promise<void> {
  // ── off by default ───────────────────────────────────────────────────────────────────────────
  const off = await runTurbifyJoinerRobot({ deps: deps(), dryRun: true, enabled: false });
  assert.equal(off.enabled, false);
  assert.equal(off.considered, 0, "a disabled robot reads nothing");

  // 🔴 HEADLINE 1. One step per hire, to the person's own email, and what is written down is where
  // TURBIFY says it went.
  const liveDeps = deps();
  const liveDriver = spyDriver();
  const live = await runTurbifyJoinerRobot({ deps: liveDeps, driver: liveDriver, dryRun: false, enabled: true });
  assert.equal(live.invited, 1);
  assert.equal(live.partial, 0);
  assert.equal(live.failed, 0);
  assert.equal(
    liveDriver.calls.join(" > "), "signIn > createMailbox > close",
    "the daily run makes the mailbox and has it invited, sets no password, mints none, and always closes the browser",
  );
  assert.deepEqual(
    liveDeps.recorded, [{ address: "mariam.hoseiny@satopharma.com", hrId: "B-501", invitedTo: PERSONAL }],
    "one invitation, to the email on their own record",
  );
  assert.equal(live.outcomes[0].invitedTo, PERSONAL);

  // Nowhere to send the invitation: nothing is made, and the browser is not even opened.
  const nowhereDriver = spyDriver();
  const nowhere = await runTurbifyJoinerRobot({
    deps: deps({ loadCandidates: async () => [candidate({ employee: { ...candidate().employee, personalEmail: null } })] }),
    driver: nowhereDriver,
    dryRun: false,
    enabled: true,
  });
  assert.equal(nowhere.outcomes[0].refusal, "no_personal_email");
  assert.equal(nowhere.refused, 1, "it is reported, because somebody has to add the email");
  assert.deepEqual(nowhereDriver.calls, [], "a hire with no personal email never reaches the console");

  // Already invited: a finished job spends no look-up and no second email.
  const againDriver = spyDriver();
  const again = await runTurbifyJoinerRobot({
    deps: deps({ loadCandidates: async () => [candidate({ task: { ...candidate().task, invitedAt: "2026-10-01T06:20:00Z" } })] }),
    driver: againDriver,
    dryRun: false,
    enabled: true,
  });
  assert.equal(again.deferred, 1);
  assert.deepEqual(againDriver.calls, [], "nobody is invited twice");

  // 🔴 HEADLINE 2. The invitation went but writing it down failed: PARTIAL, never "invited".
  const realError = console.error;
  console.error = () => {};
  try {
    const unwritten = await runTurbifyJoinerRobot({
      deps: deps({ recordInvitation: async () => { throw new Error("the database did not answer"); } }),
      driver: spyDriver(),
      dryRun: false,
      enabled: true,
    });
    assert.equal(unwritten.partial, 1, "a mailbox whose invitation was not written down is partial");
    assert.equal(unwritten.invited, 0, "partial is never counted as invited");
    assert.match(unwritten.outcomes[0].detail ?? "", /the next run checks its invitation: the database did not answer/);
  } finally {
    console.error = realError;
  }

  // Failing BEFORE the mailbox exists is `failed`, not `partial` — nothing was created.
  const failedDeps = deps();
  const failed = await runTurbifyJoinerRobot({
    deps: failedDeps,
    driver: spyDriver("createMailbox"),
    dryRun: false,
    enabled: true,
  });
  assert.equal(failed.failed, 1);
  assert.equal(failed.partial, 0, "nothing was created, so this is not partial");
  assert.equal(failedDeps.recorded.length, 0);

  // 🔴 HEADLINE 3. A dry run walks the steps and stores NOTHING.
  const dryDeps = deps();
  const dry = await runTurbifyJoinerRobot({ deps: dryDeps, dryRun: true, enabled: true });
  assert.equal(dry.invited, 1, "a dry run reports what it would do");
  assert.equal(dryDeps.recorded.length, 0, "a dry run must store nothing");
  // A live driver handed to a dry run is ignored — the runner builds its own that touches nothing.
  const ignored = spyDriver();
  await runTurbifyJoinerRobot({ deps: deps(), driver: ignored, dryRun: true, enabled: true });
  assert.deepEqual(ignored.calls, [], "a dry run must not use a live driver even if given one");

  // ── the gates run BEFORE the console ─────────────────────────────────────────────────────────
  const heldDriver = spyDriver();
  const held = await runTurbifyJoinerRobot({
    deps: deps({ loadCandidates: async () => [candidate({ addressHeldBy: "Mariam Hoseiny Merna" })] }),
    driver: heldDriver,
    dryRun: false,
    enabled: true,
  });
  assert.equal(held.refused, 1);
  assert.equal(held.outcomes[0].refusal, "address_taken");
  assert.deepEqual(heldDriver.calls, [], "a refused candidate never reaches the console");

  // An ordinary refusal is deferred, not alarmed about.
  const doneAlready = await runTurbifyJoinerRobot({
    deps: deps({ loadCandidates: async () => [candidate({ task: { emailAddress: "x@satopharma.com", invitedAt: null, status: "connected" } })] }),
    driver: spyDriver(),
    dryRun: false,
    enabled: true,
  });
  assert.equal(doneAlready.deferred, 1);
  assert.equal(doneAlready.refused, 0);

  // The per-run cap bounds how many accounts one pass can create.
  const many = Array.from({ length: 9 }, (_, i) => candidate({
    employee: { ...candidate().employee, hrId: `B-${600 + i}` },
    task: { emailAddress: `person${i}@satopharma.com`, invitedAt: null, status: "pending" },
  }));
  const capped = await runTurbifyJoinerRobot({
    deps: deps({ loadCandidates: async () => many, maxPerRun: 2 }),
    driver: spyDriver(),
    dryRun: false,
    enabled: true,
  });
  assert.equal(capped.considered, 9);
  assert.equal(capped.invited, 2, "the cap bounds creations per run");

  // A live run with no driver creates nothing rather than falling back to one.
  const noDriver = await runTurbifyJoinerRobot({ deps: deps(), dryRun: false, enabled: true });
  assert.equal(noDriver.invited, 0);
  assert.match(noDriver.blocked ?? "", /without a console driver/);

  await runCreatedNotInvitedCases();
  await runLookupWindowCases();
  await runNewestFirstCases();

  // ── the sweep wiring ─────────────────────────────────────────────────────────────────────────
  // Off unless the flag is exactly "true"; dry run unless exactly "false".
  assert.deepEqual(resolveJoinerSweepConfig({}), { dryRun: true, enabled: false });
  assert.deepEqual(resolveJoinerSweepConfig({ PHOENIX_TURBIFY_JOINER_ENABLED: "TRUE" }), { dryRun: true, enabled: false });
  assert.deepEqual(resolveJoinerSweepConfig({ PHOENIX_TURBIFY_JOINER_ENABLED: "true" }), { dryRun: true, enabled: true });
  assert.deepEqual(
    resolveJoinerSweepConfig({ PHOENIX_TURBIFY_JOINER_DRY_RUN: "", PHOENIX_TURBIFY_JOINER_ENABLED: "true" }),
    { dryRun: true, enabled: true },
    "an empty dry-run value stays a dry run",
  );
  assert.deepEqual(
    resolveJoinerSweepConfig({ PHOENIX_TURBIFY_JOINER_DRY_RUN: "false", PHOENIX_TURBIFY_JOINER_ENABLED: "true" }),
    { dryRun: false, enabled: true },
  );

  function sweepDeps(config: { enabled: boolean; dryRun: boolean }, overrides: Partial<JoinerSweepDeps> = {}): JoinerSweepDeps & { built: number } {
    const state = { built: 0 };
    return {
      built: state.built,
      createDriver: async () => { state.built += 1; return spyDriver(); },
      resolveConfig: () => config,
      runnerDeps: () => deps(),
      runRobot: runTurbifyJoinerRobot,
      ...overrides,
      get builtCount() { return state.built; },
    } as JoinerSweepDeps & { built: number };
  }

  // Disabled: nothing ran, no driver built, and the sweep is unaffected.
  const disabled = await runJoinerSweepPass(sweepDeps({ dryRun: true, enabled: false }));
  assert.equal(disabled.ran, false);
  assert.equal(disabled.error, null);
  assert.equal(disabled.result, null);

  // Enabled + dry run: it runs and reports, and never builds a real driver.
  let built = 0;
  const dryPass = await runJoinerSweepPass({
    createDriver: async () => { built += 1; return spyDriver(); },
    resolveConfig: () => ({ dryRun: true, enabled: true }),
    runnerDeps: () => deps(),
    runRobot: runTurbifyJoinerRobot,
  });
  assert.equal(dryPass.ran, true);
  assert.equal(dryPass.dryRun, true);
  assert.equal(built, 0, "a dry run must never build the real console driver");
  assert.equal(dryPass.result?.invited, 1);

  // A driver that cannot be built is reported, never thrown — the sweep's own switch must not go red.
  const brokenPass = await runJoinerSweepPass({
    createDriver: async () => { throw new Error("Turbify presented two-step verification"); },
    resolveConfig: () => ({ dryRun: false, enabled: true }),
    runnerDeps: () => deps(),
    runRobot: runTurbifyJoinerRobot,
  });
  assert.equal(brokenPass.ran, false);
  assert.match(brokenPass.error ?? "", /two-step verification/);
  assert.equal(brokenPass.result, null);

  // The dry-run driver itself walks the whole sequence, so the shape is proven end to end.
  const shape = createDryRunJoinerDriver();
  await shape.signIn();
  await shape.close();
  assert.deepEqual(shape.calls, ["signIn", "close"]);
}

/**
 * 🔴 A CREATE THAT LEFT A LIVE MAILBOX IS PARTIAL, EVEN WHEN createMailbox ITSELF THREW (5 Dec 2026).
 * Both of that morning's mailboxes threw from inside createMailbox with "The mailbox WAS CREATED and is
 * PENDING", so the runner never held a result and counted each in `failed`. Break-the-fix:
 * drop the `mailboxCreated` half of `partial` in runner.ts and the partial assertion fires.
 */
async function runCreatedNotInvitedCases(): Promise<void> {
  const throwing = (error: Error): JoinerConsoleDriver => {
    const driver = spyDriver();
    driver.createMailbox = async () => { driver.calls.push("createMailbox"); throw error; };
    return driver;
  };
  const realError = console.error;
  console.error = () => {};
  try {
    const pending = await runTurbifyJoinerRobot({
      deps: deps(),
      driver: throwing(new TurbifyJoinerStepError(
        "The mailbox WAS CREATED, but its invitation is not proved.",
        { mailboxCreated: true },
      )),
      dryRun: false,
      enabled: true,
    });
    assert.equal(pending.partial, 1, `a mailbox the console shows created is partial — partial read ${pending.partial}, failed ${pending.failed}`);
    assert.equal(pending.failed, 0, "and it is not a plain failure");
    assert.equal(pending.outcomes[0].status, "partial");
    assert.match(pending.outcomes[0].detail ?? "", /^The mailbox was created but the run did not finish/);

    // The same throw WITHOUT proof the mailbox exists stays a failure: an unknown is never softened.
    const unknown = await runTurbifyJoinerRobot({
      deps: deps(),
      driver: throwing(new TurbifyJoinerStepError("The mailbox could not be re-read, so whether it exists is unknown.")),
      dryRun: false,
      enabled: true,
    });
    assert.equal(unknown.failed, 1);
    assert.equal(unknown.partial, 0);
  } finally {
    console.error = realError;
  }
}

/**
 * 🔴 THE LOOK-UP WINDOW MOVES ON EACH DAY (5 Dec 2026). With more allowed hires than look-ups, the
 * same first fifteen were looked up every morning — that day two new mailboxes and thirteen that
 * already existed — and nobody behind them was ever reached. Break-the-fix: loop over `allowed`
 * instead of `lookupWindow` in runner.ts and the second day's assertion fires.
 */
async function runLookupWindowCases(): Promise<void> {
  // The rotation itself.
  const queue = Array.from({ length: 36 }, (_, index) => index);
  const dayOne = rotateForToday(queue, 15, "2026-12-05");
  const dayTwo = rotateForToday(queue, 15, "2026-12-06");
  const dayThree = rotateForToday(queue, 15, "2026-12-07");
  assert.equal(dayTwo[0], dayOne[15], "each day starts where the previous day's window ended");
  assert.equal(dayThree[0], dayTwo[15]);
  const reached = new Set([...dayOne.slice(0, 15), ...dayTwo.slice(0, 15), ...dayThree.slice(0, 15)]);
  assert.equal(reached.size, 36, "three days of fifteen reach all thirty-six");
  assert.deepEqual(rotateForToday(queue.slice(0, 15), 15, "2026-12-05"), queue.slice(0, 15), "a queue that fits keeps its order");
  assert.deepEqual(rotateForToday(queue, 15, "not a date"), queue, "an unreadable date keeps the order");
  assert.equal(new Set(dayOne).size, 36, "nobody is dropped or repeated");

  // And the runner uses it: twenty hires whose mailboxes all exist, fifteen look-ups a day.
  const hires = Array.from({ length: 20 }, (_, index) => candidate({
    employee: { ...candidate().employee, hrId: `B-7${String(index).padStart(2, "0")}` },
    task: { emailAddress: `hire.${index}@satopharma.com`, invitedAt: null, status: "pending" },
  }));
  const lookedUpOn = async (today: string): Promise<string[]> => {
    const lookedUp: string[] = [];
    const driver = spyDriver();
    driver.createMailbox = async ({ local }) => {
      lookedUp.push(local);
      throw new TurbifyJoinerStepError(`${local}@satopharma.com already exists in Turbify`, { alreadyExists: true });
    };
    const realLog = console.log;
    console.log = () => {};
    try {
      await runTurbifyJoinerRobot({
        deps: deps({ loadCandidates: async () => hires, today: () => today }),
        driver,
        dryRun: false,
        enabled: true,
      });
    } finally {
      console.log = realLog;
    }
    return lookedUp;
  };
  const first = await lookedUpOn("2026-12-05");
  const second = await lookedUpOn("2026-12-06");
  assert.equal(first.length, 15, "the look-up ceiling still holds");
  assert.equal(second.length, 15);
  assert.notDeepEqual(second, first, "the next day must not look up the same fifteen again");
  assert.equal(new Set([...first, ...second]).size, 20, "two days reach every one of the twenty hires");
}

/**
 * 🔴 THE NEWEST STARTERS ARE IN EVERY RUN (owner, 31 Dec 2026, "Newest starters first"). With 30 allowed
 * hires and 15 look-ups the window read the queue in two halves on alternate mornings, so the starter added
 * that day was in one morning's run and not in the next. Break-the-fix: hand `rotateForToday(allowed, …)` to
 * the runner again and the starter is missing on 1 January.
 */
async function runNewestFirstCases(): Promise<void> {
  const day = (offset: number) => new Date(Date.UTC(2027, 0, 1 + offset)).toISOString().slice(0, 10);
  // The latest start date is LAST here, so passing proves the order comes from the date and not the queue.
  const hires = Array.from({ length: 30 }, (_, index) => candidate({
    employee: { ...candidate().employee, hireDate: day(index - 90), hrId: `B-8${String(index).padStart(2, "0")}` },
    task: { emailAddress: `starter.${index}@satopharma.com`, invitedAt: null, status: "pending" },
  }));
  const newestFive = ["starter.29", "starter.28", "starter.27", "starter.26", "starter.25"];

  /** Who the console was asked about on `today`; `answers` says how it answers for one of them. */
  const lookedUpOn = async (today: string, answers: (local: string) => "exists" | "fails"): Promise<string[]> => {
    const lookedUp: string[] = [];
    const driver = spyDriver();
    driver.createMailbox = async ({ local }) => {
      lookedUp.push(local);
      if (answers(local) === "fails") throw new Error("Turbify returned an unexpected page");
      throw new TurbifyJoinerStepError(`${local}@satopharma.com already exists in Turbify`, { alreadyExists: true });
    };
    const realLog = console.log;
    const realError = console.error;
    console.log = () => {};
    console.error = () => {};
    try {
      await runTurbifyJoinerRobot({
        deps: deps({ loadCandidates: async () => hires, today: () => today }), driver, dryRun: false, enabled: true,
      });
    } finally {
      console.log = realLog;
      console.error = realError;
    }
    return lookedUp;
  };

  const reached = new Set<string>();
  for (const offset of [-1, 0, 1]) {
    const lookedUp = await lookedUpOn(day(offset), () => "exists");
    assert.deepEqual(lookedUp.slice(0, 2), newestFive.slice(0, 2), `🔴 the newest starter comes first on ${day(offset)}`);
    for (const newest of newestFive) assert.ok(lookedUp.includes(newest), `🔴 ${newest} is in the run on ${day(offset)}, whatever the day`);
    assert.equal(lookedUp.length, 15, "the look-up ceiling still holds");
    for (const local of lookedUp) reached.add(local);
  }
  assert.equal(reached.size, 30, "🔴 and nobody else is left behind: three days reach all thirty");

  // The newest starters fail every morning: they take two of the three create places and somebody else gets the third.
  const stuck = await lookedUpOn(day(0), (local) => (newestFive.includes(local) ? "fails" : "exists"));
  assert.equal(stuck.filter((local) => !newestFive.includes(local)).length, 10, "🔴 starters that fail every morning never keep the rest from being looked up");

  // The order alone.
  const order = (items: string[], lookups: number, creates = 3) => orderForToday(items, { creates, hireDateOf: (item) => item || null, lookups, today: "2027-01-01" });
  assert.deepEqual(order(["2026-05-01", "", "2027-01-02", "2026-12-20"], 15), ["2027-01-02", "2026-12-20", "2026-05-01", ""], "a queue that fits is newest first, and a missing date goes last");
  const many = Array.from({ length: 40 }, (_, index) => day(-index));
  assert.deepEqual([...order(many, 15)].sort(), [...many].sort(), "nobody is dropped or repeated");
  assert.equal(order(many, 15, 1)[0], many[0], "a run that may create one mailbox still starts with the newest");
}
