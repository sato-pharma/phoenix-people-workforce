import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { matchNamedPharmacy, type MapShopRow, type MatchResult } from "../src/lib/customer-360/pharmacy-matcher.ts";
import { foldCustomerName } from "../src/lib/customer-master/name-key.ts";
import { cairoDateOnly } from "../src/lib/outstation/departure-evidence.ts";
import { pharmacyNameKey } from "../src/lib/phoenix-crm/pharmacy-call-rules.ts";
import { runSteps, runStepsPaced } from "../src/lib/platform/yield-to-event-loop.ts";
import { classifyCustomerChannel } from "../src/lib/sales/customer-channel.ts";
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
  thePagesLetTheSiteIn();
}
