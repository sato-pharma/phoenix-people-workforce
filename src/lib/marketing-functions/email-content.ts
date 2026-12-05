// Marketing Functions — who each email goes to and what it says. Pure: no IO, no clock. notify.ts reads
// the directory and the sheet, then hands them here; the tests call these directly.
//
// The owner's answers of 2026-12-05 ("make this module automate sending premium polished emails"):
//   * Submitted → To the author's direct manager (Dr. Rasha for Dr. Ahmed and Dr. Nourhan, Hossam for
//     Dr. Nahed), CC the Marketing Manager, BCC Omar Gawish.
//   * Reviewed or reopened → To the Product Manager, with the reviewer's note and every per-item note.
//   * On the 1st → one summary of last month to the Group Product Manager and the Marketing Manager.
//   * On the 15th → each Product Manager whose draft still holds items with no status gets a reminder
//     listing them (owner, 2026-12-05, "Mid-month reminder").
// Every email also rings the bell, as before. The wording around her figures is Phoenix's; every
// category name is hers (vocabulary.ts).

import { shortDateLabel } from "./months";
import { monthFigures, isItemOverdue, itemHasNoStatus, submitReadiness, withoutStatusSentence } from "./rules";
import type { MarketingFunctionItem } from "./types";
import {
  MARKETING_FUNCTION_CATEGORIES,
  MARKETING_FUNCTION_COLUMNS,
  MARKETING_FUNCTIONS_TITLE,
  MARKETING_MONTH_STATUS_LABELS,
  type MarketingMonthStatus,
} from "./vocabulary";

export type EmailMetric = { label: string; value: string };

/** The one person a seat or an HR id resolves to, as the directory gives them. */
export type EmailPerson = {
  hrId: string;
  name: string;
  email: string | null;
  jobTitle: string | null;
  managerHrId: string | null;
  active: boolean;
};

export type EmailAudience = { to: string[]; cc: string[]; bcc: string[] };

const MARKETING_MANAGER_TITLE = "marketing manager";
const GROUP_PRODUCT_MANAGER_TITLE = "group product manager";

function sameHrId(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = String(left ?? "").trim().toUpperCase();
  return Boolean(a) && a === String(right ?? "").trim().toUpperCase();
}

