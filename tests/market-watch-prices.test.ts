import assert from "node:assert/strict";

import { buildFeeds, LAST_PACK_BEFORE, newPacks, type FeedSources } from "../src/lib/market-watch/feed.ts";
import { marketNoticesFor, tellMarketWatch, type MarketListener } from "../src/lib/market-watch/notify.ts";
import { BOXES_OF_OURS, type PricedBox } from "../src/lib/market-watch/our-boxes.ts";
import { packSize } from "../src/lib/market-watch/packs.ts";
import { buildPriceTables } from "../src/lib/market-watch/price-tables.ts";
import type { PriceChange, StoredNews, StoredPrice, WatchedProduct } from "../src/lib/market-watch/types.ts";
import { resolveNotificationPolicy } from "../src/lib/notifications/policy.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// Market Watch, prices (owner, 2026-12-27: "price per tablet, same-day price bell and new competitor bell").

const TODAY = "2026-12-28";
const NOW = new Date("2026-12-28T07:00:00Z");

function product(productName: string, change: Partial<WatchedProduct> = {}): WatchedProduct {
  return { childrenOnly: false, competitorNames: [], ingredients: [], leaveOut: [], ownNames: [productName], productName, sameIngredient: [], watchId: productName.toLowerCase(), ...change };
}
const ROYAFLOXACIN = product("Royafloxacin", { competitorNames: ["Tavanic", "Levoxin", "Levanic", "Unibiotic"], ingredients: ["levofloxacin"] });
const SAGINKO = product("Saginko", { competitorNames: ["Tebonina"], ingredients: ["ginkgo"] });
const TEBOFORTIN = product("Tebofortin", { competitorNames: ["Tebonina"], ingredients: ["ginkgo"] });
const PRODUCTS = [ROYAFLOXACIN, SAGINKO, TEBOFORTIN];

function pack(id: number, name: string, price: number, change: Partial<StoredPrice> = {}): StoredPrice {
  return { contents: "Levofloxacin · Maker", firstSeenOn: TODAY, id, name, nameAr: "", price, ...change };
}
function box(code: string, prices: Partial<PricedBox>): PricedBox {
  return { ...BOXES_OF_OURS.find((item) => item.code === code)!, factoryPrice: null, publicPrice: null, ...prices };
}

export function runMarketWatchPackSizeTests() {
  // Names as the site prints them, and what one price is for.
  for (const [name, count, unit, strength] of [
    ["royafloxacin 500mg 10 f.c. tabs.", 10, "tablet", "500 mg"],
    ["conviban 100mg 20 scored f.c. tabs.", 20, "tablet", "100 mg"],
    ["alfaspect 500 mg 5 s.f.c. tabs.", 5, "tablet", "500 mg"],
    ["psychodal 1 mg 10 oral dis. tab.", 10, "tablet", "1 mg"],
    ["psychodal 2 mg 10 oral dis.tab.", 10, "tablet", "2 mg"],
    ["lornicam 8mg rapid 10 disintegrating tab.", 10, "tablet", "8 mg"],
    ["sprinkazen 25mg sprinkle 10 caps.", 10, "capsule", "25 mg"],
    ["ginkobonina plus 30 h.g. caps.", 30, "capsule", null],
    ["no-tuss 10 soft gelatin cap.", 10, "capsule", null],
    ["vitamin k-2 (menaq7) 50 mcg 30 softgels", 30, "capsule", "50 mcg"],
    ["ossofortin 0.25mg (10.000 i.u.) 30 tabs", 30, "tablet", "10,000 IU"],
    ["nutrimax omega 3 (children) 14 sachets", 14, "sachet", null],
    ["g.c. mol 6 eff. sachet", 6, "sachet", null],
    ["rectoplexil 10 paed.supp.", 10, "suppository", null],
    ["fit 12 filter bags", 12, "tea bag", null],
    ["levoflox 500mg vial for i.v. inf.", 1, "vial", "500 mg"],
    ["moxiflox 400mg/250ml sol. for inf.", 1, "vial", "400 mg"],
    ["farcosolvin 120ml syrup", 12, "10 ml", null],
    ["risperdal 1mg/ml oral solution 30 ml", 3, "10 ml", "1 mg/ml"],
    ["peopospan 0.7gm/100ml syrup 120ml", 12, "10 ml", null],
    ["octovent syrup 100 ml 50mg/5ml", 10, "10 ml", null],
  ] as const) {
    const size = packSize({ contents: "x · Maker", name });
    assert.deepEqual(size && [size.count, size.unit, size.strength], [count, unit, strength], name);
  }
  const milk = (name: string, contents: string) => packSize({ contents, name });
  assert.deepEqual(milk("s-26 promil gold 2 milk 800 gm", "Milk Formula Stage 2 · Wyeth"), { count: 8, kind: "milk", strength: "stage 2", unit: "100 g" });
  assert.equal(milk("nan lf milk 400 gm", "Lactose Free Milk Formula · Nestle")?.strength, "lactose free", "a milk is compared with its own kind");
  assert.deepEqual([packSize({ contents: "x", name: "mucoswab 20 unidose oral soln.* 5 ml" }), packSize({ contents: "x", name: "kipro tabs" })], [null, null], "a pack that does not say how many it holds gives no price of one");
}

