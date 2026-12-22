// Satoslim — what each order costs in Meta ads (owner, 22 Dec 2026: "built it"). The rules, pure: no network, no
// database, so the tests can load them. The reads, the saving and the alert are in ./ad-spend.ts.
//
// 🔴 SPEND AND ORDERS MEET ON META'S OWN CAMPAIGN NUMBER, which the store keeps on the order as utm_campaign. Never on
// the campaign's name (two campaigns can share one) and never on the order's source alone.
//
// 🔴 NOTHING IS SPREAD OR GUESSED: an order Meta brought with no campaign number is counted in Meta's total and shown on
// its own line, and money that brought no order stays beside its campaign.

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

/** Each run reads this many Cairo days again: Meta corrects the last days' spend after the fact. */
export const AD_SPEND_REREAD_DAYS = 7;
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

/** One row of Meta's insights: a campaign's spend in one hour of one of the account's own days. */
export type MetaSpendHour = { campaignId: string; campaignName: string; objective: string | null; day: string; hour: number; spend: number };
export type AdSpendDayRow = { campaign_id: string; campaign_name: string; objective: string | null; day: string; spend: number };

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
    const held = days.get(key) ?? { campaign_id: row.campaignId, campaign_name: row.campaignName, objective: row.objective, day, spend: 0, cents: 0 };
    held.cents += Math.round(row.spend * 100);
    held.campaign_name = row.campaignName;
    days.set(key, held);
  }
  return [...days.values()].map(({ cents, ...row }) => ({ ...row, spend: cents / 100 }));
}

/**
 * Whether the hours add up to what Meta says was spent. Meta answers an EMPTY hourly list for days it no longer keeps
 * by the hour, with no error: saved, that would read as days with no spend. A little is allowed for money spent between
 * the two reads.
 */
export function hoursAddUp(hoursTotal: number, metaTotal: number): boolean {
  return Math.abs(hoursTotal - metaTotal) <= Math.max(20, metaTotal * 0.02);
}

/** The Cairo days one run reads for one account: the last week, or everything since the last day held. */
export function spendWindow(heldTo: string | null, today: string): { from: string; to: string } {
  const week = shiftDay(today, -(AD_SPEND_REREAD_DAYS - 1));
  const from = heldTo !== null && heldTo < week ? heldTo : week;
  const last = shiftDay(from, AD_SPEND_MAX_DAYS - 1);
  return { from, to: last < today ? last : today };
}

// ── The figures (phx_satoslim_ad_costs) ──────────────────────────────────────────────────────────

export type AdOrders = { orders: number; ordersAsked: number; confirmed: number };
export type AdCampaign = AdOrders & {
  id: string;
  accountId: string;
  name: string;
  objective: string | null;
  firstDay: string;
  lastDay: string;
  spend: number;
  /** The part of the spend on days buyers were asked to confirm. */
  spendAsked: number;
};
export type AdCosts = {
  heldFrom: string | null;
  heldTo: string | null;
  /** The days the figures cover: the days asked for, held between the first and the last day read. Null = none. */
  from: string | null;
  to: string | null;
  campaigns: AdCampaign[];
  /** Orders whose campaign spent nothing in these days. */
  noSpend: AdOrders;
  /** Facebook and Instagram orders that carry no campaign number. */
  noNumber: AdOrders;
  otherOrders: number;
};

const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const recordOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const ordersOf = (value: unknown): AdOrders => {
  const row = recordOf(value);
  return { orders: num(row.orders), ordersAsked: num(row.orders_asked), confirmed: num(row.confirmed) };
};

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
    campaigns: (Array.isArray(data.campaigns) ? data.campaigns : []).map((entry) => {
      const row = recordOf(entry);
      return {
        ...ordersOf(row),
        id: String(row.campaign_id),
        accountId: String(row.account_id),
        name: textOf(row.campaign_name) ?? "A campaign with no name",
        objective: textOf(row.objective),
        firstDay: String(row.first_day),
        lastDay: String(row.last_day),
        spend: num(row.spend),
        spendAsked: num(row.spend_asked),
      };
    }),
    noSpend: ordersOf(data.no_spend),
    noNumber: ordersOf(data.no_number),
    otherOrders: num(data.other_orders),
  };
}

export type AdTotals = AdOrders & { spend: number; spendAsked: number; costPerOrder: number | null; costPerConfirmed: number | null };

