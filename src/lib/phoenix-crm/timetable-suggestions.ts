/**
 * Phoenix CRM — the customers still waiting whom their own building's timetable already names (owner, 27 Dec
 * 2026: "Build it", after thirteen were found by hand in one evening).
 *
 * A rep photographs a whole hospital's timetable to seat one customer, and only the ones he seats are ever
 * judged against it. The other names on the photo may be customers waiting on the same list. This is the rule
 * that finds them, from readings already stored: no photo is read again to build the list.
 *
 * 🔴 IT SUGGESTS, IT NEVER VALIDATES. Each one waits for the Super Admin's own press on Place checks. A name can
 * be another person's: a timetable writing "محمد علي" names more than one man, and only a person can tell.
 *
 * What is never suggested:
 *   - a name on a photo of a screen, or a photo that is not a timetable (the door's own rule);
 *   - one word: "د. محمد" names nobody here, although the seating door accepts it for a customer the rep himself
 *     seated, because there the rep said who he is;
 *   - a line that names somebody already seated in that building: that line is his;
 *   - a customer the Super Admin answered "Not him" about, in that building.
 *
 * Pure: no I/O. The reads and the decision are in `server/timetable-suggestions.ts`.
 */

import { personNameWords, signNamesCustomer } from "@/lib/phoenix-crm/signboard-rules";
import { parseTimings, PHOENIX_CRM_WEEKDAY_NAMES, sortTimings } from "@/lib/phoenix-crm/timings";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";

export type SuggestionCustomer = { id: string; seatId: string; name: string };
export type SuggestionBuilding = { id: string; seatId: string; boardPath: string };
/** One stored reading of one photo of a building's CURRENT timetable. */
export type SuggestionReading = {
  sharedPlaceId: string;
  path: string;
  names: ReadonlyArray<string>;
  problem: string | null;
  /** The names of several photos read as one while a photo of them has no reading of its own: which carries a name is not known. */
  merged?: boolean;
};

export type SuggestionInput = {
  waiting: ReadonlyArray<SuggestionCustomer>;
  buildings: ReadonlyArray<SuggestionBuilding>;
  readings: ReadonlyArray<SuggestionReading>;
  /** The customers already seated in each building, whatever their standing: a line naming one of them is taken. */
  seated: ReadonlyMap<string, ReadonlyArray<string>>;
  /** `suggestionKey` of every pair answered "Not him". */
  dismissed: ReadonlySet<string>;
};

export type TimetableSuggestion = {
  key: string;
  customerId: string;
  sharedPlaceId: string;
  photoPath: string;
  /** The name may stand on another photo of the building, so the card shows them all. */
  photoUnsure: boolean;
  /** The name as the timetable writes it. */
  nameOnBoard: string;
  /** The timetable writes every word of the name, or fewer than the list holds. */
  whole: boolean;
  /** Other waiting customers the same line could be. */
  sharedWith: string[];
};

export function suggestionKey(customerId: string, sharedPlaceId: string): string {
  return `${customerId}|${sharedPlaceId}`;
}

/** The problems that make a photo no evidence, whoever is on it (`judgeSchedule`). */
const NO_EVIDENCE = new Set(["on_a_screen", "not_a_timetable"]);

const wordsOf = (name: string): string[] => personNameWords(name).map((entry) => entry.word);

function names(customerName: string, nameOnBoard: string): boolean {
  return signNamesCustomer({ customerName, listType: "PM", personNames: [nameOnBoard], placeNames: [], signText: null }).matches === true;
}

export function planTimetableSuggestions(input: SuggestionInput): TimetableSuggestion[] {
  const waitingOf = new Map<string, { customer: SuggestionCustomer; words: string[] }[]>();
  for (const customer of input.waiting) {
    const words = wordsOf(customer.name);
    if (words.length < 2) continue;
    waitingOf.set(customer.seatId, [...(waitingOf.get(customer.seatId) ?? []), { customer, words }]);
  }
  const readingsOf = new Map<string, SuggestionReading[]>();
  for (const reading of input.readings) readingsOf.set(reading.sharedPlaceId, [...(readingsOf.get(reading.sharedPlaceId) ?? []), reading]);

  const found = new Map<string, TimetableSuggestion>();
  for (const building of input.buildings) {
    const list = waitingOf.get(building.seatId);
    if (!list) continue;
    const seated = input.seated.get(building.id) ?? [];
    const asked = new Set<string>();
    for (const reading of readingsOf.get(building.id) ?? []) {
      if (reading.problem !== null && NO_EVIDENCE.has(reading.problem)) continue;
      for (const nameOnBoard of reading.names) {
        const boardWords = wordsOf(nameOnBoard);
        if (boardWords.length < 2 || asked.has(nameOnBoard)) continue;
        asked.add(nameOnBoard);
        // One shared word before the full comparison: this runs over every waiting customer in the country.
        const possible = list.filter(({ words }) => words.some((word) => boardWords.includes(word)));
        const hits = possible.filter(({ customer }) => names(customer.name, nameOnBoard));
        if (hits.length === 0 || seated.some((name) => names(name, nameOnBoard))) continue;
        for (const { customer, words } of hits) {
          const key = suggestionKey(customer.id, building.id);
          if (input.dismissed.has(key)) continue;
          const whole = boardWords.length >= words.length;
          const held = found.get(key);
          // Named twice on one timetable: the line that writes more of the name is the one shown.
          if (held && (held.whole || !whole)) continue;
          found.set(key, {
            key,
            customerId: customer.id,
            nameOnBoard,
            photoPath: reading.path,
            photoUnsure: reading.merged === true,
            sharedPlaceId: building.id,
            sharedWith: hits.filter((other) => other.customer.id !== customer.id).map((other) => other.customer.name),
            whole,
          });
        }
      }
    }
  }
  return [...found.values()];
}

