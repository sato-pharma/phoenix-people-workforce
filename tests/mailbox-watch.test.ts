import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { NextRequest } from "next/server";

import { POST as mailboxWatchRoute } from "../app/api/internal/mailbox-watch/route.ts";
import { proxy } from "../proxy.ts";
import type { TurbifyListingDriver } from "../src/lib/mailbox-offboarding/robot/driver.ts";
import { ROBOT_ACTOR } from "../src/lib/mailbox-offboarding/robot/safety.ts";
import { mailboxRobotsRunFailure } from "../src/lib/new-hire-mailbox/robot/robots-run-verdict.ts";
import { telegramNotificationText } from "../src/lib/notifications/telegram.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { readAllMailboxes, type MailboxList, type MailboxListPage } from "../src/lib/turbify/mailbox-list.ts";
import {
  MAILBOX_WATCH_PATH,
  runMailboxWatchPass,
  sendMailboxListToWebsite,
  shareConsoleSession,
} from "../src/lib/turbify/mailbox-watch-pass.ts";
import {
  checkMailboxList,
  mailboxMissingNotice,
  mailboxNeverOpenedNotice,
  peopleWithoutMailbox,
  type MailboxHolder,
} from "../src/lib/turbify/missing-mailboxes.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// The console here is made up, in the shape Turbify's had on 24 Dec 2026. Nothing leaves the machine.

const box = (index: number) => `person.${String(index).padStart(3, "0")}@satopharma.com`;

/**
 * A console of `count` mailboxes, ten to a page, with the pager's real layout: the label, then the two
 * buttons beside it, and a "Reset password" key on every row. `keys` records every key that was pressed.
 */
function consoleList(options: {
  count: number;
  /** What the second button beside the label really is, when the page is not laid out as expected. */
  next?: "in a row" | "a password key" | "missing";
  /** The mailboxes the console shows as Pending. */
  pending?: number[];
  /** Rows of this page that never draw. */
  shortPage?: number;
  /** Reads after a press that still answer with the page before it. */
  slowReads?: number;
  totalAt?: (page: number) => number;
}) {
  const keys: string[] = [];
  let shown = 0;
  let wanted = 0;
  let stale = 0;
  let nexts = 0;

  const rows = () => {
    const page = Array.from({ length: 10 }, (_, index) => shown * 10 + index).filter((index) => index < options.count);
    return options.shortPage === shown ? page.slice(0, -1) : page;
  };
  const label = () => {
    const from = shown * 10 + 1;
    const buttons = [
      { click: () => assert.fail("the previous button is never pressed"), closest: () => null, disabled: shown === 0, getAttribute: () => null },
      {
        click: () => {
          if (options.next) keys.push("next");
          nexts += 1;
          wanted = shown + 1;
          stale = options.slowReads ?? 0;
        },
        closest: () => (options.next === "in a row" ? {} : null),
        disabled: (shown + 1) * 10 >= options.count,
        getAttribute: () => (options.next === "a password key" ? "Reset password" : null),
      },
    ];
    return {
      parentElement: { querySelectorAll: () => (options.next === "missing" ? buttons.slice(0, 1) : buttons) },
      textContent: `${from}-${Math.min(from + 9, options.count)} of ${options.totalAt?.(shown) ?? options.count}`,
    };
  };
  const page: MailboxListPage = {
    $$eval: async (_selector, read) =>
      read(
        rows().map((index) => {
          const cells = ["Somebody", ` ${box(index).toUpperCase()} `, "Add", options.pending?.includes(index) ? "Pending" : "Active"].map((textContent) => ({ textContent }));
          return { querySelectorAll: () => cells, textContent: cells.map((cell) => cell.textContent).join("") };
        }) as unknown as Element[],
      ),
    evaluate: async (run, ...args) => {
      if (stale > 0) stale -= 1;
      else shown = wanted;
      const before = (globalThis as { document?: unknown }).document;
      // The whole page's text holds the label too, so the label is the innermost element that is only it.
      const everything = [{ textContent: `Email users ${label().textContent}` }, label()];
      Object.assign(globalThis, { document: { querySelectorAll: () => everything } });
      try {
        return run(...args);
      } finally {
        Object.assign(globalThis, { document: before });
      }
    },
    goto: async () => {
      shown = wanted = 0;
    },
  };
  return { keys, nexts: () => nexts, read: () => readAllMailboxes(page, async () => {}) };
}

