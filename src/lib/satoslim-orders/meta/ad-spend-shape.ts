// Satoslim — what each order costs in Meta ads (owner, 22 Dec 2026: "built it"). The rules, pure: no network, no
// database, so the tests can load them. The reads, the saving and the alert are in ./ad-spend.ts.
//
// 🔴 SPEND AND ORDERS MEET ON META'S OWN CAMPAIGN NUMBER, which the store keeps on the order as utm_campaign. Never on
// the campaign's name (two campaigns can share one) and never on the order's source alone.
//
// 🔴 NOTHING IS SPREAD OR GUESSED: an order Meta brought with no campaign number is counted in Meta's total and shown on
// its own line, and money that brought no order stays beside its campaign.
//
// 🔴 META'S OWN COUNT OF ORDERS STANDS BESIDE THE STORE'S and never replaces it: it is how a campaign whose link loses its
// number shows up, instead of looking dear.

import { COMMENT_CAMPAIGN } from "../comments/rules";
import { cairoToday, formatCount, formatEgp, shiftDay } from "../summary-shape";
import { SATOSLIM_META_AD_ACCOUNTS } from "./health-shape";

/** The accounts ads run from: a day counts only when every one of them has been read for it. */
export const SATOSLIM_AD_SPEND_ACCOUNT_IDS: readonly string[] = SATOSLIM_META_AD_ACCOUNTS.filter((account) => account.inUse).map((account) => account.id);

/**
 * The first whole day buyers were asked on WhatsApp to confirm (the bot greeted its first buyer on 7 Dec 2026, 19:50).
 * Before it about one order a day reads "confirmed" in the store, so a cost per confirmed order starts here.
 */
export const SATOSLIM_CONFIRMED_FROM = "2026-12-08";

/** Meta gives spend by the hour for about 13 months back; before this day it can only be read by the account's own day. */
export const SATOSLIM_AD_SPEND_FLOOR = "2025-12-01";

/**
 * Each run reads this many Cairo days again. Meta files an order under the day of the click, up to seven days before the
 * order itself, and corrects the last days' spend: ten days hold both.
 */
export const AD_SPEND_REREAD_DAYS = 10;
/** The most days one run reads. After a long outage the days are caught up over several runs, never skipped. */
export const AD_SPEND_MAX_DAYS = 31;
/** A reading older than this is said to be old on the dashboard. */
export const AD_SPEND_STALE_MS = 3 * 60 * 60 * 1000;

// ── Which Cairo day an ad account's hour falls on ────────────────────────────────────────────────

function wallClockAsUtcMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
}

/** The first hour in Meta's "13:00:00 - 13:59:59", or null for anything else. */
export function hourOfMetaBucket(bucket: unknown): number | null {
  const match = typeof bucket === "string" ? /^(\d{2}):00:00 - \1:59:59$/.exec(bucket.trim()) : null;
  const hour = match ? Number(match[1]) : Number.NaN;
  return hour >= 0 && hour <= 23 ? hour : null;
}

/**
 * The Cairo day an ad account's hour belongs to. The main account keeps its hours 12 hours BEHIND UTC, so its "15 Dec"
 * runs from 14:00 on 15 Dec to 14:00 on 16 Dec in Cairo: read by the account's own day, half its spend would stand
 * beside the wrong day's orders.
 */
export function cairoDayOfAccountHour(day: string, hour: number, timeZone: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, 30);
  // Two steps settle it on both sides of a clock change.
  let instant = wall - (wallClockAsUtcMs(wall, timeZone) - wall);
  instant = wall - (wallClockAsUtcMs(instant, timeZone) - instant);
  return cairoToday(new Date(instant));
}

// ── One account's reading ────────────────────────────────────────────────────────────────────────

/** One row of Meta's insights: a campaign's spend, and the orders Meta counts for it after a click, in one hour of the account's own day. */
export type MetaSpendHour = { campaignId: string; campaignName: string; objective: string | null; day: string; hour: number; spend: number; orders: number };
export type AdSpendDayRow = { campaign_id: string; campaign_name: string; objective: string | null; day: string; spend: number; meta_orders: number };

/** The hours added up per campaign and Cairo day, keeping only the Cairo days asked for (the read reaches a day further each side). */
export function cairoSpendDays(hours: readonly MetaSpendHour[], timeZone: string, from: string, to: string): AdSpendDayRow[] {
  const days = new Map<string, AdSpendDayRow & { cents: number }>();
  const cairoDays = new Map<string, string>();
  for (const row of hours) {
    const hourKey = `${row.day}|${row.hour}`;
    let day = cairoDays.get(hourKey);
    if (!day) {
      day = cairoDayOfAccountHour(row.day, row.hour, timeZone);
      cairoDays.set(hourKey, day);
    }
    if (day < from || day > to) continue;
    const key = `${row.campaignId}|${day}`;
    const held = days.get(key) ?? { campaign_id: row.campaignId, campaign_name: row.campaignName, objective: row.objective, day, spend: 0, meta_orders: 0, cents: 0 };
    held.cents += Math.round(row.spend * 100);
    held.meta_orders += row.orders;
    held.campaign_name = row.campaignName;
    days.set(key, held);
  }
  return [...days.values()].map(({ cents, ...row }) => ({ ...row, spend: cents / 100 }));
}