function sameEmail(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/** Each address once, in order, without case; an address already on an earlier line is dropped. */
function uniqueAddresses(addresses: ReadonlyArray<string | null | undefined>, already: readonly string[] = []): string[] {
  const out: string[] = [];
  for (const address of addresses) {
    const value = String(address ?? "").trim();
    if (!value) continue;
    if ([...already, ...out].some((seen) => sameEmail(seen, value))) continue;
    out.push(value);
  }
  return out;
}

/** The active holder of a seat by its exact title — the Marketing Manager, the Group Product Manager. */
export function seatHolder(people: readonly EmailPerson[], title: string): EmailPerson | null {
  const key = title.trim().toLowerCase();
  return people.find((person) => person.active && String(person.jobTitle ?? "").trim().toLowerCase() === key) ?? null;
}

export function marketingManagerOf(people: readonly EmailPerson[]): EmailPerson | null {
  return seatHolder(people, MARKETING_MANAGER_TITLE);
}

export function groupProductManagerOf(people: readonly EmailPerson[]): EmailPerson | null {
  return seatHolder(people, GROUP_PRODUCT_MANAGER_TITLE);
}

/**
 * "Submitted": To the author's direct manager, CC the Marketing Manager, BCC the owner (owner,
 * 2026-12-05: "Hossam bcc omar gawish"). The Marketing Manager is not copied on his own To, and the
 * owner is not blind-copied where he already reads it. No manager address → no email (the bell still
 * rings for a manager with an HR id); the copies never stand in for a missing To.
 */
export function submittedAudience(input: {
  author: EmailPerson | null;
  manager: EmailPerson | null;
  marketingManager: EmailPerson | null;
  ownerBcc: string;
}): EmailAudience {
  const managerEmail = input.manager?.email?.trim() || null;
  if (!managerEmail) return { to: [], cc: [], bcc: [] };
  const to = [managerEmail];
  const cc = uniqueAddresses([input.marketingManager?.email], to);
  const bcc = uniqueAddresses([input.ownerBcc], [...to, ...cc]);
  return { to, cc, bcc };
}

/** "Reviewed" / "Reopened": To the Product Manager alone. */
export function decisionAudience(author: EmailPerson | null): EmailAudience {
  const email = author?.email?.trim();
  return { to: email ? [email] : [], cc: [], bcc: [] };
}

/** The 1st of the month: the Group Product Manager and the Marketing Manager, each their own email. */
export function summaryRecipients(people: readonly EmailPerson[]): EmailPerson[] {
  const seats = [groupProductManagerOf(people), marketingManagerOf(people)].filter((person): person is EmailPerson => person !== null);
  return seats.filter((person, index) => seats.findIndex((other) => sameHrId(other.hrId, person.hrId)) === index);
}

function percent(value: number | null): string {
  return value === null ? "None yet" : `${value}%`;
}

/** "15 items · 12 planned, 3 actual" */
function itemsLine(items: readonly MarketingFunctionItem[]): string {
  const figures = monthFigures(items);
  const total = items.length;
  return `${total} ${total === 1 ? "item" : "items"} · ${figures.planned} planned, ${figures.actual} actual`;
}

/** "7 of 15 (47%)" */
function doneLine(items: readonly MarketingFunctionItem[]): string {
  const figures = monthFigures(items);
  return `${figures.done} of ${items.length} (${percent(figures.donePercent)})`;
}

/** One row per category that holds anything: "Planning — 2 items, 0 done". Her category titles. */
export function categoryMetrics(items: readonly MarketingFunctionItem[]): EmailMetric[] {
  return MARKETING_FUNCTION_CATEGORIES.flatMap((category) => {
    const inBand = items.filter((item) => item.categoryKey === category.key);
    if (inBand.length === 0) return [];
    const figures = monthFigures(inBand);
    return [{ label: category.title, value: `${inBand.length} ${inBand.length === 1 ? "item" : "items"}, ${figures.done} done` }];
  });
}

/** An item as one line of an email: "Guamusin: Guamusin Tools." */
export function itemLabel(item: Pick<MarketingFunctionItem, "product" | "description">): string {
  return item.product ? `${item.product}: ${item.description}` : item.description;
}

export type SubmittedEmailContent = {
  subject: string;
  title: string;
  summary: string;
  status: string;
  metrics: EmailMetric[];
};

export function submittedEmailContent(input: {
  authorName: string;
  monthTitle: string;
  submittedAtLabel: string;
  items: readonly MarketingFunctionItem[];
  todayIso: string;
}): SubmittedEmailContent {
  const readiness = submitReadiness(input.items, input.todayIso);
  const metrics: EmailMetric[] = [
    { label: "Product Manager", value: input.authorName },
    { label: "Month", value: input.monthTitle },
    { label: "Submitted", value: input.submittedAtLabel },
    { label: "Items", value: itemsLine(input.items) },
    { label: "Done", value: doneLine(input.items) },
    { label: "Overdue", value: readiness.overdue === 0 ? "None" : String(readiness.overdue) },
    { label: "Without a status", value: readiness.withoutStatus === 0 ? "None" : withoutStatusSentence(readiness) },
    ...categoryMetrics(input.items),
  ];
  return {
    subject: `${MARKETING_FUNCTIONS_TITLE} · ${input.monthTitle} · ${input.authorName} submitted for your review`,
    title: `${input.authorName} submitted ${input.monthTitle} for your review`,
    summary: `${input.authorName} submitted the ${MARKETING_FUNCTIONS_TITLE} sheet for ${input.monthTitle}. It is waiting for your review.`,
    status: "Open the sheet to note any item, then mark it Reviewed or reopen it for changes.",
    metrics,
  };
}

export function decisionEmailContent(input: {
  decision: "review" | "reopen";
  reviewerName: string;
  monthTitle: string;
  note: string | null;
  items: readonly MarketingFunctionItem[];
}): SubmittedEmailContent {
  const reviewed = input.decision === "review";
  const noted = input.items.filter((item) => item.reviewerNote);
  const metrics: EmailMetric[] = [
    { label: "Month", value: input.monthTitle },
    { label: reviewed ? "Reviewed by" : "Reopened by", value: input.reviewerName },
    { label: "Done", value: doneLine(input.items) },
    ...(input.note ? [{ label: "Note", value: input.note }] : []),
    ...noted.map((item) => ({ label: itemLabel(item), value: item.reviewerNote as string })),
  ];
  return {
    subject: reviewed
      ? `${MARKETING_FUNCTIONS_TITLE} · ${input.monthTitle} · reviewed by ${input.reviewerName}`
      : `${MARKETING_FUNCTIONS_TITLE} · ${input.monthTitle} · reopened by ${input.reviewerName} for changes`,
    title: reviewed ? `Your ${input.monthTitle} sheet was reviewed` : `Your ${input.monthTitle} sheet was reopened`,
    summary: reviewed
      ? `${input.reviewerName} reviewed your ${MARKETING_FUNCTIONS_TITLE} sheet for ${input.monthTitle}.`
      : `${input.reviewerName} reopened your ${MARKETING_FUNCTIONS_TITLE} sheet for ${input.monthTitle} so you can change it.`,
    status: reviewed
      ? noted.length > 0
        ? `The sheet is now locked as the record. ${noted.length} ${noted.length === 1 ? "item carries" : "items carry"} a note from your reviewer.`
        : "The sheet is now locked as the record."
      : noted.length > 0
        ? `Read the ${noted.length === 1 ? "note" : `${noted.length} notes`} on your items, set the statuses, then submit it again.`
        : "Set the statuses, then submit it again.",
    metrics,
  };
}

/** One Product Manager's month, as the summary reads it. */
export type SummaryAuthor = {
  authorName: string;
  status: MarketingMonthStatus | null;
  items: readonly MarketingFunctionItem[];
};

/** "Reviewed · 15 items · 9 done (60%) · 2 overdue · 1 without a status", or "No sheet". */
export function summaryLine(author: SummaryAuthor, asOfIso: string): string {
  if (author.status === null && author.items.length === 0) return "No sheet for this month";
  const figures = monthFigures(author.items);
  const overdue = author.items.filter((item) => isItemOverdue(item, asOfIso)).length;
  const withoutStatus = author.items.filter(itemHasNoStatus).length;
  const parts = [
    author.status ? MARKETING_MONTH_STATUS_LABELS[author.status] : "Not started",
    `${author.items.length} ${author.items.length === 1 ? "item" : "items"}`,
    `${figures.done} done (${percent(figures.donePercent)})`,
  ];
  if (overdue > 0) parts.push(`${overdue} overdue`);
  if (withoutStatus > 0) parts.push(`${withoutStatus} without a status`);
  return parts.join(" · ");
}

export function monthlySummaryContent(input: {
  monthTitle: string;
  authors: readonly SummaryAuthor[];
  /** The first day after the month, Cairo: an item due inside the month and not done is overdue. */
  asOfIso: string;
}): SubmittedEmailContent {
  const sent = input.authors.filter((author) => author.status === "submitted" || author.status === "reviewed").length;
  const waiting = input.authors.filter((author) => author.status === "submitted").length;
  const notSent = input.authors.filter((author) => author.status !== "submitted" && author.status !== "reviewed");
  const metrics: EmailMetric[] = [
    { label: "Month", value: input.monthTitle },
    { label: "Submitted", value: `${sent} of ${input.authors.length} Product Managers` },
    { label: "Waiting for review", value: waiting === 0 ? "None" : String(waiting) },
    ...input.authors.map((author) => ({ label: author.authorName, value: summaryLine(author, input.asOfIso) })),
  ];
  return {
    subject: `${MARKETING_FUNCTIONS_TITLE} · ${input.monthTitle} summary · ${sent} of ${input.authors.length} submitted`,
    title: `${MARKETING_FUNCTIONS_TITLE} · ${input.monthTitle}`,
    summary: `Here is where every Product Manager's ${MARKETING_FUNCTIONS_TITLE} sheet for ${input.monthTitle} stands.`,
    status:
      notSent.length === 0
        ? waiting === 0
          ? "Every sheet is submitted and reviewed."
          : `Every sheet is submitted; ${waiting} still ${waiting === 1 ? "waits" : "wait"} for review.`
        : `Not submitted yet: ${notSent.map((author) => author.authorName).join(", ")}.`,
    metrics,
  };
}

/** The most items one reminder lists by name; the rest are counted in one line. */
export const MID_MONTH_REMINDER_MAX_ITEMS = 30;

/**
 * Does this Product Manager's month get the reminder on the 15th? Only a draft (a submitted or reviewed
 * month is no longer his to change) that holds at least one item with no status at all. An empty month
 * is left to the summary on the 1st, which names it.
 */
export function needsMidMonthReminder(row: Pick<SummaryAuthor, "status" | "items">): boolean {
  return row.status === "draft" && row.items.some(itemHasNoStatus);
}

/** The reminder on the 15th: To the Product Manager alone, every item still without a status, by name. */
export function midMonthReminderContent(input: {
  authorName: string;
  monthTitle: string;
  items: readonly MarketingFunctionItem[];
  todayIso: string;
}): SubmittedEmailContent {
  const readiness = submitReadiness(input.items, input.todayIso);
  const open = input.items.filter(itemHasNoStatus);
  const listed = open.slice(0, MID_MONTH_REMINDER_MAX_ITEMS);
  const categoryTitle = new Map(MARKETING_FUNCTION_CATEGORIES.map((category) => [category.key, category.title]));
  const metrics: EmailMetric[] = [
    { label: "Month", value: input.monthTitle },
    { label: "Without a status", value: withoutStatusSentence(readiness) },
    { label: "Overdue", value: readiness.overdue === 0 ? "None" : String(readiness.overdue) },
    ...listed.map((item) => {
      const parts = [categoryTitle.get(item.categoryKey) ?? ""];
      if (item.dueDate) parts.push(`due ${shortDateLabel(item.dueDate)}`);
      if (isItemOverdue(item, input.todayIso)) parts.push("Overdue");
      return { label: itemLabel(item), value: parts.filter(Boolean).join(" · ") };
    }),
    ...(open.length > listed.length ? [{ label: "And", value: `${open.length - listed.length} more on the sheet` }] : []),
  ];
  const count = open.length;
  return {
    subject: `${MARKETING_FUNCTIONS_TITLE} · ${input.monthTitle} · ${count} ${count === 1 ? "item needs" : "items need"} a mid-month status`,
    title: `${input.monthTitle}: set your mid-month statuses`,
    summary: `Dear ${input.authorName}, it is the middle of ${input.monthTitle}. ${count} of the ${input.items.length} ${input.items.length === 1 ? "item" : "items"} on your ${MARKETING_FUNCTIONS_TITLE} sheet ${count === 1 ? "has" : "have"} no status yet.`,
    status: `Open the sheet and set "${MARKETING_FUNCTION_COLUMNS.statusMid}" on each item listed here.`,
    metrics,
  };
}
