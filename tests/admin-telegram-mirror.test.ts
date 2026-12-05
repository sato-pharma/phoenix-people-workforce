import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ADMIN_STANDING_EMAIL,
  MIRROR_RETRY_DELAYS_MS,
  buildAdminMirrorMessage,
  connectionDropReason,
  isTelegramConnectionDrop,
  sendMirrorCopy,
} from "@/lib/email/admin-telegram-mirror.ts";
import { shouldMirrorEmailToAdminTelegram } from "@/lib/email/transactional-types.ts";

/**
 * Every automated email must fire a Telegram "twin" to the standing admin — since 2026-11-06 his
 * only copy (the always-BCC it once mirrored was stopped: "Stop the BCC copies") — and that mirror
 * must never be able to break the email send.
 */
export async function runAdminTelegramMirrorTests() {
  // --- The standing admin is the owner's own mailbox identity ---------------------
  assert.equal(
    ADMIN_STANDING_EMAIL,
    "omar.anwar@satopharma.com",
    "the Telegram mirror targets the standing admin, the owner's own mailbox identity",
  );

  // --- Subject → title, recipient + body preview into the message -------------------
  const basic = buildAdminMirrorMessage({
    subject: "Direct order pending approval",
    to: ["anwar.gaweesh@satopharma.com"],
    text: "A new direct order from Cairo is waiting for your approval.",
  });
  assert.equal(basic.title, "Direct order pending approval", "the email subject becomes the Telegram title");
  assert.match(basic.message, /To: anwar\.gaweesh@satopharma\.com/, "the visible recipient is shown");
  assert.match(basic.message, /waiting for your approval/, "the body preview is included");

  // --- A blank subject falls back to a stable title, never empty --------------------
  const noSubject = buildAdminMirrorMessage({ subject: "  ", to: ["a@b.com"] });
  assert.equal(noSubject.title, "Phoenix email", "a blank subject falls back to a stable title");

  // --- HTML-only mail is stripped to readable text ----------------------------------
  const fromHtml = buildAdminMirrorMessage({
    subject: "Expense needs review",
    to: ["mgr@satopharma.com"],
    html: "<div><b>Rasha</b> submitted <i>647.61 EGP</i></div>",
  });
  assert.doesNotMatch(fromHtml.message, /<[^>]+>/, "no HTML tags survive into the Telegram text");
  assert.match(fromHtml.message, /Rasha submitted 647\.61 EGP/, "the visible text is preserved");

  // --- Long recipient lists are summarised, not dumped ------------------------------
  const many = buildAdminMirrorMessage({
    subject: "Fan-out",
    to: ["a@x.com", "b@x.com", "c@x.com", "d@x.com", "e@x.com", "f@x.com", "g@x.com"],
  });
  assert.match(many.message, /\(\+2 more\)/, "recipients beyond the shown cap are counted, not listed");

  // --- Over-long previews are truncated with an ellipsis ----------------------------
  const long = buildAdminMirrorMessage({ subject: "s", to: ["a@b.com"], text: "x".repeat(900) });
  assert.ok(long.message.length < 900, "an over-long preview is truncated");
  assert.match(long.message, /…$/, "a truncated preview ends with an ellipsis");

  // --- Wiring: the mirror is invoked from the ONE email chokepoint, safely -----------
  const sendSource = readFileSync("src/lib/email/send-phoenix-email.ts", "utf8");
  assert.match(sendSource, /mirrorEmailToAdminTelegram/, "the send path calls the Telegram mirror");
  assert.match(
    sendSource,
    /sendPreparedEmailWithFailover\(prepared\)[\s\S]*mirrorEmailToAdminTelegram/,
    "the mirror fires AFTER the email is dispatched, never before",
  );
  // Since 23 Oct 2026 the gate is one decision, shouldMirrorEmailToAdminTelegram, which also withholds
  // the two credential emails (owner: "Skip credential emails"). It is still fed the testing redirect,
  // and the call stays fire-and-forget.
  assert.match(
    sendSource,
    /if \(shouldMirrorEmailToAdminTelegram\(\{ credentialEmail: input\.credentialEmail, testingRedirectActive: Boolean\(testingRecipients\) \}\)\) \{\s*void mirrorEmailToAdminTelegram/,
    "the mirror is fire-and-forget (void) and skipped in testing-redirect mode",
  );
  assert.equal(
    shouldMirrorEmailToAdminTelegram({ credentialEmail: null, testingRedirectActive: true }),
    false,
    "the mirror is fire-and-forget (void) and skipped in testing-redirect mode",
  );
  assert.equal(shouldMirrorEmailToAdminTelegram({ credentialEmail: null, testingRedirectActive: false }), true, "an ordinary email keeps its Telegram twin");

  // --- Wiring: the mirror module can never throw into the caller ---------------------
  const mirrorSource = readFileSync("src/lib/email/admin-telegram-mirror.ts", "utf8");
  assert.match(mirrorSource, /sendTelegramNotification/, "the mirror sends via the shared Telegram client");
  assert.match(mirrorSource, /catch \(error\)/, "the mirror swallows failures so email is never affected");

  await runMirrorRetryTests();
}

/** undici's own shape for a dropped connection: a TypeError "fetch failed" with the reason in `cause`. */
function connectionDrop(code = "ECONNRESET", message = "read ECONNRESET"): TypeError {
  return new TypeError("fetch failed", { cause: Object.assign(new Error(message), { code }) });
}

/**
 * A DROPPED CONNECTION IS RETRIED; TELEGRAM'S OWN ANSWER IS NOT (5 Dec 2026). All 23 of the mirror's
 * production failures from 3 Oct to 5 Dec were a bare `fetch failed` on its single try, and each lost
 * an email's only copy.
 */
async function runMirrorRetryTests() {
  const copy = { chatId: "100", message: "To: a@b.com", title: "Leave approved" };
  const scripted = (outcomes: Array<Error | "ok">) => {
    const calls: string[] = [];
    const waits: number[] = [];
    let index = 0;
    return {
      calls,
      waits,
      deps: {
        send: async (sent: typeof copy) => {
          calls.push(sent.chatId);
          const outcome = outcomes[Math.min(index, outcomes.length - 1)];
          index += 1;
          if (outcome !== "ok") throw outcome;
        },
        sleep: async (ms: number) => {
          waits.push(ms);
        },
      },
    };
  };

  // --- One dropped connection, then the copy goes through on the next try ----------------
  const recovered = scripted([connectionDrop(), "ok"]);
  const recoveredOutcome = await sendMirrorCopy(copy, recovered.deps);
  assert.deepEqual(recoveredOutcome, { attempts: 2, ok: true }, "a copy whose first try dropped is sent on the retry, not lost");
  assert.deepEqual(recovered.waits, [MIRROR_RETRY_DELAYS_MS[0]], "the retry waits the first delay before reconnecting");

  // --- A connection that keeps dropping is given up after every retry, with its error ------
  const dead = scripted([connectionDrop("UND_ERR_SOCKET", "other side closed")]);
  const deadOutcome = await sendMirrorCopy(copy, dead.deps);
  assert.equal(deadOutcome.ok, false, "a copy that never got through reports itself as not sent");
  assert.equal(deadOutcome.attempts, MIRROR_RETRY_DELAYS_MS.length + 1, "it tries once, then once per retry delay, and no more");
  assert.deepEqual(dead.waits, [...MIRROR_RETRY_DELAYS_MS], "each retry waits its own delay");
  assert.equal(dead.calls.length, MIRROR_RETRY_DELAYS_MS.length + 1, "no send beyond the last retry");
  assert.ok(!deadOutcome.ok && isTelegramConnectionDrop(deadOutcome.error), "the last error comes back for the log");

  // --- Telegram's own refusal is final: no retry, no wait ---------------------------------
  const refused = scripted([new Error("Bad Request: chat not found")]);
  const refusedOutcome = await sendMirrorCopy(copy, refused.deps);
  assert.equal(refusedOutcome.attempts, 1, "a refusal from Telegram is not retried");
  assert.deepEqual(refused.waits, [], "a refusal is logged at once, with no wait");

  // --- A timeout may already have delivered the message: no retry --------------------------
  const timedOut = scripted([new Error("Telegram request timed out.")]);
  assert.equal((await sendMirrorCopy(copy, timedOut.deps)).attempts, 1, "a timeout is not retried, so no copy is sent twice");

  // --- What counts as a dropped connection ----------------------------------------------
  assert.equal(isTelegramConnectionDrop(connectionDrop()), true, "undici's fetch failed is a dropped connection");
  assert.equal(isTelegramConnectionDrop(new Error("Google Drive metadata fetch failed.")), false, "our own sentence that ends in fetch failed is not");
  assert.equal(isTelegramConnectionDrop("fetch failed"), false, "a bare string is not an Error from undici");

  // --- The row now names WHY the connection dropped ---------------------------------------
  assert.equal(connectionDropReason(connectionDrop()), "ECONNRESET read ECONNRESET", "undici's cause is read: code, then message");
  assert.equal(
    connectionDropReason(connectionDrop("UND_ERR_SOCKET", "other side closed")),
    "UND_ERR_SOCKET other side closed",
    "a socket closed by the far side is named",
  );
  assert.equal(connectionDropReason(new Error("Bad Request: chat not found")), null, "an error with no cause adds no label");
  assert.equal(connectionDropReason(null), null, "nothing thrown, nothing named");

  // --- Wiring: the mirror sends through the retrying helper and logs the reason ------------
  const mirrorSource = readFileSync("src/lib/email/admin-telegram-mirror.ts", "utf8");
  assert.match(
    mirrorSource,
    /await sendMirrorCopy\(\{ chatId, message, title \}\)/,
    "every chat's copy goes through sendMirrorCopy, not a single bare send",
  );
  assert.match(mirrorSource, /cause: connectionDropReason\(outcome\.error\)/, "the failure row carries undici's reason");
}
