// Satoslim — what each order costs in Meta ads (owner, 22 Dec 2026). Every door is injected: no network, no database, no send.
//
// What is pinned here:
//   · an ad account's hour is filed under its CAIRO day, whatever clock the account keeps;
//   · every call is a GET with the token in the header only; a reading that does not add up is refused, never saved;
//   · a failed read saves nothing, and an outage is caught up without leaving a gap;
//   · confirmed orders and their cost count only from the day buyers were asked;
//   · orders with no campaign number stay on their own line, inside Meta's total;
//   · nothing unread is a zero, and one campaign is not named twice in a week.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { canSeeSatoslimAdSpend } from "../src/lib/satoslim-orders/access.ts";
import { readAccountAdSpend, runSatoslimAdSpend, type AdSpendDeps, type AdSpendReading } from "../src/lib/satoslim-orders/meta/ad-spend.ts";
import {
  AD_ROWS_NAMED,
  adSpendAlerts,
  adSpendView,
  adTotals,
  cairoDayOfAccountHour,
  cairoSpendDays,
  hourOfMetaBucket,
  hoursAddUp,
  parseAdCosts,
  SATOSLIM_AD_SPEND_ACCOUNT_IDS,
  spendWindow,
  type AdCosts,
} from "../src/lib/satoslim-orders/meta/ad-spend-shape.ts";
import type { MetaFetch } from "../src/lib/satoslim-orders/meta/health.ts";
import { SATOSLIM_META_AD_ACCOUNTS } from "../src/lib/satoslim-orders/meta/health-shape.ts";

// Built at run time so no token-shaped text sits in the repository.
const TOKEN = ["EAA", "phoenixtesttoken".repeat(3)].join("");
const [NEW, MAIN] = SATOSLIM_AD_SPEND_ACCOUNT_IDS;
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

  const hour = (day: string, at: number, spend: number, name = "Ola") => ({ campaignId: "1", campaignName: name, objective: "OUTCOME_SALES", day, hour: at, spend });
  assert.deepEqual(
    cairoSpendDays([hour("2026-12-14", 9, 100), hour("2026-12-14", 10, 0.1), hour("2026-12-15", 9, 0.2, "Ola new"), hour("2026-12-15", 10, 5)], "Etc/GMT+12", "2026-12-15", "2026-12-15"),
    [{ campaign_id: "1", campaign_name: "Ola new", objective: "OUTCOME_SALES", day: "2026-12-15", spend: 0.3 }],
    "only the Cairo day asked for, added up to the piastre",
  );
}

type Page = { data: unknown[]; paging?: unknown };
function metaAnswering(pages: Page[], total: string | null, account: Record<string, unknown> = { currency: "EGP", name: "Satoslim", timezone_name: "Etc/GMT+12" }) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let page = 0;
  const fetcher: MetaFetch = async (url, init) => {
    calls.push({ init, url });
    const body = url.includes("/insights?level=campaign") ? pages[page++] : url.includes("/insights?") ? { data: total === null ? [] : [{ spend: total }] } : account;
    return { json: async () => body, ok: true, status: 200 };
  };
  return { calls, fetcher };
}
const metaRow = (day: string, hour: string, spend: string) => ({
  campaign_id: "120000000000000001",
  campaign_name: "Ola",
  date_start: day,
  hourly_stats_aggregated_by_advertiser_time_zone: `${hour}:00:00 - ${hour}:59:59`,
  objective: "OUTCOME_SALES",
  spend,
});