/** Everything Meta took against every order Meta brought, the ones with no campaign number included. */
export function adTotals(costs: AdCosts): AdTotals {
  const parts: AdOrders[] = [...costs.campaigns, costs.noSpend, costs.noNumber];
  const sum = (pick: (part: AdOrders) => number) => parts.reduce((total, part) => total + pick(part), 0);
  const spend = costs.campaigns.reduce((total, campaign) => total + campaign.spend, 0);
  const spendAsked = costs.campaigns.reduce((total, campaign) => total + campaign.spendAsked, 0);
  const orders = sum((part) => part.orders);
  const confirmed = sum((part) => part.confirmed);
  return {
    orders,
    ordersAsked: sum((part) => part.ordersAsked),
    confirmed,
    spend,
    spendAsked,
    costPerOrder: orders > 0 ? spend / orders : null,
    costPerConfirmed: confirmed > 0 ? spendAsked / confirmed : null,
  };
}

// ── What the dashboard says ──────────────────────────────────────────────────────────────────────

/** A campaign needs this many confirmed orders before it is called the cheapest or the dearest: one order proves nothing. */
export const AD_RANK_MIN_CONFIRMED = 5;
/** The table names this many campaigns, the biggest spenders first; the rest are added up on one line. */
export const AD_ROWS_NAMED = 20;

export type AdSpendAccountRow = { accountId: string; currency: string | null; lastReadAt: string | null; lastError: string | null };
export type AdSpendNotice = { tone: "danger" | "warning" | "neutral"; text: string };
export type AdSpendCard = { label: string; value: string; description: string };
export type AdSpendView = {
  notices: AdSpendNotice[];
  cards: AdSpendCard[];
  /** Campaign · Spent · Orders · Confirmed · Cost per order · Cost per confirmed order */
  rows: string[][];
  /** The cheapest and the dearest campaign, and the ones with no confirmed order. Empty when nothing can be said yet. */
  verdicts: string[];
};

const DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const adDayLabel = (day: string) => DAY.format(new Date(`${day}T12:00:00Z`));

export function adAccountName(accountId: string): string {
  return SATOSLIM_META_AD_ACCOUNTS.find((account) => account.id === accountId)?.name ?? `Ad account ${accountId}`;
}

/** Campaign and ad account; two campaigns of one name in one account are told apart by their Meta number. */
export function adCampaignLabel(campaign: AdCampaign, all: readonly AdCampaign[]): string {
  const same = all.filter((other) => other.name === campaign.name && other.accountId === campaign.accountId).length > 1;
  return `${campaign.name} · ${adAccountName(campaign.accountId)}${same ? ` · number ${campaign.id}` : ""}`;
}

function confirmedCell(part: AdOrders): string {
  return part.ordersAsked > 0 ? formatCount(part.confirmed) : part.orders > 0 ? "Not asked" : "None";
}

type AdMoney = AdOrders & { spend: number; spendAsked: number };

function costPerConfirmedCell(part: AdMoney): string {
  if (part.spendAsked <= 0) return "Not asked yet";
  return part.confirmed > 0 ? formatEgp(part.spendAsked / part.confirmed) : "No confirmed order";
}

