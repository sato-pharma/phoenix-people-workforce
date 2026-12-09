// Phoenix Support — the rules every other file of the desk reads. Pure: no I/O, safe in a client component.
//
// Owner, 5 Dec 2026: "a support channel… the support replies to confirm who is this person, understand his
// clarification with any language, Arabic or English… keeps asking until he identifies the issue. If he can
// resolve it, let's resolve it. If he cannot, he loop it to me." The account: docs/phoenix-support.md.

import type { AccessContext } from "@/lib/auth/permissions";
import { hrIdsMatch } from "@/lib/hr-id";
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

// ── The owner's desk: when he is away, and when nothing is sent ──

/**
 * THE DESK'S OWN HOURS AND THE STAND-IN (owner, 6 Dec 2026). Plan: "Two digests a day for what is not
 * urgent, nothing at night, a stand-in he names when he is away." His answers that day:
 *   - every hand-over alerts him AT ONCE ("Everything at once"); the two digests only repeat what is still
 *     waiting for an answer;
 *   - at night nothing is sent: a hand-over made then is on his bell only, and reaches Telegram in one
 *     message when the night ends;
 *   - while he is away the stand-in may do "EVERYTHING" with employees' chats — the alerts, the whole
 *     Chats desk, every reply. What stays his alone is the desk itself: naming the stand-in, the away
 *     switch, connecting the bot, the Get help dial, the wording and approving guide pages.
 * Stored as one row of `support_bot_settings`; anything unreadable is the default below, which has no
 * stand-in and is never away.
 */
export type SupportOwnerDesk = {
  away: boolean;
  /** Cairo hours (0-23) at which what is still waiting is repeated. */
  digestHours: number[];
  /** Cairo hour the night starts (inclusive) and ends (exclusive). Equal hours = no night. */
  nightFromHour: number;
  nightToHour: number;
  standInHrId: string | null;
};

export const SUPPORT_OWNER_DESK_SETTING = "owner_desk";
export const SUPPORT_OWNER_DESK_DEFAULT: SupportOwnerDesk = { away: false, digestHours: [10, 16], nightFromHour: 22, nightToHour: 8, standInHrId: null };

function hourOf(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23 ? value : null;
}

/** A stored or posted desk, trusted for nothing but its shape; each field falls back to its own default. */
export function parseSupportOwnerDesk(raw: unknown): SupportOwnerDesk {
  const base = SUPPORT_OWNER_DESK_DEFAULT;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...base, digestHours: [...base.digestHours] };
  const record = raw as Record<string, unknown>;
  const hours = Array.isArray(record.digestHours) ? [...new Set(record.digestHours.map(hourOf).filter((hour): hour is number => hour !== null))].sort((a, b) => a - b) : null;
  const standIn = typeof record.standInHrId === "string" ? record.standInHrId.trim() : "";
  const standInHrId = standIn && standIn.length <= 40 ? standIn : null;
  return {
    // Away with nobody named would send his alerts to no one: it reads as not away.
    away: record.away === true && standInHrId !== null,
    digestHours: hours && hours.length > 0 && hours.length <= 4 ? hours : [...base.digestHours],
    nightFromHour: hourOf(record.nightFromHour) ?? base.nightFromHour,
    nightToHour: hourOf(record.nightToHour) ?? base.nightToHour,
    standInHrId,
  };
}

/** True inside the night: 22 → 8 wraps midnight, 1 → 6 does not, and equal hours mean there is no night. */
export function supportIsNight(desk: Pick<SupportOwnerDesk, "nightFromHour" | "nightToHour">, hourCairo: number): boolean {
  const { nightFromHour: from, nightToHour: to } = desk;
  if (from === to) return false;
  return from < to ? hourCairo >= from && hourCairo < to : hourCairo >= from || hourCairo < to;
}

export type SupportDeskRole = "owner" | "stand_in";

/**
 * WHO MAY OPEN EMPLOYEES' CHATS. The Super Admin, always; and the ONE person he named, only while his own
 * away switch is on, signed in as themself. Asked on every request and every tap, so the day he is back
 * the stand-in's access ends with the switch — nothing has to be taken away from anybody.
 */
export function supportDeskRole(
  access: Pick<AccessContext, "hrId" | "role" | "seatView" | "source" | "testPersona"> | null | undefined,
  desk: Pick<SupportOwnerDesk, "away" | "standInHrId">,
): SupportDeskRole | null {
  if (canManageSupportBot(access)) return "owner";
  if (!access || access.source !== "session" || access.testPersona || access.seatView || !access.hrId) return null;
  if (!desk.away || !desk.standInHrId) return null;
  return hrIdsMatch(access.hrId, desk.standInHrId) ? "stand_in" : null;
}

/**
 * The same question for somebody writing from TELEGRAM, where there is no session: the account behind the
 * chat, as it stands at that moment. The desk has already refused a switched-off login, a test account and
 * somebody who has left (`loadSupportPerson`), so a role and an HR ID are all that is left to ask.
 */
