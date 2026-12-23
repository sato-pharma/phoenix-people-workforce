// Satoslim — a report file exported in TikTok Ads Manager, read strictly (owner, 23 Dec 2026: "Build TikTok ad cost"). Pure.
// It is the way in until Phoenix can read the TikTok ad account itself.
//
// 🔴 ANYTHING NOT UNDERSTOOD REFUSES THE WHOLE FILE, BY NAME AND LINE: a line left out would make TikTok look cheaper than it
// is. The file's own total line, when it has one, must equal the lines above it.
//
// 🔴 A DAY IS READ ONLY WHERE IT CAN BE READ ONE WAY: 2026-12-05, or a real date cell. 05/12/2026 is refused.

import { formatEgp, shiftDay } from "../summary-shape";
import { adDayLabel } from "../meta/ad-spend-shape";
import { tiktokNameKey } from "./spend-shape";

export type TikTokReportRow = { campaign_id: string; campaign_name: string; day: string; spend: number };
export type TikTokReport = {
  from: string;
  to: string;
  rows: TikTokReportRow[];
  spend: number;
  campaigns: number;
  /** Days between the first and the last that no line names: taken as days with no spend, and said. */
  silentDays: string[];
  /** Today's lines, left out: the day is not over. */
  todayLeftOut: boolean;
};
export type TikTokReportReading = { ok: true; report: TikTokReport } | { ok: false; reason: string };

const HEADERS = {
  day: /^(by day|day|date|stat_time_day|اليوم|التاريخ)$/i,
  name: /^(campaign name|campaign|campaign_name|اسم الحملة|الحملة)$/i,
  id: /^(campaign id|campaign_id|معرف الحملة|رقم الحملة)$/i,
  cost: /^(cost|total cost|spend|amount spent|التكلفة|المبلغ المنفق)\s*(\(([^)]*)\))?$/i,
  currency: /^(currency|العملة)$/i,
} as const;
const TOTAL = /^(total|grand total|الإجمالي|الاجمالي|المجموع)/i;
const POUNDS = /^(EGP|E£|L\.?E\.?|ج\.?م\.?|جنيه|Egyptian pounds?)$/i;
/** The header is looked for in this many first lines: a report can start with a title. */
const HEADER_LINES = 15;

const cellText = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  return String(value).replace(/[\u200e\u200f\ufeff]/g, "").trim();
};

