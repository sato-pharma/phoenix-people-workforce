// Phoenix Support — the published closing, as lines a manager's question can be answered from. Pure: no I/O
// (the read is assistant-live.ts).
//
// Owner, 9 Dec 2026: "help me make data analysis for my closing" — and, asked who, "Also for managers". So the
// owner, a regional sales manager, a district manager (and anyone whose sales bound is a line or the company)
// asks in the chat, and Claude answers from these lines alone.
//
// 🔒 THE MONTHLY CLOSING IS THE ONLY SALES AND TARGET TRUTH (.claude/rules/sales-closing.md). The rows come from
// `loadPublishedClosingRowsForViewer` — the very rows Sales vs Target and the MRs/DSMs tabs total, cut to that
// person's own bound, PUBLISHED (line, month) pairs only. Unpublished months are simply absent; nothing here ever
// prints a zero for them. Achievement is the closing's own (`totalRows`): every sale in a targeted month over that
// month's target. Values are added across products; units only ever for ONE product.

import type { AchievementRow } from "@/lib/sales/monthly-targets";
import { totalRows, type VsTargetTotals } from "@/lib/sales/vs-target";

export type SupportClosingNames = {
  area: (lineCode: string, areaCode: string, period: string) => string;
  employee: (hrId: string) => string;
  line: (lineCode: string) => string;
  product: (productCode: string) => string;
  region: (regionCode: string) => string;
};

/** How many months of each line are summarised, newest first, and how many products the newest month lists. */
export const SUPPORT_CLOSING_MONTHS = 3;
export const SUPPORT_CLOSING_PRODUCTS = 15;
/** The most lines handed to Claude: a whole company's newest month fits well inside it. */
export const SUPPORT_CLOSING_LINES_MAX = 400;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function supportMonthName(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return year && month && month >= 1 && month <= 12 ? `${MONTHS[month - 1]} ${year}` : period;
}

const egp = (value: number): string => `EGP ${Math.round(value).toLocaleString("en-US")}`;

/** One figure line: sales, target and achievement, with "no target" said in words — never a 0%. */
function figures(total: VsTargetTotals, units?: number): string {
  const achievement = total.achievementValue === null ? "no target" : `${(total.achievementValue * 100).toFixed(1)}%`;
  const target = total.targetValue !== 0 ? egp(total.targetValue) : "none";
  return `sales ${egp(total.actualValue)}, target ${target}, achievement ${achievement}${units !== undefined ? `, ${Math.round(units).toLocaleString("en-US")} units` : ""}`;
}

function groupBy(rows: readonly AchievementRow[], keyOf: (row: AchievementRow) => string | null): Map<string, AchievementRow[]> {
  const groups = new Map<string, AchievementRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Groups as named lines, biggest sales first. */
function namedGroups(rows: readonly AchievementRow[], keyOf: (row: AchievementRow) => string | null, nameOf: (key: string) => string): { name: string; total: VsTargetTotals }[] {
  return [...groupBy(rows, keyOf)]
    .map(([key, group]) => ({ name: nameOf(key), total: totalRows(group) }))
    .sort((a, b) => b.total.actualValue - a.total.actualValue);
}

/**
 * The lines Claude may answer from. Each line carries its line and month, so no figure can be quoted without
 * them. For every line: its total for the newest published months and for those months together; and for the
 * newest month, every region, area and rep in the person's bound, and the biggest products.
 */
export function supportClosingLines(rows: readonly AchievementRow[], names: SupportClosingNames): string[] {
  const out: string[] = [];
  for (const [lineCode, lineRows] of groupBy(rows, (row) => row.lineCode)) {
    const line = names.line(lineCode);
    const periods = [...new Set(lineRows.map((row) => row.period))].sort((a, b) => b.localeCompare(a)).slice(0, SUPPORT_CLOSING_MONTHS);
    if (periods.length === 0) continue;
    for (const period of periods) out.push(`${line} · ${supportMonthName(period)} · total: ${figures(totalRows(lineRows.filter((row) => row.period === period)))}`);
    if (periods.length > 1) {
      const span = `${supportMonthName(periods[periods.length - 1]!)} to ${supportMonthName(periods[0]!)}`;
      out.push(`${line} · ${span} together · total: ${figures(totalRows(lineRows.filter((row) => periods.includes(row.period))))}`);
    }
    const newest = periods[0]!;
    const month = supportMonthName(newest);
    const monthRows = lineRows.filter((row) => row.period === newest);
    const regions = namedGroups(monthRows, (row) => row.regionCode || null, names.region);
    if (regions.length > 1) for (const entry of regions) out.push(`${line} · ${month} · region ${entry.name}: ${figures(entry.total)}`);
    for (const entry of namedGroups(monthRows, (row) => row.areaCode || null, (code) => names.area(lineCode, code, newest))) out.push(`${line} · ${month} · area ${entry.name}: ${figures(entry.total)}`);
    for (const entry of namedGroups(monthRows, (row) => row.dmHrId || null, names.employee)) out.push(`${line} · ${month} · district manager ${entry.name}'s team: ${figures(entry.total)}`);
    for (const entry of namedGroups(monthRows, (row) => row.repHrId || null, names.employee)) out.push(`${line} · ${month} · rep ${entry.name}: ${figures(entry.total)}`);
    const products = [...groupBy(monthRows, (row) => row.productCode || null)]
      .map(([code, group]) => ({ name: names.product(code), total: totalRows(group), units: group.reduce((sum, row) => sum + row.actualUnits, 0) }))
      .sort((a, b) => b.total.actualValue - a.total.actualValue)
      .slice(0, SUPPORT_CLOSING_PRODUCTS);
    for (const entry of products) out.push(`${line} · ${month} · product ${entry.name}: ${figures(entry.total, entry.units)}`);
  }
  return out.slice(0, SUPPORT_CLOSING_LINES_MAX);
}

// ── Is this a closing question? ──

/**
 * True when a manager's message asks about sales, targets or achievement. Read by its words alone, so the label
 * step's measured instructions are not touched (understanding.ts): only a person whose bound is a manager's ever
 * reaches this, and anybody else keeps the guide page they got before.
 */
// Only words that name the money itself: "how do I approve my team's leave" must stay a guide question.
const CLOSING_WORDS_ENGLISH = /\b(closing|sales|selling|sold|targets?|achiev\w*|revenue|growth)\b/i;
const CLOSING_WORDS_ARABIC = /(كلوزينج|كلوسنج|التقفيل|تقفيل|مبيعات|المبيعات|بيع|تارجت|التارجت|تحقيق|التحقيق|اتشيفمنت)/;

export function supportAsksAboutClosing(message: string | null | undefined): boolean {
  const text = String(message ?? "");
  return CLOSING_WORDS_ENGLISH.test(text) || CLOSING_WORDS_ARABIC.test(text);
}