export function adSpendView(input: {
  /** Null = Phoenix's own database could not be read. */
  costs: AdCosts | null;
  accounts: AdSpendAccountRow[] | null;
  askedFrom: string;
  askedTo: string;
  now: number;
}): AdSpendView {
  const { costs, accounts, askedFrom, askedTo, now } = input;
  const empty = (notice: AdSpendNotice): AdSpendView => ({ notices: [notice], cards: [], rows: [], verdicts: [] });
  if (!costs || !accounts) return empty({ tone: "danger", text: "The Meta ad spend could not be read just now. It is unread, not zero." });

  const inUse = SATOSLIM_AD_SPEND_ACCOUNT_IDS.map((id) => ({ id, row: accounts.find((account) => account.accountId === id) ?? null }));
  const notices: AdSpendNotice[] = [];
  for (const { id, row } of inUse) {
    const old = row?.lastReadAt ? now - Date.parse(row.lastReadAt) > AD_SPEND_STALE_MS : false;
    if (row?.lastReadAt && (old || row.lastError)) {
      notices.push({
        tone: old ? "danger" : "warning",
        text: `The spend of ${adAccountName(id)} was last read on ${TIME.format(new Date(row.lastReadAt))}${row.lastError ? `; the newest read failed: ${row.lastError}` : ""}. Money spent since then is not counted.`,
      });
    } else if (!row?.lastReadAt) {
      notices.push({ tone: "warning", text: `The spend of ${adAccountName(id)} has not been read from Meta yet${row?.lastError ? `: ${row.lastError}` : ""}.` });
    }
  }
  if (costs.heldFrom === null || costs.heldTo === null) return { notices, cards: [], rows: [], verdicts: [] };
  if (costs.from === null || costs.to === null) {
    notices.push({ tone: "neutral", text: `Phoenix holds Meta's spend from ${adDayLabel(costs.heldFrom)} to ${adDayLabel(costs.heldTo)}, so there is none for these days.` });
    return { notices, cards: [], rows: [], verdicts: [] };
  }

  if (costs.from > askedFrom || costs.to < askedTo) {
    notices.push({ tone: "neutral", text: `These figures cover ${adDayLabel(costs.from)} to ${adDayLabel(costs.to)}, the days Phoenix holds Meta's spend for. Orders of other days are not counted here.` });
  }
  if (costs.to < SATOSLIM_CONFIRMED_FROM) {
    notices.push({ tone: "neutral", text: `Buyers have been asked to confirm since ${adDayLabel(SATOSLIM_CONFIRMED_FROM)}, so these days have no cost per confirmed order.` });
  } else if (costs.from < SATOSLIM_CONFIRMED_FROM) {
    notices.push({ tone: "neutral", text: `Buyers have been asked to confirm since ${adDayLabel(SATOSLIM_CONFIRMED_FROM)}: the confirmed orders and their cost count from that day only.` });
  }

  if (costs.noNumber.orders > 0) {
    notices.push({
      tone: "neutral",
      text: `${costs.noNumber.orders === 1 ? "1 Facebook or Instagram order carries" : `${formatCount(costs.noNumber.orders)} Facebook and Instagram orders carry`} no campaign number, because the ad's link did not put it there. Meta's totals count them; a campaign with such a link looks dearer in the table than it is.`,
    });
  }

  const totals = adTotals(costs);
  const asked = costs.to >= SATOSLIM_CONFIRMED_FROM;
  const cards: AdSpendCard[] = [
    { label: "Spent on Meta", value: formatEgp(totals.spend), description: `${formatCount(costs.campaigns.length)} ${costs.campaigns.length === 1 ? "campaign" : "campaigns"}, Facebook and Instagram` },
    { label: "Orders from Meta", value: formatCount(totals.orders), description: `Of ${formatCount(totals.orders + costs.otherOrders)} live orders; the rest came another way` },
    { label: "Cost per order", value: totals.costPerOrder === null ? "No orders" : formatEgp(totals.costPerOrder), description: "Confirmed or not" },
    {
      label: "Cost per confirmed order",
      value: !asked ? "Not asked yet" : totals.costPerConfirmed === null ? "None confirmed" : formatEgp(totals.costPerConfirmed),
      description: asked ? `${formatCount(totals.confirmed)} confirmed of ${formatCount(totals.ordersAsked)} asked` : "Buyers were not asked in these days",
    },
  ];

  const line = (label: string, part: AdMoney) => [
    label,
    formatEgp(part.spend),
    formatCount(part.orders),
    confirmedCell(part),
    part.orders > 0 ? formatEgp(part.spend / part.orders) : "No orders",
    costPerConfirmedCell(part),
  ];
  // One campaign is never folded away alone: the line would take the room its own name needs.
  const named = costs.campaigns.length > AD_ROWS_NAMED + 1 ? costs.campaigns.slice(0, AD_ROWS_NAMED) : costs.campaigns;
  const rest = costs.campaigns.slice(named.length);
  const rows = named.map((campaign) => line(adCampaignLabel(campaign, costs.campaigns), campaign));
  if (rest.length > 0) {
    const together = rest.reduce<AdMoney>(
      (sum, campaign) => ({
        confirmed: sum.confirmed + campaign.confirmed,
        orders: sum.orders + campaign.orders,
        ordersAsked: sum.ordersAsked + campaign.ordersAsked,
        spend: sum.spend + campaign.spend,
        spendAsked: sum.spendAsked + campaign.spendAsked,
      }),
      { confirmed: 0, orders: 0, ordersAsked: 0, spend: 0, spendAsked: 0 },
    );
    rows.push(line(`${formatCount(rest.length)} smaller campaigns together`, together));
  }
  const apart = (label: string, part: AdOrders) => {
    if (part.orders > 0) rows.push([label, "No spend to match", formatCount(part.orders), confirmedCell(part), "Not known", "Not known"]);
  };
  apart("Facebook and Instagram orders with no campaign number", costs.noNumber);
  apart("Orders from campaigns that spent nothing in these days", costs.noSpend);

  const verdicts: string[] = [];
  const ranked = costs.campaigns
    .filter((campaign) => campaign.confirmed >= AD_RANK_MIN_CONFIRMED && campaign.spendAsked > 0)
    .map((campaign) => ({ campaign, cost: campaign.spendAsked / campaign.confirmed }))
    .sort((a, b) => a.cost - b.cost);
  if (ranked.length >= 2) {
    const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
    verdicts.push(`Cheapest, of those with ${AD_RANK_MIN_CONFIRMED} or more confirmed: ${adCampaignLabel(best.campaign, costs.campaigns)}, ${formatEgp(best.cost)} for each confirmed order.`);
    verdicts.push(`Dearest, of those with ${AD_RANK_MIN_CONFIRMED} or more confirmed: ${adCampaignLabel(worst.campaign, costs.campaigns)}, ${formatEgp(worst.cost)} for each confirmed order.`);
  }
  const wasted = costs.campaigns.filter((campaign) => totals.costPerConfirmed !== null && campaign.confirmed === 0 && campaign.spendAsked >= totals.costPerConfirmed);
  if (wasted.length > 0) {
    const money = wasted.reduce((total, campaign) => total + campaign.spendAsked, 0);
    verdicts.push(`No confirmed order: ${wasted.map((campaign) => adCampaignLabel(campaign, costs.campaigns)).join("; ")}. Together ${formatEgp(money)}.`);
  }
  return { notices, cards, rows, verdicts };
}

