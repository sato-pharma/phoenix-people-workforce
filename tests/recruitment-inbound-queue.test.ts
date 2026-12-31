import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";

import { backoffMs, enqueueInbound, shouldDeadLetter } from "../src/lib/recruitment/inbound/intake-queue.ts";
import { emailQueueKey } from "../src/lib/recruitment/inbound/email-poll-planner.ts";
import { fetchAndParseEmailMessagesByUid, pollFolder } from "../src/lib/recruitment/inbound/email-poller.ts";
import { processEmailRow } from "../src/lib/recruitment/inbound/intake-worker.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

/** 24 Dec 2026: Yahoo refused every login for a while, and an emailed CV was given up on after 16 minutes. */
async function anEmailedCvOutlastsAMailOutage() {
  const standIn: StandIn = { tables: { ats_inbound_intake_queue: [] } };
  await withPostgrestStandIn(standIn, async () => {
    await enqueueInbound({
      channel: "email",
      payload: { folderPath: "INBOX", kind: "email", mailboxLabel: "hr", messageId: null, uid: 7 },
      providerMessageId: "email:hr:1:7",
      source: "email_poll",
    });
  });
  // A row that names no limit gets the table's own default, five.
  const tries = Number(standIn.tables.ats_inbound_intake_queue[0]?.max_attempts ?? 5);
  let waited = 0;
  for (let attempt = 1; !shouldDeadLetter(attempt, tries); attempt += 1) waited += backoffMs(attempt);
  assert.ok(waited >= 5 * 60 * 60_000, `an emailed CV is tried for five hours before anybody is told it is lost, not ${waited / 60_000} minutes`);
}

