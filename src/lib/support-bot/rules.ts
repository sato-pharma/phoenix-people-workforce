// Phoenix Support — the rules every other file of the desk reads. Pure: no I/O, safe in a client component.
//
// Owner, 5 Dec 2026: "a support channel… the support replies to confirm who is this person, understand his
// clarification with any language, Arabic or English… keeps asking until he identifies the issue. If he can
// resolve it, let's resolve it. If he cannot, he loop it to me." The account: docs/phoenix-support.md.

import type { AccessContext } from "@/lib/auth/permissions";
import { isUuid } from "@/lib/http/uuid";
import { parseValidationRefusalReason, type ValidationRefusalReason } from "@/lib/phoenix-crm/validation-feedback";

export const SUPPORT_BOT_ADMIN_PATH = "/admin/phoenix-support";
/** The owner's screen reads and writes here. In this file, not admin.ts, so the screen can name it without importing the server. */
export const SUPPORT_ADMIN_API = "/api/admin/support-bot";
/** The longest reply the owner can send in one message; Telegram's own ceiling is 4,096 with the heading. */
export const SUPPORT_OWNER_REPLY_MAX = 3000;
/** Where a signed-in person lands to be connected: it mints a one-time link and opens Telegram with it. */
export const SUPPORT_BOT_CONNECT_PATH = "/api/support-bot/connect";
export const SUPPORT_BOT_HELP_LINK_PATH = "/api/support-bot/help-link";

/** A link from Phoenix works once, and only this long: the person taps it and Telegram opens at once. */
export const SUPPORT_HELP_LINK_TTL_MINUTES = 15;
/** A ticket the bot is still helping with, left this long, is closed and the next message starts afresh. */
export const SUPPORT_IDLE_HOURS = 12;
/** After this many messages the bot could not place, it stops asking and hands the chat over. */
export const SUPPORT_UNCLEAR_LIMIT = 2;
/**
 * A ticket that is with the owner takes whatever the person writes next — for this long after its last
 * message, from either side. Past it, a new message is a new question and the bot helps with it: a ticket
 * nobody closed must not swallow every problem that person has for the rest of the year.
 */
export const SUPPORT_FOLLOW_UP_HOURS = 72;
/** Three quick messages added to a ticket are acknowledged once, and are one alert to the owner. */
export const SUPPORT_FOLLOW_UP_ACK_MINUTES = 10;
export const SUPPORT_OWNER_NOTICE_MINUTES = 30;

export type SupportBotLanguage = "en" | "ar";
export const SUPPORT_BOT_LANGUAGES: readonly SupportBotLanguage[] = ["en", "ar"];

// ── Who is shown the "Get help" button ──

/**
 * WHO PHOENIX SHOWS THE "GET HELP" BUTTON TO. The owner's accepted default (5 Dec 2026) is "one district's
 * reps for a week, then every rep", so the button is a dial he turns on the Phoenix Support screen:
 *   - off       nobody sees it. THE DEFAULT, and what anything unreadable reads as: connecting the bot must
 *               never put a new button in front of the whole field force by itself.
 *   - team      the reps of ONE district manager's team (its seat is the key, as everywhere in Phoenix CRM).
 *   - everyone  every person Phoenix can make a link for.
 *
 * It is a dial for where Phoenix ADVERTISES the bot, not a lock on the bot: anybody who writes to the bot in
 * Telegram is still answered, and is asked to confirm who they are in Phoenix like everyone else.
 */
export const SUPPORT_HELP_AUDIENCE_MODES = ["off", "team", "everyone"] as const;
export type SupportHelpAudienceMode = (typeof SUPPORT_HELP_AUDIENCE_MODES)[number];
export type SupportHelpAudience = { mode: "off" } | { mode: "team"; teamSeatId: string } | { mode: "everyone" };

export const SUPPORT_HELP_AUDIENCE_OFF: SupportHelpAudience = { mode: "off" };
export const SUPPORT_HELP_AUDIENCE_SETTING = "help_audience";

