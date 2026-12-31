/**
 * Every new starter's invitation goes to their own personal email (owner, 31 Dec 2026, "Build it").
 *
 * The invitation carries the mailbox's ONLY password, so what these cases protect is who receives it:
 *
 *   1. it goes to the email on the person's own record, never a company address and never Phoenix's own
 *      mailbox, and a hire with no personal email waits before anything is created;
 *   2. "invited" is written only after TURBIFY says where the invitation went, read from the window of
 *      this exact mailbox;
 *   3. nobody is invited twice, and nobody else's row is ever pressed.
 *
 * The page below is the live console as it was read and used on 31 Dec 2026, with made-up names.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { invitableEmail } from "../src/lib/new-hire-mailbox/address.ts";
import {
  DAYS_BEFORE_FIRST_DAY,
  INVITATION_GOES_TO,
  NO_PERSONAL_EMAIL,
  newHireMailboxDetails,
  newHireMailboxMessage,
  newHireMailboxTitle,
  type NewHireMailboxSubject,
} from "../src/lib/new-hire-mailbox/messages.ts";
import {
  evaluateProvisionSafety,
  isQuietRefusal,
  ROBOT_MAX_DAYS_BEFORE_HIRE,
  type ProvisionSafetyInput,
} from "../src/lib/new-hire-mailbox/robot/safety.ts";
import { ensureInvitationSent, TurbifyJoinerStepError, type ConsolePage } from "../src/lib/new-hire-mailbox/robot/turbify-joiner.ts";
import { getNewHireMailboxQueue, recordNewHireInvitation } from "../src/lib/new-hire-mailbox/service.ts";
import { readInvitationWindow, saysInvitationSentTo } from "../src/lib/turbify/resolve.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo, type StandIn } from "./support/postgrest-stand-in.ts";

const MAILBOX = "el.sayed@satopharma.com";
/** The console's search is a substring match, so this row comes back beside the one asked for. */
const NEIGHBOUR = "adel.sayed@satopharma.com";
const PERSONAL = "elsayed.test@example.com";
const PHOENIX_MAILBOX = "hr.mailbox@satopharma.com";
/** Stands where the window shows the first password: nothing Phoenix returns may carry it. */
const SHOWN_ONCE = "made-up-made-up";

// ── 1. who may be invited ─────────────────────────────────────────────────────────────────────────

function runWhoCases(): void {
  assert.equal(invitableEmail("  Mona.Test@Example.com "), "mona.test@example.com", "compared and sent in small letters");
  for (const nobody of [null, undefined, "", "   ", "not recorded", "mona@", "@example.com", "mona@example", "a@example.com, b@example.com", "mona test@example.com"]) {
    assert.equal(invitableEmail(nobody), null, `"${String(nobody)}" is not an email an invitation can go to`);
  }
  assert.equal(invitableEmail(MAILBOX), null, "a company address is refused: the new one cannot be opened yet and any other is somebody else's");
  assert.equal(invitableEmail("hr@send.satopharma.com"), null, "and so is anything under the company domain");
  assert.equal(invitableEmail("mona@notsatopharma.com"), "mona@notsatopharma.com", "a domain that only ends the same way is not ours");

  const input = (over: { personalEmail?: string | null; invitedAt?: string | null; status?: "pending" | "connected" } = {}): ProvisionSafetyInput => ({
    addressHeldBy: null,
    employee: {
      displayName: "Mona Test", hireDate: "2026-10-05", hrId: "B-501", isActiveEmployee: true,
      personalEmail: over.personalEmail === undefined ? "Mona.Test@example.com" : over.personalEmail, workEmail: null,
    },
    task: { emailAddress: "mona.test@satopharma.com", invitedAt: over.invitedAt ?? null, status: over.status ?? "pending" },
    today: "2026-10-02",
  });
  assert.deepEqual(
    evaluateProvisionSafety(input()),
    { address: "mona.test@satopharma.com", allowed: true, inviteTo: "mona.test@example.com" },
    "the gate that allows the mailbox also names who is invited, so nothing downstream looks it up again",
  );
  for (const nowhere of [null, "", "someone.else@satopharma.com", "typed wrong"]) {
    const verdict = evaluateProvisionSafety(input({ personalEmail: nowhere }));
    assert.equal(verdict.allowed === false && verdict.refusal, "no_personal_email", `"${String(nowhere)}" must stop the mailbox being made`);
    assert.match(verdict.allowed === false ? verdict.detail : "", /Mona Test has no personal email on their employee record/);
  }
  assert.equal(isQuietRefusal("no_personal_email"), false, "somebody has to add the email, so it is reported");

  const invited = evaluateProvisionSafety(input({ invitedAt: "2026-10-01T06:20:00Z" }));
  assert.equal(invited.allowed === false && invited.refusal, "already_invited", "an invited hire is never invited again");
  assert.equal(isQuietRefusal("already_invited"), true, "and there is nothing in it to report");
}

