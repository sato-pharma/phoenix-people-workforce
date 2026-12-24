// The WhatsApp number warning (owner, 24 Dec 2026: "Build the warning"): what counts as news about one of the company's
// numbers, and the words it is told in. Pure. The reads, the saved row and the send are in ./number-warning.ts.
//
// Four things are watched, all of them Meta's own answer except the count, which is Phoenix's own sends:
//   quality   how people receive the number's messages: High, Medium or Low;
//   sending   whether Meta lets the number send: normally, limited, or not at all, with Meta's reason;
//   limit     how many different people the company may start a chat with in 24 hours. 🔴 The limit belongs to the
//             company ACCOUNT, so numbers under one account share it, and it is told once, on the first of them;
//   nearness  how many people were messaged in the last 24 hours against that limit.
//
// 🔴 NOTHING UNREAD IS EVER NEWS. A part Meta did not answer keeps what was told last; it is never a fall, never a
// return to normal, and never a zero.
//
// A number Meta has switched off, or a key it refuses, is not told here: the intake health check already does
// (../recruitment/inbound/whatsapp-health.ts).

export const NUMBER_WARNING_TITLE = "WhatsApp number warning";

/** Told once the last 24 hours reach this share of the limit, again at the limit itself. */
export const NEAR_LIMIT_SHARE = 0.7;
/** The nearness is told afresh only after the count has fallen under this share, so one busy day is one warning. */
export const NEAR_LIMIT_RESET_SHARE = 0.5;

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

/** What the Super Admin was last TOLD about one number, which is what the next reading is compared with. */
export type NumberTold = NumberReading & { near: NearLimitLevel };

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
function known<T>(entries: Record<string, T>, word: unknown): T | null {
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

/** The saved row read back. A value this file does not know reads as "never told", so it can only be told again. */
export function toldOf(value: unknown): NumberTold | null {
  if (!value || typeof value !== "object") return null;
  const row = record(value);
  const limit = row.limit === "unlimited" ? "unlimited" : typeof row.limit === "number" && row.limit > 0 ? row.limit : null;
  return {
    accountId: words(row.accountId),
    limit,
    near: row.near === 1 || row.near === 2 ? row.near : 0,
    quality: known(QUALITY_RANK, row.quality) === null ? null : (row.quality as NumberQuality),
    reason: words(row.reason),
    sending: known(SENDING_RANK, row.sending) === null ? null : (row.sending as NumberSending),
  };
}

/** How near the limit the last 24 hours came, holding the last level until the count has clearly fallen. */
export function nearLimitLevel(input: { people: number; limit: number; before: NearLimitLevel }): NearLimitLevel {
  const share = input.people / input.limit;
  if (share >= 1) return 2;
  if (share >= NEAR_LIMIT_SHARE) return input.before === 2 ? 2 : 1;
  return share < NEAR_LIMIT_RESET_SHARE ? 0 : input.before;
}

const count = (value: number) => value.toLocaleString("en-US");
const people = (limit: number | "unlimited") => (limit === "unlimited" ? "any number of people" : `${count(limit)} people`);
const size = (limit: number | "unlimited") => (limit === "unlimited" ? Number.POSITIVE_INFINITY : limit);

/** Meta's reason as a closed sentence. */
function because(reason: string | null): string {
  if (!reason) return "Meta gave no reason.";
  return `Meta's reason: ${/[.!?)]$/.test(reason) ? reason : `${reason}.`}`;
}

export type NumberNews = { sentences: string[]; told: NumberTold };

/**
 * What changed about one number since the Super Admin was last told, in sentences, and what to remember once he has been.
 *
 * A number never told before is compared with a healthy one, so a fault already there is told at the first reading and a
 * healthy number says nothing. `account` is passed only to the number that speaks for its company account: the names of
 * the numbers sharing the limit, and how many people they messaged (null when Phoenix could not count them).
 */
export function newsAbout(input: {
  number: WatchedNumber;
  reading: NumberReading;
  before: NumberTold | null;
  account: { labels: string[]; carries: string[]; people: number | null } | null;
}): NumberNews {
  const { reading, account } = input;
  const before = input.before;
  const sentences: string[] = [];

  const quality = reading.quality ?? before?.quality ?? null;
  if (reading.quality) {
    const last = before?.quality ?? "high";
    if (QUALITY_RANK[reading.quality] > QUALITY_RANK[last]) {
      sentences.push(
        `Meta lowered its message quality from ${QUALITY_WORDS[last]} to ${QUALITY_WORDS[reading.quality]}: more people are blocking or reporting its messages. While it stays there Meta will not raise its limit and can pause its message templates.`,
      );
    } else if (QUALITY_RANK[reading.quality] < QUALITY_RANK[last]) {
      sentences.push(`Its message quality is back up from ${QUALITY_WORDS[last]} to ${QUALITY_WORDS[reading.quality]}.`);
    }
  }

  const sending = reading.sending ?? before?.sending ?? null;
  const reason = reading.sending ? reading.reason : (before?.reason ?? null);
  if (reading.sending) {
    const last = before?.sending ?? "normal";
    if (reading.sending === "normal") {
      if (last !== "normal") sentences.push("Meta lets it send normally again.");
    } else if (reading.sending !== last || reading.reason !== (before?.reason ?? null)) {
      sentences.push(
        `${reading.sending === "stopped" ? "Meta has stopped it from sending messages." : "Meta is holding back how many messages it can send."} ${because(reading.reason)}`,
      );
    }
  }

  const limit = reading.limit ?? before?.limit ?? null;
  let near: NearLimitLevel = before?.near ?? 0;
  if (account) {
    const shared = account.labels.length > 1 ? ` The limit is shared by ${account.labels.join(" and ")}.` : "";
    if (reading.limit && before?.limit && size(reading.limit) !== size(before.limit)) {
      const verb = size(reading.limit) < size(before.limit) ? "cut" : "raised";
      sentences.push(`Meta ${verb} how many people it can start a chat with in 24 hours, from ${people(before.limit)} to ${people(reading.limit)}.${shared}`);
    }
    if (limit === "unlimited") near = 0;
    else if (limit && account.people !== null) {
      const level = nearLimitLevel({ before: near, limit, people: account.people });
      if (level > near) {
        const stops = `Past it Meta refuses new chats, so ${account.carries.join(" and ")} would not go out until the count falls.`;
        sentences.push(
          level === 2
            ? `Phoenix messaged ${count(account.people)} different people in the last 24 hours, and Meta's limit is ${count(limit)}. ${stops}${shared}`
            : `Phoenix messaged ${count(account.people)} different people in the last 24 hours, close to Meta's limit of ${count(limit)}. ${stops}${shared}`,
        );
      }
      near = level;
    }
  }

  return { sentences, told: { accountId: reading.accountId ?? before?.accountId ?? null, limit, near, quality, reason, sending } };
}

/** The message about one number: its name first, then what changed. */
export function numberWarningMessage(number: WatchedNumber, sentences: string[]): string {
  return [`${number.label} (${number.displayNumber})`, ...sentences].join("\n\n");
}