/** 1. THE WHOLE LIST OR NOTHING, and nothing pressed but "next page". */
export async function runMailboxListReaderTests() {
  for (const slowReads of [0, 3]) {
    const list = consoleList({ count: 207, pending: [3, 150, 206], slowReads });
    const read = await list.read();
    assert.deepEqual(read.addresses, Array.from({ length: 207 }, (_, index) => box(index)), "every mailbox once, in lower case");
    assert.deepEqual(read.neverOpened, [box(3), box(150), box(206)], "and the Pending ones, from every page");
    assert.equal(list.nexts(), 20, "207 mailboxes are 21 pages, so 20 presses");
  }
  assert.deepEqual(await consoleList({ count: 1 }).read(), { addresses: [box(0)], neverOpened: [] }, "a list of one page presses nothing");

  await assert.rejects(consoleList({ count: 207, shortPage: 4 }).read(), /could not be read in full \(40 of 207\).*Nobody was compared/, "a page that never draws whole");
  await assert.rejects(
    consoleList({ count: 207, totalAt: (page) => (page < 2 ? 207 : 206) }).read(),
    /count changed to 206/,
    "a mailbox removed while the list is read",
  );
  await assert.rejects(consoleList({ count: 0 }).read(), /could not be read in full/, "an empty console is a failed read, never 'nobody has a mailbox'");

  for (const next of ["in a row", "a password key", "missing"] as const) {
    const list = consoleList({ count: 207, next });
    await assert.rejects(list.read(), /could not be read in full/);
    assert.deepEqual(list.keys, [], `a next button that is ${next} is never pressed`);
  }
}

const TODAY = "2026-12-24";
const NOW = new Date("2026-12-24T06:21:00Z");

const holder = (hrId: string, change: Partial<MailboxHolder> = {}): MailboxHolder => ({
  displayName: `Colleague ${hrId}`,
  employmentStatus: "active",
  hireDate: "2020-01-01",
  hrId,
  lastWorkingDate: null,
  workEmail: `${hrId.toLowerCase()}@satopharma.com`,
  ...change,
});

