import { strict as assert } from "node:assert";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import {
  fitAlert,
  handleOneTapPress,
  handleOneTapReason,
  type OneTapDeps,
  type TelegramCallbackQuery,
  type TelegramInboundMessage,
} from "../src/lib/notifications/telegram-one-tap/handle.ts";
import { oneTapAccountFrom, oneTapEmploymentEnded } from "../src/lib/notifications/telegram-one-tap/server.ts";
import {
  TELEGRAM_CALLBACK_DATA_MAX_BYTES,
  dayNumber,
  decodeOneTapToken,
  encodeOneTapToken,
  oneTapButtonRow,
  readReasonLink,
  verifyOneTapToken,
  type InlineButton,
  type OneTapKind,
} from "../src/lib/notifications/telegram-one-tap/token.ts";
import { oneTapForRecipient } from "../src/lib/notifications/system.ts";

/**
 * Telegram one-tap approvals (owner, 14 Dec 2026: "build Telegram one-tap approve and reject for leave
 * and excuses and phx crm approvals"). What must hold:
 * - the button is signed for ONE approver and works only in a chat linked to that approver;
 * - an approve calls the module's own service as that person, once, and never with a reason;
 * - a reject never decides on the press — it asks for the reason, and the REPLY decides with it;
 * - leave is never approved over an earlier waiting leave;
 * - a refusal from the service changes nothing and is shown in its own words.
 */

const SECRET = "test-one-tap-secret-0123456789abcdef";
const REQUEST = "3f2a9c1e-4b7d-4e2a-9c1e-0a1b2c3d4e5f";
const APPROVER = "C-201";
const CHAT = "777001";
const NOW = new Date("2026-12-14T20:41:00.000Z");
const OPEN = "https://phoenix.example/admin/approvals/vacation/3f2a9c1e-4b7d-4e2a-9c1e-0a1b2c3d4e5f";

type Calls = {
  answers: Array<{ text: string; alert: boolean }>;
  edits: Array<{ chatId: string; messageId: number; rows: InlineButton[][] }>;
  prompts: Array<{ chatId: string; text: string; linkUrl: string; replyToMessageId: number | null }>;
  lines: string[];
  decisions: Array<{ kind: OneTapKind; id: string; decision: string; reason: string | null; version: number; as: string | null }>;
};

function fakeDeps(overrides: Partial<OneTapDeps> & { chatHrIds?: OneTapDeps["chatHrIds"] } = {}): { deps: OneTapDeps; calls: Calls } {
  const calls: Calls = { answers: [], decisions: [], edits: [], lines: [], prompts: [] };
  const deps: OneTapDeps = {
    accessFor: async (hrId) => ({ hrId, loginId: "login", role: "District Manager", scope: "team", source: "session" }) as unknown as AccessContext,
    chatHrIds: async (chatId) => (chatId === CHAT ? [APPROVER] : []),
    decide: async ({ kind, id, decision, reason, version, access }) => {
      calls.decisions.push({ as: access.hrId, decision, id, kind, reason, version });
    },
    earlierWaiting: async () => null,
    fallbackUrl: () => OPEN,
    now: () => NOW,
    secret: () => SECRET,
    telegram: {
      answer: async (_id, text, alert = false) => {
        calls.answers.push({ alert, text });
      },
      askReason: async (input) => {
        calls.prompts.push({ chatId: input.chatId, linkUrl: input.linkUrl, replyToMessageId: input.replyToMessageId, text: input.text });
        return true;
      },
      editButtons: async (chatId, messageId, rows) => {
        calls.edits.push({ chatId, messageId, rows });
      },
      line: async (_chatId, text) => {
        calls.lines.push(text);
      },
    },
    ...overrides,
  };
  return { calls, deps };
}

function buttonData(kind: OneTapKind, action: "a" | "r", approver = APPROVER, version = 0, now = NOW) {
  const row = oneTapButtonRow({ approverHrId: approver, id: REQUEST, kind, version }, SECRET, now);
  assert.ok(row, "the row is built");
  const button = row[action === "a" ? 0 : 1] as { callback_data: string };
  return button.callback_data;
}