export function runMarketWatchPriceOfOneTests() {
  const packs = [
    pack(1, "tavanic 500mg 5 f.c.tab", 192),
    pack(2, "levoxin 500mg 5 f.c. tab.", 76),
    pack(3, "levanic 500mg 10 f.c. tab.", 30),
    pack(4, "levanic 750mg 5 f.c. tab.", 5),
    pack(5, "levoxin 500mg vial 100 ml", 1),
    pack(6, "royafloxacin 500mg 10 f.c. tabs.", 50),
    pack(7, "unibiotic 500mg 5 f.c. tab.", 66),
    pack(8, "unibiotic 500 mg 5 f.c.tab.", 37.5),
  ];
  const changes: PriceChange[] = [{ changedOn: "2026-12-20", itemId: 1, name: "تافانيك", newPrice: 192, oldPrice: 134 }];
  const tableOf = (name: string, listed: readonly StoredPrice[], boxes: readonly PricedBox[]) => buildPriceTables(listed, changes, PRODUCTS, boxes).find((table) => table.productName === name)!;
  const table = tableOf("Royafloxacin", packs, [box("RO001", { factoryPrice: 60, publicPrice: 92 })]);
  assert.deepEqual(
    table.groups.map((group) => [group.label, group.ours, group.rows.map((row) => [row.name.split(" ")[0], row.each])]),
    [
      ["Tablets, 500 mg", true, [["Levanic", 3], ["Royafloxacin", 9.2], ["Unibiotic", 13.2], ["Levoxin", 15.2], ["Tavanic", 38.4]]],
      ["Tablets, 750 mg", false, [["Levanic", 1]]],
      ["Vials, 500 mg", false, [["Levoxin", 1]]],
    ],
    "one tablet against one tablet, the cheapest first, and never another strength or a vial; a pack listed twice is one, at its higher price",
  );
  const [ours] = table.ours;
  assert.deepEqual([ours!.row.price, ours!.row.url, ours!.cheaper, ours!.others, ours!.low, ours!.high], [92, null, 1, 4, 3, 38.4], "our own price list stands, not the site's 50 EGP");
  assert.deepEqual(table.groups[0]!.rows.at(-1)!.change, { day: "2026-12-20", from: 134 });
  assert.equal(tableOf("Royafloxacin", packs, []).ours[0]!.row.price, 50, "with no price in our list the site's is shown");

  // What the site keeps from before our last price change is said to be old, and is compared with nothing.
  const drops = [pack(11, "tebofortin 40mg/ml oral soln. 30 ml", 24.75), pack(12, "tebofortin 40mg 30 f.c.tab.", 174), pack(13, "tebofortin 40mg 10 f.c.tab.", 174), pack(14, "tebonina forte 40mg 20 f.c. tab", 90)];
  const ginkgo = tableOf("Tebofortin", drops, [box("TE001", { factoryPrice: 70 }), box("TE003", { factoryPrice: 94 })]);
  assert.deepEqual(
    ginkgo.ours.map(({ cheaper, others, row }) => [row.name, row.old, row.each, cheaper, others]),
    [["Tebofortin 40 mg 30 film-coated tablets", false, 5.8, 1, 1], ["Tebofortin 40 mg/ml oral solution 30 ml", true, null, 0, 0]],
    "and a pack of 10 at the price of our 30 is not shown beside the one we sell",
  );
  const saginko = tableOf("Saginko", drops, [box("SA001", { publicPrice: 270 })]);
  assert.deepEqual([saginko.ours[0]!.row.each, saginko.ours[0]!.others, saginko.packs], [9, 0, 2], "a product the site does not list has our price all the same, and our Tebofortin is never its competitor");
  for (const item of BOXES_OF_OURS) assert.ok(packSize(item), `${item.code} says what one of it is`);
}

function story(day: string, named: string): StoredNews {
  return { about: "", language: "ar", named: [named], publishedAt: `${day}T10:00:00Z`, source: "youm7.com", title: "خفض أسعار أدوية", topic: "price", url: `https://x.eg/${encodeURIComponent(named)}-${day}` };
}

