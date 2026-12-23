// Satoslim ads — "the same money, the same weeks" (owner, 23 Dec 2026). Every door is injected: no network, no database.
//
// What is pinned here:
//   · a part that spent when every ad was dear is not called dear, and one that is dear in the same weeks is;
//   · an ad account that costs more is no place's or age's doing;
//   · a gap that luck could make is "Too few orders to say", never dearer, cheaper or the same;
//   · Meta's weeks are read with GET only, whole, and refused when a split does not add up to the week;
//   · a failed read keeps the weeks held, says why, and costs only its own account;
//   · a week whose orders were never read is left out and said, and nothing unread is a zero;
//   · the section is the Super Admin's alone.
//
// The SQL is run, not read, by supabase/scripts/20261223_satoslim_ad_costs_check.sql (on staging).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { readAccountAdSplits, runSatoslimAdSplits, type AdSplitsDeps } from "../src/lib/satoslim-orders/meta/ad-compare.ts";
import {
  AD_JUDGE_LUCK,
  AD_SPLITS_EVERY_MS,
  AD_SPLITS_FLOOR,
  AD_SPLITS_STALE_MS,
  adCompareView,
  adPeopleLabel,
  adPlaceLabel,
  compareFairly,
  mondayOf,
  parseAdCompare,
  splitsDue,
  splitsWindow,
  type AdWeek,
} from "../src/lib/satoslim-orders/meta/ad-compare-shape.ts";
import { SATOSLIM_AD_SPEND_ACCOUNT_IDS } from "../src/lib/satoslim-orders/meta/ad-spend-shape.ts";
import type { MetaFetch } from "../src/lib/satoslim-orders/meta/health.ts";
import { shiftDay } from "../src/lib/satoslim-orders/summary-shape.ts";

// Built at run time so no token-shaped text sits in the repository.
const TOKEN = ["EAA", "phoenixtesttoken".repeat(3)].join("");
const [NEW, MAIN] = SATOSLIM_AD_SPEND_ACCOUNT_IDS;
const NOW = new Date("2026-12-23T00:30:00.000Z"); // Wednesday 23 Dec, 02:30 in Cairo
const THIS_WEEK = "2026-12-21";
const weekAgo = (weeks: number) => shiftDay(THIS_WEEK, -7 * weeks);

/** One part's weeks: [weeks ago, spend, orders]. */
const weeksOf = (part: string, weeks: Array<[number, number, number]>, among = MAIN): AdWeek[] => weeks.map(([ago, spend, orders]) => ({ among, orders, part, spend, week: weekAgo(ago) }));
const judged = (weeks: AdWeek[], part: string) => compareFairly(weeks).get(part)?.judgement;

function aDearMonthIsNoPartsFault() {
  // Ten cheap weeks at 50 EGP an order and two dear ones at 200. The apps took most of their money in the dear ones.
  const cheap = Array.from({ length: 10 }, (_, i) => i + 2);
  const facebook = weeksOf("facebook", [...cheap.map((ago): [number, number, number] => [ago, 10_000, 200]), [1, 10_000, 50], [0, 10_000, 50]]);
  const apps = weeksOf("audience_network", [...cheap.map((ago): [number, number, number] => [ago, 500, 10]), [1, 5000, 25], [0, 5000, 25]]);
  const spent = (rows: AdWeek[]) => rows.reduce((sum, row) => sum + row.spend, 0) / rows.reduce((sum, row) => sum + row.orders, 0);
  assert.ok(spent(apps) > spent(facebook) * 1.7, "over their whole life the apps look 1.7 times as dear…");
  const fair = compareFairly([...facebook, ...apps]).get("audience_network");
  assert.deepEqual([fair?.orders, Math.round(fair?.rest ?? 0), fair?.judgement], [150, 150, "same"], "🔒 …and week for week they cost the same: the advice that was wrong");

  const dear = weeksOf("audience_network", [...cheap.map((ago): [number, number, number] => [ago, 500, 4]), [1, 5000, 12], [0, 5000, 12]]);
  assert.equal(judged([...facebook, ...dear], "audience_network"), "dearer", "one that is dear in the same weeks is still named");
  const good = weeksOf("audience_network", [...cheap.map((ago): [number, number, number] => [ago, 500, 20]), [1, 5000, 50], [0, 5000, 50]]);
  assert.equal(judged([...facebook, ...good], "audience_network"), "cheaper");
}