export function supportDeskRoleOfAccount(account: { hrId: string; role: string | null }, desk: Pick<SupportOwnerDesk, "away" | "standInHrId">): SupportDeskRole | null {
  if (account.role === "Super Admin") return "owner";
  if (!desk.away || !desk.standInHrId) return null;
  return hrIdsMatch(account.hrId, desk.standInHrId) ? "stand_in" : null;
}

/** How long after "Edit the reply" the next message typed in the owner's chat is taken as that reply. */
export const SUPPORT_REPLY_PROMPT_MINUTES = 10;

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
/**
 * Phase 2 — what "Something else" opens: the everyday things the bot answers by itself, in the order
 * people need them. `else` is the way out to the owner; nothing is hidden behind this menu.
 */
export const SUPPORT_HELP_ITEMS = ["signin", "leave", "requests", "payslip", "details", "guides", "reaction", "product", "else"] as const;
export type SupportHelpItem = (typeof SUPPORT_HELP_ITEMS)[number];

/**
 * Phase 4 — the details on a person's OWN record the bot may ask the owner to change (his answer of
 * 6 Dec 2026: "Mobile and home address"). A third detail is his decision, then a new value here and in the
 * table's own check (`support_bot_fixes.field`).
 */
export const SUPPORT_FIX_FIELDS = ["mobile_number", "home_address"] as const;
export type SupportFixField = (typeof SUPPORT_FIX_FIELDS)[number];

export type SupportTap =
  | { item: (typeof SUPPORT_MENU_ITEMS)[number]; kind: "menu" }
  | { item: (typeof SUPPORT_VALIDATION_ITEMS)[number]; kind: "validation" }
  | { kind: "reason"; reason: ValidationRefusalReason | "unknown" }
  | { kind: "step"; step: ValidationStepKey }
  | { answer: (typeof SUPPORT_NOSIGN_ANSWERS)[number]; kind: "nosign" }
  | { answer: (typeof SUPPORT_AFTER_ANSWERS)[number]; kind: "after" }
  | { item: SupportHelpItem; kind: "help" }
  /** A guide page, by its key (guides.ts). Whether that page may be sent is decided when it is pressed. */
  | { key: string; kind: "guide" }
  /** Phase 4: which detail on their own record the person asks to correct. */
  | { field: SupportFixField; kind: "fix" };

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
    case "help":
      return `h:${tap.item}`;
    case "guide":
      return `g:${tap.key}`;
    case "fix":
      return `f:${tap.field}`;
  }
}

function oneOf<T extends string>(list: readonly T[], value: string): T | null {
  return list.find((candidate) => candidate === value) ?? null;
}

/** A tap off the wire. Anything this desk did not mint is null, and is answered with the menu. */
export function decodeSupportTap(data: string): SupportTap | null {
  const match = /^([mvrsnahgf]):([a-z][a-z0-9_]{0,39})$/.exec(String(data ?? "").trim());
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
    case "h": {
      const item = oneOf(SUPPORT_HELP_ITEMS, value);
      return item ? { item, kind: "help" } : null;
    }
    case "g":
      // Whether a page with this key exists, and is approved, is asked when the tap is acted on.
      return value.length >= 2 && value.length <= 31 ? { key: value, kind: "guide" } : null;
    case "f": {
      const field = oneOf(SUPPORT_FIX_FIELDS, value);
      return field ? { field, kind: "fix" } : null;
    }
    default:
      return null;
  }
}

// ── The owner's own buttons ──
//
// Phase 2: a hand-over reaches the owner in HIS OWN chat with this bot, with buttons under it. They carry
// the ticket's id, and they are obeyed only for a chat whose person is, at that moment, the owner or the
// stand-in he named (desk.ts asks on every tap). An employee who copies one gets the menu.

export const SUPPORT_OWNER_ACTIONS = ["send", "edit", "mine", "keep", "cancel"] as const;
/**
 * send = send the suggested reply · edit = I will type my own · mine = I'll handle it ·
 * keep = save my answer for next time · cancel = I am not typing a reply after all.
 */
export type SupportOwnerAction = (typeof SUPPORT_OWNER_ACTIONS)[number];
export type SupportOwnerTap = { action: SupportOwnerAction; conversationId: string };

export function encodeSupportOwnerTap(tap: SupportOwnerTap): string {
  return `o:${tap.action}:${tap.conversationId}`;
}

export function decodeSupportOwnerTap(data: string): SupportOwnerTap | null {
  const match = /^o:([a-z]{1,8}):([0-9a-f-]{36})$/.exec(String(data ?? "").trim());
  if (!match || !isUuid(match[2]!)) return null;
  const action = oneOf(SUPPORT_OWNER_ACTIONS, match[1]!);
  return action ? { action, conversationId: match[2]! } : null;
}

