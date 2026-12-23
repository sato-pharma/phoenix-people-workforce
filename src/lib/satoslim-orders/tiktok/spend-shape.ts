// Satoslim — what each order costs in TikTok ads, beside Meta's (owner, 23 Dec 2026: "Build TikTok ad cost"). The rules,
// pure: no network, no database, so the tests can load them. The reads and the saving are in ./spend.ts, the report file in
// ./report-shape.ts.
//
// 🔴 SPEND AND ORDERS MEET ON THE CAMPAIGN'S NAME, whatever its spaces and capitals: the link of a TikTok ad carries the
// name and never the number. An order whose name Phoenix holds no spend for is listed by that name and is in no figure.
//
// 🔴 "CONFIRMED" IS THE SAME COUNT AS META'S: both sections take their orders from phx_satoslim_ad_orders.
//
// 🔴 META AND TIKTOK ARE SET SIDE BY SIDE FOR EXACTLY THE SAME DAYS AND NEVER ADDED TOGETHER, and which one is dearer is said
// only by the same money in the same weeks (compareFairly), never by the two costs alone.

import {
  AD_ROWS_NAMED,
  AD_SPEND_STALE_MS,
  adCampaignState,
  adCostCards,
  adDailyRows,
  adDayLabel,
  adDaysNotices,
  addMoney,
  adOrdersNotRead,
  adRankVerdicts,
  adTotals,
  confirmedCell,
  costPerConfirmed,
  moneyCells,
  SATOSLIM_CONFIRMED_FROM,
  some,
  timeLabel,
  type AdCampaign,
  type AdCosts,
  type AdDay,
  type AdMoney,
  type AdSpendNotice,
  type AdSpendView,
} from "../meta/ad-spend-shape";
import { compareFairly, mondayOf, type AdWeek } from "../meta/ad-compare-shape";
import { formatCount, formatEgp, shiftDay } from "../summary-shape";

/** The first TikTok order came on 15 Oct 2026: nothing before this day is asked of TikTok. */
export const SATOSLIM_TIKTOK_FLOOR = "2026-10-01";
/** TikTok gives the spend by day for 30 days a request, and a run reads a day further each side. */
export const TIKTOK_RUN_MAX_DAYS = 28;
/** Each run also reads this many older days, until the floor is reached. */
export const TIKTOK_HISTORY_DAYS = 14;

/** The one spelling two names of a campaign share: phx_satoslim_tiktok_costs makes the same one. */
export const tiktokNameKey = (name: string) => name.replace(/[ \t\n\r\f\v]+/g, " ").trim().toLowerCase();

/** TikTok's "2026-12-15 13:00:00" as its day and hour, or null for anything else. */
export function tiktokHour(stat: unknown): { day: string; hour: number } | null {
  const match = typeof stat === "string" ? /^(\d{4}-\d{2}-\d{2}) (\d{2}):00:00$/.exec(stat.trim()) : null;
  const hour = match ? Number(match[2]) : Number.NaN;
  return match && hour <= 23 ? { day: match[1], hour } : null;
}

/** The older days the next run asks for, or null when everything back to the floor is held. */
export function tiktokHistoryWindow(heldFrom: string | null): { from: string; to: string } | null {
  if (heldFrom === null || heldFrom <= SATOSLIM_TIKTOK_FLOOR) return null;
  const from = shiftDay(heldFrom, -TIKTOK_HISTORY_DAYS);
  return { from: from < SATOSLIM_TIKTOK_FLOOR ? SATOSLIM_TIKTOK_FLOOR : from, to: shiftDay(heldFrom, -1) };
}

// ── What the dashboard says ──────────────────────────────────────────────────────────────────────

export type TikTokState = {
  heldFrom: string | null;
  heldTo: string | null;
  lastReadAt: string | null;
  lastError: string | null;
  reportName: string | null;
  reportLoadedAt: string | null;
};

const NOTHING = { cards: [], rows: [], daily: { by: "day" as const, rows: [] }, verdicts: [] };

const sharesName = (campaign: AdCampaign) => (campaign.ofName > 1 ? ` · ${formatCount(campaign.ofName)} campaigns share this name` : "");

/** Orders apart from every campaign's spend: "dark ad" 12 · "photos" 3. */
const byName = (costs: AdCosts, kind: "unknown" | "no_spend") =>
  costs.apart
    .filter((part) => part.kind === kind && part.orders > 0)
    .map((part) => `"${part.tag ?? ""}" ${formatCount(part.orders)}`)
    .join(" · ");