function press(data: string, chat: { id: string | number; type: string } = { id: CHAT, type: "private" }, fromId: string | number = CHAT): TelegramCallbackQuery {
  return {
    data,
    from: { id: fromId },
    id: "cb-1",
    message: { chat, message_id: 41, reply_markup: { inline_keyboard: [[{ callback_data: data, text: "✅ Approve" }], [{ text: "Review Request", url: OPEN }]] } },
  };
}

export async function runTelegramOneTapTests() {
  // ── The token ─────────────────────────────────────────────────────────────────
  const kinds: OneTapKind[] = ["leave", "excuse", "weekly_plan", "monthly_plan", "off_plan_visit", "plan_edit", "list_request"];
  for (const kind of kinds) {
    for (const action of ["a", "r"] as const) {
      const data = buttonData(kind, action, "SATO-ABCDE-123456", 4095);
      assert.ok(Buffer.byteLength(data) <= TELEGRAM_CALLBACK_DATA_MAX_BYTES, `${kind}/${action} fits Telegram's 64-byte callback_data: ${Buffer.byteLength(data)}`);
      const token = decodeOneTapToken(data);
      assert.ok(token, "it reads back");
      assert.equal(token.kind, kind);
      assert.equal(token.action, action);
      assert.equal(token.id, REQUEST, "the request id survives the compact form exactly");
      assert.equal(token.version, 4095);
      assert.ok(verifyOneTapToken(token, "sato-abcde-123456", SECRET, dayNumber(NOW)), "the approver's HR ID is matched case-blind");
    }
  }
  const approveToken = decodeOneTapToken(buttonData("leave", "a"))!;
  assert.equal(verifyOneTapToken(approveToken, "C-202", SECRET, dayNumber(NOW)), false, "signed for one approver: anybody else's HR ID fails");
  assert.equal(verifyOneTapToken(approveToken, APPROVER, "another-secret-0123456789", dayNumber(NOW)), false, "another key fails");
  assert.equal(verifyOneTapToken(approveToken, APPROVER, SECRET, dayNumber(NOW) + 14), true, "it works for 14 days");
  assert.equal(verifyOneTapToken(approveToken, APPROVER, SECRET, dayNumber(NOW) + 15), false, "and not after");
  const tampered = decodeOneTapToken(buttonData("leave", "a").replace(/^1La/, "1Ea"))!;
  assert.equal(verifyOneTapToken(tampered, APPROVER, SECRET, dayNumber(NOW)), false, "changing the kind breaks the signature");
  const flipped = decodeOneTapToken(buttonData("leave", "r").replace(/^1Lr/, "1La"))!;
  assert.equal(verifyOneTapToken(flipped, APPROVER, SECRET, dayNumber(NOW)), false, "turning Reject into Approve breaks the signature");
  assert.equal(decodeOneTapToken("sb:new"), null, "another bot's callback is not one");
  assert.equal(encodeOneTapToken({ action: "a", approverHrId: APPROVER, expiresDay: 1, id: "not-a-uuid", kind: "leave" }, SECRET), null);
  assert.equal(oneTapButtonRow({ approverHrId: APPROVER, id: REQUEST, kind: "leave" }, null, NOW), null, "no secret, no buttons");

  // The engine signs for the RECIPIENT, and only when the notice asks.
  assert.deepEqual(oneTapForRecipient({ telegram: { oneTap: { id: REQUEST, kind: "excuse" } } }, " c-201 "), { approverHrId: "C-201", id: REQUEST, kind: "excuse", version: 0 });
  assert.equal(oneTapForRecipient({ telegram: { buttons: [] } }, APPROVER), null, "an ordinary notice gets no buttons");
  assert.equal(oneTapForRecipient({ telegram: { oneTap: { id: REQUEST, kind: "leave" } } }, null), null, "no recipient, no buttons");

  // ── Approve ───────────────────────────────────────────────────────────────────
  {
    const { calls, deps } = fakeDeps();
    const outcome = await handleOneTapPress(press(buttonData("leave", "a")), deps);
    assert.equal(outcome, "approved");
    assert.deepEqual(calls.decisions, [{ as: APPROVER, decision: "approve", id: REQUEST, kind: "leave", reason: null, version: 0 }], "one decision, as the approver, with no reason");
    assert.equal(calls.edits.length, 1, "the message's buttons are replaced");
    assert.deepEqual(calls.edits[0].rows, [[{ text: "✅ Approved by you · 22:41", url: OPEN }]], "with what was done, in Cairo time, linking to the request");
  }
  {
    const { calls, deps } = fakeDeps();
    const outcome = await handleOneTapPress(press(buttonData("weekly_plan", "a", APPROVER, 7)), deps);
    assert.equal(outcome, "approved");
    assert.equal(calls.decisions[0].version, 7, "a plan is decided at the version the approver was shown");
  }

  // ── Who may press ─────────────────────────────────────────────────────────────
  {
    const { calls, deps } = fakeDeps({ chatHrIds: async () => ["C-999"] });
    assert.equal(await handleOneTapPress(press(buttonData("leave", "a")), deps), "not_yours", "a button forwarded to another person's chat decides nothing");
    assert.equal(calls.decisions.length, 0);
    assert.equal(calls.answers[0].alert, true);
  }
  {
    const { calls, deps } = fakeDeps();
    assert.equal(await handleOneTapPress(press(buttonData("leave", "a"), { id: "-100555", type: "group" }, CHAT), deps), "not_private", "never in a group");
    assert.equal(await handleOneTapPress(press(buttonData("leave", "a"), { id: CHAT, type: "private" }, "888"), deps), "not_private", "the presser must be the chat's own person");
    assert.equal(calls.decisions.length, 0);
  }
  {
    const { calls, deps } = fakeDeps({ accessFor: async () => null });
    assert.equal(await handleOneTapPress(press(buttonData("excuse", "a")), deps), "no_account", "an inactive or test account decides nothing");
    assert.equal(calls.decisions.length, 0);
  }
  {
    const { calls, deps } = fakeDeps({ secret: () => null });
    assert.equal(await handleOneTapPress(press(buttonData("leave", "a")), deps), "not_yours", "no key on the server, nothing verifies");
    assert.equal(calls.decisions.length, 0);
  }

  // ── Leave: never over an earlier waiting request ───────────────────────────────
  {
    const { calls, deps } = fakeDeps({ earlierWaiting: async () => "An earlier leave request (LV-1, 2026-12-20 to 2026-12-21) is still waiting. Approve that one first in Phoenix: the one approved first takes the paid balance." });
    assert.equal(await handleOneTapPress(press(buttonData("leave", "a")), deps), "earlier_waiting");
    assert.equal(calls.decisions.length, 0, "the later leave is NOT approved");
    assert.match(calls.answers[0].text, /earlier leave request/);
    assert.ok(calls.answers[0].text.length <= 200, "fits Telegram's alert");
  }

  // ── The service says no ───────────────────────────────────────────────────────
  {
    const { calls, deps } = fakeDeps({
      decide: async () => {
        throw new Error("This excuse request has already been decided.");
      },
    });
    assert.equal(await handleOneTapPress(press(buttonData("excuse", "a")), deps), "refused_by_service");
    assert.equal(calls.edits.length, 0, "the message is left as it was");
    assert.deepEqual(calls.answers, [{ alert: true, text: "This excuse request has already been decided." }], "in the service's own words");
  }

  // ── Reject: the press asks, the reply decides ─────────────────────────────────
  {
    const { calls, deps } = fakeDeps();
    assert.equal(await handleOneTapPress(press(buttonData("leave", "r")), deps), "reason_asked");
    assert.equal(calls.decisions.length, 0, "a Reject press decides NOTHING on its own");
    assert.equal(calls.prompts.length, 1);
    assert.equal(calls.prompts[0].replyToMessageId, 41, "the question replies to the request's message");
    assert.match(calls.prompts[0].text, /The employee reads it/);
    const link = readReasonLink(calls.prompts[0].linkUrl);
    assert.ok(link, "the question's link carries the reason token");
    assert.equal(link.openUrl, OPEN, "and opens the request");
    assert.equal(link.originalMessageId, 41);

    const reply = (text: string, entities = [{ length: 16, offset: 0, type: "text_link", url: calls.prompts[0].linkUrl }], fromId: string = CHAT): TelegramInboundMessage => ({
      chat: { id: CHAT, type: "private" },
      from: { id: fromId },
      message_id: 43,
      reply_to_message: { entities, from: { is_bot: true } },
      text,
    });
    assert.equal(await handleOneTapReason(reply("   "), deps), "reason_empty", "no reason, no decision");
    assert.equal(calls.decisions.length, 0);
    assert.equal(await handleOneTapReason(reply("The dates clash with the cycle meeting."), deps), "rejected");
    assert.deepEqual(calls.decisions, [{ as: APPROVER, decision: "reject", id: REQUEST, kind: "leave", reason: "The dates clash with the cycle meeting.", version: 0 }], "the reply decides, with the reason typed");
    assert.deepEqual(calls.edits.at(-1), { chatId: CHAT, messageId: 41, rows: [[{ text: "❌ Rejected by you · 22:41", url: OPEN }]] });
    assert.match(calls.lines.at(-1) ?? "", /Rejected\. The employee will read your reason\./);

    // Someone else replying with that token, or to a message that is not the bot's, decides nothing.
    const other = fakeDeps({ chatHrIds: async () => ["C-999"] });
    assert.equal(await handleOneTapReason(reply("no"), other.deps), "not_yours");
    assert.equal(other.calls.decisions.length, 0);
    const notBot = fakeDeps();
    assert.equal(await handleOneTapReason({ ...reply("no"), reply_to_message: { entities: [{ type: "text_link", url: calls.prompts[0].linkUrl }], from: { is_bot: false } } }, notBot.deps), "not_one_tap");
    assert.equal(notBot.calls.decisions.length, 0);
    // An Approve token pasted into a link never stands in for the reason token.
    const approveAsReason = fakeDeps();
    const fake = `${OPEN}#phx1t=${buttonData("leave", "a")}~15`;
    assert.equal(await handleOneTapReason(reply("no", [{ length: 4, offset: 0, type: "text_link", url: fake }]), approveAsReason.deps), "not_one_tap");
    assert.equal(approveAsReason.calls.decisions.length, 0);
  }
  {
    // A plan is RETURNED with a note, and the rep is the one who reads it.
    const { calls, deps } = fakeDeps();
    await handleOneTapPress(press(buttonData("monthly_plan", "r", APPROVER, 3)), deps);
    assert.match(calls.prompts[0].text, /reason to return\. The rep reads it\. Nothing is returned until you send it\./);
  }

  // ── The account ───────────────────────────────────────────────────────────────
  const access = oneTapAccountFrom([
    { hr_id: APPROVER, is_active: true, is_test_persona: true, login_id: "test", role: "Super Admin" },
    { hr_id: APPROVER, is_active: true, is_test_persona: false, login_id: "real", role: "District Manager" },
  ], APPROVER);
  assert.equal(access?.loginId, "real", "a test account is never the one that decides");
  assert.equal(access?.source, "session", "decided as a signed-in person — every check the page applies, module locks included; never 'system'");
  assert.notEqual(access?.scope, "system");
  assert.equal(oneTapAccountFrom([{ hr_id: APPROVER, is_active: false, login_id: "x", role: "District Manager" }], APPROVER), null, "an inactive account decides nothing");

  // ── The leaver gate: the session's own rule, because the login row can stay active after the exit ──
  assert.equal(
    oneTapEmploymentEnded([{ employment_status: "resigned", last_working_date: "2026-12-10" }], "2026-12-14"),
    true,
    "🔴 a manager whose last working day has passed decides nothing from Telegram, although the login row is still active",
  );
  assert.equal(oneTapEmploymentEnded([{ employment_status: "resigned", last_working_date: "2026-12-10" }], "2026-12-10"), true, "the last working day itself is the end, as on the website");
  assert.equal(oneTapEmploymentEnded([{ employment_status: "resigned", last_working_date: "2026-12-31" }], "2026-12-14"), false, "an exit filed for a later day has not happened yet");
  assert.equal(oneTapEmploymentEnded([{ employment_status: "active", last_working_date: null }], "2026-12-14"), false, "somebody still employed decides as before");
  assert.equal(oneTapEmploymentEnded([], "2026-12-14"), false, "an account with no employee record is an unlinked account, which the session allows too");

  // ── An alert never ends in an ellipsis (owner rule) ───────────────────────────
  const long = `${"First sentence that is fairly long. ".repeat(5)}Second part that goes over.`;
  const fitted = fitAlert(long);
  assert.ok(fitted.length <= 200);
  assert.doesNotMatch(fitted, /…|\.\.\.$/);
  assert.match(fitted, /\.$/, "whole sentences are kept");
}
