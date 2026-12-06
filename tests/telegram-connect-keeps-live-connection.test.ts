import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isLiveTelegramConnection, telegramConnectTokenWrite } from "../src/lib/notifications/settings.ts";
import { stripComments } from "./support/comment-strip.ts";

// Pressing Connect Telegram never takes a working connection away (6 Dec 2026). Each press wrote
// status "pending" and a null chat onto the person's ONE telegram_connections row, whatever it held, so a
// connected person who pressed it again received nothing until he finished the new link. That day 14
// people who had been connected were stuck that way, every one by his own press in the audit log, and 12
// of those links had already expired.
//
//   1  a live row (connected, with a chat) keeps its status, chat and username and only gains the link
//   2  any other row starts again from "pending" with no chat, exactly as before
//   3  the Connect press writes through that one rule, reading the status and chat it needs
//   4  an expired link fails only a row that was waiting on it, never a live one

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const input = {
  expiresAt: "2026-12-08T13:00:00.000Z",
  hrId: "T-0001",
  now: "2026-12-06T13:00:00.000Z",
  tokenHash: "hash-of-the-new-token",
  userId: "user-1",
};

export function runTelegramConnectKeepsLiveConnectionTests() {
  // 1. A live row only gains the link.
  assert.equal(isLiveTelegramConnection({ status: "connected", telegram_chat_id: 123456789 }), true, "connected with a chat is live");
  assert.equal(isLiveTelegramConnection({ status: "connected", telegram_chat_id: "123456789" }), true, "a chat stored as text is live too");
  const live = telegramConnectTokenWrite({ status: "connected", telegram_chat_id: 123456789 }, input);
  assert.deepEqual(
    live,
    {
      connect_token_expires_at: input.expiresAt,
      connect_token_hash: input.tokenHash,
      connect_token_used_at: null,
      updated_at: input.now,
    },
    "a connected person's press writes the new link and nothing else",
  );
  for (const column of ["status", "telegram_chat_id", "telegram_username", "linked_at", "failure_reason", "disabled_at"]) {
    assert.equal(column in live, false, `a live row keeps its ${column}`);
  }

  // 2. Every other row starts again from pending, as before.
  const fresh = {
    connect_token_expires_at: input.expiresAt,
    connect_token_hash: input.tokenHash,
    connect_token_used_at: null,
    disabled_at: null,
    failure_reason: null,
    hr_id: input.hrId,
    status: "pending",
    telegram_chat_id: null,
    updated_at: input.now,
    user_id: input.userId,
  };
  for (const [why, row] of [
    ["no row yet", null],
    ["a pending row", { status: "pending", telegram_chat_id: null }],
    ["a failed row", { status: "failed", telegram_chat_id: 123456789 }],
    ["a disabled row", { status: "disabled", telegram_chat_id: null }],
    ["connected with no chat (cannot deliver)", { status: "connected", telegram_chat_id: null }],
    ["connected with a blank chat", { status: "connected", telegram_chat_id: "  " }],
  ] as const) {
    assert.equal(isLiveTelegramConnection(row), false, `${why} is not live`);
    assert.deepEqual(telegramConnectTokenWrite(row, input), fresh, `${why} starts again from pending`);
  }

  // 3. The Connect press writes through the rule, having read what it needs.
  const settings = stripComments(read("src/lib/notifications/settings.ts"));
  const from = settings.indexOf("export async function createTelegramConnectionToken");
  const connect = settings.slice(from, settings.indexOf("\nexport ", from + 1));
  assert.ok(connect.includes('.select("id,status,telegram_chat_id")'), "the press reads the row's status and chat");
  assert.ok(connect.includes("const payload = telegramConnectTokenWrite("), "and writes what the rule says");
  assert.equal(connect.includes('status: "pending"'), false, "with no pending write of its own left beside it");

  // 4. An expired link fails only a row that was waiting on it.
  const linkFrom = settings.indexOf("export async function linkTelegramConnection");
  const link = settings.slice(linkFrom, settings.indexOf("\nexport ", linkFrom + 1));
  const expired = link.slice(link.indexOf("if (row.connect_token_expires_at"), link.indexOf('throw new Error("Telegram connection token expired.")'));
  assert.ok(expired.length > 0, "the expired-link branch is still there");
  assert.ok(expired.includes("if (!isLiveTelegramConnection(row)) {"), "an expired link leaves a live row alone");
  assert.ok(
    expired.indexOf("if (!isLiveTelegramConnection(row)) {") < expired.indexOf('status: "failed"'),
    "and marks failed only inside that guard",
  );
}
