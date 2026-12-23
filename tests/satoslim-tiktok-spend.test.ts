// Satoslim — what each order costs in TikTok ads (owner, 23 Dec 2026: "Build TikTok ad cost"). Every door is injected: no
// network, no database.
//
// What is pinned here:
//   · every call to TikTok is a GET with the key in its header only, and a failed or half answer saves nothing;
//   · a report file with anything not understood is refused whole, by line, and may leave no gap beside the days held;
//   · an order meets its campaign by the NAME; a name with no spend is listed and is in no figure; nothing unread is a zero;
//   · Meta and TikTok are set side by side for the same days, never added, and judged only by the same money in the same weeks;
//   · the section, the file box and the route are the Super Admin's alone, and the box closes once TikTok itself is read.
//
// The SQL behind the figures is run, not read, by supabase/scripts/20261223_satoslim_ad_costs_check.sql (on staging).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseAdCosts, type AdCosts } from "../src/lib/satoslim-orders/meta/ad-spend-shape.ts";
import type { MetaFetch } from "../src/lib/satoslim-orders/meta/health.ts";
import { shiftDay } from "../src/lib/satoslim-orders/summary-shape.ts";
import { parseTikTokReport, tiktokReportGap, tiktokReportSavedWords } from "../src/lib/satoslim-orders/tiktok/report-shape.ts";
import { readTikTokSpend, runSatoslimTikTokSpend, tiktokConnection, type TikTokReading, type TikTokSpendDeps } from "../src/lib/satoslim-orders/tiktok/spend.ts";
import { adPlacesView, SATOSLIM_TIKTOK_FLOOR, tiktokHistoryWindow, tiktokHour, tiktokNameKey, tiktokSpendView, type TikTokState } from "../src/lib/satoslim-orders/tiktok/spend-shape.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
// Built at run time so no token-shaped text sits in the repository.
const TOKEN = ["tt", "phoenixtesttoken".repeat(2)].join("");
const ACCOUNT = "7300000000000000001";
const NOW = new Date("2026-12-22T20:00:00.000Z");

type Hour = { id: string; name: string; at: string; spend: number };
type Asked = { url: string; init: Parameters<MetaFetch>[1] };

/** TikTok as its documentation describes it. `over` replaces one part of an answer. */
function tiktok(hours: readonly Hour[], over: { currency?: string; zone?: string; dayTotal?: (day: string, sum: number) => number; line?: object; whole?: number; refuse?: string } = {}) {
  const asked: Asked[] = [];
  const answer = (data: unknown) => Response.json({ code: 0, data, message: "OK" });
  const fetcher = (async (url: string, init: Asked["init"]) => {
    asked.push({ init, url });
    const { pathname, searchParams } = new URL(url);
    if (over.refuse) return Response.json({ code: 40105, message: `The key ${TOKEN} ${over.refuse}` });
    if (pathname.endsWith("/advertiser/info/")) return answer({ list: [{ advertiser_id: ACCOUNT, currency: over.currency ?? "EGP", display_timezone: over.zone ?? "Africa/Cairo" }] });
    const [from, to] = [searchParams.get("start_date") ?? "", searchParams.get("end_date") ?? ""];
    const within = hours.filter((hour) => hour.at.slice(0, 10) >= from && hour.at.slice(0, 10) <= to);
    let list: object[];
    if (searchParams.get("data_level") === "AUCTION_CAMPAIGN") {
      list = within.map((hour) => ({ dimensions: { campaign_id: hour.id, stat_time_hour: hour.at }, metrics: { campaign_name: hour.name, spend: hour.spend.toFixed(2) } }));
      if (over.line && list.length > 0) list = [...list, over.line];
    } else {
      const days = [...new Set(within.map((hour) => hour.at.slice(0, 10)))];
      list = days.map((day) => {
        const sum = within.filter((hour) => hour.at.startsWith(day)).reduce((total, hour) => total + hour.spend, 0);
        return { dimensions: { stat_time_day: `${day} 00:00:00` }, metrics: { spend: (over.dayTotal?.(day, sum) ?? sum).toFixed(2) } };
      });
    }
    return answer({ list, page_info: { page: 1, total_number: over.whole ?? list.length, total_page: 1 } });
  }) as unknown as MetaFetch;
  return { asked, fetcher };
}

