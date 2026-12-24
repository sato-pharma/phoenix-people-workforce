/**
 * Visits Report — the pure half (owner, 6 Dec 2026: "New simple module").
 *
 * WHY IT EXISTS. In a meeting with the National Sales Manager the owner wanted one rep's visits in one
 * brick from October to today, and could not find a screen that simply exported them: Field Activity
 * is a day-by-day route document (PDF only) and the Rep visits export is the Super Admin's heavy
 * workbook with salary and deductions in it. This module is the plain list: one person, a range, an
 * optional brick and list, a table on screen and the same rows as Excel.
 *
 * WHAT IT PRINTS IS THE WORK, NEVER AN INTEGRITY SIGNAL. Customer, place, who went, products, the
 * comment, the objection and the next step — the rep's own work, which every manager above him reads
 * whole and he reads himself (owner, 24 Dec 2026). No distance, flag, accuracy, dwell or capture timing: those keep their tiers in
 * `src/lib/crm/phoenix-visit-detail.ts` and this report has no reason to touch them.
 *
 * EVERY VISIT IS LISTED, AND ONLY A VISIT THAT COUNTS IS IN A FIGURE. The figures ask `visitCountsAsVisit`, the rule the
 * team calendar and the day pages count by; an off-plan visit still waiting, a rejected one and old-system history stay
 * on the list with their standing said, and one line under the figures says how many they are.
 *
 * AM · PM · PHARMACIES ARE THREE COUNTS APART (golden rule, `.claude/rules/crm.md`). The summary never
 * adds them into one figure, per brick or overall.
 *
 * Pure: no database, so the rules here are testable alone. The reads are in `server.ts`.
 */

import type { ExportColumn, ExportRow } from "@/lib/export/table-workbook";
import { polishAddress, polishAddressText } from "@/lib/crm/address-polish";
import { addDaysIso } from "@/lib/crm/dates";
import { cairoWallClock } from "@/lib/format/cairo-zone";
import { monthEndOf, monthStartOf, VISIT_DAY_CUTOFF_HOURS } from "@/lib/phoenix-crm/calendar";
import { FAR_VISIT_REJECTED_LABEL } from "@/lib/phoenix-crm/far-visit-safeguards";
import { isNoonStandIn } from "@/lib/phoenix-crm/missed-records";
import { ARCHIVE_HISTORY_LABEL, kpiHoldBackOf, visitCountsAsVisit, type visitCountsInKpi } from "@/lib/phoenix-crm/unplanned-rules";
import { phoenixVisitKindLabel } from "@/lib/phoenix-crm/visit-kind-labels";
import { isVisitNextStep, isVisitObjection, visitNextStepLabel, visitObjectionLabel } from "@/lib/phoenix-crm/visit-outcome";

/** About six months — "October to today" and more, still one quick read for one person. */
export const VISITS_REPORT_MAX_DAYS = 186;

export const VISITS_REPORT_LISTS = ["AM", "PM", "Pharmacy"] as const;
export type VisitsReportList = (typeof VISITS_REPORT_LISTS)[number];

/** The brick filter's value for a visit whose place carries no brick — never an empty string. */
export const NO_BRICK_KEY = "__none__";
export const NO_BRICK_LABEL = "No brick recorded";

export type VisitsReportQuery = {
  personHrId: string;
  fromIso: string;
  toIso: string;
  /** A brick name, `NO_BRICK_KEY`, or null for every brick. */
  brick: string | null;
  list: VisitsReportList | null;
};

