import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildProspects, buildProspectsSteps } from "@/lib/prospection/match";
import { marksOf, marksOfSteps, type ProspectScope } from "@/lib/prospection/scopes";

import { matchNamedPharmacy, type MapShopRow, type MatchResult } from "../src/lib/customer-360/pharmacy-matcher.ts";
import { foldCustomerName } from "../src/lib/customer-master/name-key.ts";
import { buildFeeds, buildFeedsSteps } from "../src/lib/market-watch/feed.ts";
import { weekStories, weekStoriesSteps, withMentions, withMentionsSteps } from "../src/lib/market-watch/rules.ts";
import type { StoredNews, StoredNotice, WatchedProduct } from "../src/lib/market-watch/types.ts";
import { cairoDateOnly } from "../src/lib/outstation/departure-evidence.ts";
import { pharmacyNameKey } from "../src/lib/phoenix-crm/pharmacy-call-rules.ts";
import { runSteps, runStepsPaced, sortSteps } from "../src/lib/platform/yield-to-event-loop.ts";
import { classifyCustomerChannel } from "../src/lib/sales/customer-channel.ts";
import { type BrickBorder, insideBorder } from "../src/lib/territory-management/brick-border-rules.ts";
import { shareOutSteps } from "../src/lib/territory-management/building-growth.ts";
import { assignBuildingsSteps, assignBuildingsToBricks, BUILDING_YEARS, CELLS_PER_STEP, placesWithoutBrick, placesWithoutBrickSteps } from "../src/lib/territory-management/building-growth-rules.ts";
import { stripComments } from "./support/comment-strip.ts";

// 🔴 THE PAGE SERVER ANSWERS EVERYONE ON ONE THREAD, SO NO PAGE'S SUMS HOLD IT IN ONE GO (31 Dec 2026, "fix the 113
// shorter freezes"). Measured on production's own rows, longest stop before and after, the answer the same byte for
// byte: Customer 360's rebuild 23.9 s to under 1.2 s, Expense Approvals 11.2 s to 0.5 s, Field Workforce Compliance and
// the managers' team calendar 7.2 s to 0.4 s, Phoenix Ranks' nightly rebuild 5.4 s to 0.5 s. Here: the shops are looked up by name with the same answer; the names fold the same; no date
// formatter is built per row; and each of those pages still lets the site in between its heavy steps.

const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));

const NAMES = ["صيدلية النور", "النور", "صيدليه النور", "النور الجديدة", "صيدلية الشفاء", "الشفاء الكبرى", "مخزن النور", "الحياة", "Al Nour pharmacy", ""];

function shopsOf(brick: string, count: number, random: (below: number) => number, onRead?: () => void): MapShopRow[] {
  return Array.from({ length: count }, (_, at) => {
    const customerName = NAMES[random(NAMES.length)];
    const row = { address: null, areaCode: "GZ3", brickId: brick, customerCode: random(12) === 0 ? " " : String(1000 + (at % 9)), customerName, distributorCode: ["IS", "ps ", "RM"][random(3)] };
    if (onRead) Object.defineProperty(row, "customerName", { get: () => (onRead(), customerName) });
    return row;
  });
}

/** The candidates and pairs as the matcher worked them out until 31 Dec 2026: every shop read for every name. */
function readRowByRow(input: { areaShops: MapShopRow[]; brickId: string; brickShops: MapShopRow[]; nameKey: string }) {
  const keyOf = (row: MapShopRow) => pharmacyNameKey(row.customerName ?? "");
  const store = (row: MapShopRow) => classifyCustomerChannel(row.customerName, row.customerCode, row.distributorCode) === "store";
  const shops = input.brickShops.filter((row) => row.customerCode.trim() && row.distributorCode.trim());
  const exact = shops.filter((row) => keyOf(row) === input.nameKey && !store(row));
  const near = (left: string, right: string) => Boolean(left && right && left !== right && Math.min(left.length, right.length) >= 4 && (left.includes(right) || right.includes(left)));
  const elsewhere = input.areaShops.filter((row) => row.brickId !== input.brickId && keyOf(row) === input.nameKey && !store(row));
  return { elsewhere: elsewhere.length, exact: exact.length, near: exact.length > 0 ? 0 : shops.filter((row) => near(keyOf(row), input.nameKey) && !store(row)).length };
}