// ── Phase 3: the bot reaches out ──
//
// Three things the bot starts itself, each bounded here so that no schedule and no screen holds a number of
// its own: an outage notice (proposed to the owner, sent ONLY on his tap), a reminder for a request returned
// for changes, and three short guide pages for a new joiner.

/** A screen is proposed as failing when this many DIFFERENT people hit an error on it inside the window. */
export const SUPPORT_OUTAGE_MIN_PEOPLE = 3;
export const SUPPORT_OUTAGE_WINDOW_MINUTES = 30;
/** A proposal nobody decided runs out; an announced outage ends by itself; a decided screen is left alone for a while. */
export const SUPPORT_OUTAGE_PROPOSAL_HOURS = 2;
export const SUPPORT_OUTAGE_ANNOUNCED_HOURS = 6;
export const SUPPORT_OUTAGE_QUIET_HOURS = 6;

/** tell = send the notice · skip = it is nothing, say nothing · fixed = it works again. */
export const SUPPORT_OUTAGE_ACTIONS = ["tell", "skip", "fixed"] as const;
export type SupportOutageAction = (typeof SUPPORT_OUTAGE_ACTIONS)[number];
export type SupportOutageTap = { action: SupportOutageAction; outageId: string };

/** The owner's buttons under an outage proposal. Obeyed for the Super Admin alone (console.ts asks on every tap). */
export function encodeSupportOutageTap(tap: SupportOutageTap): string {
  return `x:${tap.action}:${tap.outageId}`;
}

export function decodeSupportOutageTap(data: string): SupportOutageTap | null {
  const match = /^x:([a-z]{1,8}):([0-9a-f-]{36})$/.exec(String(data ?? "").trim());
  if (!match || !isUuid(match[2]!)) return null;
  const action = oneOf(SUPPORT_OUTAGE_ACTIONS, match[1]!);
  return action ? { action, outageId: match[2]! } : null;
}

// ── Phase 4: Claude fixes ──
//
// Two things, and neither happens without the Super Admin's own tap. A correction to a detail on a person's
// own record is shown to him old beside new; his Approve changes the record, and for a day he can undo it.
// A real fault is handed to a Claude session that opens a pull request — merging stays his word.

/** An approved change can be reversed for this long. After it, the values kept for the undo are wiped. */
export const SUPPORT_FIX_UNDO_HOURS = 24;
/** What the person typed could not be read as the detail asked for this many times → the owner reads it. */
export const SUPPORT_FIX_TRIES = 2;

export const SUPPORT_FIX_ACTIONS = ["approve", "reject", "undo"] as const;
export type SupportFixAction = (typeof SUPPORT_FIX_ACTIONS)[number];
export type SupportFixTap = { action: SupportFixAction; fixId: string };

/** The owner's buttons under a change waiting for him. Obeyed for the Super Admin alone (console.ts asks on every tap). */
export function encodeSupportFixTap(tap: SupportFixTap): string {
  return `c:${tap.action}:${tap.fixId}`;
}

export function decodeSupportFixTap(data: string): SupportFixTap | null {
  const match = /^c:([a-z]{1,8}):([0-9a-f-]{36})$/.exec(String(data ?? "").trim());
  if (!match || !isUuid(match[2]!)) return null;
  const action = oneOf(SUPPORT_FIX_ACTIONS, match[1]!);
  return action ? { action, fixId: match[2]! } : null;
}

/** What a Claude session is started from: a ticket that reached the owner, or a screen proposed as failing. */
export const SUPPORT_CLAUDE_SOURCES = ["ticket", "outage"] as const;
export type SupportClaudeSource = (typeof SUPPORT_CLAUDE_SOURCES)[number];
export type SupportClaudeTap = { id: string; source: SupportClaudeSource };
/** Each session draws on the owner's own Claude usage, so any 24 hours start at most this many. */
export const SUPPORT_CLAUDE_SESSIONS_PER_DAY = 5;
/**
 * How long a claimed start may stay unfinished. The start itself answers inside 20 seconds, so a claim older than
 * this belongs to a press whose server stopped between the claim and the start: a start that never happened.
 */
export const SUPPORT_CLAUDE_CLAIM_STALE_MINUTES = 10;
/** A claim made before this moment and still unfinished never started. */
export function supportClaudeClaimStaleBefore(now: Date): string {
  return new Date(now.getTime() - SUPPORT_CLAUDE_CLAIM_STALE_MINUTES * 60_000).toISOString();
}

/** "Ask Claude to look into it". Obeyed for the Super Admin alone. */
export function encodeSupportClaudeTap(tap: SupportClaudeTap): string {
  return `k:${tap.source}:${tap.id}`;
}

export function decodeSupportClaudeTap(data: string): SupportClaudeTap | null {
  const match = /^k:([a-z]{1,8}):([0-9a-f-]{36})$/.exec(String(data ?? "").trim());
  if (!match || !isUuid(match[2]!)) return null;
  const source = oneOf(SUPPORT_CLAUDE_SOURCES, match[1]!);
  return source ? { id: match[2]!, source } : null;
}

