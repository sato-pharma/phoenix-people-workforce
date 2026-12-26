import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ADMIN_MIRROR_COPIES_TABLE,
  ADMIN_STANDING_EMAIL,
  MIRROR_FOLD_WINDOW_MS,
  MIRROR_RETRY_DELAYS_MS,
  adminMirrorCopyRow,
  adminMirrorSkipRow,
  buildAdminMirrorMessage,
  clearAdminTelegramChatCache,
  connectionDropReason,
  createMirrorFoldState,
  deliverAdminMirrorCopy,
  emailReachesStandingAdmin,
  isTelegramConnectionDrop,
  mirrorEmailToAdminTelegram,
  mirrorFoldKey,
  recordAdminMirrorSkip,
  sendMirrorCopy,
} from "@/lib/email/admin-telegram-mirror.ts";
import { adminMirrorWithheldBecause, shouldMirrorEmailToAdminTelegram } from "@/lib/email/transactional-types.ts";
import { adminTelegramCoversNoticeEmail } from "@/lib/notifications/admin-telegram-covered.ts";

import { withPostgrestStandIn, writesTo, writtenRow, type Row } from "./support/postgrest-stand-in.ts";

/**
 * Every automated email must fire a Telegram "twin" to the standing admin — since 2026-11-06 his
 * only copy (the always-BCC it once mirrored was stopped: "Stop the BCC copies") — and that mirror
 * must never be able to break the email send.
 */
export async function runAdminTelegramMirrorTests() {
  // --- A break mark inside an address is not a space ------------------------------
  assert.ok(
    buildAdminMirrorMessage({
      html: "<td>sample.<wbr />person@<wbr />satopharma.<wbr>com</td>",
      subject: "Details",
      to: ["someone@satopharma.com"],
    }).message.includes("sample.person@satopharma.com"),
    "an address that may wrap on a phone reads as one address in the Telegram copy",
  );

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
    /if \(shouldMirrorEmailToAdminTelegram\(\{ adminAlreadyOnTelegram, credentialEmail: input\.credentialEmail, testingRedirectActive: Boolean\(testingRecipients\) \}\)\) \{\s*void mirrorEmailToAdminTelegram/,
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
  runAdminTelegramCoveredTests();
  await runMirrorFoldTests();
  await runMirrorCopyLogTests();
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
  assert.deepEqual(recoveredOutcome, { attempts: 2, messageId: null, ok: true }, "a copy whose first try dropped is sent on the retry, not lost");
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
    /await sendMirrorCopy\(\{ chatId, message, title \}, \{ send: deps\.send, sleep: deps\.sleep \}\)/,
    "every chat's copy goes through sendMirrorCopy, not a single bare send",
  );
  assert.match(mirrorSource, /await deliverAdminMirrorCopy\(chatId, email, deps\)/, "every chat's copy goes through the fold first");
  assert.match(mirrorSource, /cause: connectionDropReason\(outcome\.error\)/, "the failure row carries undici's reason");
}

/**
 * ONE NOTICE, ONE TELEGRAM MESSAGE (owner, 21 Dec 2026, "Fix the duplicates"). A notice to the standing
 * admin that goes by email and by his own Telegram reached his chat twice: his notice, then the copy of
 * its email — 94 times in the 30 days to 21 Dec.
 */