function theSameShopsByName() {
  let seed = 11;
  // Same numbers every run (Park and Miller): the products stay well inside what a number holds exactly.
  const random = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  let tied = 0;
  let waiting = 0;
  for (let round = 0; round < 60; round += 1) {
    const brickShops = shopsOf("B1", 1 + random(9), random);
    const areaShops = [...brickShops, ...shopsOf("B2", 1 + random(5), random)];
    for (const name of NAMES.filter(Boolean)) {
      const input = { areaShops, brickId: "B1", brickShops, nameKey: pharmacyNameKey(name) };
      const slow = readRowByRow(input);
      const result: MatchResult = matchNamedPharmacy(input);
      if (slow.exact > 0) {
        tied += 1;
        assert.ok(result.status === "auto" ? result.pairs.length > 0 : result.reason === "two_shops_one_distributor" && result.candidates.length === slow.exact, `round ${round} ${name}: the brick's own shops of that name decide`);
      } else {
        waiting += 1;
        assert.equal(result.status, "waiting");
        assert.equal(result.candidates.length, Math.min(12, slow.near + slow.elsewhere), `round ${round} ${name}: the same shops are offered`);
        assert.equal(result.reason, slow.near > 0 ? "near_name_only" : slow.elsewhere > 0 ? "other_brick_only" : "no_candidate");
      }
    }
  }
  assert.ok(tied > 50 && waiting > 50, "both sides of the rule were tried");

  // A list added to after its first look is read again, never answered from the old one.
  const growing = shopsOf("B1", 1, () => 0);
  growing[0] = { ...growing[0], customerCode: "1", customerName: "الحياة" };
  const ask = () => matchNamedPharmacy({ areaShops: [], brickId: "B1", brickShops: growing, nameKey: pharmacyNameKey("صيدلية النور") }).status;
  assert.equal(ask(), "waiting");
  growing.push({ ...growing[0], customerCode: "2", customerName: "صيدلية النور" });
  assert.equal(ask(), "auto");
}

function anAreaIsReadOnce() {
  let reads = 0;
  const areaShops = shopsOf("B2", 400, (below) => below - 1, () => void (reads += 1));
  let passes = 0;
  Object.defineProperty(areaShops, Symbol.iterator, { value: () => ((passes += 1), Array.prototype[Symbol.iterator].call(areaShops)) });
  Object.defineProperty(areaShops, "filter", { value: (keep: (row: MapShopRow) => boolean) => ((passes += 1), Array.prototype.filter.call(areaShops, keep)) });
  for (let item = 0; item < 300; item += 1) matchNamedPharmacy({ areaShops, brickId: "B1", brickShops: [], nameKey: `name${item}` });
  assert.equal(passes, 1, "300 names go through an area's shops once between them, not once each");
  assert.ok(reads <= areaShops.length * 2, `300 names read an area's 400 shops once between them, not once each: ${reads} reads`);
}

/** The name key's first step as it was: a character at a time. */
function marksDroppedOneByOne(text: string): string {
  return Array.from(text.normalize("NFKD"))
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return !(code >= 0x0300 && code <= 0x036f) && !(code >= 0x064b && code <= 0x065f) && code !== 0x0670;
    })
    .join("");
}

function namesFoldTheSame() {
  for (let code = 0x20; code < 0x3000; code += 1) {
    const name = `ص${String.fromCodePoint(code)}ي A${String.fromCodePoint(code)}b`;
    assert.equal(foldCustomerName(name), foldCustomerName(marksDroppedOneByOne(name)), `U+${code.toString(16)} folds as it did`);
  }
  assert.equal(foldCustomerName("صَيْدَلِيَّةُ الشِّفَاء 😀 Café"), "صيدلية الشفاء cafe");
}