/** A stored or posted audience, trusted for nothing but its shape. Anything else is OFF, never a guess. */
export function parseSupportHelpAudience(raw: unknown): SupportHelpAudience {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return SUPPORT_HELP_AUDIENCE_OFF;
  const record = raw as Record<string, unknown>;
  if (record.mode === "everyone") return { mode: "everyone" };
  if (record.mode !== "team") return SUPPORT_HELP_AUDIENCE_OFF;
  const teamSeatId = typeof record.teamSeatId === "string" ? record.teamSeatId.trim() : "";
  // A team with no seat names nobody: off, never "everyone".
  return teamSeatId && teamSeatId.length <= 100 ? { mode: "team", teamSeatId } : SUPPORT_HELP_AUDIENCE_OFF;
}

/**
 * Whether one person is shown the button. Every input is a fact the caller read; this is the whole rule:
 * the bot's key is set, the person is signed in as themself (`supportLinkCaller`), and the dial reaches them.
 * `teamSeatIds` are the district-manager seats above the territories the person holds.
 */
export function supportHelpButtonShows(input: { audience: SupportHelpAudience; botReady: boolean; callerOk: boolean; teamSeatIds: readonly string[] }): boolean {
  if (!input.botReady || !input.callerOk) return false;
  if (input.audience.mode === "everyone") return true;
  if (input.audience.mode !== "team") return false;
  return input.teamSeatIds.includes(input.audience.teamSeatId);
}

/**
 * THE PHOENIX SUPPORT SCREEN IS THE SUPER ADMIN'S ALONE (owner, 5 Dec 2026: unsolved chats "loop it to me",
 * and the plan's accepted default "only the Super Admin opens them"). Asked by ROLE, never by a permission
 * the matrix could grant to somebody else: these are employees' own words about their own problems.
 */
export function canManageSupportBot(access: Pick<AccessContext, "role" | "source"> | null | undefined): boolean {
  if (!access || access.source === "guest") return false;
  return access.role === "Super Admin";
}

/**
 * WHO A LINK FROM PHOENIX MAY NAME. A help link or a confirm link ties a Telegram to a person, so it is
 * made only for somebody signed in as THEMSELF:
 *   - a test account reads as the real employee it mirrors (`hrId` is hers), so its link would tie the
 *     tester's Telegram to her name;
 *   - a seat view reads as the seat, never as the Super Admin who opened it;
 *   - a system or dev-header caller is not a person at a keyboard at all.
 * Refused before anything is written, with a sentence the person can act on.
 */
export type SupportLinkCaller = { hrId: string; loginId: string | null; ok: true } | { ok: false; refusal: string };

export function supportLinkCaller(access: Pick<AccessContext, "hrId" | "loginId" | "seatView" | "source" | "testPersona"> | null | undefined): SupportLinkCaller {
  if (!access || access.source !== "session" || !access.hrId) return { ok: false, refusal: "Sign in to Phoenix with your own account to reach Phoenix Support." };
  if (access.testPersona) return { ok: false, refusal: "A test account cannot reach Phoenix Support. Sign in with your own account." };
  if (access.seatView) return { ok: false, refusal: "Leave the seat view first: Phoenix Support answers you as yourself." };
  return { hrId: access.hrId, loginId: access.loginId ?? null, ok: true };
}

/** What a person quotes: PS-1001. */
export function formatSupportTicket(ticketNumber: number): string {
  return `PS-${Math.trunc(ticketNumber)}`;
}

/**
 * The language a message was written in, or null when it has no letters to judge by (a number, an emoji).
 * Counted, not guessed: more Arabic letters than Latin ones is Arabic. A reply follows the person's own
 * language (the plan's accepted default), so one English product name inside an Arabic sentence must not
 * flip it.
 */
export function detectSupportLanguage(text: string | null | undefined): SupportBotLanguage | null {
  const value = String(text ?? "");
  const arabic = (value.match(/[؀-ۿ]/g) ?? []).length;
  const latin = (value.match(/[A-Za-z]/g) ?? []).length;
  if (arabic === 0 && latin === 0) return null;
  return arabic >= latin ? "ar" : "en";
}

// ── The validation screen's steps, by the names the screen itself prints ──

export const VALIDATION_STEP_KEYS = ["customer", "where", "signboard", "location", "building", "timetable", "hours", "save"] as const;
export type ValidationStepKey = (typeof VALIDATION_STEP_KEYS)[number];

/** The step the screen is on, from the label on its rail ("Signboard"), or null for anything else. */
export function validationStepKey(value: unknown): ValidationStepKey | null {
  const key = String(value ?? "").trim().toLowerCase();
  return VALIDATION_STEP_KEYS.find((candidate) => candidate === key) ?? null;
}

