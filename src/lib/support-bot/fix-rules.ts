// Phoenix Support — Phase 4, the rules of a correction to a person's OWN record. Pure: no database, no
// Telegram, no clock of its own, so every line here is asserted in tests/support-bot-fixes.test.ts.
//
// 🔒 THE WHOLE RULE (owner, 6 Dec 2026: "Mobile and home address"): the bot may ASK him to change one of two
// details on the record of the person who is writing — never anybody else's, never a third detail — and
// nothing changes until he pressed Approve on a card that shows old beside new. For a day he can undo it.
//
// WHAT IS NEVER DONE HERE:
//   - No model reads what the person typed for a detail. A mobile number is checked by its own shape; an
//     address is three short answers kept exactly as typed.
//   - The person is never shown what the record holds: a chat on somebody else's unlocked phone must not
//     read a home address back. Only the owner's card shows old beside new.
//   - The values are kept for the undo and no longer (`supportFixWipeDue`).

import { normalizeEgyptianMobile } from "@/lib/offers/joining-form";
import { SUPPORT_FIX_UNDO_HOURS, type SupportFixField } from "@/lib/support-bot/rules";

/** What the bot is waiting for next. A mobile number is one answer; an address is three, in this order. */
export const SUPPORT_FIX_STEPS = ["mobile", "city", "area", "street"] as const;
export type SupportFixStep = (typeof SUPPORT_FIX_STEPS)[number];

/** The longest one part of an address may be. The record's own columns are free text; a chat answer is short. */
export const SUPPORT_FIX_ADDRESS_PART_MAX = 160;

export type SupportFixMobileValue = { mobile: string | null };
export type SupportFixAddressValue = {
  address: string | null;
  area: string | null;
  city: string | null;
  /** Kept on the OLD value only, so an undo puts the map pin back exactly where it was. */
  geocodeStatus?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};
export type SupportFixValue = SupportFixAddressValue | SupportFixMobileValue;

/** What the record holds of the two details, read at that moment. */
export type SupportFixRecord = { address: SupportFixAddressValue; mobile: string | null };

const clean = (value: unknown): string | null => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text || null;
};

/** A mobile number as the person typed it, or null when it is not an Egyptian mobile number. */
export function parseSupportFixMobile(text: string | null | undefined): string | null {
  const typed = String(text ?? "").trim();
  // A sentence with a number somewhere in it is not an answer to "send only the number".
  if (!typed || typed.length > 30 || /[A-Za-z؀-ٟٮ-ۯ]/.test(typed)) return null;
  return normalizeEgyptianMobile(typed);
}

/** One part of an address, exactly as typed but for its spacing. Null when it is empty, a lone number or too long. */
export function parseSupportFixAddressPart(text: string | null | undefined): string | null {
  const part = clean(text);
  if (!part || part.length < 2 || part.length > SUPPORT_FIX_ADDRESS_PART_MAX) return null;
  // A part must hold a letter: "12" alone is a typo, not a street.
  return /[A-Za-z؀-ٟٮ-ۯ]/.test(part) ? part : null;
}

/** What the person typed, read as the answer to the step the bot is on. Null = not what was asked. */
export function parseSupportFixAnswer(step: SupportFixStep | null, text: string | null | undefined): string | null {
  if (!step) return null;
  return step === "mobile" ? parseSupportFixMobile(text) : parseSupportFixAddressPart(text);
}

/**
 * The same mobile number? Both sides are read through the one normaliser first: 71% of the numbers on
 * production lost their leading zero to a spreadsheet, so "1001234567" and "01001234567" are one number.
 */
export function supportFixSameMobile(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = normalizeEgyptianMobile(String(left ?? ""));
  const b = normalizeEgyptianMobile(String(right ?? ""));
  if (a && b) return a === b;
  return (clean(left) ?? "") === (clean(right) ?? "");
}

const fold = (value: string | null | undefined): string => (clean(value) ?? "").toLowerCase();

export function supportFixSameAddress(left: SupportFixAddressValue, right: SupportFixAddressValue): boolean {
  return fold(left.address) === fold(right.address) && fold(left.area) === fold(right.area) && fold(left.city) === fold(right.city);
}

/** True when the record already holds what was asked for: nothing to propose. */
export function supportFixAlreadyHeld(field: SupportFixField, record: SupportFixRecord, asked: SupportFixValue): boolean {
  if (field === "mobile_number") return "mobile" in asked && supportFixSameMobile(record.mobile, asked.mobile);
  return "address" in asked && supportFixSameAddress(record.address, asked);
}

/** The record's own value of one detail, as the change keeps it for the undo. */
export function supportFixOldValue(field: SupportFixField, record: SupportFixRecord): SupportFixValue {
  return field === "mobile_number" ? { mobile: record.mobile } : { ...record.address };
}