/** A returned request is reminded ONCE, after it has been seen waiting this long. */
export const SUPPORT_RETURNED_REMINDER_HOURS = 24;
/** Somebody is a new joiner for this many days after their hire date; the guide pages go one a day. */
export const SUPPORT_JOINER_DAYS = 30;
/** The Cairo hours in which the bot may write first: from 09:00, and not from 17:00 on. Never on a Friday. */
export const SUPPORT_OUTREACH_FROM_HOUR = 9;
export const SUPPORT_OUTREACH_TO_HOUR = 17;
/** The weekly report: Sunday 10:00 Cairo, for the seven days before it. `0` is Sunday, as `Date.getDay` counts. */
export const SUPPORT_REPORT_WEEKDAY = 0;
export const SUPPORT_REPORT_HOUR = 10;

/**
 * The one Cairo hour of the day in which a person is looked at for a reminder or a guide. Pure and stable:
 * the same person always lands on the same hour, so each is looked at once a day and the day's work is
 * spread over the working hours instead of arriving in one burst.
 */
export function supportOutreachHourOf(hrId: string): number {
  const key = String(hrId ?? "").trim().toLowerCase();
  let sum = 0;
  for (let index = 0; index < key.length; index += 1) sum = (sum * 31 + key.charCodeAt(index)) % 100_003;
  return SUPPORT_OUTREACH_FROM_HOUR + (sum % (SUPPORT_OUTREACH_TO_HOUR - SUPPORT_OUTREACH_FROM_HOUR));
}

/** May the bot write first at this Cairo hour and weekday? Never at night by the desk's own hours either (the caller asks). */
export function supportOutreachAllowedAt(hourCairo: number, weekdayCairo: number): boolean {
  return weekdayCairo !== 5 && hourCairo >= SUPPORT_OUTREACH_FROM_HOUR && hourCairo < SUPPORT_OUTREACH_TO_HOUR;
}

// ── Somebody who cannot open Phoenix at all ──

/** The button under "I need to confirm who you are": it asks for the HR ID or the work email. */
export const SUPPORT_IDENTITY_CODE_TAP = "i:code";
/** The emailed code works once, for this long, and dies after this many wrong tries. */
export const SUPPORT_IDENTITY_CODE_MINUTES = 15;
export const SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS = 5;
/** One chat may ask for this many codes an hour; one account may be sent this many a day, whoever asks. */
export const SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR = 3;
export const SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY = 5;

export type SupportIdentityClaim = { code: string; kind: "code" } | { identifier: string; kind: "identifier" };

/** ٠-٩ and ۰-۹ as 0-9: a phone set to Arabic types the code in its own digits. */
function westernDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

/**
 * What somebody the bot cannot name yet typed, when it is one of the two things the bot asked for: the
 * six-digit code, or the HR ID / work email the code should be sent for. Anything else is null and is
 * answered with the same two buttons — the bot never reads a sentence from a stranger.
 *
 * An HR ID is a letter or two, a dash and digits on 261 of the 264 records (measured on production,
 * 6 Dec 2026: AA-9999 104, A-999 86, A-99 53, A-9 14, AA-999 3); typed without its dash it is given one.
 */
export function parseSupportIdentityClaim(text: string | null | undefined): SupportIdentityClaim | null {
  const value = westernDigits(String(text ?? "")).trim();
  if (!value || value.length > 120) return null;
  const digits = value.replace(/[\s-]/g, "");
  if (/^\d{6}$/.test(digits)) return { code: digits, kind: "code" };
  if (/^[^\s@]{1,64}@[^\s@]{1,80}\.[A-Za-z]{2,}$/.test(value)) return { identifier: value.toLowerCase(), kind: "identifier" };
  const hrId = /^([A-Za-z]{1,3})\s?-?\s?(\d{1,5})$/.exec(value);
  return hrId ? { identifier: `${hrId[1]!.toUpperCase()}-${hrId[2]}`, kind: "identifier" } : null;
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
  // Phase 2
  "cannot_sign_in",
  "request_stuck_on_leaver",
  "saved_answer_not_enough",
  // Phase 4
  "record_detail",
  // Owner, 8 Dec 2026: pay amounts, deductions, penalties, resigning or being dismissed are never answered.
  "private_matter",
  // Owner, 9 Dec 2026: the assistant writes the replies; a reply it could not write, or one that failed the checks.
  "assistant_no_reply",
] as const;
export type SupportHandoverReason = (typeof SUPPORT_HANDOVER_REASONS)[number];