function runAdminTelegramCoveredTests() {
  // --- His own address, in any of the three lists, in any written form -------------------
  assert.equal(emailReachesStandingAdmin(["omar.anwar@satopharma.com"]), true);
  assert.equal(emailReachesStandingAdmin(["  Omar.Anwar@SatoPharma.com "]), true, "case and spaces do not hide him");
  assert.equal(emailReachesStandingAdmin(["Omar Gawish <omar.anwar@satopharma.com>"]), true, "a named address is read inside its brackets");
  assert.equal(emailReachesStandingAdmin(["care.phx@satopharma.com", null, "x@satopharma.com"]), false, "mail to other people is not his");
  assert.equal(emailReachesStandingAdmin(["notomar.anwar@satopharma.com"]), false, "a longer address that ends like his is not his");

  // --- The decision: withheld only on the engine's word --------------------------------------
  assert.equal(
    shouldMirrorEmailToAdminTelegram({ adminAlreadyOnTelegram: true, credentialEmail: null, testingRedirectActive: false }),
    false,
    "the email half of a notice his own Telegram already carries gets no copy",
  );
  assert.equal(
    shouldMirrorEmailToAdminTelegram({ adminAlreadyOnTelegram: false, credentialEmail: null, testingRedirectActive: false }),
    true,
    "every other email keeps its copy",
  );

  // --- The engine's rule: every condition must hold, so a doubt keeps the copy ----------------
  const covered = {
    channels: ["in_app", "email", "telegram", "push"],
    connected: true,
    genericOnly: false,
    moduleTelegramOff: false,
    recipientEmail: ADMIN_STANDING_EMAIL,
    telegramAllowed: true,
    telegramEnabled: true,
  };
  assert.equal(adminTelegramCoversNoticeEmail(covered), true, "his notice, by email and Telegram, his Telegram on and connected");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, recipientEmail: "hr@satopharma.com" }), false, "someone else's notice keeps the copy");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, channels: ["in_app", "email", "push"] }), false, "a notice with no Telegram half keeps the copy");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, channels: ["in_app", "telegram"] }), false, "a notice with no email has no copy to withhold");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, telegramEnabled: false }), false, "his Telegram switched off keeps the copy");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, moduleTelegramOff: true }), false, "Telegram off for this module keeps the copy");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, telegramAllowed: false }), false, "Telegram not allowed for this notice keeps the copy");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, genericOnly: true }), false, "a generic Telegram line keeps the copy, where he reads what it says");
  assert.equal(adminTelegramCoversNoticeEmail({ ...covered, connected: false }), false, "an unconnected Telegram keeps the copy");

  // --- Wiring: the engine works it out once and hands it to both email branches ----------------
  const system = readFileSync("src/lib/notifications/system.ts", "utf8");
  assert.match(
    system,
    /const adminTelegramCovered = await noticeTelegramReachesStandingAdmin\(input, recipient, preferences, deliveryChannels\);/,
    "the engine asks once, before the channel loop",
  );
  assert.equal(
    (system.match(/buildChannelEmailInput\(input, recipient, input\.priority \?\? policy\.priority, adminTelegramCovered\)/g) ?? []).length,
    2,
    "the live email and the one held for quiet hours both carry the answer",
  );
  assert.match(system, /\} catch \{\s*return false;\s*\}/, "a read that fails keeps the copy");
  const email = readFileSync("src/lib/notifications/email.ts", "utf8");
  assert.equal(
    (email.match(/adminTelegramCovered: input\.adminTelegramCovered === true,/g) ?? []).length,
    2,
    "both email roads (templated and plain) pass it on",
  );
  const templates = readFileSync("src/lib/email-templates/service.ts", "utf8");
  assert.match(templates, /adminTelegramCovered: input\.adminTelegramCovered === true,/, "the templated road hands it to sendPhoenixEmail");
  const send = readFileSync("src/lib/email/send-phoenix-email.ts", "utf8");
  assert.match(
    send,
    /const adminAlreadyOnTelegram =\s*input\.adminTelegramCovered === true && emailReachesStandingAdmin\(\[\.\.\.prepared\.to, \.\.\.\(prepared\.cc \?\? \[\]\), \.\.\.\(prepared\.bcc \?\? \[\]\)\]\);/,
    "the copy is withheld only while his own address is among the email's real recipients",
  );
}

/**
 * THE SAME EMAIL WITHIN TEN MINUTES IS FOLDED INTO THE COPY HE ALREADY HAS (owner, 21 Dec 2026). The
 * targets notice goes once per team, To care.phx@ with the team in Bcc: 8 identical-looking Anti
 * Infective copies and 6 CNS copies between 13:49 and 13:53 Cairo that day.
 */