function dayOf(text: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T]00:00(?::00(?:\.0+)?Z?)?)?$/.exec(text);
  if (!match) return null;
  const date = new Date(`${match[1]}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === match[1] ? match[1] : null;
}

/** "1,234.50", "1234.5", "EGP 12" or "12 EGP". `currency`: the word beside the number, when there is one. */
function costOf(text: string): { cost: number; currency: string | null } | null {
  const match = /^([^\d\s.,-]+[^\d]*?)?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([^\d\s.,-]+[^\d]*)?$/.exec(text);
  if (!match || (match[1] && match[3])) return null;
  const cost = Number(match[2].replaceAll(",", ""));
  return Number.isFinite(cost) ? { cost, currency: (match[1] ?? match[3] ?? "").trim() || null } : null;
}

/** TikTok's number for the campaign, when the file carries it whole: a spreadsheet can round a long number. */
function campaignNumber(value: unknown): string | null {
  if (typeof value === "number" && !Number.isSafeInteger(value)) return null;
  const text = cellText(value);
  return /^\d{8,25}$/.test(text) ? text : null;
}

const refuse = (reason: string): TikTokReportReading => ({ ok: false, reason });

/** The rows of a report file → what each campaign spent each day. `pounds`: the uploader said the account is in Egyptian pounds. */
export function parseTikTokReport(table: readonly (readonly unknown[])[], options: { today: string; pounds: boolean }): TikTokReportReading {
  const columnOf = (header: readonly string[], pattern: RegExp) => header.findIndex((cell) => pattern.test(cell));
  let at = -1;
  let columns = { day: -1, name: -1, id: -1, cost: -1, currency: -1 };
  let missing: string[] = [];
  for (let line = 0; line < Math.min(table.length, HEADER_LINES); line += 1) {
    const header = (table[line] ?? []).map(cellText);
    const found = {
      day: columnOf(header, HEADERS.day),
      name: columnOf(header, HEADERS.name),
      id: columnOf(header, HEADERS.id),
      cost: columnOf(header, HEADERS.cost),
      currency: columnOf(header, HEADERS.currency),
    };
    const lacks = [found.day < 0 ? "the day (By Day)" : "", found.name < 0 ? "the campaign's name (Campaign name)" : "", found.cost < 0 ? "the cost (Cost)" : ""].filter(Boolean);
    if (lacks.length === 0) {
      at = line;
      columns = found;
      break;
    }
    if (lacks.length < 3 && (missing.length === 0 || lacks.length < missing.length)) missing = lacks;
  }
  if (at < 0) {
    return refuse(
      missing.length > 0
        ? `The file has no column for ${missing.join(" or ")}. Export it from TikTok Ads Manager by campaign and by day, with the cost.`
        : "Phoenix found no heading for the day, the campaign's name and the cost. Export the report from TikTok Ads Manager by campaign and by day, with the cost.",
    );
  }

  const said = new Set<string>();
  const inHeading = HEADERS.cost.exec(cellText(table[at][columns.cost]))?.[3]?.trim();
  if (inHeading) said.add(inHeading);

  const spent = new Map<string, TikTokReportRow & { cents: number }>();
  let allCents = 0;
  let total: number | null = null;
  let todayLeftOut = false;
  for (let index = at + 1; index < table.length; index += 1) {
    const row = table[index] ?? [];
    const cells = row.map(cellText);
    if (cells.every((cell) => cell === "")) continue;
    const line = `line ${index + 1}`;
    const costText = cells[columns.cost] ?? "";
    const cost = costOf(costText);
    if (cost?.currency) said.add(cost.currency);
    const dayText = cells[columns.day] ?? "";
    const day = dayOf(dayText);
    if (!day && cells.some((cell) => TOTAL.test(cell))) {
      if (!cost) return refuse(`The total on ${line} could not be read ("${costText}").`);
      if (total !== null) return refuse(`The file has more than one total line (${line}), so Phoenix cannot tell what it adds up.`);
      total = Math.round(cost.cost * 100);
      continue;
    }
    if (total !== null) return refuse(`There are lines after the file's total (${line}), so Phoenix cannot tell what it adds up.`);
    if (!day) {
      return refuse(
        /[~]|\d{4}-\d{2}-\d{2}\s+(-|to)\s+\d{4}/i.test(dayText)
          ? `The file has one line for a whole period (${line}, "${dayText}"). Export it broken down by day.`
          : `The day on ${line} ("${dayText}") is not written as 2026-12-05, so Phoenix cannot be sure which day it is.`,
      );
    }
    if (day > options.today) return refuse(`${line.charAt(0).toUpperCase()}${line.slice(1)} is for ${adDayLabel(day)}, a day that has not come.`);
    const name = cells[columns.name] ?? "";
    if (!name) return refuse(`The campaign's name is missing on ${line}.`);
    if (!cost) return refuse(`The cost on ${line} ("${costText}") is not an amount Phoenix can read.`);
    const currency = columns.currency >= 0 ? (cells[columns.currency] ?? "") : "";
    if (currency) said.add(currency);
    const cents = Math.round(cost.cost * 100);
    allCents += cents;
    if (day === options.today) {
      todayLeftOut = true;
      continue;
    }
    const id = (columns.id >= 0 ? campaignNumber(row[columns.id]) : null) ?? `name:${tiktokNameKey(name)}`;
    const key = `${id}|${day}`;
    const held = spent.get(key) ?? { campaign_id: id, campaign_name: name, day, spend: 0, cents: 0 };
    held.cents += cents;
    spent.set(key, held);
  }

  const other = [...said].filter((word) => !POUNDS.test(word));
  if (other.length > 0) return refuse(`The file's costs are in ${other.join(" and ")}, not Egyptian pounds.`);
  if (spent.size === 0) return refuse(todayLeftOut ? "The file holds today only, and the day is not over. Export the days before it." : "The file has no lines of spend under its headings.");
  if (said.size === 0 && !options.pounds) return refuse("The file does not say its currency. Tick the box if the TikTok ad account is in Egyptian pounds.");
  // Every line is rounded to the piastre by TikTok, its total only once.
  if (total !== null && Math.abs(total - allCents) > Math.max(100, spent.size)) {
    return refuse(`The file's own total is ${formatEgp(total / 100)}, and its lines add up to ${formatEgp(allCents / 100)}. Nothing was saved.`);
  }

  const rows = [...spent.values()].map(({ cents, ...row }) => ({ ...row, spend: cents / 100 }));
  const days = [...new Set(rows.map((row) => row.day))].sort();
  const [from, to] = [days[0], days[days.length - 1]];
  const silentDays: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) if (!days.includes(day)) silentDays.push(day);
  return {
    ok: true,
    report: { from, to, rows, spend: rows.reduce((sum, row) => sum + Math.round(row.spend * 100), 0) / 100, campaigns: new Set(rows.map((row) => tiktokNameKey(row.campaign_name))).size, silentDays, todayLeftOut },
  };
}

/** What a loaded file gave, the days it does not name included: a day nobody spent on and a day left out look alike in a file. */
export function tiktokReportSavedWords({ from, to, spend, campaigns, silentDays, todayLeftOut }: Omit<TikTokReport, "rows">): string {
  const silent = silentDays.length === 0 ? "" : ` No spend is listed on ${silentDays.map(adDayLabel).join(", ")}, so ${silentDays.length === 1 ? "it counts" : "they count"} as none.`;
  return `Loaded ${formatEgp(spend)} over ${campaigns === 1 ? "1 campaign" : `${campaigns} campaigns`}, ${adDayLabel(from)} to ${adDayLabel(to)}.${silent}${todayLeftOut ? " Today was left out: the day is not over." : ""}`;
}

/** Why a report cannot join the days already held, or null when it can: a missing day must never look like a day with no spend. */
export function tiktokReportGap(report: Pick<TikTokReport, "from" | "to">, held: { from: string | null; to: string | null }): string | null {
  if (held.from === null || held.to === null) return null;
  const range = `Phoenix holds ${adDayLabel(held.from)} to ${adDayLabel(held.to)}`;
  if (report.from > shiftDay(held.to, 1)) return `${range}, and this file starts on ${adDayLabel(report.from)}: the days between would be missing. Export a file that starts on ${adDayLabel(shiftDay(held.to, 1))} or earlier.`;
  if (report.to < shiftDay(held.from, -1)) return `${range}, and this file ends on ${adDayLabel(report.to)}: the days between would be missing. Export a file that ends on ${adDayLabel(shiftDay(held.from, -1))} or later.`;
  return null;
}
