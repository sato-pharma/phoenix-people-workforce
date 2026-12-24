import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";

import { backoffMs, enqueueInbound, shouldDeadLetter } from "../src/lib/recruitment/inbound/intake-queue.ts";
import { emailQueueKey } from "../src/lib/recruitment/inbound/email-poll-planner.ts";
import { fetchAndParseEmailMessagesByUid } from "../src/lib/recruitment/inbound/email-poller.ts";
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

export async function runRecruitmentInboundQueueTests() {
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