/** 2. WHO IS WATCHED: everybody who works here, and nobody else. */
export function runMailboxWatchWhoTests() {
  const missing = (person: MailboxHolder, addresses: string[] = ["somebody.else@satopharma.com"]) =>
    peopleWithoutMailbox({ list: { addresses, neverOpened: [] }, people: [person], todayIso: TODAY }).missing.length === 1;

  assert.equal(missing(holder("T-1")), true, "a current employee with no mailbox on the list");
  assert.equal(missing(holder("T-1"), ["T-1@SatoPharma.com "]), false, "the same address in another case is the same mailbox");
  assert.equal(missing(holder("T-1"), ["at-1@satopharma.com"]), true, "an address that only contains theirs is somebody else's");
  for (const employmentStatus of ["resigned", "terminated", "declined_offer"]) {
    assert.equal(missing(holder("T-1", { employmentStatus })), false, `${employmentStatus}: the Leavers list's business`);
  }
  assert.equal(missing(holder("T-1", { lastWorkingDate: "2026-12-23" })), false, "their last day has passed");
  assert.equal(missing(holder("T-1", { lastWorkingDate: "2026-12-24" })), true, "on notice, they still need it on the last day");
  assert.equal(missing(holder("T-1", { hireDate: "2026-12-10" })), false, "hired 14 days ago: their mailbox may still be on its way");
  assert.equal(missing(holder("T-1", { hireDate: "2026-12-09" })), true, "hired 15 days ago: it should exist");
  assert.equal(missing(holder("T-1", { hireDate: "2027-01-03" })), false, "not started yet");
  assert.equal(missing(holder("T-1", { hireDate: null })), true, "an unknown hire date never hides somebody");
  for (const workEmail of [null, "", "somebody@example.com"]) {
    assert.equal(missing(holder("T-1", { workEmail })), false, "no company address, so no company mailbox to lose");
  }
  const nothing: MailboxList = { addresses: [], neverOpened: [] };
  assert.equal(peopleWithoutMailbox({ list: nothing, people: [holder("T-1"), holder("T-2", { employmentStatus: "resigned" })], todayIso: TODAY }).watched, 1);

  // A Pending mailbox is on the list and takes no mail. The same people are watched for it.
  const pending = (person: MailboxHolder, neverOpened = ["T-1@SatoPharma.com "]) => {
    const list = { addresses: ["t-1@satopharma.com", "at-1@satopharma.com"], neverOpened };
    const found = peopleWithoutMailbox({ list, people: [person], todayIso: TODAY });
    assert.equal(found.missing.length, 0, "a mailbox that is on the list is never called missing");
    return found.neverOpened.length === 1;
  };
  assert.equal(pending(holder("T-1")), true, "on the list, and never opened");
  assert.equal(pending(holder("T-1"), ["at-1@satopharma.com"]), false, "somebody else's was never opened, not theirs");
  assert.equal(pending(holder("T-1", { employmentStatus: "resigned" })), false, "a leaver's unopened mailbox is not news");
  assert.equal(pending(holder("T-1", { hireDate: "2026-12-10" })), false, "a joiner still has time to open it");

  // Read as Telegram sends it: one block, cut without a word at its own limit.
  const sent = (people: MailboxHolder[]) => telegramNotificationText(mailboxMissingNotice(people));
  const unopened = (people: MailboxHolder[]) => telegramNotificationText(mailboxNeverOpenedNotice(people));
  assert.equal(
    sent([holder("T-1")]),
    "Colleague T-1 has no company mailbox\n\n"
      + "Turbify has no mailbox for Colleague T-1 (t-1@satopharma.com), who works here, so every email to them is lost. "
      + "A mailbox deleted in the last 45 days can be restored at https://ecp.turbify.com/satopharma.com by pressing Email user, typing the address, pressing Save, then restore. "
      + "This message comes once a week until it is back.",
  );
  assert.match(sent([holder("T-1"), holder("T-2")]), /^2 current employees [\s\S]*lost: Colleague T-1 \(t-1@satopharma\.com\), Colleague T-2 \(t-2@satopharma\.com\)\. A mailbox/);
  assert.equal(
    unopened([holder("T-1")]),
    "Colleague T-1's company mailbox was never opened\n\n"
      + "Colleague T-1 (t-1@satopharma.com) works here, and this mailbox was made in Turbify but never opened, so every email to it is lost. "
      + "To fix it, open https://ecp.turbify.com/satopharma.com, search for the address, press Resend invitation (the envelope) and send it to the person's own personal email. "
      + "They open the link, accept Yahoo's terms and choose a password. "
      + "This message comes once a week until it is opened.",
  );
  assert.match(unopened([holder("T-1"), holder("T-2")]), /^2 company mailboxes were never opened\n\n[\s\S]*lost: Colleague T-1 \(t-1@satopharma\.com\), Colleague T-2 /);
  const long = { displayName: "A Colleague With Four Very Long Names", workEmail: "a.colleague.with.a.very.long.address@satopharma.com" };
  assert.match(unopened(Array.from({ length: 34 }, (_, index) => holder(`T-${index}`, long))), / and 14 more\. .*until they are opened\.$/);
  assert.match(
    sent(Array.from({ length: 34 }, (_, index) => holder(`T-${index}`, long))),
    /^34 current employees [\s\S]* and 14 more\. .*until they are back\.$/,
    "however many are missing, the end of the message still arrives",
  );
}

const employee = (hr_id: string, change: Row = {}): Row => ({
  employment_status: "active",
  full_name: `Colleague ${hr_id}`,
  hire_date: "2020-01-01",
  hr_id,
  last_working_date: null,
  work_email: `${hr_id.toLowerCase()}@satopharma.com`,
  ...change,
});

const database = (employees: Row[], admin = true): StandIn => ({
  tables: {
    app_auth_users: admin ? [{ auth_email: "admin@example.com", hr_id: "B-10", is_active: true, role: "Super Admin" }] : [],
    employees,
    mailbox_offboarding_tasks: [],
    notification_deliveries: [],
    notification_events: [],
  },
});

