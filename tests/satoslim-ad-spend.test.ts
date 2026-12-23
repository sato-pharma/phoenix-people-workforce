// Satoslim — what each order costs in Meta ads (owner, 22 Dec 2026). Every door is injected: no network, no database, no send.
//
// What is pinned here:
//   · an ad account's hour is filed under its CAIRO day, whatever clock the account keeps;
//   · every call is a GET with the token in the header only; a reading that does not add up DAY BY DAY is refused, never saved;
//   · a failed read or save costs only its own account, and an outage is caught up without leaving a gap;
//   · confirmed orders and their cost count only from the day buyers were asked;
//   · orders that stand beside no spend are shown by how they came, and one of an unread ad account is in no Meta figure;
//   · Meta's own count stands beside the store's, and a day without it is "Not read", never a number too low;
//   · nothing unread is a zero, nobody is named on answers Phoenix does not have, and one campaign is not named twice in a week;
//   · the Excel is the Super Admin's alone and adds up only the rows shown.
//
// The SQL behind the figures is run, not read, by supabase/scripts/20261223_satoslim_ad_costs_check.sql (on staging).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import ExcelJS from "exceljs";

import { canSeeSatoslimAdSpend } from "../src/lib/satoslim-orders/access.ts";
import { COMMENT_CAMPAIGN } from "../src/lib/satoslim-orders/comments/rules.ts";
import { deliverAdAlerts, readAccountAdSpend, runSatoslimAdSpend, type AdSpendDeps, type AdSpendReading } from "../src/lib/satoslim-orders/meta/ad-spend.ts";
import {
  AD_DAYS_LISTED,
  AD_ROWS_NAMED,
  adAccountAlerts,
  adAlertMessages,
  adCampaignState,
  adOrdersNotRead,
  adSpendAlerts,
  adSpendView,
  adTotals,
  cairoDayOfAccountHour,
  cairoSpendDays,
  costPerConfirmed,
  dayThatDoesNotAddUp,
  hourOfMetaBucket,
  metaCountsMore,
  parseAdCosts,
  periodBefore,
  salesPerEgp,
  SATOSLIM_AD_SPEND_ACCOUNT_IDS,
  spendWindow,
  type AdCosts,
} from "../src/lib/satoslim-orders/meta/ad-spend-shape.ts";
import { buildSatoslimAdCostsExport } from "../src/lib/satoslim-orders/meta/ad-spend-workbook.ts";
import type { MetaFetch } from "../src/lib/satoslim-orders/meta/health.ts";
import { SATOSLIM_META_AD_ACCOUNTS } from "../src/lib/satoslim-orders/meta/health-shape.ts";

// Built at run time so no token-shaped text sits in the repository.
const TOKEN = ["EAA", "phoenixtesttoken".repeat(3)].join("");
const [NEW, MAIN] = SATOSLIM_AD_SPEND_ACCOUNT_IDS;
const SPARE = SATOSLIM_META_AD_ACCOUNTS.find((account) => !account.inUse)?.id ?? "";
const NOW = Date.parse("2026-12-22T20:00:00.000Z");

function anHourBelongsToItsCairoDay() {
  // The main account runs 12 hours behind UTC: its 15 Dec starts at 14:00 on 15 Dec in Cairo (UTC+2).
  assert.equal(cairoDayOfAccountHour("2026-12-15", 0, "Etc/GMT+12"), "2026-12-15");
  assert.equal(cairoDayOfAccountHour("2026-12-15", 9, "Etc/GMT+12"), "2026-12-15", "23:30 in Cairo is still the 15th");
  assert.equal(cairoDayOfAccountHour("2026-12-15", 10, "Etc/GMT+12"), "2026-12-16", "🔒 00:30 in Cairo is the 16th, whatever the account calls it");
  // In summer Cairo is an hour further on.
  assert.equal(cairoDayOfAccountHour("2026-07-15", 9, "Etc/GMT+12"), "2026-07-16");
  for (const hour of [0, 12, 23]) assert.equal(cairoDayOfAccountHour("2026-12-15", hour, "Egypt"), "2026-12-15");
  for (const hour of [0, 12, 23]) assert.equal(cairoDayOfAccountHour("2026-07-15", hour, "Egypt"), "2026-07-15");

  assert.equal(hourOfMetaBucket("13:00:00 - 13:59:59"), 13);
  for (const bad of ["24:00:00 - 24:59:59", "13:00:00 - 14:59:59", "", null, 13]) assert.equal(hourOfMetaBucket(bad), null);

  const hour = (day: string, at: number, spend: number, orders: number, name = "Ola") => ({ campaignId: "1", campaignName: name, objective: "OUTCOME_SALES", day, hour: at, orders, spend });
  assert.deepEqual(
    cairoSpendDays([hour("2026-12-14", 9, 100, 7), hour("2026-12-14", 10, 0.1, 1), hour("2026-12-15", 9, 0.2, 2, "Ola new"), hour("2026-12-15", 10, 5, 9)], "Etc/GMT+12", "2026-12-15", "2026-12-15"),
    [{ campaign_id: "1", campaign_name: "Ola new", objective: "OUTCOME_SALES", day: "2026-12-15", spend: 0.3, meta_orders: 3 }],
    "only the Cairo day asked for, added up to the piastre, Meta's orders with it",
  );
}