function noFormatterPerRow() {
  const Native = Intl.DateTimeFormat;
  let built = 0;
  Intl.DateTimeFormat = new Proxy(Native, {
    apply: (target, self, args) => ((built += 1), Reflect.apply(target, self, args)),
    construct: (target, args) => ((built += 1), new target(...(args as ConstructorParameters<typeof Native>))),
  });
  try {
    for (let row = 0; row < 500; row += 1) assert.equal(cairoDateOnly("2026-12-31T22:30:00Z"), "2027-01-01");
  } finally {
    Intl.DateTimeFormat = Native;
  }
  assert.equal(built, 0, "a trip's Cairo day is worked out with one kept formatter");
  assert.match(read("src/lib/rep-ranks/server/compute.ts"), /return CAIRO_DAY\.format\(at\);/, "and so is a customer's, every night");
}

async function oneRuleTwoWaysToRunIt() {
  const work = function* (): Generator<void, string> {
    for (let step = 0; step < 40; step += 1) {
      const until = performance.now() + 2;
      while (performance.now() < until);
      yield;
    }
    return "done";
  };
  assert.equal(runSteps(work()), "done");
  let answered = 0;
  let running = true;
  const others = (async () => {
    while (running) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      answered += 1;
    }
  })();
  assert.equal(await runStepsPaced(work(), 10), "done");
  running = false;
  await others;
  assert.ok(answered >= 3, `everyone else is answered while it runs: ${answered}`);
}

// ── The second list: what the recorder named on 31 Dec 2026 ("Fix the server freezes") ─────────────────────────────────
// Building growth 3.4 s to 0.1 s, the Market Watch notices 2.1 s to 0.2 s, Fino's Prospection answer 1.2 s to 0.3 s, the
// customer master sheet 0.6 s to 0.25 s and the trips' places 0.3 s to 0.2 s, on production's own rows, the same answers.

/** Runs the steps to the end and says the most `count` rose by between two places where it may pause. */
function mostInOneStep<T>(steps: Generator<void, T>, count: () => number): { answer: T; most: number; stops: number } {
  let [before, most, stops] = [count(), 0, 0];
  for (;;) {
    const step = steps.next();
    most = Math.max(most, count() - before);
    before = count();
    if (step.done) return { answer: step.value, most, stops };
    stops += 1;
  }
}

function oneSortInSteps() {
  for (const size of [0, 1, 2, 999, 1_000, 1_001, 7_300]) {
    const rows = Array.from({ length: size }, (_, at) => ({ at, key: (at * 7_919) % 211 }));
    let compared = 0;
    const compare = (left: { key: number }, right: { key: number }) => ((compared += 1), left.key - right.key);
    const { answer, most } = mostInOneStep(sortSteps(rows, compare, 100), () => compared);
    assert.deepEqual(answer, [...rows].sort((left, right) => left.key - right.key), `${size} rows: the very order sort gives, equal rows left as they stood`);
    assert.ok(most <= 100 * 8, `${size} rows: never more than one slice between two rests, got ${most} comparisons`);
  }
}