export function tiktokSpendView(input: {
  /** Null = Phoenix's own database could not be read. */
  costs: AdCosts | null;
  before: AdCosts | null;
  state: TikTokState | null;
  /** Whether this server holds the key to the TikTok ad account. */
  connected: boolean;
  askedFrom: string;
  askedTo: string;
  now: number;
}): AdSpendView {
  const { costs, before, state, connected, askedFrom, askedTo, now } = input;
  if (!costs || !state) return { ...NOTHING, notices: [{ tone: "danger", text: "The TikTok ad spend could not be read just now. It is unread, not zero." }], readAt: null };

  const notices: AdSpendNotice[] = [];
  const readAt = state.lastReadAt ? timeLabel(state.lastReadAt) : null;
  if (connected) {
    const old = state.lastReadAt ? now - Date.parse(state.lastReadAt) > AD_SPEND_STALE_MS : false;
    if (!state.lastReadAt) {
      notices.push({ tone: "warning", text: `TikTok's spend has not been read from TikTok yet${state.lastError ? `: ${state.lastError}` : "."}` });
    } else if (old || state.lastError) {
      notices.push({
        tone: old ? "danger" : "warning",
        text: `TikTok's spend was last read on ${timeLabel(state.lastReadAt)}${state.lastError ? `; the newest read failed: ${state.lastError}` : "."} Money spent since then is not counted.`,
      });
    }
  }
  if (costs.heldFrom === null || costs.heldTo === null) {
    if (!connected) notices.push({ tone: "warning", text: "Phoenix does not know yet what TikTok took: it has no access to the TikTok ad account and no report file has been loaded. It is not known, not zero." });
    return { ...NOTHING, notices, readAt };
  }
  if (!connected && state.reportLoadedAt) {
    notices.push({
      tone: "neutral",
      text: `The spend comes from the report file ${state.reportName ?? "loaded by hand"}, loaded on ${timeLabel(state.reportLoadedAt)}, by the ad account's own days. Phoenix holds ${adDayLabel(costs.heldFrom)} to ${adDayLabel(costs.heldTo)}; load a newer file to go further.`,
    });
  }
  if (costs.from === null || costs.to === null) {
    notices.push({ tone: "neutral", text: `Phoenix holds TikTok's spend from ${adDayLabel(costs.heldFrom)} to ${adDayLabel(costs.heldTo)}, so there is none for these days.` });
    return { ...NOTHING, notices, readAt };
  }
  const { from, to, heldTo } = costs;
  const asked = { from: askedFrom, to: askedTo };
  notices.push(...adDaysNotices({ from, to }, asked, "TikTok"));

  const notRead = adOrdersNotRead(costs).orders;
  if (notRead > 0) {
    notices.push({
      tone: "warning",
      text: `${some(notRead, "TikTok order carries", "TikTok orders carry")} a campaign name Phoenix holds no spend for, so ${notRead === 1 ? "it is" : "they are"} in no figure here: ${byName(costs, "unknown")}. A campaign renamed on TikTok after its link was made shows up this way.`,
    });
  }
  const nameless = costs.apart.filter((part) => part.kind === "no_number").reduce((sum, part) => sum + part.orders, 0);
  if (nameless > 0) {
    notices.push({ tone: "neutral", text: `${some(nameless, "TikTok order carries", "TikTok orders carry")} no campaign name. TikTok's totals count ${nameless === 1 ? "it" : "them"}, and no campaign is given ${nameless === 1 ? "it" : "them"}.` });
  }

  const cards = adCostCards({ asked, before, costs: { ...costs, from, to }, spentNote: "as TikTok reports it", tie: "a campaign name", where: "TikTok" });

  const named = costs.campaigns.length > AD_ROWS_NAMED + 1 ? costs.campaigns.slice(0, AD_ROWS_NAMED) : costs.campaigns;
  const rest = costs.campaigns.slice(named.length);
  const rows = named.map((campaign) => [`${campaign.name}\n${adCampaignState(campaign, heldTo)}${sharesName(campaign)}`, ...moneyCells(campaign, false)]);
  if (rest.length > 0) rows.push([`${formatCount(rest.length)} smaller campaigns together`, ...moneyCells(addMoney(rest), false)]);
  for (const part of costs.apart) {
    if (part.orders === 0 || part.kind === "unknown") continue;
    const label = part.kind === "no_spend" ? `${part.tag ?? ""}\nLate orders: it spent nothing in these days` : "With nothing on the link\nNo campaign name";
    rows.push([label, "Not known", formatCount(part.orders), confirmedCell(part), "Not known", "Not known", "Not known"]);
  }

  const verdicts = adRankVerdicts(costs.campaigns, (campaign) => campaign.name);
  // A campaign that spent its first pound today or yesterday is too young: its buyers have not answered yet.
  const usual = costPerConfirmed(adTotals(costs));
  const wasted = costs.campaigns.filter((campaign) => usual !== null && campaign.confirmed === 0 && campaign.spendAsked >= usual && campaign.firstDay < shiftDay(heldTo, -1));
  if (wasted.length > 0) {
    verdicts.push(`Campaigns with no confirmed order: ${wasted.map((campaign) => campaign.name).join("; ")}. Together ${formatEgp(wasted.reduce((sum, campaign) => sum + campaign.spendAsked, 0))}.`);
  }
  return { notices, cards, rows, daily: adDailyRows(costs.days, false), verdicts, readAt };
}