function aDearAccountIsNoPartsFault() {
  // The newer account costs twice as much an order, on every place alike. Threads runs almost only there.
  const rows = [
    ...weeksOf("facebook", [[0, 50_000, 1000], [1, 50_000, 1000]], MAIN),
    ...weeksOf("threads", [[0, 500, 10], [1, 500, 10]], MAIN),
    ...weeksOf("facebook", [[0, 20_000, 200], [1, 20_000, 200]], NEW),
    ...weeksOf("threads", [[0, 20_000, 200], [1, 20_000, 200]], NEW),
  ];
  assert.equal(judged(rows, "threads"), "same", "🔒 a place is compared inside its own ad account");
  const read = parseAdCompare({ parts: rows.map(({ among, ...row }) => ({ ...row, account_id: among, split: "place" })) });
  assert.deepEqual(read.places, rows, "🔒 and it still is once the figures come from the database");
  assert.equal(judged(rows.map((row) => ({ ...row, among: "all" })), "threads"), "dearer", "poured together, the account's price would be blamed on the place");
}

function luckIsNeverAFinding() {
  const against = (orders: number, rest: number) => judged([...weeksOf("rest", [[0, rest * 1000, rest * 100]]), ...weeksOf("part", [[0, rest * 10, orders]])], "part");
  assert.equal(against(139, 175), "unknown", "🔒 women 65 and over, 23 Dec 2026: 2.7 times luck, on a page that looks at sixty");
  assert.equal(against(120, 175), "dearer");
  assert.equal(against(1000, 1000), "same");
  assert.equal(against(900, 1000), "same", "a gap luck does not explain but too small to act on");
  assert.equal(against(29, 38), "unknown", "🔒 a gap that may be luck is not 'the same' either");
  assert.equal(against(0, 9), "unknown", "nine orders missing is not yet a verdict");
  assert.equal(against(0, 20), "dearer");
  assert.equal(against(9, 1), "unknown", "nor are nine orders where one was due");
  assert.ok(AD_JUDGE_LUCK >= 3, "🔒 never loosened: one page looks at some sixty differences");

  // A week in which the rest brought nearly nothing has no price: the orders stay in the sums and decide nothing.
  const alone = compareFairly([...weeksOf("a", [[1, 9000, 300], [0, 1000, 100]]), ...weeksOf("b", [[1, 10, 1], [0, 1000, 100]])]).get("a");
  assert.deepEqual(alone, { judgement: "same", orders: 400, rest: 400, spend: 10_000 });
}

function theWeeksReadLeaveNoGap() {
  for (const [day, monday] of [["2026-12-21", "2026-12-21"], ["2026-12-27", "2026-12-21"], ["2027-01-01", "2026-12-28"]]) assert.equal(mondayOf(day), monday);
  assert.equal(mondayOf(AD_SPLITS_FLOOR), AD_SPLITS_FLOOR, "🔒 the database takes Mondays only");
  assert.deepEqual(splitsWindow(null, "2026-12-23"), { from: AD_SPLITS_FLOOR, to: "2026-12-21" });
  assert.deepEqual(splitsWindow("2026-12-21", "2026-12-23"), { from: "2026-11-30", to: "2026-12-21" }, "four weeks again: Meta files an order under the week of its click");
  assert.deepEqual(splitsWindow("2026-10-05", "2026-12-23"), { from: "2026-10-05", to: "2026-12-21" }, "🔒 after an outage the read starts where the weeks held end");

  const at = (ago: number, error: string | null = null) => splitsDue({ error, readAt: new Date(NOW.getTime() - ago).toISOString() }, NOW.getTime());
  assert.deepEqual([at(AD_SPLITS_EVERY_MS - 1), at(AD_SPLITS_EVERY_MS), at(1, "Meta did not answer in time.")], [false, true, true]);
  assert.equal(splitsDue({ error: null, readAt: null }, NOW.getTime()), true);
}