/** A mail server that greets, then turns every login down in Yahoo's own words. */
async function aRefusedLoginIsNamed() {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.write("* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN SASL-IR] ready\r\n");
    socket.on("data", (data) => {
      for (const line of data.toString("utf8").split("\r\n").filter(Boolean)) {
        const [tag, command] = line.split(" ");
        if (/^(AUTHENTICATE|LOGIN)$/i.test(command ?? "")) socket.write(`${tag} NO [SERVERBUG] AUTHENTICATE Server error - Please try again later\r\n`);
        else if (/^LOGOUT$/i.test(command ?? "")) socket.end(`* BYE\r\n${tag} OK\r\n`);
        else socket.write(`${tag} OK\r\n`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const saved = process.env.RECRUITMENT_EMAIL_INBOXES_JSON;
  process.env.RECRUITMENT_EMAIL_INBOXES_JSON = JSON.stringify([
    { host: "127.0.0.1", label: "hr", password: "x", port: (server.address() as AddressInfo).port, secure: false, user: "hr@test.local" },
  ]);
  try {
    await assert.rejects(fetchAndParseEmailMessagesByUid("hr", "INBOX", 7), (error: Error) => {
      assert.match(error.message, /^hr mailbox: .*Server error - Please try again later/, "the queue and its alert carry the server's own words");
      assert.doesNotMatch(error.message, /app password|Command failed/, "and never blame a password the server did not refuse");
      return true;
    });
  } finally {
    if (saved === undefined) delete process.env.RECRUITMENT_EMAIL_INBOXES_JSON;
    else process.env.RECRUITMENT_EMAIL_INBOXES_JSON = saved;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const TEXT = { childNodes: [{ type: "text/plain" }, { type: "text/html" }], type: "multipart/alternative" };
const WITH_FILE = { childNodes: [TEXT, { disposition: "attachment", type: "application/pdf" }], type: "multipart/mixed" };

/** The Super Admin and an empty notification centre. `nobodyToTell`: the list of who to tell cannot be read. */
const people = (nobodyToTell = false): StandIn => ({
  ...(nobodyToTell ? { failReads: { app_auth_users: { body: { code: "57014", message: "statement timeout" }, status: 500 } } } : {}),
  tables: {
    app_auth_users: [
      { auth_email: "admin@example.com", hr_id: "B-10", is_active: true, role: "Super Admin" },
      { auth_email: "ta@example.com", hr_id: "TA-1", is_active: true, role: "HR Resourcing" },
    ],
    ats_cv_intake_events: [],
    notification_deliveries: [],
    notification_events: [],
  },
});

/** One new email per entry, polled by the real folder poll. Returns what was queued and where the cursor stopped. */
async function poll(
  emails: Array<{ from: string; bodyStructure?: unknown; subject?: string }>,
  { folderPath = "INBOX", senderReadFails = false, world = people() }: { folderPath?: string; senderReadFails?: boolean; world?: StandIn } = {},
) {
  const messages = emails.map((email, index) => ({
    bodyStructure: email.bodyStructure,
    envelope: { from: [{ address: email.from }], subject: email.subject },
    uid: 101 + index,
  }));
  const client = {
    async *fetch(range: string) {
      if (senderReadFails) throw new Error("Command failed");
      yield* messages.filter((message) => range.split(",").includes(String(message.uid)));
    },
    getMailboxLock: async () => ({ release() {} }),
    mailbox: { uidNext: 101 + messages.length, uidValidity: BigInt(1) },
    search: async () => messages.map((message) => message.uid),
  };
  const standIn = world;
  standIn.tables.ats_email_intake_cursors = [{ imap_uidvalidity: 1, last_processed_uid: 100, mailbox_label: "hr" }];
  standIn.tables.ats_inbound_intake_queue = [];
  await withPostgrestStandIn(standIn, async () => {
    const mailClient = client as unknown as Parameters<typeof pollFolder>[0];
    const summary = await pollFolder(mailClient, { cursorLabel: "hr", folderPath }, { mailboxLabel: "hr" });
    assert.equal(summary.error, undefined, "the poll itself reports no failure");
  });
  return {
    cursor: Number(standIn.tables.ats_email_intake_cursors[0].last_processed_uid),
    queued: standIn.tables.ats_inbound_intake_queue.map((row) => emails[(row.payload as { uid: number }).uid - 101].from),
  };
}

/** 24 Dec 2026: the "Inbound CV needs manual review" alert was about a LinkedIn job alert. */
async function linkedInsOwnMailIsNeverQueued() {
  const alert = "jobalerts-noreply@linkedin.com";
  assert.deepEqual(
    await poll([{ bodyStructure: TEXT, from: "applicant@example.com" }, { bodyStructure: TEXT, from: "JobAlerts-NoReply@LinkedIn.com" }, { bodyStructure: TEXT, from: "invitations@linkedin.com" }]),
    { cursor: 103, queued: ["applicant@example.com"] },
    "a LinkedIn alert is not queued, the applicant beside it is, and the cursor moves past both",
  );
  // A skipped applicant is lost without a trace, so every doubt is queued.
  const doubts = [
    { bodyStructure: WITH_FILE, from: alert },
    { bodyStructure: undefined, from: alert },
    { bodyStructure: TEXT, from: "messaging-digest-noreply@linkedin.com" },
    { bodyStructure: TEXT, from: "someone@linkedin.com" },
    { bodyStructure: TEXT, from: "jobalerts-noreply@linkedin.com.example.com" },
  ];
  assert.deepEqual((await poll(doubts)).queued, doubts.map((email) => email.from), "a file, an unread structure, a person's message or another sender is read as before");
  assert.deepEqual(await poll([{ bodyStructure: TEXT, from: alert }], { senderReadFails: true }), { cursor: 101, queued: [alert] }, "a failed sender read queues everything");
}

/** 13 Dec 2026, 00:35: LinkedIn sent hr@ these four in one minute, and nobody was told. */
async function aFailedLinkedInPaymentIsTold() {
  const billing = (subject: string) => ({ bodyStructure: TEXT, from: "billing-noreply@linkedin.com", subject });
  const failed = "Your Job Views payment failed";
  const four = [billing(failed), billing(failed), billing(`Reminder: ${failed}`), billing(`Reminder: ${failed}`)];

  const world = people();
  assert.deepEqual((await poll(four, { world })).queued, [], "the emails themselves stay out of the CV queue");
  await poll([billing(`Reminder: ${failed}`)], { world });
  const told = world.tables.notification_events!;
  assert.deepEqual(told.map((row) => [row.event_type, row.employee_hr_id]), [["recruitment_linkedin_payment_failed", "B-10"]], "one alert that day, to the Super Admin alone");
  assert.match(JSON.stringify(told[0]!.metadata), /Your Job Views payment failed/);
  assert.deepEqual(world.tables.notification_deliveries!.map((row) => row.channel).sort(), ["in_app", "telegram"], "on Telegram, never by email");

  const silent = people();
  await poll([billing("Your receipt for Job Views"), billing("Your payment was received"), { ...billing(failed), from: "jobalerts-noreply@linkedin.com" }], { world: silent });
  await poll([billing(failed)], { folderPath: "Bulk Mail", world: silent });
  assert.deepEqual(silent.tables.notification_events, [], "a receipt, another sender and a junk email raise nothing");

  // He could not be told: the email is queued, and the worker keeps trying until he is.
  assert.equal((await poll(four, { world: people(true) })).queued.length, 4, "an alert that failed is not lost");
  const readMail: typeof fetchAndParseEmailMessagesByUid = async () => [
    { attachment: null, candidate: { email: null, fullName: "LinkedIn", notes: null, phone: null }, providerMessageId: "<payment@test>", senderIdentifier: "billing-noreply@linkedin.com", subject: failed },
  ];
  const row = { folderPath: "INBOX", kind: "email" as const, mailboxLabel: "hr", messageId: null, uid: 101 };
  const stillNobody = people(true);
  await withPostgrestStandIn(stillNobody, () => assert.rejects(processEmailRow(row, readMail), /could not be told/));
  assert.deepEqual(stillNobody.tables.ats_cv_intake_events, [], "the row is left for another try");
  const later = people();
  await withPostgrestStandIn(later, async () => void (await processEmailRow(row, readMail)));
  assert.equal(later.tables.notification_events!.length, 1, "told by the worker");
}

export async function runRecruitmentInboundQueueTests() {
  await aFailedLinkedInPaymentIsTold();
  await linkedInsOwnMailIsNeverQueued();
  await anEmailedCvOutlastsAMailOutage();
  await aRefusedLoginIsNamed();

  // --- backoffMs: exponential, capped -----------------------------------------------------------
  // `attempts` is the post-claim attempt number (the claim RPC increments before the worker runs),
  // so attempt 1's failure waits the base delay, then it doubles.
  assert.equal(backoffMs(1), 30_000, "first failure waits the base 30s");
  assert.equal(backoffMs(2), 60_000);
  assert.equal(backoffMs(3), 120_000);
  assert.equal(backoffMs(4), 240_000);
  assert.equal(backoffMs(10), 60 * 60_000, "backoff is capped at 1h so a poison message doesn't wait days");
  assert.equal(backoffMs(0), 30_000, "attempts below 1 clamp to the base, never a zero/negative wait");
  assert.equal(backoffMs(-5), 30_000);

  // --- shouldDeadLetter: the retry boundary -----------------------------------------------------
  assert.equal(shouldDeadLetter(1, 5), false);
  assert.equal(shouldDeadLetter(4, 5), false, "still has one attempt left");
  assert.equal(shouldDeadLetter(5, 5), true, "used up its attempts -> dead-letter, not an infinite loop");
  assert.equal(shouldDeadLetter(6, 5), true, "a re-claimed stale row past the limit is still terminal");

  // --- emailQueueKey: UIDVALIDITY-scoped dedupe key ---------------------------------------------
  // UIDVALIDITY is baked in so a server-side mailbox rebuild (UIDs reset to 1) can't map a fresh
  // message onto an old message's key and have the unique index silently drop it as a duplicate.
  assert.equal(emailQueueKey("hr", BigInt(1742203931), 20909), "email:hr:1742203931:20909");
  assert.equal(emailQueueKey("hr:junk", 55, 12), "email:hr:junk:55:12", "the junk folder keeps its own key namespace");
  assert.notEqual(
    emailQueueKey("hr", 1, 100),
    emailQueueKey("hr", 2, 100),
    "the same UID under a new UIDVALIDITY is a different key, so a rebuilt mailbox re-ingests rather than dropping",
  );
}