// ── Meta and TikTok, side by side ────────────────────────────────────────────────────────────────

export type AdPlacesView = {
  notices: string[];
  /** Where · Spent · Orders · Confirmed · Cost per order · Cost per confirmed · Sales per EGP */
  rows: string[][];
  verdicts: string[];
};

type DaysOf = { meta: readonly AdDay[]; tiktok: readonly AdDay[] };

/** The days both hold, by the same Cairo day: a day only one of them holds is in neither. */
function sharedDays(meta: AdCosts, tiktok: AdCosts): (DaysOf & { from: string; to: string }) | null {
  if (!meta.from || !meta.to || !tiktok.from || !tiktok.to) return null;
  const from = meta.from > tiktok.from ? meta.from : tiktok.from;
  const to = meta.to < tiktok.to ? meta.to : tiktok.to;
  if (from > to) return null;
  const within = (days: readonly AdDay[]) => days.filter((day) => day.day >= from && day.day <= to);
  return { from, to, meta: within(meta.days), tiktok: within(tiktok.days) };
}

/** One line a week, as compareFairly takes them. */
function weekly(part: string, days: readonly AdDay[], spendOf: (day: AdDay) => number, ordersOf: (day: AdDay) => number): AdWeek[] {
  const weeks = new Map<string, AdWeek>();
  for (const day of days) {
    const week = mondayOf(day.day);
    const held = weeks.get(week) ?? { among: "both", part, week, spend: 0, orders: 0 };
    weeks.set(week, { ...held, spend: held.spend + spendOf(day), orders: held.orders + ordersOf(day) });
  }
  return [...weeks.values()];
}

function placesVerdict(days: DaysOf, what: string, since: string, spendOf: (day: AdDay) => number, ordersOf: (day: AdDay) => number): string | null {
  const fair = compareFairly([...weekly("Meta", days.meta, spendOf, ordersOf), ...weekly("TikTok", days.tiktok, spendOf, ordersOf)]).get("TikTok");
  if (!fair || fair.spend <= 0) return null;
  const brought = `since ${since} its ${formatEgp(fair.spend)} brought ${formatCount(fair.orders)}, and at Meta's cost in the same weeks the same money is ${formatCount(fair.rest)}`;
  if (fair.judgement === "dearer") return `By ${what}, TikTok is dearer than Meta: ${brought}.`;
  if (fair.judgement === "cheaper") return `By ${what}, TikTok is cheaper than Meta: ${brought}.`;
  if (fair.judgement === "same") return `By ${what}, TikTok and Meta cost the same: ${brought}.`;
  return `By ${what}, it is too early to say which is dearer: ${brought}, and luck alone can make a difference like that.`;
}

/**
 * `meta` and `tiktok` are each asked for over all the days TikTok's spend is held. The table covers the days chosen, the
 * sentences under it every day both hold: one week judged alone misled the owner once. Null = there is nothing to set beside.
 */
export function adPlacesView(input: { meta: AdCosts; tiktok: AdCosts; askedFrom: string; askedTo: string }): AdPlacesView | null {
  const { meta, tiktok, askedFrom, askedTo } = input;
  const shared = sharedDays(meta, tiktok);
  if (!shared) return null;
  const chosen = (days: readonly AdDay[]) => days.filter((day) => day.day >= askedFrom && day.day <= askedTo);
  const notices: string[] = [];
  const rows: string[][] = [];
  const [metaDays, tiktokDays] = [chosen(shared.meta), chosen(shared.tiktok)];
  if (metaDays.length === 0) {
    notices.push(`Both are held from ${adDayLabel(shared.from)} to ${adDayLabel(shared.to)} only, so there is nothing to set side by side for the days chosen above.`);
  } else {
    const [first, last] = [metaDays[0].day, metaDays[metaDays.length - 1].day];
    notices.push(first === last ? `For ${adDayLabel(first)}, held for both.` : `From ${adDayLabel(first)} to ${adDayLabel(last)}, the days held for both.`);
    const line = (where: string, money: AdMoney) => rows.push([where, ...moneyCells(money, false)]);
    line("Meta\nFacebook and Instagram", addMoney(metaDays));
    line("TikTok", addMoney(tiktokDays));
  }
  const confirmedDays = { meta: shared.meta.filter((day) => day.day >= SATOSLIM_CONFIRMED_FROM), tiktok: shared.tiktok.filter((day) => day.day >= SATOSLIM_CONFIRMED_FROM) };
  const askedSince = shared.from > SATOSLIM_CONFIRMED_FROM ? shared.from : SATOSLIM_CONFIRMED_FROM;
  const verdicts = [
    placesVerdict(confirmedDays, "confirmed orders", adDayLabel(askedSince), (day) => day.spendAsked, (day) => day.confirmed),
    placesVerdict(shared, "orders, confirmed or not", adDayLabel(shared.from), (day) => day.spend, (day) => day.orders),
  ].filter((verdict): verdict is string => verdict !== null);
  return { notices, rows, verdicts };
}