type Line = Record<string, unknown>;
const line = (week: string, spend: string, over: Line = {}): Line => ({ date_start: week, spend, ...over });
const bought = (clicked: string) => ({ actions: [{ action_type: "purchase", value: "99", "1d_view": "5", "7d_click": clicked }] });
const WHOLE = [line("2026-12-14", "1000", bought("9")), line("2026-12-21", "200")];
const PLACES = [line("2026-12-14", "900", { publisher_platform: "facebook", ...bought("8") }), line("2026-12-14", "100", { publisher_platform: "audience_network", ...bought("1") }), line("2026-12-21", "200", { publisher_platform: "facebook" })];
const PEOPLE = [line("2026-12-14", "1000", { age: "25-34", gender: "female", ...bought("9") }), line("2026-12-21", "200", { age: "65+", gender: "male" })];

async function readWeeks(whole: Line[] = WHOLE, places: Line[] = PLACES, people: Line[] = PEOPLE) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = (async (url: unknown, init: RequestInit = {}) => {
    calls.push({ init, url: String(url) });
    const data = String(url).includes("publisher_platform") ? places : String(url).includes("age,gender") ? people : whole;
    return new Response(JSON.stringify({ data }), { status: 200 });
  }) as unknown as MetaFetch;
  return { calls, reading: await readAccountAdSplits(MAIN, "2026-12-14", "2026-12-21", TOKEN, fetcher) };
}

async function metasWeeksAreReadWholeOrRefused() {
  const { calls, reading } = await readWeeks();
  assert.ok(reading.ok);
  assert.deepEqual(reading.value.map((row) => [row.split, row.part, row.week, row.spend, row.meta_orders]), [
    ["place", "facebook", "2026-12-14", 900, 8],
    ["place", "audience_network", "2026-12-14", 100, 1],
    ["place", "facebook", "2026-12-21", 200, 0],
    ["people", "female|25-34", "2026-12-14", 1000, 9],
    ["people", "male|65+", "2026-12-21", 200, 0],
  ], "orders after a click only");
  assert.equal(calls.length, 3, "the whole, the places and the people");
  for (const { init, url } of calls) {
    assert.ok(!url.includes(TOKEN) && !url.includes("access_token"), "🔒 the token is never in an address");
    assert.equal(init.method ?? "GET", "GET", "🔒 READ ONLY");
    assert.ok(url.includes("time_increment=7") && decodeURIComponent(url).includes('{"since":"2026-12-14","until":"2026-12-27"}'), "whole weeks, from a Monday to a Sunday");
  }

  const why = async (...lists: Parameters<typeof readWeeks>) => {
    const { reading: answer } = await readWeeks(...lists);
    return answer.ok ? "taken" : answer.reason;
  };
  assert.match(await why(WHOLE, PLACES.slice(1)), /by place does not add up.*14 Dec 2026/, "🔒 a place Meta left out is never read as no spend");
  assert.match(await why(WHOLE, PLACES, PEOPLE.slice(0, 1)), /by age and gender does not add up.*21 Dec 2026/);
  assert.match(await why([...WHOLE, line("2026-12-28", "500")]), /by place does not add up.*28 Dec 2026/, "a week the split has nothing for");
  assert.match(await why([line("2026-12-15", "1000")]), /could not read/, "🔒 a week that does not start on a Monday would be saved under the wrong one");
  assert.match(await why(WHOLE, [line("2026-12-14", "1000")]), /could not read/, "a line that names no place");
  assert.match(await why(WHOLE, PLACES, [line("2026-12-14", "1000", { gender: "female" })]), /could not read/, "nor one with half its name");
}