/** The owner's own words for each reason, on his list and in his alert. Never shown to the employee. */
const HANDOVER_LABELS: Record<SupportHandoverReason, string> = {
  asked_for_owner: "Asked to talk to you",
  assistant_no_reply: "The bot could not write a reply it was allowed to send",
  bot_error: "The bot failed while answering",
  building_no_sign: "The building has no sign",
  cannot_sign_in: "Cannot sign in, and the bot's steps did not solve it",
  name_not_on_timetable: "The customer's name is not on the timetable",
  no_sign_no_name: "No signboard, and nothing at the entrance with the customer's name",
  no_timetable: "The building has no timetable",
  other_topic: "Something the bot has no answer for",
  private_matter: "About pay, a deduction, a penalty, resigning or being dismissed — the bot answers none of these",
  record_detail: "Asked to correct a detail on their record, and the bot could not take it",
  request_stuck_on_leaver: "A request is waiting on someone who has left",
  saved_answer_not_enough: "Your saved answer did not solve it",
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
 *
 * `trying`: the message is still being offered again (a lost reply, below). The answer then says so and says
 * NOT to send it again, in place of "Send it again": he chose that on 8 Dec 2026, so that he never types a
 * reply twice and the employee is never answered twice. `untilText` is the clock time the tries end.
 */
export function supportSendProblem(error: string | null | undefined, trying: { untilText: string | null } | null = null): string | null {
  const raw = String(error ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return null;
  const still = trying ? ` Phoenix Support keeps trying ${trying.untilText ? `until ${trying.untilText}` : "for the next hour"}, so do not send it again.` : null;
  if (/blocked by the user/i.test(raw)) return "The person has blocked the bot on Telegram, so nothing reaches them there.";
  if (/user is deactivated/i.test(raw)) return "This Telegram account no longer exists.";
  if (/chat not found/i.test(raw)) return "Telegram no longer has this chat. The person has to write to the bot again first.";
  if (/too many requests|retry after/i.test(raw)) return `Telegram asked the bot to slow down.${still ?? " Send it again in a minute."}`;
  if (/timed out|is unavailable/i.test(raw)) return `Telegram did not answer.${still ?? " Send it again."}`;
  if (/bot key is not set/i.test(raw)) return "The Phoenix Support bot is not connected on this server.";
  const reason = raw.replace(/[.\s]+$/, "");
  return still ? `Telegram answered with a fault of its own: "${reason}".${still}` : `Telegram refused it and gave this reason: "${reason}".`;
}

// ── A lost reply, offered again later ──
//
// Owner, 8 Dec 2026: "make Phoenix Support send a lost reply again later". The sender tries a message three
// times inside about 18 seconds (telegram-api.ts); a Telegram that is unwell for longer than that used to lose
// the reply for good. A message kept on a ticket that failed in a way that can clear by itself is now kept
// with its exact text and buttons, and the watch offers it again on every fire (resend.ts). His two answers:
// "1 hour", and "Both" — the bot's replies and the ones he or his stand-in type.

/** How long a reply Telegram did not take is offered again, counted from its first sending. */
export const SUPPORT_RESEND_MINUTES = 60;
/** How many owed messages one fire of the watch takes up, oldest first. */
export const SUPPORT_RESEND_BATCH = 20;
/**
 * One fire stops offering after this many messages Telegram again did not take: it is still unwell, each of
 * them cost up to 18 seconds, and the rest wait for the next fire.
 */
export const SUPPORT_RESEND_FAILURES_PER_FIRE = 3;
/** A later try another fire started this recently is still being worked on, and is left alone. */
export const SUPPORT_RESEND_CLAIM_MINUTES = 5;

/**
 * What a lost message is, which decides when it stops being worth sending:
 *   turn  — the bot's answer inside the conversation. It belongs to the moment it was said in.
 *   reply — the owner's or his stand-in's own typed words.
 *   note  — a note from the desk about the ticket: somebody is on it, it was closed, a correction's outcome.
 */
export type SupportResendKind = "note" | "reply" | "turn";
const RESEND_KINDS: readonly SupportResendKind[] = ["note", "reply", "turn"];

/** A button as the sender takes it (telegram-api.ts `SupportBotButton`), written here so this file stays pure. */
export type SupportResendButton = { data: string; kind: "tap"; label: string } | { kind: "link"; label: string; url: string };

/** What is kept of a lost message: exactly what was offered to Telegram. */
export type SupportResendPayload = { buttons: SupportResendButton[][] | null; kind: SupportResendKind; text: string };
/** The payload, and the last moment a new try may start. */
export type SupportResendPlan = SupportResendPayload & { until: string };

/**
 * What to keep of a message that was just offered to Telegram, or null when nothing is owed: it was
 * delivered, or it failed in a way that would only come back the same (a blocked bot, a missing chat, no key).
 */
export function supportResendPlan(
  sent: { mayPass?: true; ok: boolean },
  message: { buttons?: SupportResendButton[][] | null; kind: SupportResendKind; text: string },
  now: Date,
): SupportResendPlan | null {
  if (sent.ok || sent.mayPass !== true || !message.text.trim()) return null;
  return { buttons: message.buttons ?? null, kind: message.kind, text: message.text, until: new Date(now.getTime() + SUPPORT_RESEND_MINUTES * 60_000).toISOString() };
}

/** The kept payload read back from the row, or null when it is not one. Nothing unreadable is ever sent. */
export function parseSupportResendPayload(value: unknown): SupportResendPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const kind = RESEND_KINDS.find((candidate) => candidate === row.kind);
  if (!kind || typeof row.text !== "string" || !row.text.trim()) return null;
  if (row.buttons === null || row.buttons === undefined) return { buttons: null, kind, text: row.text };
  if (!Array.isArray(row.buttons)) return null;
  const buttons: SupportResendButton[][] = [];
  for (const line of row.buttons) {
    if (!Array.isArray(line)) return null;
    const parsed: SupportResendButton[] = [];
    for (const entry of line) {
      const button = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
      if (!button || typeof button.label !== "string") return null;
      if (button.kind === "tap" && typeof button.data === "string") parsed.push({ data: button.data, kind: "tap", label: button.label });
      else if (button.kind === "link" && typeof button.url === "string") parsed.push({ kind: "link", label: button.label, url: button.url });
      else return null;
    }
    buttons.push(parsed);
  }
  return { buttons, kind, text: row.text };
}

/** True for a message the desk itself put on a ticket: a typed reply, a note sent by a named person, a correction's outcome. */
export function supportMessageIsFromDesk(message: { author: string; sentByHrId: string | null; wordingKey: string | null }): boolean {
  return message.author === "owner" || Boolean(message.sentByHrId) || /^fix_(approved_|rejected$|undone$)/.test(message.wordingKey ?? "");
}

/** Something that happened after a lost message: on its ticket, or (for the person's own messages) anywhere in their chat. */
export type SupportResendLater = { author: string; delivered: boolean; direction: "in" | "out"; fromDesk: boolean };
export type SupportResendVerdict = "expired" | "moved_on" | "send";

/**
 * Whether a lost message is still worth offering.
 *   • Past its hour, never.
 *   • A turn of the conversation: not once the person has written or tapped again, or the desk has reached
 *     them on the ticket. The conversation went on without it, and its buttons belong to a moment that has
 *     passed. Another message of the bot's own that did arrive does NOT end it: one answer is often two
 *     messages (the page, then "did that solve it?"), and the second alone would make no sense.
 *   • A typed reply: until another typed reply reached the person on the ticket. What the person writes
 *     meanwhile does not end it: his words still answer them.
 *   • A desk note: until a later message from the desk reached the person on the ticket ("somebody is on it"
 *     after the answer itself, or "changed" after "undone", would be noise or wrong).
 */
export function supportResendVerdict(input: { kind: SupportResendKind; later: readonly SupportResendLater[]; now: Date; until: string }): SupportResendVerdict {
  const until = Date.parse(input.until);
  if (!Number.isFinite(until) || input.now.getTime() >= until) return "expired";
  const reached = input.later.filter((entry) => entry.direction === "out" && entry.delivered);
  const movedOn =
    input.kind === "turn"
      ? reached.some((entry) => entry.fromDesk) || input.later.some((entry) => entry.direction === "in")
      : input.kind === "reply"
        ? reached.some((entry) => entry.author === "owner")
        : reached.some((entry) => entry.fromDesk);
  return movedOn ? "moved_on" : "send";
}

// ── A message the bot started itself, offered again later ──
//
// Owner, 8 Dec 2026: "make Phoenix Support send its own lost messages again too". The four things the bot
// writes first to an employee (a reminder of a returned request, a new joiner's page, an outage notice and
// "it works again") were one sending: claimed by their key, and on a failure kept as failed and never tried
// again. A failure that can clear by itself is now kept with its exact text and offered again by the watch for
// the same hour as a lost reply (resend-outreach.ts), under the same numbers above.
//
// 🔴 WHAT IS SENT IS WHAT WAS KEPT, never a text written again. What is asked again is only whether the
// message is still TRUE and still ALLOWED:
//   • an outage notice      → only while that notice is still on. Once he pressed "It is fixed" or it ran out,
//                             "it is not you" would arrive after the screen works again.
//   • "it works again"      → always, inside its hour: it stays true.
//   • a new joiner's page   → only while he still approves that page as it stands.
//   • a reminder            → only while at least one of the requests it named is still returned.
// 🔒 A reminder and a joiner's page still obey the hours the bot may write first in (09:00 to 17:00 Cairo,
// never on a Friday): a later try outside them WAITS, and so lapses at its hour. The two outage messages are
// sent on the owner's own tap at any hour, and a later try of them keeps that.

/** The four kinds of message the bot starts itself that are offered again. A first-sight note is not a message. */
export const SUPPORT_OWN_MESSAGE_KINDS = ["joiner_guide", "outage", "outage_over", "returned_reminder"] as const;
export type SupportOwnMessageKind = (typeof SUPPORT_OWN_MESSAGE_KINDS)[number];

/** The kind as a row names it, or null for anything that is not one of the four. */
export function supportOwnMessageKind(value: unknown): SupportOwnMessageKind | null {
  return SUPPORT_OWN_MESSAGE_KINDS.find((candidate) => candidate === value) ?? null;
}

/** True for the two kinds that are written only inside the bot's own hours, on a later try as on the first. */
export function supportOwnMessageKeepsHours(kind: SupportOwnMessageKind): boolean {
  return kind === "returned_reminder" || kind === "joiner_guide";
}

/**
 * What is kept of one of the bot's own lost messages: the text as it was offered, and what it was about.
 *   also     — the other rows that rode in the same message (one reminder can name several requests, each
 *              claimed by its own row). They are marked delivered with it.
 *   guide    — the page's key, for a new joiner's page.
 *   requests — the keys of the requests a reminder named.
 */
export type SupportOwnResendPayload = { also: string[]; guide: string | null; requests: string[]; text: string };
/** The payload, and the last moment a new try may start. */
export type SupportOwnResendPlan = SupportOwnResendPayload & { until: string };

/** What to keep of a message of the bot's own that was just offered, or null when nothing is owed (as `supportResendPlan`). */
export function supportOwnResendPlan(
  sent: { mayPass?: true; ok: boolean },
  message: { also?: readonly string[]; guide?: string | null; requests?: readonly string[]; text: string },
  now: Date,
): SupportOwnResendPlan | null {
  if (sent.ok || sent.mayPass !== true || !message.text.trim()) return null;
  return {
    also: [...(message.also ?? [])],
    guide: message.guide ?? null,
    requests: [...(message.requests ?? [])],
    text: message.text,
    until: new Date(now.getTime() + SUPPORT_RESEND_MINUTES * 60_000).toISOString(),
  };
}

const stringList = (value: unknown): string[] | null => {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) return null;
  return value.every((entry) => typeof entry === "string" && entry.trim()) ? (value as string[]) : null;
};