// ── 2. what Turbify says ──────────────────────────────────────────────────────────────────────────

const windowText = (account: string, sentTo: string | null): string => [
  "Email Control Panel", "Total mailboxes", "500", "Last invitation sent to:", "older.window@example.com",
  "Resend invitation",
  "Email account:", account, "Temporary password:", SHOWN_ONCE, "Login at:", "https://mail.turbify.com/login",
  "Invitation status",
  ...(sentTo ? ["Last invitation sent on:", "12/31/2026 06:21:24", "Last invitation sent to:", sentTo] : []),
  "How do you want to inform the user?", "Send invitation to:", "*", "Send", "Print", "©2026 Turbify",
].join("\n");

function runReadingCases(): void {
  assert.deepEqual(readInvitationWindow(windowText(MAILBOX, PERSONAL), MAILBOX), { open: true, sentTo: PERSONAL });
  assert.deepEqual(
    readInvitationWindow(windowText(MAILBOX.toUpperCase(), "Elsayed.Test@Example.com").replace(/\n/g, "\r\n"), MAILBOX),
    { open: true, sentTo: PERSONAL },
    "capitals and line endings do not change who it went to",
  );
  assert.deepEqual(
    readInvitationWindow(windowText(MAILBOX, null), MAILBOX), { open: true, sentTo: null },
    "no earlier invitation in the window means none, never an address from the page behind it",
  );
  for (const [text, why] of [
    [windowText(NEIGHBOUR, PERSONAL), /different mailbox/],
    ["Email Control Panel\nTotal mailboxes\n500", /not open/],
    [`Resend invitation sent to ${PERSONAL}`, /not open/],
    ["Resend invitation\nInvitation status", /does not say which mailbox/],
    [null, /not open/],
  ] as const) {
    const seen = readInvitationWindow(text, MAILBOX);
    assert.equal(seen.open, false);
    assert.match(seen.open ? "" : seen.why, why);
    assert.ok(!JSON.stringify(seen).includes(SHOWN_ONCE), "the temporary password on that window never leaves the reader");
  }

  assert.equal(saysInvitationSentTo(`Resend invitation sent to ${PERSONAL}`, PERSONAL), true, "the page's own message, as read live");
  assert.equal(saysInvitationSentTo(`Resend invitation sent to x${PERSONAL}`, PERSONAL), false, "compared whole, never as a part of a longer address");
  assert.equal(saysInvitationSentTo(windowText(MAILBOX, PERSONAL), PERSONAL), false, "the window's older line is not the answer to this press");
}

// ── 3. the console, as measured ───────────────────────────────────────────────────────────────────

type Row = { address: string; sentTo?: string | null; status?: "Active" | "Pending" };

/**
 * Turbify's list with its invitation window. A Pending row carries "Resend invitation" and, beside it,
 * "Delete"; the search is a substring match; "Send" works only on what the box really holds.
 */