/**
 * The first of the account's days whose hours do not add up to what Meta says it spent, or null when every day does.
 * Meta answers an EMPTY hourly list for days it no longer keeps by the hour, with no error: saved, that would read as days
 * with no spend. DAY BY DAY, so one lost day cannot hide inside a month. A little is allowed for money spent between the
 * two reads.
 */
export function dayThatDoesNotAddUp(hours: ReadonlyArray<Pick<MetaSpendHour, "day" | "spend">>, metaDays: ReadonlyMap<string, number>): string | null {
  const added = new Map<string, number>();
  for (const row of hours) added.set(row.day, (added.get(row.day) ?? 0) + row.spend);
  for (const day of [...new Set([...added.keys(), ...metaDays.keys()])].sort()) {
    const whole = metaDays.get(day) ?? 0;
    if (Math.abs((added.get(day) ?? 0) - whole) > Math.max(20, whole * 0.01)) return day;
  }
  return null;
}

/** The Cairo days one run reads for one account: the last days again, or everything since the last day held. */
export function spendWindow(heldTo: string | null, today: string, most: number = AD_SPEND_MAX_DAYS): { from: string; to: string } {
  const again = shiftDay(today, -(AD_SPEND_REREAD_DAYS - 1));
  const from = heldTo !== null && heldTo < again ? heldTo : again;
  const last = shiftDay(from, most - 1);
  return { from, to: last < today ? last : today };
}

// ── The figures (phx_satoslim_ad_costs, and phx_satoslim_tiktok_costs in the same words) ─────────

/** Live orders and what became of them. `unreached`: asked days only, not confirmed, and the WhatsApp never got to the buyer. */
export type AdOrders = { orders: number; ordersAsked: number; confirmed: number; unreached: number; canceled: number; value: number; confirmedValue: number };
type AdSpent = {
  spend: number;
  /** The part of the spend on days buyers were asked to confirm. */
  spendAsked: number;
  /** The orders META says the ads brought after a click on one. Null = not read for all of these days, never zero; always null for TikTok. */
  metaOrders: number | null;
};
export type AdMoney = AdOrders & AdSpent;
export type AdCampaign = AdMoney & {
  id: string;
  accountId: string;
  name: string;
  objective: string | null;
  firstDay: string;
  lastDay: string;
  /** The newest day it spent anything, in or out of these days. */
  lastSpentOn: string;
  /** TikTok's campaigns are met by name: how many of them share this one. */
  ofName: number;
};
/** Orders that stand beside no campaign's spend: its campaign spent nothing in these days, its ad account is not read, or no number. */
export type AdApart = AdOrders & { kind: "no_spend" | "unknown" | "no_number"; tag: string | null };
export type AdDay = AdMoney & { day: string };
export type AdCosts = {
  heldFrom: string | null;
  heldTo: string | null;
  /** The days the figures cover: the days asked for, held between the first and the last day read. Null = none. */
  from: string | null;
  to: string | null;
  campaigns: AdCampaign[];
  apart: AdApart[];
  days: AdDay[];
  otherOrders: number;
};

const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const recordOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const rowsOf = (value: unknown) => (Array.isArray(value) ? value : []).map(recordOf);
const ordersOf = (row: Record<string, unknown>): AdOrders => ({
  orders: num(row.orders),
  ordersAsked: num(row.orders_asked),
  confirmed: num(row.confirmed),
  unreached: num(row.unreached),
  canceled: num(row.canceled),
  value: num(row.value),
  confirmedValue: num(row.confirmed_value),
});
const metaOrdersOf = (row: Record<string, unknown>) => (row.meta_orders === null || row.meta_orders === undefined ? null : num(row.meta_orders));

export function parseAdCosts(raw: unknown): AdCosts {
  const data = recordOf(raw);
  const from = textOf(data.from);
  const to = textOf(data.to);
  const covered = from !== null && to !== null && from <= to;
  return {
    heldFrom: textOf(data.held_from),
    heldTo: textOf(data.held_to),
    from: covered ? from : null,
    to: covered ? to : null,
    campaigns: rowsOf(data.campaigns).map((row) => ({
      ...ordersOf(row),
      id: String(row.campaign_id),
      accountId: textOf(row.account_id) ?? "",
      name: textOf(row.campaign_name) ?? "A campaign with no name",
      ofName: Math.max(1, num(row.campaigns_of_name)),
      objective: textOf(row.objective),
      firstDay: String(row.first_day),
      lastDay: String(row.last_day),
      lastSpentOn: String(row.last_spent_on),
      spend: num(row.spend),
      spendAsked: num(row.spend_asked),
      metaOrders: metaOrdersOf(row),
    })),
    apart: rowsOf(data.apart).flatMap((row) =>
      row.kind === "no_spend" || row.kind === "unknown" || row.kind === "no_number" ? [{ ...ordersOf(row), kind: row.kind, tag: textOf(row.tag) }] : [],
    ),
    days: rowsOf(data.days).map((row) => {
      const day = String(row.day);
      const spend = num(row.spend);
      return { ...ordersOf(row), day, spend, spendAsked: day >= SATOSLIM_CONFIRMED_FROM ? spend : 0, metaOrders: metaOrdersOf(row) };
    }),
    otherOrders: num(data.other_orders),
  };
}

