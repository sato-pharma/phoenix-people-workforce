/**
 * Younis — the month sheet of one territory, the pure half (owner, 18 Dec 2026: "implement this module … and
 * call the module Younis").
 *
 * WHAT IT IS. A field manager's request, in his own words: when he downloads a rep's sheet he wants to see, without
 * hunting or opening several screens, every doctor with his BRICK and SPECIALITY, the days of the month he was
 * visited ("visited on the 1st, on the 10th, on the 20th"), the TOTAL ("twice, or 0"), whether he was COVERED at
 * all, his FREQUENCY, and the DAYS BETWEEN the visits — "visited on the 1st and back on the 4th, or on the 1st and
 * the 15th of his cycle". The old CRM showed it on one screen; Phoenix had the halves on two report tabs (Frequency
 * and Tracking sheet), so this is the one sheet that holds them together, on screen and as Excel.
 *
 * WHAT IT COUNTS IS WHAT THE REPORTS COUNT. The visits come from the Frequency / Tracking reader
 * (`visitDaysByCustomer`, the countable view, validated customers only) and the list from the same `listedCustomers`
 * — so a doctor's number here is the number on those tabs, never a second opinion. The target is the grade's
 * monthly visits from the Phoenix CRM settings (`gradeTarget`), and over-visiting is a deviation, never a bonus
 * (owner, 2026-08-21: frequency counts a doctor EXACTLY on his grade's number).
 *
 * AM AND PM ARE APART (golden rule, `.claude/rules/crm.md`): two sections, two summaries, never one figure. The
 * sheet is the DOCTORS' — the PM doctors and the AM accounts; pharmacies are not on it and it says so.
 *
 * WHO READS IT. A manager reads his team's months; since 24 Dec 2026 a Medical Rep reads his OWN ("show Younis to
 * reps"). The note ("Back after 3 days", "then not again"), the amber repeat and the red 0 on a day with no visit judge
 * how a rep worked his month, so they stay a manager's (Phoenix CRM golden rule #1: the rep's app is blind):
 * `younisRowForRep` takes them off his rows before anything is counted, so no screen or file can print them.
 *
 * A DROPPED DOCTOR IS NOT ON THE SHEET (owner, 24 Dec 2026: "make sure the dropped drs are not appearing"), visited or
 * not, for a rep and a manager alike — `droppedByMonthEnd`. A doctor dropped AFTER a month ended was on the list all
 * that month, so that month's sheet keeps him. The count, and the visits made to them, are one line under the table.
 *
 * Pure: no database. The reads are in `server.ts`, the workbook in `workbook.ts`.
 */

import { isCallRateWorkingDay, type CallRateHolidays } from "@/lib/crm/call-rate";
import { sharePercent } from "@/lib/phoenix-crm/coverage";
import { spacingNote } from "@/lib/phoenix-crm/tracking-sheet";

/** PM first: the doctors are most of the sheet. AM accounts follow, apart. */
export const YOUNIS_LISTS = ["PM", "AM"] as const;
export type YounisList = (typeof YOUNIS_LISTS)[number];

export const YOUNIS_LIST_LABEL: Record<YounisList, string> = { AM: "AM accounts", PM: "PM doctors" };

/**
 * A repeat inside a week is "close". His own example of a cycle gone wrong is "visited on the 1st and again on the
 * 4th" — three days — against "the 1st and the 15th"; a week is the plain line between the two.
 */
export const CLOSE_REPEAT_DAYS = 7;

export const NO_BRICK_LABEL = "No brick recorded";

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const SEAT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;

export type YounisQuery = { seatId: string; month: string };

export type YounisQueryResult = { ok: true; query: YounisQuery } | { ok: false; reason: string };

