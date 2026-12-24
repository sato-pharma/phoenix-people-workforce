// The WhatsApp number warning (owner, 24 Dec 2026: "Build the warning"): what counts as news about one of the company's
// numbers, and the words it is told in. Pure. The reads, the saved row and the send are in ./number-warning.ts.
//
// About each NUMBER, Meta's own answer:
//   quality   how people receive its messages: High, Medium or Low;
//   sending   whether Meta lets it send: normally, limited, or not at all, with Meta's reason.
// About each company ACCOUNT, because numbers under one account share its limit:
//   limit     how many different people may be sent a message outside an open chat in 24 hours;
//   nearness  how many were, against that limit. The count is Phoenix's own, so it goes on when Meta is silent.
//
// 🔴 NOTHING UNREAD IS EVER NEWS. A part Meta did not answer keeps what was told last; it is never a fall, never a
// return to normal, and never a zero.
//
// A number Meta has switched off, or a key it refuses, is not told here: the intake health check already does
// (../recruitment/inbound/whatsapp-health.ts).

export const NUMBER_WARNING_TITLE = "WhatsApp number warning";

/** Told once the last 24 hours reach this share of the limit, again at the limit itself. */
export const NEAR_LIMIT_SHARE = 0.7;
/** Nearness is told afresh only after the count has fallen under this share, so one busy spell is one warning. */
export const NEAR_LIMIT_RESET_SHARE = 0.5;
/** Under this share the limit itself is no longer reached, so reaching it on another day is told again. */
export const AT_LIMIT_RESET_SHARE = 0.9;

export type NumberQuality = "high" | "medium" | "low";
export type NumberSending = "normal" | "limited" | "stopped";

/** What Meta answered about one number. A part it did not answer, or answered in words not known here, is null. */
export type NumberReading = {
  quality: NumberQuality | null;
  sending: NumberSending | null;
  /** Meta's own reason when sending is not normal. */
  reason: string | null;
  /** People per 24 hours. "unlimited" is an answer; null is no answer. */
  limit: number | "unlimited" | null;
  /** The company account the limit belongs to. */
  accountId: string | null;
};

/** 0 = far from the limit, 1 = near it, 2 = at it. */
export type NearLimitLevel = 0 | 1 | 2;

/** What the Super Admin was last TOLD, which is what the next reading is compared with. */
export type NumberTold = Omit<NumberReading, "limit">;
export type AccountTold = Pick<NumberReading, "limit"> & { near: NearLimitLevel };

export type WatchedNumber = {
  phoneNumberId: string;
  label: string;
  displayNumber: string;
  /** What stops when this number cannot start a chat. */
  carries: string;
};

const QUALITY_BY_COLOUR: Record<string, NumberQuality> = { GREEN: "high", RED: "low", YELLOW: "medium" };
const QUALITY_WORDS: Record<NumberQuality, string> = { high: "High", low: "Low", medium: "Medium" };
const QUALITY_RANK: Record<NumberQuality, number> = { high: 0, low: 2, medium: 1 };
const SENDING_BY_ANSWER: Record<string, NumberSending> = { AVAILABLE: "normal", BLOCKED: "stopped", LIMITED: "limited" };
const SENDING_RANK: Record<NumberSending, number> = { limited: 1, normal: 0, stopped: 2 };

const REASON_MAX = 320;