/** A value out of the database: trusted for its shape only. Null when it was wiped or is not one. */
export function parseSupportFixValue(field: SupportFixField, raw: unknown): SupportFixValue | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (field === "mobile_number") return "mobile" in row ? { mobile: clean(row.mobile) } : null;
  if (!("address" in row) && !("city" in row) && !("area" in row)) return null;
  const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return {
    address: clean(row.address),
    area: clean(row.area),
    city: clean(row.city),
    geocodeStatus: clean(row.geocodeStatus),
    latitude: number(row.latitude),
    longitude: number(row.longitude),
  };
}

/** The owner's words for a detail. English, like the screen and his console. */
export function supportFixFieldLabel(field: SupportFixField): string {
  return field === "mobile_number" ? "mobile number" : "home address";
}

/** One detail in one line, for the owner's card. "Nothing on record" is said in words, never shown as blank. */
export function supportFixValueLine(field: SupportFixField, value: SupportFixValue | null): string {
  if (!value) return "No longer kept";
  if (field === "mobile_number") return ("mobile" in value ? clean(value.mobile) : null) ?? "Nothing on record";
  if (!("address" in value)) return "Nothing on record";
  return [value.address, value.area, value.city].map(clean).filter(Boolean).join(", ") || "Nothing on record";
}

/** The last moment an approved change can be reversed. */
export function supportFixUndoUntil(approvedAt: Date): Date {
  return new Date(approvedAt.getTime() + SUPPORT_FIX_UNDO_HOURS * 60 * 60 * 1000);
}

export type SupportFixStatus = "approved" | "proposed" | "rejected" | "undone";

/** May this change still be undone at `now`? Only an approved one, inside its day. */
export function supportFixCanUndo(fix: { status: SupportFixStatus; undoUntil: string | null }, now: Date): boolean {
  const until = fix.undoUntil ? Date.parse(fix.undoUntil) : Number.NaN;
  return fix.status === "approved" && Number.isFinite(until) && now.getTime() <= until;
}

/**
 * Are the values kept on a change due to be wiped at `now`? A rejected or undone one at once; an approved
 * one when its day has passed; a waiting one never (the owner has not read it yet).
 */
export function supportFixWipeDue(fix: { status: SupportFixStatus; undoUntil: string | null }, now: Date): boolean {
  if (fix.status === "rejected" || fix.status === "undone") return true;
  return fix.status === "approved" && !supportFixCanUndo(fix, now);
}

// ── What a Claude session is told ──

/** The longest an employee's own words may be inside a brief. */
export const SUPPORT_CLAUDE_WORDS_MAX = 600;

/**
 * An employee's words, made fit to hand to a session that works in a PUBLIC repository: no address, no HR
 * ID, no long number and no link survives. What is left says what went wrong, not who said it.
 */
export function supportClaudeWords(text: string | null | undefined): string | null {
  const words = String(text ?? "")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/g, "[address]")
    .replace(/\b[A-Za-z]{1,3}\s?-\s?\d{1,5}\b/g, "[id]")
    .replace(/[0-9٠-٩۰-۹]{5,}/g, "[number]")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return null;
  return words.length > SUPPORT_CLAUDE_WORDS_MAX ? `${words.slice(0, SUPPORT_CLAUDE_WORDS_MAX).trimEnd()} (cut)` : words;
}

export type SupportClaudeBriefInput =
  | { handoverLabel: string; kind: "ticket"; lastGuide: string | null; said: string | null; ticket: string; topic: string | null }
  | { errorCount: number; firstSeenCairo: string; kind: "outage"; lastSeenCairo: string; peopleCount: number; screenKey: string; screenLabel: string };

/**
 * The brief a Claude session is started with. It names no person: a ticket is its number, why it reached
 * the owner and the employee's words with every identifier removed; a failing screen is its name and counts.
 */
export function supportClaudeBrief(input: SupportClaudeBriefInput): string {
  if (input.kind === "outage") {
    return [
      "Source: Phoenix Support, a screen the watch job proposed as failing.",
      `Screen: ${input.screenLabel} (${input.screenKey})`,
      `Different people who met an error on it: ${input.peopleCount}. Errors recorded: ${input.errorCount}.`,
      `First seen: ${input.firstSeenCairo} Cairo. Last seen: ${input.lastSeenCairo} Cairo.`,
      "The errors themselves are in production's app_error_events table (read-only): read them there, by that screen's route and those times.",
    ].join("\n");
  }
  const said = supportClaudeWords(input.said);
  return [
    `Source: Phoenix Support, ticket ${input.ticket}, handed to the HR Manager.`,
    `Why it was handed over: ${input.handoverLabel}`,
    `Topic: ${input.topic ?? "not set"}${input.lastGuide ? `. Last guide the bot sent: ${input.lastGuide}` : ""}`,
    said ? `What the employee described, with identifiers removed: ${said}` : "The employee typed no description.",
  ].join("\n");
}