/** 3. HE IS TOLD ONCE A WEEK, never by email, and a check that could not be made never reads as "all well". */
export async function runMailboxWatchTellingTests() {
  const all = [employee("T-1"), employee("T-2"), employee("T-3"), employee("T-4", { employment_status: "resigned", last_working_date: "2026-11-30" })];
  const addresses = (ids: string[]) => ids.map((id) => `${id}@satopharma.com`);
  const list = (...ids: string[]): MailboxList => ({ addresses: addresses(ids), neverOpened: [] });

  const standIn = database(all);
  const told = () => standIn.tables.notification_events!.map((row) => row.subject);
  await withPostgrestStandIn(standIn, async (seen) => {
    assert.deepEqual(await checkMailboxList(list("t-1", "t-2", "t-3"), NOW), { missing: 0, neverOpened: 0, watched: 3 });
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "everybody has one: nothing is written and nobody is told");

    assert.deepEqual(await checkMailboxList(list("t-1", "t-3"), NOW), { missing: 1, neverOpened: 0, watched: 3 });
    await checkMailboxList(list("t-1", "t-3"), new Date("2026-12-25T06:21:00Z"));
    assert.deepEqual(told(), ["Colleague T-2 has no company mailbox"], "the next morning of the same week says nothing new");

    await checkMailboxList(list("t-1"), new Date("2026-12-26T06:21:00Z"));
    assert.equal(told().length, 2, "somebody else going missing is told at once");
    await checkMailboxList(list("t-1", "t-3"), new Date("2026-12-28T06:21:00Z"));
    assert.equal(told().length, 3, "and the first one again the week after, until it is back");
    assert.ok(!seen.some((entry) => entry.table === "notification_outbox"), "never an email");
  });
  const [notice] = standIn.tables.notification_events!;
  assert.deepEqual([notice!.employee_hr_id, notice!.event_type, notice!.module], ["B-10", "employee_mailbox_missing", "system"]);
  const channels = standIn.tables.notification_deliveries!.map((row) => row.channel);
  assert.ok(channels.includes("telegram") && !channels.includes("email"), `Telegram and never email: ${channels.join()}`);

  // Never opened: everybody's mailbox is there, and one message a week whoever is on it.
  const second = database(all);
  const said = () => second.tables.notification_events!.map((row) => row.subject);
  const withUnopened = (...ids: string[]): MailboxList => ({ addresses: addresses(["t-1", "t-2", "t-3", "t-4"]), neverOpened: addresses(ids) });
  await withPostgrestStandIn(second, async (seen) => {
    assert.deepEqual(await checkMailboxList(withUnopened("t-1", "t-2", "t-4"), NOW), { missing: 0, neverOpened: 2, watched: 3 });
    assert.deepEqual(said(), ["2 company mailboxes were never opened"], "the two who work here, not the leaver");
    await checkMailboxList(withUnopened("t-2"), new Date("2026-12-25T06:21:00Z"));
    await checkMailboxList(withUnopened("t-2", "t-3"), new Date("2026-12-26T06:21:00Z"));
    assert.equal(said().length, 1, "one opening theirs, or another falling due, brings no second message that week");
    await checkMailboxList(withUnopened("t-2"), new Date("2026-12-28T06:21:00Z"));
    assert.deepEqual(said().slice(1), ["Colleague T-2's company mailbox was never opened"], "the week after, whoever is left");

    const both: MailboxList = { addresses: addresses(["t-1", "t-2"]), neverOpened: addresses(["t-2"]) };
    assert.deepEqual(await checkMailboxList(both, new Date("2027-01-05T06:21:00Z")), { missing: 1, neverOpened: 1, watched: 3 });
    assert.deepEqual(said().slice(2).sort(), ["Colleague T-2's company mailbox was never opened", "Colleague T-3 has no company mailbox"], "each has its own fix, so each has its own message");
    assert.ok(!seen.some((entry) => entry.table === "notification_outbox"), "never an email");
  });

  await withPostgrestStandIn(database(all, false), async () => {
    await assert.rejects(checkMailboxList(list("t-1"), NOW), /nobody to tell/);
    await assert.rejects(checkMailboxList(withUnopened("t-1"), NOW), /nobody to tell/);
  });
  await withPostgrestStandIn(database([]), async () => {
    await assert.rejects(checkMailboxList(list("t-1"), NOW), /no mailbox was compared/, "no employees read is a failed read");
  });
}