const NO_ORDERS: AdOrders = { orders: 0, ordersAsked: 0, confirmed: 0, unreached: 0, canceled: 0, value: 0, confirmedValue: 0 };

function addOrders(parts: readonly AdOrders[]): AdOrders {
  return parts.reduce<AdOrders>(
    (sum, part) => ({
      orders: sum.orders + part.orders,
      ordersAsked: sum.ordersAsked + part.ordersAsked,
      confirmed: sum.confirmed + part.confirmed,
      unreached: sum.unreached + part.unreached,
      canceled: sum.canceled + part.canceled,
      value: sum.value + part.value,
      confirmedValue: sum.confirmedValue + part.confirmedValue,
    }),
    NO_ORDERS,
  );
}

export function addMoney(parts: readonly AdMoney[]): AdMoney {
  return {
    ...addOrders(parts),
    spend: parts.reduce((sum, part) => sum + part.spend, 0),
    spendAsked: parts.reduce((sum, part) => sum + part.spendAsked, 0),
    // One day not read makes the sum unread: a count that is too low would be believed.
    metaOrders: parts.reduce<number | null>((sum, part) => (sum === null || part.metaOrders === null ? null : sum + part.metaOrders), 0),
  };
}

/** Orders whose ad account Phoenix does not read are in NO Meta figure: their spend is not there to stand beside them. */
const inMeta = (costs: AdCosts) => costs.apart.filter((part) => part.kind !== "unknown");
export const adOrdersNotRead = (costs: AdCosts): AdOrders => addOrders(costs.apart.filter((part) => part.kind === "unknown"));

// Money over nothing, or nothing over orders, is no figure: null, never zero.
export const costPerOrder = (part: AdMoney) => (part.spend > 0 && part.orders > 0 ? part.spend / part.orders : null);
export const costPerConfirmed = (part: AdMoney) => (part.spendAsked > 0 && part.confirmed > 0 ? part.spendAsked / part.confirmed : null);
export const salesPerEgp = (part: AdMoney) => (part.spend > 0 ? part.value / part.spend : null);

/** Everything Meta took against every order Facebook and Instagram brought, the ones with no campaign number included. */
export function adTotals(costs: AdCosts): AdMoney {
  const money = addMoney(costs.campaigns);
  return {
    ...addOrders([...costs.campaigns, ...inMeta(costs)]),
    spend: money.spend,
    spendAsked: money.spendAsked,
    // From the days: Meta may file an order under a campaign on a day it spent nothing.
    metaOrders: addMoney(costs.days).metaOrders,
  };
}

/** The word on the link the page sends inside its messages, on the agency's side. */
export const SATOSLIM_MESSAGES_TAG = "msg_sales";

/** The orders that stand beside no campaign's spend, by how they came. `phrase` finishes "12 came …". */
export function adApartGroups(costs: AdCosts): Array<{ label: string; phrase: string; numbered: boolean; part: AdOrders }> {
  const noNumber = costs.apart.filter((part) => part.kind === "no_number");
  const other = noNumber.filter((part) => part.tag !== null && part.tag !== SATOSLIM_MESSAGES_TAG && part.tag !== COMMENT_CAMPAIGN);
  const words = [...new Set(other.map((part) => part.tag))].join(", ");
  const group = (label: string, phrase: string, parts: readonly AdOrders[], numbered = false) => ({ label, phrase, numbered, part: addOrders(parts) });
  return [
    group("Through the link sent in messages", "through the link sent in messages", noNumber.filter((part) => part.tag === SATOSLIM_MESSAGES_TAG)),
    group("Through Phoenix's private replies to comments", "through Phoenix's private replies to comments", noNumber.filter((part) => part.tag === COMMENT_CAMPAIGN)),
    group(`Through a link with a fixed word: ${words}`, `through a link with a fixed word (${words})`, other),
    group("With nothing on the link", "with nothing on the link", noNumber.filter((part) => part.tag === null)),
    group("From campaigns that spent nothing in these days", "from campaigns that spent nothing in these days", costs.apart.filter((part) => part.kind === "no_spend"), true),
  ].filter(({ part }) => part.orders + part.canceled > 0);
}