// ── What "Get help" tells the bot ──

/**
 * Where the person was when they pressed Get help. Every field is something their own screen already showed
 * them — the customer's name, the step, the fixed reason on a "Validate again" notice — so the bot holds
 * nothing it could reveal (golden rule: the rep's app is easy and blind; no distance, flag or reviewer ever
 * reaches this desk).
 */
export type SupportHelpContext = {
  customerId: string | null;
  customerName: string | null;
  listType: "AM" | "PM" | null;
  reason: ValidationRefusalReason | null;
  step: ValidationStepKey | null;
  topic: "validation";
};

function shortText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

/** A context off the wire, or out of the database: trusted for nothing but its shape. Null = no context. */
export function parseSupportHelpContext(raw: unknown): SupportHelpContext | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.topic !== "validation") return null;
  const customerId = typeof record.customerId === "string" && isUuid(record.customerId.trim()) ? record.customerId.trim().toLowerCase() : null;
  const listType = record.listType === "AM" || record.listType === "PM" ? record.listType : null;
  return {
    customerId,
    customerName: shortText(record.customerName, 120),
    listType,
    reason: parseValidationRefusalReason(record.reason),
    step: validationStepKey(record.step),
    topic: "validation",
  };
}

// ── Buttons ──
//
// A tap carries its whole meaning ("r:schedule_missing"), so a button pressed on an old message still does
// the right thing whatever the chat has moved on to. Telegram allows 64 bytes; the longest here is 21.

export const SUPPORT_MENU_ITEMS = ["validation", "other", "owner", "new"] as const;
export const SUPPORT_VALIDATION_ITEMS = ["again", "timetable", "name", "nosign", "photo", "location", "google", "pending", "steps", "else"] as const;
export const SUPPORT_NOSIGN_ANSWERS = ["shared_yes", "shared_no", "plate_yes", "plate_no", "no_timetable", "name_not_on_board", "building_no_sign"] as const;
export const SUPPORT_AFTER_ANSWERS = ["solved", "stuck", "owner", "still_pending"] as const;

export type SupportTap =
  | { item: (typeof SUPPORT_MENU_ITEMS)[number]; kind: "menu" }
  | { item: (typeof SUPPORT_VALIDATION_ITEMS)[number]; kind: "validation" }
  | { kind: "reason"; reason: ValidationRefusalReason | "unknown" }
  | { kind: "step"; step: ValidationStepKey }
  | { answer: (typeof SUPPORT_NOSIGN_ANSWERS)[number]; kind: "nosign" }
  | { answer: (typeof SUPPORT_AFTER_ANSWERS)[number]; kind: "after" };

export function encodeSupportTap(tap: SupportTap): string {
  switch (tap.kind) {
    case "menu":
      return `m:${tap.item}`;
    case "validation":
      return `v:${tap.item}`;
    case "reason":
      return `r:${tap.reason}`;
    case "step":
      return `s:${tap.step}`;
    case "nosign":
      return `n:${tap.answer}`;
    case "after":
      return `a:${tap.answer}`;
  }
}

function oneOf<T extends string>(list: readonly T[], value: string): T | null {
  return list.find((candidate) => candidate === value) ?? null;
}

/** A tap off the wire. Anything this desk did not mint is null, and is answered with the menu. */
export function decodeSupportTap(data: string): SupportTap | null {
  const match = /^([mvrsna]):([a-z_]{1,40})$/.exec(String(data ?? "").trim());
  if (!match) return null;
  const value = match[2]!;
  switch (match[1]) {
    case "m": {
      const item = oneOf(SUPPORT_MENU_ITEMS, value);
      return item ? { item, kind: "menu" } : null;
    }
    case "v": {
      const item = oneOf(SUPPORT_VALIDATION_ITEMS, value);
      return item ? { item, kind: "validation" } : null;
    }
    case "r": {
      if (value === "unknown") return { kind: "reason", reason: "unknown" };
      const reason = parseValidationRefusalReason(value);
      return reason ? { kind: "reason", reason } : null;
    }
    case "s": {
      const step = validationStepKey(value);
      return step ? { kind: "step", step } : null;
    }
    case "n": {
      const answer = oneOf(SUPPORT_NOSIGN_ANSWERS, value);
      return answer ? { answer, kind: "nosign" } : null;
    }
    case "a": {
      const answer = oneOf(SUPPORT_AFTER_ANSWERS, value);
      return answer ? { answer, kind: "after" } : null;
    }
    default:
      return null;
  }
}