/** The entry under a word somebody else wrote, or null. Never a property every object has, such as "toString". */
function known<T>(entries: Readonly<Record<string, T>>, word: unknown): T | null {
  return typeof word === "string" && Object.hasOwn(entries, word) ? entries[word] : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function words(value: unknown): string | null {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text || null;
}

/** TIER_250 → 250, TIER_2K → 2,000, TIER_UNLIMITED → "unlimited". Anything else is unread, never a guess. */
export function limitOf(answer: unknown): number | "unlimited" | null {
  const text = words(answer);
  if (text === "TIER_UNLIMITED") return "unlimited";
  const match = /^TIER_(\d+)(K?)$/.exec(text ?? "");
  if (!match) return null;
  const people = Number(match[1]) * (match[2] ? 1000 : 1);
  return people > 0 ? people : null;
}

/** Cut at a word when Meta's reason is very long. Never an ellipsis. */
function shortReason(text: string): string {
  if (text.length <= REASON_MAX) return text;
  const cut = text.slice(0, REASON_MAX);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1))} (the rest is in WhatsApp Manager)`;
}

/**
 * Meta's reason for holding a number back. Error codes 138000 to 138999 are about CALLS over WhatsApp, which the company
 * does not use: Meta lists them beside a perfectly healthy number, so they are never a reason about messages.
 */
function reasonOf(entities: unknown[]): string | null {
  const reasons = new Set<string>();
  for (const entity of entities.map(record)) {
    if (!entity.can_send_message || entity.can_send_message === "AVAILABLE") continue;
    for (const info of list(entity.additional_info)) {
      const text = words(info);
      if (text) reasons.add(text);
    }
    for (const error of list(entity.errors).map(record)) {
      const code = Number(error.error_code);
      const text = words(error.error_description);
      if (text && !(code >= 138_000 && code <= 138_999)) reasons.add(text);
    }
  }
  return reasons.size > 0 ? shortReason([...reasons].sort().join(" ")) : null;
}

/** One number as Meta describes it. */
export function readingOf(answer: unknown): NumberReading {
  const node = record(answer);
  const health = record(node.health_status);
  const entities = list(health.entities);
  const sending = known(SENDING_BY_ANSWER, health.can_send_message);
  const account = entities.map(record).find((entity) => entity.entity_type === "BUSINESS");
  return {
    accountId: words(account?.id),
    limit: limitOf(node.whatsapp_business_manager_messaging_limit),
    quality: known(QUALITY_BY_COLOUR, node.quality_rating),
    reason: sending && sending !== "normal" ? reasonOf(entities) : null,
    sending,
  };
}

/** A saved row about a number, read back. A value this file does not know reads as "never told". */
export function numberToldOf(value: unknown): NumberTold {
  const row = record(value);
  return {
    accountId: words(row.accountId),
    quality: known(QUALITY_RANK, row.quality) === null ? null : (row.quality as NumberQuality),
    reason: words(row.reason),
    sending: known(SENDING_RANK, row.sending) === null ? null : (row.sending as NumberSending),
  };
}

/** A saved row about an account, read back, on the same terms. */
export function accountToldOf(value: unknown): AccountTold {
  const row = record(value);
  return {
    limit: row.limit === "unlimited" ? "unlimited" : typeof row.limit === "number" && row.limit > 0 ? row.limit : null,
    near: row.near === 1 || row.near === 2 ? row.near : 0,
  };
}

/** How near the limit the last 24 hours came, holding the last level until the count has clearly fallen. */
export function nearLimitLevel(input: { people: number; limit: number; before: NearLimitLevel }): NearLimitLevel {
  const share = input.people / input.limit;
  if (share >= 1 || (input.before === 2 && share >= AT_LIMIT_RESET_SHARE)) return 2;
  if (share >= NEAR_LIMIT_SHARE) return 1;
  return share >= NEAR_LIMIT_RESET_SHARE && input.before > 0 ? 1 : 0;
}

const count = (value: number) => value.toLocaleString("en-US");
const people = (limit: number | "unlimited") => (limit === "unlimited" ? "any number of people" : `${count(limit)} people`);
const size = (limit: number | "unlimited") => (limit === "unlimited" ? Number.POSITIVE_INFINITY : limit);

/** Meta's reason as a closed sentence. */
function because(reason: string | null): string {
  if (!reason) return "Meta gave no reason.";
  return `Meta's reason: ${/[.!?)]$/.test(reason) ? reason : `${reason}.`}`;
}