// ── What the dashboard says ──────────────────────────────────────────────────────────────────────

/** A campaign needs this many confirmed orders before it is called the cheapest or the dearest: one order proves nothing. */
export const AD_RANK_MIN_CONFIRMED = 5;
/** The table names this many campaigns, the biggest spenders first; the rest are added up on one line. */
export const AD_ROWS_NAMED = 20;
/** Past this many days the second table goes by month. */
export const AD_DAYS_LISTED = 31;

export type AdSpendAccountRow = { accountId: string; currency: string | null; lastReadAt: string | null; lastError: string | null };
export type AdSpendNotice = { tone: "danger" | "warning" | "neutral"; text: string };
export type AdSpendCard = { label: string; value: string; description: string };
export type AdSpendView = {
  notices: AdSpendNotice[];
  cards: AdSpendCard[];
  /** Campaign (its account and whether it still spends, on a second line) · Spent · Orders · Meta's count · Confirmed · Cost per order · Cost per confirmed · Sales per EGP */
  rows: string[][];
  /** The same figures by day, or by month over a long period. Newest first. */
  daily: { by: "day" | "month"; rows: string[][] };
  /** The cheapest and the dearest campaign, and the ones with no confirmed order. Empty when nothing can be said yet. */
  verdicts: string[];
  /** When Meta last answered for the accounts ads run from: the older of the two. */
  readAt: string | null;
};

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const MONTH = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const adDayLabel = (day: string) => DAY.format(new Date(`${day}T12:00:00Z`));
export const timeLabel = (at: string) => TIME.format(new Date(at));
export const some = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${formatCount(count)} ${many}`);

export function adAccountName(accountId: string): string {
  return SATOSLIM_META_AD_ACCOUNTS.find((account) => account.id === accountId)?.name ?? `Ad account ${accountId}`;
}

/** The campaign's ad account; two campaigns of one name in one account are told apart by their Meta number. */
function whereOf(campaign: AdCampaign, all: readonly AdCampaign[]): string {
  const same = all.filter((other) => other.name === campaign.name && other.accountId === campaign.accountId).length > 1;
  return `${adAccountName(campaign.accountId)}${same ? ` · number ${campaign.id}` : ""}`;
}
export const adCampaignLabel = (campaign: AdCampaign, all: readonly AdCampaign[]) => `${campaign.name} · ${whereOf(campaign, all)}`;

/** Whether the campaign still spends, by the newest day held: a campaign often spends its first pound late in the day. */
export function adCampaignState(campaign: AdCampaign, heldTo: string): string {
  return campaign.lastSpentOn >= shiftDay(heldTo, -1) ? "Still spending" : `Last spent on ${adDayLabel(campaign.lastSpentOn)}`;
}

/** Meta counts clearly more orders after a click on the campaign's ads than the store holds with its number. */
export function metaCountsMore(campaign: AdCampaign): boolean {
  return campaign.metaOrders !== null && campaign.metaOrders >= campaign.orders + 3 && campaign.metaOrders >= campaign.orders * 1.25;
}

const egpEach = (value: number) => `${value.toFixed(2)} EGP`;
const metaCell = (count: number | null) => (count === null ? "Not read" : formatCount(count));
export const confirmedCell = (part: AdOrders) => (part.ordersAsked > 0 ? formatCount(part.confirmed) : part.orders > 0 ? "Not asked" : "None");

/** Spent · Orders · Meta's count · Confirmed · Cost per order · Cost per confirmed · Sales per EGP. TikTok's tables have no count of Meta's. */
export function moneyCells(part: AdMoney, metaCount = true): string[] {
  const order = costPerOrder(part);
  const confirmed = costPerConfirmed(part);
  const sales = salesPerEgp(part);
  return [
    part.spend > 0 ? formatEgp(part.spend) : "No spend",
    formatCount(part.orders),
    ...(metaCount ? [metaCell(part.metaOrders)] : []),
    confirmedCell(part),
    part.spend <= 0 ? "No spend" : order === null ? "No orders" : formatEgp(order),
    part.spend <= 0 ? "No spend" : part.spendAsked <= 0 ? "Not asked" : confirmed === null ? "None confirmed" : formatEgp(confirmed),
    sales === null ? "No spend" : egpEach(sales),
  ];
}

/** The equal number of days right before a period, or null when Phoenix cannot hold Meta's spend for them. */
export function periodBefore(from: string, to: string): { from: string; to: string } | null {
  const length = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const before = { from: shiftDay(from, -length), to: shiftDay(from, -1) };
  return length > 0 && before.from >= SATOSLIM_AD_SPEND_FLOOR ? before : null;
}

/** Which days the figures cover, and from which of them buyers were asked: said the same way for Meta and for TikTok. */
export function adDaysNotices(costs: { from: string; to: string }, asked: { from: string; to: string }, where: "Meta" | "TikTok"): AdSpendNotice[] {
  const { from, to } = costs;
  const notices: AdSpendNotice[] = [];
  if (from > asked.from || to < asked.to) {
    notices.push({ tone: "neutral", text: `These figures cover ${adDayLabel(from)} to ${adDayLabel(to)}, the days Phoenix holds ${where}'s spend for. Orders of other days are not counted here.` });
  }
  const askedDay = adDayLabel(SATOSLIM_CONFIRMED_FROM);
  if (to < SATOSLIM_CONFIRMED_FROM) {
    notices.push({ tone: "neutral", text: `Buyers have been asked to confirm since ${askedDay}, so these days have no cost per confirmed order.` });
  } else if (from < SATOSLIM_CONFIRMED_FROM) {
    notices.push({ tone: "neutral", text: `Buyers have been asked to confirm since ${askedDay}: the confirmed orders and their cost count from that day only.` });
  }
  return notices;
}