function buildingsAFewCellsAtATime() {
  let asked = 0;
  const h3 = {
    cellOf: (lat: number, lng: number, resolution: number) => ((asked += 1), `${resolution}:${Math.floor(lat * (resolution + 1))}:${Math.floor(lng * (resolution + 1))}`),
    centreOf: (cell: string) => {
      asked += 1;
      const [first, lat, lng] = cell.split(":").map(Number);
      return cell.startsWith("c") ? { lat: 24 + (Number(cell.slice(1)) % 700) / 100, lng: 29 + (Number(cell.slice(1)) % 430) / 100 } : { lat: lat / (first + 1), lng: lng / (first + 1) };
    },
  };
  const count = 4 * CELLS_PER_STEP + 3;
  const figures = (at: number) => BUILDING_YEARS.map((_, year) => (at % 13) * year);
  const packed = Array.from({ length: count }, (_, at) => [`c${at}`, ...figures(at), 100].join(",")).join(";");
  const pins = Array.from({ length: 40 }, (_, at) => ({ brickId: `B${at}`, lat: 24 + at / 6, lng: 29 + at / 10 }));
  const { answer, most, stops } = mostInOneStep(shareOutSteps(h3, packed, pins), () => asked);
  assert.ok(most <= 2 * CELLS_PER_STEP + 2, `Egypt's cells are worked out a few hundred at a time, got ${most} at once`);
  // Read, laid in hexagons, shared out between the bricks: each goes through every cell.
  assert.ok(stops >= 3 * 4, `and each of its passes can pause, got ${stops}`);

  const cells = Array.from({ length: count }, (_, at) => ({ ...h3.centreOf(`c${at}`), all: 100, counts: figures(at) }));
  assert.equal(mostInOneStep(assignBuildingsSteps({ cells, pins }), () => 0).stops, 4, "sharing them out rests by itself");
  assert.equal(mostInOneStep(placesWithoutBrickSteps({ cells, groupOf: () => "one", pins }), () => 0).stops, 4, "and so does gathering what no brick is near");
  const whole = assignBuildingsToBricks({ cells, pins });
  assert.deepEqual([answer.byBrick, answer.beyondReach, answer.egypt], [whole.byBrick, whole.beyondReach, whole.total], "and it is the answer of doing it in one go");
  assert.ok(whole.beyond.length > 0 && whole.byBrick.values().some((held) => held.all > 0), "with buildings on both sides of the reach");
  assert.deepEqual(answer.places, placesWithoutBrick({ cells: whole.beyond, groupOf: (lat, lng) => h3.cellOf(lat, lng, 5), pins }));
}