/** The kept payload read back from the row, or null when it is not one. Nothing unreadable is ever sent. */
export function parseSupportOwnResendPayload(value: unknown): SupportOwnResendPayload | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.text !== "string" || !row.text.trim()) return null;
  const also = stringList(row.also);
  const requests = stringList(row.requests);
  if (!also || !requests) return null;
  if (row.guide !== null && row.guide !== undefined && (typeof row.guide !== "string" || !row.guide.trim())) return null;
  return { also, guide: typeof row.guide === "string" ? row.guide : null, requests, text: row.text };
}

/** True once the last moment for a new try has passed, or cannot be read. */
export function supportResendIsOver(until: string, now: Date): boolean {
  const at = Date.parse(until);
  return !Number.isFinite(at) || now.getTime() >= at;
}

/** expired = its hour passed · stale = no longer true or allowed, given up · wait = not now, still owed · send. */
export type SupportOwnResendVerdict = "expired" | "send" | "stale" | "wait";

/**
 * Whether one of the bot's own lost messages is offered now. Pure — the whole rule. The caller reads only the
 * fact its kind needs; a fact that could not be read is `null` and the message WAITS: nothing is sent, and
 * nothing is given up, on a guess.
 *   allowedNow — may the bot write first at this Cairo hour and weekday (`supportOutreachAllowedAt`)
 *   guideLive  — is the page still approved as it stands
 *   noticeOn   — is the outage's notice still on
 *   returned   — the keys of the person's requests that are returned for changes right now
 */
