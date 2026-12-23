// Satoslim ads — "the same money, the same weeks" (owner, 23 Dec 2026). The rules, pure: no network, no database.
// The reads and the saving are in ./ad-compare.ts.
//
// 🔴 A PART OF THE ADS IS JUDGED BY WHAT THE SAME MONEY BROUGHT ON THE REST OF THEM IN THE SAME WEEKS, never by its cost over
// one week, one month, or its whole life alone. Audience Network cost 98 EGP an order over its life against Facebook's 66 and
// read as dear; week for week the two were the same, because most of its money was spent in December 2026, when every ad was
// dear. That advice reached the ads team and was wrong. A place and an age are compared inside their own ad account, because
// one account costs more an order than the other and that is no place's doing.
//
// 🔴 TOO FEW ORDERS IS AN ANSWER. A difference that luck alone can make is never called dearer or cheaper.

import { formatCount, formatEgp, shiftDay } from "../summary-shape";
import { AD_SALES_OBJECTIVE, adAccountName, adDayLabel } from "./ad-spend-shape";

/** The Monday of the first week the main account spent anything. */
export const AD_SPLITS_FLOOR = "2025-05-12";
/** Each read takes this many weeks again: Meta files an order under the week of its click, and corrects the last weeks. */
export const AD_SPLITS_REREAD_WEEKS = 4;
/** The weeks are read again when the last answer is this old, or when it failed. */
export const AD_SPLITS_EVERY_MS = 5 * 60 * 60 * 1000;
/** A reading older than this is said on the dashboard. */
export const AD_SPLITS_STALE_MS = 24 * 60 * 60 * 1000;
/** "The last weeks", beside the whole time: this week and the three before it. */
export const AD_RECENT_WEEKS = 4;