async function theReadIsReadOnlyWholeAndRefusedWhenItDoesNotAddUp() {
  const pages: Page[] = [
    { data: [metaRow("2026-12-15", "08", "60")], paging: { cursors: { after: "NEXT" }, next: "https://graph.facebook.com/x" } },
    { data: [metaRow("2026-12-15", "11", "40")], paging: { cursors: { after: "END" } } },
  ];
  const good = metaAnswering(pages, "100");
  const reading = await readAccountAdSpend(MAIN, "2026-12-15", "2026-12-16", TOKEN, good.fetcher);
  assert.ok(reading.ok);
  assert.deepEqual(reading.value.rows.map((row) => [row.day, row.spend]), [["2026-12-15", 60], ["2026-12-16", 40]], "both pages are read, each hour on its Cairo day");
  assert.ok(good.calls.some((call) => call.url.includes("after=NEXT")), "the second page is asked for");
  for (const call of good.calls) {
    assert.ok(!call.url.includes(TOKEN) && !call.url.includes("access_token"), "🔒 the token is never in an address");
    assert.equal((call.init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`);
    assert.equal(call.init.method ?? "GET", "GET", "🔒 READ ONLY");
  }
  const asked = decodeURIComponent(good.calls.find((call) => call.url.includes("level=campaign"))?.url ?? "");
  assert.ok(asked.includes('{"since":"2026-12-14","until":"2026-12-17"}'), "a day further each side, so both Cairo days are whole");

  // Meta answers an EMPTY hourly list, with no error, for days it no longer keeps by the hour.
  const old = await readAccountAdSpend(MAIN, "2025-10-10", "2025-10-11", TOKEN, metaAnswering([{ data: [] }], "4253.54").fetcher);
  assert.equal(old.ok, false, "🔒 money Meta counts but does not list by the hour is never read as no spend");
  const quiet = await readAccountAdSpend(MAIN, "2026-07-10", "2026-07-11", TOKEN, metaAnswering([{ data: [] }], null).fetcher);
  assert.ok(quiet.ok && quiet.value.rows.length === 0, "days with truly no spend are read as such");
  const strange = await readAccountAdSpend(MAIN, "2026-12-15", "2026-12-16", TOKEN, metaAnswering([{ data: [{ spend: "5" }] }], "5").fetcher);
  assert.equal(strange.ok, false, "a line that cannot be read fails the reading");
  const dollars = await readAccountAdSpend(MAIN, "2026-12-15", "2026-12-16", TOKEN, metaAnswering([{ data: [] }], null, { currency: "USD", timezone_name: "Egypt" }).fetcher);
  assert.equal(dollars.ok, false, "another currency is never added to pounds");
  assert.ok(hoursAddUp(1000, 1019) && !hoursAddUp(10_000, 10_500) && !hoursAddUp(0, 21));
}

const READING: AdSpendReading = { currency: "EGP", name: "Satoslim", rows: [], timeZone: "Egypt" };
const NO_COSTS = parseAdCosts({});

function deps(over: Partial<AdSpendDeps> = {}) {
  const log: string[] = [];
  const base: AdSpendDeps = {
    accounts: async () => [],
    alertedOn: async () => new Map(),
    costs: async (from, to) => (log.push(`costs ${from} ${to}`), NO_COSTS),
    deliver: async () => (log.push("deliver"), true),
    now: () => new Date("2026-12-22T06:25:00.000Z"),
    production: () => true,
    read: async (id, from, to) => (log.push(`read ${id} ${from} ${to}`), { ok: true, value: READING }),
    save: async (id) => (log.push(`save ${id}`), 2),
    saveAlerted: async (ids) => void log.push(`alerted ${ids.join(",")}`),
    saveFailure: async (id, _at, reason) => void log.push(`failure ${id} ${reason}`),
    token: () => TOKEN,
    ...over,
  };
  return { deps: base, log };
}

async function theRunSavesOnlyWhatMetaAnswered() {
  assert.deepEqual(spendWindow(null, "2026-12-22"), { from: "2026-12-16", to: "2026-12-22" });
  assert.deepEqual(spendWindow("2026-12-21", "2026-12-22"), { from: "2026-12-16", to: "2026-12-22" });
  assert.deepEqual(spendWindow("2026-12-01", "2026-12-22"), { from: "2026-12-01", to: "2026-12-22" }, "🔒 after an outage the read starts where the held days end");
  assert.deepEqual(spendWindow("2026-10-01", "2026-12-22"), { from: "2026-10-01", to: "2026-10-31" }, "a long one is caught up in steps, never skipped");

  for (const [over, reason] of [[{ token: () => null }, "not connected"], [{ production: () => false }, "production only"]] as const) {
    const quiet = deps(over);
    assert.deepEqual(await runSatoslimAdSpend({}, quiet.deps), { ran: false, reason });
    assert.deepEqual(quiet.log, [], "nothing read, nothing written");
  }

  const mixed = deps({ read: async (id) => (id === MAIN ? { ok: false, reason: "Meta did not answer in time.", refused: false } : { ok: true, value: READING }) });
  const result = await runSatoslimAdSpend({}, mixed.deps);
  assert.deepEqual(result, { accountsFailed: 1, accountsRead: 2, alertsSent: 0, daysSaved: 4, ran: true });
  assert.ok(!mixed.log.includes(`save ${MAIN}`) && mixed.log.includes(`failure ${MAIN} Meta did not answer in time.`), "🔒 a failed read saves its reason and no days");
  assert.ok(!mixed.log.some((line) => line.startsWith("costs")), "08:25 in Cairo is before the alert's hours");
}

const campaign = (over: Record<string, unknown> = {}) => ({
  account_id: NEW,
  campaign_id: "120000000000000001",
  campaign_name: "Ola",
  confirmed: 0,
  first_day: "2026-12-19",
  last_day: "2026-12-21",
  objective: "OUTCOME_SALES",
  orders: 0,
  orders_asked: 0,
  spend: 0,
  spend_asked: 0,
  ...over,
});
const costsOf = (campaigns: unknown[], over: Record<string, unknown> = {}): AdCosts =>
  parseAdCosts({ campaigns, from: "2026-12-19", held_from: "2025-12-01", held_to: "2026-12-22", no_number: {}, no_spend: {}, other_orders: 0, to: "2026-12-21", ...over });
const ACCOUNTS = SATOSLIM_AD_SPEND_ACCOUNT_IDS.map((accountId) => ({ accountId, currency: "EGP", lastError: null, lastReadAt: "2026-12-22T19:25:00.000Z" }));
const view = (costs: AdCosts | null, over: Partial<Parameters<typeof adSpendView>[0]> = {}) => adSpendView({ accounts: ACCOUNTS, askedFrom: "2026-12-19", askedTo: "2026-12-21", costs, now: NOW, ...over });

function theFiguresAreHonest() {
  const costs = costsOf(
    [
      campaign({ confirmed: 10, orders: 20, orders_asked: 20, spend: 2000, spend_asked: 2000 }),
      campaign({ account_id: MAIN, campaign_id: "120000000000000002", campaign_name: "Menna", confirmed: 5, orders: 10, orders_asked: 10, spend: 3000, spend_asked: 3000 }),
      campaign({ campaign_id: "120000000000000003", campaign_name: "Noor", spend: 700, spend_asked: 700 }),
    ],
    { no_number: { confirmed: 5, orders: 8, orders_asked: 8 }, no_spend: { confirmed: 0, orders: 2, orders_asked: 2 }, other_orders: 60 },
  );
  const totals = adTotals(costs);
  assert.equal(totals.orders, 40, "Meta's total counts the orders with no number and the late ones");
  assert.equal(totals.costPerConfirmed, 5700 / 20);
  const seen = view(costs);
  assert.deepEqual(seen.cards.map((card) => card.value), ["5,700 EGP", "40", "143 EGP", "285 EGP"]);
  assert.equal(seen.cards[1].description, "Of 100 live orders; the rest came another way");
  assert.deepEqual(seen.rows[0], ["Ola · Satoslim new", "2,000 EGP", "20", "10", "100 EGP", "200 EGP"]);
  assert.deepEqual(seen.rows[2], ["Noor · Satoslim new", "700 EGP", "0", "None", "No orders", "No confirmed order"]);
  assert.deepEqual(seen.rows[3], ["Facebook and Instagram orders with no campaign number", "No spend to match", "8", "5", "Not known", "Not known"], "🔒 never spread over the campaigns");
  assert.deepEqual(seen.verdicts, [
    "Cheapest, of those with 5 or more confirmed: Ola · Satoslim new, 200 EGP for each confirmed order.",
    "Dearest, of those with 5 or more confirmed: Menna · Satoslim, 600 EGP for each confirmed order.",
    "No confirmed order: Noor · Satoslim new. Together 700 EGP.",
  ]);
  assert.ok(seen.notices.some((notice) => notice.text.startsWith("8 Facebook and Instagram orders carry no campaign number")));

  // A period that starts before buyers were asked: money and orders of all its days, confirmations of the asked days only.
  const across = view(costsOf([campaign({ confirmed: 4, orders: 50, orders_asked: 10, spend: 5000, spend_asked: 1000 })], { from: "2026-12-01" }), { askedFrom: "2026-12-01" });
  assert.deepEqual(across.rows[0].slice(1), ["5,000 EGP", "50", "4", "100 EGP", "250 EGP"], "🔒 money spent before buyers were asked never enters the cost of a confirmed order");
  assert.ok(across.notices.some((notice) => notice.text.includes("count from that day only")));
  const before = view(costsOf([campaign({ orders: 50, spend: 5000 })], { from: "2026-11-01", to: "2026-11-30" }), { askedFrom: "2026-11-01", askedTo: "2026-11-30" });
  assert.deepEqual([before.rows[0][3], before.rows[0][5], before.cards[3].value], ["Not asked", "Not asked yet", "Not asked yet"], "never a zero");

  // Two campaigns of one name are told apart; a long list is folded and still adds up.
  const twins = view(costsOf([campaign({ spend: 5 }), campaign({ campaign_id: "120000000000000009", spend: 4 })]));
  assert.notEqual(twins.rows[0][0], twins.rows[1][0]);
  const many = view(costsOf(Array.from({ length: AD_ROWS_NAMED + 5 }, (_, i) => campaign({ campaign_id: `12000000000000${1000 + i}`, campaign_name: `C${i}`, orders: 1, orders_asked: 1, spend: 100, spend_asked: 100 }))));
  assert.equal(many.rows.length, AD_ROWS_NAMED + 1);
  assert.deepEqual(many.rows.at(-1), ["5 smaller campaigns together", "500 EGP", "5", "0", "100 EGP", "No confirmed order"]);
}

function nothingUnreadIsAZero() {
  const dead = view(null);
  assert.equal(dead.notices[0].tone, "danger");
  assert.deepEqual([dead.cards, dead.rows], [[], []]);
  const never = view(parseAdCosts({ campaigns: [] }), { accounts: [] });
  assert.equal(never.notices.length, 2, "each account that was never read is named");
  assert.deepEqual(never.cards, []);
  const old = view(costsOf([]), { accounts: [{ ...ACCOUNTS[0], lastError: "The session has expired.", lastReadAt: "2026-12-22T10:25:00.000Z" }, ACCOUNTS[1]] });
  assert.equal(old.notices[0].tone, "danger");
  assert.match(old.notices[0].text, /12:25.*The session has expired\..*not counted/);
  const outside = view(parseAdCosts({ campaigns: [], from: "2025-12-01", held_from: "2025-12-01", held_to: "2026-12-22", to: "2025-10-31" }), { askedFrom: "2025-10-01", askedTo: "2025-10-31" });
  assert.deepEqual(outside.cards, [], "days before the first one held have no figures");
  assert.match(outside.notices[0].text, /there is none for these days/);
}

async function aLosingCampaignIsNamedOnceAWeek() {
  const from = "2026-12-19";
  const to = "2026-12-21";
  const today = "2026-12-22";
  const base = costsOf([campaign({ confirmed: 40, orders: 60, orders_asked: 60, spend: 12_000, spend_asked: 12_000 })], { from: "2026-11-22" });
  const ask = (over: Record<string, unknown>, more: Partial<Parameters<typeof adSpendAlerts>[0]> = {}) =>
    adSpendAlerts({ alertedOn: new Map(), base, from, recent: costsOf([campaign({ orders: 3, orders_asked: 3, spend: 900, spend_asked: 900, ...over })]), to, today, ...more });
  assert.equal(ask({}).length, 1);
  assert.equal(
    ask({})[0].text,
    "Ola · Satoslim new spent 900 EGP from 19 Dec 2026 to 21 Dec 2026 with no confirmed order. 3 orders came from it, none confirmed. A confirmed order usually costs 300 EGP in ads.",
  );
  assert.equal(ask({ spend: 899 }).length, 0, "under three times the usual cost is too early to say");
  assert.equal(ask({ confirmed: 1 }).length, 0);
  assert.equal(ask({ objective: "OUTCOME_ENGAGEMENT" }).length, 0, "a messages campaign brings no numbered order");
  assert.equal(ask({}, { alertedOn: new Map([["120000000000000001", "2026-12-16"]]) }).length, 0, "🔒 not named again within the week");
  assert.equal(ask({}, { alertedOn: new Map([["120000000000000001", "2026-12-15"]]) }).length, 1);
  assert.equal(ask({}, { recent: costsOf([campaign({ spend: 900 })], { to: "2026-12-20" }) }).length, 0, "🔒 days not fully read accuse nobody");
  assert.equal(ask({}, { base: costsOf([campaign({ confirmed: 5, orders: 9, spend: 1500, spend_asked: 1500 })]) }).length, 0, "too few orders to know the usual cost");

  const costs = async (start: string) => (start === from ? costsOf([campaign({ orders: 3, spend: 900, spend_asked: 900 })]) : base);
  const noon = () => new Date("2026-12-22T09:25:00.000Z"); // 11:25 Cairo
  const told = deps({ costs, now: noon });
  assert.equal((await runSatoslimAdSpend({}, told.deps) as { alertsSent: number }).alertsSent, 1);
  assert.ok(told.log.includes("alerted 120000000000000001"));
  const lost = deps({ costs, deliver: async () => false, now: noon });
  await runSatoslimAdSpend({}, lost.deps);
  assert.ok(!lost.log.some((line) => line.startsWith("alerted")), "🔒 an alert Telegram did not take is tried again next hour");
  const byHand = deps({ costs, now: noon });
  await runSatoslimAdSpend({ days: { from: "2026-01-01", to: "2026-01-14" } }, byHand.deps);
  assert.ok(!byHand.log.includes("deliver"), "loading past days says nothing");
}

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function theWiringHolds() {
  assert.deepEqual([...SATOSLIM_AD_SPEND_ACCOUNT_IDS], SATOSLIM_META_AD_ACCOUNTS.filter((account) => account.inUse).map((account) => account.id));
  const route = source("app/api/cron/satoslim-ad-spend/route.ts");
  assert.ok(route.indexOf("if (denied) return denied;") < route.indexOf("withDeadMansSwitch("), "🔒 the secret is checked before anything runs");
  const reader = source("src/lib/satoslim-orders/meta/ad-spend.ts");
  assert.doesNotMatch(reader, /method:\s*"|access_token|sendEmail|queueEmail|resend/i, "🔒 read only, and never an email");
  assert.match(source("scripts/cronjob-sync.mjs"), /"satoslim-ad-spend": \{[\s\S]{0,600}?hours: \[-1\], minutes: \[25\]/);
  assert.ok(source("src/lib/observability/job-schedule.ts").includes('slug: "phoenix-satoslim-ad-spend", kind: "cron", schedule: "25 * * * *"'));

  assert.equal(canSeeSatoslimAdSpend("Super Admin"), true);
  for (const role of ["CEO", "Finance Manager", "Marketing Manager", "Employee", null] as const) assert.equal(canSeeSatoslimAdSpend(role), false);
  const dashboard = source("src/components/admin/satoslim/satoslim-dashboard.tsx");
  assert.ok(dashboard.includes("{canSeeSatoslimAdSpend(role) ? <SatoslimAdCosts from={from} to={to} /> : null}"), "🔒 drawn and read only behind its own gate");
  assert.equal(dashboard.split("<SatoslimAdCosts ").length - 1, 1);

  // The figures count orders exactly as the dashboard's own summary does: live ones, a replacement on its buyer's day.
  const sql = source("supabase/migrations/20261222231801_satoslim_ad_spend.sql");
  assert.ok(sql.includes("o.order_status not in ('canceled', 'cancelled')") && sql.includes("answers->'easy_orders'->'replacement'"));
  assert.ok(sql.includes("would leave a gap beside the days held"), "🔒 a day nobody read never looks like a day with no spend");
}

export async function runSatoslimAdSpendTests() {
  anHourBelongsToItsCairoDay();
  await theReadIsReadOnlyWholeAndRefusedWhenItDoesNotAddUp();
  await theRunSavesOnlyWhatMetaAnswered();
  theFiguresAreHonest();
  nothingUnreadIsAZero();
  await aLosingCampaignIsNamedOnceAWeek();
  theWiringHolds();
}