/** The six cards of one platform. `costs` must cover some days. */
export function adCostCards(input: {
  where: "Meta" | "TikTok";
  costs: AdCosts & { from: string; to: string };
  /** The same figures for the equal period before, when there is one. */
  before: AdCosts | null;
  asked: { from: string; to: string };
  /** The end of the first card's note. */
  spentNote: string;
  /** What ties an order to its campaign: "a campaign number". */
  tie: string;
}): AdSpendCard[] {
  const { where, costs, before, asked, spentNote, tie } = input;
  const { from, to } = costs;
  const totals = adTotals(costs);
  const notRead = adOrdersNotRead(costs).orders;
  const untied = addOrders(costs.apart.filter((part) => part.kind === "no_number")).orders;
  const confirming = to >= SATOSLIM_CONFIRMED_FROM;
  // Set beside the period before only when both are whole: a half-held period would look better or worse than it was.
  const earlier = periodBefore(asked.from, asked.to);
  const whole = from === asked.from && to === asked.to && before !== null && earlier !== null && before.from === earlier.from && before.to === earlier.to;
  const past = whole && before ? adTotals(before) : null;
  const length = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const was = (value: number | null, show: (value: number) => string) => (value === null ? "" : ` It was ${show(value)} ${length === 1 ? "the day" : `the ${length} days`} before.`);

  const order = costPerOrder(totals);
  const confirmed = costPerConfirmed(totals);
  const sales = salesPerEgp(totals);
  const tied = costPerOrder(addMoney(costs.campaigns));
  const confirmedSales = totals.spendAsked > 0 ? totals.confirmedValue / totals.spendAsked : null;
  return [
    { label: `Spent on ${where}`, value: totals.spend > 0 ? formatEgp(totals.spend) : "No spend", description: `${some(costs.campaigns.length, "campaign", "campaigns")}, ${spentNote}` },
    {
      label: "Sales for each EGP spent",
      value: sales === null ? "No spend" : egpEach(sales),
      description: `${formatEgp(totals.value)} of products ordered, returns not taken out.${confirmedSales === null ? "" : ` Confirmed orders alone: ${egpEach(confirmedSales)}.`}${was(past && salesPerEgp(past), egpEach)}`,
    },
    {
      label: `Orders from ${where}`,
      value: formatCount(totals.orders),
      description: `Of ${formatCount(totals.orders + costs.otherOrders + notRead)} live orders in the store.${totals.metaOrders === null ? "" : ` Meta counts ${formatCount(totals.metaOrders)} after a click on an ad.`}`,
    },
    {
      label: "Cost per order",
      value: totals.spend <= 0 ? "No spend" : order === null ? "No orders" : formatEgp(order),
      description: `Confirmed or not.${tied === null || untied === 0 ? "" : ` ${formatEgp(tied)} counting only orders with ${tie}.`}${was(past && costPerOrder(past), formatEgp)}`,
    },
    {
      label: "Cost per confirmed order",
      value: !confirming ? "Not asked yet" : totals.spendAsked <= 0 ? "No spend" : confirmed === null ? "None confirmed" : formatEgp(confirmed),
      description: confirming
        ? `${formatCount(totals.confirmed)} confirmed of ${some(totals.ordersAsked, "order", "orders")}${from < SATOSLIM_CONFIRMED_FROM ? ` since ${adDayLabel(SATOSLIM_CONFIRMED_FROM)}` : ""}.${totals.unreached > 0 ? ` ${some(totals.unreached, "buyer", "buyers")} never got the WhatsApp message.` : ""}${was(past && before?.from && before.from >= SATOSLIM_CONFIRMED_FROM ? costPerConfirmed(past) : null, formatEgp)}`
        : "Buyers were not asked in these days",
    },
    { label: "Canceled", value: totals.canceled > 0 ? formatCount(totals.canceled) : "None", description: `Orders from ${where} canceled in the store, in no other figure here. An order Phoenix replaced is not counted as canceled.` },
  ];
}