function consoleWith(rows: Row[], options: { message?: boolean; opens?: (pressed: Row) => string; sends?: boolean; stuckBox?: string } = {}) {
  const log: string[] = [];
  let search = "";
  let email = "";
  let open: Row | null = null;
  let message = "";

  type El = Record<string, unknown> & { tagName: string; attrs: Record<string, string>; innerText: string };
  const element = (tagName: string, attrs: Record<string, string>, more: Record<string, unknown> = {}): El => ({
    attrs, closest: () => null, dispatchEvent: () => true, focus: () => {}, getAttribute: (name: string) => attrs[name] ?? null,
    innerText: "", querySelectorAll: () => [], tagName: tagName.toUpperCase(), textContent: "", ...more,
  });
  const box = (attrs: Record<string, string>, read: () => string, write: (value: string) => void): El => {
    const input = element("input", attrs);
    Object.defineProperty(input, "value", { get: read, set: write });
    return input;
  };
  const drawn = (): El[] => {
    const out = [box({ placeholder: "Search users..." }, () => search, (value) => { search = value; })];
    for (const row of rows.filter((one) => one.address.includes(search.toLowerCase()))) {
      const cells = ["Somebody", ` ${row.address} `, row.status ?? "Pending"].map((textContent) => element("td", {}, { textContent }));
      const tr = element("tr", {}, { querySelectorAll: () => cells });
      const press = (name: string, action: () => void) =>
        out.push(element("button", { "aria-label": name }, { click: () => { log.push(`${name} ${row.address}`); action(); }, closest: () => tr }));
      if ((row.status ?? "Pending") === "Pending") press("Resend invitation", () => { open = row; email = ""; });
      else press("Reset password", () => {});
      press("Delete", () => {});
    }
    if (open) {
      const target = open;
      out.push(
        box({ placeholder: "Email address" }, () => email, (value) => { email = options.stuckBox ? options.stuckBox + value : value; }),
        element("button", {}, {
          click: () => {
            log.push(`send to ${email}`);
            open = null;
            if (options.sends === false) return;
            target.sentTo = email;
            if (options.message !== false) message = `Resend invitation sent to ${email}`;
          },
          innerText: "Send",
        }),
        element("button", {}, { click: () => log.push("print"), innerText: "Print" }),
        element("button", { "aria-label": "Close modal" }, { click: () => { log.push("close"); open = null; } }),
      );
    }
    return out;
  };
  const matching = (query: string) => {
    const [, tag, name, value] = /^(\w+)(?:\[([\w-]+)="(.*)"\])?$/.exec(query) ?? [];
    assert.ok(tag, `the page was asked for "${query}", which this console does not know`);
    return drawn().filter((one) => one.tagName === tag.toUpperCase() && (!name || one.attrs[name] === value));
  };

  const page = {
    $$: async (query: string) => matching(query).map((one) => ({
      click: async () => (one.click as () => void)(),
      evaluate: async (fn: (el: unknown, value?: string) => unknown, value?: string) => fn(one, value),
      type: async (text: string) => { (one as unknown as { value: string }).value += text; },
    })),
    $$eval: async (query: string, fn: (elements: unknown[]) => unknown) => fn(matching(query)),
    // Only the page's text is ever asked for here; it is answered from the state, not from a document.
    evaluate: async () => {
      const text = open ? options.opens?.(open) ?? windowText(open.address, open.sentTo ?? null) : ["Email Control Panel", message].join("\n");
      message = "";
      return text;
    },
    goto: async (url: string) => { log.push(`load ${url}`); search = ""; open = null; message = ""; },
    waitForSelector: async () => ({}),
  };
  const run = () => ensureInvitationSent(page as unknown as ConsolePage, MAILBOX, PERSONAL, async () => {});
  return { log, run, sent: () => log.filter((line) => line.startsWith("send to ")) };
}

const LOAD = "load https://ecp.turbify.com/satopharma.com";
const neighbour: Row = { address: NEIGHBOUR, sentTo: "adel@example.com" };