const HOURS: Hour[] = [
  { id: "1800000000000001", name: "dark ad ola", at: "2026-12-20 09:00:00", spend: 100.25 },
  { id: "1800000000000001", name: "dark ad ola", at: "2026-12-20 23:00:00", spend: 50 },
  { id: "1800000000000002", name: "menna", at: "2026-12-21 10:00:00", spend: 40 },
];
const read = (fake: { fetcher: MetaFetch }, ids = [ACCOUNT]) => readTikTokSpend("2026-12-20", "2026-12-21", { advertiserIds: ids, token: TOKEN }, NOW, fake.fetcher);

async function theReadIsReadOnlyAndWholeOrNothing() {
  const fake = tiktok(HOURS);
  assert.deepEqual(await read(fake), {
    ok: true,
    value: {
      rows: [
        { campaign_id: "1800000000000001", campaign_name: "dark ad ola", day: "2026-12-20", spend: 150.25 },
        { campaign_id: "1800000000000002", campaign_name: "menna", day: "2026-12-21", spend: 40 },
      ],
      timeZone: "Africa/Cairo",
    },
  });
  assert.ok(fake.asked.length >= 6, "the account, an hourly report for each day, and TikTok's own total by day");
  for (const { url, init } of fake.asked) {
    assert.ok(!url.includes(TOKEN), "🔒 the key is never in an address");
    assert.equal((init?.headers as Record<string, string>)["Access-Token"], TOKEN);
    assert.ok(!("method" in (init ?? {})) && !("body" in (init ?? {})), "🔒 a GET and nothing else");
  }
  // An account on UTC: 23:00 there on the 20th is 01:00 in Cairo on the 21st.
  const utc = await read(tiktok(HOURS, { zone: "Etc/UTC" }));
  assert.ok(utc.ok);
  assert.deepEqual(utc.value.rows.map((row) => [row.campaign_name, row.day, row.spend]), [["dark ad ola", "2026-12-20", 100.25], ["dark ad ola", "2026-12-21", 50], ["menna", "2026-12-21", 40]], "🔴 an hour is filed under its Cairo day");

  const refusals: Array<[Parameters<typeof tiktok>[1], RegExp]> = [
    [{ dayTotal: (day, sum) => (day === "2026-12-20" ? sum + 30 : sum) }, /hours do not add up .* 20 Dec 2026/],
    [{ currency: "USD" }, /in USD, not Egyptian pounds/],
    [{ whole: 9 }, /list of spend is not whole/],
    [{ line: { dimensions: { campaign_id: "18", stat_time_hour: "2026-12-20 10:00:00" }, metrics: { campaign_name: "", spend: "5" } } }, /could not read/],
    [{ line: { dimensions: { campaign_id: "18", stat_time_hour: "2026-12-20 10:00:00" }, metrics: { campaign_name: "x", spend: "-" } } }, /could not read/],
    [{ zone: "Mars/Olympus" }, /time zone Phoenix does not know/],
    [{ refuse: "is no longer valid" }, /^The key \[token\] is no longer valid$/],
  ];
  for (const [over, reason] of refusals) {
    const reading = await read(tiktok(HOURS, over));
    assert.ok(!reading.ok, `🔴 refused: ${reason}`);
    assert.match(reading.reason, reason);
    assert.ok(!reading.reason.includes(TOKEN), "🔒 the key is taken out of what TikTok says");
  }
  const two = await read(tiktok(HOURS), [ACCOUNT, "7300000000000000002"]);
  assert.ok(!two.ok && /^Ad account 7300000000000000002: /.test(two.reason), "🔴 one account of two is never saved as all the spend");
  const down = await read({ fetcher: (async () => { throw new Error("socket"); }) as unknown as MetaFetch });
  assert.deepEqual(down, { ok: false, reason: "TikTok could not be reached.", refused: false });
}

