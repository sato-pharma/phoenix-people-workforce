/**
 * WHAT HUMAN RESOURCES SEES OF AEGIS (owner, 24 Dec 2026: "AEGIS in the clearance", "AEGIS days on the HR
 * calendar"). `GET <AEGIS_URL>/api/phoenix/hr`, asked when somebody opens one of the screens that show it:
 *
 *   - what each leaver still has there: the printed copies to collect, and the open work in their name;
 *   - the days of its audits and its approved training, with the people each day needs.
 *
 * Nothing is stored. One answer is kept in memory for a minute, because one page asks for it several times.
 * A failed read is kept for a few seconds, so an AEGIS that is down costs one wait and not one per request.
 *
 * 🔴 "NOTHING HELD" IS SAID ONLY OF SOMEBODY AEGIS NAMED. It names every leaver it knows, those with nothing
 * among them, so whoever is missing from the answer is "not in AEGIS", and a failed read is "not read". One
 * line of the wrong shape makes the whole answer unreadable: dropping it would clear a person of a document
 * they still have. The shape is a contract with AEGIS (src/lib/for-phoenix.ts there): change both or neither.
 */
import { aegisMessagesToken, aegisOrigin } from "@/lib/aegis/config";
import { AegisFeedError, askAegis, wordsOf } from "@/lib/aegis/feed";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { logWarning } from "@/lib/observability/log";

const AEGIS_HR_TIMEOUT_MS = 4_000;
export const AEGIS_HR_KEEP_MS = 60_000;
export const AEGIS_HR_KEEP_FAILURE_MS = 15_000;
const MAX_LINES = 5_000;
const LONGEST = 1_000;

export type AegisHeldCopy = { code: string; copy: string; department: string; issue: string; place: string; since: string; title: string };
export type AegisHeldWork = { due: string | null; ref: string; what: string };
export type AegisHeld = { copies: AegisHeldCopy[]; work: AegisHeldWork[] };
/** `people`: canonical HR ID keys. `about` is empty when AEGIS's words for it are not fit to be sent to a phone. */
export type AegisQualityDay = { about: string; from: string; kind: "audit" | "training"; people: string[]; to: string; what: string };
export type AegisHr =
  | { state: "off" }
  | { state: "unavailable" }
  | { days: readonly AegisQualityDay[]; leavers: ReadonlyMap<string, AegisHeld>; state: "ready" };

function unreadable(what: string): never {
  throw new AegisFeedError("has answered something Phoenix cannot read", what);
}

function rowOf(value: unknown, what: string): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : unreadable(what);
}

function listOf(value: unknown, what: string): unknown[] {
  return Array.isArray(value) && value.length <= MAX_LINES ? value : unreadable(what);
}

function textOf(value: unknown, what: string): string {
  return typeof value === "string" && value.trim() && value.length <= LONGEST && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e]/.test(value)
    ? value.trim()
    : unreadable(what);
}

function dayOf(value: unknown, what: string): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return unreadable(what);
  const day = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value) ? value : unreadable(what);
}

const keyOf = (value: unknown, what: string): string => canonicalHrIdKey(textOf(value, what)) ?? unreadable(what);

function heldOf(row: Record<string, unknown>): AegisHeld {
  return {
    copies: listOf(row.copies, "the copies of a leaver").map((value) => {
      const copy = rowOf(value, "a copy");
      return {
        code: textOf(copy.code, "the code of a copy"),
        copy: textOf(copy.copy, "the number of a copy"),
        department: textOf(copy.department, "the department of a copy"),
        issue: textOf(copy.issue, "the issue of a copy"),
        place: textOf(copy.place, "the place of a copy"),
        since: dayOf(copy.since, "the day of a copy"),
        title: textOf(copy.title, "the title of a copy"),
      };
    }),
    work: listOf(row.work, "the work of a leaver").map((value) => {
      const work = rowOf(value, "a line of work");
      return {
        due: work.due === null ? null : dayOf(work.due, "the due day of work"),
        ref: textOf(work.ref, "the number of work"),
        what: textOf(work.what, "the kind of work"),
      };
    }),
  };
}

function qualityDayOf(value: unknown): AegisQualityDay {
  const row = rowOf(value, "a day");
  const from = dayOf(row.from, "the first day");
  const to = dayOf(row.to, "the last day");
  if (to < from || (row.kind !== "audit" && row.kind !== "training")) return unreadable("a day that ends before it starts, or of no kind");
  return {
    about: wordsOf(row.about, LONGEST) ?? "",
    from,
    kind: row.kind,
    people: [...new Set(listOf(row.people, "the people of a day").map((person) => keyOf(person, "a person of a day")))],
    to,
    what: wordsOf(row.what, 80) ?? (row.kind === "audit" ? "Audit" : "Training"),
  };
}

export function parseAegisHr(body: unknown): Extract<AegisHr, { state: "ready" }> {
  const root = rowOf(body, "the frame of the answer");
  const leavers = new Map<string, AegisHeld>();
  for (const value of listOf(root.leavers, "the leavers")) {
    const row = rowOf(value, "a leaver");
    const person = keyOf(row.hrId, "the HR ID of a leaver");
    // The second line would replace the first, and could clear them of what it said.
    if (leavers.has(person)) return unreadable("a leaver named twice");
    leavers.set(person, heldOf(row));
  }
  return { days: listOf(root.days, "the days").map(qualityDayOf), leavers, state: "ready" };
}

type Asker = (input: { origin: string; token: string }) => Promise<unknown>;
const askLive: Asker = (input) => askAegis("/api/phoenix/hr", input, fetch, AEGIS_HR_TIMEOUT_MS);

let kept: { answer: Promise<AegisHr>; until: number } | null = null;

async function load(input: { origin: string; token: string }, ask: Asker): Promise<AegisHr> {
  try {
    return parseAegisHr(await ask(input));
  } catch (error) {
    logWarning("AEGIS could not be read for Human Resources", {
      context: { message: error instanceof Error ? error.message : String(error) },
      labels: { event: "aegis_hr_read_failed" },
    });
    return { state: "unavailable" };
  }
}

/** Never throws. Everyone who asks at the same moment shares one question. */
export async function readAegisHr(
  deps: { ask?: Asker; env?: Record<string, string | undefined>; now?: () => number } = {},
): Promise<AegisHr> {
  const origin = aegisOrigin(deps.env);
  const token = aegisMessagesToken(deps.env);
  if (!origin || !token) return { state: "off" };
  const now = deps.now ?? Date.now;
  if (kept && now() < kept.until) return kept.answer;
  const asking = { answer: load({ origin, token }, deps.ask ?? askLive), until: Number.POSITIVE_INFINITY };
  kept = asking;
  const answer = await asking.answer;
  asking.until = now() + (answer.state === "ready" ? AEGIS_HR_KEEP_MS : AEGIS_HR_KEEP_FAILURE_MS);
  return answer;
}

/** For the tests: the next question is asked again. */
export function forgetAegisHr(): void {
  kept = null;
}