/** The same figures by day, or by month over a long period. Newest first. */
export function adDailyRows(days: readonly AdDay[], metaCount = true): { by: "day" | "month"; rows: string[][] } {
  const by = days.length > AD_DAYS_LISTED ? ("month" as const) : ("day" as const);
  const spans = new Map<string, AdDay[]>();
  for (const day of days) {
    const key = by === "month" ? day.day.slice(0, 7) : day.day;
    spans.set(key, [...(spans.get(key) ?? []), day]);
  }
  return {
    by,
    rows: [...spans]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([key, held]) => [by === "month" ? MONTH.format(new Date(`${key}-15T12:00:00Z`)) : adDayLabel(key), ...moneyCells(addMoney(held), metaCount)]),
  };
}

/** The cheapest and the dearest campaign, of those with enough confirmed orders to say so. `doubt` follows the dearest. */
export function adRankVerdicts(campaigns: readonly AdCampaign[], label: (campaign: AdCampaign) => string, doubt: (campaign: AdCampaign) => string = () => ""): string[] {
  const ranked = campaigns
    .flatMap((campaign) => {
      const cost = costPerConfirmed(campaign);
      return cost !== null && campaign.confirmed >= AD_RANK_MIN_CONFIRMED ? [{ campaign, cost }] : [];
    })
    .sort((a, b) => a.cost - b.cost);
  if (ranked.length < 2) return [];
  const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
  return [
    `Cheapest, of those with ${AD_RANK_MIN_CONFIRMED} or more confirmed: ${label(best.campaign)}, ${formatEgp(best.cost)} for each confirmed order.`,
    `Dearest, of those with ${AD_RANK_MIN_CONFIRMED} or more confirmed: ${label(worst.campaign)}, ${formatEgp(worst.cost)} for each confirmed order.${doubt(worst.campaign)}`,
  ];
}