async function theRunSavesNothingItCouldNotRead() {
  const state: TikTokState = { heldFrom: null, heldTo: null, lastError: null, lastReadAt: null, reportLoadedAt: null, reportName: null };
  const reading: TikTokReading = { rows: [], timeZone: "Africa/Cairo" };
  const run = async (over: Partial<TikTokSpendDeps>) => {
    const did: string[] = [];
    const result = await runSatoslimTikTokSpend({
      connection: () => ({ advertiserIds: [ACCOUNT], token: TOKEN }),
      now: () => NOW,
      production: () => true,
      read: async (from, to) => (did.push(`read ${from} ${to}`), { ok: true, value: reading }),
      save: async (from, to) => (did.push(`save ${from} ${to}`), 1),
      saveFailure: async (_at, reason) => void did.push(`failed ${reason}`),
      state: async () => state,
      ...over,
    });
    return { did, result };
  };
  assert.deepEqual((await run({ connection: () => null })).did, [], "with no key nothing is asked");
  assert.deepEqual((await run({ production: () => false })).result, { ran: false, reason: "production only" });
  assert.deepEqual((await run({})).did, ["read 2026-12-13 2026-12-22", "save 2026-12-13 2026-12-22", "read 2026-11-29 2026-12-12", "save 2026-11-29 2026-12-12"], "the last ten days, then two weeks more of the past");
  const failed = await run({ read: async () => ({ ok: false, reason: "TikTok did not answer in time.", refused: false }) });
  assert.deepEqual([failed.did, failed.result], [["failed TikTok did not answer in time."], { daysSaved: 0, ran: true, read: false }], "🔴 a failed read saves its reason and no day");
  const thrown = await run({ read: async () => { throw new Error("broken"); } });
  assert.deepEqual(thrown.did, ["failed Phoenix could not work out TikTok's answer."]);
  assert.deepEqual((await run({ state: async () => ({ ...state, heldFrom: SATOSLIM_TIKTOK_FLOOR, heldTo: "2026-12-22" }) })).did.length, 2, "with everything held, only the last ten days");
  assert.deepEqual((await run({ state: async () => ({ ...state, heldFrom: "2026-10-01", heldTo: "2026-11-20" }) })).did[0], "read 2026-11-20 2026-12-17", "an outage is caught up from the last day held, leaving no gap");

  assert.deepEqual(tiktokHistoryWindow("2026-10-10"), { from: "2026-10-01", to: "2026-10-09" });
  assert.equal(tiktokHistoryWindow(SATOSLIM_TIKTOK_FLOOR), null);
  assert.deepEqual(tiktokHour("2026-12-15 13:00:00"), { day: "2026-12-15", hour: 13 });
  for (const bad of ["2026-12-15 24:00:00", "2026-12-15", "2026-12-15 13:30:00", null, 5]) assert.equal(tiktokHour(bad), null);
  assert.deepEqual(tiktokConnection({ TIKTOK_ADVERTISER_IDS: `${ACCOUNT}, ${ACCOUNT} nonsense`, TIKTOK_MARKETING_ACCESS_TOKEN: " k " }), { advertiserIds: [ACCOUNT], token: "k" });
  assert.equal(tiktokConnection({ TIKTOK_MARKETING_ACCESS_TOKEN: "k" }), null, "a key with no ad account is not a connection");
}