/** Two reasons that differ only in a date or a number are one reason. */
const sameReason = (left: string | null, right: string | null) => (left ?? "").replace(/\d+/g, "#") === (right ?? "").replace(/\d+/g, "#");

/**
 * What changed about one number since the Super Admin was last told, in sentences, and what to remember once he has been.
 * A number never told before is compared with a healthy one, so a fault already there is told at the first reading and a
 * healthy number says nothing.
 */
export function newsAboutNumber(reading: NumberReading, before: NumberTold | null): { sentences: string[]; told: NumberTold } {
  const sentences: string[] = [];

  if (reading.accountId && before?.accountId && reading.accountId !== before.accountId) {
    sentences.push(`Meta now has it under another company account.${reading.limit ? ` The limit there is ${people(reading.limit)} in 24 hours.` : ""}`);
  }

  if (reading.quality) {
    const last = before?.quality ?? "high";
    const now = QUALITY_WORDS[reading.quality];
    if (QUALITY_RANK[reading.quality] > QUALITY_RANK[last]) {
      sentences.push(
        `${before?.quality ? `Meta lowered its message quality from ${QUALITY_WORDS[last]} to ${now}` : `Meta rates its message quality ${now}`}: too many people are blocking or reporting its messages. Poor quality can keep its daily limit from rising and get its message templates paused.`,
      );
    } else if (QUALITY_RANK[reading.quality] < QUALITY_RANK[last]) {
      sentences.push(`Its message quality is back up from ${QUALITY_WORDS[last]} to ${now}.`);
    }
  }

  let reason = before?.reason ?? null;
  if (reading.sending) {
    const last = before?.sending ?? "normal";
    if (reading.sending === "normal") {
      if (last !== "normal") sentences.push("Meta lets it send normally again.");
      reason = null;
    } else if (reading.sending !== last || (reading.reason !== null && !sameReason(reading.reason, reason))) {
      sentences.push(
        `${reading.sending === "stopped" ? "Meta has stopped it from sending messages." : "Meta is holding back how many messages it can send."} ${because(reading.reason)}`,
      );
      reason = reading.reason;
    }
    // Held back as before, with the reason missing from this one answer: the reason he was told still stands.
  }

  return {
    sentences,
    told: {
      accountId: reading.accountId ?? before?.accountId ?? null,
      quality: reading.quality ?? before?.quality ?? null,
      reason,
      sending: reading.sending ?? before?.sending ?? null,
    },
  };
}

/**
 * What changed about one company account: its limit, and how near the last 24 hours came to it. `people` is null when
 * Phoenix could not count them, and `limit` when Meta did not answer for any of its numbers.
 */
export function newsAboutAccount(input: {
  carries: string[];
  limit: NumberReading["limit"];
  people: number | null;
  before: AccountTold | null;
}): { sentences: string[]; told: AccountTold } {
  const sentences: string[] = [];
  const last = input.before?.limit ?? null;
  const limit = input.limit ?? last;
  if (input.limit && last && size(input.limit) !== size(last)) {
    sentences.push(`Meta ${size(input.limit) < size(last) ? "cut" : "raised"} how many people it lets you start a chat with in 24 hours, from ${people(last)} to ${people(input.limit)}.`);
  }

  let near: NearLimitLevel = input.before?.near ?? 0;
  if (limit === "unlimited") near = 0;
  else if (limit && input.people !== null) {
    const level = nearLimitLevel({ before: near, limit, people: input.people });
    if (level > near) {
      sentences.push(
        `Phoenix started chats with ${count(input.people)} different people in the last 24 hours${level === 2 ? `, and Meta's limit is ${count(limit)}` : `, close to Meta's limit of ${count(limit)}`}. Past it Meta refuses new chats, so ${input.carries.join(" and ")} would not go out until the count falls.`,
      );
    }
    near = level;
  }
  return { sentences, told: { limit, near } };
}

/** One message: what it is about, then each thing that changed. */
export function numberWarningMessage(about: string, sentences: string[]): string {
  return [about, ...sentences].join("\n\n");
}