export function adSpendView(input: {
  /** Null = Phoenix's own database could not be read. */
  costs: AdCosts | null;
  /** The same figures for the equal period before, when there is one. */
  before: AdCosts | null;
  accounts: AdSpendAccountRow[] | null;
  askedFrom: string;
  askedTo: string;
  now: number;
}): AdSpendView {
  const { costs, before, accounts, askedFrom, askedTo, now } = input;
  const nothing = { cards: [], rows: [], daily: { by: "day" as const, rows: [] }, verdicts: [] };
  if (!costs || !accounts) return { ...nothing, notices: [{ tone: "danger", text: "The Meta ad spend could not be read just now. It is unread, not zero." }], readAt: null };

  const inUse = SATOSLIM_AD_SPEND_ACCOUNT_IDS.map((id) => ({ id, row: accounts.find((account) => account.accountId === id) ?? null }));
  const notices: AdSpendNotice[] = [];
  for (const { id, row } of inUse) {
    const old = row?.lastReadAt ? now - Date.parse(row.lastReadAt) > AD_SPEND_STALE_MS : false;
    if (row?.lastReadAt && (old || row.lastError)) {
      notices.push({
        tone: old ? "danger" : "warning",
        text: `The spend of ${adAccountName(id)} was last read on ${timeLabel(row.lastReadAt)}${row.lastError ? `; the newest read failed: ${row.lastError}` : ""}. Money spent since then is not counted.`,
      });
    } else if (!row?.lastReadAt) {
      notices.push({ tone: "warning", text: `The spend of ${adAccountName(id)} has not been read from Meta yet${row?.lastError ? `: ${row.lastError}` : ""}.` });
    }
  }
  // An account ads do not run from holds nothing back, but a failed read of it is said: ads may have started there.
  for (const row of accounts) {
    if (row.lastError && !SATOSLIM_AD_SPEND_ACCOUNT_IDS.includes(row.accountId)) {
      notices.push({ tone: "warning", text: `The newest read of ${adAccountName(row.accountId)}, which ads do not run from, failed: ${row.lastError} If ads were started there, their spend is not counted.` });
    }
  }
  const reads = inUse.map(({ row }) => row?.lastReadAt ?? null);
  const readAt = reads.includes(null) ? null : timeLabel(reads.reduce((oldest, at) => (Date.parse(at ?? "") < Date.parse(oldest ?? "") ? at : oldest)) ?? "");
  if (costs.heldFrom === null || costs.heldTo === null) return { ...nothing, notices, readAt };
  if (costs.from === null || costs.to === null) {
    notices.push({ tone: "neutral", text: `Phoenix holds Meta's spend from ${adDayLabel(costs.heldFrom)} to ${adDayLabel(costs.heldTo)}, so there is none for these days.` });
    return { ...nothing, notices, readAt };
  }
  const { from, to, heldTo } = costs;

  const asked = { from: askedFrom, to: askedTo };
  notices.push(...adDaysNotices({ from, to }, asked, "Meta"));

  const groups = adApartGroups(costs);
  const noNumber = groups.filter((group) => !group.numbered && group.part.orders > 0);
  const noNumberOrders = addOrders(noNumber.map((group) => group.part)).orders;
  if (noNumberOrders > 0) {
    notices.push({
      tone: "neutral",
      text: `${some(noNumberOrders, "Facebook or Instagram order carries", "Facebook and Instagram orders carry")} no campaign number: ${noNumber.map((group) => `${formatCount(group.part.orders)} came ${group.phrase}`).join(", ")}. Meta's totals count them, and no campaign is given them.`,
    });
  }
  const notRead = adOrdersNotRead(costs).orders;
  if (notRead > 0) {
    notices.push({ tone: "warning", text: `${some(notRead, "order carries", "orders carry")} the campaign number of an ad account Phoenix does not read, so what ${notRead === 1 ? "it" : "they"} cost is not known and ${notRead === 1 ? "it is" : "they are"} in no Meta figure here.` });
  }

  const confirmed = costPerConfirmed(adTotals(costs));
  const cards = adCostCards({ asked, before, costs: { ...costs, from, to }, spentNote: "Facebook and Instagram, before tax", tie: "a campaign number", where: "Meta" });

  // One campaign is never folded away alone: the line would take the room its own name needs.
  const named = costs.campaigns.length > AD_ROWS_NAMED + 1 ? costs.campaigns.slice(0, AD_ROWS_NAMED) : costs.campaigns;
  const rest = costs.campaigns.slice(named.length);
  const rows = named.map((campaign) => [`${campaign.name}\n${whereOf(campaign, costs.campaigns)} · ${adCampaignState(campaign, heldTo)}${metaCountsMore(campaign) ? " · Meta counts more orders: check its ads' links" : ""}`, ...moneyCells(campaign)]);
  if (rest.length > 0) rows.push([`${formatCount(rest.length)} smaller campaigns together`, ...moneyCells(addMoney(rest))]);
  for (const { label, numbered: hasNumber, part } of groups) {
    if (part.orders > 0) rows.push([`${label}\n${hasNumber ? "Late orders" : "No campaign number"}`, "Not known", formatCount(part.orders), "Not known", confirmedCell(part), "Not known", "Not known", "Not known"]);
  }

  const verdicts = adRankVerdicts(
    costs.campaigns,
    (campaign) => adCampaignLabel(campaign, costs.campaigns),
    (worst) =>
      metaCountsMore(worst) ? ` Meta counts ${formatCount(worst.metaOrders ?? 0)} orders after a click on it and the store ${formatCount(worst.orders)}, so it may cost less than this: check its ads' links.` : "",
  );
  // Sales campaigns only: a likes or messages campaign brings no order with its number on it. One that spent its first
  // pound today or yesterday is too young: its buyers have not answered yet.
  const wasted = costs.campaigns.filter(
    (campaign) => confirmed !== null && campaign.objective === AD_SALES_OBJECTIVE && campaign.confirmed === 0 && campaign.spendAsked >= confirmed && campaign.firstDay < shiftDay(heldTo, -1),
  );
  if (wasted.length > 0) {
    verdicts.push(`Sales campaigns with no confirmed order: ${wasted.map((campaign) => adCampaignLabel(campaign, costs.campaigns)).join("; ")}. Together ${formatEgp(wasted.reduce((total, campaign) => total + campaign.spendAsked, 0))}.`);
  }
  return { notices, cards, rows, daily: adDailyRows(costs.days), verdicts, readAt };
}

// ── The alerts: a campaign that spends far more than usual for each confirmed order, and an account not read ──

/** Meta's word for a campaign made to sell on the store. */
export const AD_SALES_OBJECTIVE = "OUTCOME_SALES";
/** Looked at each day from 11:00 Cairo, over the three days before it: a buyer needs time to answer. */
export const AD_ALERT_HOURS = { from: 11, to: 20 } as const;
export const AD_ALERT_DAYS = 3;
/** The usual cost of a confirmed order is taken over this many days, and only once this many orders stand behind it. */
export const AD_ALERT_BASE_DAYS = 30;
export const AD_ALERT_MIN_BASE_CONFIRMED = 20;
/** A campaign must have spent this many times the usual cost, for each order it did get confirmed. */
export const AD_ALERT_TIMES = 3;
/** The same campaign, or account, is not named again for this many days. */
export const AD_ALERT_QUIET_DAYS = 7;
/** With this share of Meta's orders never asked, or the orders not copied for this long, "not confirmed" is Phoenix's own gap. */
export const AD_ALERT_UNREACHED_SHARE = 0.25;
export const AD_ALERT_ORDERS_OLD_MS = 6 * 60 * 60 * 1000;
/** An account ads run from that Meta has not answered for this long is told to the Super Admin. */
export const AD_ALERT_ACCOUNT_MS = 24 * 60 * 60 * 1000;
export const AD_ALERT_TITLE = "Satoslim ads";

/** `key`: the campaign's Meta number, or "account:" and the ad account's. What the week's quiet is kept by. */
export type AdSpendAlert = { key: string; text: string };