export function supportOwnResendVerdict(input: {
  allowedNow: boolean;
  guideLive?: boolean | null;
  kind: SupportOwnMessageKind;
  noticeOn?: boolean | null;
  now: Date;
  payload: Pick<SupportOwnResendPayload, "requests">;
  returned?: readonly string[] | null;
  until: string;
}): SupportOwnResendVerdict {
  if (supportResendIsOver(input.until, input.now)) return "expired";
  if (input.kind === "outage_over") return "send";
  if (input.kind === "outage") return input.noticeOn === true ? "send" : input.noticeOn === false ? "stale" : "wait";
  if (!input.allowedNow) return "wait";
  if (input.kind === "joiner_guide") return input.guideLive === true ? "send" : input.guideLive === false ? "stale" : "wait";
  if (!input.returned) return "wait";
  const returned = new Set(input.returned);
  return input.payload.requests.some((key) => returned.has(key)) ? "send" : "stale";
}

// ── A lost reply that was given up: the desk is told ──
//
// Owner, 8 Dec 2026: "make Phoenix Support tell me when a lost reply is given up". When the tries end and the
// person is left without the reply, whoever answers the desk is told once: which ticket, whose, what kind of
// message and why. 🔴 NEVER THE WORDS OF THE REPLY: a bell row is kept for ever, and a typed reply can hold a
// private matter. The words stay on the ticket, where the note points.
// 🔴 NOT when the conversation simply went on without it (`moved_on`): the person wrote again, or a later
// message from the desk reached them, so nobody is left waiting and a note would only be noise.