async function oneAccountsTroubleIsItsOwn() {
  const run = async (over: Partial<AdSplitsDeps> = {}) => {
    const log: string[] = [];
    const deps: AdSplitsDeps = {
      accounts: async () => [],
      read: async (id, from, to) => (log.push(`read ${id} ${from} ${to}`), { ok: true, value: [] }),
      save: async (id, from, to) => (log.push(`save ${id} ${from} ${to}`), 5),
      saveFailure: async (id, reason) => void log.push(`failure ${id} ${reason}`),
      ...over,
    };
    return { log, result: await runSatoslimAdSplits(TOKEN, NOW, deps).catch((error: Error) => error.message) };
  };
  const fresh = { accountId: NEW, error: null, readAt: new Date(NOW.getTime() - 60_000).toISOString(), splitsTo: "2026-12-21" };

  const mixed = await run({ accounts: async () => [fresh] });
  assert.deepEqual(mixed.log, [`read ${MAIN} ${AD_SPLITS_FLOOR} 2026-12-21`, `save ${MAIN} ${AD_SPLITS_FLOOR} 2026-12-21`], "only the account that is due is asked for, and what was asked is what is saved");
  assert.deepEqual(mixed.result, { failed: 0, read: 1, rows: 5 });

  const down = await run({ read: async (id) => (id === MAIN ? { ok: false, reason: "Meta did not answer in time.", refused: false } : { ok: true, value: [] }) });
  assert.deepEqual(down.result, { failed: 1, read: 1, rows: 5 });
  assert.ok(down.log.includes(`failure ${MAIN} Meta did not answer in time.`) && !down.log.some((entry) => entry.startsWith(`save ${MAIN}`)), "🔒 a failed read saves its reason and no weeks");
  const thrown = await run({ read: async () => Promise.reject(new Error("not JSON")) });
  assert.deepEqual(thrown.log, [NEW, MAIN].map((id) => `failure ${id} Phoenix could not work out Meta's answer.`));

  const broken = await run({ save: async (id) => (id === NEW ? Promise.reject(new Error("the database is away")) : 5) });
  assert.equal(broken.result, "the database is away", "🔒 never reported as a good run");
  assert.ok(broken.log.includes(`read ${MAIN} ${AD_SPLITS_FLOOR} 2026-12-21`), "and the other account still had its turn");
}

const ACCOUNTS = SATOSLIM_AD_SPEND_ACCOUNT_IDS.map((account_id) => ({ account_id, error: null, read_at: "2026-12-22T22:00:00.000Z" }));
type Part = [split: "place" | "people", part: string, ago: number, spend: number, orders: number];
const viewOf = (parts: Part[], over: Record<string, unknown> = {}) =>
  adCompareView({
    accountIds: SATOSLIM_AD_SPEND_ACCOUNT_IDS,
    compare: parseAdCompare({
      accounts: ACCOUNTS,
      campaigns: [],
      parts: parts.map(([split, part, ago, spend, orders]) => ({ account_id: MAIN, orders, part, spend, split, week: weekAgo(ago) })),
      week_from: AD_SPLITS_FLOOR,
      week_to: THIS_WEEK,
      ...over,
    }),
    now: NOW.getTime(),
  });
const campaign = (id: string, ago: number, spend: number, orders: number | null, over: Record<string, unknown> = {}) => ({ account_id: MAIN, campaign_id: id, last_spent_on: "2026-12-22", name: `Ad ${id}`, objective: "OUTCOME_SALES", orders, spend, week: weekAgo(ago), ...over });