export function runMarketWatchNewPackTests() {
  const old = [pack(9, "tavanic 500mg 5 f.c.tab", 192), pack(10, "tavanic 750 mg 5 tab", 260)];
  const added = [
    pack(LAST_PACK_BEFORE + 3, "levokim 500 mg 5 f.c. tabs.", 80),
    pack(LAST_PACK_BEFORE + 1, "tavanic 500 mg 5 f.c. tab.", 192),
    pack(LAST_PACK_BEFORE + 2, "tavanic 250 mg 5 f.c.tab", 120),
    pack(LAST_PACK_BEFORE + 4, "levokim 500mg 5 f.c.tab", 80),
  ];
  assert.deepEqual(newPacks([...old, pack(30_071, "levoxin 500 mg 5 tab", 76)]), [], "a pack the site had on 27 December is not new, whenever Phoenix first sees it");
  assert.deepEqual(newPacks([...old, ...added]).map(({ brandKnown, pack: item }) => [item.name, brandKnown]), [["tavanic 250 mg 5 f.c.tab", true], ["levokim 500 mg 5 f.c. tabs.", false]], "one the site only numbered again is not new, and one listed twice is one");

  const sources: FeedSources = { changes: [], news: [], notices: [], packs: [...old, ...added, pack(LAST_PACK_BEFORE + 5, "royafloxacin 750 mg 5 f.c. tabs", 90)], reports: [] };
  const items = buildFeeds(sources, [{ ...ROYAFLOXACIN, competitorNames: [...ROYAFLOXACIN.competitorNames, "Levokim"] }], "2026-12-01", TODAY)[0]!.items;
  assert.deepEqual(items.map((item) => [item.topic, item.headline, item.detail]).sort(), [
    ["launch", "New competitor: Levokim 500 mg 5 film-coated tablets, 80 EGP", "16 EGP per tablet. Made by Maker."],
    ["launch", "New pack of a competitor: Tavanic 250 mg 5 film-coated tablets, 120 EGP", "24 EGP per tablet. Made by Maker."],
  ], "a new pack of our own is no competitor");
}