const SECRET = "mailbox-watch-test-secret";
async function withEnv(values: Record<string, string>, body: () => Promise<void>) {
  const saved = Object.keys(values).map((key) => [key, process.env[key]] as const);
  Object.assign(process.env, values);
  try {
    await body();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/** 4. THE ROBOT'S HALF: one sign-in for both, and every failure is said. */
export async function runMailboxWatchPassTests() {
  const found: MailboxList = { addresses: [box(1), box(2)], neverOpened: [box(2)] };
  const consoleWith = (change: Partial<TurbifyListingDriver> = {}) => {
    const log: string[] = [];
    const driver: TurbifyListingDriver = {
      close: async () => void log.push("close"),
      listMailboxes: async () => (log.push("list"), found),
      resetPassword: async () => assert.fail("the watch resets nothing"),
      signIn: async () => void log.push("sign in"),
      ...change,
    };
    const session = shareConsoleSession(async () => (log.push("open"), driver));
    return { log, session };
  };

  const { log, session } = consoleWith();
  const robot = await session.borrow();
  await robot.signIn();
  await robot.close();
  const sent: MailboxList[] = [];
  const send = async (list: MailboxList) => (sent.push(list), { missing: 1, neverOpened: 1 });
  const report = await runMailboxWatchPass({ enabled: true, openConsole: session.borrow, send });
  await session.end();
  assert.deepEqual(report, { enabled: true, error: null, missing: 1, neverOpened: 1, seen: 2 });
  assert.deepEqual(sent, [found]);
  assert.deepEqual(log, ["open", "sign in", "list", "close"], "one browser and one sign-in, closed at the end and not by the first borrower");

  const quiet = consoleWith();
  await runMailboxWatchPass({ enabled: true, openConsole: quiet.session.borrow, send });
  await quiet.session.end();
  assert.deepEqual(quiet.log, ["open", "sign in", "list", "close"], "a morning with no leaver due: the watch signs in itself");

  const off = consoleWith();
  assert.equal((await runMailboxWatchPass({ enabled: false, openConsole: off.session.borrow, send })).enabled, false);
  await off.session.end();
  assert.deepEqual(off.log, [], "switched off, no browser is opened");

  let tries = 0;
  const refused = consoleWith({
    signIn: async () => {
      tries += 1;
      throw new Error("Turbify refused the sign-in");
    },
  });
  await assert.rejects((await refused.session.borrow()).signIn());
  const failed = await runMailboxWatchPass({ enabled: true, openConsole: refused.session.borrow, send });
  assert.equal(tries, 1, "a refused sign-in is not tried a second time");
  assert.equal(failed.error, "Turbify refused the sign-in");

  const robotOff = { dryRun: true, enabled: false, error: null, ran: false, result: null };
  assert.match(mailboxRobotsRunFailure(robotOff, robotOff as never, failed) ?? "", /^The mailbox watch could not run: Turbify refused the sign-in$/);
  assert.equal(mailboxRobotsRunFailure(robotOff, robotOff as never, report), null, "a missing mailbox is news for him, not a broken job");

  await withEnv({ CRON_SECRET: SECRET, NEXT_PUBLIC_APP_URL: "https://phoenix.test/" }, async () => {
    const calls: Array<{ init: RequestInit; url: string }> = [];
    const answer = (status: number) => async (url: string, init: RequestInit) => {
      calls.push({ init, url });
      return Response.json({ missing: 2, neverOpened: 3, success: true }, { status });
    };
    assert.deepEqual(await sendMailboxListToWebsite(found, answer(200)), { missing: 2, neverOpened: 3 });
    assert.equal(calls[0]!.url, "https://phoenix.test/api/internal/mailbox-watch");
    assert.equal(new Headers(calls[0]!.init.headers).get("authorization"), `Bearer ${SECRET}`);
    assert.deepEqual(JSON.parse(String(calls[0]!.init.body)), found);
    await assert.rejects(sendMailboxListToWebsite(found, answer(500)), /answered 500.*did not finish/);
  });

  // The route runs them in this order, on the shared console, and closes it before the next robot's browser.
  const route = stripComments(readFileSync(new URL("../app/api/cron/mailbox-robots/route.ts", import.meta.url), "utf8"));
  const inOrder = ["runOnOneSignIn()", "runJoinerSweepPass(", "mailboxRobotsRunFailure(robot, joiner, watch)"].map((part) => route.indexOf(part));
  assert.ok(inOrder.every((at, index) => at > (inOrder[index - 1] ?? -1)), inOrder.join());
  const shared = route.slice(route.indexOf("async function runOnOneSignIn"));
  assert.match(shared, /runRobotSweepPass\(\{ createDriver: session\.borrow \}\)[\s\S]*openConsole: session\.borrow[\s\S]*finally \{\s*await session\.end\(\);/);
}

/** 5. THE DOOR: the secret first, never on the robot service, and only a list of company mailboxes. */
export async function runMailboxWatchRouteTests() {
  const post = (body: unknown, bearer: string | null = SECRET) =>
    mailboxWatchRoute(
      new Request(`https://phoenix.test${MAILBOX_WATCH_PATH}`, {
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        method: "POST",
      }),
    );

  await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: "web" }, async () => {
    assert.equal((await post({ addresses: [box(1)] }, null)).status, 401);
    assert.equal((await post({ addresses: [box(1)] }, "wrong")).status, 401);
    const lists = [null, {}, { addresses: [] }, { addresses: "x@satopharma.com" }, { addresses: [box(1), 7] }, { addresses: [box(1), "x@example.com"] }];
    const unopenedLists = [box(1), [7], ["x@example.com"]].map((neverOpened) => ({ addresses: [box(1)], neverOpened }));
    for (const body of [...lists, ...unopenedLists]) {
      assert.equal((await post(body)).status, 400, JSON.stringify(body));
    }
    const people = [employee("T-1"), employee("T-2"), employee("T-3", { employment_status: "resigned", last_working_date: "2025-12-01" })];
    const standIn = database(people);
    standIn.tables.mailbox_offboarding_tasks = [
      {
        employee_hr_id: "T-3",
        employee_name: "Colleague T-3",
        id: "task-T-3",
        last_working_date: "2025-12-01",
        opened_at: "2025-12-02T06:00:00Z",
        password_reset_at: "2025-12-02T08:00:00Z",
        password_reset_by: ROBOT_ACTOR,
        status: "in_progress",
        work_email: "t-3@satopharma.com",
      },
    ];
    const events = (from: StandIn) => from.tables.notification_events!.map((row) => row.event_type);
    const addresses = ["t-1@satopharma.com", "t-3@satopharma.com"];
    await withPostgrestStandIn(standIn, async () => {
      const answer = await post({ addresses });
      assert.deepEqual([answer.status, await answer.json()], [200, { dueForDeletion: 1, missing: 1, neverOpened: 0, success: true, watched: 2 }], "a list from the version before, with no unopened part");
    });
    assert.deepEqual(events(standIn), ["employee_mailbox_missing", "mailboxes_due_for_deletion"], "one list, two readings of it");

    const third = database(people);
    await withPostgrestStandIn(third, async () => {
      const answer = await post({ addresses: ["t-1@satopharma.com", "t-2@satopharma.com"], neverOpened: ["t-2@satopharma.com"] });
      assert.equal((await answer.json()).neverOpened, 1);
    });
    assert.deepEqual(third.tables.notification_events!.map((row) => row.subject), ["Colleague T-2's company mailbox was never opened"]);

    const unreadable = { ...database(people), failReads: { mailbox_offboarding_tasks: { body: { message: "unreadable" }, status: 400 } } };
    await withPostgrestStandIn(unreadable, async () => {
      assert.equal((await post({ addresses })).status, 500, "a register that cannot be read is never a quiet answer");
    });
    assert.deepEqual(events(unreadable), ["employee_mailbox_missing"], "and it does not hold back the missing mailbox");
  });
  await withEnv({ CRON_SECRET: SECRET, PHOENIX_PROCESS_ROLE: "robot" }, async () => {
    assert.equal((await post({ addresses: [box(1)] })).status, 503, "the robot service holds no Telegram token");
  });

  assert.ok(findAccessRegistryEntry(MAILBOX_WATCH_PATH), "declared in the access registry");
  // A server-to-server POST carries no Origin, and must reach the route rather than the cross-site refusal.
  const through = await proxy(new NextRequest(`https://phoenix.test${MAILBOX_WATCH_PATH}`, { headers: { authorization: `Bearer ${SECRET}` }, method: "POST" }));
  assert.notEqual(through.status, 403);
}