export const mondayOf = (day: string) => shiftDay(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

/** The weeks one read asks Meta for, both ends Mondays: everything the first time, then the last weeks again. */
export function splitsWindow(heldTo: string | null, today: string): { from: string; to: string } {
  const to = mondayOf(today);
  const again = shiftDay(to, -7 * (AD_SPLITS_REREAD_WEEKS - 1));
  return { from: heldTo === null ? AD_SPLITS_FLOOR : heldTo < again ? heldTo : again, to };
}

export const splitsDue = (account: { readAt: string | null; error: string | null }, now: number) =>
  account.readAt === null || account.error !== null || !(now - Date.parse(account.readAt) < AD_SPLITS_EVERY_MS);

// ── The comparison ───────────────────────────────────────────────────────────────────────────────

/** `among`: the ads it is compared with. A place or an age stands among its own ad account, a campaign among them all. */
export type AdWeek = { among: string; part: string; week: string; spend: number; orders: number };
/** `unknown`: luck alone could make a difference this big. */
export type AdJudgement = "dearer" | "same" | "cheaper" | "unknown";
export type AdFair = { spend: number; orders: number; /** What the same money brought on the rest, in the same weeks. */ rest: number; judgement: AdJudgement };

/** A week in which the rest brought fewer orders than this has no price to compare with. */
export const AD_WEEK_MIN_REST = 5;
/** Below this many orders on both sides nothing is said. */
export const AD_JUDGE_MIN_ORDERS = 10;
/**
 * A difference must be this many times what luck makes, and this share of the orders, before it is named. Some sixty are
 * looked at on one page, so a smaller one would name something wrongly every week.
 */
export const AD_JUDGE_LUCK = 3;
export const AD_JUDGE_SHARE = 0.15;

/**
 * Each part against the rest of the ads it stands among, week by week. A week with nothing to compare with counts as equal, so the money
 * and the orders shown stay whole and only the compared weeks decide.
 */
export function compareFairly(weeks: readonly AdWeek[]): Map<string, AdFair> {
  const whole = new Map<string, { spend: number; orders: number }>();
  for (const { among, week, spend, orders } of weeks) {
    const held = whole.get(`${among}|${week}`) ?? { spend: 0, orders: 0 };
    whole.set(`${among}|${week}`, { spend: held.spend + spend, orders: held.orders + orders });
  }
  const sums = new Map<string, { spend: number; orders: number; equal: number; got: number; rest: number; luck: number }>();
  for (const { among, part, week, spend, orders } of weeks) {
    const sum = sums.get(part) ?? { spend: 0, orders: 0, equal: 0, got: 0, rest: 0, luck: 0 };
    sums.set(part, sum);
    sum.spend += spend;
    sum.orders += orders;
    const all = whole.get(`${among}|${week}`) ?? { spend: 0, orders: 0 };
    const other = { spend: all.spend - spend, orders: all.orders - orders };
    if (other.orders < AD_WEEK_MIN_REST || other.spend <= 0) {
      sum.equal += orders;
      continue;
    }
    const rest = (spend * other.orders) / other.spend;
    sum.got += orders;
    sum.rest += rest;
    // What luck makes: of this part's own orders, and of the price the rest gave that week.
    sum.luck += rest + (rest * rest) / other.orders;
  }
  return new Map([...sums].map(([part, sum]) => [part, { spend: sum.spend, orders: sum.orders, rest: sum.rest + sum.equal, judgement: judge(sum) }]));
}

function judge({ got, rest, luck }: { got: number; rest: number; luck: number }): AdJudgement {
  if (Math.max(got, rest) < AD_JUDGE_MIN_ORDERS) return "unknown";
  const noise = AD_JUDGE_LUCK * Math.sqrt(luck);
  const more = got - rest;
  const small = Math.abs(more) < rest * AD_JUDGE_SHARE;
  if (!small && Math.abs(more) > noise) return more < 0 ? "dearer" : "cheaper";
  // "The same" is a finding too: a big gap that may be luck, or luck that could hide half the orders, is not one.
  return small && noise <= rest / 2 ? "same" : "unknown";
}

// ── The figures (phx_satoslim_ad_compare) ────────────────────────────────────────────────────────

export type AdCompareAccount = { accountId: string; readAt: string | null; error: string | null };
type AdCompareCampaign = { id: string; accountId: string; name: string; lastSpentOn: string; week: string; spend: number; orders: number | null };
export type AdCompare = {
  weekFrom: string | null;
  weekTo: string | null;
  daysFrom: string | null;
  daysTo: string | null;
  accounts: AdCompareAccount[];
  places: AdWeek[];
  people: AdWeek[];
  /** Sales campaigns only: a likes or messages campaign brings no order to compare. */
  campaigns: AdCompareCampaign[];
};

const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const recordOf = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const rowsOf = (value: unknown) => (Array.isArray(value) ? value : []).map(recordOf);

export function parseAdCompare(raw: unknown): AdCompare {
  const data = recordOf(raw);
  const parts = (split: string): AdWeek[] =>
    rowsOf(data.parts).filter((row) => row.split === split).map((row) => ({ among: String(row.account_id), part: String(row.part), week: String(row.week), spend: num(row.spend), orders: num(row.orders) }));
  return {
    weekFrom: textOf(data.week_from),
    weekTo: textOf(data.week_to),
    daysFrom: textOf(data.days_from),
    daysTo: textOf(data.days_to),
    accounts: rowsOf(data.accounts).map((row) => ({ accountId: String(row.account_id), readAt: textOf(row.read_at), error: textOf(row.error) })),
    places: parts("place"),
    people: parts("people"),
    campaigns: rowsOf(data.campaigns)
      .filter((row) => row.objective === AD_SALES_OBJECTIVE)
      .map((row) => ({
        id: String(row.campaign_id),
        accountId: String(row.account_id),
        name: textOf(row.name) ?? "A campaign with no name",
        lastSpentOn: String(row.last_spent_on),
        week: String(row.week),
        spend: num(row.spend),
        orders: row.orders === null || row.orders === undefined ? null : num(row.orders),
      })),
  };
}

// ── What the dashboard says ──────────────────────────────────────────────────────────────────────

/** Messenger and WhatsApp took 79 EGP between them in a year and a half: alone they are never enough to say anything. */
const PLACES: Record<string, string> = { audience_network: "Audience Network", facebook: "Facebook", instagram: "Instagram", threads: "Threads" };
const OTHER_PLACES = "Other places";
const GENDERS: Record<string, string> = { female: "Women", male: "Men" };
const NOT_KNOWN = "Age or gender not known";

export const adPlaceLabel = (part: string) => PLACES[part] ?? OTHER_PLACES;

/** "female|25-34" → "Women 25 to 34". */
export function adPeopleLabel(part: string): string {
  const [gender, age = ""] = part.split("|");
  const who = GENDERS[gender];
  const range = /^(\d+)-(\d+)$/.exec(age);
  const over = /^(\d+)\+$/.exec(age);
  if (!who || (!range && !over)) return NOT_KNOWN;
  return range ? `${who} ${range[1]} to ${range[2]}` : `${who} ${over?.[1]} and over`;
}

const JUDGEMENTS: Record<AdJudgement, string> = {
  cheaper: "Cheaper than the rest",
  dearer: "Dearer than the rest",
  same: "About the same as the rest",
  unknown: "Too few orders to say",
};

export type AdCompareNotice = { tone: "danger" | "warning" | "neutral"; text: string };
export type AdCompareTable = {
  key: "places" | "people" | "campaigns";
  title: string;
  description: string;
  first: string;
  /** What the table says, in sentences: dearer, dearer lately only, cheaper, and a place taking far more of the money. */
  verdicts: string[];
  /** Name · Spent (and its share) · Orders · The rest, same money and weeks · Since the start · Last 4 weeks (and its orders) */
  rows: string[][];
};
export type AdCompareView = { notices: AdCompareNotice[]; tables: AdCompareTable[] };

/** The weeks under the names shown: parts that share one name are one part, or each would be compared with its own half. */
function underNames(weeks: readonly AdWeek[], label: (part: string) => string): AdWeek[] {
  const merged = new Map<string, AdWeek>();
  for (const row of weeks) {
    const part = label(row.part);
    const key = `${row.among}|${row.week}|${part}`;
    const held = merged.get(key);
    merged.set(key, { ...row, orders: row.orders + (held?.orders ?? 0), part, spend: row.spend + (held?.spend ?? 0) });
  }
  return [...merged.values()];
}

type Line = { name: string; under: string | null; all: AdFair; recent: AdFair | null; /** Its share of the money, 0 to 1: over the whole time, in the last weeks, and before them (null: nothing was spent before them). */ share: { all: number; recent: number; before: number | null } };

const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const percent = (share: number) => (share > 0 && share < 0.01 ? "under 1%" : `${Math.round(share * 100)}%`);
const whole = (orders: number) => formatCount(Math.round(orders));
const spent = (weeks: readonly AdWeek[]) => weeks.reduce((sum, week) => sum + week.spend, 0);

function linesOf(weeks: readonly AdWeek[], recentFrom: string, name: (part: string) => { name: string; under: string | null }): Line[] {
  const late = weeks.filter((week) => week.week >= recentFrom);
  const [all, recent] = [compareFairly(weeks), compareFairly(late)];
  const [allSpend, lateSpend] = [spent(weeks), spent(late)];
  const over = (part: number, total: number) => (total > 0 ? part / total : 0);
  return [...all].map(([part, fair]) => {
    const now = recent.get(part) ?? null;
    return {
      ...name(part),
      all: fair,
      recent: now && now.spend + now.orders > 0 ? now : null,
      share: { all: over(fair.spend, allSpend), before: allSpend > lateSpend ? (fair.spend - (now?.spend ?? 0)) / (allSpend - lateSpend) : null, recent: over(now?.spend ?? 0, lateSpend) },
    };
  });
}

const rowOf = ({ name, under, all, recent, share }: Line): string[] => [
  under ? `${name}\n${under}` : name,
  `${formatEgp(all.spend)}\n${percent(share.all)} of all, ${percent(share.recent)} lately`,
  whole(all.orders),
  whole(all.rest),
  JUDGEMENTS[all.judgement],
  recent ? `${JUDGEMENTS[recent.judgement]}\n${whole(recent.orders)} orders, the rest ${whole(recent.rest)}` : "No spend",
];

/** The one sentence each kind of finding gets. `jumps`: also name what takes far more of the money than before. */
function verdictsOf(lines: readonly Line[], jumps: boolean): string[] {
  const named = (chosen: readonly Line[], pick: (line: Line) => AdFair | null) =>
    chosen.map((line) => `${line.under ? `${line.name} · ${line.under}` : line.name} (${whole(pick(line)?.orders ?? 0)} orders, the rest ${whole(pick(line)?.rest ?? 0)})`).join("; ");
  const dear = lines.filter((line) => line.all.judgement === "dearer");
  const lately = lines.filter((line) => line.all.judgement !== "dearer" && line.recent?.judgement === "dearer");
  const cheap = lines.filter((line) => line.all.judgement === "cheaper");
  const cheapLately = lines.filter((line) => line.all.judgement !== "cheaper" && line.recent?.judgement === "cheaper");
  const grown = !jumps ? [] : lines.flatMap(({ name, share }) => (share.before !== null && share.recent >= 0.05 && share.recent >= share.before * 2 ? [`${name}, ${percent(share.recent)} in the last ${AD_RECENT_WEEKS} weeks and ${percent(share.before)} before them`] : []));
  const said: string[] = [];
  if (dear.length > 0) said.push(`Dearer than the rest since the start: ${named(dear, (line) => line.all)}.`);
  if (lately.length > 0) said.push(`Dearer in the last ${AD_RECENT_WEEKS} weeks, but not proven dearer since the start: ${named(lately, (line) => line.recent)}. Watch it before stopping it.`);
  if (dear.length + lately.length === 0) said.push("Nothing here is proven dearer than the rest for the same money in the same weeks.");
  if (cheap.length > 0) said.push(`Cheaper than the rest since the start: ${named(cheap, (line) => line.all)}.`);
  if (cheapLately.length > 0) said.push(`Cheaper in the last ${AD_RECENT_WEEKS} weeks, but not proven cheaper since the start: ${named(cheapLately, (line) => line.recent)}.`);
  if (grown.length > 0) said.push(`Taking far more of the money than before: ${grown.join("; ")}.`);
  return said;
}

export function adCompareView(input: { /** Null = Phoenix's own database could not be read. */ compare: AdCompare | null; accountIds: readonly string[]; now: number }): AdCompareView {
  const { compare, accountIds, now } = input;
  if (!compare) return { notices: [{ tone: "danger", text: "The comparison could not be read just now. It is unread, not equal." }], tables: [] };

  const notices: AdCompareNotice[] = [];
  for (const id of accountIds) {
    const account = compare.accounts.find((row) => row.accountId === id);
    const why = account?.error ? `: ${account.error}` : ".";
    if (!account?.readAt) notices.push({ tone: "warning", text: `Where the ads of ${adAccountName(id)} were shown, and to whom, has not been read from Meta yet${why}` });
    else if (now - Date.parse(account.readAt) > AD_SPLITS_STALE_MS) notices.push({ tone: "warning", text: `Where the ads of ${adAccountName(id)} were shown, and to whom, was last read on ${TIME.format(new Date(account.readAt))}${why}` });
  }

  const tables: AdCompareTable[] = [];
  const add = (table: Omit<AdCompareTable, "rows" | "verdicts">, found: Line[]) => {
    // A campaign is new or old, so its share always jumps: only a place's or an age's says something.
    if (found.length > 0) tables.push({ ...table, rows: found.map(rowOf), verdicts: verdictsOf(found, table.key !== "campaigns") });
  };

  if (compare.weekFrom && compare.weekTo) {
    const recentFrom = shiftDay(compare.weekTo, -7 * (AD_RECENT_WEEKS - 1));
    const since = `Since ${adDayLabel(compare.places.reduce((first, { week }) => (week < first ? week : first), compare.weekTo))}.`;
    const itself = (part: string) => ({ name: part, under: null });
    add(
      { key: "places", title: "Where the ads were shown", description: `${since} Audience Network is other companies' apps and sites.`, first: "Place" },
      linesOf(underNames(compare.places, adPlaceLabel), recentFrom, itself).sort((a, b) => Number(a.name === OTHER_PLACES) - Number(b.name === OTHER_PLACES) || b.all.spend - a.all.spend),
    );
    const order = (name: string) => `${name === NOT_KNOWN ? 2 : name.startsWith("Women") ? 0 : 1}${name}`;
    add(
      { key: "people", title: "Who the ads were shown to", description: `${since} Each age and gender against all the others.`, first: "Buyers" },
      linesOf(underNames(compare.people, adPeopleLabel), recentFrom, itself).sort((a, b) => (order(a.name) < order(b.name) ? -1 : 1)),
    );
  }

  if (compare.daysFrom && compare.daysTo) {
    const daysTo = compare.daysTo;
    // A week in which one campaign's orders were never read has no price: it is left out for all of them.
    const unread = new Set(compare.campaigns.filter((row) => row.orders === null).map((row) => row.week));
    const known = compare.campaigns.filter((row) => !unread.has(row.week));
    if (unread.size > 0) notices.push({ tone: "neutral", text: `${unread.size === 1 ? "One week is" : `${formatCount(unread.size)} weeks are`} left out of the campaigns below: Meta's count of orders was not read for ${unread.size === 1 ? "it" : "them"}.` });
    const running = new Map(known.filter((row) => row.lastSpentOn >= shiftDay(daysTo, -1)).map((row) => [row.id, row]));
    const found = linesOf(known.map((row) => ({ among: "all", orders: row.orders ?? 0, part: row.id, spend: row.spend, week: row.week })), shiftDay(mondayOf(daysTo), -7 * (AD_RECENT_WEEKS - 1)), (part) => {
      const campaign = running.get(part);
      return { name: campaign?.name ?? part, under: campaign ? adAccountName(campaign.accountId) : null };
    });
    add(
      { key: "campaigns", title: "Sales campaigns still spending", description: `Since ${adDayLabel(compare.daysFrom)}, or since the campaign started. Each against all the other sales campaigns of its weeks, ended ones too.`, first: "Campaign" },
      found.filter((line) => line.under !== null).sort((a, b) => (b.recent?.spend ?? 0) - (a.recent?.spend ?? 0)),
    );
  }
  return { notices, tables };
}