async function runMirrorFoldTests() {
  const targets = (team: string[]) => ({
    bcc: team,
    subject: "Your Oct, Nov, Dec 2026 target is on Phoenix",
    text: "Dear Anti Infective Colleagues, your target for Oct, Nov, Dec 2026 is now on Phoenix.",
    to: ["care.phx@satopharma.com"],
  });
  const harness = (sendOutcomes: Array<Error | string> = ["501"]) => {
    const sent: Array<{ chatId: string; message: string; title: string }> = [];
    const edits: Array<{ chatId: string; messageId: string; message: string; title: string }> = [];
    let clock = 1_000_000;
    let index = 0;
    let editOk = true;
    return {
      advance: (ms: number) => {
        clock += ms;
      },
      deps: {
        edit: async (edit: { chatId: string; messageId: string; message: string; title: string }) => {
          edits.push(edit);
          return editOk ? ({ ok: true } as const) : ({ error: "Bad Request: message to edit not found", ok: false } as const);
        },
        now: () => clock,
        send: async (copy: { chatId: string; message: string; title: string }) => {
          sent.push(copy);
          const outcome = sendOutcomes[Math.min(index, sendOutcomes.length - 1)];
          index += 1;
          if (outcome instanceof Error) throw outcome;
          return { providerMessageId: outcome, skipped: false };
        },
        sleep: async () => undefined,
        state: createMirrorFoldState(),
      },
      edits,
      failEdits: () => {
        editOk = false;
      },
      sent,
    };
  };

  // --- The Bcc is shown, so copies to different teams no longer read the same ---------------------
  const shown = buildAdminMirrorMessage(targets(["rep1@satopharma.com", "dm1@satopharma.com"]));
  assert.match(shown.message, /To: care\.phx@satopharma\.com/, "the visible To is still shown");
  assert.match(shown.message, /Bcc: rep1@satopharma\.com, dm1@satopharma\.com/, "the real recipients behind it are shown too");
  assert.doesNotMatch(shown.message, /went out/, "a single email says nothing about repeats");

  // --- A repeat edits the first copy: one message, every recipient counted --------------------------
  const fold = harness();
  const first = await deliverAdminMirrorCopy("100", targets(["rep1@satopharma.com", "dm1@satopharma.com"]), fold.deps);
  fold.advance(60_000);
  const second = await deliverAdminMirrorCopy("100", targets(["rep2@satopharma.com", "dm1@satopharma.com"]), fold.deps);
  fold.advance(60_000);
  const third = await deliverAdminMirrorCopy("100", targets(["rep3@satopharma.com"]), fold.deps);
  assert.deepEqual(first, { attempts: 1, kind: "sent", messageId: "501" }, "the first copy is sent");
  assert.deepEqual(second, { kind: "folded", messageId: "501", sends: 2 }, "the second is folded into it");
  assert.deepEqual(third, { kind: "folded", messageId: "501", sends: 3 }, "and the third");
  assert.equal(fold.sent.length, 1, "three identical emails reach his chat as ONE message");
  assert.equal(fold.edits.length, 2, "each repeat edits that message");
  assert.equal(fold.edits[1].messageId, "501", "the message edited is the one first sent");
  assert.equal(fold.edits[1].chatId, "100");
  assert.match(
    fold.edits[1].message,
    /^This same email went out 3 times, to 5 addresses in all\./,
    "it opens with how many times it went out, and to how many addresses (the shared To counted once)",
  );
  assert.match(
    fold.edits[1].message,
    /Bcc: rep1@satopharma\.com, dm1@satopharma\.com, rep2@satopharma\.com, rep3@satopharma\.com/,
    "every recipient so far is named, each once",
  );
  assert.match(fold.edits[1].message, /your target for Oct, Nov, Dec 2026 is now on Phoenix/, "the email itself is still there");

  // --- A long list names the first five and counts the rest --------------------------------------
  const crowd = harness();
  await deliverAdminMirrorCopy("100", targets(["a1@x.com", "a2@x.com", "a3@x.com"]), crowd.deps);
  await deliverAdminMirrorCopy("100", targets(["a4@x.com", "a5@x.com", "a6@x.com", "a7@x.com"]), crowd.deps);
  assert.match(crowd.edits[0].message, /Bcc: a1@x\.com, a2@x\.com, a3@x\.com, a4@x\.com, a5@x\.com \(\+2 more\)/);

  // --- Anything different is its own message ------------------------------------------------------
  const apart = harness(["601", "602", "603", "604"]);
  await deliverAdminMirrorCopy("100", targets(["rep1@satopharma.com"]), apart.deps);
  await deliverAdminMirrorCopy("100", { ...targets(["rep2@satopharma.com"]), text: "Dear CNS Colleagues, your target is now on Phoenix." }, apart.deps);
  await deliverAdminMirrorCopy("100", { ...targets(["rep3@satopharma.com"]), subject: "Another subject" }, apart.deps);
  await deliverAdminMirrorCopy("200", targets(["rep4@satopharma.com"]), apart.deps);
  assert.equal(apart.sent.length, 4, "another body, another subject or another chat is never folded");
  assert.equal(apart.edits.length, 0);
  const tail = "x".repeat(700);
  const late = harness(["701", "702"]);
  await deliverAdminMirrorCopy("100", { subject: "Same start", text: `${tail} ending one`, to: ["a@x.com"] }, late.deps);
  await deliverAdminMirrorCopy("100", { subject: "Same start", text: `${tail} ending two`, to: ["b@x.com"] }, late.deps);
  assert.equal(late.sent.length, 2, "two emails that differ only after the preview are two messages: the WHOLE body is compared");

  // --- The window is counted from the first copy -------------------------------------------------
  const later = harness(["801", "802"]);
  await deliverAdminMirrorCopy("100", targets(["rep1@satopharma.com"]), later.deps);
  later.advance(MIRROR_FOLD_WINDOW_MS);
  const fresh = await deliverAdminMirrorCopy("100", targets(["rep2@satopharma.com"]), later.deps);
  assert.deepEqual(fresh, { attempts: 1, kind: "sent", messageId: "802" }, "ten minutes after the first copy, a repeat is a new message he will see");
  assert.equal(later.sent.length, 2);
  assert.equal(later.deps.state.copies.size, 1, "the old copy is forgotten, so memory never grows");

  // --- A first copy that never went out leaves nothing to fold into ---------------------------------
  const lost = harness([new Error("Bad Request: chat not found"), "901"]);
  const lostFirst = await deliverAdminMirrorCopy("100", targets(["rep1@satopharma.com"]), lost.deps);
  const lostSecond = await deliverAdminMirrorCopy("100", targets(["rep2@satopharma.com"]), lost.deps);
  assert.equal(lostFirst.kind, "failed", "the failed first copy is reported for the log");
  assert.deepEqual(lostSecond, { attempts: 1, kind: "sent", messageId: "901" }, "the next one is sent fresh, never edited into nothing");
  const noId = harness([""]);
  await deliverAdminMirrorCopy("100", targets(["rep1@satopharma.com"]), noId.deps);
  await deliverAdminMirrorCopy("100", targets(["rep2@satopharma.com"]), noId.deps);
  assert.equal(noId.sent.length, 2, "a send that came back with no message id cannot be edited, so the next is sent");

  // --- A failed edit is logged and sends nothing new ----------------------------------------------
  const broken = harness();
  await deliverAdminMirrorCopy("100", targets(["rep1@satopharma.com"]), broken.deps);
  broken.failEdits();
  const brokenFold = await deliverAdminMirrorCopy("100", targets(["rep2@satopharma.com"]), broken.deps);
  assert.equal(brokenFold.kind, "fold_failed", "the failed edit is reported for the log");
  assert.equal(broken.sent.length, 1, "and no second message is sent in its place");

  // --- Two identical emails at the same moment: one sends, the other waits and folds -----------------
  const race = harness(["1001", "1002"]);
  const [raceA, raceB] = await Promise.all([
    deliverAdminMirrorCopy("100", targets(["rep1@satopharma.com"]), race.deps),
    deliverAdminMirrorCopy("100", targets(["rep2@satopharma.com"]), race.deps),
  ]);
  assert.equal(race.sent.length, 1, "copies sent at the same moment cannot both go out fresh");
  assert.deepEqual([raceA.kind, raceB.kind], ["sent", "folded"]);
  assert.equal(race.deps.state.chains.size, 0, "the wait list empties once both are done");

  // --- The edit is a real Telegram edit of that message --------------------------------------------
  const telegram = readFileSync("src/lib/notifications/telegram.ts", "utf8");
  assert.match(telegram, /callTelegram\("editMessageText", \{\s*chat_id: input\.chatId,\s*disable_web_page_preview: true,\s*message_id: messageId,\s*text,/);
  assert.match(
    readFileSync("src/lib/email/send-phoenix-email.ts", "utf8"),
    /void mirrorEmailToAdminTelegram\(\{\s*bcc: prepared\.bcc,/,
    "the send path hands the Bcc to the copy",
  );
  assert.equal(mirrorFoldKey("100", targets(["a@x.com"])), mirrorFoldKey("100", targets(["b@x.com"])), "the recipients are not part of the key");
}

/**
 * EVERY EMAIL THE MIRROR HANDLES LEAVES ONE ROW (owner, 21 Dec 2026, "Log Telegram copies"). Asked what
 * reached his Telegram from that day's targets upload, the answer could only be inferred from the email log.
 */
async function runMirrorCopyLogTests() {
  const REVIEW = "0f6b1c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b";
  const targets = (team: string[]) => ({
    bcc: team,
    reviewId: REVIEW,
    subject: "CNS — your target for Dec 2026 is now on Phoenix",
    text: "Dear CNS Colleagues, your target for Dec 2026 is now on Phoenix.",
    to: ["care.phx@satopharma.com"],
  });
  const ROW_KEYS = [
    "attempts",
    "body_digest",
    "error",
    "outcome",
    "recipient_count",
    "send_review_id",
    "sends",
    "skip_reason",
    "subject",
    "telegram_chat_id",
    "telegram_message_id",
  ];

  // --- The decision and its reason are one function, so the reason can never disagree --------------
  assert.equal(adminMirrorWithheldBecause({ testingRedirectActive: true, credentialEmail: "password_reset_code" }), "testing_redirect");
  assert.equal(adminMirrorWithheldBecause({ credentialEmail: "password_reset_code", testingRedirectActive: false }), "credential");
  assert.equal(adminMirrorWithheldBecause({ adminAlreadyOnTelegram: true, testingRedirectActive: false }), "admin_already_on_telegram");
  assert.equal(adminMirrorWithheldBecause({ credentialEmail: "payslip", testingRedirectActive: false }), null, "an unknown stamp withholds nothing");

  // --- The rows themselves: what happened, never the email's text -------------------------------------
  const sentRow = adminMirrorCopyRow(targets(["a@x.com", "A@X.com", "b@x.com"]), "100", { attempts: 2, kind: "sent", messageId: "501" });
  assert.deepEqual(Object.keys(sentRow).sort(), ROW_KEYS, "a row holds exactly these columns, and none of them is the email's text");
  assert.equal(sentRow.outcome, "sent");
  assert.equal(sentRow.telegram_message_id, "501", "a sent copy names the message it became");
  assert.equal(sentRow.attempts, 2);
  assert.equal(sentRow.recipient_count, 3, "care.phx and two team members — the same address in two cases counted once");
  assert.equal(sentRow.send_review_id, REVIEW, "the email's own review row is named, for its recipients and text");
  assert.match(sentRow.body_digest ?? "", /^[0-9a-f]{64}$/, "a mirrored email carries the fold key's digest");
  assert.doesNotMatch(JSON.stringify(sentRow), /Dear CNS Colleagues/, "the body is never written");
  const foldRow = adminMirrorCopyRow(targets(["c@x.com"]), "100", { kind: "folded", messageId: "501", sends: 4 });
  assert.equal(foldRow.telegram_message_id, "501", "a folded copy names the message that was edited");
  assert.equal(foldRow.sends, 4, "and how many emails that message now stands for");
  assert.equal(foldRow.body_digest, sentRow.body_digest, "repeats of one email share a digest, so they group");
  const lostRow = adminMirrorCopyRow(targets([]), "100", { attempts: 3, error: new Error("fetch failed for https://api.telegram.org/bot123456:AAH-secret_x/sendMessage"), kind: "failed" });
  assert.equal(lostRow.outcome, "failed");
  assert.equal(lostRow.attempts, 3);
  assert.doesNotMatch(lostRow.error ?? "", /AAH-secret_x/, "a bot token in an error never reaches the table");
  assert.equal(adminMirrorCopyRow(targets([]), "100", { error: "message to edit not found", kind: "fold_failed" }).error, "message to edit not found");
  assert.equal(adminMirrorCopyRow({ ...targets([]), reviewId: "not-a-uuid" }, "100", { attempts: 1, kind: "sent", messageId: null }).send_review_id, null, "an id the uuid column would refuse is left out, so the row is never lost");
  const credentialSkip = adminMirrorSkipRow({ reviewId: REVIEW, subject: "Your Phoenix password reset code", text: "Your code is 482913", to: ["rep@satopharma.com"] }, "credential");
  assert.equal(credentialSkip.outcome, "skipped");
  assert.equal(credentialSkip.skip_reason, "credential");
  assert.equal(credentialSkip.body_digest, null, "a credential email leaves no digest: six digits in a known template are guessable from one");
  assert.doesNotMatch(JSON.stringify(credentialSkip), /482913/, "and never the code itself");

  // --- Against the database: a repeat is two rows, the send and the fold, naming one message -----------
  const admin = { employees: [{ hr_id: "B-10", work_email: ADMIN_STANDING_EMAIL }], telegram_connections: [{ hr_id: "B-10", status: "connected", telegram_chat_id: "100" }] };
  const sentCopies: string[] = [];
  const deps = {
    edit: async () => ({ ok: true }) as const,
    now: () => 1_000_000,
    send: async (copy: { chatId: string }) => {
      sentCopies.push(copy.chatId);
      return { providerMessageId: "501", skipped: false };
    },
    sleep: async () => undefined,
    state: createMirrorFoldState(),
  };
  const resets = { resets: [clearAdminTelegramChatCache] };
  const logged = await withPostgrestStandIn(
    { tables: { ...admin, [ADMIN_MIRROR_COPIES_TABLE]: [] } },
    async () => {
      await mirrorEmailToAdminTelegram(targets(["rep1@satopharma.com"]), deps);
      await mirrorEmailToAdminTelegram(targets(["rep2@satopharma.com"]), deps);
    },
    resets,
  );
  const rows = writesTo(logged, ADMIN_MIRROR_COPIES_TABLE).map(writtenRow);
  assert.equal(sentCopies.length, 1, "the two emails reached his chat as one message");
  assert.deepEqual(
    rows.map((row) => [row.outcome, row.telegram_message_id, row.sends, row.telegram_chat_id]),
    [
      ["sent", "501", 1, "100"],
      ["folded", "501", 2, "100"],
    ],
    "each email leaves its row: the first sent, the second folded into that same message",
  );
  assert.ok(
    rows.every((row: Row) => row.send_review_id === REVIEW && row.subject === "CNS — your target for Dec 2026 is now on Phoenix"),
    "every row names its email",
  );

  // --- No Telegram connected for him: the email still leaves a row ------------------------------------
  const unconnected = await withPostgrestStandIn(
    { tables: { employees: admin.employees, telegram_connections: [], [ADMIN_MIRROR_COPIES_TABLE]: [] } },
    async () => {
      await mirrorEmailToAdminTelegram(targets(["rep1@satopharma.com"]), { ...deps, state: createMirrorFoldState() });
    },
    resets,
  );
  assert.deepEqual(
    writesTo(unconnected, ADMIN_MIRROR_COPIES_TABLE).map((entry) => [writtenRow(entry).outcome, writtenRow(entry).skip_reason]),
    [["skipped", "no_connected_chat"]],
    "an email that found no chat to go to is recorded as such",
  );

  // --- A chat lookup that fails is recorded as a failed copy --------------------------------------------
  const unreadable = await withPostgrestStandIn(
    { failReads: { employees: { body: { message: "statement timeout" }, status: 500 } }, tables: { ...admin, [ADMIN_MIRROR_COPIES_TABLE]: [] } },
    async () => {
      await mirrorEmailToAdminTelegram(targets(["rep1@satopharma.com"]), { ...deps, state: createMirrorFoldState() });
    },
    resets,
  );
  const unreadableRows = writesTo(unreadable, ADMIN_MIRROR_COPIES_TABLE).map(writtenRow);
  assert.equal(unreadableRows.length, 1);
  assert.equal(unreadableRows[0].outcome, "failed", "no copy went, and the row says so");
  assert.equal(unreadableRows[0].telegram_chat_id, null, "with no chat to name");

  // --- A failed write never costs the copy, and never throws ---------------------------------------------
  const beforeRefusal = sentCopies.length;
  await withPostgrestStandIn(
    { failWrites: { [ADMIN_MIRROR_COPIES_TABLE]: { body: { message: "relation does not exist" }, status: 404 } }, tables: { ...admin, [ADMIN_MIRROR_COPIES_TABLE]: [] } },
    async () => {
      await mirrorEmailToAdminTelegram(targets(["rep1@satopharma.com"]), { ...deps, state: createMirrorFoldState() });
    },
    resets,
  );
  assert.equal(sentCopies.length, beforeRefusal + 1, "the copy still went although its row could not be written");

  // --- A withheld email leaves its reason, without its text ------------------------------------------------
  const withheld = await withPostgrestStandIn({ tables: { [ADMIN_MIRROR_COPIES_TABLE]: [] } }, async () => {
    await recordAdminMirrorSkip({ reviewId: REVIEW, subject: "Your Phoenix password reset code", to: ["rep@satopharma.com"] }, "credential");
  });
  const withheldRows = writesTo(withheld, ADMIN_MIRROR_COPIES_TABLE).map(writtenRow);
  assert.deepEqual(
    withheldRows.map((row) => [row.outcome, row.skip_reason, row.body_digest, row.send_review_id]),
    [["skipped", "credential", null, REVIEW]],
  );

  // --- Wiring: the send path records what it withholds, with the reason the decision gave -------------------
  const send = readFileSync("src/lib/email/send-phoenix-email.ts", "utf8");
  assert.match(
    send,
    /\} else \{\s*const withheld = adminMirrorWithheldBecause\(\{ adminAlreadyOnTelegram, credentialEmail: input\.credentialEmail, testingRedirectActive: Boolean\(testingRecipients\) \}\);\s*if \(withheld === "credential" \|\| withheld === "admin_already_on_telegram"\) \{\s*void recordAdminMirrorSkip\(\{ bcc: prepared\.bcc, cc: prepared\.cc, reviewId, subject: prepared\.subject, to: prepared\.to \}, withheld\);/,
    "a withheld email is recorded with its reason, its subject and recipients only — never its text",
  );
  assert.match(send, /void mirrorEmailToAdminTelegram\(\{[^}]*reviewId,/, "a mirrored email carries its review row's id");
}