type Page = { data: unknown[]; paging?: unknown };
type MetaDay = { date_start: string; spend: string };
function metaAnswering(pages: Page[], days: MetaDay[], account: Record<string, unknown> = { currency: "EGP", name: "Satoslim", timezone_name: "Etc/GMT+12" }) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let page = 0;
  const fetcher: MetaFetch = async (url, init) => {
    calls.push({ init, url });
    const body = url.includes("/insights?level=campaign") ? pages[page++] : url.includes("/insights?") ? { data: days } : account;
    return { json: async () => body, ok: true, status: 200 };
  };
  return { calls, fetcher };
}
const metaRow = (day: string, hour: string, spend: string, over: Record<string, unknown> = {}) => ({
  campaign_id: "120000000000000001",
  campaign_name: "Ola",
  date_start: day,
  hourly_stats_aggregated_by_advertiser_time_zone: `${hour}:00:00 - ${hour}:59:59`,
  objective: "OUTCOME_SALES",
  spend,
  ...over,
});
const bought = (value: string) => ({ actions: [{ action_type: "link_click", value: "40" }, { action_type: "omni_purchase", value: "99" }, { action_type: "purchase", value: String(Number(value) + 7), "1d_view": "5", "1d_ev": "2", "7d_click": value }] });
const readDays = (from: string, to: string, meta: ReturnType<typeof metaAnswering>) => readAccountAdSpend(MAIN, from, to, TOKEN, meta.fetcher);