const quiet = (alertedOn: ReadonlyMap<string, string>, key: string, today: string) => {
  const last = alertedOn.get(key);
  return last !== undefined && shiftDay(last, AD_ALERT_QUIET_DAYS) > today;
};

/** Which campaigns to name today. Nothing is said when the three days, the usual cost, or the buyers' answers are not fully known. */
export function adSpendAlerts(input: {
  recent: AdCosts;
  base: AdCosts;
  from: string;
  to: string;
  today: string;
  now: number;
  /** When the store's orders were last copied. */
  ordersCopiedAt: string | null;
  alertedOn: ReadonlyMap<string, string>;
}): AdSpendAlert[] {
  const { recent, base, from, to, today, now, ordersCopiedAt, alertedOn } = input;
  if (recent.from !== from || recent.to !== to || from < SATOSLIM_CONFIRMED_FROM) return [];
  if (ordersCopiedAt === null || !(now - Date.parse(ordersCopiedAt) <= AD_ALERT_ORDERS_OLD_MS)) return [];
  const all = adTotals(recent);
  if (all.unreached > 0 && all.unreached >= all.ordersAsked * AD_ALERT_UNREACHED_SHARE) return [];
  const usual = adTotals(base);
  const usualCost = costPerConfirmed(usual);
  if (usualCost === null || usual.confirmed < AD_ALERT_MIN_BASE_CONFIRMED) return [];
  return recent.campaigns
    .filter(
      (campaign) =>
        campaign.objective === AD_SALES_OBJECTIVE &&
        campaign.spend >= usualCost * AD_ALERT_TIMES * Math.max(1, campaign.confirmed) &&
        !(campaign.unreached > 0 && campaign.unreached * 2 >= campaign.orders) &&
        !quiet(alertedOn, campaign.id, today),
    )
    .map((campaign) => {
      const cost = costPerConfirmed(campaign);
      const got = cost === null ? "with no confirmed order" : `for ${some(campaign.confirmed, "confirmed order", "confirmed orders")}${campaign.confirmed > 1 ? `, ${formatEgp(cost)} each` : ""}`;
      const orders = campaign.orders === 0 ? "No live order in the store carries its number." : `${some(campaign.orders, "live order carries", "live orders carry")} its number.`;
      const canceled = campaign.canceled > 0 ? ` ${some(campaign.canceled, "more was", "more were")} canceled.` : "";
      const meta = metaCountsMore(campaign) ? ` Meta counts ${formatCount(campaign.metaOrders ?? 0)} after a click, so check its ads' links before stopping it.` : "";
      return {
        key: campaign.id,
        text: `${adCampaignLabel(campaign, recent.campaigns)} spent ${formatEgp(campaign.spend)} from ${adDayLabel(from)} to ${adDayLabel(to)} ${got}. ${orders}${canceled}${meta} A confirmed order usually costs ${formatEgp(usualCost)} in ads.`,
      };
    });
}

/** The accounts ads run from that Meta has not answered for a day: until it does, the costs on the dashboard stand still. */
export function adAccountAlerts(input: { accounts: readonly AdSpendAccountRow[]; now: number; today: string; alertedOn: ReadonlyMap<string, string> }): AdSpendAlert[] {
  return input.accounts.flatMap((row) => {
    const key = `account:${row.accountId}`;
    if (!SATOSLIM_AD_SPEND_ACCOUNT_IDS.includes(row.accountId) || row.lastReadAt === null || quiet(input.alertedOn, key, input.today)) return [];
    if (input.now - Date.parse(row.lastReadAt) <= AD_ALERT_ACCOUNT_MS) return [];
    return [{ key, text: `Meta has not told Phoenix what ${adAccountName(row.accountId)} spent since ${timeLabel(row.lastReadAt)}${row.lastError ? `: ${row.lastError}` : "."} The ad costs on the dashboard stop there until it does.` }];
  });
}

/** Telegram takes 900 characters: alerts are never cut in the middle, and each message knows whose news it carries. */
const AD_MESSAGE_MAX = 880;
const AD_READ_ONLY_NOTE = "Phoenix only reads Meta: switching an ad off is done in Ads Manager.";

export function adAlertMessages(alerts: readonly AdSpendAlert[]): Array<{ keys: string[]; text: string }> {
  const room = AD_MESSAGE_MAX - AD_READ_ONLY_NOTE.length - 2;
  const messages: Array<{ keys: string[]; text: string }> = [];
  for (const alert of alerts) {
    const last = messages.at(-1);
    if (last && last.text.length + 2 + alert.text.length <= room) {
      last.keys.push(alert.key);
      last.text += `\n\n${alert.text}`;
    } else {
      messages.push({ keys: [alert.key], text: alert.text });
    }
  }
  return messages.map((message) => ({ keys: message.keys, text: `${message.text}\n\n${AD_READ_ONLY_NOTE}` }));
}