export type VisitsReportQueryResult = { ok: true; query: VisitsReportQuery; days: number } | { ok: false; reason: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function clean(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Validate what the filter bar sent. A bad date or a range past the cap is refused with its reason. */
export function resolveVisitsReportQuery(raw: {
  person?: string | null;
  from?: string | null;
  to?: string | null;
  brick?: string | null;
  list?: string | null;
}): VisitsReportQueryResult {
  const personHrId = clean(raw.person);
  if (!personHrId) return { ok: false, reason: "Choose a person." };
  const fromIso = clean(raw.from);
  const toIso = clean(raw.to);
  if (!ISO_DATE.test(fromIso) || !ISO_DATE.test(toIso)) return { ok: false, reason: "Both dates are required." };
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return { ok: false, reason: "That is not a real date." };
  if (to < from) return { ok: false, reason: "The end date is before the start date." };
  const days = Math.round((to - from) / 86_400_000) + 1;
  if (days > VISITS_REPORT_MAX_DAYS) {
    return { ok: false, reason: `A report covers at most ${VISITS_REPORT_MAX_DAYS} days; this one covers ${days}.` };
  }
  const brick = clean(raw.brick) || null;
  const listRaw = clean(raw.list);
  const list = (VISITS_REPORT_LISTS as readonly string[]).includes(listRaw) ? (listRaw as VisitsReportList) : null;
  return { days, ok: true, query: { brick, fromIso, list, personHrId, toIso } };
}

export type VisitsReportPreset = { key: string; label: string; fromIso: string; toIso: string };

/** The date ranges people ask for, one tap each. Every one ends on or before today and fits the cap. */
export function visitsReportPresets(todayIso: string): VisitsReportPreset[] {
  const month = monthStartOf(todayIso);
  const lastMonthEnd = addDaysIso(month, -1);
  const lastMonth = monthStartOf(lastMonthEnd);
  return [
    { fromIso: todayIso, key: "today", label: "Today", toIso: todayIso },
    { fromIso: addDaysIso(todayIso, -6), key: "last-7", label: "Last 7 days", toIso: todayIso },
    { fromIso: month, key: "month", label: "This month", toIso: todayIso },
    { fromIso: lastMonth, key: "last-month", label: "Last month", toIso: monthEndOf(lastMonth) },
    { fromIso: monthStartOf(addDaysIso(lastMonth, -1)), key: "three-months", label: "Last 3 months", toIso: todayIso },
  ];
}

/** What the count rule needs to know of a visit, the customer's validation aside: a visit waiting on that is still a visit. */
export type VisitCountFacts = Omit<Parameters<typeof visitCountsInKpi>[0], "customerValidated">;

/** Why a visit is in no figure. */
export type VisitStanding = "waiting" | "rejected" | "history";

export const VISIT_STANDING_LABELS: Record<VisitStanding, string> = {
  history: ARCHIVE_HISTORY_LABEL,
  rejected: FAR_VISIT_REJECTED_LABEL,
  waiting: "Waiting for approval",
};

/** Null for a visit that counts. A copied visit the old system never placed counts in nothing, and waits for nobody. */
export function visitStanding(facts: VisitCountFacts): VisitStanding | null {
  const input = { ...facts, customerValidated: true };
  if (visitCountsAsVisit(input)) return null;
  const heldBy = kpiHoldBackOf(input);
  if (heldBy === "validation") return "history";
  return heldBy === "refused" ? "rejected" : "waiting";
}

/** One visit as the database gave it, already joined to its customer, place and people. */
export type VisitsReportSource = {
  id: string;
  customerId: string | null;
  visitDate: string;
  capturedAt: string | null;
  listType: string | null;
  kind: string | null;
  customerName: string | null;
  speciality: string | null;
  grade: string | null;
  pharmacyName: string | null;
  brickName: string | null;
  areaName: string | null;
  address: string | null;
  /** The rep the visit belongs to, by name. */
  repName: string | null;
  /** Everyone else on the visit, by name, the person the report is about left out. */
  companions: string[];
  products: string[] | null;
  comment: string | null;
  detailComment: string | null;
  objection: string | null;
  objectionNote: string | null;
  nextStep: string | null;
  nextStepOn: string | null;
  copiedFromOldCrm: boolean;
  count: VisitCountFacts;
};

export type VisitsReportRow = {
  id: string;
  date: string;
  weekday: string;
  time: string;
  list: VisitsReportList | null;
  listLabel: string;
  /** Tells two customers of one name apart when customers are counted; never printed. */
  customerKey: string;
  customer: string;
  speciality: string;
  grade: string;
  brickKey: string;
  brick: string;
  /** The address as a person reads it, with its area — the sheet's one cell. */
  place: string;
  /** The same address in its parts, for the screen: an Arabic part and an English one each keep their own direction. */
  addressParts: string[];
  area: string;
  visit: string;
  /** The visit's kind as stored, for the mark beside it; null when the visit names none. */
  kind: string | null;
  /** Null when the visit counts; else why it is listed and in no figure. */
  standing: VisitStanding | null;
  withWhom: string;
  products: string;
  comment: string;
  objection: string;
  nextStep: string;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "17 Oct 2026" — built from the digits, so the server and the browser print the same bytes. */
export function shortDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  const monthName = MONTHS[Number(month) - 1];
  return year && monthName && day ? `${Number(day)} ${monthName} ${year}` : iso;
}

function weekdayOf(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return WEEKDAYS[day] ?? "";
}

/**
 * Cairo wall clock "14:21" for a stored instant, from the shipped offset table (cairo-zone.ts) — never
 * the engine's own idea of Africa/Cairo, and the same digits on the server and in a browser.
 */
export function cairoClock(instant: string | null): string {
  if (!instant) return "";
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  const wall = cairoWallClock(date);
  return `${String(wall.getUTCHours()).padStart(2, "0")}:${String(wall.getUTCMinutes()).padStart(2, "0")}`;
}

function listOf(value: string | null): VisitsReportList | null {
  return value && (VISITS_REPORT_LISTS as readonly string[]).includes(value) ? (value as VisitsReportList) : null;
}

function joinParts(parts: Array<string | null | undefined>, separator = " — "): string {
  return parts.map((part) => clean(part)).filter(Boolean).join(separator);
}

/** The rep's own answer when the doctor raised nothing: it stands alone, never as "Objection: No objection". */
export const NO_OBJECTION_LABEL = visitObjectionLabel("none");

function objectionText(objection: string | null, note: string | null): string {
  const key = clean(objection);
  // "none" is the rep tapping "No objection" — an answer, printed as the app words it.
  const label = key ? (isVisitObjection(key) ? visitObjectionLabel(key) : key) : "";
  return joinParts([label, note]);
}

function nextStepText(nextStep: string | null, on: string | null): string {
  const key = clean(nextStep);
  if (!key) return "";
  const label = isVisitNextStep(key) ? visitNextStepLabel(key) : key;
  const day = clean(on);
  return day && ISO_DATE.test(day) ? `${label} (${shortDate(day)})` : label;
}

export function shapeVisitsReportRow(source: VisitsReportSource): VisitsReportRow {
  const list = listOf(source.listType);
  const brick = clean(source.brickName);
  const kind = phoenixVisitKindLabel(source.kind) ?? (source.copiedFromOldCrm ? "Old CRM visit" : "Visit");
  return {
    addressParts: polishAddress(source.address),
    area: clean(source.areaName),
    brick: brick || NO_BRICK_LABEL,
    brickKey: brick || NO_BRICK_KEY,
    comment: joinParts([source.comment, source.detailComment]),
    customer: clean(source.customerName) || clean(source.pharmacyName) || "Customer not recorded",
    customerKey: clean(source.customerId) || clean(source.customerName) || clean(source.pharmacyName) || source.id,
    date: source.visitDate,
    grade: clean(source.grade),
    id: source.id,
    kind: clean(source.kind) || null,
    list,
    listLabel: list ?? clean(source.listType),
    nextStep: nextStepText(source.nextStep, source.nextStepOn),
    objection: objectionText(source.objection, source.objectionNote),
    // Google's own string opens with a code ("P747+RHG") and ends in a postal code and "Egypt": none of it is a place.
    place: joinParts([polishAddressText(source.address), source.areaName], " · "),
    products: (source.products ?? []).filter((entry) => typeof entry === "string" && entry.trim()).join(", "),
    speciality: clean(source.speciality),
    standing: visitStanding(source.count),
    // No time where nobody read a clock: a visit copied from the old CRM carries that day's midnight, and one the
    // Super Admin entered without a time carries noon.
    time: source.copiedFromOldCrm || isNoonStandIn(source.capturedAt) ? "" : cairoClock(source.capturedAt),
    visit: joinParts([kind, source.count.isUnplanned ? "off plan" : null], " · "),
    weekday: weekdayOf(source.visitDate),
    withWhom: joinParts([source.repName, ...source.companions], ", "),
  };
}

/**
 * Where a row sits inside its visit day. The day turns over at 02:00 Cairo (calendar.ts), so a clock
 * before that is the END of the day, after 23:59; a row with no time comes last, AM before PM
 * before Pharmacy.
 */
function orderInDay({ list, time }: Pick<VisitsReportRow, "list" | "time">): string {
  if (!time) return `2${list ? VISITS_REPORT_LISTS.indexOf(list) : VISITS_REPORT_LISTS.length}`;
  return Number(time.slice(0, 2)) < VISIT_DAY_CUTOFF_HOURS ? `1${time}` : `0${time}`;
}

/** Newest first would hide the start of the period; a report reads in the order the days happened. */
export function sortVisitsReportRows(rows: VisitsReportRow[]): VisitsReportRow[] {
  return [...rows].sort((left, right) =>
    left.date === right.date ? orderInDay(left).localeCompare(orderInDay(right)) : left.date.localeCompare(right.date),
  );
}

export function filterVisitsReportRows(rows: readonly VisitsReportRow[], query: Pick<VisitsReportQuery, "brick" | "list">): VisitsReportRow[] {
  return rows.filter((row) => (!query.brick || row.brickKey === query.brick) && (!query.list || row.list === query.list));
}

export type ListCounts = { AM: number; PM: number; Pharmacy: number };

export type BrickOption = { key: string; label: string; counts: ListCounts };

function emptyCounts(): ListCounts {
  return { AM: 0, PM: 0, Pharmacy: 0 };
}

/** AM · PM · Pharmacy, counted apart. A row with no list is in none of the three, and neither is a visit that does not count. */
export function countByList(rows: readonly VisitsReportRow[]): ListCounts {
  const counts = emptyCounts();
  for (const row of rows) if (row.list && !row.standing) counts[row.list] += 1;
  return counts;
}

export type ListFigure = {
  visits: number;
  customers: number;
  /** Rows of this list on the page, the ones that do not count included: what a press on the list would show. */
  listed: number;
};

/** Each list's visits and the different customers behind them, apart. A customer seen twice is one customer. */
export function listFigures(rows: readonly VisitsReportRow[]): Record<VisitsReportList, ListFigure> {
  const customers: Record<VisitsReportList, Set<string>> = { AM: new Set(), PM: new Set(), Pharmacy: new Set() };
  const counts = countByList(rows);
  for (const row of rows) if (row.list && !row.standing) customers[row.list].add(row.customerKey);
  const figure = (list: VisitsReportList): ListFigure => ({
    customers: customers[list].size,
    listed: rows.filter((row) => row.list === list).length,
    visits: counts[list],
  });
  return { AM: figure("AM"), PM: figure("PM"), Pharmacy: figure("Pharmacy") };
}

/** "Also listed, not counted: 3 waiting for approval · 2 rejected" — or null when every visit counts. */
export function uncountedSentence(rows: readonly VisitsReportRow[]): string | null {
  const words: Array<[VisitStanding, string]> = [["waiting", "waiting for approval"], ["rejected", "rejected"], ["history", "old-system history"]];
  const parts = words.flatMap(([standing, text]) => {
    const count = rows.filter((row) => row.standing === standing).length;
    return count > 0 ? [`${count} ${text}`] : [];
  });
  return parts.length > 0 ? `Also listed, not counted: ${parts.join(" · ")}` : null;
}

export type VisitsReportDay = { date: string; weekday: string; counts: ListCounts; rows: VisitsReportRow[] };

/** The rows under their days, in the order they came: a day is said once, with its own three figures. */
export function groupVisitsReportDays(rows: readonly VisitsReportRow[]): VisitsReportDay[] {
  const days: VisitsReportDay[] = [];
  for (const row of rows) {
    const open = days.at(-1);
    if (open?.date === row.date) open.rows.push(row);
    else days.push({ counts: emptyCounts(), date: row.date, rows: [row], weekday: row.weekday });
  }
  for (const day of days) day.counts = countByList(day.rows);
  return days;
}

/** "AM 2 · PM 9": a day's figures without its zeros. */
export function dayCountsSentence(counts: ListCounts): string {
  return VISITS_REPORT_LISTS.filter((list) => counts[list] > 0)
    .map((list) => `${list} ${counts[list]}`)
    .join(" · ");
}

/**
 * The chosen brick's name. A brick with no visit in these dates is still the filter in force, so it is named as
 * chosen: "Every brick" above an empty list would be untrue.
 */
export function chosenBrickLabel(brick: string | null, options: readonly BrickOption[]): string | null {
  if (!brick) return null;
  return options.find((option) => option.key === brick)?.label ?? (brick === NO_BRICK_KEY ? NO_BRICK_LABEL : brick);
}

/** Every brick the person visited in the range, busiest first — the brick filter's own options. */
export function brickOptions(rows: readonly VisitsReportRow[]): BrickOption[] {
  const byKey = new Map<string, BrickOption>();
  for (const row of rows) {
    const option = byKey.get(row.brickKey) ?? { counts: emptyCounts(), key: row.brickKey, label: row.brick };
    if (row.list && !row.standing) option.counts[row.list] += 1;
    byKey.set(row.brickKey, option);
  }
  const visits = (option: BrickOption) => option.counts.AM + option.counts.PM + option.counts.Pharmacy;
  return [...byKey.values()].sort((left, right) => {
    if (left.key === NO_BRICK_KEY) return 1;
    if (right.key === NO_BRICK_KEY) return -1;
    return visits(right) - visits(left) || left.label.localeCompare(right.label);
  });
}

export const VISITS_REPORT_COLUMNS: ExportColumn[] = [
  { key: "date", label: "Date", width: 13 },
  { key: "weekday", label: "Day", width: 11 },
  { key: "time", label: "Time (Cairo)", width: 11 },
  { key: "list", label: "List", width: 10 },
  { key: "customer", label: "Customer", width: 30 },
  { key: "speciality", label: "Speciality", width: 16 },
  { key: "grade", label: "Grade", width: 8 },
  { key: "brick", label: "Brick", width: 18 },
  { key: "place", label: "Place", width: 34 },
  { key: "visit", label: "Visit", width: 16 },
  { key: "standing", label: "Not counted", width: 20 },
  { key: "withWhom", label: "With", width: 24 },
  { key: "products", label: "Products", width: 28 },
  { key: "comment", label: "Comment", width: 40 },
  { key: "objection", label: "Objection", width: 24 },
  { key: "nextStep", label: "Next step", width: 26 },
];

export function visitsReportExportRows(rows: readonly VisitsReportRow[]): ExportRow[] {
  return rows.map((row) => ({
    brick: row.brick,
    comment: row.comment,
    customer: row.customer,
    date: shortDate(row.date),
    grade: row.grade,
    list: row.listLabel,
    nextStep: row.nextStep,
    objection: row.objection,
    place: row.place,
    products: row.products,
    speciality: row.speciality,
    standing: row.standing ? VISIT_STANDING_LABELS[row.standing] : "",
    time: row.time,
    visit: row.visit,
    weekday: row.weekday,
    withWhom: row.withWhom,
  }));
}

/** "AM 2 · PM 50 · Pharmacy 0" — the three figures side by side, never one total. */
export function countsSentence(counts: ListCounts): string {
  return `AM ${counts.AM} · PM ${counts.PM} · Pharmacy ${counts.Pharmacy}`;
}

export function visitsReportFileName(personName: string, query: VisitsReportQuery, brickLabel: string | null): string {
  const safe = (value: string) => value.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  const parts = [safe(personName) || "Visits", brickLabel ? safe(brickLabel) : null, `${query.fromIso} to ${query.toIso}`];
  return `${parts.filter(Boolean).join(" - ")}.xlsx`;
}

/** The same filters as a query string, for the Excel link and the page's own address. */
export function visitsReportSearch(query: VisitsReportQuery): string {
  const params = new URLSearchParams({ from: query.fromIso, person: query.personHrId, to: query.toIso });
  if (query.brick) params.set("brick", query.brick);
  if (query.list) params.set("list", query.list);
  return params.toString();
}