export async function runMarketWatchFoundBellTests() {
  const listener = (hrId: string, watchIds: string[] | null, ownOnly = false): MarketListener => ({ hrId, ownOnly, watchIds: watchIds && new Set(watchIds) });
  const people = [listener("MM-1", null), listener("PM-1", ["saginko"]), listener("PM-2", ["royafloxacin"]), listener("SA-1", null, true)];
  const sources: FeedSources = {
    changes: [
      { changedOn: TODAY, itemId: 14, name: "تيبونينا", newPrice: 90, oldPrice: 60 },
      { changedOn: "2026-12-10", itemId: 1, name: "تافانيك", newPrice: 192, oldPrice: 134 },
    ],
    news: [story("2026-12-27", "Royafloxacin 500 mg من 92 إلى 70 جنيهًا"), story("2026-12-28", "سعر Royafloxacin لم يتغير")],
    notices: [],
    packs: [pack(1, "tavanic 500mg 5 f.c.tab", 192), pack(14, "tebonina forte 40mg 20 f.c. tab", 90, { contents: "Ginkgo · Eipico" })],
    reports: [],
  };
  const feeds = buildFeeds(sources, PRODUCTS, "2026-12-25", TODAY);
  const ring = (told: string[] = [], from = feeds) => marketNoticesFor({ found: { feeds: from, told: new Set(told) }, lastWeek: null, listeners: people, notices: [] });
  const rung = ring();
  assert.deepEqual(rung.map((notice) => [notice.hrId, notice.eventType]), [["MM-1", "price_change"], ["PM-1", "price_change"], ["PM-2", "price_change"], ["SA-1", "price_change"]], "each marketer for their own products; the Super Admin for our own product only");
  const of = (hrId: string) => rung.find((notice) => notice.hrId === hrId)!;
  assert.deepEqual([of("PM-1").title, of("PM-1").message], ["Tebonina forte 40 mg 20 film-coated tablets: price up from 60 to 90 EGP (50% higher)", "Competes with Saginko. egyptdwa.com, 28 Dec 2026."]);
  assert.deepEqual([of("SA-1").title, of("PM-2").title], ["Royafloxacin 500 mg: price cut from 92 to 70 EGP (24% lower)", "Royafloxacin 500 mg: price cut from 92 to 70 EGP (24% lower)"], "two weeks old is not news, and a story with no price rings nobody");
  assert.equal(of("MM-1").title, "2 price changes: Royafloxacin, Saginko, Tebofortin");
  assert.match(of("MM-1").message, /Competes with Saginko and Tebofortin\.$/m, "a pack that competes with two of ours is one line");

  // The price site records our cut some days after the papers did: the same figures are the same news.
  assert.ok(of("PM-2").found?.includes("Royafloxacin 92>70"));
  const later = buildFeeds({ ...sources, changes: [{ changedOn: TODAY, itemId: 6, name: "رويافلوكساسين", newPrice: 70, oldPrice: 92 }], news: [], packs: [pack(6, "royafloxacin 500mg 10 f.c. tabs.", 70)] }, PRODUCTS, "2026-12-25", TODAY);
  assert.deepEqual(ring(["MM-1 Royafloxacin 92>70", "PM-2 Royafloxacin 92>70", "SA-1 Royafloxacin 92>70"], later), []);

  const both = buildFeeds({ ...sources, changes: [], news: [{ ...story(TODAY, "Royafloxacin 500 mg من 92 إلى 70 جنيهًا"), named: ["Royafloxacin 500 mg من 92 إلى 70 جنيهًا", "Saginko 120 mg من 270 إلى 200 جنيه"] }] }, PRODUCTS, "2026-12-25", TODAY);
  assert.equal(ring([], both).find((notice) => notice.hrId === "SA-1")?.title, "2 price changes: Royafloxacin, Saginko", "one article that cuts two of our prices tells both");

  const login = (hr_id: string, role: string, scope: string[] | null = null): Row => ({ hr_id, is_active: true, is_test_persona: false, login_id: hr_id, product_scope_override: scope, role });
  const watch: Row = { active: true, children_only: false, confirmed_at: null, confirmed_by_hr_id: null, disease_terms: [], id: "a", ingredient_terms: ["levofloxacin"], last_checked_at: null, last_error: null, leave_out_terms: [], line: "Anti Infective", product_codes: ["RO001"], product_name: "Royafloxacin", sort: 1 };
  const change = (item_id: number, name: string, changed_on: string): Row => ({ changed_on, item_id, name, new_price: "120.00", old_price: "100.00" });
  const standIn: StandIn = {
    tables: {
      app_auth_users: [login("MM-1", "Marketing Manager"), login("SA-1", "Super Admin")],
      clinical_trial_watches: [watch],
      drug_authority_notices: [],
      employees: ["MM-1", "SA-1"].map((hr_id) => ({ employment_status: "Active", full_name: hr_id, hr_id })),
      market_news: [],
      market_price_changes: [change(7, "tavanic 500 mg", TODAY), change(9, "tavanic 750 mg", "2026-12-20")],
      market_prices: [{ contents: "Levofloxacin · Sanofi", first_seen_at: "2026-12-27T10:00:00Z", id: 7, name: "tavanic 500 mg 5 tab", name_ar: "", price: "120.00" }],
      market_reports: [],
      market_watch_names: [{ competitor_names: ["Tavanic", "Levokim"], own_names: [], updated_at: "2026-12-24T00:00:00Z", watch_id: "a" }],
      market_watch_reads: [],
      notification_deliveries: [],
      notification_events: [],
      notification_preferences: [],
      source_of_sales_products: [{ family: "Royafloxacin", line: "Anti Infective", product_code: "RO001" }],
    },
  };
  const stored = () => standIn.tables.notification_events!;
  await withPostgrestStandIn(standIn, async (seen) => {
    await tellMarketWatch({ now: NOW });
    assert.deepEqual(stored().map((row) => [row.employee_hr_id, row.event_type]), [["MM-1", "price_change"]], "a competitor's price is the marketers' to hear of; one from last week never rings late");
    assert.doesNotMatch(String(stored()[0]!.subject), /750|price changes/);
    await tellMarketWatch({ now: NOW });
    assert.equal(stored().length, 1, "nobody hears the same change twice");

    standIn.tables.market_price_changes!.push(change(8, "levoxin 500 mg levofloxacin", TODAY));
    standIn.tables.market_prices!.push(
      { contents: "Levofloxacin · Amoun", first_seen_at: "2026-12-27T10:00:00Z", id: 8, name: "levoxin 500 mg levofloxacin 5 tab", name_ar: "", price: "120.00" },
      { contents: "Levofloxacin · Kim", first_seen_at: "2026-12-28T06:00:00Z", id: LAST_PACK_BEFORE + 1, name: "levokim 500 mg 5 f.c. tabs", name_ar: "", price: "80.00" },
    );
    await tellMarketWatch({ now: new Date("2026-12-28T14:00:00Z") });
    assert.deepEqual(stored().slice(1).map((row) => [row.event_type, row.subject]), [["price_change", "Levoxin 500 mg levofloxacin 5 tablets: price up from 100 to 120 EGP (20% higher)"], ["new_competitor", "New competitor: Levokim 500 mg 5 film-coated tablets, 80 EGP"]], "the afternoon's change is told by itself, and the morning's is not said again");
    assert.deepEqual([...new Set(standIn.tables.notification_deliveries!.map((row) => row.channel))], ["in_app"]);
    assert.equal(seen.filter((entry) => entry.kind === "outbound").length, 0, "the bell and nothing else");
  });
  for (const eventType of ["price_change", "new_competitor"]) assert.deepEqual(resolveNotificationPolicy({ eventType, module: "market_watch" }).channels, ["in_app"]);
}