// ── The hours beside his name ───────────────────────────────────────────────────────────────────────

/** What the reader said about one name's days and hours, as stored and as the card draws it. */
export type SuggestionHours = {
  timings: PhoenixCrmTiming[];
  /** Days the timetable gives with no hour: 0 is Sunday. A sitting needs an hour, so a person writes it. */
  daysWithoutHour: number[];
  /** One sentence for the card, or null when there is nothing to say. */
  note: string | null;
};

export const HOURS_NOT_READ = "The hours could not be read from the photo. Read them yourself and add them.";
const HOURS_NOT_FOUND = "The photo shows no hours beside this name. Add them yourself.";
const HOURS_DO_NOT_FIT = "The hours read from the photo do not fit together. Check them on the photo and add them.";
const HOURS_NO_MARK = "The timetable does not say morning or evening. Check the hours.";

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export const SUGGESTION_DAY_KEYS: readonly string[] = DAY_KEYS;

/**
 * The reader's answer as sittings. 🔴 A DAY WITH NO HOUR IS NEVER GIVEN ONE, and hours that do not hold together
 * (an overlap, an end before a start) are dropped whole: a wrong hour in a plan is worse than an empty box.
 */
export function hoursFromReading(answer: unknown): SuggestionHours {
  const body = answer !== null && typeof answer === "object" ? (answer as Record<string, unknown>) : {};
  const record = (value: unknown) => (value !== null && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const answered = Array.isArray(body.days);
  const sittings = (Array.isArray(body.days) ? body.days : []).flatMap((entry) => {
    const day = record(entry);
    return (Array.isArray(day.sittings) ? day.sittings : []).map((sitting) => ({ ...record(sitting), day: day.day }) as Record<string, unknown>);
  });
  const drafts: { weekday: number; start: string; end: string; season: "normal" }[] = [];
  const bare = new Set<number>();
  for (const sitting of sittings) {
    const weekday = DAY_KEYS.findIndex((key) => key === sitting.day);
    if (weekday < 0) continue;
    const start = typeof sitting.start === "string" ? sitting.start.trim() : "";
    if (!start) {
      bare.add(weekday);
      continue;
    }
    const end = typeof sitting.end === "string" ? sitting.end.trim() : "";
    // The same line read off two photos is one sitting.
    if (!drafts.some((draft) => draft.weekday === weekday && draft.start === start)) drafts.push({ weekday, start, end, season: "normal" });
  }
  const parsed = drafts.length > 0 ? parseTimings(drafts) : null;
  const timings = parsed?.ok ? sortTimings(parsed.timings) : [];
  const daysWithoutHour = [...bare].filter((day) => !timings.some((timing) => timing.weekday === day));
  const notes: string[] = [];
  if (daysWithoutHour.length > 0) {
    notes.push(`The timetable gives ${daysWithoutHour.map((day) => PHOENIX_CRM_WEEKDAY_NAMES[day]).join(", ")} with no hour. Add the hour.`);
  } else if (timings.length === 0) notes.push(parsed ? HOURS_DO_NOT_FIT : answered ? HOURS_NOT_FOUND : HOURS_NOT_READ);
  if (timings.length > 0 && body.half_of_day_written === false) notes.push(HOURS_NO_MARK);
  return { timings, daysWithoutHour, note: notes.length > 0 ? notes.join(" ") : null };
}

/** Hours read back from the table, or null when the row holds none this code can use. */
export function storedSuggestionHours(value: unknown): SuggestionHours | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!Array.isArray(row.timings) || !Array.isArray(row.daysWithoutHour)) return null;
  return { timings: row.timings as PhoenixCrmTiming[], daysWithoutHour: row.daysWithoutHour as number[], note: typeof row.note === "string" ? row.note : null };
}

// ── What the screen is handed ───────────────────────────────────────────────────────────────────────

export type TimetableSuggestionRow = {
  key: string;
  customerId: string;
  sharedPlaceId: string;
  name: string;
  speciality: string | null;
  grade: string | null;
  nameOnBoard: string;
  whole: boolean;
  sharedWith: string[];
  buildingName: string;
  photoPath: string;
  photoTakenText: string | null;
  /** The building's other photos, when it is not known which one writes the name. */
  otherPhotos: string[];
  repName: string;
  territory: string;
  line: string | null;
  region: string | null;
  areaName: string | null;
  brickName: string | null;
  address: string | null;
  /** His visits, and how many were logged at this building. */
  visits: number;
  visitsHere: number;
  /** The hours already read off this photo, or null: the card then asks for them. */
  hours: SuggestionHours | null;
};

export type TimetableSuggestionBoard = { rows: TimetableSuggestionRow[]; dismissed: number };
export type TimetableSuggestionAnswer = "validate" | "not_him" | "undo";
export type TimetableSuggestionSaved = { answer: TimetableSuggestionAnswer; validated: boolean };

/** The likeliest first: visited at that building, then the whole name, then by name. */
export function likeliestFirst(left: TimetableSuggestionRow, right: TimetableSuggestionRow): number {
  return (
    Number(right.visitsHere > 0) - Number(left.visitsHere > 0) ||
    Number(right.whole) - Number(left.whole) ||
    right.visitsHere - left.visitsHere ||
    (left.name < right.name ? -1 : left.name > right.name ? 1 : left.key < right.key ? -1 : 1)
  );
}