/**
 * Why the tries ended with the person left without the reply:
 *   hour           — Telegram did not take it for the whole hour.
 *   refused        — a later try was refused for good (a blocked bot, a chat that is gone).
 *   not_served     — the person has left, or their login was switched off.
 *   page_withdrawn — it was a guide page that is no longer approved.
 *   unreadable     — what was kept of it could not be read back.
 */
export type SupportGivenUpReason = "hour" | "not_served" | "page_withdrawn" | "refused" | "unreadable";

/** One message that was given up. `kind` is null when what was kept could not be read. */
export type SupportGivenUpMessage = {
  conversationId: string;
  hrId: string;
  kind: SupportResendKind | null;
  messageId: string;
  personName: string | null;
  reason: SupportGivenUpReason;
  /** Telegram's own reason for a refusal, as the row keeps it. */
  sendError: string | null;
  ticketNumber: number;
};
/** One ticket's line of the note: its first given-up message speaks for it, and the rest are counted. */
export type SupportGivenUpTicket = SupportGivenUpMessage & { messages: number };

/** How many tickets one note names; the rest are a count, and the screen holds them all. */
export const SUPPORT_GIVEN_UP_LINES = 12;
/** One Telegram message holds 4,096 characters and refuses a longer one whole. Kept well under. */
export const SUPPORT_GIVEN_UP_MAX_CHARS = 3_500;

/** The given-up messages as one entry a ticket, in the order they were given up. */
export function supportGivenUpTickets(messages: readonly SupportGivenUpMessage[]): SupportGivenUpTicket[] {
  const tickets: SupportGivenUpTicket[] = [];
  for (const message of messages) {
    const kept = tickets.find((ticket) => ticket.conversationId === message.conversationId);
    if (kept) kept.messages += 1;
    else tickets.push({ ...message, messages: 1 });
  }
  return tickets;
}

const GIVEN_UP_WHAT: Record<SupportResendKind, string> = { note: "a note from the desk", reply: "the typed reply", turn: "Phoenix Support's answer" };

function givenUpWhy(ticket: Pick<SupportGivenUpTicket, "reason" | "sendError">): string {
  if (ticket.reason === "hour") return "Telegram did not take it for an hour.";
  if (ticket.reason === "not_served") return "This person can no longer be written to.";
  if (ticket.reason === "page_withdrawn") return "Its guide page is no longer approved.";
  if (ticket.reason === "unreadable") return "What was kept of it could not be read.";
  return supportSendProblem(ticket.sendError) ?? "Telegram refused it.";
}

/** One ticket's line: the ticket, the person, what was lost and why. Never the words of the reply. */
export function supportGivenUpLine(ticket: SupportGivenUpTicket): string {
  const who = ticket.personName?.trim() || "An employee";
  const what = ticket.kind ? GIVEN_UP_WHAT[ticket.kind] : "a message";
  const more = ticket.messages > 1 ? ` and ${ticket.messages - 1} more of its messages` : "";
  return `• ${formatSupportTicket(ticket.ticketNumber)} · ${who} — ${what}${more}. ${givenUpWhy(ticket)}`;
}

/**
 * The note to the desk: one message whatever the number of tickets. Null when there is nothing to tell.
 * A ticket whose line would not fit is counted in "And N more".
 */
export function supportGivenUpNotice(tickets: readonly SupportGivenUpTicket[]): { text: string; title: string } | null {
  const first = tickets[0];
  if (!first) return null;
  const who = first.personName?.trim() || "an employee";
  const title = tickets.length === 1 ? `Phoenix Support — a reply never reached ${who}` : `Phoenix Support — replies on ${tickets.length} tickets never arrived`;
  const foot = "Phoenix Support has stopped trying. Each stays on its ticket as Not delivered.";
  const lines: string[] = [];
  let length = title.length + foot.length + 4;
  for (const ticket of tickets.slice(0, SUPPORT_GIVEN_UP_LINES)) {
    const line = supportGivenUpLine(ticket);
    if (length + line.length + 1 > SUPPORT_GIVEN_UP_MAX_CHARS) break;
    lines.push(line);
    length += line.length + 1;
  }
  const more = tickets.length > lines.length ? [`And ${tickets.length - lines.length} more, on the Phoenix Support screen.`] : [];
  return { text: [`${title}.`, "", ...lines, ...more, "", foot].join("\n"), title };
}

/** The one line the owner reads: why, about whom, and the person's own words. */
export function supportHandoverSummary(input: { customerName: string | null; detail?: string | null; reason: SupportHandoverReason; said: string | null }): string {
  // `detail` is a fact the bot read from the person's own record (which request, waiting on whom).
  const detail = String(input.detail ?? "").replace(/\s+/g, " ").trim();
  const about = `${input.customerName ? ` — ${input.customerName}` : ""}${detail ? ` — ${detail}` : ""}`;
  const said = String(input.said ?? "").replace(/\s+/g, " ").trim();
  const words = said ? `: ${said.length > 220 ? `${said.slice(0, 220).trimEnd()} (more in the chat)` : said}` : "";
  return `${supportHandoverLabel(input.reason)}${about}${words}`;
}