function thePageSaysWhatWasFound() {
  const seen = viewOf([
    ["place", "facebook", 6, 90_000, 1800], ["place", "instagram", 6, 9000, 180], ["place", "audience_network", 6, 1000, 20],
    ["place", "facebook", 1, 80_000, 800], ["place", "instagram", 1, 10_000, 40], ["place", "audience_network", 1, 10_000, 100],
    ["place", "messenger", 1, 30, 1], ["place", "whatsapp", 1, 40, 0], ["place", "a place added one day", 6, 9, 0],
  ]);
  assert.deepEqual(seen.notices, []);
  const [places] = seen.tables;
  assert.deepEqual([seen.tables.length, places.key, places.description], [1, "places", "Since 9 Nov 2026. Audience Network is other companies' apps and sites."], "since the first week there was any spend");
  assert.deepEqual(places.rows.map((row) => row[0]), ["Facebook", "Instagram", "Audience Network", "Other places"], "the most spent first, and the few pounds elsewhere together, last");
  assert.deepEqual(places.rows[1], ["Instagram", "19,000 EGP\n9% of all, 10% lately", "220", "280", "Dearer than the rest", "Dearer than the rest\n40 orders, the rest 100"]);
  assert.deepEqual(places.rows[3].slice(1), ["79 EGP\nunder 1% of all, under 1% lately", "1", "1", "Too few orders to say", "Too few orders to say\n1 orders, the rest 1"]);
  assert.deepEqual(places.verdicts, [
    "Dearer than the rest since the start: Instagram (220 orders, the rest 280).",
    "Cheaper in the last 4 weeks, but not proven cheaper since the start: Facebook (800 orders, the rest 562).",
    "Taking far more of the money than before: Audience Network, 10% in the last 4 weeks and under 1% before them.",
  ]);

  // Dear for a month in a good life: said as that, never as "stop it".
  const lately = viewOf([["place", "facebook", 9, 100_000, 5000], ["place", "instagram", 9, 100_000, 5000], ["place", "facebook", 0, 10_000, 100], ["place", "instagram", 0, 10_000, 40], ["place", "threads", 9, 2000, 100]]).tables[0];
  assert.deepEqual(lately.verdicts, [
    "Dearer in the last 4 weeks, but not proven dearer since the start: Instagram (40 orders, the rest 100). Watch it before stopping it.",
    "Cheaper in the last 4 weeks, but not proven cheaper since the start: Facebook (100 orders, the rest 40).",
  ], "🔒 the December that misled him");
  assert.equal(lately.rows[2][5], "No spend", "a place that spent nothing lately is not judged on it");
  assert.deepEqual(viewOf([["place", "facebook", 0, 1000, 100], ["place", "instagram", 0, 1000, 100]]).tables[0].verdicts, ["Nothing here is proven dearer than the rest for the same money in the same weeks."]);

  assert.deepEqual(["female|25-34", "male|65+", "unknown|25-34", "female|Unknown", "rubbish"].map(adPeopleLabel), ["Women 25 to 34", "Men 65 and over", "Age or gender not known", "Age or gender not known", "Age or gender not known"]);
  assert.equal(adPlaceLabel("messenger"), "Other places");
  const others = viewOf([["place", "facebook", 0, 300, 30], ["place", "messenger", 0, 100, 30], ["place", "whatsapp", 0, 100, 0]]).tables[0].rows[1];
  assert.deepEqual(others.slice(2, 4), ["30", "20"], "🔒 places that share a name are compared with the others, never with their own half");
  const people = viewOf([["people", "male|18-24", 0, 100, 10], ["people", "unknown|18-24", 0, 100, 30], ["people", "unknown|25-34", 0, 100, 0], ["people", "female|65+", 0, 100, 10], ["people", "female|18-24", 0, 100, 10]]).tables[0];
  assert.deepEqual(people.rows.map((row) => [row[0], row[2], row[3]]), [["Women 18 to 24", "10", "13"], ["Women 65 and over", "10", "13"], ["Men 18 to 24", "10", "13"], ["Age or gender not known", "30", "20"]], "🔒 the unknown stand together and are compared with the others, never with their own half");
}

