/**
 * Telegram one-tap approvals — the signed button (owner, 14 Dec 2026: "build Telegram one-tap approve
 * and reject for leave and excuses and phx crm approvals").
 *
 * A notice that asks a person to decide something carries two Telegram buttons, Approve and Reject (or
 * Return / Refuse, as the module words it). Pressing one sends this token back to the webhook. PURE: no
 * reads, no clock of its own, no environment — the caller hands in the secret and today's day.
 *
 * WHAT MUST STAY TRUE.
 * - The token never carries WHO may press it. It is signed over the approver's HR ID, and the webhook
 *   tries the HR IDs linked to the chat the press came from. A button forwarded to someone else, or
 *   pressed in another chat, verifies against nobody and does nothing.
 * - It carries the request, the kind, the action, an expiry and — for a plan — the version the approver
 *   was shown, so a plan the rep changed after the message was sent is never approved blind.
 * - It fits Telegram's callback_data limit of 64 BYTES (checked in tests).
 * - Money is never decided here (owner rule): the kinds are leave, excuse and Phoenix CRM's five
 *   approvals. Expenses, outstation and direct orders stay on their own screens.
 */
import crypto from "crypto";

import { canonicalHrIdForDisplay } from "@/lib/hr-id";
import { isUuid } from "@/lib/http/uuid";

export const ONE_TAP_KINDS = {
  leave: "L",
  excuse: "E",
  weekly_plan: "W",
  monthly_plan: "M",
  off_plan_visit: "U",
  plan_edit: "P",
  list_request: "R",
} as const;

export type OneTapKind = keyof typeof ONE_TAP_KINDS;

/** a = approve now; r = reject (asks for the reason); x = the reason prompt's own token. */
export type OneTapAction = "a" | "r" | "x";

/** What a notice asks the engine to put on the decider's copy. The approver is the recipient. */
export type OneTapTarget = {
  kind: OneTapKind;
  id: string;
  /** The version the approver is shown (plans, plan edits, off-plan visits); 0 = read the live one. */
  version?: number;
};

/** The target resolved for one recipient, as the Telegram sender signs it. */
export type OneTapSendTarget = OneTapTarget & { approverHrId: string };

export type OneTapToken = {
  kind: OneTapKind;
  action: OneTapAction;
  id: string;
  /** Days since 1970-01-01 (UTC) on which the button stops working, inclusive. */
  expiresDay: number;
  version: number;
  signature: string;
};

/** Telegram's callback_data limit, in bytes. */
export const TELEGRAM_CALLBACK_DATA_MAX_BYTES = 64;
/** How long a button keeps working after the message is sent. */
export const ONE_TAP_TTL_DAYS = 14;
/** First character of every one-tap token: format version 1. Nothing else this bot sends starts so. */
const PREFIX = "1";
const SIGNATURE_LENGTH = 16;
const KIND_BY_CODE = new Map<string, OneTapKind>(
  (Object.entries(ONE_TAP_KINDS) as Array<[OneTapKind, string]>).map(([kind, code]) => [code, kind]),
);

export function isOneTapKind(value: unknown): value is OneTapKind {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ONE_TAP_KINDS, value);
}

export function dayNumber(at: Date): number {
  return Math.floor(at.getTime() / 86_400_000);
}

function uuidToCompact(id: string): string | null {
  if (!isUuid(id)) return null;
  return Buffer.from(id.replace(/-/g, ""), "hex").toString("base64url");
}