function marketWatchOneHeadlineAtATime() {
  const products: WatchedProduct[] = [{ childrenOnly: false, competitorNames: ["Tavanic"], ingredients: ["levofloxacin"], leaveOut: [], ownNames: ["Royafloxacin"], productName: "Royafloxacin", sameIngredient: [], watchId: "w1" }];
  let looked = 0;
  const titled = <T extends object>(row: T, title: string): T => Object.defineProperty(row, "title" in row ? "title" : "product", { enumerable: true, get: () => ((looked += 1), title) }) as T;
  const news = Array.from({ length: 60 }, (_, at) => titled({ about: "", language: "en", named: at % 3 === 0 ? ["Tavanic is short in pharmacies"] : [], publishedAt: `2026-12-2${at % 7}T10:00:00Z`, source: `paper ${at % 5}`, title: "", topic: "shortage", url: `https://x/${at}` } as unknown as StoredNews, `Medicine shortage number ${at + 10}`));
  const notices = Array.from({ length: 20 }, (_, at) => titled({ batches: null, expiry: null, id: `n${at}`, kind: "recall", letterUrl: "", maker: null, number: at, product: "", publishedOn: "2026-12-20", reason: null, recallClass: null, year: 2026 } as unknown as StoredNotice, "Tavanic 500 mg"));
  const sources = { changes: [], news, notices, packs: [], reports: [] };
  // What one headline costs, read by itself: no step may cost more than two of them.
  const alone = mostInOneStep(buildFeedsSteps({ ...sources, news: news.slice(0, 1), notices: [] }, products, "2026-12-01", "2026-12-27"), () => looked).most;
  assert.ok(alone > 0);
  const feeds = mostInOneStep(buildFeedsSteps(sources, products, "2026-12-01", "2026-12-27"), () => looked);
  assert.ok(feeds.stops >= 80 && feeds.most <= 2 * alone, `a place to pause at each headline and notice: ${feeds.stops} stops, ${feeds.most} at once, ${alone} for one`);
  assert.ok(feeds.answer[0].items.length > 0, "the names were heard");
  assert.deepEqual(feeds.answer, buildFeeds(sources, products, "2026-12-01", "2026-12-27"));
  const week = mostInOneStep(weekStoriesSteps(news, "2026-12-20", products), () => looked);
  assert.ok(week.stops >= 60, `the week's stories too: ${week.stops}`);
  assert.deepEqual(week.answer, weekStories(news, "2026-12-20", products));
  const board = mostInOneStep(withMentionsSteps(notices, products, "2026-12-27"), () => looked);
  assert.ok(board.stops >= 20, `and the notices: ${board.stops}`);
  assert.deepEqual(board.answer, withMentions(notices, products, "2026-12-27"));

  const bell = read("src/lib/market-watch/notify.ts");
  const page = read("src/lib/market-watch/service.ts");
  for (const [name, source] of [["the bell", bell], ["the page", page]] as const) {
    for (const steps of ["buildFeedsSteps", "weekStoriesSteps", "withMentionsSteps"]) assert.match(source, new RegExp(`await runStepsPaced\\(${steps}\\(`), `${name} rests through ${steps}`);
    assert.ok(!/\b(?:buildFeeds|weekStories|withMentions)\(/.test(source), `${name} never runs one of them in a single go`);
  }
}

function prospectionOnePlaceAtATime() {
  const at = (lat: number, lon: number, areaCode: string) => ({ areaCode, areaName: `Area ${areaCode}`, brickName: `Brick ${lat}`, lat, lon });
  const bricks = [at(30, 31, "A"), at(30.1, 31.1, "A"), at(30.3, 31.3, "B"), at(30.4, 31.4, "B")];
  const places = Array.from({ length: 50 }, (_, n) => ({ id: `p${n}`, kind: "clinic", lat: 30 + n / 120, lon: 31 + n / 120, name: `Clinic ${n}`, phone: null, release: "r", speciality: "Pediatrics" }));
  const input = { areas: new Set(["A", "B"]), bricks, customers: [], lineCode: null, places } as unknown as Parameters<typeof buildProspects>[0];
  const built = mostInOneStep(buildProspectsSteps(input), () => 0);
  assert.ok(built.stops >= places.length, `a place to pause at every place of the map: ${built.stops}`);
  assert.deepEqual(built.answer, buildProspects(input));

  const seat = (areaCode: string) => ({ areaCode, areaName: `Area ${areaCode}`, seatId: `S${areaCode}` });
  const scope = { kind: "region", region: null, seat: { areaCode: null, areaName: null, seatId: "DM" }, seats: [seat("A"), seat("B")] } as unknown as ProspectScope;
  const marks = { areas: new Set(["A", "B"]), bricks, lineAreas: [], onLand: () => true, places: [], scope };
  const drawn = mostInOneStep(marksOfSteps(marks), () => 0);
  assert.equal(drawn.stops, 2, "and before each rep's border");
  assert.equal(drawn.answer.length, 3);
  assert.deepEqual(drawn.answer, marksOf(marks));

  const reader = read("src/lib/prospection/server.ts");
  assert.match(reader, /await runStepsPaced\(buildProspectsSteps\(/);
  assert.match(reader, /borders \? await runStepsPaced\(marksOfSteps\(.*\)\) : \[\]/, "the borders are worked out only for a caller that draws them");
  assert.match(read("src/lib/fino/marketing/kpis-sources.ts"), /loadProspection\(viewer, id, \{ borders: false \}\)/, "and Fino draws none: he asks for every region at once");
}

function aBorderFarAwayIsNotRead() {
  let read = 0;
  const corner = (lng: number, lat: number): [number, number] => {
    const pair: [number, number] = [lng, lat];
    return Object.defineProperty(pair, 1, { get: () => ((read += 1), lat) });
  };
  const square = (west: number, south: number, side: number) => [corner(west, south), corner(west + side, south), corner(west + side, south + side), corner(west, south + side), corner(west, south)];
  // Two pieces, the first with a hole in it.
  const border: BrickBorder = [[square(31, 30, 1), square(31.4, 30.4, 0.2)], [square(33, 30, 0.5)]];
  const slow = (lat: number, lng: number) => {
    const inSquare = (west: number, south: number, side: number) => lng > west && lng < west + side && lat > south && lat < south + side;
    return (inSquare(31, 30, 1) && !inSquare(31.4, 30.4, 0.2)) || inSquare(33, 30, 0.5);
  };
  let inside = 0;
  for (let lat = 29.55; lat < 31.5; lat += 0.1) {
    for (let lng = 30.55; lng < 34; lng += 0.1) {
      assert.equal(insideBorder(lat, lng, border), slow(lat, lng), `${lat.toFixed(2)}, ${lng.toFixed(2)}`);
      if (slow(lat, lng)) inside += 1;
    }
  }
  assert.ok(inside > 80, "both pieces and the hole were tried");
  read = 0;
  for (let point = 0; point < 200; point += 1) insideBorder(26 + point / 100, 31.5, border);
  assert.equal(read, 0, "a place far from a border never walks round it: each of 470 trips is asked of 339 borders");
}

function thePagesLetTheSiteIn() {
  const between = (source: string, from: string, to: string) => {
    const [start, end] = [source.indexOf(from), source.indexOf(to, source.indexOf(from))];
    assert.ok(start >= 0 && end > start, `${from} … ${to}`);
    return source.slice(start, end);
  };
  const rests = (text: string) => (text.match(/await yieldToEventLoop\(\);/g) ?? []).length;

  const c360 = read("src/lib/customer-360/server/report.ts");
  assert.ok(rests(between(c360, "async function buildBase(", "type Held")) >= 3, "Customer 360's rebuild rests before the assembly, after it and before the verdicts");
  assert.ok(rests(between(c360, "export async function loadCustomer360Report(", "return {\n    brickNames")) >= 3, "and a viewer's own view does between its steps");
  const sources = read("src/lib/customer-360/server/sources.ts");
  assert.match(sources, /shopKey\(shop\);\s*if \(pace\.due\(\)\) await pace\.rest\(\);/, "every shop is folded a little at a time before the assembly asks for it");
  assert.ok(!/pharmacyNameKey\(/.test(sources), "and never again for every name typed in its brick");

  const desk = between(read("src/lib/outstation/approvals/queue.ts"), "async function buildWaitingClaims(", "export async function loadDeskQueue(");
  assert.ok(rests(desk) >= 3, "Expense Approvals rests between its checks");
  assert.match(desk, /for \(const row of input\.rows\) \{\s*if \(pace\.due\(\)\) await pace\.rest\(\);/, "and between its claims");
  assert.match(read("src/lib/outstation/approvals/queue.ts"), /firstDays\.set\(row, day\);/, "each trip's first day is worked out once, not once against every other trip");

  const weekly = read("src/lib/sales/weekly/service.ts");
  assert.ok(rests(between(weekly, "shareDerivedWeeklyRows<FactRow>(", "const realRows = derived.realRows;")) >= 4, "Weekly Sales rests between re-pricing, undoing the running totals, the gaps and the vanished sales");
  assert.ok(rests(weekly.slice(weekly.indexOf("const realRows = derived.realRows;"))) >= 7, "and between the figures it draws from them");

  const compliance = read("src/lib/field-workforce-compliance/ireports360-source.ts");
  assert.ok(rests(compliance.slice(compliance.indexOf("export async function buildFieldWorkforceCompliancePreviewFromVisitsReport("))) >= 3, "Field Workforce Compliance rests before the matrix, after it and before the verdicts");
  assert.ok(!/new Intl\./.test(compliance.slice(compliance.indexOf("function cairoMinutesOfDay("), compliance.indexOf("function minutesToClockString("))), "a visit's logged time is read off its own digits, never through a formatter built for it");

  const potential = read("src/lib/phoenix-crm/server/potential-sales.ts");
  assert.ok(rests(between(potential, "async function readCompanyBasis(", "export function oneReadersBasis")) >= 3, "Potential vs sales rests between its company-wide steps");
  assert.match(potential, /const all = await buildPotentialSalesPaced\(\{/, "and between its customers");
  assert.equal((potential.match(/\bgroupShops\(/g) ?? []).length, 1, "the company's shops are grouped once a read, and every reader shares it");
}

export async function runPageServerShortStopsTests() {
  theSameShopsByName();
  anAreaIsReadOnce();
  namesFoldTheSame();
  noFormatterPerRow();
  await oneRuleTwoWaysToRunIt();
  oneSortInSteps();
  buildingsAFewCellsAtATime();
  marketWatchOneHeadlineAtATime();
  prospectionOnePlaceAtATime();
  aBorderFarAwayIsNotRead();
  thePagesLetTheSiteIn();
}