// ── Why a chat reached the owner ──

export const SUPPORT_HANDOVER_REASONS = [
  "no_sign_no_name",
  "no_timetable",
  "name_not_on_timetable",
  "building_no_sign",
  "validation_other",
  "validation_not_showing",
  "still_stuck",
  "other_topic",
  "asked_for_owner",
  "unclear",
  "bot_error",
] as const;
export type SupportHandoverReason = (typeof SUPPORT_HANDOVER_REASONS)[number];

/** The owner's own words for each reason, on his list and in his alert. Never shown to the employee. */
const HANDOVER_LABELS: Record<SupportHandoverReason, string> = {
  asked_for_owner: "Asked to talk to you",
  bot_error: "The bot failed while answering",
  building_no_sign: "The building has no sign",
  name_not_on_timetable: "The customer's name is not on the timetable",
  no_sign_no_name: "No signboard, and nothing at the entrance with the customer's name",
  no_timetable: "The building has no timetable",
  other_topic: "Not about validation",
  still_stuck: "Still stuck after the guide",
  unclear: "The bot could not tell what the problem is",
  validation_not_showing: "Says the validation was done, but the customer still shows Not validated yet",
  validation_other: "A validation problem the guides do not cover",
};

export function supportHandoverLabel(reason: string | null | undefined): string {
  const key = SUPPORT_HANDOVER_REASONS.find((candidate) => candidate === reason);
  return key ? HANDOVER_LABELS[key] : "Needs you";
}

/** The reasons where the customer is the owner's to validate another way, so the rep is told to carry on. */
export function handoverLeavesCustomerWithOwner(reason: SupportHandoverReason): boolean {
  return reason === "no_sign_no_name" || reason === "no_timetable" || reason === "name_not_on_timetable" || reason === "building_no_sign";
}

/** The longest line the owner's list keeps of one message. The whole message is always on the ticket itself. */
export const SUPPORT_PREVIEW_MAX_CHARS = 140;

/** One line of what was said, for the owner's list. A long one is cut and says so in a word, never with dots. */
export function supportPreviewLine(value: string | null | undefined): string | null {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return clean.length > SUPPORT_PREVIEW_MAX_CHARS ? `${clean.slice(0, SUPPORT_PREVIEW_MAX_CHARS).trimEnd()} (more)` : clean;
}

/**
 * Why a message did not reach the person, in the owner's words. Telegram answers in its own shorthand
 * ("Forbidden: bot was blocked by the user"); the row keeps that as it came, and the screen shows this.
 * A reason this list does not know is shown as Telegram gave it, said to be Telegram's — never hidden.
 * Every answer is a whole sentence, so the screen can put it between two others.
 */
export function supportSendProblem(error: string | null | undefined): string | null {
  const raw = String(error ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return null;
  if (/blocked by the user/i.test(raw)) return "The person has blocked the bot on Telegram, so nothing reaches them there.";
  if (/user is deactivated/i.test(raw)) return "This Telegram account no longer exists.";
  if (/chat not found/i.test(raw)) return "Telegram no longer has this chat. The person has to write to the bot again first.";
  if (/too many requests|retry after/i.test(raw)) return "Telegram asked the bot to slow down. Send it again in a minute.";
  if (/timed out|is unavailable/i.test(raw)) return "Telegram did not answer. Send it again.";
  if (/bot key is not set/i.test(raw)) return "The Phoenix Support bot is not connected on this server.";
  return `Telegram refused it and gave this reason: "${raw.replace(/[.\s]+$/, "")}".`;
}

/** The one line the owner reads: why, about whom, and the person's own words. */
export function supportHandoverSummary(input: { customerName: string | null; reason: SupportHandoverReason; said: string | null }): string {
  const about = input.customerName ? ` — ${input.customerName}` : "";
  const said = String(input.said ?? "").replace(/\s+/g, " ").trim();
  const words = said ? `: ${said.length > 220 ? `${said.slice(0, 220).trimEnd()} (more in the chat)` : said}` : "";
  return `${supportHandoverLabel(input.reason)}${about}${words}`;
}