async function theReadIsReadOnlyWholeAndRefusedWhenItDoesNotAddUp() {
  const pages: Page[] = [
    { data: [metaRow("2026-12-15", "08", "60", bought("3"))], paging: { cursors: { after: "NEXT" }, next: "https://graph.facebook.com/x" } },
    { data: [metaRow("2026-12-15", "11", "40")], paging: { cursors: { after: "END" } } },
  ];
  const good = metaAnswering(pages, [{ date_start: "2026-12-15", spend: "100" }]);
  const reading = await readDays("2026-12-15", "2026-12-16", good);
  assert.ok(reading.ok);
  assert.deepEqual(
    reading.value.rows.map((row) => [row.day, row.spend, row.meta_orders]),
    [["2026-12-15", 60, 3], ["2026-12-16", 40, 0]],
    "both pages are read, each hour on its Cairo day, with Meta's own `purchase` count after a click: never the buyers who only saw the ad, never another action",
  );
  assert.ok(good.calls.some((call) => call.url.includes("after=NEXT")), "the second page is asked for");
  for (const call of good.calls) {
    assert.ok(!call.url.includes(TOKEN) && !call.url.includes("access_token"), "🔒 the token is never in an address");
    assert.equal((call.init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`);
    assert.equal(call.init.method ?? "GET", "GET", "🔒 READ ONLY");
  }
  const asked = decodeURIComponent(good.calls.find((call) => call.url.includes("level=campaign"))?.url ?? "");
  assert.ok(asked.includes('{"since":"2026-12-14","until":"2026-12-17"}'), "a day further each side, so both Cairo days are whole");
  assert.ok(asked.includes('action_attribution_windows=["7d_click","1d_view","1d_ev"]'), "🔒 Meta is asked how it ties each order to the ad");
  assert.ok(asked.includes("DELETED") && asked.includes("ARCHIVED"), "🔒 Meta leaves a deleted campaign out unless it is asked for, and its money was still spent");

  const oneLine = async (purchase: Record<string, unknown>) => {
    const answer = metaAnswering([{ data: [metaRow("2026-12-15", "08", "60", { actions: [{ action_type: "purchase", ...purchase }] })] }], [{ date_start: "2026-12-15", spend: "60" }]);
    const line = await readDays("2026-12-15", "2026-12-15", answer);
    return line.ok ? line.value.rows[0].meta_orders : line.reason;
  };
  assert.equal(await oneLine({ value: "4", "1d_view": "4" }), 0, "🔒 a buyer who only saw the ad is no broken link");
  assert.match(String(await oneLine({ value: "4" })), /could not read/, "🔒 a count Meta does not explain is refused, never a zero");

  // Meta answers an EMPTY hourly list, with no error, for days it no longer keeps by the hour.
  const refused = async (rows: unknown[], days: MetaDay[], account?: Record<string, unknown>) => {
    const answer = await readDays("2026-12-15", "2026-12-16", metaAnswering([{ data: rows }], days, account));
    assert.equal(answer.ok, false);
    return answer.ok ? "" : answer.reason;
  };
  assert.match(await refused([], [{ date_start: "2026-12-15", spend: "4253.54" }]), /hours do not add up.*15 Dec 2026/, "🔒 money Meta counts but does not list by the hour is never read as no spend");
  // One lost day among big ones: the whole range is 0.5% short, that day is 100% short.
  assert.match(
    await refused([metaRow("2026-12-15", "08", "9000")], [{ date_start: "2026-12-15", spend: "9000" }, { date_start: "2026-12-16", spend: "45" }]),
    /16 Dec 2026/,
    "🔒 a lost day cannot hide inside the others",
  );
  const quiet = await readDays("2026-07-10", "2026-07-11", metaAnswering([{ data: [] }], []));
  assert.ok(quiet.ok && quiet.value.rows.length === 0, "days with truly no spend are read as such");
  assert.match(await refused([{ spend: "5" }], []), /could not read/, "a line that cannot be read fails the reading");
  assert.match(await refused([metaRow("2026-12-15", "08", "5", bought("many"))], [{ date_start: "2026-12-15", spend: "5" }]), /could not read/, "so does a count that is not a number");
  assert.match(await refused([], [], { currency: "USD", timezone_name: "Egypt" }), /USD/, "another currency is never added to pounds");

  const hours = (spend: number) => [{ day: "2026-12-15", spend }];
  assert.equal(dayThatDoesNotAddUp(hours(1000), new Map([["2026-12-15", 1019]])), null, "a little is spent between the two reads");
  assert.equal(dayThatDoesNotAddUp(hours(10_000), new Map([["2026-12-15", 10_500]])), "2026-12-15");
  assert.equal(dayThatDoesNotAddUp(hours(21), new Map()), "2026-12-15", "a day only the hours know is wrong too");
}

const READING: AdSpendReading = { currency: "EGP", name: "Satoslim", rows: [], timeZone: "Egypt" };
const NO_COSTS = parseAdCosts({});
const refusedByMeta = async () => ({ ok: false as const, reason: "Meta did not answer in time.", refused: false });
const RAN = (over: Record<string, unknown>) => ({ accountsFailed: 0, accountsRead: 3, alertsSent: 0, daysSaved: 6, ran: true, ...over });

function deps(over: Partial<AdSpendDeps> = {}) {
  const log: string[] = [];
  const base: AdSpendDeps = {
    accounts: async () => [],
    alertedOn: async () => new Map(),
    costs: async (from, to) => (log.push(`costs ${from} ${to}`), NO_COSTS),
    deliver: async (alerts) => (log.push(`deliver ${alerts.map((alert) => alert.key).join(",")}`), alerts.map((alert) => alert.key)),
    now: () => new Date("2026-12-22T06:25:00.000Z"),
    ordersCopiedAt: async () => "2026-12-22T09:20:00.000Z",
    production: () => true,
    read: async (id, from, to) => (log.push(`read ${id} ${from} ${to}`), { ok: true, value: READING }),
    save: async (id) => (log.push(`save ${id}`), 2),
    saveAlerted: async (keys) => void log.push(`alerted ${keys.join(",")}`),
    saveFailure: async (id, _at, reason) => void log.push(`failure ${id} ${reason}`),
    splits: async () => void log.push("weeks"),
    token: () => TOKEN,
    ...over,
  };
  return { deps: base, log };
}

async function oneAccountsTroubleIsItsOwn() {
  assert.deepEqual(spendWindow(null, "2026-12-22"), { from: "2026-12-13", to: "2026-12-22" }, "🔒 ten days: Meta files an order under the click's day, up to seven days back");
  assert.deepEqual(spendWindow("2026-12-21", "2026-12-22"), { from: "2026-12-13", to: "2026-12-22" });
  assert.deepEqual(spendWindow("2026-12-01", "2026-12-22"), { from: "2026-12-01", to: "2026-12-22" }, "🔒 after an outage the read starts where the held days end");
  assert.deepEqual(spendWindow("2026-10-01", "2026-12-22"), { from: "2026-10-01", to: "2026-10-31" }, "a long one is caught up in steps, never skipped");

  for (const [over, reason] of [[{ token: () => null }, "not connected"], [{ production: () => false }, "production only"]] as const) {
    const quiet = deps(over);
    assert.deepEqual(await runSatoslimAdSpend({}, quiet.deps), { ran: false, reason });
    assert.deepEqual(quiet.log, [], "nothing read, nothing written");
  }

  // The days each account holds reach its own read: the one that was down is caught up, the others are not.
  const behind = deps({ accounts: async () => [{ accountId: MAIN, currency: "EGP", heldTo: "2026-12-05", lastError: null, lastReadAt: null }] });
  assert.deepEqual(await runSatoslimAdSpend({}, behind.deps), RAN({}));
  assert.ok(behind.log.includes(`read ${MAIN} 2026-12-05 2026-12-22`) && behind.log.includes(`read ${NEW} 2026-12-13 2026-12-22`));

  const answered = deps();
  const mixed = deps({ read: async (id, from, to, token) => (id === MAIN ? refusedByMeta() : answered.deps.read(id, from, to, token)) });
  assert.deepEqual(await runSatoslimAdSpend({}, mixed.deps), RAN({ accountsFailed: 1, accountsRead: 2, daysSaved: 4 }));
  assert.ok(!mixed.log.includes(`save ${MAIN}`) && mixed.log.includes(`failure ${MAIN} Meta did not answer in time.`), "🔒 a failed read saves its reason and no days");
  assert.ok(!mixed.log.some((line) => line.startsWith("costs")), "08:25 in Cairo is before the alert's hours");

  // Phoenix's own database refusing one account's days: the others are saved, and the job still ends red.
  const broken = deps();
  const saveAll = broken.deps.save;
  broken.deps.save = async (id, ...rest) => {
    if (id === SATOSLIM_META_AD_ACCOUNTS[0].id) throw new Error("the database is away");
    return saveAll(id, ...rest);
  };
  await assert.rejects(runSatoslimAdSpend({}, broken.deps), /the database is away/, "🔒 never reported as a good run");
  assert.deepEqual(broken.log.filter((line) => line.startsWith("save")), SATOSLIM_META_AD_ACCOUNTS.slice(1).map(({ id }) => `save ${id}`), "🔒 the accounts after it still had their turn");

  // The weeks by place and age come last: their trouble costs nothing above them, and the job still ends red.
  assert.equal(behind.log.at(-1), "weeks");
  const weeks = deps({ splits: async () => Promise.reject(new Error("the weeks were not saved")) });
  await assert.rejects(runSatoslimAdSpend({}, weeks.deps), /the weeks were not saved/, "🔒 never reported as a good run");
  assert.equal(weeks.log.filter((line) => line.startsWith("save ")).length, 3, "🔒 the hourly spend is saved all the same");
  const again = deps();
  await runSatoslimAdSpend({ days: { from: "2026-10-01", to: "2026-10-31" } }, again.deps);
  assert.ok(!again.log.includes("weeks"), "a past month read again by hand asks for no weeks");
}

const campaign = (over: Record<string, unknown> = {}) => ({
  account_id: NEW,
  campaign_id: "120000000000000001",
  campaign_name: "Ola",
  canceled: 0,
  confirmed: 0,
  confirmed_value: 0,
  first_day: "2026-12-19",
  last_day: "2026-12-21",
  last_spent_on: "2026-12-22",
  meta_orders: 0,
  objective: "OUTCOME_SALES",
  orders: 0,
  orders_asked: 0,
  spend: 0,
  spend_asked: 0,
  unreached: 0,
  value: 0,
  ...over,
});
const costsOf = (campaigns: unknown[], over: Record<string, unknown> = {}): AdCosts =>
  parseAdCosts({ apart: [], campaigns, days: [], from: "2026-12-19", held_from: "2025-12-01", held_to: "2026-12-22", other_orders: 0, to: "2026-12-21", ...over });
const ACCOUNTS = SATOSLIM_AD_SPEND_ACCOUNT_IDS.map((accountId) => ({ accountId, currency: "EGP", lastError: null, lastReadAt: "2026-12-22T19:25:00.000Z" }));
const view = (costs: AdCosts | null, over: Partial<Parameters<typeof adSpendView>[0]> = {}) =>
  adSpendView({ accounts: ACCOUNTS, askedFrom: "2026-12-19", askedTo: "2026-12-21", before: null, costs, now: NOW, ...over });
const says = (seen: ReturnType<typeof adSpendView>, words: RegExp) => seen.notices.some((notice) => words.test(notice.text));

/** Three campaigns, and orders of every kind that stand beside none of them. */
const THREE = [
  campaign({ confirmed: 10, confirmed_value: 6000, meta_orders: 21, orders: 20, orders_asked: 20, spend: 2000, spend_asked: 2000, value: 12_000 }),
  campaign({ account_id: MAIN, campaign_id: "120000000000000002", campaign_name: "Menna", confirmed: 5, confirmed_value: 3000, last_spent_on: "2026-12-20", meta_orders: 16, orders: 10, orders_asked: 10, spend: 3000, spend_asked: 3000, unreached: 2, value: 6000 }),
  campaign({ campaign_id: "120000000000000003", campaign_name: "Noor", canceled: 1, spend: 700, spend_asked: 700 }),
];
const APART = [
  { confirmed: 3, confirmed_value: 1800, kind: "no_number", orders: 4, orders_asked: 4, tag: "msg_sales", value: 2400 },
  { confirmed: 0, kind: "no_number", orders: 1, orders_asked: 1, tag: COMMENT_CAMPAIGN, value: 600 },
  { confirmed: 1, confirmed_value: 600, kind: "no_number", orders: 1, orders_asked: 1, tag: "conv_broad", value: 600 },
  { confirmed: 1, confirmed_value: 600, kind: "no_number", orders: 2, orders_asked: 2, tag: null, value: 1200 },
  { confirmed: 0, kind: "no_spend", orders: 2, orders_asked: 2, tag: "120000000000000008", value: 1200 },
  { confirmed: 9, confirmed_value: 9000, kind: "unknown", orders: 9, orders_asked: 9, tag: "120000000000000077", value: 9000 },
  { kind: "a kind added one day", orders: 50, tag: null },
];
const DAYS = [
  { day: "2026-12-19", meta_orders: 10, orders: 12, orders_asked: 12, spend: 1700, value: 7000 },
  { day: "2026-12-20", meta_orders: 20, orders: 18, orders_asked: 18, spend: 2000, value: 9000 },
  { day: "2026-12-21", meta_orders: 9, orders: 10, orders_asked: 10, spend: 2000, value: 8000 },
];

function theFiguresAreHonest() {
  const costs = costsOf(THREE, { apart: APART, days: DAYS, other_orders: 51 });
  const totals = adTotals(costs);
  assert.equal(totals.orders, 40, "Meta's total counts the orders with no number and the late ones");
  assert.equal(adOrdersNotRead(costs).orders, 9, "🔒 and never the ones whose spend Phoenix cannot see");
  assert.equal(costPerConfirmed(totals), 5700 / 20);
  assert.equal(salesPerEgp(totals), 24_000 / 5700);
  const seen = view(costs);
  assert.deepEqual(seen.cards.map((card) => [card.label, card.value]), [
    ["Spent on Meta", "5,700 EGP"],
    ["Sales for each EGP spent", "4.21 EGP"],
    ["Orders from Meta", "40"],
    ["Cost per order", "143 EGP"],
    ["Cost per confirmed order", "285 EGP"],
    ["Canceled", "1"],
  ]);
  assert.equal(seen.cards[1].description, "24,000 EGP of products ordered, returns not taken out. Confirmed orders alone: 2.11 EGP.");
  assert.equal(seen.cards[2].description, "Of 100 live orders in the store. Meta counts 39 after a click on an ad.");
  assert.equal(seen.cards[3].description, "Confirmed or not. 190 EGP counting only orders with a campaign number.");
  assert.equal(seen.cards[4].description, "20 confirmed of 40 orders. 2 buyers never got the WhatsApp message.");
  assert.deepEqual(seen.rows, [
    ["Ola\nSatoslim new · Still spending", "2,000 EGP", "20", "21", "10", "100 EGP", "200 EGP", "6.00 EGP"],
    ["Menna\nSatoslim · Last spent on 20 Dec 2026 · Meta counts more orders: check its ads' links", "3,000 EGP", "10", "16", "5", "300 EGP", "600 EGP", "2.00 EGP"],
    ["Noor\nSatoslim new · Still spending", "700 EGP", "0", "0", "None", "No orders", "None confirmed", "0.00 EGP"],
    ["Through the link sent in messages\nNo campaign number", "Not known", "4", "Not known", "3", "Not known", "Not known", "Not known"],
    ["Through Phoenix's private replies to comments\nNo campaign number", "Not known", "1", "Not known", "0", "Not known", "Not known", "Not known"],
    ["Through a link with a fixed word: conv_broad\nNo campaign number", "Not known", "1", "Not known", "1", "Not known", "Not known", "Not known"],
    ["With nothing on the link\nNo campaign number", "Not known", "2", "Not known", "1", "Not known", "Not known", "Not known"],
    ["From campaigns that spent nothing in these days\nLate orders", "Not known", "2", "Not known", "0", "Not known", "Not known", "Not known"],
  ], "🔒 what has no campaign is never spread over the campaigns");
  assert.deepEqual(seen.verdicts, [
    "Cheapest, of those with 5 or more confirmed: Ola · Satoslim new, 200 EGP for each confirmed order.",
    "Dearest, of those with 5 or more confirmed: Menna · Satoslim, 600 EGP for each confirmed order. Meta counts 16 orders after a click on it and the store 10, so it may cost less than this: check its ads' links.",
    "Sales campaigns with no confirmed order: Noor · Satoslim new. Together 700 EGP.",
  ]);
  assert.ok(says(seen, /^8 Facebook and Instagram orders carry no campaign number: 4 came through the link sent in messages, 1 came through Phoenix's private replies to comments, 1 came through a link with a fixed word \(conv_broad\), 2 came with nothing on the link\./));
  assert.ok(says(seen, /^9 orders carry the campaign number of an ad account Phoenix does not read.*in no Meta figure here/));
  assert.deepEqual(seen.daily.rows.map((row) => row.slice(0, 4)), [["21 Dec 2026", "2,000 EGP", "10", "9"], ["20 Dec 2026", "2,000 EGP", "18", "20"], ["19 Dec 2026", "1,700 EGP", "12", "10"]], "newest first");

  // Meta's count is unread, not low, when one day of it is missing.
  const unread = view(costsOf([campaign({ meta_orders: null, orders: 4, spend: 100 })], { days: [DAYS[0], { ...DAYS[1], meta_orders: null }] }));
  assert.equal(unread.rows[0][3], "Not read", "🔒 never a zero");
  assert.ok(!unread.cards[2].description.includes("Meta counts"), "🔒 never a sum of the days that were read");
  const more = (metaOrders: number | null, orders: number) => metaCountsMore({ ...costsOf([campaign()]).campaigns[0], metaOrders, orders });
  assert.deepEqual([more(36, 22), more(4, 1), more(3, 1), more(60, 55), more(null, 0)], [true, true, false, false, false]);

  // Two campaigns of one name are told apart; a long list is folded and still adds up, but never one campaign alone.
  const twins = view(costsOf([campaign({ spend: 5 }), campaign({ campaign_id: "120000000000000009", spend: 4 })]));
  assert.notEqual(twins.rows[0][0], twins.rows[1][0]);
  const list = (length: number) => view(costsOf(Array.from({ length }, (_, i) => campaign({ campaign_id: `12000000000000${1000 + i}`, campaign_name: `C${i}`, meta_orders: 1, orders: 1, orders_asked: 1, spend: 100, spend_asked: 100, value: 150 }))));
  assert.equal(list(AD_ROWS_NAMED + 1).rows.at(-1)?.[0], `C${AD_ROWS_NAMED}\nSatoslim new · Still spending`);
  assert.deepEqual(list(AD_ROWS_NAMED + 5).rows.at(-1), ["5 smaller campaigns together", "500 EGP", "5", "5", "0", "100 EGP", "None confirmed", "1.50 EGP"]);

  // Days with orders and no spend, or with nothing at all, hold no ratio.
  const free = view(costsOf([], { days: [{ day: "2026-12-20", meta_orders: 0, orders: 3, orders_asked: 3, spend: 0, value: 900 }] }));
  assert.deepEqual(free.daily.rows[0].slice(1), ["No spend", "3", "0", "0", "No spend", "No spend", "No spend"], "🔒 orders that cost nothing are never a cost of zero");
  assert.deepEqual(free.cards.slice(0, 2).map((card) => card.value), ["No spend", "No spend"]);

  const held = costsOf([campaign({ last_spent_on: "2026-12-21" }), campaign({ last_spent_on: "2026-12-20" })]).campaigns;
  assert.deepEqual(held.map((one) => adCampaignState(one, "2026-12-22")), ["Still spending", "Last spent on 20 Dec 2026"], "a campaign often spends its first pound late in the day");
  const young = view(costsOf([campaign({ confirmed: 9, orders: 9, orders_asked: 9, spend: 900, spend_asked: 900 }), campaign({ campaign_id: "120000000000000005", campaign_name: "New", first_day: "2026-12-21", spend: 800, spend_asked: 800 })]));
  assert.ok(!young.verdicts.some((line) => line.includes("New ·")), "🔒 a campaign two days old is not judged: its buyers have not answered yet");
  const small = view(costsOf([campaign({ confirmed: 9, orders: 9, orders_asked: 9, spend: 900, spend_asked: 900 }), campaign({ campaign_id: "120000000000000005", campaign_name: "Small", spend: 90, spend_asked: 90 })]));
  assert.ok(!small.verdicts.some((line) => line.includes("Small ·")), "nor one that has not yet spent what a confirmed order costs");
}

function aPeriodIsComparedOnlyWithAWholeOne() {
  // A period that starts before buyers were asked: money and orders of all its days, confirmations of the asked days only.
  const across = view(costsOf([campaign({ confirmed: 4, orders: 50, orders_asked: 10, spend: 5000, spend_asked: 1000, value: 10_000 })], { from: "2026-12-01" }), { askedFrom: "2026-12-01" });
  assert.deepEqual([across.rows[0][1], across.rows[0][2], ...across.rows[0].slice(4)], ["5,000 EGP", "50", "4", "100 EGP", "250 EGP", "2.00 EGP"], "🔒 money spent before buyers were asked never enters the cost of a confirmed order");
  assert.ok(says(across, /count from that day only/));
  assert.equal(across.cards[4].description, "4 confirmed of 10 orders since 8 Dec 2026.", "🔒 out of the orders of the asked days, not of all of them");
  const early = view(costsOf([campaign({ orders: 50, spend: 5000 })], { from: "2026-11-01", to: "2026-11-30" }), { askedFrom: "2026-11-01", askedTo: "2026-11-30" });
  assert.deepEqual([early.rows[0][4], early.rows[0][6], early.cards[4].value], ["Not asked", "Not asked", "Not asked yet"], "never a zero");

  assert.deepEqual(periodBefore("2026-12-19", "2026-12-21"), { from: "2026-12-16", to: "2026-12-18" });
  assert.deepEqual(periodBefore("2026-12-22", "2026-12-22"), { from: "2026-12-21", to: "2026-12-21" });
  assert.equal(periodBefore("2025-12-10", "2025-12-31"), null, "Meta no longer gives the days before by the hour");

  const now = costsOf([campaign({ confirmed: 5, orders: 10, orders_asked: 10, spend: 1500, spend_asked: 1500, value: 6000 })]);
  const past = { confirmed: 10, orders: 20, orders_asked: 20, spend: 2000, spend_asked: 2000, value: 12_000 };
  const beside = (from: string, to: string) => view(now, { before: costsOf([campaign(past)], { from, to }) }).cards.map((card) => card.description).join(" | ");
  const compared = beside("2026-12-16", "2026-12-18");
  for (const words of ["It was 6.00 EGP the 3 days before.", "It was 100 EGP the 3 days before.", "It was 200 EGP the 3 days before."]) assert.ok(compared.includes(words), words);
  assert.ok(!beside("2026-12-17", "2026-12-18").includes("before."), "🔒 a half-held period is compared with nothing");
  // The period before starts before buyers were asked: its orders compare, its confirmations do not.
  const cards = view({ ...now, from: "2026-12-10" }, { askedFrom: "2026-12-10", before: costsOf([campaign(past)], { from: "2026-11-28", to: "2026-12-09" }) }).cards;
  assert.ok(cards[3].description.includes("the 12 days before.") && !cards[4].description.includes("before."));

  // A long period goes by month.
  const long = Array.from({ length: AD_DAYS_LISTED + 1 }, (_, i) => ({ day: new Date(Date.UTC(2026, 9, 20 + i)).toISOString().slice(0, 10), meta_orders: 2, orders: 1, spend: 10, value: 30 }));
  assert.equal(view(costsOf([], { days: long.slice(1) })).daily.by, "day");
  const months = view(costsOf([], { days: long })).daily;
  assert.deepEqual([months.by, months.rows.map((row) => row.slice(0, 4))], ["month", [["November 2026", "200 EGP", "20", "40"], ["October 2026", "120 EGP", "12", "24"]]]);
}

function nothingUnreadIsAZero() {
  const dead = view(null);
  assert.equal(dead.notices[0].tone, "danger");
  assert.deepEqual([dead.cards, dead.rows, dead.daily.rows], [[], [], []]);
  const never = view(parseAdCosts({ campaigns: [] }), { accounts: [] });
  assert.equal(never.notices.length, 2, "each account that was never read is named");
  assert.deepEqual([never.cards, never.readAt], [[], null]);
  const old = view(costsOf([]), { accounts: [{ ...ACCOUNTS[0], lastError: "The session has expired.", lastReadAt: "2026-12-22T10:25:00.000Z" }, ACCOUNTS[1]] });
  assert.equal(old.notices[0].tone, "danger");
  assert.match(old.notices[0].text, /12:25.*The session has expired\..*not counted/);
  assert.match(old.readAt ?? "", /12:25/, "🔒 the older of the two readings is the one that counts");
  const spare = view(costsOf([]), { accounts: [...ACCOUNTS, { accountId: SPARE, currency: null, lastError: "Meta did not answer in time.", lastReadAt: null }] });
  assert.ok(says(spare, /which ads do not run from, failed: Meta did not answer in time\./), "an account ads do not run from is still said");
  const outside = view(parseAdCosts({ campaigns: [], from: "2025-12-01", held_from: "2025-12-01", held_to: "2026-12-22", to: "2025-10-31" }), { askedFrom: "2025-10-01", askedTo: "2025-10-31" });
  assert.deepEqual(outside.cards, [], "days before the first one held have no figures");
  assert.match(outside.notices[0].text, /there is none for these days/);
}

const FROM = "2026-12-19";
const TO = "2026-12-21";
const TODAY = "2026-12-22";
const NOON = new Date("2026-12-22T09:25:00.000Z"); // 11:25 Cairo
const USUAL = costsOf([campaign({ confirmed: 40, orders: 60, orders_asked: 60, spend: 12_000, spend_asked: 12_000 })], { from: "2026-11-22" });
const LOSING = { orders: 3, orders_asked: 3, spend: 900, spend_asked: 900 };

function onlyAProvenLoserIsNamed() {
  const ask = (over: Record<string, unknown> = {}, more: Partial<Parameters<typeof adSpendAlerts>[0]> = {}, days: Record<string, unknown> = {}) =>
    adSpendAlerts({ alertedOn: new Map(), base: USUAL, from: FROM, now: NOON.getTime(), ordersCopiedAt: "2026-12-22T09:20:00.000Z", recent: costsOf([campaign({ ...LOSING, ...over })], days), to: TO, today: TODAY, ...more });
  assert.deepEqual(ask(), [
    {
      key: "120000000000000001",
      text: "Ola · Satoslim new spent 900 EGP from 19 Dec 2026 to 21 Dec 2026 with no confirmed order. 3 live orders carry its number. A confirmed order usually costs 300 EGP in ads.",
    },
  ]);
  assert.equal(ask({ spend: 899, spend_asked: 899 }).length, 0, "under three times the usual cost is too early to say");
  assert.match(ask({ confirmed: 1 })[0]?.text ?? "", /900 EGP .* for 1 confirmed order\./, "🔒 one order does not hide a campaign that costs three times the usual");
  assert.equal(ask({ confirmed: 2, spend: 1799, spend_asked: 1799 }).length, 0);
  assert.match(ask({ confirmed: 2, spend: 1800, spend_asked: 1800 })[0].text, /for 2 confirmed orders, 900 EGP each\./);
  assert.match(ask({ canceled: 2, meta_orders: 7, orders: 0, orders_asked: 0 })[0].text, /No live order in the store carries its number\. 2 more were canceled\. Meta counts 7 after a click, so check its ads' links before stopping it\./);
  assert.equal(ask({ objective: "OUTCOME_ENGAGEMENT" }).length, 0, "a messages campaign brings no numbered order");

  assert.equal(ask({}, { alertedOn: new Map([["120000000000000001", "2026-12-16"]]) }).length, 0, "🔒 not named again within the week");
  assert.equal(ask({}, { alertedOn: new Map([["120000000000000001", "2026-12-15"]]) }).length, 1);

  // What Phoenix does not know accuses nobody.
  assert.equal(ask({}, {}, { to: "2026-12-20" }).length, 0, "🔒 days not fully read");
  assert.equal(ask({}, { ordersCopiedAt: null }).length + ask({}, { ordersCopiedAt: "2026-12-22T03:00:00.000Z" }).length, 0, "🔒 orders not copied for six hours");
  const others = { campaign_id: "120000000000000004", confirmed: 9, orders: 9, orders_asked: 9, spend: 100, spend_asked: 100 };
  const beside = (its: number, theirs: number) => ask({}, { recent: costsOf([campaign({ ...LOSING, unreached: its }), campaign({ ...others, unreached: theirs })]) }).length;
  assert.deepEqual([beside(1, 0), beside(2, 0)], [1, 0], "🔒 half its buyers were never asked");
  assert.deepEqual([beside(0, 2), beside(0, 3)], [1, 0], "🔒 with a quarter of all buyers never reached, the WhatsApp is the trouble, not the ads");
  assert.equal(ask({}, { base: costsOf([campaign({ confirmed: 19, orders: 40, spend: 1500, spend_asked: 1500 })]) }).length, 0, "too few orders to know the usual cost");
  assert.equal(ask({}, { from: "2026-12-06" }, { from: "2026-12-06" }).length, 0, "nobody was asked on those days");

  const silent = (lastReadAt: string | null, over: Record<string, unknown> = {}, alertedOn = new Map<string, string>()) =>
    adAccountAlerts({ accounts: [{ ...ACCOUNTS[1], lastError: "The session has expired.", lastReadAt, ...over }], alertedOn, now: NOON.getTime(), today: TODAY });
  assert.deepEqual(silent("2026-12-21T09:00:00.000Z"), [
    { key: `account:${MAIN}`, text: "Meta has not told Phoenix what Satoslim spent since 21 Dec, 11:00: The session has expired. The ad costs on the dashboard stop there until it does." },
  ]);
  assert.equal(silent("2026-12-21T10:00:00.000Z").length, 0, "a day has not passed yet");
  assert.equal(silent("2026-12-20T09:00:00.000Z", { accountId: SPARE }).length, 0);
  assert.equal(silent("2026-12-20T09:00:00.000Z", {}, new Map([[`account:${MAIN}`, "2026-12-20"]])).length, 0, "said once a week");
}

async function anAlertIsMarkedOnlyWhenItArrived() {
  const costs = async (start: string) => (start === FROM ? costsOf([campaign(LOSING)]) : USUAL);
  const noon = () => NOON;
  const told = deps({ costs, now: noon });
  assert.deepEqual(await runSatoslimAdSpend({}, told.deps), RAN({ alertsSent: 1 }));
  assert.ok(told.log.includes("alerted 120000000000000001"));
  const again = deps({ alertedOn: async () => new Map([["120000000000000001", "2026-12-20"]]), costs, now: noon });
  assert.deepEqual(await runSatoslimAdSpend({}, again.deps), RAN({}), "🔒 the week's quiet reaches the run");
  assert.ok(!again.log.some((line) => line.startsWith("deliver")));
  const lost = deps({ costs, deliver: async () => [], now: noon });
  await runSatoslimAdSpend({}, lost.deps);
  assert.ok(!lost.log.some((line) => line.startsWith("alerted")), "🔒 an alert Telegram did not take is tried again next hour");
  const byHand = deps({ costs, now: noon });
  await runSatoslimAdSpend({ days: { from: "2026-01-01", to: "2026-01-14" } }, byHand.deps);
  assert.ok(!byHand.log.some((line) => line.startsWith("deliver")), "loading past days says nothing");
  assert.ok(byHand.log.includes(`read ${MAIN} 2026-01-01 2026-01-14`));

  // An account Meta stopped answering for: said even when its read fails again now, and not once it has answered.
  const silent = async () => [{ accountId: MAIN, currency: "EGP", heldTo: "2026-12-20", lastError: null, lastReadAt: "2026-12-20T09:00:00.000Z" }];
  const away = deps({ accounts: silent, now: noon, read: refusedByMeta });
  assert.deepEqual(await runSatoslimAdSpend({}, away.deps), RAN({ accountsFailed: 3, accountsRead: 0, alertsSent: 1, daysSaved: 0 }));
  assert.ok(away.log.includes(`alerted account:${MAIN}`));
  assert.deepEqual(await runSatoslimAdSpend({}, deps({ accounts: silent, now: noon }).deps), RAN({}), "🔒 this run's own reading ends the silence");

  // Long news goes in several messages, each whole; only what arrived is marked.
  const alerts = Array.from({ length: 5 }, (_, i) => ({ key: `${i}`, text: `${i} ${"x".repeat(300)}.` }));
  const messages = adAlertMessages(alerts);
  assert.deepEqual(messages.map((message) => message.keys), [["0", "1"], ["2", "3"], ["4"]]);
  for (const { keys, text } of messages) {
    assert.ok(text.length <= 900 && text.endsWith("Phoenix only reads Meta: switching an ad off is done in Ads Manager."), "🔒 Telegram cuts at 900 characters");
    for (const key of keys) assert.ok(text.includes(alerts[Number(key)].text), "never cut in the middle");
  }
  const sent: string[] = [];
  const door = {
    chats: async () => ["bad", "good"],
    send: async (chatId: string, text: string) => {
      if (chatId === "bad") throw new Error("blocked");
      if (text.startsWith("2 ")) return false;
      sent.push(text);
      return true;
    },
  };
  assert.deepEqual(await deliverAdAlerts(alerts, door), ["0", "1", "4"], "🔒 one chat or one message lost loses only itself");
  assert.equal(sent.length, 2);
  assert.deepEqual(await deliverAdAlerts(alerts, { ...door, chats: async () => { throw new Error("no chats"); } }), []);
}

async function theExcelReadsBack() {
  const costs = costsOf(THREE, { apart: APART, days: DAYS.map((day, i) => (i === 1 ? { ...day, meta_orders: null } : day)), other_orders: 51 });
  const file = await buildSatoslimAdCostsExport(costs, { from: FROM, generatedAtIso: "2026-12-22T20:00:00.000Z", to: TO }).xlsx.writeBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file as ArrayBuffer);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ["Campaigns", "By day"]);

  const table = (name: string, firstHeader: string) => {
    const sheet = workbook.getWorksheet(name);
    assert.ok(sheet);
    let header = 0;
    sheet.eachRow((row, at) => {
      if (row.getCell(1).value === firstHeader) header = at;
    });
    assert.ok(header > 1, `${name} has its header row`);
    const at = (title: string) => (sheet.getRow(header).values as unknown[]).indexOf(title);
    return { cell: (row: number, title: string) => sheet.getRow(header + row).getCell(at(title)).value, rows: sheet.rowCount - header, sheet };
  };
  const campaigns = table("Campaigns", "Campaign");
  assert.equal(campaigns.rows, 8, "🔒 every campaign and every group, none folded away");
  assert.deepEqual(["Campaign", "Ad account", "Made for", "Spent (EGP)", "Orders", "Meta's count after a click", "Cost per confirmed order (EGP)", "Meta's campaign number"].map((title) => campaigns.cell(2, title)), ["Menna", "Satoslim", "Sales", 3000, 10, 16, 600, "120000000000000002"]);
  assert.deepEqual(["Spent (EGP)", "Meta's count after a click", "Cost per order (EGP)", "Sales per EGP spent"].map((title) => campaigns.cell(4, title)), [null, null, null, null], "🔒 what cannot be known is an empty cell, never a zero");
  const total = (title: string) => campaigns.cell(-1, title) as { formula: string; result: number };
  assert.match(total("Spent (EGP)").formula, /^SUBTOTAL\(109,/, "🔒 a filter leaves only the rows shown in the total");
  assert.deepEqual([total("Spent (EGP)").result, total("Orders").result, total("Cost per order (EGP)").result, total("Cost per confirmed order (EGP)").result], [5700, 40, 142.5, 285]);
  assert.match(total("Cost per order (EGP)").formula, /^IF\(.*=0,"",/, "🔒 a ratio is worked out from the totals, never added up");
  assert.ok(JSON.stringify(campaigns.sheet.getSheetValues()).includes("9 orders of ad accounts Phoenix does not read are not here."));

  const days = table("By day", "Day (Cairo)");
  assert.equal(days.rows, 3);
  assert.deepEqual([(days.cell(1, "Day (Cairo)") as Date).toISOString().slice(0, 10), days.cell(1, "Spent (EGP)"), days.cell(2, "Meta's count after a click")], ["2026-12-21", 2000, null]);

  for (const { sheet } of [campaigns, days]) {
    const label = "Totals of the rows shown";
    assert.ok((sheet.getColumn(1).width ?? 0) > label.length, `🔒 "${label}" is never cut on ${sheet.name}`);
    const note = String(sheet.getCell(2, 1).value);
    let wide = 0;
    for (let column = 1; column <= sheet.columnCount; column += 1) wide += sheet.getColumn(column).width ?? 0;
    assert.equal(sheet.getCell(2, 1).alignment?.wrapText, true, `🔒 the note is never cut on ${sheet.name}`);
    assert.ok(((sheet.getRow(2).height ?? 0) / 12) * wide >= note.length * 0.85, `🔒 the note has the lines it needs on ${sheet.name}`);
  }
}

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** Both are there, and the first stands before the second: a missing guard must fail, not pass as -1. */
function comesFirst(text: string, first: string, second: string, why: string) {
  assert.ok(text.includes(first), `${why}: "${first}" is gone`);
  assert.ok(text.includes(second), `${why}: "${second}" is gone`);
  assert.ok(text.indexOf(first) < text.indexOf(second), why);
}

function theWiringHolds() {
  assert.deepEqual([...SATOSLIM_AD_SPEND_ACCOUNT_IDS], SATOSLIM_META_AD_ACCOUNTS.filter((account) => account.inUse).map((account) => account.id));
  comesFirst(source("app/api/cron/satoslim-ad-spend/route.ts"), "if (denied) return denied;", "await withDeadMansSwitch(", "🔒 the secret is checked before anything runs");
  const reader = source("src/lib/satoslim-orders/meta/ad-spend.ts");
  assert.doesNotMatch(reader, /method:\s*"|access_token|sendEmail|queueEmail|resend/i, "🔒 read only, and never an email");
  assert.match(source("scripts/cronjob-sync.mjs"), /"satoslim-ad-spend": \{[\s\S]{0,600}?hours: \[-1\], minutes: \[25\]/);
  assert.ok(source("src/lib/observability/job-schedule.ts").includes('slug: "phoenix-satoslim-ad-spend", kind: "cron", schedule: "25 * * * *"'));

  assert.equal(canSeeSatoslimAdSpend("Super Admin"), true);
  for (const role of ["CEO", "Finance Manager", "Marketing Manager", "Employee", null] as const) assert.equal(canSeeSatoslimAdSpend(role), false);
  const dashboard = source("src/components/admin/satoslim/satoslim-dashboard.tsx");
  assert.ok(dashboard.includes("{canSeeSatoslimAdSpend(role) ? <SatoslimAdCosts from={from} to={to} /> : null}"), "🔒 drawn and read only behind its own gate");
  assert.equal(dashboard.split("<SatoslimAdCosts ").length - 1, 1);
  const download = source("app/api/admin/satoslim/ad-costs/export/route.ts");
  comesFirst(download, "if (!canSeeSatoslimAdSpend(access.role)) {", "await loadAdCosts(", "🔒 the Excel is refused before anything is read");
  comesFirst(download, "await writeAuditLog({", "return new NextResponse(buffer", "🔒 and every one of them is audited");
}

export async function runSatoslimAdSpendTests() {
  anHourBelongsToItsCairoDay();
  await theReadIsReadOnlyWholeAndRefusedWhenItDoesNotAddUp();
  await oneAccountsTroubleIsItsOwn();
  theFiguresAreHonest();
  aPeriodIsComparedOnlyWithAWholeOne();
  nothingUnreadIsAZero();
  onlyAProvenLoserIsNamed();
  await anAlertIsMarkedOnlyWhenItArrived();
  await theExcelReadsBack();
  theWiringHolds();
}