async function runConsoleCases(): Promise<void> {
  {
    // Made a moment ago: saving the form sent it, so the window is read and nothing more goes out.
    const { log, run, sent } = consoleWith([neighbour, { address: MAILBOX, sentTo: PERSONAL }]);
    assert.equal(await run(), PERSONAL);
    assert.deepEqual(sent(), [], "a new starter already invited gets one email, not two");
    assert.deepEqual(log, [LOAD, `Resend invitation ${MAILBOX}`, "close"], "only their own envelope is pressed, and Delete beside it never is");
  }
  {
    // What an older run left behind: the invitation had gone to Phoenix's own mailbox.
    const { log, run, sent } = consoleWith([neighbour, { address: MAILBOX, sentTo: PHOENIX_MAILBOX }]);
    assert.equal(await run(), PERSONAL);
    assert.deepEqual(sent(), [`send to ${PERSONAL}`], "sent once, to the new starter");
    assert.equal(log.filter((line) => line === LOAD).length, 1, "and the page's own message is enough");
  }
  {
    const { run, sent } = consoleWith([{ address: MAILBOX, sentTo: null }]);
    assert.equal(await run(), PERSONAL, "a mailbox nobody was ever invited to is invited");
    assert.equal(sent().length, 1);
  }
  {
    // The message comes and goes. The window keeps the answer.
    const { log, run, sent } = consoleWith([{ address: MAILBOX, sentTo: PHOENIX_MAILBOX }], { message: false });
    assert.equal(await run(), PERSONAL);
    assert.equal(sent().length, 1, "a missed message never sends it a second time");
    assert.equal(log.filter((line) => line === LOAD).length, 2, "it is read again from a fresh page");
  }
  {
    const { run, sent } = consoleWith([{ address: MAILBOX, sentTo: PHOENIX_MAILBOX }], { sends: false });
    await assert.rejects(run(), (error: unknown) => {
      assert.ok(error instanceof TurbifyJoinerStepError);
      assert.match(error.message, /did not confirm/, "a press Turbify never answered is not an invitation");
      assert.ok(!error.message.includes(PERSONAL) && !error.message.includes(SHOWN_ONCE), "and the log line carries neither the email nor the password");
      return true;
    });
    assert.equal(sent().length, 1);
  }
  {
    // A box that kept something: the password would go to an address nobody chose.
    const { run, sent } = consoleWith([{ address: MAILBOX, sentTo: PHOENIX_MAILBOX }], { stuckBox: "old" });
    await assert.rejects(run(), /did not end up holding exactly the new starter's personal email, so nothing was sent/);
    assert.deepEqual(sent(), []);
  }
  {
    const { run, sent } = consoleWith([{ address: MAILBOX, sentTo: PHOENIX_MAILBOX }], { opens: () => windowText(NEIGHBOUR, PERSONAL) });
    await assert.rejects(run(), /about a different mailbox/);
    assert.deepEqual(sent(), [], "a window about somebody else is neither believed nor used");
  }
  {
    const { log, run } = consoleWith([neighbour, { address: MAILBOX, status: "Active" }]);
    await assert.rejects(run(), /nothing was pressed/, "a mailbox in use has no invitation to send");
    assert.deepEqual(log, [LOAD], "and the neighbour's envelope is not borrowed");
  }
}

// ── 4. the create form ────────────────────────────────────────────────────────────────────────────

function runCreateFormCases(): void {
  const source = stripComments(readFileSync(new URL("../src/lib/new-hire-mailbox/robot/turbify-joiner.ts", import.meta.url), "utf8"));
  const start = source.indexOf("async createMailbox(");
  const end = source.indexOf("async resetAndCapture(", start);
  assert.ok(start > 0 && end > start, "could not find the create step");
  const create = source.slice(start, end).replace(/\s+/g, " ");
  assert.ok(
    create.includes("await fillInvitationEmail(page, ECP_LOCATORS.inviteSendTo, inviteTo);"),
    "the form's Send invite to box takes the new starter's email, checked before the form is saved",
  );
  assert.ok(
    create.indexOf("fillInvitationEmail(") < create.indexOf("submitOpenForm("), "and before the save, because the save is what sends it",
  );
  assert.ok(!create.includes("TURBIFY_INVITE_RECIPIENT"), "a new hire's invitation never goes to Phoenix's own mailbox again");
  assert.equal(
    create.split("ensureInvitationSent(page, address, inviteTo)").length - 1, 2,
    "a mailbox just made and one found still Pending are both proved invited",
  );
  assert.match(
    create, /catch \(error\) \{ throw new TurbifyJoinerStepError\([^;]*\{ mailboxCreated: true \}/,
    "a mailbox that was made but not proved invited says that it exists",
  );
}

// ── 5. who was invited, and when ──────────────────────────────────────────────────────────────────

const taskRow = (id: string, key: string, over: Record<string, unknown> = {}) => ({
  email_address: null, employee_hr_id: key.toUpperCase(), employee_hr_id_key: key, id, invited_at: null, invited_to: null,
  opened_at: "2026-12-30T10:00:00Z", source: "manual_add", status: "pending", ...over,
});

async function runRecordCases(): Promise<void> {
  const database: StandIn = {
    tables: {
      new_hire_mailbox_tasks: [taskRow("t1", "zz-1"), taskRow("t2", "zz-2"), taskRow("t3", "zz-3", { status: "not_needed" })],
    },
  };
  await withPostgrestStandIn(database, async (seen) => {
    await recordNewHireInvitation({ address: MAILBOX, hrId: "ZZ-1", invitedTo: "Elsayed.Test@Example.com" });
    const [mine, other] = database.tables.new_hire_mailbox_tasks;
    assert.equal(mine.invited_to, PERSONAL);
    assert.ok(Date.parse(String(mine.invited_at)) > 0, "with the time it went");
    assert.equal(mine.email_address, MAILBOX, "and the address that was made");
    assert.equal(mine.status, "pending", "invited is not connected: they still have to open it");
    assert.equal(other.invited_at, null, "nobody else is marked");
    assert.equal(writesTo(seen, "new_hire_mailbox_tasks").length, 1);

    await assert.rejects(
      recordNewHireInvitation({ address: MAILBOX, hrId: "ZZ-3", invitedTo: PERSONAL }), /was not found to write it on/,
      "an invitation with nowhere to be written is an error, never a quiet success",
    );
  });

  // The page and the robot read the same row: who, when, and where the next one would go.
  const employee = (hrId: string, name: string, personalEmail: string | null) => ({
    employment_status: "active", full_name: name, hire_date: "2027-01-02", hr_id: hrId, personal_email: personalEmail,
    work_email: `${name.toLowerCase().replace(" ", ".")}@satopharma.com`,
  });
  const page: StandIn = {
    tables: {
      app_auth_users: [],
      employees: [employee("ZZ-1", "Mona Test", "mona@example.com"), employee("ZZ-2", "Nour Test", null), employee("ZZ-4", "Rana Test", "rana@satopharma.com")],
      new_hire_mailbox_tasks: [
        taskRow("t1", "zz-1", { invited_at: "2026-12-31T06:38:20+00:00", invited_to: "mona@example.com" }), taskRow("t2", "zz-2"), taskRow("t4", "zz-4"),
      ],
    },
  };
  await withPostgrestStandIn(page, async () => {
    const queue = await getNewHireMailboxQueue();
    const byHr = new Map(queue.pending.map((task) => [task.subject.hrId.toUpperCase(), task]));
    assert.equal(byHr.get("ZZ-1")?.invitedTo, "mona@example.com");
    assert.equal(byHr.get("ZZ-1")?.invitedAt, "2026-12-31T06:38:20+00:00");
    assert.equal(byHr.get("ZZ-1")?.subject.personalEmail, "mona@example.com");
    assert.equal(byHr.get("ZZ-2")?.subject.personalEmail, null, "none on the record reads as none");
    assert.equal(byHr.get("ZZ-4")?.subject.personalEmail, null, "a company address in that field is not somewhere to send it either");
  });
}

// ── 6. what the notice says ───────────────────────────────────────────────────────────────────────

function runNoticeCases(): void {
  const subject: NewHireMailboxSubject = {
    displayName: "Mona Test", emailAddress: "mona.test@satopharma.com", hireDate: "2027-01-02", hrId: "ZZ-1",
    jobTitle: "Medical Representative", lineName: "Pedia", personalEmail: "mona@example.com",
  };
  assert.equal(DAYS_BEFORE_FIRST_DAY, ROBOT_MAX_DAYS_BEFORE_HIRE, "the notice and the page promise the robot's own number of days");
  const ready = newHireMailboxMessage(subject);
  assert.ok(ready.includes("mona.test@satopharma.com") && ready.includes("mona@example.com"));
  assert.match(ready, /Nothing for you to do\.$/);
  assert.equal(newHireMailboxTitle(subject), "New employee: Mona Test", "with nothing missing the title asks for nothing");

  const noPersonal = { ...subject, personalEmail: null };
  assert.match(newHireMailboxMessage(noPersonal), /without a personal email\. Add it to their employee record/);
  assert.match(newHireMailboxTitle(noPersonal), /company email needed/);
  assert.equal(newHireMailboxDetails(noPersonal).find((detail) => detail.label === INVITATION_GOES_TO)?.value, NO_PERSONAL_EMAIL);

  const neither = newHireMailboxMessage({ ...subject, emailAddress: null, personalEmail: null });
  assert.match(neither, /without a company email/);
  assert.match(neither, /Add their personal email there too/);

  // A failed read is not "no personal email": the notice must not send anybody to add one that is there.
  const unread = { ...subject, personalEmail: undefined };
  assert.match(newHireMailboxMessage(unread), /sends the invitation to their personal email/);
  assert.equal(newHireMailboxTitle(unread), "New employee: Mona Test");
  assert.equal(newHireMailboxDetails(unread).find((detail) => detail.label === INVITATION_GOES_TO)?.value, "Not recorded");
}

export async function runNewHireMailboxInvitationTests(): Promise<void> {
  runWhoCases();
  runReadingCases();
  await runConsoleCases();
  runCreateFormCases();
  await runRecordCases();
  runNoticeCases();
}