function aReportFileIsReadWholeOrRefused() {
  const HEAD = ["Campaign name", "By Day", "Cost", "Currency"];
  const parse = (rows: unknown[][], pounds = false) => parseTikTokReport(rows, { pounds, today: "2026-12-22" });
  const good = parse([["Satoslim report"], HEAD, ["dark ad ola", "2026-12-18", "1,200.50", "EGP"], ["Dark ad  Ola", "2026-12-20", 100, "EGP"], ["menna", new Date("2026-12-20T00:00:00Z"), "40", "EGP"], ["menna", "2026-12-22", "9", "EGP"], ["Total of 2 campaigns", "-", "1349.50", "EGP"]]);
  assert.ok(good.ok);
  const { rows, ...report } = good.report;
  assert.deepEqual(report, { campaigns: 2, from: "2026-12-18", silentDays: ["2026-12-19"], spend: 1340.5, to: "2026-12-20", todayLeftOut: true }, "today is left out, and a day no line names is said");
  assert.equal(tiktokReportSavedWords(report), "Loaded 1,341 EGP over 2 campaigns, 18 Dec 2026 to 20 Dec 2026. No spend is listed on 19 Dec 2026, so it counts as none. Today was left out: the day is not over.");
  assert.deepEqual(rows.map((row) => [row.campaign_id, row.campaign_name, row.day, row.spend]), [
    ["name:dark ad ola", "dark ad ola", "2026-12-18", 1200.5],
    ["name:dark ad ola", "Dark ad  Ola", "2026-12-20", 100],
    ["name:menna", "menna", "2026-12-20", 40],
  ]);
  const withIds = parse([["Campaign ID", "Campaign name", "Date", "Cost (EGP)"], ["1800000000000001", "menna", "2026-12-20", "5"], [1.8e18, "ola", "2026-12-20", "5"]]);
  assert.deepEqual(withIds.ok && withIds.report.rows.map((row) => row.campaign_id), ["1800000000000001", "name:ola"], "a number the spreadsheet rounded is never taken as TikTok's");

  const line = (day: unknown, cost: unknown, currency = "EGP", name = "menna") => [HEAD, [name, day, cost, currency]];
  const refused: Array<[unknown[][], RegExp]> = [
    [[["Campaign name", "Cost"], ["menna", 5]], /no column for the day/],
    [[["hello"], ["there"]], /found no heading/],
    [line("20/12/2026", 5), /line 2 .*not written as 2026-12-05/],
    [line("2026-12-01 ~ 2026-12-20", 5), /one line for a whole period/],
    [line("2026-12-23", 5), /a day that has not come/],
    [line("2026-12-20", "five"), /cost on line 2/],
    [line("2026-12-20", 5, "USD"), /in USD, not Egyptian pounds/],
    [line("2026-12-20", 5, "EGP", ""), /name is missing on line 2/],
    [line("2026-12-20", 5, ""), /does not say its currency/],
    [line("2026-12-22", 5), /holds today only/],
    [[HEAD], /no lines of spend/],
    [[HEAD, ["menna", "2026-12-20", 100, "EGP"], ["Total", "", 150, "EGP"]], /own total is .*150.* add up to .*100/],
    [[HEAD, ["Total", "", 5, "EGP"], ["menna", "2026-12-20", 5, "EGP"]], /lines after the file's total/],
  ];
  for (const [rowsOfFile, reason] of refused) {
    const reading = parse(rowsOfFile);
    assert.ok(!reading.ok, `🔴 refused whole: ${reason}`);
    assert.match(reading.reason, reason);
  }
  assert.ok(parse(line("2026-12-20", 5, ""), true).ok, "the box answers for the currency when the file does not");

  const held = { from: "2026-12-01", to: "2026-12-10" };
  assert.equal(tiktokReportGap({ from: "2026-12-11", to: "2026-12-20" }, held), null);
  assert.equal(tiktokReportGap({ from: "2026-12-20", to: "2026-12-21" }, { from: null, to: null }), null);
  assert.match(tiktokReportGap({ from: "2026-12-12", to: "2026-12-20" }, held) ?? "", /days between would be missing.*starts on 11 Dec 2026/, "🔴 a missing day never looks like a day with no spend");
  assert.match(tiktokReportGap({ from: "2026-11-01", to: "2026-11-29" }, held) ?? "", /ends on 30 Nov 2026/);
}

const sums = (orders: number, confirmed: number) => ({ canceled: 0, confirmed, confirmed_value: confirmed * 900, orders, orders_asked: orders, unreached: 0, value: orders * 900 });
const dayOf = (day: string, spend: number, orders: number, confirmed: number) => ({ day, spend, ...sums(orders, confirmed) });
const campaignOf = (name: string, spend: number, orders: number, confirmed: number, over: object = {}) => ({
  campaign_id: tiktokNameKey(name), campaign_name: name, campaigns_of_name: 1, first_day: "2026-12-14", last_day: "2026-12-20", last_spent_on: "2026-12-20", spend, spend_asked: spend, ...sums(orders, confirmed), ...over,
});
const WEEK = { from: "2026-12-14", to: "2026-12-20" };
const HELD = { held_from: "2026-10-01", held_to: "2026-12-21", ...WEEK };
const TIKTOK = parseAdCosts({
  ...HELD,
  apart: [{ kind: "unknown", tag: "photos winter", ...sums(3, 1) }, { kind: "no_number", tag: null, ...sums(2, 2) }, { kind: "no_spend", tag: "fatma", ...sums(1, 0) }],
  campaigns: [campaignOf("dark ad ola", 6000, 40, 20, { campaigns_of_name: 2 }), campaignOf("menna", 2000, 10, 5), campaignOf("Copy 1", 900, 3, 0)],
  days: [dayOf("2026-12-20", 8900, 56, 27)],
});
const STATE: TikTokState = { heldFrom: "2026-10-01", heldTo: "2026-12-21", lastError: null, lastReadAt: "2026-12-22T19:25:00Z", reportLoadedAt: null, reportName: null };
const viewOf = (over: Partial<Parameters<typeof tiktokSpendView>[0]> = {}) => tiktokSpendView({ askedFrom: WEEK.from, askedTo: WEEK.to, before: null, connected: true, costs: TIKTOK, now: NOW.getTime(), state: STATE, ...over });
const words = (view: { notices: Array<{ text: string }> }) => view.notices.map((notice) => notice.text).join(" ");

function nothingUnreadIsAZero() {
  assert.equal(tiktokNameKey("  Dark\u0020 AD\tola "), "dark ad ola", "the same key phx_satoslim_tiktok_costs makes");
  const view = viewOf();
  assert.equal(view.cards.length, 6);
  assert.match(words(view), /3 TikTok orders carry a campaign name Phoenix holds no spend for, so they are in no figure here: "photos winter" 3\./, "🔴 a name with no spend is said by name");
  assert.match(words(view), /2 TikTok orders carry no campaign name/);
  assert.ok(!view.rows.some((row) => row[0].includes("photos winter")), "and it is given no row, as if it had cost nothing");
  assert.match(view.rows[0][0], /^dark ad ola\n.* · 2 campaigns share this name$/);
  assert.deepEqual(view.rows[0].slice(1, 3), ["6,000 EGP", "40"]);
  assert.ok(view.rows.every((row) => row.length === 7), "no column of Meta's count");
  assert.ok(view.rows.some((row) => row[0].startsWith("fatma\nLate orders") && row[1] === "Not known"));
  assert.ok(view.verdicts.some((verdict) => /no confirmed order: Copy 1\. Together 900 EGP/.test(verdict)));

  assert.deepEqual([viewOf({ costs: null }).cards, /unread, not zero/.test(words(viewOf({ costs: null })))], [[], true]);
  const empty = parseAdCosts({ apart: [], campaigns: [], days: [] });
  const none = viewOf({ connected: false, costs: empty, state: { ...STATE, heldFrom: null, heldTo: null, lastReadAt: null } });
  assert.deepEqual([none.cards, none.rows], [[], []]);
  assert.match(words(none), /It is not known, not zero\./, "🔴 no access is never a zero");
  assert.match(words(viewOf({ costs: empty, state: { ...STATE, heldFrom: null, lastError: "No permission.", lastReadAt: null } })), /has not been read from TikTok yet: No permission\./);
  assert.match(words(viewOf({ costs: parseAdCosts({ held_from: "2026-12-21", held_to: "2026-12-21" }) })), /there is none for these days/);
  const late = viewOf({ state: { ...STATE, lastError: "Down.", lastReadAt: "2026-12-20T10:00:00Z" } });
  assert.ok(late.notices.some((notice) => notice.tone === "danger" && /the newest read failed: Down\./.test(notice.text)));
  assert.match(words(viewOf({ connected: false, state: { ...STATE, reportLoadedAt: "2026-12-22T09:00:00Z", reportName: "tiktok.xlsx" } })), /report file tiktok\.xlsx, loaded on .*, by the ad account's own days/);
}

/** Eight weeks of days, each with the same spend and orders. */
function weeks(spend: number, orders: number, confirmed: number, over: { from?: string; to?: string } = {}): AdCosts {
  const [from, to] = [over.from ?? "2026-10-26", over.to ?? "2026-12-20"];
  const days: object[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.push(dayOf(day, spend, orders, confirmed));
  return parseAdCosts({ apart: [], campaigns: [], days, from, held_from: from, held_to: to, to });
}

function theTwoAreSetSideBySideAndNeverAdded() {
  const places = (meta: AdCosts, tik: AdCosts, asked = WEEK) => adPlacesView({ askedFrom: asked.from, askedTo: asked.to, meta, tiktok: tik });
  const dear = places(weeks(1000, 20, 10), weeks(1000, 5, 2));
  assert.ok(dear);
  assert.deepEqual(dear.rows.map((row) => [row[0].split("\n")[0], row[1], row[2], row[4]]), [["Meta", "7,000 EGP", "140", "50 EGP"], ["TikTok", "7,000 EGP", "35", "200 EGP"]], "🔴 two lines and no line of both together");
  assert.match(dear.verdicts[0], /^By confirmed orders, TikTok is dearer than Meta: since 8 Dec 2026 /);
  assert.match(dear.verdicts[1], /^By orders, confirmed or not, TikTok is dearer than Meta: since 26 Oct 2026 its 56,000 EGP brought 280, and at Meta's cost in the same weeks the same money is 1,120\.$/);
  assert.match(places(weeks(1000, 5, 2), weeks(1000, 20, 10))?.verdicts[1] ?? "", /TikTok is cheaper than Meta/);
  assert.match(places(weeks(1000, 20, 10), weeks(1000, 20, 10))?.verdicts[1] ?? "", /cost the same/);
  assert.match(places(weeks(1000, 20, 10), weeks(100, 1, 0, { from: "2026-12-16" }))?.verdicts[1] ?? "", /too early to say/, "🔴 a handful of orders judges nobody");

  // Dear weeks count against both: TikTok took as much as Meta only once every ad was dear.
  const meta = weeks(1000, 20, 10);
  const late = "2026-11-23";
  const metaDear = { ...meta, days: meta.days.map((day) => (day.day >= late ? { ...day, orders: 5 } : day)) };
  const small = weeks(100, 2, 1);
  const tikDear = { ...small, days: small.days.map((day) => (day.day >= late ? { ...day, orders: 5, spend: 1000 } : day)) };
  assert.match(places(metaDear, tikDear)?.verdicts[1] ?? "", /TikTok and Meta cost the same/, "🔴 judged week by week: the two whole costs alone would call TikTok dearer");

  assert.match(places(meta, weeks(1000, 5, 2, { to: "2026-12-16" }))?.notices[0] ?? "", /From 14 Dec 2026 to 16 Dec 2026, the days held for both\./, "a day only one of them holds is in neither");
  assert.deepEqual(places(meta, weeks(1000, 5, 2, { to: "2026-12-01" }))?.rows, [], "nothing is shown for days one of them does not hold");
  assert.equal(places(meta, parseAdCosts({})), null);
}

function theWiringHolds() {
  const comesFirst = (text: string, first: string, then: string, why: string) => {
    assert.ok(text.includes(first) && text.includes(then), `${why}: both are there`);
    assert.ok(text.indexOf(first) < text.indexOf(then), why);
  };
  const reader = source("src/lib/satoslim-orders/tiktok/spend.ts");
  assert.doesNotMatch(reader, /method:\s*"|sendEmail|queueEmail|resend/i, "🔒 read only, and never an email");

  const route = source("app/api/admin/satoslim/tiktok-spend/route.ts");
  comesFirst(route, "assertSameOriginMutation(request)", "await resolveAccessContext(", "🔒 another site cannot send a file");
  comesFirst(route, "if (!canSeeSatoslimAdSpend(access.role)) {", "await request.formData()", "🔒 the Super Admin alone, before the file is read");
  comesFirst(route, "if (tiktokConnection()) {", "await saveTikTokReportFile(", "🔴 once TikTok itself is read, no file can write over it");
  comesFirst(route, "await writeAuditLog({", "return NextResponse.json({ success: true, message:", "🔒 and every file is audited");

  const dashboard = source("src/components/admin/satoslim/satoslim-dashboard.tsx");
  assert.ok(dashboard.includes("{canSeeSatoslimAdSpend(role) ? <SatoslimTikTokAdCosts from={from} to={to} /> : null}"), "🔒 drawn and read only behind its own gate");
  assert.equal(dashboard.split("<SatoslimTikTokAdCosts ").length - 1, 1);
  assert.ok(dashboard.includes("{connected ? null : <SatoslimTikTokSpendUpload />}"));

  const cron = source("app/api/cron/satoslim-ad-spend/route.ts");
  comesFirst(cron, "if (denied) return denied;", "await withDeadMansSwitch(", "🔒 the secret is checked before anything runs");
  assert.match(cron, /Promise\.allSettled\(\[runSatoslimAdSpend\(\), runSatoslimTikTokSpend\(\)\]\)/, "one platform's trouble never costs the other its read");
}

export async function runSatoslimTikTokSpendTests() {
  await theReadIsReadOnlyAndWholeOrNothing();
  await theRunSavesNothingItCouldNotRead();
  aReportFileIsReadWholeOrRefused();
  nothingUnreadIsAZero();
  theTwoAreSetSideBySideAndNeverAdded();
  theWiringHolds();
}