function compactToUuid(value: string): string | null {
  if (!/^[A-Za-z0-9_-]{22}$/.test(value)) return null;
  const hex = Buffer.from(value, "base64url").toString("hex");
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function normaliseHrId(hrId: string): string {
  return canonicalHrIdForDisplay(hrId) ?? "";
}

function sign(input: Omit<OneTapToken, "signature">, approverHrId: string, secret: string): string {
  const key = crypto.createHash("sha256").update(`phoenix-telegram-one-tap:v1:${secret}`).digest();
  return crypto
    .createHmac("sha256", key)
    .update([input.kind, input.action, input.id.toLowerCase(), input.expiresDay, input.version, normaliseHrId(approverHrId)].join("|"))
    .digest("base64url")
    .slice(0, SIGNATURE_LENGTH);
}

/** The token for one button, or null when the request id is not a UUID or nobody is named. */
export function encodeOneTapToken(
  input: { kind: OneTapKind; action: OneTapAction; id: string; version?: number; approverHrId: string; expiresDay: number },
  secret: string,
): string | null {
  const compact = uuidToCompact(input.id);
  const version = Number.isInteger(input.version) && (input.version as number) > 0 ? (input.version as number) : 0;
  if (!compact || !normaliseHrId(input.approverHrId) || !secret) return null;
  const unsigned = { action: input.action, expiresDay: input.expiresDay, id: input.id.toLowerCase(), kind: input.kind, version };
  const signature = sign(unsigned, input.approverHrId, secret);
  return `${PREFIX}${ONE_TAP_KINDS[input.kind]}${input.action}${compact}.${input.expiresDay.toString(36)}.${version.toString(36)}.${signature}`;
}

/** Reads a token's fields. Null for anything that is not a one-tap token. Says NOTHING about whether it is genuine. */
export function decodeOneTapToken(value: unknown): OneTapToken | null {
  if (typeof value !== "string" || value.length > 200) return null;
  const match = value.match(/^1([LEWMUPR])([arx])([A-Za-z0-9_-]{22})\.([0-9a-z]{1,8})\.([0-9a-z]{1,6})\.([A-Za-z0-9_-]{16})$/);
  if (!match) return null;
  const kind = KIND_BY_CODE.get(match[1]);
  const id = compactToUuid(match[3]);
  if (!kind || !id) return null;
  return {
    action: match[2] as OneTapAction,
    expiresDay: Number.parseInt(match[4], 36),
    id,
    kind,
    signature: match[6],
    version: Number.parseInt(match[5], 36),
  };
}

/** Whether `token` was signed for `approverHrId` with `secret` and is still in date. Constant-time compare. */
export function verifyOneTapToken(token: OneTapToken, approverHrId: string, secret: string, today: number): boolean {
  if (!secret || !normaliseHrId(approverHrId)) return false;
  if (!(today <= token.expiresDay)) return false;
  const expected = Buffer.from(sign(token, approverHrId, secret));
  const received = Buffer.from(token.signature);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

/** The same request and approver, re-signed for another action (the reason prompt's own token). */
export function resignOneTapToken(token: OneTapToken, action: OneTapAction, approverHrId: string, secret: string): string | null {
  return encodeOneTapToken({ ...token, action, approverHrId }, secret);
}

export type OneTapButtonWords = { approve: string; reject: string; past: { approved: string; rejected: string } };

/** What the two buttons say. Plans are RETURNED with a note; off-plan visits, plan edits and list requests are REFUSED. */
export function oneTapWords(kind: OneTapKind): OneTapButtonWords {
  if (kind === "weekly_plan" || kind === "monthly_plan") {
    return { approve: "✅ Approve", past: { approved: "Approved", rejected: "Returned" }, reject: "↩️ Return" };
  }
  if (kind === "leave" || kind === "excuse") {
    return { approve: "✅ Approve", past: { approved: "Approved", rejected: "Rejected" }, reject: "❌ Reject" };
  }
  return { approve: "✅ Approve", past: { approved: "Approved", rejected: "Refused" }, reject: "❌ Refuse" };
}

export type InlineButton = { text: string; callback_data: string } | { text: string; url: string };

/**
 * The Approve / Reject row for one approver, or null when it cannot be signed (no secret, not a UUID,
 * or a token over Telegram's limit). Null means the message goes with its ordinary link buttons only.
 */
export function oneTapButtonRow(target: OneTapSendTarget, secret: string | null, now: Date): InlineButton[] | null {
  if (!secret || !isOneTapKind(target.kind)) return null;
  const expiresDay = dayNumber(now) + ONE_TAP_TTL_DAYS;
  const base = { approverHrId: target.approverHrId, expiresDay, id: target.id, kind: target.kind, version: target.version ?? 0 };
  const approve = encodeOneTapToken({ ...base, action: "a" }, secret);
  const reject = encodeOneTapToken({ ...base, action: "r" }, secret);
  if (!approve || !reject) return null;
  if (Buffer.byteLength(approve) > TELEGRAM_CALLBACK_DATA_MAX_BYTES || Buffer.byteLength(reject) > TELEGRAM_CALLBACK_DATA_MAX_BYTES) return null;
  const words = oneTapWords(target.kind);
  return [
    { callback_data: approve, text: words.approve },
    { callback_data: reject, text: words.reject },
  ];
}

/** The fragment the reason prompt's link carries: `#phx1t=<token>.<the original message id>`. */
export const ONE_TAP_FRAGMENT_KEY = "phx1t";

export function reasonLinkUrl(openUrl: string, reasonToken: string, originalMessageId: number | null): string {
  const base = openUrl.split("#")[0];
  const messagePart = originalMessageId && originalMessageId > 0 ? `~${originalMessageId.toString(36)}` : "";
  return `${base}#${ONE_TAP_FRAGMENT_KEY}=${reasonToken}${messagePart}`;
}

/** The token, the page and the original message back out of a reason link. Null when it is not one. */
export function readReasonLink(url: unknown): { token: OneTapToken; openUrl: string; originalMessageId: number | null } | null {
  if (typeof url !== "string") return null;
  const hashAt = url.indexOf(`#${ONE_TAP_FRAGMENT_KEY}=`);
  if (hashAt < 0) return null;
  const [tokenPart, messagePart] = url.slice(hashAt + ONE_TAP_FRAGMENT_KEY.length + 2).split("~");
  const token = decodeOneTapToken(tokenPart);
  if (!token || token.action !== "x") return null;
  const messageId = messagePart && /^[0-9a-z]{1,10}$/.test(messagePart) ? Number.parseInt(messagePart, 36) : null;
  return { openUrl: url.slice(0, hashAt), originalMessageId: messageId && messageId > 0 ? messageId : null, token };
}