function theCampaignsStillSpendingAreCompared() {
  const table = (campaigns: unknown[], over: Record<string, unknown> = {}) => viewOf([], { campaigns, days_from: "2025-12-01", days_to: "2026-12-23", week_from: null, week_to: null, ...over });
  const rows = [
    campaign("1", 8, 10_000, 200), campaign("1", 0, 10_000, 100),
    campaign("2", 0, 10_000, 30, { account_id: NEW }),
    campaign("3", 8, 10_000, 100, { last_spent_on: "2026-11-01" }),
    campaign("4", 0, 90_000, 0, { objective: "OUTCOME_ENGAGEMENT" }),
  ];
  const [seen] = table(rows).tables;
  assert.deepEqual(seen.rows.map((row) => [row[0], row[2], row[3]]), [["Ad 1\nSatoslim", "300", "130"], ["Ad 2\nSatoslim new", "30", "100"]], "🔒 an ended campaign is not listed and still compared with; a likes campaign, never");
  assert.deepEqual(seen.verdicts, [
    "Dearer than the rest since the start: Ad 2 · Satoslim new (30 orders, the rest 100).",
    "Cheaper than the rest since the start: Ad 1 · Satoslim (300 orders, the rest 130).",
  ], "a new campaign's share always jumps, so it is never said");

  const unread = table([...rows, campaign("1", 3, 500, null), campaign("2", 3, 500, 40)]);
  assert.deepEqual(unread.tables[0].rows.map((row) => row[2]), ["300", "30"], "🔒 a week with a count never read is left out for them all");
  assert.deepEqual(unread.notices.map((notice) => notice.text), ["One week is left out of the campaigns below: Meta's count of orders was not read for it."]);
}

function nothingUnreadIsEqual() {
  const away = adCompareView({ accountIds: SATOSLIM_AD_SPEND_ACCOUNT_IDS, compare: null, now: NOW.getTime() });
  assert.deepEqual([away.tables, away.notices[0].tone, /unread, not equal/.test(away.notices[0].text)], [[], "danger", true]);

  const never = viewOf([], { accounts: [{ account_id: NEW, error: "Meta did not answer in time.", read_at: null }], week_from: null, week_to: null });
  assert.deepEqual(never.tables, []);
  assert.deepEqual(never.notices.map((notice) => notice.text), [
    "Where the ads of Satoslim new were shown, and to whom, has not been read from Meta yet: Meta did not answer in time.",
    "Where the ads of Satoslim were shown, and to whom, has not been read from Meta yet.",
  ]);
  const read = (ago: number) => viewOf([], { accounts: [ACCOUNTS[0], { account_id: MAIN, error: "Meta did not answer in time.", read_at: new Date(NOW.getTime() - ago).toISOString() }] }).notices.map((notice) => notice.text);
  assert.deepEqual(read(AD_SPLITS_STALE_MS), [], "one missed read is caught up five hours later, and is no news");
  assert.deepEqual(read(AD_SPLITS_STALE_MS + 60_000), ["Where the ads of Satoslim were shown, and to whom, was last read on 22 Dec, 02:29: Meta did not answer in time."]);
}

function theSectionIsHisAlone() {
  const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const dashboard = source("src/components/admin/satoslim/satoslim-dashboard.tsx");
  assert.ok(dashboard.includes("{canSeeSatoslimAdSpend(role) ? <SatoslimAdCompare /> : null}"), "🔒 drawn and read only behind the ad costs' own gate");
  assert.equal(dashboard.split("<SatoslimAdCompare ").length - 1, 1);
  const columns = dashboard.slice(dashboard.indexOf("const adCompareColumns"), dashboard.indexOf("async function SatoslimAdCompare"));
  assert.equal([...columns.matchAll(/width: "(\d+)%"/g)].reduce((sum, match) => sum + Number(match[1]), 0), 100, "🔒 the table fits its frame");
  assert.doesNotMatch(source("src/lib/satoslim-orders/meta/ad-compare.ts") + source("src/lib/satoslim-orders/meta/insights.ts"), /method:\s*"|access_token|sendEmail|queueEmail|resend/i, "🔒 read only, and never an email");
}

export async function runSatoslimAdCompareTests() {
  aDearMonthIsNoPartsFault();
  aDearAccountIsNoPartsFault();
  luckIsNeverAFinding();
  theWeeksReadLeaveNoGap();
  await metasWeeksAreReadWholeOrRefused();
  await oneAccountsTroubleIsItsOwn();
  thePageSaysWhatWasFound();
  theCampaignsStillSpendingAreCompared();
  nothingUnreadIsEqual();
  theSectionIsHisAlone();
}