function clean(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** What the filter bar sent: a territory and a month that has started. */
export function resolveYounisQuery(raw: { seat?: string | null; month?: string | null }, cairoToday: string): YounisQueryResult {
  const seatId = clean(raw.seat);
  if (!seatId) return { ok: false, reason: "Choose a rep." };
  if (!SEAT_ID.test(seatId)) return { ok: false, reason: "That territory is not recognised." };
  const month = clean(raw.month) || cairoToday.slice(0, 7);
  if (!MONTH_KEY.test(month)) return { ok: false, reason: "Choose a valid month." };
  if (month > cairoToday.slice(0, 7)) return { ok: false, reason: "That month has not started yet." };
  return { ok: true, query: { month, seatId } };
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "December 2026" — from the digits, so the server and a browser print the same bytes. */
export function monthLabel(month: string): string {
  const [year, number] = month.split("-");
  const name = MONTHS[Number(number) - 1];
  return name && year ? `${name} ${year}` : month;
}

/** "6 Dec" — from the digits. */
export function dayMonthLabel(iso: string): string {
  const name = MONTHS[Number(iso.slice(5, 7)) - 1];
  return name ? `${Number(iso.slice(8, 10))} ${name.slice(0, 3)}` : iso;
}

export type YounisDay = {
  iso: string;
  /** 1–31. */
  day: number;
  weekday: string;
  /** Saturday to Wednesday and not a national holiday — the field's working day (`isCallRateWorkingDay`). */
  working: boolean;
  holiday: boolean;
  /** After today on a running month: nobody has lived it yet, so nothing is judged on it. */
  ahead: boolean;
};

/** Every day of a `YYYY-MM` month, each with the facts the grid shades it by. */
export function younisDays(month: string, cairoToday: string, holidays?: CallRateHolidays): YounisDay[] {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return [];
  const length = new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate();
  const out: YounisDay[] = [];
  for (let day = 1; day <= length; day += 1) {
    const iso = `${month}-${String(day).padStart(2, "0")}`;
    out.push({
      ahead: iso > cairoToday,
      day,
      holiday: Boolean(holidays?.has(iso)),
      iso,
      weekday: WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()] ?? "",
      working: isCallRateWorkingDay(iso, holidays),
    });
  }
  return out;
}

/** One doctor as the reads gave him. */
export type YounisDoctorSource = {
  customerId: string;
  name: string;
  speciality: string | null;
  grade: string | null;
  list: YounisList;
  /** Every brick his active places sit in. */
  bricks: string[];
  /** The days of his counted visits, REPEATS INCLUDED — two visits on one day are two. */
  visitDays: string[];
  /** The grade's monthly visits, or null when his grade asks for no number. */
  target: number | null;
  /** What each counted visit was, for the tick's colour and pop-up — absent where the details were not read. */
  visitDetails?: YounisVisitDetail[];
};

/** How a visit was made. A product manager on a visit is its own kind, never a double (`phoenix-crm-visits`). */
export type YounisVisitKind = "single" | "double" | "chain" | "product_manager";

/** One counted visit as the rep recorded it — shown in the tick's pop-up, counted in nothing. */
export type YounisVisitDetail = {
  day: string;
  kind: YounisVisitKind;
  /** "10:42 AM" in Cairo, or null — a visit copied from iReports360 has no clock. */
  time: string | null;
  copied: boolean;
  /** Who went with the rep, by name, in order. */
  withNames: string[];
  products: string[];
  comment: string | null;
  /** The objection's label, never its stored key; null for none. */
  objection: string | null;
  objectionNote: string | null;
  /** The next step's label; null for none. */
  nextStep: string | null;
  voiceSeconds: number | null;
};

export function younisVisitKind(value: string | null | undefined): YounisVisitKind {
  return value === "double" || value === "chain" || value === "product_manager" ? value : "single";
}

const KIND_WEIGHT: Record<YounisVisitKind, number> = { chain: 3, double: 2, product_manager: 1, single: 0 };

/** A day with two visits wears the stronger one's colour — a chain over a double over one made alone. */
function strongerKind(left: YounisVisitKind | undefined, right: YounisVisitKind): YounisVisitKind {
  return left && KIND_WEIGHT[left] >= KIND_WEIGHT[right] ? left : right;
}

function kindLine(visit: YounisVisitDetail): string | null {
  const names = visit.withNames.length ? visit.withNames.join(" and ") : null;
  if (visit.kind === "double") return names ? `Double visit with ${names}` : "Double visit";
  if (visit.kind === "chain") return names ? `Chain visit with ${names}` : "Chain visit";
  if (visit.kind === "product_manager") return names ? `With the product manager, ${names}` : "With the product manager";
  return names ? `With ${names}` : null;
}

function voiceText(seconds: number): string {
  // Round the whole length first, so 59.6 seconds is 1:00 and never 0:60.
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * The pop-up on one day's tick: the time, who went, the products, the rep's own comment, the objection and the next
 * step — each visit of that day in its own block. What he wrote is shown as he wrote it; nothing here is judged.
 */
export function younisVisitNote(visits: readonly YounisVisitDetail[]): { title: string; body: string }[] {
  return visits.map((visit, index) => {
    const when = visit.time ?? (visit.copied ? "time not recorded (copied from iReports360)" : "time not recorded");
    const lead = visits.length > 1 ? `Visit ${index + 1} of ${visits.length} · ` : "";
    const lines = [
      kindLine(visit),
      visit.products.length ? `Products: ${visit.products.join(" · ")}` : null,
      visit.comment ? visit.comment.trim() : "No comment written.",
      visit.objection ? `Objection: ${visit.objection}${visit.objectionNote ? ` — ${visit.objectionNote.trim()}` : ""}` : null,
      visit.nextStep ? `Next step: ${visit.nextStep}` : null,
      visit.voiceSeconds ? `Voice note ${voiceText(visit.voiceSeconds)} — listen to it in Phoenix` : null,
    ].filter((line): line is string => Boolean(line));
    return { body: lines.join("\n"), title: `${lead}${dayMonthLabel(visit.day)} · ${when}` };
  });
}

/** Excel's own caps on the box a selected cell opens (its data-validation input message) — over them it repairs the file. */
export const YOUNIS_PROMPT_TITLE_MAX = 32;
export const YOUNIS_PROMPT_MAX = 255;
const PROMPT_REST = "\n(more when the mouse rests on the tick)";

/**
 * The same visit, for the box Excel opens when the tick is SELECTED — clicked, tapped or reached with the arrow keys.
 * A note opens only under a resting mouse, so a click alone showed nothing (owner, 18 Dec 2026). The box holds 255
 * characters: a longer day is cut at a whole word and says the full note is on the tick, never cut mid-word.
 */
/**
 * The box a clicked tick opens. `whole` says the day fitted Excel's 255 characters — only a day that did not also
 * carries a hover note, because a tick with both opens two boxes at once (owner, 18 Dec 2026: "the excel note is doubled").
 */
export function younisVisitPrompt(visits: readonly YounisVisitDetail[]): { title: string; prompt: string; whole: boolean } | null {
  if (visits.length === 0) return null;
  const first = visits[0];
  const title =
    visits.length > 1
      ? `${dayMonthLabel(first.day)} · ${visits.length} visits`
      : `${dayMonthLabel(first.day)} · ${first.time ?? "no time recorded"}`;
  const blocks = younisVisitNote(visits);
  const text = visits.length > 1 ? blocks.map((block) => `${block.title}\n${block.body}`).join("\n\n") : blocks[0].body;
  return { prompt: fitPrompt(text), title: title.slice(0, YOUNIS_PROMPT_TITLE_MAX), whole: text.length <= YOUNIS_PROMPT_MAX };
}

function fitPrompt(text: string): string {
  if (text.length <= YOUNIS_PROMPT_MAX) return text;
  const budget = YOUNIS_PROMPT_MAX - PROMPT_REST.length;
  const room = text.slice(0, budget + 1);
  const cut = Math.max(room.lastIndexOf(" "), room.lastIndexOf("\n"));
  return `${text.slice(0, cut > 0 ? cut : budget).trimEnd()}${PROMPT_REST}`;
}

/** The KPIs board's own words (owner, 18 Dec 2026: "we call it frequency and we call it exact and above and below"). */
export type YounisResult = "not-visited" | "below" | "exact" | "above" | "no-target";

export type YounisDoctorRow = {
  customerId: string;
  name: string;
  speciality: string;
  grade: string;
  list: YounisList;
  brick: string;
  /** Visits on each day, `YYYY-MM-DD` → count; a day with none is absent. */
  byDay: Record<string, number>;
  /** The visit days in order, repeats included. */
  visitDays: string[];
  visits: number;
  covered: boolean;
  target: number | null;
  result: YounisResult;
  /** "Below — 2 of 3 so far", "Exact — 2 of 2", "Above — 3 of 2", "Not visited". */
  resultLabel: string;
  /** Days between consecutive visits — 0 for two on one day. Empty with fewer than two visits. */
  gaps: number[];
  shortestGap: number | null;
  /** Gaps shorter than `CLOSE_REPEAT_DAYS`. */
  closeRepeats: number;
  /** The days a visit came back inside `CLOSE_REPEAT_DAYS` of the one before — the grid marks them apart. */
  closeDays: string[];
  /** The one plain sentence about the shape of his month, or null when there is nothing to say. */
  note: string | null;
  /** Each visit day's kind — the stronger of two on one day. */
  dayKinds: Record<string, YounisVisitKind>;
  /** Each visit day's visits as recorded, for the tick's pop-up; empty where the details were not read. */
  dayVisits: Record<string, YounisVisitDetail[]>;
};

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function ordinal(day: number): string {
  const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return `${day}${suffix}`;
}

/**
 * His frequency against the visits his grade plans, in the KPIs board's words: Exact, Below, Above, Not visited,
 * Ungraded. A running month's Below says "so far" — the month is not over.
 */
export function younisResult(visits: number, target: number | null, inProgress: boolean): { result: YounisResult; label: string } {
  if (visits <= 0) return { label: "Not visited", result: "not-visited" };
  if (target === null) return { label: `Ungraded — ${visits} ${visits === 1 ? "visit" : "visits"}`, result: "no-target" };
  if (visits === target) return { label: `Exact — ${visits} of ${target}`, result: "exact" };
  if (visits < target) return { label: `Below — ${visits} of ${target}${inProgress ? " so far" : ""}`, result: "below" };
  return { label: `Above — ${visits} of ${target}`, result: "above" };
}

/**
 * The note: the closest repeat first ("Back after 3 days", "Twice on the 6th"), then the tracking sheet's own
 * "then not again" sentence, which only speaks when the rep STOPPED. `through` is today on a running month.
 */
export function younisNote(visitDays: readonly string[], through: string): string | null {
  const sorted = [...visitDays].sort();
  const parts: string[] = [];
  let shortest: { gap: number; day: string } | null = null;
  for (let index = 1; index < sorted.length; index += 1) {
    const gap = daysBetween(sorted[index - 1] as string, sorted[index] as string);
    if (shortest === null || gap < shortest.gap) shortest = { day: sorted[index] as string, gap };
  }
  if (shortest && shortest.gap < CLOSE_REPEAT_DAYS) {
    parts.push(shortest.gap === 0 ? `Twice on the ${ordinal(Number(shortest.day.slice(8, 10)))}` : `Back after ${shortest.gap} ${shortest.gap === 1 ? "day" : "days"}`);
  }
  const stopped = spacingNote([...new Set(sorted)], through);
  if (stopped) parts.push(stopped);
  return parts.length ? parts.join(" · ") : null;
}

export function shapeYounisRow(source: YounisDoctorSource, month: { inProgress: boolean; through: string }): YounisDoctorRow {
  const visitDays = [...source.visitDays].sort();
  const byDay: Record<string, number> = {};
  for (const day of visitDays) byDay[day] = (byDay[day] ?? 0) + 1;
  const gaps: number[] = [];
  for (let index = 1; index < visitDays.length; index += 1) gaps.push(daysBetween(visitDays[index - 1] as string, visitDays[index] as string));
  const closeDays = new Set<string>();
  gaps.forEach((gap, index) => {
    if (gap < CLOSE_REPEAT_DAYS) closeDays.add(visitDays[index + 1] as string);
  });
  const { label, result } = younisResult(visitDays.length, source.target, month.inProgress);
  const bricks = [...new Set(source.bricks.map((brick) => clean(brick)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
  const dayKinds: Record<string, YounisVisitKind> = {};
  const dayVisits: Record<string, YounisVisitDetail[]> = {};
  for (const visit of source.visitDetails ?? []) {
    if (!byDay[visit.day]) continue; // only a day this row counts
    dayKinds[visit.day] = strongerKind(dayKinds[visit.day], visit.kind);
    (dayVisits[visit.day] ??= []).push(visit);
  }
  return {
    brick: bricks.length ? bricks.join(" · ") : NO_BRICK_LABEL,
    byDay,
    closeDays: [...closeDays],
    dayKinds,
    dayVisits,
    closeRepeats: gaps.filter((gap) => gap < CLOSE_REPEAT_DAYS).length,
    covered: visitDays.length > 0,
    customerId: source.customerId,
    gaps,
    grade: clean(source.grade),
    list: source.list,
    name: clean(source.name) || "Unnamed doctor",
    note: younisNote(visitDays, month.through),
    result,
    resultLabel: label,
    shortestGap: gaps.length ? Math.min(...gaps) : null,
    speciality: clean(source.speciality),
    target: source.target,
    visitDays,
    visits: visitDays.length,
  };
}

/**
 * What a viewer reads of one territory: whose name it carries, and whether it is his OWN month. A manager reads the
 * people under him. The seat he works himself — an acting District Manager covering a rep's area — is his own month, so
 * he gets the rep's copy of it, without the notes (the owner's word, 24 Dec 2026). A Medical Rep (`ownOnly`)
 * is offered the seats he sits on and no other. Null when the territory is not the viewer's to open.
 */
export function younisSeatFor(
  people: readonly string[],
  viewer: { is: (hrId: string) => boolean; canOpen: (hrId: string) => boolean; ownOnly: boolean },
): { people: string[]; own: boolean } | null {
  const others = people.filter((hrId) => !viewer.is(hrId));
  if (!viewer.ownOnly && others.some(viewer.canOpen)) return { own: false, people: others };
  // Named with him alone, even while a handover has two people on the seat.
  const self = people.filter(viewer.is);
  return self.length > 0 ? { own: true, people: self } : null;
}

/**
 * A rep's own row: the same visits, planned number, frequency and days between — without the note and the "back inside a
 * week" marks, which judge how he spaced them and are a manager's (Phoenix CRM golden rule #1).
 */
export function younisRowForRep(row: YounisDoctorRow): YounisDoctorRow {
  return { ...row, closeDays: [], closeRepeats: 0, note: null };
}

/**
 * Was this doctor off the list by the end of the month on the sheet? `droppedOn` is the CAIRO day he was dropped. On a
 * running month that is every dropped doctor; a closed month keeps the ones dropped after it ended.
 */
export function droppedByMonthEnd(status: string | null, droppedOn: string | null, monthEnd: string): boolean {
  return status === "dropped" && droppedOn !== null && droppedOn <= monthEnd;
}

/** The doctors dropped by the month's end, one list at a time: how many, and the days of the visits made to them. */
export type YounisDropped = { doctors: number; visitDays: string[] };

/** "Dropped from the list, so not on this sheet: 35 PM doctors (6 visits)." — a number, never a name; null for none. */
export function younisDroppedLine(list: YounisList, dropped: YounisDropped): string | null {
  if (dropped.doctors === 0) return null;
  const noun = dropped.doctors === 1 ? YOUNIS_LIST_LABEL[list].replace(/s$/, "") : YOUNIS_LIST_LABEL[list];
  const visits = dropped.visitDays.length;
  const made = visits === 0 ? "" : ` (${visits} ${visits === 1 ? "visit" : "visits"})`;
  return `Dropped from the list, so not on this sheet: ${dropped.doctors} ${noun}${made}.`;
}

/**
 * The red 0 under the grid: a field day already lived with no visit on that list. Never on a rep's own sheet, and never
 * on a day whose only visits were to doctors dropped since — he worked that day.
 */
export function younisIdleDay(day: Pick<YounisDay, "ahead" | "iso" | "working">, visitsThatDay: number, dropped: YounisDropped, repView: boolean): boolean {
  return !repView && day.working && !day.ahead && visitsThatDay === 0 && !dropped.visitDays.includes(day.iso);
}

/** Brick by brick (no brick last), then by name — the order a manager walks a territory in. */
export function sortYounisRows(rows: readonly YounisDoctorRow[]): YounisDoctorRow[] {
  return [...rows].sort((left, right) => {
    const leftNone = left.brick === NO_BRICK_LABEL;
    const rightNone = right.brick === NO_BRICK_LABEL;
    if (leftNone !== rightNone) return leftNone ? 1 : -1;
    return left.brick.localeCompare(right.brick, "ar") || left.name.localeCompare(right.name, "ar");
  });
}

export type YounisSummary = {
  doctors: number;
  covered: number;
  coveragePct: number | null;
  visits: number;
  withTarget: number;
  exact: number;
  below: number;
  above: number;
  frequencyPct: number | null;
  /** Doctors with at least one repeat inside a week. */
  closeRepeatDoctors: number;
};

/** One list's figures — `summarizeCoverage`'s arithmetic, plus the close repeats. Never two lists in one. */
export function summarizeYounis(rows: readonly YounisDoctorRow[], list: YounisList): YounisSummary {
  const mine = rows.filter((row) => row.list === list);
  let covered = 0;
  let visits = 0;
  let withTarget = 0;
  let exact = 0;
  let below = 0;
  let above = 0;
  let closeRepeatDoctors = 0;
  for (const row of mine) {
    visits += row.visits;
    if (row.covered) covered += 1;
    if (row.closeRepeats > 0) closeRepeatDoctors += 1;
    if (row.target === null) continue;
    withTarget += 1;
    if (row.visits === row.target) exact += 1;
    else if (row.visits < row.target) below += 1;
    else above += 1;
  }
  return {
    closeRepeatDoctors,
    coveragePct: sharePercent(covered, mine.length),
    covered,
    doctors: mine.length,
    above,
    below,
    exact,
    frequencyPct: sharePercent(exact, withTarget),
    visits,
    withTarget,
  };
}

/** Visits on each day for one list — the grid's foot row. AM and PM are two rows, never one. */
export function visitsPerDay(rows: readonly YounisDoctorRow[], list: YounisList): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    if (row.list !== list) continue;
    for (const [day, count] of Object.entries(row.byDay)) out[day] = (out[day] ?? 0) + count;
  }
  return out;
}

/** "6 Dec · 15 Dec", a day visited twice written "6 Dec ×2". */
export function visitDaysText(row: Pick<YounisDoctorRow, "byDay">): string {
  return Object.keys(row.byDay)
    .sort()
    .map((day) => (row.byDay[day] && (row.byDay[day] as number) > 1 ? `${dayMonthLabel(day)} ×${row.byDay[day]}` : dayMonthLabel(day)))
    .join(" · ");
}

/** "9 · 11 days", "Same day", or "" with fewer than two visits. */
export function gapsText(gaps: readonly number[]): string {
  if (gaps.length === 0) return "";
  if (gaps.length === 1 && gaps[0] === 0) return "Same day";
  return `${gaps.join(" · ")} ${gaps.length === 1 && gaps[0] === 1 ? "day" : "days"}`;
}

export function percentText(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

export function younisFileName(repNames: string, territory: string, month: string): string {
  const safe = (value: string) => value.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${["Younis", safe(repNames), safe(territory), month].filter(Boolean).join(" - ")}.xlsx`;
}

export function younisSearch(query: YounisQuery): string {
  return new URLSearchParams({ month: query.month, seat: query.seatId }).toString();
}

// ── The key cards (owner, 18 Dec 2026: "the coverage of the AM and the PM, and the frequency percentage, and the
//    call rate in key cards aside each other") ────────────────────────────────────────────────────────────────

export type YounisCallRateSide = {
  /** Counted visits a working day. Null when the board scores none (no working day yet, or not asked). */
  perDay: number | null;
  target: number;
  /** perDay against the target, 0–100+. */
  attainmentPct: number | null;
  /** Contracted for afternoons only — no morning visit was ever asked of him (AM only). */
  notAsked: boolean;
};

/** The rep's call rate, AM and PM apart — the KPIs board's own row for him (`server.ts`). */
export type YounisCallRate =
  | {
      readable: true;
      /** Whose row it is — named only when the seat holds more than one person. */
      repName: string;
      /** The last day the rate scores: yesterday on a running month, because today is not over. */
      through: string;
      workingDays: number;
      /** Hired inside the month and under a third of it worked — the board judges her by nothing yet. */
      justStarted: boolean;
      am: YounisCallRateSide;
      pm: YounisCallRateSide;
    }
  | { readable: false; reason: string };

export type YounisCardTone = "good" | "warn" | "bad" | "plain" | "muted";

export type YounisKeyCard = {
  key: string;
  measure: "Coverage" | "Frequency" | "Call rate";
  list: YounisList;
  /** "PM coverage". */
  label: string;
  /** "80%", "7.2 a day", "Not asked". */
  value: string;
  /** "72 of 90 doctors covered". */
  caption: string;
  tone: YounisCardTone;
  /** How full the card's bar is, 0–100 — the coverage, the frequency, or the call rate against its target; null draws none. */
  meter: number | null;
};

const LIST_NOUN: Record<YounisList, string> = { AM: "accounts", PM: "doctors" };

/** A bar's fill: the share, held inside 0–100 (a call rate past its target fills the bar, never more). */
function meterOf(pct: number | null): number | null {
  return pct === null ? null : Math.max(0, Math.min(100, pct));
}

/** "7.2 a day" — one decimal, the KPIs board's own precision. */
export function callRateText(perDay: number): string {
  return `${(Math.round(perDay * 10) / 10).toFixed(1)} a day`;
}

/**
 * Six cards, three measures side by side, each with PM and AM APART (the AM · PM golden rule: never one figure for
 * both). Coverage and frequency are this sheet's own arithmetic, so a manager can count them off the rows below;
 * the call rate is the KPIs board's. Only the call rate carries a signal, because only it has an owner-set target
 * (2 AM, 10 PM a day); a running month's shortfall is amber, a closed month's red.
 */
export function younisKeyCards(summaries: Record<YounisList, YounisSummary>, callRate: YounisCallRate, inProgress: boolean): YounisKeyCard[] {
  const coverage = YOUNIS_LISTS.map((list): YounisKeyCard => {
    const summary = summaries[list];
    const base = { key: `coverage-${list}`, label: `${list} coverage`, list, measure: "Coverage" as const };
    if (summary.doctors === 0) return { ...base, caption: `No ${list} ${LIST_NOUN[list]} on the list`, meter: null, tone: "muted", value: "—" };
    return { ...base, caption: `${summary.covered} of ${summary.doctors} ${LIST_NOUN[list]} covered`, meter: meterOf(summary.coveragePct), tone: "plain", value: percentText(summary.coveragePct) };
  });
  const frequency = YOUNIS_LISTS.map((list): YounisKeyCard => {
    const summary = summaries[list];
    const base = { key: `frequency-${list}`, label: `${list} frequency`, list, measure: "Frequency" as const };
    if (summary.withTarget === 0) return { ...base, caption: "Ungraded — no planned visits", meter: null, tone: "muted", value: "—" };
    return {
      ...base,
      caption: `${summary.exact} of ${summary.withTarget} exact${inProgress ? " so far" : ""}`,
      meter: meterOf(summary.frequencyPct),
      tone: "plain",
      value: percentText(summary.frequencyPct),
    };
  });
  const rate = YOUNIS_LISTS.map((list): YounisKeyCard => {
    const base = { key: `call-rate-${list}`, label: `${list} call rate`, list, measure: "Call rate" as const };
    if (!callRate.readable) return { ...base, caption: callRate.reason, meter: null, tone: "muted", value: "Not read" };
    const side = list === "AM" ? callRate.am : callRate.pm;
    if (side.notAsked) return { ...base, caption: "Afternoons only — no morning visit asked", meter: null, tone: "muted", value: "Not asked" };
    if (side.perDay === null) return { ...base, caption: "No working day scored yet", meter: null, tone: "muted", value: "—" };
    const against = side.attainmentPct === null ? `target ${side.target} a day` : `${side.attainmentPct}% of ${side.target} a day`;
    if (callRate.justStarted) return { ...base, caption: `${against} · just started, not scored yet`, meter: meterOf(side.attainmentPct), tone: "muted", value: callRateText(side.perDay) };
    const tone: YounisCardTone = side.attainmentPct === null ? "plain" : side.attainmentPct >= 100 ? "good" : inProgress ? "warn" : "bad";
    return { ...base, caption: against, meter: meterOf(side.attainmentPct), tone, value: callRateText(side.perDay) };
  });
  return [...coverage, ...frequency, ...rate];
}

/** "Call rate to 17 Dec · 12 working days" — where the board's rate stands, said once beside the cards. */
export function younisCallRateNote(callRate: YounisCallRate): string {
  if (!callRate.readable) return "Call rate not read";
  return `Call rate to ${dayMonthLabel(callRate.through)} · ${callRate.workingDays} working ${callRate.workingDays === 1 ? "day" : "days"}`;
}

// ── Where the eye goes (owner, 18 Dec 2026: "use colors in the text and in the names of the doctors … colors and
// highlights to facilitate insights and to get my eye go down on what it should go on") ─────────────────────────
// ONE signal per doctor, shared by the sheet and the page so the two never colour a doctor differently. Restraint
// is the point: a running month's "so far" stays plain ink, because on the 10th nearly every doctor is short and a
// page where everything is amber points nowhere. What earns colour is what a manager acts on: a doctor nobody has
// seen (red), one visited past his grade (amber), one bunched back inside a week (amber, on the day itself), one
// short once the month has closed (amber), and one exactly on his grade (green).

export type YounisRowSignal = {
  /** The doctor's name, the visits figure and the "Frequency" text wear this ink. */
  tone: YounisCardTone;
  /** A highlight bar at the row's edge, and a tinted "Frequency" — only for the rows worth stopping at. */
  marked: boolean;
};

export function younisRowSignal(row: Pick<YounisDoctorRow, "result">, inProgress: boolean): YounisRowSignal {
  if (row.result === "not-visited") return { marked: true, tone: "bad" };
  if (row.result === "above") return { marked: true, tone: "warn" };
  if (row.result === "exact") return { marked: true, tone: "good" };
  if (row.result === "below") return inProgress ? { marked: false, tone: "plain" } : { marked: true, tone: "warn" };
  return { marked: false, tone: "plain" };
}

/** `first` is the first doctor of the count, in the sheet's order — the page links each count to him. */
export type YounisLookItem = { key: string; count: number; text: string; tone: YounisCardTone; first: string | null };

/**
 * "Where to look", one list at a time: the counts behind the colours, worst first, each in its own ink. Only the
 * ones that are not zero — a line of zeros is a line nobody reads.
 */
export function younisWhereToLook(rows: readonly YounisDoctorRow[], list: YounisList, inProgress: boolean): YounisLookItem[] {
  const mine = rows.filter((row) => row.list === list);
  const item = (key: string, text: string, tone: YounisCardTone, test: (row: YounisDoctorRow) => boolean): YounisLookItem => {
    const matched = mine.filter(test);
    return { count: matched.length, first: matched[0]?.customerId ?? null, key, text, tone };
  };
  const items: YounisLookItem[] = [
    item("missed", "not visited", "bad", (row) => row.result === "not-visited"),
    item("close", `visited again inside ${CLOSE_REPEAT_DAYS} days`, "warn", (row) => row.closeRepeats > 0),
    item("above", "above", "warn", (row) => row.result === "above"),
    item("below", "below", "warn", (row) => !inProgress && row.result === "below"),
    item("exact", "exact", "good", (row) => row.result === "exact"),
  ];
  return items.filter((item) => item.count > 0);
}

/** The month's figures for one list in one sentence — the same line under the sheet's table and under the screen's. */
export function younisSummaryLine(list: YounisList, summary: YounisSummary, repView = false): string {
  if (summary.doctors === 0) return `${YOUNIS_LIST_LABEL[list]} — none on the list this month`;
  return [
    `${YOUNIS_LIST_LABEL[list]} — ${summary.doctors} on the list`,
    `covered ${summary.covered} (${percentText(summary.coveragePct)})`,
    `${summary.visits} visits`,
    summary.withTarget > 0
      ? `frequency: exact ${summary.exact} of ${summary.withTarget} (${percentText(summary.frequencyPct)}), ${summary.below} below, ${summary.above} above`
      : "all ungraded",
    ...(repView ? [] : [`${summary.closeRepeatDoctors} with a repeat inside ${CLOSE_REPEAT_DAYS} days`]),
  ].join(" · ");
}

/** The key under the table — word for word the same under the Excel sheet and under the screen. */
export function younisKeyText(repView = false): string {
  const amber = repView ? "" : `; amber is a visit back inside ${CLOSE_REPEAT_DAYS} days`;
  return `A tick is a counted visit; a number is two or more on one day. Indigo is a double visit, teal a chain visit${amber}. Click a tick (or rest the mouse on it) for its time, who went, the products and ${repView ? "your" : "the rep's"} comment. Grey days are Thursday, Friday and national holidays. Pharmacies and dropped doctors are not on this sheet.`;
}

// ── The team tabs and the team file (owner, 18 Dec 2026: "make every DM in system UI have tabs for his team to
//    transfer between them easily … in the export to Excel every tab is made, and the tab in the Excel is named with
//    the name of the rep … he can select all team, single select, or multiple select"; then "national sales managers
//    and regional managers and marketing … will have region tabs. Based on the region they will choose, they will
//    have then the areas … the hierarchy tabs"; and "make a line filter based on the chosen line. Cascadingly, you will
//    show the regions of the line chosen") ────────────────────────────────────────────────────────────────

/** What a tab needs of a territory — `YounisTerritory` from the server, kept structural so this file stays pure. */
export type YounisTabTerritory = {
  seatId: string;
  repNames: string;
  territory: string;
  lineName: string | null;
  areaName: string | null;
  regionName: string | null;
};

export type YounisTab = { key: string; label: string; count: number; selected: boolean };

export type YounisTeamTabs = {
  /** Shown only when the viewer's territories span more than one line — and never for a District Manager. */
  lines: YounisTab[];
  /** Shown only when the chosen line's territories span more than one region. */
  regions: YounisTab[];
  /** Shown only when the chosen region holds more than one area — and never for a District Manager, whose tabs are his team. */
  areas: YounisTab[];
  /** The reps under the chosen region and area: one tab each, the sheet on screen selected. */
  reps: YounisTab[];
  /** Every rep of the chosen line and region — the team the Excel picker offers. */
  team: Array<YounisTabTerritory & { area: string }>;
  line: string;
  region: string;
  area: string;
};

export const NO_REGION_LABEL = "No region";
export const NO_AREA_LABEL = "No area";
export const NO_LINE_LABEL = "No line";
const lineOf = (entry: YounisTabTerritory) => entry.lineName ?? NO_LINE_LABEL;
const regionOf = (entry: YounisTabTerritory) => entry.regionName ?? NO_REGION_LABEL;
const areaOf = (entry: YounisTabTerritory) => entry.areaName ?? NO_AREA_LABEL;

/** A rep's tab: the name, and the line when the reps beside him are on more than one line. */
export function younisRepTabLabel(entry: YounisTabTerritory, mixedLines: boolean): string {
  return mixedLines && entry.lineName ? `${entry.repNames} · ${entry.lineName}` : entry.repNames;
}

/**
 * THE HIERARCHY TABS. A District Manager's tabs are his team, one per rep. A wider viewer (the National Sales and
 * Regional Managers, Marketing, Training, the SFE Manager, the CEO, the Super Admin) picks a line, then one of that
 * line's regions, then an area, then the rep. A level with one choice is not drawn. The tabs are only the viewer's own territories: the server
 * built that list from his scope, and looks the chosen territory up in it again.
 */
export function younisTeamTabs(
  territories: readonly YounisTabTerritory[],
  chosen: { line?: string | null; region?: string | null; area?: string | null; seat?: string | null },
  options: { flatTeam: boolean },
): YounisTeamTabs {
  const bySeat = territories.find((entry) => entry.seatId === chosen.seat) ?? null;
  const lineNames = [...new Set(territories.map(lineOf))].sort((left, right) => left.localeCompare(right));
  const showLines = !options.flatTeam && lineNames.length > 1;
  const line = !showLines ? "" : bySeat ? lineOf(bySeat) : lineNames.includes(chosen.line ?? "") ? (chosen.line as string) : (lineNames[0] ?? "");
  const inLine = showLines ? territories.filter((entry) => lineOf(entry) === line) : territories;
  const regionNames = [...new Set(inLine.map(regionOf))].sort((left, right) => left.localeCompare(right));
  const region = bySeat ? regionOf(bySeat) : regionNames.includes(chosen.region ?? "") ? (chosen.region as string) : (regionNames[0] ?? "");
  const inRegion = inLine.filter((entry) => regionOf(entry) === region);
  const areaNames = [...new Set(inRegion.map(areaOf))].sort((left, right) => left.localeCompare(right));
  const showAreas = !options.flatTeam && areaNames.length > 1;
  const area = !showAreas ? "" : bySeat ? areaOf(bySeat) : areaNames.includes(chosen.area ?? "") ? (chosen.area as string) : (areaNames[0] ?? "");
  const shown = showAreas ? inRegion.filter((entry) => areaOf(entry) === area) : inRegion;
  const mixedLines = new Set(shown.map((entry) => entry.lineName ?? "")).size > 1;
  const byArea = (left: YounisTabTerritory, right: YounisTabTerritory) =>
    areaOf(left).localeCompare(areaOf(right)) || left.repNames.localeCompare(right.repNames) || left.territory.localeCompare(right.territory);
  return {
    area,
    areas: showAreas
      ? areaNames.map((name) => ({ count: inRegion.filter((entry) => areaOf(entry) === name).length, key: name, label: name, selected: name === area }))
      : [],
    line,
    lines: showLines
      ? lineNames.map((name) => ({ count: territories.filter((entry) => lineOf(entry) === name).length, key: name, label: name, selected: name === line }))
      : [],
    region,
    regions:
      regionNames.length > 1
        ? regionNames.map((name) => ({ count: inLine.filter((entry) => regionOf(entry) === name).length, key: name, label: name, selected: name === region }))
        : [],
    reps: [...shown].sort(byArea).map((entry) => ({ count: 1, key: entry.seatId, label: younisRepTabLabel(entry, mixedLines), selected: entry.seatId === chosen.seat })),
    team: [...inRegion].sort(byArea).map((entry) => ({ ...entry, area: areaOf(entry) })),
  };
}

/** The most sheets one file holds — a region is at most fourteen reps today; a wider ask is refused, never cut. */
export const YOUNIS_TEAM_MAX = 40;

export type YounisTeamQueryResult = { ok: true; seatIds: string[]; month: string } | { ok: false; reason: string };

/** The Excel picker's ask: one or more territories (comma-separated, each checked like a single one) and a month. */
export function resolveYounisTeamQuery(raw: { seats?: string | null; month?: string | null }, cairoToday: string): YounisTeamQueryResult {
  const seatIds = [...new Set(clean(raw.seats).split(",").map((part) => part.trim()).filter(Boolean))];
  if (seatIds.length === 0) return { ok: false, reason: "Choose at least one rep." };
  if (seatIds.length > YOUNIS_TEAM_MAX) return { ok: false, reason: `Choose ${YOUNIS_TEAM_MAX} reps or fewer for one file.` };
  let month = "";
  for (const seatId of seatIds) {
    const parsed = resolveYounisQuery({ month: raw.month, seat: seatId }, cairoToday);
    if (!parsed.ok) return parsed;
    month = parsed.query.month;
  }
  return { month, ok: true, seatIds };
}

/** Excel's own limits on a tab's name: 31 characters, none of \ / ? * [ ] :, and no two alike (case aside). */
const SHEET_NAME_MAX = 31;
function sheetSafe(value: string): string {
  return value.replace(/[\\/?*[\]:]+/g, " ").replace(/\s+/g, " ").trim().replace(/^'+|'+$/g, "");
}

/**
 * Each rep's tab in the team file is named with the rep's name. Two reps of one name get their area after it, and a
 * name still taken (or too long) is cut at 31 characters and numbered — never two tabs alike, which Excel refuses.
 */
export function younisSheetNames(entries: ReadonlyArray<{ repNames: string; areaName: string | null }>): string[] {
  const base = entries.map((entry) => sheetSafe(entry.repNames) || "Rep");
  const counts = new Map<string, number>();
  for (const name of base) counts.set(name.toLowerCase(), (counts.get(name.toLowerCase()) ?? 0) + 1);
  const taken = new Set<string>();
  return entries.map((entry, index) => {
    const name = base[index] as string;
    const wanted = (counts.get(name.toLowerCase()) ?? 0) > 1 && entry.areaName ? `${name} (${sheetSafe(entry.areaName)})` : name;
    let candidate = wanted.slice(0, SHEET_NAME_MAX).trim();
    for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) {
      const suffix = ` ${n}`;
      candidate = `${wanted.slice(0, SHEET_NAME_MAX - suffix.length).trim()}${suffix}`;
    }
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}

/** "Younis - Upper Egypt 2 - 3 reps - 2026-12.xlsx" — the team file's name; one rep keeps his own file's name. */
export function younisTeamFileName(group: string, reps: number, month: string): string {
  const safe = (value: string) => value.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  return `${["Younis", safe(group) || "Team", `${reps} reps`, month].join(" - ")}.xlsx`;
}