// ── The alert: a campaign that spends with no confirmed order behind it ──────────────────────────

/** Looked at each day from 11:00 Cairo, over the three days before it: a buyer needs time to answer. */
export const AD_ALERT_HOURS = { from: 11, to: 20 } as const;
export const AD_ALERT_DAYS = 3;
/** The usual cost of a confirmed order is taken over this many days, and only once this many orders stand behind it. */
export const AD_ALERT_BASE_DAYS = 30;
export const AD_ALERT_MIN_BASE_CONFIRMED = 20;
/** A campaign must have spent this many times the usual cost of a confirmed order. */
export const AD_ALERT_TIMES = 3;
/** The same campaign is not named again for this many days. */
export const AD_ALERT_QUIET_DAYS = 7;
export const AD_ALERT_TITLE = "Satoslim ads";

export type AdSpendAlert = { campaignId: string; text: string };

/** Which campaigns to name today. Nothing is said when the three days, or the usual cost, are not fully known. */
export function adSpendAlerts(input: { recent: AdCosts; base: AdCosts; from: string; to: string; today: string; alertedOn: ReadonlyMap<string, string> }): AdSpendAlert[] {
  const { recent, base, from, to, today, alertedOn } = input;
  if (recent.from !== from || recent.to !== to || from < SATOSLIM_CONFIRMED_FROM) return [];
  const usual = adTotals(base);
  if (usual.costPerConfirmed === null || usual.confirmed < AD_ALERT_MIN_BASE_CONFIRMED) return [];
  const line = usual.costPerConfirmed * AD_ALERT_TIMES;
  return recent.campaigns
    .filter((campaign) => {
      const last = alertedOn.get(campaign.id);
      // Only a campaign made to sell on the store: a likes or messages campaign brings no order with its number on it.
      return campaign.objective === "OUTCOME_SALES" && campaign.confirmed === 0 && campaign.spend >= line && (!last || shiftDay(last, AD_ALERT_QUIET_DAYS) <= today);
    })
    .map((campaign) => ({
      campaignId: campaign.id,
      text:
        `${adCampaignLabel(campaign, recent.campaigns)} spent ${formatEgp(campaign.spend)} from ${adDayLabel(from)} to ${adDayLabel(to)} with no confirmed order. ` +
        `${campaign.orders === 0 ? "No order came from it." : campaign.orders === 1 ? "1 order came from it, not confirmed." : `${formatCount(campaign.orders)} orders came from it, none confirmed.`} ` +
        `A confirmed order usually costs ${formatEgp(usual.costPerConfirmed ?? 0)} in ads.` +
        (recent.noNumber.orders > 0 ? ` ${formatCount(recent.noNumber.orders)} of Meta's orders in those days carry no campaign number, so check the ad's link too.` : ""),
    }));
}
